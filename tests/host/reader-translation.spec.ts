import { Context, Service } from '@deepseek-ai/cordis'
import { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type {
  ConfigureCall,
  GenerateOptions,
  LlmResolvedModelInfo,
  StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { afterEach, expect, it, vi } from 'vitest'
import type { ZoteroReaderTranslateRequest } from '../../src/contract.js'
import { ReaderService } from '../../src/reader/service.js'

const request = { sessionId: 'session-reader', text: 'Limited excerpt', target: 'fr' } as const
const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
})

interface HostOptions {
  readonly partialProvider?: string
  readonly route?: { readonly provider: string; readonly model: string }
  /** Whether the route's provider is registered on the fake LLM service. */
  readonly registered?: boolean
  /** Exact model metadata the fake preparation resolves. */
  readonly model?: LlmResolvedModelInfo
}

function host(chunks: readonly StreamChunk[], options: HostOptions = {}) {
  const ctx = new Context()
  contexts.push(ctx)
  const allows = vi.fn(() => true)
  const stream = vi.fn(async function* (_options: GenerateOptions) {
    yield* chunks
  })
  const prepareCall = vi.fn(
    async (config: GenerateOptions, _signal?: AbortSignal, configure?: ConfigureCall) => ({
      config:
        configure === undefined
          ? config
          : {
              ...config,
              ...configure(
                config,
                options.model ?? {
                  provider: config.provider,
                  id: config.model,
                  name: config.model,
                },
              ),
            },
      stream,
    }),
  )
  const listProviders = vi.fn(() =>
    options.route !== undefined && options.registered !== false
      ? [{ id: options.route.provider }]
      : [],
  )
  class Llm extends Service {
    constructor(context: Context) {
      super(context, 'llm')
    }
    prepareCall = prepareCall
    listProviders = listProviders
  }
  new Llm(ctx)
  class Access extends Service {
    constructor(context: Context) {
      super(context, 'remoteAccess')
    }
    allows = allows
  }
  class Agents extends Service {
    constructor(context: Context) {
      super(context, 'agents')
    }
    get = vi.fn(() => ({
      status: 'idle',
      model: { current: () => ({ provider: 'test', model: 'technical-translation' }) },
      ctx: { get: () => ({ prepareCall }) },
    }))
  }
  // The registry exposes the same Agent object throughout the model request.
  const agents = new Agents(ctx)
  const agent = agents.get()
  agents.get.mockReturnValue(agent)
  const resolveAgent = vi.fn(async () => ({ agent }))
  class SessionController extends Service {
    constructor(context: Context) {
      super(context, 'sessionController')
    }
    resolveAgent = resolveAgent
  }
  new SessionController(ctx)
  new Access(ctx)
  const reader = new ReaderService(
    ctx,
    options.route === undefined
      ? { translationProvider: options.partialProvider }
      : {
          translationEngine: 'model',
          translationProvider: options.route.provider,
          translationModel: options.route.model,
        },
  )
  return { reader, allows, prepareCall, stream, resolveAgent, listProviders }
}

it('sends only the selected text to the session model and returns visible translation blocks', async () => {
  const { reader, prepareCall, stream, resolveAgent } = host([
    { type: 'reasoning-delta', index: 0, text: 'Hidden reasoning' },
    { type: 'text-delta', index: 1, text: 'Extrait ' },
    { type: 'text-delta', index: 1, text: 'limité' },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  await expect(reader.readerTranslate(request, new AbortController().signal)).resolves.toBe(
    'Extrait limité',
  )
  expect(resolveAgent).toHaveBeenCalledExactlyOnceWith(request.sessionId)
  expect(prepareCall).toHaveBeenCalledExactlyOnceWith(
    { provider: 'test', model: 'technical-translation', maxTokens: 4096 },
    expect.any(AbortSignal),
    expect.any(Function),
  )
  expect(stream).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      messages: [{ role: 'user', content: [{ type: 'text', text: request.text }] }],
      sessionId: request.sessionId,
      system: expect.stringContaining('French'),
      purpose: 'zotero-reader-translation',
    }),
  )
  expect(stream.mock.calls[0]?.[0].tools).toBeUndefined()
})

it('asks for the cheapest reasoning effort the route advertises', async () => {
  const model: LlmResolvedModelInfo = {
    provider: 'test',
    id: 'technical-translation',
    name: 'Technical translation',
    reasoning: {
      efforts: [
        { id: ReasoningEffortId('low'), name: 'Low' },
        { id: ReasoningEffortId('high'), name: 'High' },
      ],
    },
  }
  const { reader, stream } = host(
    [
      { type: 'text-delta', index: 0, text: 'Extrait limité' },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
    { model },
  )
  await expect(reader.readerTranslate(request, new AbortController().signal)).resolves.toBe(
    'Extrait limité',
  )
  expect(stream.mock.calls[0]?.[0].reasoningEffort).toBe('low')
  expect(stream.mock.calls[0]?.[0].maxTokens).toBe(4096)
})

it('keeps Markdown structure when the request names a document chunk', async () => {
  const markdownRequest = {
    ...request,
    text: '# Results\n\nBody',
    format: 'markdown',
    context: 'Document title: Paper\n\nCurrent section: Results',
  } as const
  const { reader, prepareCall, stream } = host([
    { type: 'text-delta', index: 0, text: '# Résultats\n\nCorps' },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  await expect(reader.readerTranslate(markdownRequest, new AbortController().signal)).resolves.toBe(
    '# Résultats\n\nCorps',
  )
  expect(prepareCall).toHaveBeenCalledWith(
    expect.objectContaining({ maxTokens: 8192 }),
    expect.any(AbortSignal),
    expect.any(Function),
  )
  expect(stream).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      messages: [{ role: 'user', content: [{ type: 'text', text: markdownRequest.text }] }],
      purpose: 'zotero-reader-translation',
      system: expect.stringContaining('Preserve every Markdown construct'),
    }),
  )
  expect(stream.mock.calls[0]?.[0].system).toContain('Reference context follows')
  expect(stream.mock.calls[0]?.[0].system).toContain('Document title: Paper')
})

it('calls a configured provider route without resolving a live Session agent', async () => {
  const route = { provider: 'pinned', model: 'pinned-model' }
  const { reader, prepareCall, stream, resolveAgent } = host(
    [
      { type: 'text-delta', index: 0, text: 'Gebundene ' },
      { type: 'text-delta', index: 0, text: 'Übersetzung' },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
    { route },
  )
  await expect(reader.readerTranslate(request, new AbortController().signal)).resolves.toBe(
    'Gebundene Übersetzung',
  )
  expect(resolveAgent).not.toHaveBeenCalled()
  expect(prepareCall).toHaveBeenCalledExactlyOnceWith(
    { provider: 'pinned', model: 'pinned-model', maxTokens: 4096 },
    expect.any(AbortSignal),
    expect.any(Function),
  )
  expect(stream).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      sessionId: request.sessionId,
      purpose: 'zotero-reader-translation',
      system: expect.stringContaining('French'),
    }),
  )
})

it('fails closed when the configured provider route is no longer registered', async () => {
  const { reader, prepareCall } = host([], {
    route: { provider: 'pinned', model: 'pinned-model' },
    registered: false,
  })
  await expect(reader.readerTranslate(request, new AbortController().signal)).rejects.toMatchObject(
    {
      message: 'The selected translation model is unavailable.',
    },
  )
  expect(prepareCall).not.toHaveBeenCalled()
})

it('denies a session without access before preparing a provider request', async () => {
  const { reader, allows, prepareCall } = host([])
  allows.mockReturnValue(false)
  await expect(reader.readerTranslate(request, new AbortController().signal)).rejects.toMatchObject(
    { code: 'remote-access/denied' },
  )
  expect(prepareCall).not.toHaveBeenCalled()
})

it('keeps the excerpt local if session access is revoked during model preparation', async () => {
  const { reader, allows, prepareCall, stream } = host([])
  allows.mockReturnValueOnce(true).mockReturnValueOnce(true).mockReturnValue(false)
  await expect(reader.readerTranslate(request, new AbortController().signal)).rejects.toMatchObject(
    {
      message: 'Translation failed. Check the session model and try again.',
    },
  )
  expect(prepareCall).toHaveBeenCalledOnce()
  expect(stream).not.toHaveBeenCalled()
})

it.each([
  { ...request, text: 'a'.repeat(8_001) },
  { ...request, text: ' ' },
  { ...request, target: 'unsupported' } as unknown as ZoteroReaderTranslateRequest,
])('refuses invalid input before preparing a provider request', async (invalid) => {
  const { reader, prepareCall } = host([])
  await expect(reader.readerTranslate(invalid, new AbortController().signal)).rejects.toMatchObject(
    { code: 'zotero/invalid-argument' },
  )
  expect(prepareCall).not.toHaveBeenCalled()
})

it('rejects partial translation when the model token limit is reached', async () => {
  const { reader } = host([
    { type: 'text-delta', index: 0, text: 'Extrait' },
    { type: 'finish', reason: { kind: 'max-tokens' } },
  ])
  await expect(reader.readerTranslate(request, new AbortController().signal)).rejects.toMatchObject(
    { message: 'Translation failed. Check the session model and try again.' },
  )
})

it('requests a bounded annotation comment using only selected text and no tools', async () => {
  const { reader, prepareCall, stream } = host([
    { type: 'reasoning-delta', index: 0, text: 'Ignored reasoning' },
    { type: 'text-delta', index: 1, text: 'The trial has a small sample.' },
    { type: 'finish', reason: { kind: 'stop' } },
  ])
  const { sessionId, text } = request
  await expect(
    reader.readerSuggestAnnotation({ sessionId, text }, new AbortController().signal),
  ).resolves.toBe('The trial has a small sample.')
  expect(prepareCall).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ maxTokens: 512 }),
    expect.any(AbortSignal),
    expect.any(Function),
  )
  expect(stream).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      messages: [{ role: 'user', content: [{ type: 'text', text }] }],
      purpose: 'zotero-reader-annotation-suggestion',
      system: expect.stringContaining('plain-text comment'),
    }),
  )
  expect(stream.mock.calls[0]?.[0].tools).toBeUndefined()
})

it('uses the pinned model for annotation suggestions without resolving the session agent', async () => {
  const route = { provider: 'pinned', model: 'pinned-model' }
  const { reader, prepareCall, resolveAgent } = host(
    [
      { type: 'text-delta', index: 0, text: 'Comment.' },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
    { route },
  )
  await expect(reader.readerSuggestAnnotation(request, new AbortController().signal)).resolves.toBe(
    'Comment.',
  )
  expect(resolveAgent).not.toHaveBeenCalled()
  expect(prepareCall).toHaveBeenCalledExactlyOnceWith(
    { ...route, maxTokens: 512 },
    expect.any(AbortSignal),
    expect.any(Function),
  )
})

it.each([
  ['readerTranslate', 'Bonjour.'],
  ['readerSuggestAnnotation', 'Comment.'],
] as const)('answers when dispatched through a proxied receiver in %s', async (method, answer) => {
  const route = { provider: 'pinned', model: 'pinned-model' }
  const { reader } = host(
    [
      { type: 'text-delta', index: 0, text: answer },
      { type: 'finish', reason: { kind: 'stop' } },
    ],
    { route },
  )
  // Remote methods run through a traceable Proxy, which fails #private brand checks.
  const proxy = new Proxy(reader, {})
  const invoke = Reflect.get(proxy, method) as (
    request: ZoteroReaderTranslateRequest,
    signal: AbortSignal,
  ) => Promise<string>
  await expect(Reflect.apply(invoke, proxy, [request, new AbortController().signal])).resolves.toBe(
    answer,
  )
})

it.each(['readerTranslate', 'readerSuggestAnnotation'] as const)(
  'rejects incomplete routing in %s before resolving any model',
  async (method) => {
    const { reader, prepareCall, resolveAgent } = host([], { partialProvider: 'pinned' })
    await expect(reader[method](request, new AbortController().signal)).rejects.toMatchObject({
      code: 'zotero/invalid-argument',
      message: expect.stringContaining('translationProvider and translationModel'),
    })
    expect(resolveAgent).not.toHaveBeenCalled()
    expect(prepareCall).not.toHaveBeenCalled()
  },
)
