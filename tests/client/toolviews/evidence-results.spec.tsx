// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { EvidenceToolView } from '../../../src/client/toolviews/EvidenceToolView.tsx'
import { citationBatch } from '../../../src/client/toolviews/EvidenceResultBody.tsx'
import { zh } from '../../../src/client/locales.ts'
import { settled } from '../helpers/blocks.ts'
import { createToolViewProps } from '../helpers/mock-disclosure.ts'
import { zoteroClientStub } from '../helpers/zotero-client.ts'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function show(toolName: string, args: object, facts: object, cardData: object) {
  return render(
    <EvidenceToolView
      {...createToolViewProps({
        toolName,
        block: settled({
          name: toolName,
          call: { name: toolName, argsRaw: JSON.stringify(args) },
          meta: { card: { version: 1, ...facts }, cardData },
        }),
      })}
    />,
  )
}

it('opens a parsed passage at its exact recorded generation and offset', () => {
  const openParsedPassage = vi.fn()
  const artifactId = 'a'.repeat(64)
  const coverage = { status: 'partial', discovered: 2, searchable: 1, stale: 1, missing: 0 }
  const props = createToolViewProps({
    toolName: 'zotero_search_parsed',
    useZoteroClient: () => ({ ...zoteroClientStub(), openParsedPassage }),
    block: settled({
      name: 'zotero_search_parsed',
      meta: {
        card: { version: 1 },
        total: 1,
        coverage,
        cardData: {
          coverage,
          passages: [
            {
              artifactId,
              sourceId: 'source',
              generation: 'first',
              fingerprint: 'b'.repeat(64),
              heading: 'Methods',
              start: 3,
              end: 5,
              text: '𠮷',
            },
          ],
        },
      },
    }),
  })
  render(<EvidenceToolView {...props} />)
  expect(screen.getAllByText(/1\/2 个已存产物可检索/)).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: zh.cardOpenPassage }))
  expect(openParsedPassage).toHaveBeenCalledWith(
    'session',
    artifactId,
    'Methods',
    expect.objectContaining({
      sourceId: 'source',
      generation: 'first',
      markdownRange: { start: 3, end: 5 },
    }),
  )
})

it('keeps unanswered indexes visible and reaches the last paper without changing the count', () => {
  show(
    'scholarly_search',
    { query: 'flood' },
    { returned: 13, attempted: 2, answered: 1, abstract: 'none' },
    {
      papers: Array.from({ length: 13 }, (_, i) => ({
        title: `Paper ${i + 1}`,
        abstract: 'Hidden abstract',
      })),
      indexCoverage: [
        { sourceId: 'crossref', hits: 13 },
        { sourceId: 'openalex', local: true, reason: 'Refused' },
      ],
    },
  )
  expect(screen.getByText(/1\/2 个索引应答/)).toBeTruthy()
  expect(screen.getByText(/OpenAlex: .*Refused/)).toBeTruthy()
  expect(screen.queryByText('Hidden abstract')).toBeNull()
  expect(screen.queryByText('Paper 13')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /显示更多/ }))
  expect(screen.getByText('Paper 13')).toBeTruthy()
})

it('labels a title candidate and exposes the separate retracted version', () => {
  show(
    'scholarly_get',
    { id: 'A title' },
    { returned: 1, match: 'closest-title' },
    {
      papers: [
        {
          title: 'Closest paper',
          versions: [{ title: 'Older paper', retracted: true, kind: 'preprint' }],
        },
      ],
    },
  )
  expect(screen.getByText(/最接近的标题候选/)).toBeTruthy()
  fireEvent.click(screen.getByText('其他版本（1）'))
  expect(screen.getByText('Older paper')).toBeTruthy()
  expect(screen.getByText(zh.cardRetracted)).toBeTruthy()
})

it.each([
  ['citations', '引用此文的文献'],
  ['references', '此文的参考文献'],
  ['related', '相似文献'],
])(
  'shows the %s relation and the index total independently of the returned count',
  (direction, label) => {
    show(
      'scholarly_citations',
      { direction },
      { direction, returned: 1, total: 37, anchorStatus: 'found' },
      {
        anchor: { title: 'Anchor work' },
        papers: [{ title: 'Connected work' }],
      },
    )
    expect(screen.getByText(new RegExp(`${label}.*索引共 37 项`))).toBeTruthy()
    expect(screen.getByText('Anchor work')).toBeTruthy()
    expect(screen.getByText('Connected work')).toBeTruthy()
  },
)

it('shows the absolute span and continuation independently for a section window', () => {
  show(
    'scholarly_read',
    { id: '10.1/a', section: '2' },
    { mode: 'section', start: 0, end: 4, totalChars: 18 },
    {
      document: {
        id: '10.1/a',
        sectionTitle: 'Methods',
        sourceStart: 12,
        sourceEnd: 16,
        nextStart: 4,
        text: 'text',
      },
    },
  )
  expect(screen.getByText('Methods · [12, 16)')).toBeTruthy()
  expect(screen.getByText('下一段从 4 开始')).toBeTruthy()
})

it('filters checks without merging duplicate inputs or dropping skipped positions', () => {
  show(
    'scholarly_verify',
    { references: ['10.1/a', '', '10.1/a'] },
    { checked: 2, verified: 1, check: 0, not_found: 0, unverified: 1 },
    {
      checks: [
        { inputIndex: 0, verdict: 'verified' },
        { inputIndex: 2, verdict: 'unverified', notes: ['rate limited'] },
      ],
      skipped: [1],
    },
  )
  expect(screen.queryByText('1. 10.1/a')).toBeNull()
  expect(screen.getByText('2. 空白输入，未核验')).toBeTruthy()
  expect(screen.getByText('3. 10.1/a')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: zh.cardAll }))
  expect(screen.getByText('1. 10.1/a')).toBeTruthy()
})

it('keeps partial citation failures separate from valid format output', () => {
  show(
    'scholarly_cite',
    { format: 'csljson' },
    { format: 'csljson', resolved: 1, requested: 2 },
    {
      citations: [
        { inputIndex: 0, requestedId: 'A', status: 'resolved', value: '{"id":"A"}' },
        { inputIndex: 1, requestedId: 'B', status: 'failed', reason: 'DOI mismatch' },
      ],
    },
  )
  expect(screen.getByText(/1\/2 条引文/)).toBeTruthy()
  expect(screen.getByRole('alert').textContent).toBe('DOI mismatch')
  expect(screen.getByRole('button', { name: zh.cardCopyCitations })).toBeTruthy()
})

it('keeps registry bytes in BibTeX, RIS and text and produces one CSL JSON array', () => {
  expect(citationBatch('bibtex', ['@a { x }', '@b { y }'])).toBe('@a { x }\n\n@b { y }')
  expect(citationBatch('ris', ['TY  - A\nER  -', 'TY  - B\nER  -'])).toBe(
    'TY  - A\nER  -\n\nTY  - B\nER  -',
  )
  expect(citationBatch('text', ['A.', 'B.'])).toBe('A.\nB.')
  expect(JSON.parse(citationBatch('csljson', ['{"id":"A"}', '[{"id":"B"}]']))).toEqual([
    { id: 'A' },
    { id: 'B' },
  ])
})

it('keeps the parsed coverage summary when the full result resides in an attachment', async () => {
  const coverage = { status: 'complete', discovered: 1, searchable: 1, stale: 0, missing: 0 }
  const fetch = vi.fn(async () =>
    Response.json({
      version: 1,
      data: { coverage, passages: [{ start: 0, end: 9, text: 'verbatim!' }] },
    }),
  )
  vi.stubGlobal('fetch', fetch)
  const props = createToolViewProps({
    toolName: 'zotero_search_parsed',
    block: settled({
      seq: 7,
      meta: { card: { version: 1 }, total: 1, coverage, delivery: 'file' },
    }),
  })
  render(<EvidenceToolView {...props} />)
  expect(screen.getByText(/覆盖完整/)).toBeTruthy()
  expect(await screen.findByText('verbatim!')).toBeTruthy()
  expect(fetch).toHaveBeenCalledWith(
    '/api/zotero/result?sessionId=session&seq=7&index=0',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
})

it('shows stale parsed passages with a preview-only copy action when the result predates card metadata', () => {
  const artifactId = 'a'.repeat(64)
  show(
    'zotero_search_parsed',
    { query: 'old query' },
    {
      total: 2,
      coverage: { status: 'partial', discovered: 5, searchable: 2, stale: 2, missing: 1 },
    },
    {
      coverage: { status: 'partial', discovered: 5, searchable: 2, stale: 2, missing: 1 },
      passages: [
        {
          artifactId,
          sourceId: 'src',
          mode: 'pro',
          generation: 'g1',
          fingerprint: 'f'.repeat(64),
          start: 4,
          end: 9,
          text: 'abc𠮷',
          heading: 'Intro',
          sourceRef: 'zotero://user/0/item/ABC',
          attachmentRef: 'zotero://user/0/attachment/FILE',
        },
        {
          artifactId,
          sourceId: 'src',
          mode: 'pro',
          generation: 'g1',
          fingerprint: 'f'.repeat(64),
          start: 10,
          end: 20,
          text: 'long',
          heading: 'Intro',
          previewOnly: true,
          previewTruncated: true,
        },
      ],
    },
  )
  expect(screen.getAllByText(/覆盖不全：2\/5 个已存产物可检索 · 2 个陈旧 · 1 个缺失/)).toHaveLength(
    2,
  )
  expect(screen.getByText(/src · pro · a{64} · g1 · f{64}/)).toBeTruthy()
  expect(screen.getByRole('button', { name: zh.cardCopyPassage })).toBeTruthy()
  expect(screen.getByRole('button', { name: zh.cardCopyPreview })).toBeTruthy()
  expect(screen.getByText(/截断/)).toBeTruthy()
})

it('renders outline hierarchy and provenance for a constrained full-text read', () => {
  const artifactId = 'c'.repeat(64)
  show(
    'scholarly_read',
    { id: '2301.1', outline: true },
    { mode: 'outline', returned: 2, totalChars: 100 },
    {
      document: {
        id: '2301.1',
        provider: 'mineru',
        format: 'markdown',
        source: 'cache',
        sections: [
          { id: '1', title: 'Introduction', level: 1, start: 0, end: 50 },
          { id: '1.1', title: 'Scope', level: 2, start: 10, end: 20 },
        ],
        provenance: {
          parser: 'mineru',
          mode: 'pro',
          artifactId,
          sourceId: 'src',
          generation: 'g',
          fingerprint: 'f'.repeat(64),
        },
      },
    },
  )
  expect(screen.getByText(/mineru · pro · src/)).toBeTruthy()
  expect(screen.getByText('1 · Introduction')).toBeTruthy()
  expect(screen.getByText('1.1 · Scope')).toBeTruthy()
  expect(screen.getByText('[10, 20)')).toBeTruthy()
})

it('shows query route and passages for a lexical and semantic query result', () => {
  const artifactId = 'd'.repeat(64)
  const openParsedPassage = vi.fn()
  const props = createToolViewProps({
    toolName: 'scholarly_read',
    useZoteroClient: () => ({ ...zoteroClientStub(), openParsedPassage }),
    block: settled({
      name: 'scholarly_read',
      meta: {
        card: { version: 1, mode: 'query', returned: 1, totalChars: 20 },
        cardData: {
          document: {
            id: '2301.1',
            provider: 'mineru',
            format: 'markdown',
            query: 'x',
            routes: ['lexical', 'semantic'],
            passages: [{ text: 'answer', start: 9, end: 15, matchKind: 'lexical' }],
            provenance: {
              parser: 'mineru',
              mode: 'free',
              artifactId,
              sourceId: 's',
              generation: 'g',
              fingerprint: 'e'.repeat(64),
            },
          },
        },
      },
    }),
  })
  render(<EvidenceToolView {...props} />)
  expect(screen.getByText('段落匹配方式：lexical · semantic')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: zh.cardOpenPassage }))
  expect(openParsedPassage).toHaveBeenCalledWith(
    'session',
    artifactId,
    'dddddddddddd',
    expect.objectContaining({ markdownRange: { start: 9, end: 15 } }),
  )
})

it('renders an invalid missing document as an alert rather than crashing', () => {
  render(
    <EvidenceToolView
      {...createToolViewProps({
        toolName: 'scholarly_read',
        block: settled({
          name: 'scholarly_read',
          meta: { card: { version: 1, mode: 'outline' }, cardData: {} },
        }),
      })}
    />,
  )
  expect(screen.getByRole('alert').textContent).toBe(zh.cardInvalidData)
})

it('shows a useful empty state and can widen a checks list to forty inputs', () => {
  show(
    'scholarly_verify',
    { references: Array.from({ length: 40 }, (_, i) => `ref-${i}`) },
    { checked: 40, verified: 40, check: 0, not_found: 0, unverified: 0 },
    {
      checks: Array.from({ length: 40 }, (_, i) => ({ inputIndex: i, verdict: 'verified' })),
    },
  )
  expect(screen.getByText(zh.cardNoMatches)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: zh.cardAll }))
  expect(screen.getByText('1. ref-0')).toBeTruthy()
  expect(screen.queryByText('40. ref-39')).toBeNull()
  for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: /显示更多/ }))
  expect(screen.getByText('40. ref-39')).toBeTruthy()
})
