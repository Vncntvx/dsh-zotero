// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ZoteroLocatePassageCandidateView } from '../../src/contract.ts'
import {
  ChatEvidenceActions,
  type ChatEvidenceFace,
} from '../../src/client/components/ChatEvidenceActions.tsx'
import { deferred } from '../helpers/sync.ts'
import { mockT } from './helpers/mock-translate.ts'

type ActionProps = Parameters<typeof ChatEvidenceActions>[0]
const sessionId = SessionId('s1')
const attachmentRef = 'zotero://user/0/attachment/PDF00001'
const ref = 'zotero://user/0/item/PAPER001'
const text = 'a selected answer passage'

function passage(preview: string, pageLabel: string): ZoteroLocatePassageCandidateView {
  return {
    ref,
    sourceRef: attachmentRef,
    attachmentRef,
    source: 'annotation',
    title: 'A paper',
    text: preview,
    pageLabel,
    matchedField: 'text',
    position: { pageIndex: Number(pageLabel) - 1, rects: [] },
    previewTruncated: false,
  }
}

function props(
  options: {
    text?: string
    session?: boolean
    global?: readonly string[]
    candidates?: ZoteroLocatePassageCandidateView[]
    locate?: ChatEvidenceFace['locatePassage']
  } = {},
) {
  const openEvidence = vi.fn<ChatEvidenceFace['openEvidence']>(async () => {})
  const locatePassage = vi.fn<ChatEvidenceFace['locatePassage']>(
    options.locate ?? (async () => ({ ok: true, value: { candidates: options.candidates ?? [] } })),
  )
  const notify = vi.fn()
  const dismiss = vi.fn()
  const clearSelection = vi.fn()
  const value = {
    readText: () => options.text ?? text,
    dismiss,
    clearSelection,
    trigger: 'contextmenu',
    sessionId,
    useAccess: () => options.session !== false,
    useRemoteAccess: (name: string) =>
      (options.global ?? ['zotero/resolveAttachment']).includes(name),
    useProjection: (key: string) => (key === 'workingDirectory' ? '/workspace' : undefined),
    useSession: (select: (snapshot: { cwd?: string }) => unknown) => select({ cwd: '/workspace' }),
    useSessions: (select: (snapshot: never) => unknown) =>
      select({
        ids: [sessionId],
        byId: { [sessionId]: { cwd: '/workspace' } },
        phase: 'ready',
        projectionsBySession: {},
      } as never),
    locatePassage,
    openEvidence,
    notify,
    t: mockT,
  } as unknown as ActionProps
  return { value, openEvidence, notify, dismiss, clearSelection, locatePassage }
}

const click = async (name: string) => {
  await act(async () => fireEvent.click(screen.getByRole('button', { name })))
}

afterEach(cleanup)

it('searches the session by default and opens only the candidate the user chooses', async () => {
  const candidates = [
    passage('First candidate passage.', '3'),
    passage('Second candidate passage.', '8'),
  ]
  const p = props({ candidates })
  const { container } = render(<ChatEvidenceActions {...p.value} />)
  await click(mockT('chatEvidenceTitle'))
  expect(p.locatePassage).toHaveBeenCalledWith(
    { sessionId, scope: 'session', text, limit: 5 },
    expect.any(AbortSignal),
  )
  expect(p.openEvidence).not.toHaveBeenCalled()
  const first = screen.getByRole('menuitem', { name: /First candidate passage/u })
  expect(container.contains(first)).toBe(true)
  await act(async () =>
    fireEvent.click(screen.getByRole('menuitem', { name: /Second candidate passage/u })),
  )
  expect(p.openEvidence.mock.calls[0]?.[2]).toEqual(candidates[1])
  expect(p.dismiss).toHaveBeenCalledOnce()
  expect(p.clearSelection).toHaveBeenCalledOnce()
})

it('shows global lookup only with the global grant and requires the attachment grant for opening', async () => {
  const p = props({
    global: ['zotero/locatePassage'],
    candidates: [passage('One candidate.', '8')],
  })
  render(<ChatEvidenceActions {...p.value} />)
  await click(mockT('chatEvidenceLibrary'))
  expect(p.locatePassage.mock.calls[0]?.[0].scope).toBe('library')
  await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: /One candidate/u })))
  expect(p.openEvidence).not.toHaveBeenCalled()
})

it('dismisses previous candidates while another lookup is pending', async () => {
  const pending = deferred<Awaited<ReturnType<ChatEvidenceFace['locatePassage']>>>()
  const p = props({
    global: ['zotero/locatePassage', 'zotero/resolveAttachment'],
    locate: async ({ scope }) =>
      scope === 'session'
        ? { ok: true, value: { candidates: [passage('Previous result', '3')] } }
        : pending.promise,
  })
  render(<ChatEvidenceActions {...p.value} />)
  await click(mockT('chatEvidenceTitle'))
  const previous = screen.getByRole('menuitem', { name: /Previous result/u })
  await click(mockT('chatEvidenceLibrary'))
  expect(screen.queryByRole('menuitem')).toBeNull()
  fireEvent.click(previous)
  expect(p.openEvidence).not.toHaveBeenCalled()
  expect(p.locatePassage.mock.calls[1]?.[1].aborted).toBe(false)
  await act(async () =>
    pending.resolve({ ok: true, value: { candidates: [passage('Latest result', '8')] } }),
  )
  expect(screen.getByRole('menuitem', { name: /Latest result/u })).toBeTruthy()
})

it('hides locate when the session grant is missing, even with a global grant', () => {
  const p = props({ session: false, global: ['zotero/locatePassage'] })
  const { container } = render(<ChatEvidenceActions {...p.value} />)
  expect(container.innerHTML).toBe('')
})

it('notifies for an invalid selection and for an empty result', async () => {
  const short = props({ text: 'short' })
  const { unmount } = render(<ChatEvidenceActions {...short.value} />)
  await click(mockT('chatEvidenceTitle'))
  expect(short.notify).toHaveBeenCalledWith(mockT('chatEvidenceLength'))
  expect(short.locatePassage).not.toHaveBeenCalled()
  unmount()

  const empty = props()
  render(<ChatEvidenceActions {...empty.value} />)
  await click(mockT('chatEvidenceTitle'))
  expect(empty.notify).toHaveBeenCalledWith(mockT('chatEvidenceNoMatch'))
  expect(screen.queryByRole('menu')).toBeNull()
})

it('aborts a lookup and discards its eventual result when session access is revoked', async () => {
  const delayed = deferred<Awaited<ReturnType<ChatEvidenceFace['locatePassage']>>>()
  const p = props({ locate: () => delayed.promise })
  const view = render(<ChatEvidenceActions {...p.value} />)
  await click(mockT('chatEvidenceTitle'))
  const signal = p.locatePassage.mock.calls[0]?.[1]
  view.rerender(<ChatEvidenceActions {...p.value} useAccess={() => false} />)
  expect(signal?.aborted).toBe(true)
  await act(async () =>
    delayed.resolve({ ok: true, value: { candidates: [passage('Late passage.', '8')] } }),
  )
  expect(screen.queryByRole('menuitem')).toBeNull()
  expect(p.notify).not.toHaveBeenCalled()
})
