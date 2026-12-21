/** Direct execution arms for collection, saved-search and PDF ambiguity selection. */
import { expect, it, vi } from 'vitest'
import { identityToolWrapper } from '../../src/result-delivery.ts'
import {
  RESOLVE_AMBIGUITY,
  registerResolveAmbiguityTool,
} from '../../src/tools/resolve-ambiguity.ts'
import { ZoteroError, ZOTERO_SERVER_MISMATCH } from '../../src/errors.ts'

const AGENT = {
  session: { header: { id: 'session-1', origin: 'user', delegationDepth: 0 } },
}

interface AskRequest {
  questions: Array<{
    id: string
    question: string
    options?: Array<{ label: string; description?: string }>
  }>
}

function harness(
  provider: unknown,
  options: { respond?: (request: AskRequest) => unknown; providerAgain?: unknown } = {},
) {
  const registered = new Map<
    string,
    { execute: (args: unknown, exec: unknown) => Promise<unknown> }
  >()
  const ask = vi.fn(async (request: AskRequest) => {
    if (options.respond === undefined) throw new Error('unexpected question')
    return options.respond(request)
  })
  const ctx = {
    tools: {
      register: (definition: { name: string }) => {
        registered.set(definition.name, definition as never)
        return () => {}
      },
    },
    get: (key: string) => {
      if (key === 'userQuestions') return { ask }
      return undefined
    },
  }
  let providerCalls = 0
  const service = {
    ambiguityProvider: () => {
      providerCalls++
      return providerCalls > 1 && options.providerAgain !== undefined
        ? options.providerAgain
        : provider
    },
  }
  const dispose = registerResolveAmbiguityTool(ctx as never, service as never, identityToolWrapper)
  const definition = registered.get(RESOLVE_AMBIGUITY)!
  return {
    ask,
    dispose,
    run: (args: unknown) =>
      definition.execute(args, {
        agent: AGENT,
        signal: new AbortController().signal,
      }) as Promise<{ kind: string; items: Array<Record<string, unknown>> }>,
  }
}

const choose = (request: AskRequest, index: number) => {
  const option = request.questions[0]!.options![index]!
  return { answers: [{ id: request.questions[0]!.id, selected: [option.label] }] }
}
const choice = (request: AskRequest, match: string) => {
  const option = request.questions[0]!.options!.find(({ label }) => label.includes(match))!
  return { answers: [{ id: request.questions[0]!.id, selected: [option.label] }] }
}
const cancel = () => {
  throw Object.assign(new Error('cancelled'), { code: 'ASK_CANCELLED' })
}

const candidate = (ref: string, name: string, extra: Record<string, unknown> = {}) => ({
  ref,
  name,
  ...extra,
})

it('validates each operation argument shape before touching the provider', async () => {
  const provider = { namedCandidates: vi.fn(), pdfCandidates: vi.fn(), matchReferences: vi.fn() }
  const { run, dispose } = harness(provider)
  for (const args of [
    { kind: 'collection' },
    { kind: 'collection', name: '   ' },
    { kind: 'collection', name: 'Shared', parentRef: 'zotero://user/0/item/ABCD1234' },
    { kind: 'collection', name: 'Shared', purpose: 'why' },
    { kind: 'collection', name: 'Shared', references: [] },
    { kind: 'pdfAttachment' },
    { kind: 'pdfAttachment', parentRef: 'zotero://user/0/item/ABCD1234', name: 'x' },
    { kind: 'pdfAttachment', parentRef: 'zotero://user/0/item/ABCD1234', library: 'user' },
    { kind: 'pdfAttachment', parentRef: 'zotero://user/0/item/ABCD1234', references: [] },
    { kind: 'pdfAttachment', parentRef: 'zotero://user/0/item/ABCD1234', purpose: 'x'.repeat(513) },
    { kind: 'references' },
    { kind: 'references', references: [{ inputId: 'r1', title: 'T' }], name: 'x' },
    { kind: 'references', references: [{ inputId: 'r1', title: 'T' }], library: 'user' },
    { kind: 'references', references: [{ inputId: 'r1', title: 'T' }], parentRef: 'x' },
    { kind: 'references', references: [{ inputId: 'r1', title: 'T' }], purpose: 'x' },
  ]) {
    await expect(run(args)).rejects.toThrow()
  }
  expect(provider.namedCandidates).not.toHaveBeenCalled()
  dispose()
})

it('returns notFound and a unique selection for named candidates without asking', async () => {
  const provider = {
    namedCandidates: vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        candidate('zotero://user/0/collection/AAAA0001', 'Work', {
          path: ['Root', 'Work'],
          conditions: [{ condition: 'tag', operator: 'is', value: 'alpha' }],
        }),
      ]),
  }
  const { run, dispose, ask } = harness(provider)
  expect((await run({ kind: 'collection', name: 'Missing' })).items).toEqual([
    { status: 'notFound', reason: 'No name matches in the requested library.' },
  ])
  const selected = await run({ kind: 'savedSearch', name: 'Work' })
  expect(selected.items).toEqual([
    { status: 'selected', selection: 'unique', ref: 'zotero://user/0/collection/AAAA0001' },
  ])
  expect(ask).not.toHaveBeenCalled()
  dispose()
})

it('maps skipped and cancelled answers for named candidates', async () => {
  const first = candidate('zotero://user/0/collection/AAAA0001?server=F7', 'Work')
  const second = candidate('zotero://user/0/collection/AAAA0002?server=F7', 'Work')
  const skipped = harness(
    { namedCandidates: vi.fn(async () => [first, second]) },
    { respond: (request) => choice(request, 'Leave unresolved') },
  )
  expect((await skipped.run({ kind: 'collection', name: 'Work' })).items[0]).toEqual({
    status: 'skipped',
  })
  skipped.dispose()
  const cancelled = harness(
    { namedCandidates: vi.fn(async () => [first, second]) },
    { respond: cancel },
  )
  expect((await cancelled.run({ kind: 'collection', name: 'Work' })).items[0]).toEqual({
    status: 'cancelled',
  })
  cancelled.dispose()
  const other = harness(
    { namedCandidates: vi.fn(async () => [first, second]) },
    { respond: () => ({ answers: [{ id: 'x', selected: ['Leave unresolved'] }] }) },
  )
  await expect(other.run({ kind: 'collection', name: 'Work' })).rejects.toThrow()
  other.dispose()
})

it('reports stale when the chosen named candidate changes on re-discovery', async () => {
  const first = candidate('zotero://user/0/collection/AAAA0001?server=F7', 'Work', {
    version: 1,
  })
  const second = candidate('zotero://user/0/collection/AAAA0002?server=F7', 'Work')
  const provider = {
    namedCandidates: vi
      .fn()
      .mockResolvedValueOnce([first, second])
      .mockResolvedValueOnce([{ ...first, version: 2 }, second]),
  }
  const { run, dispose } = harness(provider, { respond: (r) => choose(r, 0) })
  expect((await run({ kind: 'collection', name: 'Work' })).items[0]).toMatchObject({
    status: 'stale',
  })
  dispose()
})

it('requests evidence for named candidates with unresolved identity or reasons', async () => {
  const noServer = candidate('zotero://user/0/collection/AAAA0001', 'Work')
  const withServer = candidate('zotero://user/0/collection/AAAA0002?server=F7', 'Work')
  const provider = { namedCandidates: vi.fn(async () => [noServer, withServer]) }
  const noServerRun = harness(provider, { respond: (r) => choose(r, 0) })
  expect((await noServerRun.run({ kind: 'collection', name: 'Work' })).items[0]).toMatchObject({
    status: 'needsEvidence',
    reason: 'Zotero did not identify the serving database during discovery.',
  })
  noServerRun.dispose()
  const reasoned = { ...withServer, reason: 'This collection is unreadable.' }
  const reasonRun = harness(
    { namedCandidates: vi.fn(async () => [reasoned, noServer]) },
    { respond: (r) => choose(r, 0) },
  )
  expect((await reasonRun.run({ kind: 'collection', name: 'Work' })).items[0]).toMatchObject({
    status: 'needsEvidence',
    reason: 'This collection is unreadable.',
  })
  reasonRun.dispose()
})

it('treats verification read errors for named candidates as stale but rethrows others', async () => {
  const first = candidate('zotero://user/0/collection/AAAA0001?server=F7', 'Work')
  const second = candidate('zotero://user/0/collection/AAAA0002?server=F7', 'Work')
  for (const failure of [
    new ZoteroError('gone', 'ZOTERO_NOT_FOUND'),
    new ZoteroError('mismatch', ZOTERO_SERVER_MISMATCH),
    new ZoteroError('stale', 'ZOTERO_SOURCE_PAGE_STALE'),
    new ZoteroError('no attachment', 'ZOTERO_NO_ATTACHMENT'),
  ]) {
    const provider = {
      namedCandidates: vi
        .fn()
        .mockResolvedValueOnce([first, second])
        .mockRejectedValueOnce(failure),
    }
    const { run, dispose } = harness(provider, { respond: (r) => choose(r, 0) })
    expect((await run({ kind: 'collection', name: 'Work' })).items[0]).toMatchObject({
      status: 'stale',
    })
    dispose()
  }
  const provider = {
    namedCandidates: vi
      .fn()
      .mockResolvedValueOnce([first, second])
      .mockRejectedValueOnce(new Error('transport down')),
  }
  const { run, dispose } = harness(provider, { respond: (r) => choose(r, 0) })
  await expect(run({ kind: 'collection', name: 'Work' })).rejects.toThrow('transport down')
  dispose()
})

it('invalidates selections when the ambiguity provider changes mid-call', async () => {
  const first = candidate('zotero://user/0/collection/AAAA0001', 'Work')
  const provider = { namedCandidates: vi.fn(async () => [first]) }
  const { run, dispose } = harness(provider, { providerAgain: { namedCandidates: vi.fn() } })
  expect((await run({ kind: 'collection', name: 'Work' })).items).toEqual([
    { status: 'stale', reason: expect.any(String) },
  ])
  dispose()
})

it('handles PDF candidate discovery, unique selection and prompted details', async () => {
  const missing = harness({ pdfCandidates: vi.fn(async () => []) })
  expect(
    (await missing.run({ kind: 'pdfAttachment', parentRef: 'zotero://user/0/item/MAIN1234' }))
      .items,
  ).toEqual([{ status: 'notFound', reason: 'This item has no PDF attachment.' }])
  missing.dispose()
  const single = {
    ref: 'zotero://user/0/attachment/FILE1234?server=F7',
    title: 'Paper',
    filename: 'paper.pdf',
    pages: 2,
    bytes: 42,
    source: 'file',
    index: 'unindexed',
    indexReason: 'not indexed yet',
    artifactId: 'artifact-1',
    metadataReason: 'metadata partial',
  }
  const unique = harness({ pdfCandidates: vi.fn(async () => [single]) })
  expect(
    (
      await unique.run({
        kind: 'pdfAttachment',
        parentRef: 'zotero://user/0/item/MAIN1234',
        purpose: 'pick the published version',
      })
    ).items,
  ).toEqual([
    {
      status: 'selected',
      selection: 'unique',
      ref: 'zotero://user/0/attachment/FILE1234?server=F7',
    },
  ])
  unique.dispose()
  let prompt = ''
  const prompted = harness(
    {
      pdfCandidates: vi.fn(async () => [
        single,
        {
          ref: 'zotero://user/0/attachment/FILE9999?server=F7',
          title: 'Other',
          source: 'url',
          index: 'indexed',
        },
      ]),
    },
    {
      respond: (request) => {
        prompt = request.questions[0]!.question
        return { answers: [{ id: request.questions[0]!.id, selected: ['Leave unresolved'] }] }
      },
    },
  )
  const skipped = await prompted.run({
    kind: 'pdfAttachment',
    parentRef: 'zotero://user/0/item/MAIN1234',
    purpose: 'pick the published version',
  })
  expect(prompt).toContain('pick the published version')
  expect(skipped.items[0]).toEqual({ status: 'skipped' })
  prompted.dispose()
})
it('requires verifiable PDF identity before re-checking a prompted selection', async () => {
  const base = {
    title: 'Paper',
    source: 'file',
    index: 'indexed',
    fingerprint: 'abc',
    metadataReason: 'Partial metadata.',
  }
  for (const [selected, reason] of [
    [
      {
        ...base,
        ref: 'zotero://user/0/attachment/FILE1234',
        fingerprint: undefined,
        metadataReason: undefined,
      },
      'The attachment identity cannot be verified across the selection wait.',
    ],
    [
      { ...base, ref: 'zotero://user/0/attachment/FILE1234?server=F7', source: 'unavailable' },
      'Partial metadata.',
    ],
    [
      {
        ...base,
        ref: 'zotero://user/0/attachment/FILE1234?server=F7',
        fingerprint: undefined,
        metadataReason: undefined,
      },
      'The attachment identity cannot be verified across the selection wait.',
    ],
  ] as const) {
    const other = {
      ref: 'zotero://user/0/attachment/OTHER123?server=F7',
      title: 'Other',
      source: 'file',
      index: 'indexed',
      fingerprint: 'other',
    }
    const { run, dispose } = harness(
      { pdfCandidates: vi.fn(async () => [selected, other]) },
      { respond: (r) => choose(r, 0) },
    )
    expect(
      (await run({ kind: 'pdfAttachment', parentRef: 'zotero://user/0/item/MAIN1234' })).items[0],
    ).toMatchObject({ status: 'needsEvidence', reason })
    dispose()
  }
})
