/** Foreground reconciliation of committed MinerU artifacts with the derived FTS5 index. */
import { createHash, randomUUID } from 'node:crypto'
import { spawn, type ChildProcess } from 'node:child_process'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { LRUCache } from 'lru-cache'
import { deepEqualJson } from '@deepseek-ai/dsh-util-values'
import { lstat, mkdir, mkdtemp, open, readFile, readdir, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { awaitSharedOperation, mapWithConcurrency, type SharedOperation } from '../concurrency.js'
import { measurePerformance, type DiagnosticSink } from '../diagnostics.js'
import { scrubbedEnvironment } from '../environment.js'
import {
  isNotFoundError,
  ZoteroError,
  ZOTERO_ENRICHMENT_ARTIFACT_NOT_FOUND,
  ZOTERO_FILE_UNREADABLE,
  ZOTERO_NO_ATTACHMENT,
  ZOTERO_PROVIDER_UNAVAILABLE,
} from '../errors.js'
import { queryTermsOf } from '../evidence.js'
import { queryTextsOf } from '../local/evidence-ranker.js'
import { formatRef, parseSupportedRef } from '../refs.js'
import { raceWithSignal } from '../race-signal.js'
import type { ZoteroService } from '../service.js'
import type { SupportedLocalLibrary } from '../types.js'
import {
  InvalidArtifactMarkdown,
  InvalidArtifactMetadata,
  type ParsedArtifactStore,
  type SourceIndexRecord,
  type StoredArtifactMeta,
} from './artifact-store.js'
import {
  PARSED_INDEX_SCHEMA_ERROR,
  PARSED_INDEX_SCHEMA_ERROR_DETAIL,
  type IndexRequest,
  type IndexWorkerReply,
  type IndexedDocument,
  type IndexedPassage,
} from './parsed-index-worker.js'
import { resolveSafeDirectory } from './safe-directory.js'
import { sourceKeyOf } from './source-stamp.js'
import { assertCanonicalDirectory } from '../fs-guards.js'
import { workerEntryUrl } from './worker-bootstrap.js'
import type { ZoteroParsedIndexStatusView } from '../contract.js'

type ParsedArtifactMeta = StoredArtifactMeta['meta']

export type ParsedScope =
  | { kind: 'library'; library: SupportedLocalLibrary }
  | { kind: 'collection'; ref: string }
  | { kind: 'artifacts'; artifactIds: readonly string[] }

type ParsedProvider = ReturnType<ZoteroService['parsedSearchProvider']>
type Provider = Omit<ParsedProvider, 'parsedSearchAttachments'> &
  Partial<Pick<ParsedProvider, 'parsedSearchAttachments'>>
type Attachment = Awaited<ReturnType<Provider['parsedSearchAttachment']>>
type Snapshot = Awaited<ReturnType<ParsedArtifactStore['snapshot']>>
type SearchRequest = {
  query: string
  variants?: readonly string[]
  scope: ParsedScope
  limit: number
}
type Coverage = {
  status: 'complete' | 'partial' | 'unavailable'
  discovered: number
  searchable: number
  stale: number
  missing: number
}
type Candidate = {
  readonly document: IndexedDocument
  readonly meta: ParsedArtifactMeta
  readonly origin?: {
    readonly key: string
    readonly record: SourceIndexRecord
    readonly ref: string
  }
  readonly attachment?: Attachment
}
type ArtifactInventoryEntry = {
  readonly artifactId: string
  readonly stored?: StoredArtifactMeta
  readonly document?: IndexedDocument
  readonly corrupt?: boolean
}
type Entry =
  | { readonly candidate: Candidate }
  | { readonly gap: 'stale' | 'missing'; readonly collectionKeys?: readonly string[] }
  | undefined

type SearchOperation = SharedOperation<unknown> & {
  readonly resolve: (value: unknown) => void
  readonly reject: (error: unknown) => void
}

interface SearchDependencies {
  readonly store: ParsedArtifactStore
  readonly sink?: DiagnosticSink | undefined
  readonly provider: () => Provider
  readonly probe: (
    ref: string,
    record: SourceIndexRecord,
    meta: ParsedArtifactMeta,
    signal: AbortSignal,
  ) => Promise<boolean>
}

const INDEX_ABORT_GRACE_MS = 250
const INDEX_CLOSE_GRACE_MS = 1000

function parsedIndexClosedError(): ZoteroError {
  return new ZoteroError(
    'The parsed document index is closed. Try again later.',
    ZOTERO_PROVIDER_UNAVAILABLE,
  )
}

export const PARSED_INDEX_CLOSE_GRACE_MS = INDEX_CLOSE_GRACE_MS

interface IndexProcess {
  readonly process: ChildProcess
  readonly exited: Promise<void>
  readonly stopping: boolean
  stop(error?: Error, graceful?: 'close' | 'fatal'): void
}

class IndexConnection {
  private worker?: IndexProcess
  private closing = false
  private sequence = 0
  private readonly pending = new Map<
    number,
    { resolve(value: unknown): void; reject(error: unknown): void }
  >()

  constructor(private readonly path: string) {}

  private connect() {
    const entry = workerEntryUrl(new URL('./parsed-index-process.js', import.meta.url))
    const child = spawn(
      process.execPath,
      ['--input-type=module', '--eval', 'await import(process.argv[1])', entry.href],
      {
        env: scrubbedEnvironment(),
        serialization: 'advanced',
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      },
    )
    let failure: Error | undefined
    let stopping = false
    let closeDeadline: ReturnType<typeof setTimeout> | undefined
    const exited = new Promise<void>((resolve) => {
      child.once('close', () => {
        if (closeDeadline !== undefined) clearTimeout(closeDeadline)
        delete this.worker
        const error = failure ?? parsedIndexClosedError()
        for (const task of this.pending.values()) task.reject(error)
        this.pending.clear()
        resolve()
      })
    })
    const worker: IndexProcess = {
      process: child,
      exited,
      get stopping() {
        return stopping
      },
      stop(error, graceful) {
        failure ??= error ?? parsedIndexClosedError()
        if (stopping) return
        stopping = true
        child.ref()
        child.channel?.ref()
        if (graceful !== undefined && child.connected) {
          closeDeadline = setTimeout(() => child.kill('SIGKILL'), INDEX_CLOSE_GRACE_MS)
          if (graceful === 'close') {
            child.send({ close: true }, (error) => {
              if (error !== null) child.kill('SIGKILL')
            })
          }
        } else child.kill('SIGKILL')
      },
    }
    this.worker = worker
    child.on('error', worker.stop)
    child.on('message', (reply: IndexWorkerReply | { fatal: string }) => {
      if (stopping) return
      if ('fatal' in reply) {
        worker.stop(new Error(reply.fatal), 'fatal')
        return
      }
      const task = this.pending.get(reply.id)
      this.pending.delete(reply.id)
      if (this.pending.size === 0) {
        child.unref()
        child.channel?.unref()
      }
      if (reply.ok) task?.resolve(reply.value)
      else task?.reject(new Error(reply.message))
    })
    child.send(this.path, (error) => {
      if (error !== null) worker.stop(error)
    })
    return worker
  }

  async run<T>(operation: IndexRequest, signal?: AbortSignal): Promise<T> {
    if (this.closing) throw parsedIndexClosedError()
    while (this.worker?.stopping) await this.worker.exited
    if (this.closing) throw parsedIndexClosedError()
    signal?.throwIfAborted()
    const worker = this.worker ?? this.connect()
    const child = worker.process
    child.ref()
    child.channel?.ref()
    const id = ++this.sequence
    const task = new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      child.send({ id, operation }, (error) => {
        if (error !== null) worker.stop(error)
      })
    })
    if (signal === undefined) return (await task) as T
    let deadline: ReturnType<typeof setTimeout> | undefined
    const cancel = () => {
      child.send({ cancel: id }, (error) => {
        if (error !== null) worker.stop(error)
      })
      deadline ??= setTimeout(() => {
        if (this.worker === worker && this.pending.has(id)) worker.stop()
      }, INDEX_ABORT_GRACE_MS)
    }
    signal.addEventListener('abort', cancel, { once: true })
    if (signal.aborted) cancel()
    try {
      const result = await task
      signal.throwIfAborted()
      return result as T
    } catch (error) {
      signal.throwIfAborted()
      throw error
    } finally {
      signal.removeEventListener('abort', cancel)
      if (deadline !== undefined) clearTimeout(deadline)
    }
  }

  async close(): Promise<void> {
    this.closing = true
    const worker = this.worker
    if (worker === undefined) return
    worker.stop(parsedIndexClosedError(), 'close')
    // The exit releases native SQLite transactions and file locks before a new connection opens.
    await worker.exited
  }

  async detach(kind: 'rebuild-drop' | 'reconcile-drop'): Promise<void> {
    const worker = this.worker
    if (worker === undefined) return
    if (worker.stopping) {
      await worker.exited
      return
    }
    await this.run({ kind }).catch(() => this.close())
  }
}

function indexedDocument(artifactId: string, meta: ParsedArtifactMeta): IndexedDocument {
  return {
    artifactId,
    sourceId: meta.sourceId,
    generation: meta.generation,
    digest: meta.markdownSha256,
  }
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

// One index belongs to one output directory. The partition must survive
// moving that directory to another absolute path.
const ROOT_PARTITION = digest('zotero-parsed')
// The worker uses a 64-character root prefix for discard and requires a
// 128-character partition name. The second digest denotes the unfiltered index.
const PARTITION = ROOT_PARTITION + digest('[]')

function parsedDocumentChanged(): ZoteroError {
  return new ZoteroError(
    'A parsed document changed during search. Run the query again.',
    ZOTERO_PROVIDER_UNAVAILABLE,
  )
}

function unavailable(error: unknown): boolean {
  return (
    isNotFoundError(error) ||
    (error instanceof ZoteroError &&
      (error.code === ZOTERO_NO_ATTACHMENT || error.code === ZOTERO_ENRICHMENT_ARTIFACT_NOT_FOUND))
  )
}

function sameRecord(before: SourceIndexRecord, after: SourceIndexRecord | undefined): boolean {
  return after !== undefined && deepEqualJson(before, after)
}

const readMarkdown = (store: ParsedArtifactStore, candidate: Candidate) =>
  store.readMarkdown(
    candidate.document.artifactId,
    candidate.meta.characterCount,
    candidate.meta.markdownBytes,
    candidate.meta.markdownSha256,
  )

const versionOf = (document: IndexedDocument) =>
  JSON.stringify([document.artifactId, document.sourceId, document.generation, document.digest])

async function inventoryOf(store: ParsedArtifactStore, signal: AbortSignal) {
  const entries = await store.inventory(signal, undefined, true)
  const candidates: Candidate[] = []
  for (const { cacheKey, stored } of entries) {
    if (stored === undefined) continue
    candidates.push({ document: indexedDocument(cacheKey, stored.meta), meta: stored.meta })
  }
  return { candidates, unreadable: entries.length - candidates.length }
}

type IndexLane = 'query' | 'maintenance' | 'rebuild'
type DatabaseEntry = { connection: IndexConnection; path: string; lane: IndexLane; users: number }

type IndexCoverage = Omit<ZoteroParsedIndexStatusView, 'progress' | 'rebuild'>

export class ParsedIndex {
  private readonly databases = new Map<string, DatabaseEntry>()
  private inventories = new WeakMap<
    ParsedArtifactStore,
    {
      readonly generation: number
      readonly scopes: LRUCache<string, readonly ArtifactInventoryEntry[]>
    }
  >()
  private latestPath?: string
  private readonly shutdown = new AbortController()
  private closing = false
  private closePromise?: Promise<void>
  private activeSearch = false
  private readonly queuedSearches: Array<{
    readonly key: string
    readonly operation: SearchOperation
    readonly task: (signal: AbortSignal) => Promise<unknown>
  }> = []
  private readonly searchFlights = new Map<string, SharedOperation<unknown>>()
  private rebuildProgress?: {
    root: string
    done: number
    total: number
    coverage: Promise<IndexCoverage>
  }
  private rebuilding = false

  constructor(private readonly resolveDirectory = resolveSafeDirectory) {}

  private async path(root: string, create: boolean): Promise<string> {
    const directory = await this.resolveDirectory({
      configured: '',
      defaultRoot: root,
      create,
      readOnly: !create,
      allowMissing: !create,
      privateOwner: true,
      errorCode: ZOTERO_FILE_UNREADABLE,
      label: 'parsed document index directory',
    })
    if (directory !== root)
      throw new ZoteroError('The parsed output directory changed.', ZOTERO_FILE_UNREADABLE)
    return join(directory, 'index.db')
  }

  private async existingPath(root: string): Promise<string | undefined> {
    const path = await this.path(root, false)
    try {
      await lstat(path)
      return path
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return undefined
    }
  }

  private async cleanupDirectory(root: string, create: boolean): Promise<string> {
    const directory = dirname(await this.path(root, create))
    const cleanup = join(directory, 'index-cleanup')
    if (create)
      await mkdir(cleanup, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'EEXIST') throw error
      })
    await assertCanonicalDirectory(cleanup, () => {
      throw new Error('Unsafe parsed index cleanup directory')
    })
    return cleanup
  }

  private async queueDiscard(
    root: string,
    artifactId: string,
    expected?: { generation: string; digest: string },
  ): Promise<string> {
    if (!/^[a-f0-9]{64}$/.test(artifactId)) throw new Error('Invalid parsed artifact id')
    const directory = await this.cleanupDirectory(root, true)
    const path = join(directory, `${artifactId}-${randomUUID()}.json`)
    const value = { version: 1, artifactId, ...(expected ? { expected } : {}) }
    await writeFileAtomic(path, JSON.stringify(value), { mode: 0o600, dirMode: 0o700 })
    return path
  }

  private async retryQueuedDiscards(root: string): Promise<void> {
    const directory = await this.cleanupDirectory(root, false)
    const names = (await readdir(directory)).filter((name) =>
      /^[a-f0-9]{64}-[0-9a-f-]{36}\.json$/.test(name),
    )
    const path = await this.existingPath(root)
    for (const name of names) {
      const entryPath = join(directory, name)
      const info = await lstat(entryPath)
      if (info.isSymbolicLink() || !info.isFile()) continue
      const value: unknown = JSON.parse(await readFile(entryPath, 'utf8'))
      if (
        value === null ||
        typeof value !== 'object' ||
        !('version' in value) ||
        value.version !== 1 ||
        !('artifactId' in value) ||
        typeof value.artifactId !== 'string' ||
        !/^[a-f0-9]{64}$/.test(value.artifactId)
      )
        throw new Error('Invalid parsed index cleanup record')
      const artifactId = value.artifactId as string
      let expected: { generation: string; digest: string } | undefined
      if ('expected' in value) {
        if (
          value.expected === null ||
          typeof value.expected !== 'object' ||
          !('generation' in value.expected) ||
          typeof value.expected.generation !== 'string' ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            value.expected.generation,
          ) ||
          !('digest' in value.expected) ||
          typeof value.expected.digest !== 'string' ||
          !/^[a-f0-9]{64}$/.test(value.expected.digest)
        )
          throw new Error('Invalid parsed index cleanup version')
        expected = {
          generation: value.expected.generation,
          digest: value.expected.digest,
        }
      }
      if (path !== undefined)
        await this.useDatabase(path, (connection) =>
          connection.run({
            kind: 'discard',
            root: ROOT_PARTITION,
            artifactId,
            ...(expected !== undefined ? { expected } : {}),
          }),
        )
      await rm(entryPath, { force: true })
    }
  }

  private async retireIdle(key: string): Promise<void> {
    const entry = this.databases.get(key)
    if (entry?.users === 0 && (entry.path !== this.latestPath || entry.lane === 'rebuild')) {
      this.databases.delete(key)
      await entry.connection.close()
    }
  }

  private async useDatabase<T>(
    path: string,
    task: (connection: IndexConnection) => Promise<T>,
    lane: IndexLane = 'maintenance',
  ): Promise<T> {
    this.shutdown.signal.throwIfAborted()
    const previous = this.latestPath
    const key = JSON.stringify([path, lane])
    const entry = this.databases.get(key) ?? {
      connection: new IndexConnection(path),
      path,
      lane,
      users: 0,
    }
    this.databases.set(key, entry)
    this.latestPath = path
    entry.users += 1
    try {
      if (previous !== undefined && previous !== path)
        await Promise.all([...this.databases.keys()].map(async (id) => await this.retireIdle(id)))
      this.shutdown.signal.throwIfAborted()
      return await task(entry.connection)
    } finally {
      entry.users -= 1
      await this.retireIdle(key)
    }
  }

  async close(): Promise<void> {
    this.closing = true
    this.closePromise ??= (async () => {
      for (const queued of this.queuedSearches.splice(0)) {
        queued.operation.settled = true
        if (this.searchFlights.get(queued.key) === queued.operation)
          this.searchFlights.delete(queued.key)
        queued.operation.reject(parsedIndexClosedError())
      }
      this.shutdown.abort(new DOMException('Parsed document search is closed.', 'AbortError'))
      await Promise.all([...this.databases.values()].map(({ connection }) => connection.close()))
      this.databases.clear()
      this.inventories = new WeakMap()
    })()
    await this.closePromise
  }

  async status(
    store: ParsedArtifactStore,
    externalSignal: AbortSignal,
  ): Promise<ZoteroParsedIndexStatusView> {
    const signal = AbortSignal.any([externalSignal, this.shutdown.signal])
    const progress = this.rebuildProgress
    if (progress?.root === store.root) {
      const current = await raceWithSignal(progress.coverage, signal).catch(() => {
        signal.throwIfAborted()
        return undefined
      })
      if (current && progress === this.rebuildProgress)
        return { ...current, progress: { done: progress.done, total: progress.total } }
    }
    const inventory = await inventoryOf(store, signal)
    return await this.coverage(store.root, inventory, signal)
  }

  private async coverage(
    root: string,
    { candidates, unreadable }: Awaited<ReturnType<typeof inventoryOf>>,
    signal: AbortSignal,
  ): Promise<IndexCoverage> {
    const path = await this.existingPath(root)
    const known =
      path === undefined
        ? []
        : await this.useDatabase(path, (connection) =>
            raceWithSignal(
              connection.run<IndexedDocument[]>({ kind: 'inspect', partition: PARTITION }),
              signal,
            ),
          )
    const stored = new Set(known.map(versionOf))
    const indexed = candidates.filter(({ document }) => stored.has(versionOf(document))).length
    const liveIds = new Set(candidates.map(({ document }) => document.artifactId))
    return {
      indexed,
      total: candidates.length,
      unreadable,
      obsolete: known.filter(({ artifactId }) => !liveIds.has(artifactId)).length,
    }
  }

  /**
   * Move an unreadable index off the live path during an explicit rebuild.
   * The original bytes stay beside the index; the rebuild starts fresh.
   */
  private async quarantineIndex(path: string): Promise<void> {
    for (const [key, entry] of [...this.databases]) {
      if (entry.path !== path) continue
      this.databases.delete(key)
      await entry.connection.close()
    }
    const quarantine = join(dirname(path), `index-invalid-${randomUUID()}`)
    await mkdir(quarantine, { mode: 0o700 })
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      try {
        await rename(path + suffix, join(quarantine, `index.db${suffix}`))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
  }

  async rebuild(
    store: ParsedArtifactStore,
    externalSignal: AbortSignal,
    authorize: () => void,
    report?: (done: number, total: number) => void,
  ): Promise<void> {
    const signal = AbortSignal.any([externalSignal, this.shutdown.signal])
    signal.throwIfAborted()
    if (this.rebuilding)
      throw new ZoteroError(
        'A parsed index rebuild is already running.',
        ZOTERO_PROVIDER_UNAVAILABLE,
      )
    this.rebuilding = true
    const inventory = inventoryOf(store, signal)
    let progress = {
      root: store.root,
      done: 0,
      total: 0,
      coverage: inventory.then(async (entries) => await this.coverage(store.root, entries, signal)),
    }
    this.rebuildProgress = progress
    try {
      try {
        await progress.coverage
      } catch (error) {
        signal.throwIfAborted()
        const path = await this.existingPath(store.root)
        if (
          path === undefined ||
          !(error instanceof Error) ||
          error.message !== PARSED_INDEX_SCHEMA_ERROR
        )
          throw error
        await this.quarantineIndex(path)
        progress = {
          root: store.root,
          done: 0,
          total: 0,
          coverage: inventory.then(
            async (entries) => await this.coverage(store.root, entries, signal),
          ),
        }
        this.rebuildProgress = progress
        await progress.coverage
      }
      const { candidates } = await inventory
      progress.total = candidates.length
      report?.(0, progress.total)
      const path = await this.path(store.root, true)
      await this.useDatabase(
        path,
        async (connection) => {
          const scratch = await mkdtemp(join(dirname(path), '.index-rebuild-'))
          const stage = join(scratch, 'staging.db')
          let attached = false
          try {
            await (await open(stage, 'wx', 0o600)).close()
            signal.throwIfAborted()
            attached = true
            await connection.run({ kind: 'rebuild-start', path: stage }, signal)
            for (const candidate of candidates) {
              signal.throwIfAborted()
              const markdown = await readMarkdown(store, candidate)
              signal.throwIfAborted()
              await connection.run(
                { kind: 'rebuild-stage', document: candidate.document, markdown },
                signal,
              )
              progress.done += 1
              if (
                progress.done === progress.total ||
                progress.done % Math.max(1, Math.ceil(progress.total / 100)) === 0
              )
                report?.(progress.done, progress.total)
            }
            const versions = new Set(candidates.map(({ document }) => versionOf(document)))
            await store.withSourcePublicationLock(async () => {
              const current = (await inventoryOf(store, signal)).candidates
              if (
                current.length !== versions.size ||
                current.some(({ document }) => !versions.has(versionOf(document)))
              )
                throw new ZoteroError(
                  'Parsed documents changed during the rebuild. Run the rebuild again.',
                  ZOTERO_PROVIDER_UNAVAILABLE,
                )
              signal.throwIfAborted()
              authorize()
              await connection.run({ kind: 'rebuild-commit', partition: PARTITION }, signal)
            }, signal)
          } finally {
            try {
              if (this.shutdown.signal.aborted) await connection.close()
              else if (attached) await connection.detach('rebuild-drop')
            } finally {
              await rm(scratch, { recursive: true, force: true })
            }
          }
        },
        'rebuild',
      )
    } catch (error) {
      signal.throwIfAborted()
      if (error instanceof ZoteroError) throw error
      throw new ZoteroError('The parsed index could not be rebuilt.', ZOTERO_FILE_UNREADABLE, {
        cause: error,
      })
    } finally {
      this.rebuildProgress = undefined
      this.rebuilding = false
    }
  }

  async discard(
    root: string,
    artifactId: string,
    expected?: { generation: string; digest: string },
  ): Promise<void> {
    const queued = await this.queueDiscard(root, artifactId, expected)
    const path = await this.existingPath(root)
    if (path !== undefined)
      await this.useDatabase(path, (connection) =>
        connection.run({
          kind: 'discard',
          root: ROOT_PARTITION,
          artifactId,
          ...(expected !== undefined ? { expected } : {}),
        }),
      )
    await rm(queued, { force: true })
  }

  private pumpSearches(): void {
    if (this.activeSearch) return
    const queued = this.queuedSearches.shift()
    if (queued === undefined) return
    if (queued.operation.controller.signal.aborted) {
      queued.operation.settled = true
      this.searchFlights.delete(queued.key)
      this.pumpSearches()
      return
    }
    this.activeSearch = true
    void queued
      .task(queued.operation.controller.signal)
      .then(
        (value) => {
          queued.operation.settled = true
          queued.operation.resolve(value)
        },
        (error) => {
          queued.operation.settled = true
          queued.operation.reject(error)
        },
      )
      .finally(() => {
        this.activeSearch = false
        if (this.searchFlights.get(queued.key) === queued.operation)
          this.searchFlights.delete(queued.key)
        this.pumpSearches()
      })
  }

  private scheduleSearch<T>(
    key: string,
    signal: AbortSignal,
    task: (taskSignal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (this.closing) throw parsedIndexClosedError()
    signal.throwIfAborted()
    const existing = this.searchFlights.get(key)
    if (existing !== undefined && !existing.controller.signal.aborted && !existing.settled)
      return awaitSharedOperation(existing, signal) as Promise<T>
    if (this.queuedSearches.length >= 4)
      throw new ZoteroError(
        'Too many parsed document searches are waiting. Retry after one completes.',
        ZOTERO_PROVIDER_UNAVAILABLE,
      )
    let resolve!: (value: unknown) => void
    let reject!: (error: unknown) => void
    const operation: SearchOperation = {
      controller: new AbortController(),
      promise: new Promise<unknown>((res, rej) => {
        resolve = res
        reject = rej
      }),
      waiters: 0,
      settled: false,
      resolve,
      reject,
    }
    this.searchFlights.set(key, operation)
    const queued = { key, operation, task: (taskSignal: AbortSignal) => task(taskSignal) }
    this.queuedSearches.push(queued)
    operation.controller.signal.addEventListener(
      'abort',
      () => {
        const position = this.queuedSearches.indexOf(queued)
        if (position >= 0) {
          this.queuedSearches.splice(position, 1)
          operation.settled = true
        }
        if (this.searchFlights.get(key) === operation) this.searchFlights.delete(key)
      },
      { once: true },
    )
    this.pumpSearches()
    return awaitSharedOperation(operation, signal) as Promise<T>
  }

  async search(deps: SearchDependencies, request: SearchRequest, externalSignal: AbortSignal) {
    if (this.closing) throw parsedIndexClosedError()
    const signal = AbortSignal.any([externalSignal, this.shutdown.signal])
    signal.throwIfAborted()
    const scope =
      request.scope.kind === 'artifacts'
        ? // A cold reconciliation assigns SQLite row ids in artifact order; those
          // ids break score ties. Reordered inputs must retain separate flights.
          { kind: 'artifacts', artifactIds: [...new Set(request.scope.artifactIds)] }
        : request.scope.kind === 'collection'
          ? {
              kind: 'collection',
              ref: formatRef(parseSupportedRef(request.scope.ref, ['collection'])),
            }
          : { kind: 'library', library: [request.scope.library.type, request.scope.library.id] }
    const key = JSON.stringify([
      deps.store.root,
      scope,
      request.query,
      request.variants ?? [],
      request.limit,
    ])
    try {
      return await this.scheduleSearch(key, signal, async (taskSignal) => {
        try {
          const path = await this.path(deps.store.root, true)
          await this.retryQueuedDiscards(deps.store.root).catch(() => {})
          return await this.useDatabase(
            path,
            (connection) => this.searchActive(deps, request, connection, taskSignal),
            'query',
          )
        } catch (error) {
          if (this.closing) throw parsedIndexClosedError()
          taskSignal.throwIfAborted()
          if (error instanceof ZoteroError) throw error
          throw new ZoteroError(
            error instanceof Error && error.message === PARSED_INDEX_SCHEMA_ERROR
              ? PARSED_INDEX_SCHEMA_ERROR_DETAIL
              : 'The parsed document index could not complete the search.',
            ZOTERO_FILE_UNREADABLE,
            { cause: error },
          )
        }
      })
    } catch (error) {
      if (this.closing) throw parsedIndexClosedError()
      throw error
    }
  }

  async publish(store: ParsedArtifactStore, artifactId: string): Promise<void> {
    const signal = this.shutdown.signal
    const path = await this.path(store.root, true)
    await this.useDatabase(path, (connection) =>
      this.indexCurrent(store, artifactId, connection, signal),
    )
  }

  private async indexCurrent(
    store: ParsedArtifactStore,
    artifactId: string,
    connection: IndexConnection,
    signal: AbortSignal,
  ): Promise<void> {
    await store.withSourcePublicationLock(async () => {
      const stored = await store.metaFor(artifactId)
      if (stored === undefined) return
      const document = indexedDocument(artifactId, stored.meta)
      const markdown = await readMarkdown(store, { document, meta: stored.meta })
      // Keep the filesystem lock until SQLite settles even if the caller
      // cancels. Otherwise a discard could overtake an in-flight put.
      signal.throwIfAborted()
      await connection.run({
        kind: 'put',
        partition: PARTITION,
        document,
        markdown,
      })
    }, signal)
  }

  private async indexCurrentMany(
    store: ParsedArtifactStore,
    documents: readonly ArtifactInventoryEntry[],
    stale: readonly IndexedDocument[],
    connection: IndexConnection,
    signal: AbortSignal,
  ): Promise<ReadonlySet<string>> {
    const unreadable = new Set<string>()
    if (documents.length === 0 && stale.length === 0) return unreadable
    await store.withSourcePublicationLock(async () => {
      const absent = await mapWithConcurrency(
        stale,
        8,
        async (doc) => ((await store.metadataMatches(doc.artifactId, undefined)) ? doc : undefined),
        { signal },
      )
      signal.throwIfAborted()
      const staleRows = absent.filter((doc) => doc !== undefined)
      if (documents.length === 0) {
        await connection.run({ kind: 'prune', partition: PARTITION, stale: staleRows }, signal)
        signal.throwIfAborted()
        return
      }
      const scratch = await mkdtemp(join(store.root, '.index-reconcile-'))
      const path = join(scratch, 'incoming.db')
      let attached = false
      try {
        await (await open(path, 'wx', 0o600)).close()
        signal.throwIfAborted()
        attached = true
        await connection.run({ kind: 'reconcile-start', path }, signal)
        for (let start = 0; start < documents.length; start += 4) {
          const rows = await mapWithConcurrency(
            documents.slice(start, start + 4),
            4,
            async ({ artifactId, document, stored }) => {
              if (!(await store.metadataMatches(artifactId, stored)))
                throw new ZoteroError(
                  'A parsed document changed during indexing. Run the query again.',
                  ZOTERO_PROVIDER_UNAVAILABLE,
                )
              try {
                return {
                  document: document!,
                  markdown: await readMarkdown(store, { document: document!, meta: stored!.meta }),
                }
              } catch (error) {
                if (!(error instanceof InvalidArtifactMarkdown) && !isNotFoundError(error))
                  throw error
                unreadable.add(artifactId)
                return undefined
              }
            },
            { signal },
          )
          signal.throwIfAborted()
          await connection.run(
            {
              kind: 'reconcile-stage',
              documents: rows.filter((row) => row !== undefined),
            },
            signal,
          )
        }
        signal.throwIfAborted()
        // Commit under the publication lock; a failed commit rolls back before the lock releases.
        await connection.run(
          {
            kind: 'reconcile-commit',
            partition: PARTITION,
            stale: staleRows,
          },
          signal,
        )
      } finally {
        try {
          if (this.shutdown.signal.aborted) await connection.close()
          else if (attached) await connection.detach('reconcile-drop')
        } finally {
          await rm(scratch, { recursive: true, force: true })
        }
      }
      signal.throwIfAborted()
    }, signal)
    return unreadable
  }

  private async searchInventory(
    store: ParsedArtifactStore,
    explicit: readonly string[] | undefined,
    snapshot: Snapshot | undefined,
    generation: number,
    signal: AbortSignal,
  ): Promise<readonly ArtifactInventoryEntry[]> {
    let entry = this.inventories.get(store)
    if (entry?.generation !== generation) {
      entry = { generation, scopes: new LRUCache({ max: 4 }) }
      this.inventories.set(store, entry)
    }
    const key = explicit === undefined ? 'committed' : JSON.stringify(explicit)
    const cached = entry.scopes.get(key)
    if (cached !== undefined) return cached
    const ids = explicit ?? [
      ...new Set([
        ...Object.values(snapshot!.sources).map((record) => record.cacheKey),
        ...(await store.listArtifactDirectories()),
      ]),
    ]
    const inventory = await mapWithConcurrency<string, ArtifactInventoryEntry>(
      ids,
      8,
      async (artifactId) => {
        let stored: StoredArtifactMeta | undefined
        try {
          stored = await store.metaFor(artifactId)
        } catch (error) {
          if (error instanceof InvalidArtifactMetadata) return { artifactId, corrupt: true }
          throw error
        }
        return {
          artifactId,
          stored,
          document: stored === undefined ? undefined : indexedDocument(artifactId, stored.meta),
        }
      },
      { signal },
    )
    signal.throwIfAborted()
    if (store.stableGeneration !== generation) throw parsedDocumentChanged()
    entry.scopes.set(key, inventory)
    return inventory
  }

  private async searchActive(
    deps: SearchDependencies,
    request: SearchRequest,
    connection: IndexConnection,
    signal: AbortSignal,
  ) {
    const { store } = deps
    const run = <T>(operation: IndexRequest) => connection.run<T>(operation, signal)
    const partition = PARTITION
    const known = await run<IndexedDocument[]>({ kind: 'known', partition })
    const versions = new Map(known.map((doc) => [doc.artifactId, doc]))
    const explicit = request.scope.kind === 'artifacts'
    const generation = store.stableGeneration
    if (generation === undefined) throw parsedDocumentChanged()
    const snapshot = explicit ? undefined : await store.snapshot()
    let artifactCount = 0
    const inventory = await measurePerformance(
      deps.sink,
      'parsed.search.inventory',
      async () => {
        const rows = await this.searchInventory(
          store,
          request.scope.kind === 'artifacts' ? [...new Set(request.scope.artifactIds)] : undefined,
          snapshot,
          generation,
          signal,
        )
        artifactCount = rows.length
        return rows
      },
      () => ({ artifacts: artifactCount }),
    )
    const stale: IndexedDocument[] = []
    const inventoryById = new Map(inventory.map((entry) => [entry.artifactId, entry]))
    const changed = inventory.filter(({ artifactId, document }) => {
      const old = versions.get(artifactId)
      return (
        document !== undefined &&
        (old?.generation !== document.generation || old.digest !== document.digest)
      )
    })
    for (const doc of known) {
      const entry = inventoryById.get(doc.artifactId)
      if (
        entry?.stored === undefined &&
        entry?.corrupt !== true &&
        (!explicit || entry !== undefined)
      )
        stale.push(doc)
    }
    const unreadable = await measurePerformance(
      deps.sink,
      'parsed.search.reconcile',
      () => this.indexCurrentMany(store, changed, stale, connection, signal),
      () => ({ written: changed.length, stale: stale.length }),
    )
    let entries: readonly Entry[]
    let collection: string | undefined
    let verifyAuthority: (() => Promise<void>) | undefined
    let revalidate:
      ((refs: readonly string[]) => Promise<ReadonlyMap<string, Attachment>>) | undefined
    let verifySelected: (() => Promise<void>) | undefined
    if (request.scope.kind === 'artifacts') {
      entries = inventory.map(({ document, stored, corrupt }) => {
        return stored === undefined || document === undefined || unreadable.has(document.artifactId)
          ? {
              gap:
                corrupt === true || stored !== undefined
                  ? ('stale' as const)
                  : ('missing' as const),
            }
          : { candidate: { document, meta: stored.meta } }
      })
    } else {
      const collectionRef =
        request.scope.kind === 'collection'
          ? parseSupportedRef(request.scope.ref, ['collection'])
          : undefined
      const library =
        request.scope.kind === 'library'
          ? request.scope.library
          : (collectionRef!.library as SupportedLocalLibrary)
      collection = collectionRef?.key
      const provider = deps.provider()
      const server = await provider.parsedSearchAuthority(
        library,
        collection,
        collectionRef?.serverId,
        signal,
      )
      const origins = inventory.flatMap(({ artifactId, stored }) => {
        const origin =
          stored === undefined
            ? undefined
            : sourceOriginOf(snapshot!, library, server, artifactId, stored.meta)
        return origin === undefined ? [] : [{ artifactId, origin }]
      })
      const byArtifact = new Map(origins.map(({ artifactId, origin }) => [artifactId, origin]))
      const attachments = await provider.parsedSearchAttachments?.(
        library,
        origins.map(({ origin }) => origin.ref),
        server,
        signal,
        true,
      )
      if (provider.parsedSearchAttachments !== undefined) {
        revalidate = async (refs) => {
          const selected = await provider.parsedSearchAttachments!(library, refs, server, signal)
          if (
            attachments?.libraryVersion !== undefined &&
            selected.libraryVersion !== attachments.libraryVersion
          )
            throw parsedDocumentChanged()
          verifySelected = selected.verify
          return selected.entries
        }
      }
      verifyAuthority = async () => {
        await provider.parsedSearchAuthority(library, collection, server, signal)
        // The selected batch must match the full batch's library revision.
        await (verifySelected ?? attachments?.verify)?.()
      }
      entries = await mapWithConcurrency(
        inventory,
        8,
        async ({ artifactId, stored }, workSignal) => {
          const meta = stored?.meta
          const origin = byArtifact.get(artifactId)
          if (meta === undefined || origin === undefined) return undefined
          const entry = await this.libraryEntry(
            deps,
            provider,
            origin,
            attachments?.entries,
            artifactId,
            meta,
            workSignal,
          )
          return unreadable.has(artifactId) && entry !== undefined && 'candidate' in entry
            ? { gap: 'stale' as const, collectionKeys: entry.candidate.attachment?.collectionKeys }
            : entry
        },
        { signal },
      )
    }

    const documents = new Map<string, Candidate>()
    const allowed: IndexedDocument[] = []
    const coverage: Coverage = {
      status: 'complete',
      discovered: 0,
      searchable: 0,
      stale: 0,
      missing: 0,
    }
    for (const entry of entries) {
      if (entry === undefined) continue
      if ('gap' in entry) {
        if (collection !== undefined && !entry.collectionKeys?.includes(collection)) continue
        coverage.discovered++
        coverage[entry.gap]++
        continue
      }
      const { candidate } = entry
      documents.set(candidate.document.artifactId, candidate)
      if (collection !== undefined && !candidate.attachment?.collectionKeys?.includes(collection))
        continue
      coverage.discovered++
      coverage.searchable++
      allowed.push(candidate.document)
    }
    if (coverage.missing + coverage.stale > 0)
      coverage.status = coverage.searchable === 0 ? 'unavailable' : 'partial'

    const variants = queryTextsOf(request.query, request.variants).map((text) => queryTermsOf(text))
    const isolatedScope = request.scope.kind === 'artifacts' || collection !== undefined
    const scopeKey = isolatedScope
      ? digest(
          JSON.stringify([
            request.scope.kind,
            collection,
            [...allowed].sort((a, b) => a.artifactId.localeCompare(b.artifactId)),
          ]),
        ) + digest('parsed-scope')
      : undefined
    const matched = await measurePerformance(
      deps.sink,
      'parsed.search.match',
      () =>
        connection.run<IndexedPassage[]>(
          {
            kind: 'match',
            partition,
            allowed,
            variants,
            limit: request.limit,
            isolate: isolatedScope,
            ...(scopeKey === undefined ? {} : { scopeKey }),
          },
          signal,
        ),
      () => ({ allowed: allowed.length, restricted: isolatedScope }),
    )
    const validationStarted = performance.now()
    const current = explicit ? undefined : await store.snapshot()
    const hits = []
    // SQLite is derived data. Resolve passages from the current verified
    // Markdown once per returned artifact, then emit their exact spans.
    const byArtifact = new Map<string, IndexedPassage[]>()
    for (const match of matched) {
      const bucket = byArtifact.get(match.artifactId) ?? []
      bucket.push(match)
      byArtifact.set(match.artifactId, bucket)
    }
    const selectedRefs = [...byArtifact.keys()].flatMap((artifactId) => {
      const ref = documents.get(artifactId)?.origin?.ref
      return ref === undefined ? [] : [ref]
    })
    const selected = selectedRefs.length === 0 ? undefined : await revalidate?.(selectedRefs)
    const positions = new Map(matched.map((match, index) => [match, index]))
    for (const [artifactId, passages] of byArtifact) {
      signal.throwIfAborted()
      const candidate = documents.get(artifactId)!
      const origin = candidate.origin
      if (
        !(await store.metadataMatches(artifactId, inventoryById.get(artifactId)!.stored)) ||
        (origin !== undefined && !sameRecord(origin.record, current!.sources[origin.key]))
      ) {
        this.inventories.delete(store)
        throw parsedDocumentChanged()
      }
      if (origin !== undefined) {
        const fresh =
          selected === undefined
            ? await deps.provider().parsedSearchAttachment(origin.ref, signal)
            : selected.get(origin.ref)
        if (
          fresh === undefined ||
          fresh.attachmentRef !== candidate.attachment?.attachmentRef ||
          fresh.item?.ref !== candidate.attachment?.item?.ref ||
          (collection !== undefined && !fresh.collectionKeys?.includes(collection)) ||
          !(await deps.probe(origin.ref, origin.record, candidate.meta, signal))
        )
          throw new ZoteroError(
            'The source or collection changed during parsed search. Run the query again.',
            ZOTERO_PROVIDER_UNAVAILABLE,
          )
      }
      // Always read and validate the file at the time of delivery. The artifact
      // may have been discarded or replaced since backfill began.
      const markdown = await readMarkdown(store, candidate)
      for (const match of passages) {
        if (
          !Number.isSafeInteger(match.start) ||
          !Number.isSafeInteger(match.end) ||
          match.start < 0 ||
          match.end <= match.start ||
          match.end > markdown.length
        )
          throw new Error('The parsed index returned an invalid Markdown span.')
        hits.push({
          position: positions.get(match)!,
          artifactId,
          sourceId: candidate.document.sourceId,
          generation: match.generation,
          mode: candidate.meta.mode,
          fingerprint: candidate.meta.contentFingerprint,
          start: match.start,
          end: match.end,
          heading: match.heading,
          text: markdown.slice(match.start, match.end),
          ...(candidate.attachment === undefined
            ? candidate.meta.identity.startsWith('zotero://')
              ? { attachmentRef: candidate.meta.identity }
              : {}
            : { attachmentRef: candidate.attachment.attachmentRef }),
          ...(candidate.attachment?.item === undefined
            ? {}
            : { itemRef: candidate.attachment.item.ref }),
        })
      }
    }
    await verifyAuthority?.()
    signal.throwIfAborted()
    if (store.stableGeneration !== generation) throw parsedDocumentChanged()
    deps.sink?.debug('parsed.search.delivery', 'Validated parsed passages', {
      elapsedMs: performance.now() - validationStarted,
      artifacts: byArtifact.size,
      passages: hits.length,
    })
    return {
      query: request.query,
      queryTerms: [...new Set(variants.flat())],
      coverage,
      passages: hits
        .sort((a, b) => a.position - b.position)
        .map(({ position: _position, ...hit }) => hit),
    }
  }

  private async libraryEntry(
    deps: SearchDependencies,
    provider: Provider,
    origin: NonNullable<Candidate['origin']>,
    attachments: ReadonlyMap<string, Attachment> | undefined,
    artifactId: string,
    meta: ParsedArtifactMeta,
    signal: AbortSignal,
  ): Promise<Entry> {
    const { ref, record } = origin
    let attachment: Attachment | undefined
    try {
      attachment =
        attachments === undefined
          ? await provider.parsedSearchAttachment(ref, signal)
          : attachments.get(ref)
      if (attachment === undefined) return { gap: 'missing' }
      if (
        record.generation !== meta.generation ||
        record.fingerprint !== meta.contentFingerprint ||
        record.parser !== meta.parser ||
        record.format !== meta.format ||
        !(await deps.probe(ref, record, meta, signal))
      )
        return { gap: 'stale', collectionKeys: attachment.collectionKeys }
      return {
        candidate: {
          document: indexedDocument(artifactId, meta),
          meta,
          attachment,
          origin,
        },
      }
    } catch (error) {
      if (unavailable(error) || (error as NodeJS.ErrnoException).code === 'ENOENT')
        return {
          gap: 'missing',
          ...(attachment?.collectionKeys === undefined
            ? {}
            : { collectionKeys: attachment.collectionKeys }),
        }
      throw error
    }
  }
}

function sourceOriginOf(
  snapshot: Snapshot,
  library: SupportedLocalLibrary,
  server: string,
  artifactId: string,
  meta: ParsedArtifactMeta,
): Candidate['origin'] {
  if (!meta.identity.startsWith('zotero://')) return undefined
  const ref = parseSupportedRef(meta.identity, ['attachment'])
  if (
    ref.library.type !== library.type ||
    ref.library.id !== library.id ||
    (ref.serverId !== undefined && ref.serverId !== server)
  )
    return undefined
  const qualified = formatRef({ ...ref, serverId: server })
  const boundKey = sourceKeyOf(qualified)
  const key = snapshot.sources[boundKey] === undefined ? meta.sourceId : boundKey
  const record = snapshot.sources[key]
  return record?.cacheKey === artifactId ? { key, record, ref: qualified } : undefined
}
