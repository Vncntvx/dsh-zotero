/**
 * Typed `ToolBatchResult` fixtures for host specs that stub `ctx.tools.execute`.
 *
 * The upstream contracts are a discriminated union: a success carries a
 * `value` and no `error`, a failure carries `error` and no `value`, every
 * content entry is a real `ContentBlock`, and a call id is branded. Specs pass
 * only the arm they vary instead of restating the whole batch behind
 * `as never`, which used to hide contract drift.
 */
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { ToolBatchResult, ToolCallResult, ToolFailure } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { toolExecutionResult } from '../../helpers/tool-execution.js'

export { toolExecutionResult }

interface ToolBatchCommon {
  readonly callId?: string
  readonly meta?: JsonValue
  readonly content?: readonly ContentBlock[]
}

/** The two real execution arms, with only their own fields available. */
export type ToolBatchResultInit = ToolBatchCommon &
  (
    | { readonly isError: false; readonly value?: JsonValue }
    | { readonly isError: true; readonly error: ToolFailure }
  )

/** One plain text block, the only kind the library-write gateway projects. */
export function textContent(text: string): ContentBlock {
  return { type: 'text', text }
}

/** One legal non-text block, so specs can assert that non-text content is filtered. */
export function nonTextContent(text = 'internal reasoning'): ContentBlock {
  return { type: 'reasoning', text }
}

/** Build a model-ordered, one-call batch with a branded call id. */
export function toolBatchResult(init: ToolBatchResultInit): ToolBatchResult {
  const one: ToolCallResult = {
    callId: ToolCallId(init.callId ?? 'call-1'),
    result: toolExecutionResult(init),
  }
  return { results: [one], additionalContexts: [], concluded: false }
}
