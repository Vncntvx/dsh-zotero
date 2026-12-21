/** Direct execution arms for collection, saved-search and PDF ambiguity selection. */
import { expect, it, vi } from 'vitest'
import { identityToolWrapper } from '../../src/result-delivery.ts'
import {
  RESOLVE_AMBIGUITY,
  registerResolveAmbiguityTool,
} from '../../src/tools/resolve-ambiguity.ts'
import { ZoteroError } from '../../src/errors.ts'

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
const cancel = () => {
  throw Object.assign(new Error('cancelled'), { code: 'ASK_CANCELLED' })
}

it('verifies a prompted PDF selection and reports stale or failed re-checks', async () => {
  const chosen = {
    ref: 'zotero://user/0/attachment/FILE1234?server=F7',
    title: 'Paper',
    fingerprint: 'abc',
    source: 'file',
    index: 'indexed',
  }
  const other = {
    ref: 'zotero://user/0/attachment/OTHER123?server=F7',
    title: 'Other',
    fingerprint: 'other',
    source: 'file',
    index: 'indexed',
  }
  const selected = harness(
    {
      pdfCandidates: vi.fn().mockResolvedValueOnce([chosen, other]).mockResolvedValueOnce([chosen]),
    },
    { respond: (r) => choose(r, 0) },
  )
  expect(
    (await selected.run({ kind: 'pdfAttachment', parentRef: 'zotero://user/0/item/MAIN1234' }))
      .items[0],
  ).toEqual({
    status: 'selected',
    selection: 'user',
    ref: 'zotero://user/0/attachment/FILE1234?server=F7',
  })
  selected.dispose()
  const changed = harness(
    {
      pdfCandidates: vi
        .fn()
        .mockResolvedValueOnce([chosen, other])
        .mockResolvedValueOnce([{ ...chosen, fingerprint: 'changed' }]),
    },
    { respond: (r) => choose(r, 0) },
  )
  expect(
    (await changed.run({ kind: 'pdfAttachment', parentRef: 'zotero://user/0/item/MAIN1234' }))
      .items[0],
  ).toMatchObject({ status: 'stale' })
  changed.dispose()
  const failing = harness(
    {
      pdfCandidates: vi
        .fn()
        .mockResolvedValueOnce([chosen, other])
        .mockRejectedValueOnce(new ZoteroError('gone', 'ZOTERO_NOT_FOUND')),
    },
    { respond: (r) => choose(r, 0) },
  )
  expect(
    (await failing.run({ kind: 'pdfAttachment', parentRef: 'zotero://user/0/item/MAIN1234' }))
      .items[0],
  ).toMatchObject({ status: 'stale' })
  failing.dispose()
})

it('maps cancellation and unexpected answer shapes for PDF prompts', async () => {
  const chosen = {
    ref: 'zotero://user/0/attachment/FILE1234?server=F7',
    title: 'Paper',
    fingerprint: 'abc',
    source: 'file',
    index: 'indexed',
  }
  const other = { ...chosen, ref: 'zotero://user/0/attachment/OTHER123?server=F7', title: 'Other' }
  const cancelled = harness(
    { pdfCandidates: vi.fn(async () => [chosen, other]) },
    { respond: cancel },
  )
  expect(
    (await cancelled.run({ kind: 'pdfAttachment', parentRef: 'zotero://user/0/item/MAIN1234' }))
      .items[0],
  ).toEqual({ status: 'cancelled' })
  cancelled.dispose()
  const blank = harness(
    { pdfCandidates: vi.fn(async () => [chosen, other]) },
    {
      respond: (request) => ({
        answers: [{ id: request.questions[0]!.id, selected: [] }],
      }),
    },
  )
  expect(
    (await blank.run({ kind: 'pdfAttachment', parentRef: 'zotero://user/0/item/MAIN1234' }))
      .items[0],
  ).toEqual({ status: 'skipped' })
  blank.dispose()
})
