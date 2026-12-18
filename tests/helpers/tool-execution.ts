/** Typed single-tool execution fixture shared by unit and host specs. */
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { ToolExecutionResult, ToolFailure } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'

interface ToolExecutionCommon {
  readonly meta?: JsonValue
  readonly content?: readonly ContentBlock[]
}

export type ToolExecutionInit = ToolExecutionCommon &
  (
    | { readonly isError: false; readonly value?: JsonValue }
    | { readonly isError: true; readonly error: ToolFailure }
  )

/** Build one fully typed execution result for a stub or approval-boundary test. */
export function toolExecutionResult(init: ToolExecutionInit): ToolExecutionResult {
  const content = [...(init.content ?? [])]
  const common = init.meta === undefined ? {} : { meta: init.meta }
  return init.isError
    ? { isError: true, error: init.error, content, ...common }
    : { isError: false, value: init.value ?? null, content, ...common }
}
