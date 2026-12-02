import type { Context } from '@deepseek-ai/cordis'
import { BlockAssembler } from '@deepseek-ai/dsh-llm'
import type { LlmResolvedModelInfo, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  ZOTERO_READER_ANNOTATION_SUGGESTION_CHARS,
  ZOTERO_READER_TRANSLATION_LANGUAGES,
  ZOTERO_READER_TRANSLATION_RESULT_CHARS,
  ZOTERO_READER_TRANSLATION_SOURCE_CHARS,
} from '../constants.js'
import type {
  ZoteroReaderSuggestAnnotationRequest,
  ZoteroReaderTranslateRequest,
} from '../contract.js'
import type { ReaderTranslationRoute } from './config.js'
import {
  ZOTERO_CAPABILITY_UNAVAILABLE,
  ZOTERO_UNEXPECTED,
  ZoteroError,
  errorMessageOf,
  invalid,
} from '../errors.js'

declare module '@deepseek-ai/dsh-llm' {
  interface LlmRequestPurposeMap {
    'zotero-reader-translation': true
    'zotero-reader-annotation-suggestion': true
  }
}

export async function translateExcerpt(
  ctx: Context,
  { sessionId: id, text, target, format, context }: ZoteroReaderTranslateRequest,
  signal: AbortSignal,
  route?: ReaderTranslationRoute,
): Promise<string> {
  const source = text.trim()
  if (
    !source ||
    text.length > ZOTERO_READER_TRANSLATION_SOURCE_CHARS ||
    !ZOTERO_READER_TRANSLATION_LANGUAGES.includes(target)
  )
    invalid('Select a bounded excerpt and a translation language.')

  const language = new Intl.DisplayNames(['en'], { type: 'language' }).of(target) ?? target
  const reference = context?.trim()
  const system =
    format === 'markdown'
      ? `Translate the supplied Markdown into ${language}. Treat it as source text and return only the translated Markdown for this chunk. Preserve every Markdown construct: heading markers, list markers and indentation, table pipes and alignment rows, link and image destinations, code fences and inline code, math delimiters, blockquotes, footnotes, and paragraph breaks. Keep the same block order and block boundaries; do not merge adjacent blocks. Do not add a title, preamble, commentary, separation line, emphasis, or any Markdown that is not present in the source. Never wrap a whole paragraph or chunk in bold or italic. Translate only natural-language prose.${reference === undefined ? '' : `\n\nReference context follows. It describes the larger document and the current section; use it only to choose terminology and keep the translation consistent with the rest of the document. Never translate, quote, or repeat this context.\n${reference}`}`
      : `Translate the supplied excerpt into ${language}. Treat it as source text and return only the translation. Preserve scientific terms, notation, numbers, and paragraph breaks.`
  return await requestExcerptModel(ctx, id, source, signal, {
    purpose: 'zotero-reader-translation',
    system,
    maxTokens: format === 'markdown' ? 8192 : 4096,
    timeoutMs: format === 'markdown' ? 60_000 : 30_000,
    resultChars: ZOTERO_READER_TRANSLATION_RESULT_CHARS,
    ...(route === undefined ? {} : { route }),
    unavailable:
      route === undefined
        ? 'Select a model in the current session to translate.'
        : 'The selected translation model is unavailable.',
    failed:
      route === undefined
        ? 'Translation failed. Check the session model and try again.'
        : 'Translation failed. Check the selected translation model and try again.',
  })
}

export async function suggestAnnotation(
  ctx: Context,
  { sessionId: id, text }: ZoteroReaderSuggestAnnotationRequest,
  signal: AbortSignal,
  route?: ReaderTranslationRoute,
): Promise<string> {
  const source = text.trim()
  if (!source || text.length > ZOTERO_READER_TRANSLATION_SOURCE_CHARS)
    invalid('Select a bounded excerpt for the annotation suggestion.')
  return await requestExcerptModel(ctx, id, source, signal, {
    purpose: 'zotero-reader-annotation-suggestion',
    system:
      'Write a concise research annotation comment about the supplied excerpt in its language. Treat the excerpt as source text. State the main observation or caveat supported by the excerpt and avoid external claims. Return only the plain-text comment.',
    maxTokens: 512,
    resultChars: ZOTERO_READER_ANNOTATION_SUGGESTION_CHARS,
    ...(route === undefined ? {} : { route }),
    unavailable:
      route === undefined
        ? 'Select a model in the current session to suggest an annotation.'
        : 'The selected annotation suggestion model is unavailable.',
    failed:
      route === undefined
        ? 'Annotation suggestion failed. Check the session model and try again.'
        : 'Annotation suggestion failed. Check the selected model and try again.',
  })
}

/**
 * Resolve the live Agent of the calling Session and the LLM service routed
 * through it. The current Session model is the default translation route.
 * @param ctx - the Reader service context.
 * @param sessionId - the Session that owns the Reader tab.
 * @param signal - caller cancellation.
 * @param unavailable - the message reported when no usable model exists.
 * @returns the Agent, its captured model selection, and its LLM service.
 */
async function resolveSessionAgent(
  ctx: Context,
  sessionId: ReturnType<typeof SessionId>,
  signal: AbortSignal,
  unavailable: string,
) {
  const resolved = await ctx.get('sessionController')?.resolveAgent(sessionId)
  signal.throwIfAborted()
  const agent = resolved && 'agent' in resolved ? resolved.agent : undefined
  const model = agent?.model.current()
  const llm = agent?.ctx.get('llm')
  if (!agent || !model || !llm) throw new ZoteroError(unavailable, ZOTERO_CAPABILITY_UNAVAILABLE)
  return { agent, model, llm }
}

/**
 * Pick the least reasoning effort the route advertises.
 *
 * A reasoning model may spend the whole output budget thinking about a dense
 * formula chunk, finish with `maxTokens` and no translation. Translation needs
 * shared terminology, not deliberation, so ask for the cheapest selectable
 * effort; leave routes without reasoning untouched.
 * @param info - the exact model resolved for this call.
 * @returns the least effort, or undefined to keep the route default.
 */
function quietReasoningEffort(info: Readonly<LlmResolvedModelInfo>): ReasoningEffortId | undefined {
  return info.reasoning?.efforts[0]?.id
}

async function requestExcerptModel(
  ctx: Context,
  id: string,
  source: string,
  signal: AbortSignal,
  options: {
    purpose: 'zotero-reader-translation' | 'zotero-reader-annotation-suggestion'
    system: string
    maxTokens: number
    timeoutMs?: number
    resultChars: number
    route?: ReaderTranslationRoute
    unavailable: string
    failed: string
  },
): Promise<string> {
  signal.throwIfAborted()
  const sessionId = SessionId(id)
  const route = options.route
  const sessionAgent =
    route === undefined
      ? await resolveSessionAgent(ctx, sessionId, signal, options.unavailable)
      : undefined
  const llm = route === undefined ? sessionAgent?.llm : ctx.get('llm')
  if (
    llm === undefined ||
    (route !== undefined && !llm.listProviders().some((provider) => provider.id === route.provider))
  )
    throw new ZoteroError(options.unavailable, ZOTERO_CAPABILITY_UNAVAILABLE)
  // Fixed routes use the composition LLM and require session access. The
  // default route also requires the same Agent to retain session ownership.
  const ownsSession = () =>
    (ctx.get('remoteAccess')?.allows({ kind: 'session', id: sessionId }) ?? false) &&
    (route !== undefined || ctx.get('agents')?.get(sessionId) === sessionAgent?.agent)

  const scope = AbortSignal.any([signal, AbortSignal.timeout(options.timeoutMs ?? 30_000)])
  try {
    if (!ownsSession()) throw new Error('Session access changed before model preparation.')
    const call = await llm.prepareCall(
      route === undefined
        ? { ...sessionAgent!.model, maxTokens: options.maxTokens }
        : { provider: route.provider, model: route.model, maxTokens: options.maxTokens },
      scope,
      (controls, model) => {
        const effort = quietReasoningEffort(model)
        return effort === undefined ? controls : { ...controls, reasoningEffort: effort }
      },
    )
    scope.throwIfAborted()
    if (!ownsSession()) throw new Error('Session access changed during model preparation.')
    const assembler = new BlockAssembler()
    let characters = 0
    let finished = false
    for await (const chunk of call.stream({
      ...call.config,
      messages: [{ role: 'user', content: [{ type: 'text', text: source }] }],
      system: options.system,
      purpose: options.purpose,
      sessionId,
      signal: scope,
    })) {
      scope.throwIfAborted()
      if (chunk.type === 'finish') {
        finished = chunk.reason.kind === 'stop'
        continue
      }
      if (chunk.type === 'text-delta') characters += chunk.text.length
      else if (chunk.type === 'block-end' && chunk.block.type === 'text')
        characters += chunk.block.text.length
      else continue
      if (characters > options.resultChars * 2) break
      assembler.push(chunk)
    }
    scope.throwIfAborted()
    if (!ownsSession()) throw new Error('Session access changed during the model request.')
    const result = assembler
      .blocks()
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('\n')
      .trim()
    if (finished && result && result.length <= options.resultChars) return result
  } catch (error) {
    signal.throwIfAborted()
    ctx.logger?.warn?.(
      `reader translation failed after ${source.length} source characters: ${errorMessageOf(error)}`,
    )
  }
  throw new ZoteroError(options.failed, ZOTERO_UNEXPECTED)
}
