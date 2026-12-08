// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { ChatConversationViewNode, ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client'
import {
  TurnZoteroEvidence,
  turnZoteroEvidence,
} from '../../src/client/components/TurnZoteroEvidence.tsx'
import { settled } from './helpers/blocks.ts'
import { mockT } from './helpers/mock-translate.ts'
import { chatOf, toolRow } from './helpers/sources-tab-harness.tsx'

const one = 'zotero://user/0/item/PAPER001?server=S1'

type Props = Parameters<typeof TurnZoteroEvidence>[0]

/** One settled parsed-search call, owned by turn 1 only. */
function snapshotWithCall(): ChatSnapshot {
  const rows: ChatConversationViewNode[] = [
    toolRow(
      settled({ callId: 'search', name: 'zotero_search_parsed', meta: { evidenceRefs: [one] } }),
    ),
  ]
  const state = chatOf(rows)
  // Turn 1 owns every node; turn 2 owns none, modelling a page boundary that
  // has moved past this turn's tool calls.
  return {
    ...state,
    locations: {
      getTurn: (value: number) => (value === 1 ? state.order : []),
      getStep: () => [],
    },
  }
}

afterEach(cleanup)

it('shows nothing for a turn whose tool nodes are outside the loaded window', () => {
  expect(turnZoteroEvidence(snapshotWithCall(), 2)).toEqual([])
  const props = {
    useChat: ((select) => select(snapshotWithCall())) as Props['useChat'],
    t: mockT,
    turn: { turn: 2 } as Props['turn'],
    sessionId: 's1',
    useAccess: () => true,
  } as Props
  render(<TurnZoteroEvidence {...props} />)
  expect(screen.queryByText(/turnZoteroEvidence/u)).toBeNull()
})

it('still lists evidence for a turn inside the loaded window', () => {
  const listed = turnZoteroEvidence(snapshotWithCall(), 1)
  expect(listed).toEqual([{ ref: one, referenced: false }])
})
