import { formatQuoteText } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  ChatConversationViewNode,
  UserMessageNode,
} from '@deepseek-ai/dsh-client-ui-chat/client'
import { turnCitations } from '../../../src/client/reader/historical-citations.ts'
import { chatOf } from './sources-tab-harness.tsx'

export function citationSnapshot(text: string, extra: ChatConversationViewNode[] = []) {
  const user: UserMessageNode = {
    kind: 'user',
    source: null,
    time: 0,
    seq: 1,
    content: [{ type: 'text', text }],
  }
  const chat = chatOf([
    { kind: 'user', data: user, visibility: 'visible' } as ChatConversationViewNode,
    ...extra,
  ])
  return {
    ...chat,
    locations: { getTurn: (turn: number) => (turn === 1 ? chat.order : []), getStep: () => [] },
  }
}

export function citationsFromDraft(draft: string) {
  return turnCitations(citationSnapshot(formatQuoteText(draft)), 1)
}
