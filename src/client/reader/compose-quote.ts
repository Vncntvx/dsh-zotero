import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'

type QuoteSource = object
type QuoteParts = readonly (string | false | undefined)[]
type QuoteInput = Pick<InputActions, 'insertQuote' | 'persistDraft'>

export function composeQuote(parts: QuoteParts, source?: QuoteSource | readonly QuoteSource[]) {
  return [...parts, source === undefined ? undefined : JSON.stringify(source)]
    .filter(Boolean)
    .join('\n\n')
}

export function insertReaderQuote(
  input: QuoteInput,
  draft: string,
  display: NonNullable<Parameters<QuoteInput['insertQuote']>[1]>,
) {
  if (!input.insertQuote(draft, display)) return false
  input.persistDraft()
  return true
}
