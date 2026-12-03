// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { ParsedDocuments, type ParsedArtifactRead } from '../../../src/client/parsed-documents.ts'
import { parseParsedTabAddress, parsedTabAddress } from '../../../src/client/parsed-tab.ts'
import { parseReceipt } from '../enrichment/support/parse-ports.ts'

const SESSION = 'title-session'
const REF = 'zotero://user/0/attachment/PDF00001'
const receipt = parseReceipt

function runtime(read: ParsedArtifactRead, accessible = true) {
  const documents = new ParsedDocuments(
    read,
    () => ({
      getSnapshot: () => accessible,
      subscribe: () => () => {},
    }),
    vi.fn(),
  )
  return documents
}

it('resolves a generic tab title once for every subscriber', async () => {
  const address = parsedTabAddress({ sessionId: SESSION, ref: REF, title: 'PDF' })
  const target = parseParsedTabAddress(address)!
  const read = vi.fn<ParsedArtifactRead>().mockResolvedValue({
    ok: true,
    value: { ...receipt(), kind: 'meta', images: [], title: 'Resolved paper' },
  })
  const documents = runtime(read)
  const seen: ReturnType<ParsedDocuments['titleSnapshot']>[] = []
  const stop = documents.subscribeTitle(address, (meta) => seen.push(meta))

  documents.resolveTitle(address, target)

  await vi.waitFor(() =>
    expect(documents.titleSnapshot(address)).toEqual({ state: 'ready', title: 'Resolved paper' }),
  )
  expect(seen).toContainEqual({ state: 'ready', title: 'Resolved paper' })
  expect(read).toHaveBeenCalledExactlyOnceWith(
    { sessionId: SESSION, op: 'meta', target: { kind: 'attachment', ref: REF } },
    expect.any(AbortSignal),
  )
  stop()
  expect(documents.titleSnapshot(address)).toEqual({ state: 'missing' })
})

it('leaves an explicit tab title alone', () => {
  const address = parsedTabAddress({ sessionId: SESSION, ref: REF, title: 'Named paper' })
  const read = vi.fn<ParsedArtifactRead>()
  const documents = runtime(read)
  const stop = documents.subscribeTitle(address, vi.fn())

  documents.resolveTitle(address, parseParsedTabAddress(address))

  expect(read).not.toHaveBeenCalled()
  expect(documents.titleSnapshot(address)).toEqual({ state: 'missing' })
  stop()
})

it('reports no title when the session has lost access', () => {
  const address = parsedTabAddress({ sessionId: SESSION, ref: REF, title: 'PDF' })
  const read = vi.fn<ParsedArtifactRead>()
  const documents = runtime(read, false)
  const stop = documents.subscribeTitle(address, vi.fn())

  documents.resolveTitle(address, parseParsedTabAddress(address))

  expect(read).not.toHaveBeenCalled()
  expect(documents.titleSnapshot(address)).toEqual({ state: 'missing' })
  stop()
})

it('re-resolves a failed title after a commit', async () => {
  const address = parsedTabAddress({ sessionId: SESSION, ref: REF, title: 'PDF' })
  const target = parseParsedTabAddress(address)!
  const read = vi
    .fn<ParsedArtifactRead>()
    .mockRejectedValueOnce(new Error('meta unavailable'))
    .mockResolvedValueOnce({
      ok: true,
      value: { ...receipt(), kind: 'meta', images: [], title: 'Second try' },
    })
  const documents = runtime(read)
  const titleChanged = vi.fn()
  const stop = documents.subscribeTitle(address, titleChanged)

  documents.resolveTitle(address, target)
  await vi.waitFor(() => expect(titleChanged).toHaveBeenCalledWith({ state: 'missing' }))

  documents.committed(SESSION, { kind: 'attachment', ref: REF }, receipt())
  await vi.waitFor(() =>
    expect(documents.titleSnapshot(address)).toEqual({ state: 'ready', title: 'Second try' }),
  )
  expect(read).toHaveBeenCalledTimes(2)
  stop()
})
