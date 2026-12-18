import type { NormalizedContentList } from './zip.js'
/** Durable v2 artifacts and an atomically published, mode-independent source index. */
import {
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { constants, type BigIntStats } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { z } from 'zod'
import { ConcurrencyGate, mapWithConcurrency } from '../concurrency.js'
import {
  artifactMetaSchema,
  SHA256,
  SOURCE_ALIAS_MAX_ENTRIES,
  SOURCE_TRANSACTION_MAX_BYTES,
  sourceIndexSchema,
  sourceRecordSchema,
  type SourceIndexRecord,
} from './artifact-schema.js'
import { stampMatches } from './source-stamp.js'
import { extractMarkdownTitleOf } from '../parsed-title.js'
import { ZOTERO_ENRICHMENT_OPERATION_CONFLICT, ZoteroError } from '../errors.js'
import {
  ARTIFACT_LOCATION_FILE_BYTES,
  artifactLocationsOf,
  artifactRegionTextOf,
} from './artifact-locations.js'
import type { ZoteroArtifactImageMediaType, ZoteroArtifactTextRegion } from '../contract.js'
import type { FulltextSourceStamp, ParsedArtifact } from './types.js'

function digestOf(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function verifyDigest(bytes: Uint8Array, expected: string | undefined): void {
  if (expected === undefined || digestOf(bytes) !== expected)
    throw new Error('The stored parsed artifact does not match its metadata digest')
}

export class InvalidArtifactMetadata extends Error {}
export class InvalidArtifactMarkdown extends Error {}

function parseArtifactMetadata(bytes: Uint8Array): z.infer<typeof artifactMetaSchema> {
  try {
    return artifactMetaSchema.parse(JSON.parse(decoder.decode(bytes)))
  } catch (cause) {
    throw new InvalidArtifactMetadata('The parsed artifact contains invalid metadata.', { cause })
  }
}

export type { SourceIndexRecord } from './artifact-schema.js'

/** External filesystem and cross-process lock ports. */
export interface ArtifactStoreDeps {
  readonly mkdir: (path: string) => Promise<void>
  readonly readFile: (path: string) => Promise<Uint8Array>
  readonly writeFile: (path: string, data: Uint8Array | string) => Promise<void>
  readonly rename: (from: string, to: string) => Promise<void>
  readonly rm: (path: string, options: { recursive: boolean; force: boolean }) => Promise<void>
  readonly readArtifactFile?: (path: string, maxBytes: number) => Promise<Uint8Array>
  readonly readArtifactMeta?: typeof readIndexFileWithStat
  readonly readSourceIndex?: (path: string, maxBytes: number) => Promise<Uint8Array>
  readonly withSourceLock?: typeof withFileLock
  /**
   * The atomic replacement. The host default is the upstream
   * `writeFileAtomic` with the store's permission bits and an abort veto
   * before the commit; an injected deps object must supply its own — that is
   * the fixture's file map, which cannot honor a real temp+rename.
   */
  readonly writeAtomic: (
    path: string,
    data: Uint8Array | string,
    signal?: AbortSignal,
  ) => Promise<void> /** Directory enumeration for orphan recovery; host-only ports when omitted. */
  readonly readdir?: (path: string) => Promise<readonly string[]>
  readonly stat?: (path: string) => Promise<{ readonly mtimeMs: number }>
  readonly realpath?: (path: string) => Promise<string>
}

/**
 * The host's atomic replacement: the upstream exclusive-create temp plus
 * rename, with the store's permission bits and the abort veto between the
 * ready write and the commit rename. (`writeFileAtomic` owns its own temp
 * naming and Windows retry; this veto is the store's publish contract — a
 * cancelled publish must not rename.)
 */
async function hostWriteAtomic(
  path: string,
  data: Uint8Array | string,
  signal?: AbortSignal,
): Promise<void> {
  const temp = `${path}.tmp-${randomUUID()}`
  try {
    await writeFileAtomic(temp, data, { mode: 0o600, dirMode: 0o700 })
    signal?.throwIfAborted()
    await rename(temp, path)
  } finally {
    await rm(temp, { recursive: false, force: true })
  }
}

/** The on-disk state of one parsed artifact, independent of its source-index pointer. */
export interface StoredArtifactMeta {
  readonly meta: z.infer<typeof artifactMetaSchema>
  readonly committedAt: number
  readonly fileRevision?: string
}

/** One inventory row: an artifact's cached meta, or the fact that it is unreadable. */
export interface InventoryEntry {
  readonly cacheKey: string
  readonly stored?: StoredArtifactMeta
  /**
   * meta.json exists but could not be read or parsed. The raw message stays
   * host-side: it is sanitized at the wire boundary, never cached to disk.
   */
  readonly failureMessage?: string
}

/** The source-index view of one artifact: its record and every alias key. */
export interface ArtifactGroup {
  readonly record?: SourceIndexRecord
  readonly aliases: readonly string[]
}

/** Inspect the source directory and lock before using the public file lock. */
async function requireRegular(path: string, directory = false): Promise<void> {
  const info = await lstat(path)
  if (info.isSymbolicLink() || (directory ? !info.isDirectory() : !info.isFile())) {
    throw new Error('The parsed source index path is not a regular filesystem entry')
  }
}
async function sourceDirectory(path: string): Promise<void> {
  await requireRegular(dirname(path), true)
}
const hostSourceLock: typeof withFileLock = async (path, operation, options) => {
  await sourceDirectory(path)
  try {
    await requireRegular(`${path}.lock`)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  let entered = false
  try {
    return await withFileLock(
      path,
      async () => {
        await sourceDirectory(path)
        await requireRegular(`${path}.lock`)
        entered = true
        return await operation()
      },
      options,
    )
  } catch (error) {
    if (!entered) options?.signal?.throwIfAborted()
    throw error
  }
}

/** Bound allocation and streaming reads even if the index grows after stat. */
async function readIndexFile(path: string, maxBytes: number): Promise<Uint8Array> {
  return (await readIndexFileWithStat(path, maxBytes)).bytes
}

async function readIndexFileWithStat(path: string, maxBytes: number) {
  await sourceDirectory(path)
  await requireRegular(path)
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = await file.stat({ bigint: true })
    if (!info.isFile() || info.size > BigInt(maxBytes))
      throw new Error('The parsed source index is too large or is not a file')
    const buffer = Buffer.alloc(Number(info.size) + 1)
    let length = 0
    for (;;) {
      if (length === buffer.byteLength)
        throw new Error('The parsed source index changed size while reading')
      const { bytesRead } = await file.read(buffer, length, buffer.byteLength - length, null)
      if (bytesRead === 0) {
        if (BigInt(length) !== info.size)
          throw new Error('The parsed source index changed size while reading')
        return { bytes: buffer.subarray(0, length), info }
      }
      length += bytesRead
      if (length > maxBytes) throw new Error('The parsed source index is too large')
    }
  } finally {
    await file.close()
  }
}

function metadataRevision(info: BigIntStats): string {
  return [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs].join(':')
}

const hostDeps: ArtifactStoreDeps = {
  mkdir: async (path) => {
    await mkdir(path, { recursive: true, mode: 0o700 })
  },
  readFile,
  writeFile: async (path, data) => {
    await writeFile(path, data, { mode: 0o600 })
  },
  rename,
  rm,
  readSourceIndex: readIndexFile,
  readArtifactFile: readIndexFile,
  readArtifactMeta: readIndexFileWithStat,
  withSourceLock: hostSourceLock,
  writeAtomic: hostWriteAtomic,
  // Directory enumeration, mtime and realpath fall through to node:fs when
  // the deps omit them; the injected ports exist for the in-memory fixtures.
}
const decoder = new TextDecoder('utf-8', { fatal: true })
const encoder = new TextEncoder()
const sourceAliasesSchema = z.array(SHA256).max(SOURCE_ALIAS_MAX_ENTRIES)
const sourceTransactionSchema = z
  .object({
    version: z.literal(1),
    revision: z.uuid(),
    records: z.record(SHA256, sourceRecordSchema.nullable()),
    artifacts: z.record(SHA256, sourceAliasesSchema.nullable()),
  })
  .strict()
/** meta.json read ceiling; the schema's 64 MiB fields far exceed a real meta. */
const META_JSON_MAX_BYTES = 256 * 1024
/**
 * Full content-list integrity ceiling. Reader navigation uses a smaller bound.
 */
const CONTENT_LIST_MAX_BYTES = 64 * 1024 * 1024

const taskBase = z.object({
  taskId: z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/),
  createdAt: z.number().nonnegative(),
})
const taskReceipt = z.discriminatedUnion('uploaded', [
  taskBase.extend({ uploaded: z.literal(true) }).strict(),
  taskBase
    .extend({
      uploaded: z.literal(false),
      uploadUrl: z.url().refine((value) => {
        const url = new URL(value)
        return url.protocol === 'https:' && !url.username && !url.password
      }),
    })
    .strict(),
])
type ParseTaskRecord = z.infer<typeof taskReceipt>

export class ParsedArtifactStore {
  private rootEnsured: Promise<void> | undefined
  private readonly sourcePublications = new ConcurrencyGate(1)
  /** Every attempted write advances this; per-generation read caches invalidate on it. */
  #writes = 0
  #activeWrites = 0
  private inventoryCache:
    { readonly generation: number; readonly entries: readonly InventoryEntry[] } | undefined
  private sourceSnapshotCache:
    { readonly revision: string; readonly snapshot: z.infer<typeof sourceIndexSchema> } | undefined
  private readonly sourceSnapshotFlights = new Map<
    string,
    Promise<z.infer<typeof sourceIndexSchema>>
  >()

  constructor(
    public readonly root: string,
    private readonly deps: ArtifactStoreDeps = hostDeps,
  ) {}

  /**
   * Every attempted write advances this. Read-through caches key on it: a
   * store write is the one signal that any earlier read may now be stale,
   * whether or not the write succeeded.
   */
  get writes(): number {
    return this.#writes
  }

  /**
   * Any attempted write invalidates the read caches, whether or not it
   * succeeds: a failed atomic write may still have mutated the target, so
   * every write method opens with this. A new store write path must do the
   * same or the inventory cache goes stale (see the artifact inventory
   * write-generation rule in docs/architecture.md). Source snapshots use
   * the durable journal revision as their cache key and are revalidated
   * after cold reads.
   */
  get stableGeneration(): number | undefined {
    return this.#activeWrites === 0 ? this.#writes : undefined
  }

  private async mutate<T>(write: () => Promise<T>): Promise<T> {
    this.#writes++
    this.#activeWrites++
    this.inventoryCache = undefined
    try {
      return await write()
    } finally {
      this.#activeWrites--
    }
  }

  private ensureRoot(): Promise<void> {
    this.rootEnsured ??= this.deps.mkdir(this.root).catch((error) => {
      this.rootEnsured = undefined
      throw error
    })
    return this.rootEnsured
  }

  private dir(cacheKey: string): string {
    return join(this.root, SHA256.parse(cacheKey))
  }

  private taskPath(cacheKey: string): string {
    return join(this.root, 'tasks', `${SHA256.parse(cacheKey)}.json`)
  }

  private sourceRecordsDirectory(): string {
    return join(this.root, 'sources', 'records')
  }

  private sourceArtifactsDirectory(): string {
    return join(this.root, 'sources', 'artifacts')
  }

  private sourceRecordPath(sourceKey: string): string {
    return join(this.sourceRecordsDirectory(), `${SHA256.parse(sourceKey)}.json`)
  }

  private sourceAliasesPath(cacheKey: string): string {
    return join(this.sourceArtifactsDirectory(), `${SHA256.parse(cacheKey)}.json`)
  }

  private sourceTransactionPath(): string {
    return join(this.root, 'sources', 'transaction.json')
  }

  private sourceRevisionPath(): string {
    return join(this.root, 'sources', 'revision.json')
  }

  private async atomicWrite(
    path: string,
    data: Uint8Array | string,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.deps.writeAtomic(path, data, signal)
  }

  async getTask(cacheKey: string): Promise<ParseTaskRecord | undefined> {
    let bytes: Uint8Array
    try {
      bytes = await this.deps.readFile(this.taskPath(cacheKey))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
    let decoded: unknown
    try {
      decoded = JSON.parse(decoder.decode(bytes))
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
      await this.deleteTask(cacheKey)
      return undefined
    }
    const parsed = taskReceipt.safeParse(decoded)
    if (parsed.success) return parsed.data
    await this.deleteTask(cacheKey)
    return undefined
  }

  async putTask(cacheKey: string, task: ParseTaskRecord): Promise<void> {
    const record = taskReceipt.parse(task)
    await this.mutate(async () => {
      await this.deps.mkdir(join(this.root, 'tasks'))
      await this.atomicWrite(this.taskPath(cacheKey), JSON.stringify(record))
    })
  }

  async deleteTask(cacheKey: string): Promise<void> {
    await this.mutate(() =>
      this.deps.rm(this.taskPath(cacheKey), { recursive: false, force: true }),
    )
  }

  /** Reads never create directories, acquire locks, evict, or repair corrupt data. */
  async get(cacheKey: string): Promise<ParsedArtifact | undefined> {
    const dir = this.dir(cacheKey)
    let meta: z.infer<typeof artifactMetaSchema>
    try {
      meta = artifactMetaSchema.parse(
        JSON.parse(
          decoder.decode(await this.readBounded(join(dir, 'meta.json'), META_JSON_MAX_BYTES)),
        ),
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
    // The declared byte count is the read bound: a truncated `full.md` is an
    // exact-length mismatch, not a silently shortened document. A file that
    // vanished behind a committed meta is an uncommitted artifact — the same
    // miss a missing meta.json is.
    let markdown: string
    try {
      const bytes = await this.readExact(join(dir, 'full.md'), meta.markdownBytes)
      verifyDigest(bytes, meta.markdownSha256)
      markdown = decoder.decode(bytes)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
    if (markdown.trim() === '') throw new Error('The stored parsed artifact is invalid')
    let contentList: string | undefined
    if (meta.files.length === 2) {
      try {
        const bytes = await this.readBounded(join(dir, 'content_list.json'), CONTENT_LIST_MAX_BYTES)
        verifyDigest(bytes, meta.contentListSha256)
        contentList = decoder.decode(bytes)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
        throw error
      }
      if (!Array.isArray(JSON.parse(contentList)))
        throw new Error('The stored parsed content list is invalid')
    }
    const {
      characterCount: _characterCount,
      markdownBytes: _markdownBytes,
      markdownSha256: _markdownHash,
      contentListSha256: _contentHash,
      imageSha256: _imageHashes,
      ...domainMeta
    } = meta
    return { markdown, ...(contentList !== undefined ? { contentList } : {}), meta: domainMeta }
  }

  /** Validate before I/O; meta.json is the artifact's final commit marker. */
  async put(cacheKey: string, artifact: ParsedArtifact): Promise<void> {
    if (artifact.contentList !== undefined && !Array.isArray(JSON.parse(artifact.contentList)))
      throw new Error('The parsed content list is invalid')
    await this.persist(cacheKey, artifact)
  }

  /** Only the archive normalizer produces this semantic content-list type. */
  async putNormalized(
    cacheKey: string,
    artifact: ParsedArtifact & { readonly contentList?: NormalizedContentList },
  ): Promise<void> {
    await this.persist(cacheKey, artifact)
  }

  private async persist(cacheKey: string, artifact: ParsedArtifact): Promise<void> {
    await this.mutate(() => this.writeArtifact(cacheKey, artifact))
  }

  private async writeArtifact(cacheKey: string, artifact: ParsedArtifact): Promise<void> {
    const markdownBytes = encoder.encode(artifact.markdown)
    const contentBytes =
      artifact.contentList === undefined ? undefined : encoder.encode(artifact.contentList)
    const images = artifact.images ?? []
    if (images.length !== (artifact.meta.images?.length ?? 0))
      throw new Error('The parsed artifact image list does not match its payload')
    images.forEach((image, index) => {
      const declared = artifact.meta.images?.[index]
      if (declared === undefined || declared.name !== image.name)
        throw new Error('The parsed artifact image list does not match its payload')
      if (declared.bytes !== image.data.byteLength)
        throw new Error('The parsed artifact image size does not match its metadata')
    })
    const meta = artifactMetaSchema.parse({
      ...artifact.meta,
      // meta.json is the commit marker; every committed artifact carries the
      // Markdown H1 so a tab chip can name the paper without opening it.
      title: artifact.meta.title ?? extractMarkdownTitleOf(artifact.markdown),
      characterCount: artifact.markdown.length,
      markdownBytes: markdownBytes.byteLength,
      markdownSha256: digestOf(markdownBytes),
      ...(contentBytes === undefined ? {} : { contentListSha256: digestOf(contentBytes) }),
      imageSha256: Object.fromEntries(
        (artifact.images ?? []).map((image) => [image.name, digestOf(image.data)]),
      ),
    })
    if (artifact.markdown.trim() === '') throw new Error('The parsed Markdown is empty')
    if ((artifact.contentList !== undefined) !== (meta.files.length === 2))
      throw new Error('The parsed artifact file list does not match its payload')
    const dir = this.dir(cacheKey)
    await this.ensureRoot()
    await this.deps.mkdir(dir)
    await this.atomicWrite(join(dir, 'full.md'), markdownBytes)
    if (contentBytes !== undefined)
      await this.atomicWrite(join(dir, 'content_list.json'), contentBytes)
    if (images.length > 0) {
      // `images/<file>`, exactly the reference the Markdown carries; the name
      // was validated against the meta schema before this write.
      await this.deps.mkdir(join(dir, 'images'))
      for (const image of images) await this.atomicWrite(join(dir, image.name), image.data)
    }
    await this.atomicWrite(join(dir, 'meta.json'), encoder.encode(JSON.stringify(meta)))
  }

  /** Read metadata against the already validated source-index pointer. */
  async metadataFor(
    record: SourceIndexRecord,
    stored?: StoredArtifactMeta,
  ): Promise<z.infer<typeof artifactMetaSchema> | undefined> {
    const candidate = sourceRecordSchema.parse(record)
    let meta = stored?.meta
    if (meta === undefined) {
      try {
        const bytes = await this.readBounded(
          join(this.dir(candidate.cacheKey), 'meta.json'),
          META_JSON_MAX_BYTES,
        )
        meta = artifactMetaSchema.parse(JSON.parse(decoder.decode(bytes)))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
        throw error
      }
    }
    if (
      meta.contentFingerprint !== candidate.fingerprint ||
      meta.generation !== candidate.generation ||
      meta.parser !== candidate.parser ||
      meta.format !== candidate.format
    )
      throw new Error('The parsed artifact does not match its source index')
    return meta
  }

  private async readBounded(path: string, maxBytes: number): Promise<Uint8Array> {
    const bytes = await (this.deps.readArtifactFile?.(path, maxBytes) ?? this.deps.readFile(path))
    if (bytes.byteLength > maxBytes)
      throw new Error('The parsed artifact file exceeds its size ceiling')
    return bytes
  }

  async readLocations(cacheKey: string, digest: string, pageCount?: number) {
    return artifactLocationsOf(await this.readContentList(cacheKey, digest), pageCount)
  }

  async readRegionText(
    cacheKey: string,
    digest: string,
    regions: readonly ZoteroArtifactTextRegion[],
    pageCount?: number,
  ) {
    return artifactRegionTextOf(await this.readContentList(cacheKey, digest), regions, pageCount)
  }

  private async readContentList(cacheKey: string, digest: string): Promise<unknown> {
    try {
      const bytes = await this.readBounded(
        join(this.dir(cacheKey), 'content_list.json'),
        ARTIFACT_LOCATION_FILE_BYTES,
      )
      verifyDigest(bytes, digest)
      return JSON.parse(decoder.decode(bytes))
    } catch {
      // An unavailable coordinate index still allows reading the verified Markdown.
      return undefined
    }
  }

  /** Read exactly `byteCount` bytes: a shorter answer is a truncated artifact. */
  private async readExact(path: string, byteCount: number): Promise<Uint8Array> {
    const bytes = await this.readBounded(path, byteCount)
    if (bytes.byteLength !== byteCount)
      throw new Error('The stored parsed artifact does not match its metadata')
    return bytes
  }

  async readMarkdown(
    cacheKey: string,
    characterCount: number,
    byteCount: number,
    sha256: string,
  ): Promise<string> {
    const bytes = await this.readBounded(join(this.dir(cacheKey), 'full.md'), byteCount)
    try {
      verifyDigest(bytes, sha256)
      const text = decoder.decode(bytes)
      if (bytes.byteLength === byteCount && text.trim() !== '' && text.length === characterCount)
        return text
    } catch (cause) {
      throw new InvalidArtifactMarkdown('The stored parsed Markdown does not match its metadata', {
        cause,
      })
    }
    throw new InvalidArtifactMarkdown('The stored parsed Markdown does not match its metadata')
  }

  /** The caller supplies metadata captured by its source-bound read snapshot. */
  async readImage(
    cacheKey: string,
    name: string,
    captured?: z.infer<typeof artifactMetaSchema>,
  ): Promise<
    { readonly data: Uint8Array; readonly mediaType: ZoteroArtifactImageMediaType } | undefined
  > {
    let meta = captured
    if (meta === undefined) {
      try {
        meta = artifactMetaSchema.parse(
          JSON.parse(
            decoder.decode(
              await this.readBounded(join(this.dir(cacheKey), 'meta.json'), META_JSON_MAX_BYTES),
            ),
          ),
        )
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
        throw error
      }
    }
    const declared = meta.images?.find((image) => image.name === name)
    if (declared === undefined) return undefined
    let data: Uint8Array
    try {
      data = await this.readBounded(join(this.dir(cacheKey), declared.name), declared.bytes)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
    if (data.byteLength !== declared.bytes)
      throw new Error('The stored parsed image does not match its metadata')
    verifyDigest(data, meta.imageSha256[declared.name])
    return { data, mediaType: declared.mediaType }
  }

  private async readSourceBytes(path: string): Promise<Uint8Array> {
    const bytes =
      this.deps.readSourceIndex !== undefined
        ? await this.deps.readSourceIndex(path, SOURCE_TRANSACTION_MAX_BYTES)
        : await this.deps.readFile(path)
    if (bytes.byteLength > SOURCE_TRANSACTION_MAX_BYTES)
      throw new Error('The parsed source record is too large')
    return bytes
  }

  private async sourceRecordLocked(sourceKey: string): Promise<SourceIndexRecord | undefined> {
    try {
      return sourceRecordSchema.parse(
        JSON.parse(decoder.decode(await this.readSourceBytes(this.sourceRecordPath(sourceKey)))),
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }

  private async sourceAliasesLocked(cacheKey: string): Promise<string[]> {
    try {
      return sourceAliasesSchema.parse(
        JSON.parse(decoder.decode(await this.readSourceBytes(this.sourceAliasesPath(cacheKey)))),
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
  }

  private async sourceTransaction(): Promise<z.infer<typeof sourceTransactionSchema> | undefined> {
    try {
      return sourceTransactionSchema.parse(
        JSON.parse(decoder.decode(await this.readSourceBytes(this.sourceTransactionPath()))),
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }

  /** A committed journal is replayed before the writer releases its publication lock. */
  private async replaySourceTransaction(): Promise<void> {
    const transaction = await this.sourceTransaction()
    if (transaction === undefined) return
    await this.deps.mkdir(this.sourceRecordsDirectory())
    await this.deps.mkdir(this.sourceArtifactsDirectory())
    for (const [key, record] of Object.entries(transaction.records)) {
      const path = this.sourceRecordPath(key)
      if (record === null) await this.deps.rm(path, { recursive: false, force: true })
      else await this.atomicWrite(path, JSON.stringify(record))
    }
    for (const [cacheKey, aliases] of Object.entries(transaction.artifacts)) {
      const path = this.sourceAliasesPath(cacheKey)
      if (aliases === null || aliases.length === 0)
        await this.deps.rm(path, { recursive: false, force: true })
      else await this.atomicWrite(path, JSON.stringify(aliases))
    }
    await this.atomicWrite(
      this.sourceRevisionPath(),
      JSON.stringify({ revision: transaction.revision }),
    )
    await this.deps.rm(this.sourceTransactionPath(), { recursive: false, force: true })
  }

  private async commitSourceTransaction(
    records: Readonly<Record<string, SourceIndexRecord | null>>,
    artifacts: Readonly<Record<string, readonly string[] | null>>,
    signal?: AbortSignal,
  ): Promise<void> {
    const transaction = sourceTransactionSchema.parse({
      version: 1,
      revision: randomUUID(),
      records,
      artifacts,
    })
    const bytes = encoder.encode(JSON.stringify(transaction))
    if (bytes.byteLength > SOURCE_TRANSACTION_MAX_BYTES)
      throw new Error('The parsed source transaction is too large')
    signal?.throwIfAborted()
    await this.atomicWrite(this.sourceTransactionPath(), bytes, signal)
    await this.replaySourceTransaction()
  }

  private async sourceSnapshot(
    transaction: z.infer<typeof sourceTransactionSchema> | undefined,
  ): Promise<z.infer<typeof sourceIndexSchema>> {
    const directory = this.sourceRecordsDirectory()
    let names: readonly string[]
    try {
      if (this.deps.readdir === undefined) await requireRegular(directory, true)
      names = this.deps.readdir ? await this.deps.readdir(directory) : await readdir(directory)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') names = []
      else throw error
    }
    const sources: Record<string, SourceIndexRecord> = {}
    const files: Array<{ readonly key: string }> = []
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const key = SHA256.safeParse(name.slice(0, -5))
      if (!key.success) continue
      files.push({ key: key.data })
    }
    let nextFile = 0
    let stopped = false
    const readWorker = async () => {
      while (!stopped && nextFile < files.length) {
        const { key } = files[nextFile++]!
        if (transaction !== undefined && Object.hasOwn(transaction.records, key)) continue
        try {
          if (this.deps.readdir === undefined) {
            const info = await lstat(this.sourceRecordPath(key))
            if (info.isSymbolicLink() || !info.isFile()) continue
          }
          const record = await this.sourceRecordLocked(key)
          if (record !== undefined) sources[key] = record
        } catch (error) {
          stopped = true
          throw error
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(8, files.length) }, readWorker))
    for (const [key, record] of Object.entries(transaction?.records ?? {})) {
      if (record === null) delete sources[key]
      else sources[key] = record
    }
    const parsed = sourceIndexSchema.parse({ version: 2, sources })
    for (const record of Object.values(parsed.sources)) {
      Object.freeze(record.stamp)
      Object.freeze(record)
    }
    Object.freeze(parsed.sources)
    return Object.freeze(parsed)
  }

  /** The whole validated index; management lists from this rather than per-target probes. */
  async snapshot(): Promise<z.infer<typeof sourceIndexSchema>> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const before = await this.sourceRevisionState()
      const { revision } = before
      if (revision !== undefined && this.sourceSnapshotCache?.revision === revision)
        return this.sourceSnapshotCache.snapshot
      let flight = revision === undefined ? undefined : this.sourceSnapshotFlights.get(revision)
      if (flight === undefined) {
        flight = this.sourceSnapshot(before.transaction)
        if (revision !== undefined) this.sourceSnapshotFlights.set(revision, flight)
      }
      let snapshot: z.infer<typeof sourceIndexSchema>
      try {
        snapshot = await flight
      } finally {
        if (revision !== undefined && this.sourceSnapshotFlights.get(revision) === flight)
          this.sourceSnapshotFlights.delete(revision)
      }
      const { revision: current } = await this.sourceRevisionState()
      if (revision === current) {
        this.sourceSnapshotCache = revision === undefined ? undefined : { revision, snapshot }
        return snapshot
      }
    }
    throw new Error('The parsed source index changed repeatedly while reading its snapshot')
  }

  /** Read a committed artifact's meta without an index record; undefined when absent. */
  async metaFor(cacheKey: string): Promise<StoredArtifactMeta | undefined> {
    const path = join(this.dir(cacheKey), 'meta.json')
    try {
      if (this.deps.readArtifactMeta !== undefined) {
        const { bytes, info } = await this.deps.readArtifactMeta(path, META_JSON_MAX_BYTES)
        const meta = parseArtifactMetadata(bytes)
        return {
          meta,
          committedAt: Number(info.mtimeNs) / 1e6,
          fileRevision: metadataRevision(info),
        }
      }
      const meta = parseArtifactMetadata(await this.readBounded(path, META_JSON_MAX_BYTES))
      const info = this.deps.stat
        ? await this.deps.stat(path)
        : { mtimeMs: (await stat(path)).mtimeMs }
      return { meta, committedAt: info.mtimeMs }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }

  /** Check that `meta.json` has not changed since the inventory read. */
  async metadataMatches(
    cacheKey: string,
    expected: StoredArtifactMeta | undefined,
  ): Promise<boolean> {
    if (
      this.deps.readArtifactMeta === undefined ||
      (expected !== undefined && expected.fileRevision === undefined)
    ) {
      const current = await this.metaFor(cacheKey)
      return expected === undefined
        ? current === undefined
        : current?.meta.generation === expected.meta.generation &&
            current.meta.markdownSha256 === expected.meta.markdownSha256
    }
    const path = join(this.dir(cacheKey), 'meta.json')
    try {
      await sourceDirectory(path)
      const info = await lstat(path, { bigint: true })
      return info.isFile() && metadataRevision(info) === expected?.fileRevision
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return expected === undefined
      throw error
    }
  }

  /** A cheap fence for already verified Markdown, including writes by another store. */
  async markdownRevision(cacheKey: string): Promise<string | undefined> {
    return await this.fileRevision(join(this.dir(cacheKey), 'full.md'))
  }

  /** Recheck source mappings cheaply after reading a captured source revision. */
  async sourceIndexRevision(): Promise<string | undefined> {
    return (await this.sourceRevisionState()).revision
  }

  private async sourceRevisionState(): Promise<{
    readonly revision: string | undefined
    readonly transaction: z.infer<typeof sourceTransactionSchema> | undefined
  }> {
    const transaction = await this.sourceTransaction()
    if (transaction !== undefined) return { revision: transaction.revision, transaction }
    try {
      const value = JSON.parse(
        decoder.decode(await this.readSourceBytes(this.sourceRevisionPath())),
      )
      return { revision: z.object({ revision: z.uuid() }).parse(value).revision, transaction }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        return { revision: undefined, transaction }
      throw error
    }
  }

  private async fileRevision(path: string): Promise<string | undefined> {
    try {
      await sourceDirectory(path)
      const info = await lstat(path, { bigint: true })
      return info.isFile() ? metadataRevision(info) : undefined
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }

  /** Directory names are cache keys; a symlink or unexpected root is refused. */
  async listArtifactDirectories(): Promise<readonly string[]> {
    let entries: readonly string[]
    try {
      entries = this.deps.readdir ? await this.deps.readdir(this.root) : await readdir(this.root)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    const result: string[] = []
    for (const entry of entries) {
      if (!SHA256.safeParse(entry).success) continue
      const path = join(this.root, entry)
      if (this.deps.readdir !== undefined) {
        // An injected directory port owns its own safety checks; the in-memory
        // fixture has no real directory entries to lstat.
        result.push(entry)
        continue
      }
      const info = await lstat(path)
      if (info.isSymbolicLink() || !info.isDirectory()) continue
      const real = this.deps.realpath ? await this.deps.realpath(path) : await realpath(path)
      if (resolve(real) !== resolve(path)) continue
      result.push(entry)
    }
    return result
  }

  /**
   * One pass over the index: every artifact id with its record and all alias
   * keys, redirect aliases included. Management lists and discards group from
   * this instead of rescanning the index per artifact.
   */
  async groupByArtifact(
    snapshot?: Awaited<ReturnType<ParsedArtifactStore['snapshot']>>,
  ): Promise<ReadonlyMap<string, ArtifactGroup>> {
    const groups = new Map<string, { record?: SourceIndexRecord; aliases: string[] }>()
    for (const [key, record] of Object.entries((snapshot ?? (await this.snapshot())).sources)) {
      const group = groups.get(record.cacheKey) ?? { aliases: [] }
      group.record ??= record
      group.aliases.push(key)
      groups.set(record.cacheKey, group)
    }
    return groups
  }

  /**
   * Every committed artifact, both index-backed and orphaned directories,
   * with its cached meta. Cached between writes: a page flip, refresh or
   * discard-driven refetch re-reads nothing until the store is written again.
   */
  async inventory(
    signal?: AbortSignal,
    provided?: Awaited<ReturnType<ParsedArtifactStore['snapshot']>>,
    fresh = false,
  ): Promise<readonly InventoryEntry[]> {
    const generation = this.stableGeneration
    const cached = this.inventoryCache
    if (!fresh && cached !== undefined && cached.generation === generation) return cached.entries
    const snapshot = provided ?? (await this.snapshot())
    const ids = new Set<string>([
      ...Object.values(snapshot.sources).map((record) => record.cacheKey),
      ...(await this.listArtifactDirectories()),
    ])
    const entries = await mapWithConcurrency(
      [...ids],
      8,
      async (id, signal) => {
        signal.throwIfAborted()
        try {
          const stored = await this.metaFor(id)
          return stored === undefined ? { cacheKey: id } : { cacheKey: id, stored }
        } catch (error) {
          if (signal.aborted) throw error
          return {
            cacheKey: id,
            failureMessage: error instanceof Error ? error.message : String(error),
          }
        }
      },
      { signal },
    )
    if (generation !== undefined && generation === this.stableGeneration)
      this.inventoryCache = { generation, entries }
    return entries
  }

  /** Whether the artifact directory exists as a regular, expected filesystem entry. */
  async hasArtifactDirectory(cacheKey: string): Promise<boolean> {
    const name = SHA256.parse(cacheKey)
    const path = join(this.root, name)
    try {
      if (this.deps.readdir !== undefined) {
        // An injected directory port owns its own safety checks; presence is
        // answered by the same enumeration the inventory uses.
        return (await this.deps.readdir(this.root)).includes(name)
      }
      const info = await lstat(path)
      if (info.isSymbolicLink() || !info.isDirectory()) return false
      const real = this.deps.realpath ? await this.deps.realpath(path) : await realpath(path)
      return resolve(real) === resolve(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
      throw error
    }
  }

  /**
   * Remove one committed artifact under the source-index lock. The caller
   * has reserved and drained its generation; the lock serializes other index
   * edits. Remove aliases first, then the directory and task receipt.
   */
  async discardArtifact(
    cacheKey: string,
    signal?: AbortSignal,
    afterDiscard?: () => Promise<void>,
  ): Promise<number> {
    SHA256.parse(cacheKey)
    signal?.throwIfAborted()
    return await this.mutate(() =>
      this.withSourcePublicationLock(async () => {
        signal?.throwIfAborted()
        const removedAliases = await this.deleteSourcesLocked([cacheKey], signal)
        if (await this.hasArtifactDirectory(cacheKey))
          await this.removeArtifactDir(cacheKey, signal)
        await this.deleteTask(cacheKey)
        await afterDiscard?.()
        return removedAliases
      }, signal),
    )
  }

  /** Serialize a derived index update with source publication and artifact deletion. */
  async withSourcePublicationLock<T>(
    operation: () => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    signal?.throwIfAborted()
    await this.ensureRoot()
    await this.deps.mkdir(join(this.root, 'sources'))
    const release = await this.sourcePublications.acquire(signal).catch((error) => {
      signal?.throwIfAborted()
      throw error
    })
    try {
      signal?.throwIfAborted()
      return await (this.deps.withSourceLock ?? withFileLock)(
        this.sourceTransactionPath(),
        operation,
        {
          waitMs: 60_000,
          ...(signal !== undefined ? { signal } : {}),
        },
      )
    } finally {
      release()
    }
  }

  /** Remove every alias of one artifact; the caller holds the publication lock. */
  private async deleteSourcesLocked(
    cacheKeys: readonly string[],
    signal?: AbortSignal,
  ): Promise<number> {
    const keys = new Set(cacheKeys.map((key) => SHA256.parse(key)))
    if (keys.size === 0) return 0
    signal?.throwIfAborted()
    await this.replaySourceTransaction()
    const records: Record<string, SourceIndexRecord | null> = {}
    const artifacts: Record<string, readonly string[] | null> = {}
    let removed = 0
    for (const cacheKey of keys) {
      const aliases = await this.sourceAliasesLocked(cacheKey)
      artifacts[cacheKey] = null
      for (const key of aliases) {
        const record = await this.sourceRecordLocked(key)
        if (record?.cacheKey === cacheKey) {
          records[key] = null
          removed++
        }
      }
    }
    if (Object.keys(artifacts).length === 0) return 0
    await this.commitSourceTransaction(records, artifacts, signal)
    return removed
  }

  /** Remove the artifact directory; the caller has already retired its readers. */
  private async removeArtifactDir(cacheKey: string, signal?: AbortSignal): Promise<void> {
    const path = this.dir(cacheKey)
    signal?.throwIfAborted()
    if (this.deps.readdir === undefined) {
      const info = await lstat(path)
      if (info.isSymbolicLink() || !info.isDirectory())
        throw new Error('The parsed artifact directory is not a regular directory')
      const real = this.deps.realpath ? await this.deps.realpath(path) : await realpath(path)
      if (resolve(real) !== resolve(path))
        throw new Error('The parsed artifact directory is not the expected path')
    }
    signal?.throwIfAborted()
    await this.deps.rm(path, { recursive: true, force: true })
  }

  /** A journal commits all primary and verified aliases without rewriting unrelated sources. */
  async putSources(
    sourceKeys: readonly string[],
    record: SourceIndexRecord,
    signal?: AbortSignal,
    isCurrentGeneration?: () => Promise<boolean>,
  ): Promise<void> {
    const keys = [...new Set(sourceKeys.map((key) => SHA256.parse(key)))]
    if (keys.length === 0) throw new Error('A source publication requires at least one identity')
    const value = sourceRecordSchema.parse(record)
    signal?.throwIfAborted()
    await this.mutate(() =>
      this.withSourcePublicationLock(async () => {
        signal?.throwIfAborted()
        if (isCurrentGeneration !== undefined && !(await isCurrentGeneration()))
          throw new ZoteroError(
            'The parse generation was superseded by a newer submission.',
            ZOTERO_ENRICHMENT_OPERATION_CONFLICT,
          )
        await this.replaySourceTransaction()
        const records: Record<string, SourceIndexRecord | null> = {}
        const artifactAliases = new Map<string, Set<string>>()
        const aliasesFor = async (cacheKey: string): Promise<Set<string>> => {
          const current = artifactAliases.get(cacheKey)
          if (current !== undefined) return current
          const aliases = new Set(await this.sourceAliasesLocked(cacheKey))
          artifactAliases.set(cacheKey, aliases)
          return aliases
        }
        for (const key of keys) {
          const previous = await this.sourceRecordLocked(key)
          if (previous !== undefined && previous.cacheKey !== value.cacheKey)
            (await aliasesFor(previous.cacheKey)).delete(key)
          const nextAliases = await aliasesFor(value.cacheKey)
          nextAliases.add(key)
          records[key] = value
        }
        const artifacts = Object.fromEntries(
          [...artifactAliases].map(([cacheKey, aliases]) => [cacheKey, [...aliases].sort()]),
        )
        await this.commitSourceTransaction(records, artifacts, signal)
      }, signal),
    )
  }

  async putSource(
    sourceKey: string,
    record: SourceIndexRecord,
    signal?: AbortSignal,
  ): Promise<void> {
    await this.putSources([sourceKey], record, signal)
  }

  async sourceRecord(sourceKey: string): Promise<SourceIndexRecord | undefined> {
    const key = SHA256.parse(sourceKey)
    const transaction = await this.sourceTransaction()
    if (transaction !== undefined && Object.hasOwn(transaction.records, key))
      return transaction.records[key] ?? undefined
    return await this.sourceRecordLocked(key)
  }

  /**
   * The caller may have already read the candidate before probing its source,
   * and may carry the meta that read produced, so one lookup reads meta.json
   * once. Without a captured meta the record's own meta is read here.
   */
  async artifactFor(
    record: SourceIndexRecord,
    captured?: StoredArtifactMeta,
  ): Promise<ParsedArtifact | undefined> {
    const candidate = sourceRecordSchema.parse(record)
    // The index-validated read: the record's fingerprint, generation, parser
    // and format are checked against the artifact meta, and readMarkdown
    // enforces the meta's own byte and character counts. The artifact's
    // content list is never part of this contract, so its file is not read.
    let meta: z.infer<typeof artifactMetaSchema> | undefined
    if (
      captured !== undefined &&
      captured.meta.contentFingerprint === candidate.fingerprint &&
      captured.meta.generation === candidate.generation &&
      captured.meta.parser === candidate.parser &&
      captured.meta.format === candidate.format
    ) {
      meta = captured.meta
    } else {
      meta = await this.metadataFor(candidate)
      if (meta === undefined) return undefined
    }
    const markdown = await this.readMarkdown(
      candidate.cacheKey,
      meta.characterCount,
      meta.markdownBytes,
      meta.markdownSha256,
    )
    const {
      characterCount: _characterCount,
      markdownBytes: _markdownBytes,
      markdownSha256: _markdownHash,
      contentListSha256: _contentHash,
      imageSha256: _imageHashes,
      ...domainMeta
    } = meta
    return { markdown, meta: domainMeta }
  }

  async lookupSource(
    sourceKey: string,
    stamp: FulltextSourceStamp,
  ): Promise<ParsedArtifact | undefined> {
    const record = await this.sourceRecord(sourceKey)
    if (record === undefined || !stampMatches(record.stamp, stamp)) return undefined
    return await this.artifactFor(record)
  }
}
