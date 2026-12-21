// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ResearchArtifacts } from '../../../src/client/components/workspace/ResearchArtifacts.tsx'
import type { SourcePageCall } from '../../../src/client/components/workspace/useSourcePage.ts'
import { buildSourceWorkspace } from '../../../src/sources/ledger.js'
import { mockT } from '../helpers/mock-translate.ts'

const { writeClipboard } = vi.hoisted(() => ({ writeClipboard: vi.fn() }))
vi.mock('@deepseek-ai/dsh-client-ui-primitives/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@deepseek-ai/dsh-client-ui-primitives/client')>()),
  writeClipboard,
}))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  writeClipboard.mockReset()
})

it('renders head origins, opens protocol links, copies diagnostics and selects inputs', async () => {
  writeClipboard.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('denied'))
  const revision = 'a'.repeat(64)
  const originFace = {
    useSessions: (selector: (state: unknown) => unknown) =>
      selector({
        byId: { [revision]: { displayTitle: 'Origin session', updatedAt: 2000 } },
        phase: 'ready',
      }),
    useSessionAccess: () => true,
    open: vi.fn(),
    language: 'en',
    cancel: vi.fn(),
  }
  const sourcePage = vi.fn<SourcePageCall>(async (request) => {
    const target = request.target as { id: string; revision: string; kind: string }
    const workspace = buildSourceWorkspace([])
    if (target.kind === 'research-list' || target.kind === 'research-history') {
      return {
        ok: true,
        value: { ...request, offset: 0, revision: 1, limit: 20, total: 0, workspace },
      }
    }
    return {
      ok: true,
      value: {
        ...request,
        offset: 0,
        revision: 1,
        limit: 20,
        total: 1,
        workspace: {
          ...workspace,
          researchHeader: {
            version: 2,
            artifactId: target.id,
            kind: 'EvidenceSet',
            revision: target.revision,
            stage: 'reading',
            status: 'complete',
            parents: [],
            gaps: [],
            inputs: [{ artifactId: 'scope', revision, rowIds: ['question'] }],
          },
          researchRows: [
            {
              rowId: 'row-1',
              fields: { empty: null },
              origin: 'author-report',
              observations: [
                {
                  id: 'obs-1',
                  callId: 'call-1',
                  ref: 'zotero://user/0/item/ABCD1234',
                  kind: 'metadata',
                  text: '',
                  serverId: 'S1',
                },
                { id: 'obs-2', callId: '', ref: '', kind: 'metadata', text: '' },
              ],
            },
          ],
        },
      },
    }
  })
  const openProtocol = vi.fn(async () => true)
  render(
    <ResearchArtifacts
      artifacts={[
        {
          id: 'handoff',
          kind: 'EvidenceSet',
          heads: [revision],
          headOrigins: [
            {
              revision,
              origin: {
                sessionId: revision,
                callId: 'call-1',
                seq: 2,
                formatVersion: 4,
                settledAt: 2000,
              },
            },
          ],
          rowCount: 1,
          status: 'complete',
          stage: 'reading',
        } as never,
      ]}
      sessionId="flow"
      currentServerId="S1"
      sourcePage={sourcePage}
      originFace={originFace as never}
      openProtocol={openProtocol}
      t={mockT}
    />,
  )
  expect(screen.getByText(/Origin session/)).toBeTruthy()
  fireEvent.click(screen.getByText('aaaaaaaa'))
  expect(await screen.findByText('row-1')).toBeTruthy()
  const summaries = screen.getAllByText(/zotero:\/\/user\/0\/item\/ABCD1234|metadata/)
  for (const summary of summaries) fireEvent.click(summary)
  fireEvent.click(screen.getByRole('button', { name: mockT('openInZotero') }))
  expect(openProtocol).toHaveBeenCalledWith('zotero://select/library/items/ABCD1234')
  const copies = screen.getAllByRole('button', { name: mockT('copy') })
  fireEvent.click(copies[0]!)
  expect(await screen.findByText(mockT('copied'))).toBeTruthy()
  fireEvent.click(copies[1]!)
  expect(await screen.findByText(mockT('libraryCopyClipboardUnavailable'))).toBeTruthy()
  const inputButton = screen.getByRole('button', {
    name: `${mockT('researchOpenRevision')} · aaaaaaaa`,
  })
  fireEvent.click(inputButton)
  await waitFor(() => {
    expect(sourcePage).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { kind: 'research', id: 'scope', revision, rowIds: ['question'] },
      }),
      expect.any(AbortSignal),
    )
  })
  expect(originFace.cancel).toHaveBeenCalled()
})

it('keeps the inspection interval bounded and ignores the already-selected scope', async () => {
  vi.useFakeTimers()
  const view = render(
    <ResearchArtifacts
      artifacts={[
        {
          id: 'artifact',
          kind: 'EvidenceSet',
          heads: ['a'.repeat(64)],
          rowCount: 1,
          status: 'complete',
          stage: 'reading',
        },
      ]}
      t={mockT}
    />,
  )
  const details = document.querySelector('details')!
  details.open = true
  act(() => {
    fireEvent(details, new Event('toggle'))
  })
  act(() => {
    vi.advanceTimersByTime(60_000)
  })
  const active = screen.getByRole('button', { name: mockT('researchScopeSession') })
  expect(active.getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(active)
  expect(active.getAttribute('aria-pressed')).toBe('true')
  view.unmount()
})
