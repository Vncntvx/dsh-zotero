// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  ResearchOrigin,
  type ResearchOriginFace,
} from '../../../src/client/components/workspace/ResearchOrigin.tsx'
import { mockT } from '../helpers/mock-translate.ts'

afterEach(cleanup)

const selection = {
  sessionId: 'current',
  scope: 'workspace',
  artifactId: 'question',
  revision: 'a'.repeat(64),
} as const
const now = 1_700_000_000_000
const id = SessionId('origin')

function face(title: string, allowed: boolean, open = vi.fn()): ResearchOriginFace {
  const snapshot: SessionListState = {
    ids: [id],
    phase: 'ready',
    projectionsBySession: {},
    byId: {
      [id]: {
        id,
        title,
        displayTitle: title,
        blank: false,
        running: false,
        retainedBy: {},
        updatedAt: now - 60_000,
      },
    },
  }
  return {
    useSessions: (select) => select(snapshot),
    useSessionAccess: (_, action) => allowed || action === 'session/list',
    open,
    cancel: vi.fn(),
    language: 'en',
  }
}

it('uses the renamed session title without changing the selected evidence identity', () => {
  const open = vi.fn()
  const { rerender } = render(
    <ResearchOrigin
      id={id}
      selection={selection}
      face={face('Initial topic', true, open)}
      now={now}
      t={mockT}
    />,
  )
  expect(screen.getByText(/Initial topic/)).toBeTruthy()
  rerender(
    <ResearchOrigin
      id={id}
      selection={selection}
      face={face('Revised topic', true, open)}
      now={now}
      t={mockT}
    />,
  )
  expect(screen.getByText(/Revised topic/)).toBeTruthy()
  expect(screen.queryByText(/Initial topic/)).toBeNull()
  const button = screen.getByRole('button', { name: mockT('researchOpenSession') })
  fireEvent.click(button)
  expect(open).toHaveBeenCalledWith({ ...selection, kind: 'session' }, button.id, id)
})

it('withdraws original-record navigation if the session is listed but history access is revoked', () => {
  const { rerender } = render(
    <ResearchOrigin
      id={id}
      selection={selection}
      face={face('Visible topic', true)}
      now={now}
      t={mockT}
    />,
  )
  expect(screen.getByRole('button', { name: mockT('researchOpenSubmission') })).toBeTruthy()
  rerender(
    <ResearchOrigin
      id={id}
      selection={selection}
      face={face('Visible topic', false)}
      now={now}
      t={mockT}
    />,
  )
  expect(screen.getByText(/Visible topic/)).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
})
