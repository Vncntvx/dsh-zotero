/** Structured question runner admission, cancellation and answer validation edges. */
import { expect, it } from 'vitest'
import {
  createQuestionRunner,
  type Choice,
  type Question,
} from '../../src/tools/ambiguity-questions.ts'
import {
  ZOTERO_QUESTION_BUSY,
  ZOTERO_QUESTION_FAILED,
  ZOTERO_QUESTION_INVALID_ANSWER,
  ZOTERO_QUESTION_TIMEOUT,
  ZOTERO_QUESTION_UNAVAILABLE,
} from '../../src/errors.ts'

const choice = (title: string): Choice<string> => ({
  title,
  description: `${title} detail`,
  value: title,
})
const question = (
  choices: readonly Choice<string>[] = [choice('Alpha')],
  extra: Partial<Question<string>> = {},
): Question<string> => ({
  title: 'Pick one',
  choices,
  ...extra,
})

function fixture(service?: unknown) {
  const ctx = { get: (key: string) => (key === 'userQuestions' ? service : undefined) }
  return createQuestionRunner(ctx as never)
}

function exec(header: Record<string, unknown> = {}, signal = new AbortController().signal) {
  return {
    agent: { session: { header: { id: 'session-1', ...header } } },
    signal,
  } as never
}

const failure = (code: string) => Object.assign(new Error(code), { code })

it('rejects requests without a live root session or with delegation', async () => {
  const runner = fixture({ ask: async () => ({ answers: [] }) })
  for (const agent of [
    undefined,
    { session: { header: { id: 's', origin: 'subagent' } } },
    { session: { header: { id: 's', delegationDepth: 1 } } },
  ]) {
    await expect(
      runner.run({ agent, signal: new AbortController().signal } as never, async () => 'ok'),
    ).rejects.toMatchObject({ code: ZOTERO_QUESTION_UNAVAILABLE })
  }
  runner.dispose()
})

it('rejects an already-aborted call and a concurrent choice in the same session', async () => {
  const runner = fixture({ ask: async () => ({ answers: [] }) })
  const aborted = new AbortController()
  aborted.abort()
  await expect(runner.run(exec({}, aborted.signal), async () => 'ok')).rejects.toMatchObject({
    name: 'AbortError',
  })
  let release!: () => void
  const waiting = runner.run(exec(), async () => {
    await new Promise<void>((done) => {
      release = done
    })
  })
  await expect(runner.run(exec(), async () => 'second')).rejects.toMatchObject({
    code: ZOTERO_QUESTION_BUSY,
  })
  release()
  await waiting
  runner.dispose()
})

it('reports unavailable when the host exposes no question service', async () => {
  const runner = fixture()
  await expect(runner.run(exec(), async (ask) => ask([question()]))).rejects.toMatchObject({
    code: ZOTERO_QUESTION_UNAVAILABLE,
  })
  runner.dispose()
})

it('maps every host answerer failure onto the stable question error codes', async () => {
  for (const [code, expected] of [
    ['NO_PROVIDER', ZOTERO_QUESTION_UNAVAILABLE],
    ['CALLER_NOT_LIVE', ZOTERO_QUESTION_UNAVAILABLE],
    ['DELEGATED_CALLER', ZOTERO_QUESTION_UNAVAILABLE],
    ['ASK_TIMED_OUT', ZOTERO_QUESTION_TIMEOUT],
    ['BAD_ANSWER', ZOTERO_QUESTION_INVALID_ANSWER],
    ['OTHER', ZOTERO_QUESTION_FAILED],
  ] as const) {
    const runner = fixture({
      ask: async () => {
        throw failure(code)
      },
    })
    await expect(runner.run(exec(), async (ask) => ask([question()]))).rejects.toMatchObject({
      code: expected,
    })
    runner.dispose()
  }
})

it('turns host cancellation into a cancelled decision without asking again', async () => {
  const runner = fixture({
    ask: async () => {
      throw failure('ASK_CANCELLED')
    },
  })
  const answers = await runner.run(exec(), async (ask) => ask([question()]))
  expect(answers).toEqual([{ kind: 'cancelled' }])
  runner.dispose()
})

it('reports an abort that arrives while the host is answering', async () => {
  const controller = new AbortController()
  const runner = fixture({
    ask: async () => {
      controller.abort()
      return { answers: [] }
    },
  })
  await expect(
    runner.run(exec({}, controller.signal), async (ask) => ask([question()])),
  ).rejects.toMatchObject({ name: 'AbortError' })
  runner.dispose()
})

it('rejects malformed answer envelopes, duplicate ids and invalid custom text', async () => {
  const cases: Array<(id: string) => unknown> = [
    () => ({ answers: [] }),
    () => ({ answers: 'x' }),
    () => ({ answers: [{ id: 'missing', selected: [] }] }),
    () => ({
      answers: [
        { id: 'a', selected: [] },
        { id: 'a', selected: [] },
      ],
    }),
    () => ({ answers: [{ id: null, selected: [] }] }),
    (id: string) => ({ answers: [{ id, selected: ['a', 'b'] }] }),
    (id: string) => ({ answers: [{ id, selected: [], custom: 'Other' }] }),
    (id: string) => ({ answers: [{ id, selected: ['a'], custom: 'Other' }] }),
    (id: string) => ({ answers: [{ id, selected: [5] }] }),
    (id: string) => ({ answers: [{ id, selected: ['Not an option'] }] }),
  ]
  for (const respond of cases) {
    let requestId = ''
    const runner = fixture({
      ask: async (request: { questions: Array<{ id: string }> }) => {
        requestId = request.questions[0]!.id
        return respond(requestId)
      },
    })
    await expect(runner.run(exec(), async (ask) => ask([question()]))).rejects.toMatchObject({
      code: ZOTERO_QUESTION_INVALID_ANSWER,
    })
    runner.dispose()
  }
  // A refinement is refused on a question that disallows it.
  const runner = fixture({
    ask: async () => ({ answers: [{ id: 'id', selected: [], custom: 'x' }] }),
  })
  const original = runner.run
  void original
  const service = {
    ask: async (request: { questions: Array<{ id: string }> }) => ({
      answers: [{ id: request.questions[0]!.id, selected: [], custom: 'x' }],
    }),
  }
  const restricted = fixture(service)
  await expect(restricted.run(exec(), async (ask) => ask([question()]))).rejects.toMatchObject({
    code: ZOTERO_QUESTION_INVALID_ANSWER,
  })
  restricted.dispose()
  runner.dispose()
})

it('returns skipped for the leave-unresolved label and empty selection', async () => {
  const runner = fixture({
    ask: async (request: {
      questions: Array<{ id: string; options?: Array<{ label: string }> }>
    }) => {
      return { answers: [{ id: request.questions[0]!.id, selected: ['Leave unresolved'] }] }
    },
  })
  expect(await runner.run(exec(), async (ask) => ask([question()]))).toEqual([{ kind: 'skipped' }])
  runner.dispose()
  const blank = fixture({
    ask: async (request: { questions: Array<{ id: string }> }) => ({
      answers: [{ id: request.questions[0]!.id, selected: [] }],
    }),
  })
  expect(await blank.run(exec(), async (ask) => ask([question()]))).toEqual([{ kind: 'skipped' }])
  blank.dispose()
})
