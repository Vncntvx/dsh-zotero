/**
 * PDF candidate enumeration: parent validation, row filtering, full-text index
 * state, linked-URL and on-disk file facts, and unavailable attachment mapping.
 */
import { mkdtemp, mkdir, open, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  ZoteroError,
  ZOTERO_NO_ATTACHMENT,
  ZOTERO_RESPONSE_TOO_LARGE,
  ZOTERO_TIMEOUT,
  ZOTERO_UNEXPECTED,
} from '../../src/errors.ts'
import { pdfCandidates } from '../../src/local/pdf-candidates.ts'
import { formatRef, refForLibrary } from '../../src/refs.ts'

const LIB = { type: 'user' as const, id: 0 }
const PARENT = 'PARENT01'
const parentRef = formatRef(refForLibrary(LIB, 'item', PARENT))

function headers(extra: Record<string, string> = {}) {
  return new Headers({
    'Total-Results': '2',
    'Zotero-Library-Version': '1',
    'Zotero-Server-ID': 'S1',
    ...extra,
  })
}

function row(key: string, data: Record<string, unknown> = {}) {
  return {
    key,
    version: 1,
    data: {
      key,
      itemType: 'attachment',
      parentItem: PARENT,
      contentType: 'application/pdf',
      filename: `${key}.pdf`,
      ...data,
    },
  }
}

function clientWith(options: {
  parent?: Record<string, unknown>
  rows?: unknown[]
  fulltext?: (key: string) => unknown
  fileUrl?: (key: string) => string
}) {
  return {
    getJson: vi.fn(async (url: string, params?: URLSearchParams) => {
      if (url.endsWith(`/items/${PARENT}`))
        return {
          json: {
            key: PARENT,
            data: { key: PARENT, itemType: 'journalArticle', ...options.parent },
          },
          headers: headers(),
        }
      if (url.endsWith(`/items/${PARENT}/children`)) {
        expect(params?.get('itemType')).toBe('attachment')
        return {
          json: options.rows ?? [],
          headers: headers({ 'Total-Results': String((options.rows ?? []).length) }),
        }
      }
      const fulltext = /\/items\/([^/]+)\/fulltext$/.exec(url)
      if (fulltext) {
        const result = options.fulltext?.(fulltext[1]!)
        if (result instanceof Error) throw result
        return { json: result ?? { content: 'indexed text' }, headers: headers() }
      }
      throw new Error(`unexpected getJson ${url}`)
    }),
    get: vi.fn(async (url: string) => {
      const key = /\/items\/([^/]+)\/file\/view\/url$/.exec(url)?.[1] ?? ''
      return { body: options.fileUrl?.(key) ?? 'file:///nonexistent', headers: headers() }
    }),
  }
}

function deps(client: unknown, extra: Record<string, unknown> = {}) {
  return {
    client: client as never,
    pathResolution: {},
    concurrency: 2,
    ...extra,
  }
}

describe('pdfCandidates parent and attachment filtering', () => {
  it('rejects missing, deleted, note and attachment parents', async () => {
    const signal = new AbortController().signal
    for (const parent of [
      { deleted: 1 },
      { itemType: 'note' },
      { itemType: 'attachment' },
      { itemType: undefined },
    ]) {
      const client = clientWith({ parent: parent as Record<string, unknown> })
      await expect(pdfCandidates(deps(client), parentRef, signal)).rejects.toMatchObject({
        code: ZOTERO_NO_ATTACHMENT,
      })
    }
  })

  it('skips deleted and non-PDF rows and rejects rows outside the parent or duplicates', async () => {
    const signal = new AbortController().signal
    const rows = [
      row('ATT00001', { deleted: true }),
      row('ATT00002', { contentType: 'text/plain', filename: 'x.txt', title: 'x' }),
      row('ATT00003', { contentType: undefined, filename: undefined, title: 'named.PDF' }),
    ]
    const client = clientWith({
      rows,
      fileUrl: () => 'https://example.org/named.pdf',
    })
    const result = await pdfCandidates(deps(client), parentRef, signal)
    expect(result.map((entry) => entry.ref)).toEqual([
      formatRef(refForLibrary(LIB, 'attachment', 'ATT00003', 'S1')),
    ])
    expect(result[0]).toMatchObject({ title: 'named.PDF', source: 'url', index: 'indexed' })

    const foreign = row('ATT00004', { parentItem: 'OTHER001' })
    await expect(
      pdfCandidates(deps(clientWith({ rows: [foreign] })), parentRef, signal),
    ).rejects.toMatchObject({ code: ZOTERO_UNEXPECTED })
    await expect(
      pdfCandidates(
        deps(clientWith({ rows: [row('ATT00005'), row('ATT00005')] })),
        parentRef,
        signal,
      ),
    ).rejects.toMatchObject({ code: ZOTERO_UNEXPECTED })
  })

  it('filters to a selected attachment and validates its ref', async () => {
    const signal = new AbortController().signal
    const first = row('ATT00001')
    const second = row('ATT00002')
    const client = clientWith({ rows: [first, second], fileUrl: () => 'https://example.org/a.pdf' })
    const selected = formatRef(refForLibrary(LIB, 'attachment', 'ATT00002'))
    const result = await pdfCandidates(deps(client), parentRef, signal, selected)
    expect(result).toHaveLength(1)
    expect(result[0]!.ref).toContain('ATT00002')
    expect(result[0]!.filename).toBe('ATT00002.pdf')
    await expect(
      pdfCandidates(deps(clientWith({ rows: [first] })), parentRef, signal, 'invalid'),
    ).rejects.toThrow()
  })
})

describe('pdfCandidates index and location states', () => {
  it('records unindexed, timeout and oversize index reasons and rethrows other failures', async () => {
    const signal = new AbortController().signal
    const rows = [row('ATT00001')]
    const url = () => 'https://example.org/a.pdf'
    const unindexed = await pdfCandidates(
      deps(clientWith({ rows, fileUrl: url, fulltext: () => ({ content: '   ' }) })),
      parentRef,
      signal,
    )
    expect(unindexed[0]).toMatchObject({ index: 'unindexed' })
    expect(unindexed[0]).not.toHaveProperty('indexReason')

    const noFulltext = new ZoteroError('no fulltext', 'ZOTERO_NO_FULLTEXT')
    const missingText = await pdfCandidates(
      deps(clientWith({ rows, fileUrl: url, fulltext: () => noFulltext })),
      parentRef,
      signal,
    )
    expect(missingText[0]).toMatchObject({ index: 'unindexed' })
    expect(missingText[0]).not.toHaveProperty('indexReason')

    const timeout = await pdfCandidates(
      deps(
        clientWith({ rows, fileUrl: url, fulltext: () => new ZoteroError('slow', ZOTERO_TIMEOUT) }),
      ),
      parentRef,
      signal,
    )
    expect(timeout[0]).toMatchObject({ index: 'unknown', indexReason: ZOTERO_TIMEOUT })
    const tooLarge = await pdfCandidates(
      deps(
        clientWith({
          rows,
          fileUrl: url,
          fulltext: () => new ZoteroError('big', ZOTERO_RESPONSE_TOO_LARGE),
        }),
      ),
      parentRef,
      signal,
    )
    expect(tooLarge[0]).toMatchObject({ index: 'unknown', indexReason: ZOTERO_RESPONSE_TOO_LARGE })
    await expect(
      pdfCandidates(
        deps(
          clientWith({
            rows,
            fileUrl: url,
            fulltext: () => new ZoteroError('broken', ZOTERO_UNEXPECTED),
          }),
        ),
        parentRef,
        signal,
      ),
    ).rejects.toMatchObject({ code: ZOTERO_UNEXPECTED })
  })

  it('maps unusable attachments to unavailable with their reason code', async () => {
    const signal = new AbortController().signal
    const rowData = row('ATT00001', { linkMode: 'linked_url', url: undefined })
    const result = await pdfCandidates(deps(clientWith({ rows: [rowData] })), parentRef, signal)
    expect(result[0]).toMatchObject({ source: 'unavailable', metadataReason: ZOTERO_NO_ATTACHMENT })
    expect(result[0]).not.toHaveProperty('sourceRevision')
  })

  it('reads on-disk files, reports file facts and maps missing or invalid files', async () => {
    const signal = new AbortController().signal
    const dir = await mkdtemp(join(tmpdir(), 'dsh-pdf-candidates-'))
    const textFile = join(dir, 'plain.pdf')
    await writeFile(textFile, 'not a valid pdf')
    const directory = join(dir, 'folder.pdf')
    await mkdir(directory)
    const missing = join(dir, 'missing.pdf')
    const loop = join(dir, 'loop.pdf')
    await symlink(loop, loop)
    const fileUrl = (path: string) => `file://${encodeURI(path)}`

    const lookupLocalArtifactFacts = vi.fn(async () => ({ artifactId: 'artifact-1' }))
    const plain = await pdfCandidates(
      deps(clientWith({ rows: [row('ATT00001')], fileUrl: () => fileUrl(textFile) }), {
        enhancer: { lookupLocalArtifactFacts },
      }),
      parentRef,
      signal,
    )
    expect(plain[0]).toMatchObject({ source: 'file', artifactId: 'artifact-1', bytes: 15 })
    expect(lookupLocalArtifactFacts).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.any(AbortSignal),
    )

    const folder = await pdfCandidates(
      deps(clientWith({ rows: [row('ATT00001')], fileUrl: () => fileUrl(directory) })),
      parentRef,
      signal,
    )
    expect(folder[0]).toMatchObject({
      source: 'file',
      metadataReason: 'The attachment is not a regular file.',
    })

    const gone = await pdfCandidates(
      deps(clientWith({ rows: [row('ATT00001')], fileUrl: () => fileUrl(missing) })),
      parentRef,
      signal,
    )
    expect(gone[0]).toMatchObject({ source: 'unavailable' })

    const cyclic = await pdfCandidates(
      deps(clientWith({ rows: [row('ATT00001')], fileUrl: () => fileUrl(loop) })),
      parentRef,
      signal,
    )
    expect(cyclic[0]).toMatchObject({ source: 'unavailable' })
  })

  it('reports oversized and empty files and rethrows unexpected transport failures', async () => {
    const signal = new AbortController().signal
    const dir = await mkdtemp(join(tmpdir(), 'dsh-pdf-candidates-'))
    const huge = join(dir, 'huge.pdf')
    const handle = await open(huge, 'w')
    await handle.truncate(64 * 1024 * 1024 + 1)
    await handle.close()
    const empty = join(dir, 'empty.pdf')
    await writeFile(empty, '')
    const outcome = await pdfCandidates(
      deps(
        clientWith({
          rows: [row('ATT00001'), row('ATT00002')],
          fileUrl: (key) => (key === 'ATT00001' ? `file://${huge}` : `file://${empty}`),
        }),
      ),
      parentRef,
      signal,
    )
    expect(outcome[0]).toMatchObject({
      source: 'file',
      bytes: 64 * 1024 * 1024 + 1,
      metadataReason: 'The PDF exceeds the 64 MiB metadata read limit.',
    })
    expect(outcome[1]).toMatchObject({ source: 'file' })
    expect(outcome[1]!.metadataReason ?? 'reason').toBeTruthy()
    const failing = clientWith({ rows: [row('ATT00001')] })
    failing.get = vi.fn(async () => {
      throw new Error('transport down')
    })
    await expect(pdfCandidates(deps(failing), parentRef, signal)).rejects.toThrow('transport down')
  })
})
