// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createEventLedgerCache } from '../../src/sources/event-ledger.ts'
import { createBm25EvidenceRanker, createLexicalScorer } from '../../src/local/evidence-ranker.ts'
import { createTextTokenizer } from '../../src/evidence.ts'
import { createPdfWindowScheduler } from '../../src/client/reader/pdf-file.ts'
import { createNoteDraftRepository, noteDraftKey } from '../../src/client/reader/note-draft.ts'
import { createReaderTabTitles } from '../../src/client/reader/tab-title.ts'
import { createCitationHistoryCache } from '../../src/client/reader/historical-citations.ts'

describe('module state has one owner per context and reader scope', () => {
  it('keeps tokenizers, rankers, scorers and ledger caches independent per instance', async () => {
    const firstTokenizer = createTextTokenizer()
    const secondTokenizer = createTextTokenizer()
    expect(firstTokenizer).not.toBe(secondTokenizer)
    const first = createBm25EvidenceRanker()
    const second = createBm25EvidenceRanker()
    expect(first).not.toBe(second)
    const request = { query: 'trust', chunks: [{ text: 'trust the evidence', index: 0 }] }
    expect(await first.rank(request)).toEqual(await second.rank(request))
    const firstScorer = createLexicalScorer()
    const secondScorer = createLexicalScorer()
    expect(firstScorer).not.toBe(secondScorer)
    expect(firstScorer.routeScores([request.query], request.chunks).get(0)).toBeDefined()
    firstScorer.dispose()
    expect(secondScorer.routeScores([request.query], request.chunks).get(0)).toBeDefined()
    const firstCache = createEventLedgerCache()
    const secondCache = createEventLedgerCache()
    expect(firstCache.chunkCounts).not.toBe(secondCache.chunkCounts)
    expect(firstCache.dispatchesByHead).not.toBe(secondCache.dispatchesByHead)
    first.dispose?.()
    second.dispose?.()
    expect(await second.rank(request)).toBeDefined()
  })

  it('isolates reader drafts, tab titles and citation caches across scopes', () => {
    const ref = 'zotero://user/0/item/NOTE0001?server=instance-a'
    const key = noteDraftKey('reader-session', ref, 'create')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage quota', 'QuotaExceededError')
    })
    const firstDrafts = createNoteDraftRepository()
    const secondDrafts = createNoteDraftRepository()
    expect(firstDrafts.write(key, { fields: { markdown: 'first' } })).toBe('memory')
    expect(secondDrafts.write(key, { fields: { markdown: 'second' } })).toBe('memory')
    expect(firstDrafts.read(key)).toMatchObject({ draft: { fields: { markdown: 'first' } } })
    expect(secondDrafts.read(key)).toMatchObject({ draft: { fields: { markdown: 'second' } } })
    firstDrafts.dispose()
    expect(secondDrafts.read(key)).toMatchObject({ draft: { fields: { markdown: 'second' } } })

    const firstTitles = createReaderTabTitles()
    const secondTitles = createReaderTabTitles()
    firstTitles.remember('reader://a', 'First')
    secondTitles.remember('reader://a', 'Second')
    firstTitles.dispose()
    expect(firstTitles.get('reader://a')).toBeUndefined()
    expect(secondTitles.get('reader://a')).toBe('Second')

    const firstCitations = createCitationHistoryCache()
    const secondCitations = createCitationHistoryCache()
    const message = {} as Parameters<typeof firstCitations.set>[0]
    firstCitations.set(message, [{ noteRef: ref, title: 'First' }])
    secondCitations.set(message, [{ noteRef: ref, title: 'Second' }])
    firstCitations.dispose()
    expect(firstCitations.get(message)).toBeUndefined()
    expect(secondCitations.get(message)).toEqual([{ noteRef: ref, title: 'Second' }])
    vi.restoreAllMocks()
  })

  it('disposing one PDF scheduler rejects only new work for that scope', async () => {
    const first = createPdfWindowScheduler()
    const second = createPdfWindowScheduler()
    const signal = new AbortController().signal
    const read = async () => ({
      absolutePath: '/papers/paper.pdf',
      version: 'v1',
      bytes: 4,
      data: Uint8Array.from([1, 2, 3, 4]),
      offset: 0,
      eof: true,
    })
    first.dispose()
    await expect(
      first.open(
        read,
        signal,
        () => new Error('invalid'),
        async () => 'hash',
      ),
    ).rejects.toThrow('The reader scope was disposed.')
    await expect(
      second.open(
        read,
        signal,
        () => new Error('invalid'),
        async () => 'hash',
      ),
    ).resolves.toMatchObject({ length: 4 })
  })
})
