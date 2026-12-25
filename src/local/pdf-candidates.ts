import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { basename, win32 } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { PdfCandidate } from '../ambiguity.js'
import { normalizeAttachmentRecord } from '../attachments.js'
import { acquireSlot, ConcurrencyGate, mapWithConcurrency } from '../concurrency.js'
import {
  ZoteroError,
  ZOTERO_FILE_MISSING,
  ZOTERO_FILE_UNREADABLE,
  ZOTERO_NO_ATTACHMENT,
  ZOTERO_NO_FULLTEXT,
  ZOTERO_UNEXPECTED,
} from '../errors.js'
import type { ZoteroHttpClient } from '../http-client.js'
import { asRecord, asString } from '../json.js'
import { isPdfContentType } from '../media-types.js'
import { raceWithSignal } from '../race-signal.js'
import { libraryPrefix, parseSupportedRef, refForLibrary, formatRef } from '../refs.js'
import type { SupportedLocalLibrary } from '../types.js'
import { resolveAttachmentRow } from './attachment-location.js'
import { childPages } from './children-wire.js'
import { assertServedObjectKey, assertServerIdMatches, serverIdFromHeaders } from './identity.js'
import type { PathResolutionDeps } from './path-resolution.js'
import { fetchFulltext } from './retrieve-fulltext.js'
import type { FulltextEnhancer } from './fulltext-enhancer.js'

const PDF_BYTES_LIMIT = 64 * 1024 * 1024
const PDF_PROBE_TIMEOUT_MS = 10_000

type FileFacts = Pick<PdfCandidate, 'bytes' | 'pages' | 'fingerprint' | 'metadataReason'>

async function pdfPageCount(
  contents: Uint8Array,
  signal: AbortSignal,
): Promise<Pick<FileFacts, 'pages' | 'metadataReason'>> {
  const worker = new Worker(
    new URL(
      import.meta.url.endsWith('.ts') ? './pdf-page-count-worker.ts' : './pdf-page-count-worker.js',
      import.meta.url,
    ),
    {
      workerData: contents,
      transferList: [contents.buffer as ArrayBuffer],
      resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 16 },
      execArgv: [],
    },
  )
  try {
    const result = await raceWithSignal(
      new Promise<unknown>((resolve, reject) => {
        worker.once('message', resolve)
        worker.once('error', reject)
        worker.once('exit', () =>
          reject(new Error('PDF page-count worker exited before answering.')),
        )
      }),
      signal,
    )
    const facts = asRecord(result)
    const pages = facts?.pages
    if (typeof pages === 'number' && Number.isSafeInteger(pages) && pages > 0) return { pages }
    return {
      metadataReason: asString(facts?.reason) ?? 'The PDF did not report a valid page count.',
    }
  } finally {
    await worker.terminate()
  }
}

async function inspectPdf(
  path: string,
  outer: AbortSignal,
  gate: ConcurrencyGate,
): Promise<FileFacts> {
  const release = await acquireSlot(gate, outer)
  const deadline = AbortSignal.timeout(PDF_PROBE_TIMEOUT_MS)
  const signal = AbortSignal.any([outer, deadline])
  let bytes: number | undefined
  let fingerprint: string | undefined
  try {
    const handle = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    )
    let contents: Uint8Array
    try {
      const before = await handle.stat({ bigint: true })
      if (!before.isFile()) return { metadataReason: 'The attachment is not a regular file.' }
      if (before.size > BigInt(Number.MAX_SAFE_INTEGER))
        return { metadataReason: 'The file size exceeds the representable range.' }
      bytes = Number(before.size)
      if (bytes > PDF_BYTES_LIMIT)
        return { bytes, metadataReason: 'The PDF exceeds the 64 MiB metadata read limit.' }
      contents = new Uint8Array(bytes + 1)
      let length = 0
      while (length < contents.length) {
        signal.throwIfAborted()
        const { bytesRead } = await handle.read(contents, length, contents.length - length, length)
        if (bytesRead === 0) break
        length += bytesRead
      }
      const after = await handle.stat({ bigint: true })
      if (length !== bytes || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs)
        return { metadataReason: 'The file changed during the read.' }
      contents = contents.subarray(0, bytes)
      fingerprint = createHash('sha256').update(contents).digest('hex')
    } finally {
      await handle.close()
    }
    signal.throwIfAborted()
    return { bytes, fingerprint, ...(await pdfPageCount(contents, signal)) }
  } catch (error) {
    outer.throwIfAborted()
    const code = (error as NodeJS.ErrnoException).code
    const reason = deadline.aborted
      ? 'The PDF metadata read timed out.'
      : code === 'ENOENT'
        ? 'The file is missing.'
        : code === 'ELOOP'
          ? 'The attachment resolves to a symbolic link.'
          : fingerprint === undefined
            ? 'The file could not be read.'
            : 'The PDF page tree could not be parsed.'
    return {
      ...(bytes === undefined ? {} : { bytes }),
      ...(fingerprint === undefined ? {} : { fingerprint }),
      metadataReason: reason,
    }
  } finally {
    release()
  }
}

export async function pdfCandidates(
  deps: {
    client: ZoteroHttpClient
    pathResolution: PathResolutionDeps
    concurrency: number
    enhancer?: FulltextEnhancer
    /** Per-provider PDF probe slots; omitted callers get a call-local gate. */
    pdfReadGate?: ConcurrencyGate
  },
  parent: string,
  signal: AbortSignal,
  selected?: string,
): Promise<PdfCandidate[]> {
  const pdfReadGate = deps.pdfReadGate ?? new ConcurrencyGate(2)
  const parentRef = parseSupportedRef(parent, ['item'])
  const { key } = parentRef
  const library = parentRef.library as SupportedLocalLibrary
  const prefix = libraryPrefix(library)
  const parentResponse = await deps.client.getJson<unknown>(`${prefix}/items/${key}`, undefined, {
    serverId: parentRef.serverId,
    signal,
  })
  assertServedObjectKey(parentResponse.json, key, 'PDF parent')
  const parentData = asRecord(asRecord(parentResponse.json)?.data)
  if (
    parentData?.deleted === true ||
    parentData?.deleted === 1 ||
    !parentData?.itemType ||
    ['attachment', 'note', 'annotation'].includes(String(parentData.itemType))
  )
    throw new ZoteroError(
      'The PDF parent is not an active bibliographic item.',
      ZOTERO_NO_ATTACHMENT,
    )
  let serverId = serverIdFromHeaders(parentResponse.headers)
  assertServerIdMatches(serverId, parentRef.serverId)
  const selectedRef =
    selected === undefined ? undefined : parseSupportedRef(selected, ['attachment'])
  assertServerIdMatches(serverId, selectedRef?.serverId)
  const rows = new Map<string, unknown>()
  for await (const page of childPages(deps, {
    key,
    library,
    kind: 'attachments',
    serverId,
    signal,
  })) {
    serverId ??= page.serverId
    for (const row of page.rows) {
      const data = asRecord(asRecord(row)?.data)
      if (data?.itemType !== 'attachment' || data.parentItem !== key)
        throw new ZoteroError(
          'Zotero returned an attachment outside the requested parent.',
          ZOTERO_UNEXPECTED,
        )
      if (data.deleted === true || data.deleted === 1) continue
      const attachment = normalizeAttachmentRecord(row)
      const namedPdf =
        !attachment.contentType &&
        (/\.pdf$/iu.test(asString(data.filename) ?? '') || /\.pdf$/iu.test(attachment.title))
      if (!isPdfContentType(attachment.contentType) && !namedPdf) continue
      if (rows.has(attachment.key))
        throw new ZoteroError('Zotero repeated a PDF candidate.', ZOTERO_UNEXPECTED)
      rows.set(attachment.key, row)
    }
  }
  const selectedKey = selectedRef?.key
  return mapWithConcurrency(
    [...rows].filter(([key]) => selectedKey === undefined || key === selectedKey),
    deps.concurrency,
    async ([key, row], poolSignal): Promise<PdfCandidate> => {
      const attachment = normalizeAttachmentRecord(row)
      const item = asRecord(row)
      const data = asRecord(item?.data)
      const ref = refForLibrary(library, 'attachment', key, serverId)
      const filename = asString(data?.filename)
      const version = item?.version ?? data?.version
      const base = {
        ref: formatRef(ref),
        title: attachment.title || 'Untitled PDF',
        ...(filename ? { filename: win32.basename(basename(filename)) } : {}),
        ...(typeof version === 'number' && Number.isSafeInteger(version) ? { version } : {}),
      }
      let index: PdfCandidate['index'] = 'unknown'
      let indexReason: string | undefined
      try {
        const payload = await fetchFulltext(deps, key, library, serverId, poolSignal)
        index = payload.content.trim() ? 'indexed' : 'unindexed'
      } catch (error) {
        poolSignal.throwIfAborted()
        if (error instanceof ZoteroError && error.code === ZOTERO_NO_FULLTEXT) index = 'unindexed'
        else if (
          error instanceof ZoteroError &&
          ['ZOTERO_RESPONSE_TOO_LARGE', 'ZOTERO_TIMEOUT'].includes(error.code)
        )
          indexReason = error.code
        else throw error
      }
      const facts = { ...base, index, ...(indexReason === undefined ? {} : { indexReason }) }
      try {
        const location = await resolveAttachmentRow(deps, ref, row, poolSignal)
        if (location.kind === 'url')
          return {
            ...facts,
            source: 'url',
            sourceRevision: createHash('sha256').update(location.url).digest('hex'),
            metadataReason: 'A remote file is not fetched during selection.',
          }
        const file = await inspectPdf(location.path, poolSignal, pdfReadGate)
        const artifact =
          file.fingerprint === undefined
            ? undefined
            : await deps.enhancer?.lookupLocalArtifactFacts?.(
                facts.ref,
                file.fingerprint,
                poolSignal,
              )
        return {
          ...facts,
          source: 'file',
          ...file,
          ...(artifact === undefined ? {} : { artifactId: artifact.artifactId }),
        }
      } catch (error) {
        poolSignal.throwIfAborted()
        if (
          error instanceof ZoteroError &&
          (
            [ZOTERO_FILE_MISSING, ZOTERO_FILE_UNREADABLE, ZOTERO_NO_ATTACHMENT] as readonly string[]
          ).includes(error.code)
        )
          return { ...facts, source: 'unavailable', metadataReason: error.code }
        throw error
      }
    },
    { signal },
  )
}
