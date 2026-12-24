import { HarnessError } from '@deepseek-ai/dsh-error'
import { AgentRegistry, type Agent } from '@deepseek-ai/dsh-agent'
import { registerTestAgent } from '@deepseek-ai/dsh-agent-loop-testkit'
import UserQuestions, { type AskUserQuestionRequest } from '@deepseek-ai/dsh-user-questions'
import { afterEach, expect, it } from 'vitest'
import { setupHostLane, expectValue, type HostLane } from '../helpers/lanes/host-lane.js'
import { searchHit } from '../helpers/server/objects.js'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { withTempDir } from '../helpers/temp-dir.js'

const TOOL = 'zotero_resolve_ambiguity'
const HEADERS = { 'Zotero-Server-ID': 'F7-fixture', 'Last-Modified-Version': '10' }
const AGENT = 'structured-selection-fixture'
let lane: HostLane | undefined

afterEach(async () => {
  await lane?.teardown()
  lane = undefined
})

async function composeAnswerer(
  answer: (
    request: AskUserQuestionRequest,
  ) => Awaited<ReturnType<UserQuestions['ask']>> | ReturnType<UserQuestions['ask']>,
) {
  let agent: Agent | undefined
  lane = await setupHostLane(
    {},
    {
      compose: async (ctx) => {
        await ctx.plugin(AgentRegistry)
        await ctx.plugin(UserQuestions)
        agent = {
          id: AGENT,
          ctx,
          session: {
            id: AGENT,
            header: { id: AGENT },
            seq: 0,
            inheritedEventCount: 0,
            snapshotEvents: () => [],
            eventAt: () => undefined,
            readonlyView() {
              return this
            },
          },
        } as unknown as Agent
        await registerTestAgent(ctx, agent)
        ctx.on('user-questions/request', async (request) => answer(request), { global: true })
      },
    },
  )
  return { lane, agent: agent! }
}
function collection(key: string, name: string, parentCollection?: string) {
  return { key, version: 10, data: { name, ...(parentCollection ? { parentCollection } : {}) } }
}

function select(request: AskUserQuestionRequest, label: string) {
  return { answers: [{ id: request.questions[0]!.id, selected: [label] }] }
}

it('selects a candidate beyond the first page and searches by its complete ref', async () => {
  const ids = new Set<string>()
  const { lane, agent } = await composeAnswerer((request) => {
    const question = request.questions[0]!
    expect(ids.has(question.id)).toBe(false)
    ids.add(question.id)
    if (ids.size === 1) {
      expect(question.question).toContain('of 6')
      return select(request, 'Next candidate page')
    }
    expect(question.options?.[0]).toMatchObject({
      label: expect.stringContaining('Work / Shared'),
      description: expect.stringContaining('AAAA0006?server=F7-fixture'),
    })
    return select(request, question.options![0]!.label)
  })
  lane.mock.route('GET', '/api/users/0/collections', (_request, _response, res) =>
    res.json(
      [
        collection('PPPP0001', 'Work'),
        ...Array.from({ length: 6 }, (_, index) =>
          collection(`AAAA000${index + 1}`, 'Shared', 'PPPP0001'),
        ),
      ],
      HEADERS,
    ),
  )
  lane.mock.route('GET', '/api/users/0/collections/AAAA0006', (_req, _res, h) =>
    h.json(collection('AAAA0006', 'Shared', 'PPPP0001'), HEADERS),
  )
  lane.mock.route('GET', '/api/users/0/collections/AAAA0006/items/top', (_req, _res, h) =>
    h.json([searchHit()], { ...HEADERS, 'Total-Results': '1' }),
  )
  const result = expectValue(
    await lane.runTool(TOOL, { kind: 'collection', name: 'Shared' }, agent),
    TOOL,
  )
  const ref = 'zotero://user/0/collection/AAAA0006?server=F7-fixture'
  expect(result.value).toEqual({
    kind: 'collection',
    items: [{ status: 'selected', selection: 'user', ref }],
  })
  expectValue(
    await lane.runTool(
      'zotero_search',
      { query: 'Example', scope: { kind: 'collection', refOrName: ref }, limit: 1 },
      agent,
    ),
    'zotero_search',
  )
  expect(
    lane.mock.requests.some(
      ({ pathname }) => pathname === '/api/users/0/collections/AAAA0006/items/top',
    ),
  ).toBe(true)
})

it('rejects an answer that does not identify an offered label', async () => {
  const { lane, agent } = await composeAnswerer((request) =>
    select(request, 'zotero://user/0/collection/AAAA0001?server=F7-fixture'),
  )
  lane.mock.route('GET', '/api/users/0/collections', (_req, _res, h) =>
    h.json([collection('AAAA0001', 'Shared'), collection('AAAA0002', 'Shared')], HEADERS),
  )
  const result = await lane.runTool(TOOL, { kind: 'collection', name: 'Shared' }, agent)
  expect(result).toMatchObject({
    isError: true,
    error: { info: { code: 'ZOTERO_QUESTION_INVALID_ANSWER' } },
  })
  expect(lane.mock.requests).toHaveLength(1)
})

it('leaves a changed saved search stale after showing its differentiating rules', async () => {
  let changed = false
  const { lane, agent } = await composeAnswerer((request) => {
    const options = request.questions[0]!.options!
    expect(options[0]!.description).toContain('tag is "alpha"')
    expect(options[1]!.description).toContain('tag is "beta"')
    changed = true
    return select(request, options[0]!.label)
  })
  lane.mock.route('GET', '/api/users/0/searches', (_req, _res, h) =>
    h.json([collection('AAAA0001', 'Reviews'), collection('AAAA0002', 'Reviews')], HEADERS),
  )
  for (const [key, value] of [
    ['AAAA0001', 'alpha'],
    ['AAAA0002', 'beta'],
  ] as const)
    lane.mock.route('GET', `/api/users/0/searches/${key}`, (_req, _res, h) =>
      h.json(
        {
          key,
          version: 10,
          data: {
            name: 'Reviews',
            conditions: [{ condition: 'tag', operator: 'is', value: changed ? 'gamma' : value }],
          },
        },
        HEADERS,
      ),
    )
  const result = expectValue(
    await lane.runTool(TOOL, { kind: 'savedSearch', name: 'Reviews' }, agent),
    TOOL,
  )
  expect(result.value).toMatchObject({ items: [{ status: 'stale' }] })
  expect(result.value).not.toHaveProperty('items.0.ref')
})

it('treats user cancellation as its own outcome', async () => {
  const { lane, agent } = await composeAnswerer(() => {
    throw new HarnessError('cancelled', 'ASK_CANCELLED')
  })
  lane.mock.route('GET', '/api/users/0/collections', (_req, _res, h) =>
    h.json([collection('AAAA0001', 'Shared'), collection('AAAA0002', 'Shared')], HEADERS),
  )
  const result = expectValue(
    await lane.runTool(TOOL, { kind: 'collection', name: 'Shared' }, agent),
    TOOL,
  )
  expect(result.value).toEqual({ kind: 'collection', items: [{ status: 'cancelled' }] })
  expect(lane.mock.requests).toHaveLength(1)
})

it('reports a missing answerer without choosing for the user', async () => {
  lane = await setupHostLane()
  lane.mock.route('GET', '/api/users/0/collections', (_req, _res, h) =>
    h.json([collection('AAAA0001', 'Shared'), collection('AAAA0002', 'Shared')], HEADERS),
  )
  const result = await lane.runTool(TOOL, { kind: 'collection', name: 'Shared' })
  expect(result).toMatchObject({
    isError: true,
    error: { info: { code: 'ZOTERO_QUESTION_UNAVAILABLE' } },
  })
})

it('returns a citekey use decision and leaves the original conflict intact', async () => {
  const { lane, agent } = await composeAnswerer((request) => {
    const option = request.questions[0]!.options!.find(({ label }) =>
      label.includes('use extra key Legacy'),
    )!
    expect(option.description).toContain('native=Canonical; extra=Legacy')
    return select(request, option.label)
  })
  const row = searchHit({
    key: 'ABCD5678',
    data: {
      itemType: 'journalArticle',
      title: 'Paper',
      DOI: '10.1000/test',
      citationKey: 'Canonical',
      extra: 'citekey: Legacy',
    },
  })
  lane.mock.route('GET', '/api/users/0/items/top', (_req, _res, h) =>
    h.json([row], { ...HEADERS, 'Total-Results': '1' }),
  )
  lane.mock.route('GET', '/api/users/0/items/ABCD5678', (_req, _res, h) => h.json(row, HEADERS))
  const result = expectValue(
    await lane.runTool(
      TOOL,
      {
        kind: 'references',
        references: [{ inputId: 'r1', doi: '10.1000/test', bibKey: 'Legacy' }],
      },
      agent,
    ),
    TOOL,
  )
  expect(result.value).toMatchObject({
    items: [
      {
        inputId: 'r1',
        status: 'selected',
        selection: 'user',
        matchStatus: 'conflict',
        ref: 'zotero://user/0/item/ABCD5678?server=F7-fixture',
        citationKey: { native: 'Canonical', extra: 'Legacy', source: 'extra', value: 'Legacy' },
      },
    ],
  })
  expect(lane.mock.requests.map(({ method }) => method)).toEqual(['GET', 'GET'])
})

it('reruns discovery only with validated Other fingerprint fields', async () => {
  let asks = 0
  const { lane, agent } = await composeAnswerer((request) => {
    asks++
    expect(request.questions[0]!.question).toContain('No candidates')
    return {
      answers: [
        {
          id: request.questions[0]!.id,
          selected: [],
          custom: 'DOI: 10.1000/refined',
        },
      ],
    }
  })
  const row = searchHit({
    key: 'ABCD5678',
    data: {
      itemType: 'journalArticle',
      title: 'Actual title',
      DOI: '10.1000/refined',
      date: '2024',
      creators: [{ creatorType: 'author', firstName: 'Example', lastName: 'Researcher' }],
    },
  })
  lane.mock.route('GET', '/api/users/0/items/top', (_req, _res, h, query) => {
    const items = query.get('q') === null ? [row] : []
    h.json(items, { ...HEADERS, 'Total-Results': String(items.length) })
  })
  const result = expectValue(
    await lane.runTool(
      TOOL,
      { kind: 'references', references: [{ inputId: 'r1', title: 'Unknown title' }] },
      agent,
    ),
    TOOL,
  )
  expect(result.value).toMatchObject({
    items: [
      {
        inputId: 'r1',
        status: 'selected',
        matchStatus: 'matched',
        ref: 'zotero://user/0/item/ABCD5678?server=F7-fixture',
      },
    ],
  })
  expect(asks).toBe(1)
  expect(lane.mock.requests.map(({ search }) => search.get('q'))).toEqual(['Unknown title', null])
})

function onePagePdf(width: number): string {
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (const [index, data] of [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} 100] >>`,
  ].entries()) {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${data}\nendobj\n`
  }
  const xref = pdf.length
  pdf += `xref\n0 4\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('')}trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return pdf
}

it.each([false, true])(
  'uses the chosen PDF or reports a same-size replacement (replacement: %s)',
  async (replace) => {
    await withTempDir(async (dir) => {
      const path = join(dir, 'paper.pdf')
      const pdf = onePagePdf(100)
      await writeFile(path, pdf)
      const { lane, agent } = await composeAnswerer(async (request) => {
        const options = request.questions[0]!.options!
        expect(options[0]!.description).toContain('1 pages')
        expect(options[0]!.description).toContain(`${pdf.length} bytes`)
        expect(options[1]!.description).toContain('remote file is not fetched')
        if (replace) await writeFile(path, onePagePdf(900))
        return select(request, options[0]!.label)
      })
      const parent = searchHit({
        key: 'MAIN1234',
        data: { itemType: 'journalArticle', title: 'Parent' },
      })
      const attachment = (key: string, linkMode: string) =>
        searchHit({
          key,
          data: {
            itemType: 'attachment',
            parentItem: 'MAIN1234',
            title: 'Paper',
            filename: 'paper.pdf',
            contentType: 'application/pdf',
            linkMode,
            url: `${lane.mock.baseUrl}/must-not-fetch`,
          },
        })
      lane.mock.route('GET', '/api/users/0/items/MAIN1234', (_req, _res, h) =>
        h.json(parent, HEADERS),
      )
      lane.mock.route('GET', '/api/users/0/items/MAIN1234/children', (_req, _res, h) =>
        h.json([attachment('FILE1234', 'imported_file'), attachment('LINK1234', 'linked_url')], {
          ...HEADERS,
          'Total-Results': '2',
        }),
      )
      lane.mock.route('GET', '/api/users/0/items/FILE1234/file/view/url', (_req, _res, h) =>
        h.text(pathToFileURL(path).href, HEADERS),
      )
      lane.mock.route('GET', '/api/users/0/items/FILE1234', (_req, _res, h) =>
        h.json(attachment('FILE1234', 'imported_file'), HEADERS),
      )
      lane.mock.route('GET', '/api/users/0/items/FILE1234/fulltext', (_req, _res, h) =>
        h.json({ content: 'Selected file sentinel.', indexedPages: 1, totalPages: 1 }, HEADERS),
      )
      const result = expectValue(
        await lane.runTool(
          TOOL,
          { kind: 'pdfAttachment', parentRef: 'zotero://user/0/item/MAIN1234' },
          agent,
        ),
        TOOL,
      )
      if (replace) expect(result.value).toMatchObject({ items: [{ status: 'stale' }] })
      else {
        const ref = 'zotero://user/0/attachment/FILE1234?server=F7-fixture'
        expect(result.value).toMatchObject({
          items: [{ status: 'selected', selection: 'user', ref }],
        })
        const read = expectValue(
          await lane.runTool(
            'zotero_retrieve',
            { mode: 'fulltext', source: { kind: 'ref', ref }, complete: true },
            agent,
          ),
          'zotero_retrieve',
        )
        expect(read.value).toMatchObject({
          fulltext: { text: 'Selected file sentinel.', attachmentRef: ref },
        })
      }
      expect(lane.mock.requests.some(({ pathname }) => pathname.includes('must-not-fetch'))).toBe(
        false,
      )
    })
  },
)
