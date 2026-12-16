// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { en, zh } from '../../../src/client/locales.ts'
import { WriteToolView } from '../../../src/client/toolviews/WriteToolView.tsx'
import { makeTranslate, mockT } from '../helpers/mock-translate.ts'
import { createToolViewProps } from '../helpers/mock-disclosure.ts'
import { settled } from '../helpers/blocks.ts'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function renderDeclined(stage: string, t = mockT): void {
  const block = settled({
    call: {
      name: 'zotero_delete_library_tags',
      argsRaw: JSON.stringify({ tags: ['legacy'] }),
    },
    meta: { kind: 'declined', stage },
    content: [{ type: 'text', text: 'Declined: the write was not approved.' }],
  })

  render(
    <WriteToolView
      {...createToolViewProps({
        toolName: 'zotero_delete_library_tags',
        block,
        t,
      })}
    />,
  )
}

describe('WriteToolView decline labels', () => {
  it.each([
    ['session-approval', zh.toolDeclinedSessionApproval],
    ['plan-review', zh.toolDeclinedPlanReview],
  ] as const)('shows the %s label in the row and receipt', (stage, label) => {
    renderDeclined(stage)

    expect(screen.getAllByText(label).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Declined: the write was not approved.')).toBeTruthy()
  })

  it('uses the session-approval English label', () => {
    renderDeclined('session-approval', makeTranslate(en) as typeof mockT)

    expect(screen.getAllByText(en.toolDeclinedSessionApproval).length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText(en.toolDeclinedPlanReview)).toBeNull()
  })
})
