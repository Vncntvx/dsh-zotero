/** Reference selection arms: conflict keys, stale checks, refinement and cancellation. */
import { expect, it, vi } from 'vitest'
import { ZoteroError } from '../../src/errors.ts'
import { identityToolWrapper } from '../../src/result-delivery.ts'
import {
  RESOLVE_AMBIGUITY,
  registerResolveAmbiguityTool,
} from '../../src/tools/resolve-ambiguity.ts'

const AGENT = { session: { header: { id: 'session-1', origin: 'user', delegationDepth: 0 } } }
const REF = 'zotero://user/0/item/ABCD1234?server=F7'

interface AskRequest {
  questions: Array<{
    id: string
    question: string
    options?: Array<{ label: string; description?: string }>
  }>
}

type Respond = (request: AskRequest, index: number) => unknown

function harness(
  provider: Record<string, unknown>,
  respond: Respond = () => ({ answers: [] }),
  providerAgain?: unknown,
) {
  const registered = new Map<
    string,
    { execute: (args: unknown, exec: unknown) => Promise<unknown> }
  >()
  let providerCalls = 0
  const asks: AskRequest[] = []
  const ask = vi.fn(async (request: AskRequest) => {
    asks.push(request)
    return {
      answers: request.questions.map((question, index) => {
        const answer = respond({ ...request, questions: [question] }, index) as {
          answers?: Array<{ selected?: unknown }>
        }
        return { id: question.id, ...(answer.answers?.[0] ?? { selected: [] }) }
      }),
    }
  })
  const ctx = {
    tools: {
      register: (definition: { name: string }) => {
        registered.set(definition.name, definition as never)
        return () => {}
      },
    },
    get: (key: string) => (key === 'userQuestions' ? { ask } : undefined),
  }
  const service = {
    ambiguityProvider: () => {
      providerCalls++
      return providerCalls > 1 && providerAgain !== undefined ? providerAgain : provider
    },
  }
  const dispose = registerResolveAmbiguityTool(ctx as never, service as never, identityToolWrapper)
  return {
    asks,
    ask,
    dispose,
    run: (args: unknown) =>
      registered.get(RESOLVE_AMBIGUITY)!.execute(args, {
        agent: AGENT,
        signal: new AbortController().signal,
      }) as Promise<{ kind: string; items: Array<Record<string, unknown>> }>,
  }
}

const candidate = (overrides: Record<string, unknown> = {}) => ({
  ref: REF,
  title: 'Paper',
  matchMethod: 'doi' as const,
  confidence: 'high' as const,
  ...overrides,
})
const detail = (overrides: Record<string, unknown> = {}) => ({
  ref: REF,
  title: 'Paper',
  ...overrides,
})
const ambiguousItem = (overrides: Record<string, unknown> = {}) => ({
  inputId: 'r1',
  status: 'ambiguous',
  issues: ['tied'],
  candidates: [candidate()],
  ...overrides,
})
const select = (request: AskRequest, index = 0) => ({
  answers: [
    {
      id: request.questions[0]!.id,
      selected: [request.questions[0]!.options![index]!.label],
    },
  ],
})
const skip = (request: AskRequest) => ({
  answers: [{ id: request.questions[0]!.id, selected: ['Leave unresolved'] }],
})
const refine = (request: AskRequest, custom: string) => ({
  answers: [{ id: request.questions[0]!.id, selected: [], custom }],
})
const cancelled = () => {
  throw Object.assign(new Error('cancelled'), { code: 'ASK_CANCELLED' })
}
const reference = (inputId = 'r1') => [{ inputId, title: 'Search title' }]

it('returns unique matches without asking and maps a skipped notFound question', async () => {
  const unique = {
    items: [
      {
        inputId: 'r1',
        status: 'matched',
        selected: candidate(),
      },
    ],
  }
  const provider = {
    matchReferences: vi.fn(async () => unique),
  }
  const { run, asks, dispose } = harness(provider)
  expect((await run({ kind: 'references', references: reference() })).items).toEqual([
    {
      inputId: 'r1',
      matchStatus: 'matched',
      status: 'selected',
      selection: 'unique',
      ref: REF,
      confidence: 'high',
    },
  ])
  expect(asks).toHaveLength(0)
  dispose()
  const missing = harness(
    {
      matchReferences: vi.fn(async () => ({
        items: [
          { inputId: 'r1', status: 'notFound', issues: ['lowConfidence'], reason: 'No match' },
        ],
      })),
    },
    skip,
  )
  expect((await missing.run({ kind: 'references', references: reference() })).items).toEqual([
    {
      inputId: 'r1',
      matchStatus: 'notFound',
      issues: ['lowConfidence'],
      status: 'notFound',
      reason: 'No match',
    },
  ])
  missing.dispose()
})

it('offers conflict key choices and records the selected native or extra key', async () => {
  const conflict = { native: 'Canonical', extra: 'Legacy' }
  const conflicted = candidate({ citationKeyConflict: conflict })
  for (const [choiceIndex, source] of [
    [0, 'native'],
    [1, 'extra'],
  ] as const) {
    const provider = {
      matchReferences: vi.fn(async () => ({
        items: [ambiguousItem({ status: 'conflict', candidates: [conflicted] })],
      })),
      referenceSelection: vi.fn(async () => detail({ citationKeyConflict: conflict })),
    }
    const { run, asks, dispose } = harness(provider, (request) => select(request, choiceIndex))
    const result = await run({ kind: 'references', references: reference() })
    const labels = asks[0]!.questions[0]!.options!.map(({ label }) => label)
    expect(labels.some((label) => label.includes('use native key Canonical'))).toBe(true)
    expect(labels.some((label) => label.includes('use extra key Legacy'))).toBe(true)
    expect(result.items[0]).toMatchObject({
      status: 'selected',
      selection: 'user',
      ref: REF,
      matchStatus: 'conflict',
      confidence: 'high',
      citationKey: {
        ...conflict,
        source,
        value: conflict[source],
      },
    })
    dispose()
  }
})

it('requires a serving database and a re-checked identical reference selection', async () => {
  const noServer = candidate({ ref: 'zotero://user/0/item/ABCD1234' })
  const missingServer = harness(
    {
      matchReferences: vi.fn(async () => ({
        items: [ambiguousItem({ candidates: [noServer] })],
      })),
    },
    select,
  )
  expect(
    (await missingServer.run({ kind: 'references', references: reference() })).items[0],
  ).toMatchObject({
    status: 'needsEvidence',
    reason: 'Zotero did not identify the serving database during discovery.',
  })
  missingServer.dispose()
  for (const verify of [
    async () => undefined,
    async () => detail({ title: 'Changed title' }),
    async () => {
      throw new ZoteroError('missing', 'ZOTERO_NOT_FOUND')
    },
  ]) {
    const provider = {
      matchReferences: vi.fn(async () => ({ items: [ambiguousItem()] })),
      referenceSelection: vi.fn(verify),
    }
    const { run, dispose } = harness(provider, select)
    expect((await run({ kind: 'references', references: reference() })).items[0]).toMatchObject({
      status: 'stale',
    })
    dispose()
  }
  const unexpected = harness(
    {
      matchReferences: vi.fn(async () => ({ items: [ambiguousItem()] })),
      referenceSelection: vi.fn(async () => {
        throw new Error('network exploded')
      }),
    },
    select,
  )
  await expect(unexpected.run({ kind: 'references', references: reference() })).rejects.toThrow(
    'network exploded',
  )
  unexpected.dispose()
})

it('applies selected and skipped answers across question pages and pending cancellation', async () => {
  const items = Array.from({ length: 7 }, (_, index) => ({
    inputId: `r${index + 1}`,
    status: index % 2 === 0 ? 'ambiguous' : 'matched',
    issues: ['tied'],
    selected: index % 2 === 0 ? undefined : candidate({ ref: `${REF}${index}` }),
    candidates: [candidate()],
  }))
  const references = items.map(({ inputId }) => ({ inputId, title: `Title ${inputId}` }))
  const skipped = harness({ matchReferences: vi.fn(async () => ({ items })) }, (request) =>
    skip(request),
  )
  const result = await skipped.run({ kind: 'references', references })
  expect(skipped.asks.map(({ questions }) => questions.length)).toEqual([3, 1])
  expect(result.items).toHaveLength(7)
  expect(result.items[1]).toMatchObject({ status: 'selected', selection: 'unique' })
  expect(result.items[0]).toMatchObject({ status: 'skipped', issues: ['tied'] })
  skipped.dispose()
  const pendingItems = [
    ...items.slice(0, 5),
    ...items.slice(5).map((item, index) => ({
      ...item,
      inputId: `p${index + 1}`,
      selected: index === 0 ? candidate({ ref: `${REF}p1` }) : undefined,
    })),
  ]
  const pendingRefs = pendingItems.map(({ inputId }) => ({ inputId, title: `Title ${inputId}` }))
  const flushed = harness(
    { matchReferences: vi.fn(async () => ({ items: pendingItems })) },
    cancelled,
  )
  const cancelledResult = await flushed.run({ kind: 'references', references: pendingRefs })
  expect(cancelledResult.items).toHaveLength(7)
  expect(cancelledResult.items[0]).toMatchObject({ status: 'cancelled' })
  expect(cancelledResult.items[5]).toMatchObject({ status: 'selected', selection: 'unique' })
  expect(cancelledResult.items[6]).toMatchObject({ status: 'cancelled' })
  flushed.dispose()
})

it('validates and applies refinement fields over one or more discovery rounds', async () => {
  const provider = {
    matchReferences: vi
      .fn()
      .mockResolvedValueOnce({
        items: [{ inputId: 'r1', status: 'notFound', issues: ['lowConfidence'] }],
      })
      .mockResolvedValueOnce({
        items: [{ inputId: 'r1', status: 'matched', selected: candidate() }],
      }),
  }
  let round = 0
  const { run, asks, dispose } = harness(provider, (request) => {
    round++
    return round === 1
      ? refine(
          request,
          'DOI: 10.1000/refined\nTitle: Refined title\nAuthors: One; Two\nYear: 2024\nVenue: Journal',
        )
      : skip(request)
  })
  const result = await run({
    kind: 'references',
    references: [{ inputId: 'r1', title: 'Original' }],
  })
  expect(asks).toHaveLength(1)
  expect(provider.matchReferences).toHaveBeenLastCalledWith(
    {
      references: [
        {
          inputId: 'r1',
          title: 'Refined title',
          doi: '10.1000/refined',
          authors: ['One', 'Two'],
          year: 2024,
          venue: 'Journal',
        },
      ],
    },
    expect.anything(),
    true,
  )
  expect(result.items[0]).toMatchObject({ status: 'selected', selection: 'unique', ref: REF })
  dispose()
})

it('rejects malformed refinement fields before rediscovery', async () => {
  const invalidTexts = [
    'x'.repeat(4097),
    'Unknown: value',
    'DOI: 10.1000/a\nDOI: 10.1000/b',
    'Title: zotero://user/0/item/ABCD1234',
    'DOI: doi:',
    'Authors: ; ;',
    'Year: 24',
    'Title: Search title',
  ]
  for (const custom of invalidTexts) {
    const provider = {
      matchReferences: vi.fn(async () => ({
        items: [{ inputId: 'r1', status: 'notFound', issues: ['lowConfidence'] }],
      })),
    }
    const { run, dispose } = harness(provider, (request) => refine(request, custom))
    await expect(
      run({ kind: 'references', references: [{ inputId: 'r1', title: 'Search title' }] }),
    ).rejects.toThrow()
    expect(provider.matchReferences).toHaveBeenCalledTimes(1)
    dispose()
  }
})

it('marks only selected items stale when the provider switches mid-call', async () => {
  const provider = {
    matchReferences: vi.fn(async () => ({
      items: [
        { inputId: 'r1', status: 'matched', selected: candidate() },
        { inputId: 'r2', status: 'notFound', issues: ['lowConfidence'] },
      ],
    })),
  }
  const switched = harness(provider, skip, { matchReferences: vi.fn() })
  const result = await switched.run({
    kind: 'references',
    references: [
      { inputId: 'r1', title: 'One' },
      { inputId: 'r2', title: 'Two' },
    ],
  })
  expect(result.items).toEqual([
    expect.objectContaining({ inputId: 'r1', status: 'stale' }),
    expect.objectContaining({ inputId: 'r2', status: 'notFound' }),
  ])
  switched.dispose()
})
