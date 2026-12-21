// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ResearchArtifacts } from '../../../src/client/components/workspace/ResearchArtifacts.tsx'
import type { SourcePageCall } from '../../../src/client/components/workspace/useSourcePage.ts'
import { buildSourceWorkspace } from '../../../src/sources/ledger.js'
import { mockT } from '../helpers/mock-translate.ts'

afterEach(cleanup)

describe('ResearchArtifacts', () => {
  it('loads the selected persistent scope and reports an empty artifact list', async () => {
    const sourcePage = vi.fn<SourcePageCall>(async (request) => ({
      ok: true,
      value: {
        ...request,
        offset: request.offset ?? 0,
        revision: 1,
        limit: 20,
        total: 0,
        workspace: buildSourceWorkspace([]),
      },
    }))
    render(
      <ResearchArtifacts
        artifacts={[
          {
            id: 'session-artifact',
            kind: 'EvidenceSet',
            heads: ['a'.repeat(64)],
            rowCount: 1,
            status: 'complete',
            stage: 'reading',
          },
        ]}
        sessionId="research-session"
        sourcePage={sourcePage}
        t={mockT}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: mockT('researchScopeWorkspace') }))
    expect(await screen.findByText(mockT('researchNoArtifacts'))).toBeTruthy()
    expect(sourcePage).toHaveBeenCalledWith(
      expect.objectContaining({ researchScope: 'workspace', target: { kind: 'research-list' } }),
      expect.any(AbortSignal),
    )
    fireEvent.click(screen.getByRole('button', { name: mockT('researchScopeProfile') }))
    await screen.findByText(mockT('researchNoArtifacts'))
    expect(sourcePage).toHaveBeenLastCalledWith(
      expect.objectContaining({ researchScope: 'profile', target: { kind: 'research-list' } }),
      expect.any(AbortSignal),
    )
  })

  it('pages artifact IDs, opens a historical revision and reports an unavailable evidence target', async () => {
    const head = 'a'.repeat(64)
    const old = 'b'.repeat(64)
    const stage = {
      id: 'handoff',
      kind: 'EvidenceSet',
      stage: 'reading',
      status: 'complete',
      heads: [head],
      rowCount: 1,
    } as const
    const sourcePage: SourcePageCall = async (request) => {
      const view = buildSourceWorkspace([])
      const { target } = request
      const content =
        target.kind === 'research-list'
          ? { research: [{ ...stage, heads: [head] }] }
          : target.kind === 'research-history'
            ? {
                researchHistory: [
                  {
                    revision: old,
                    parents: [],
                    status: 'partial' as const,
                    gaps: ['Later paper pending'],
                    seq: 3,
                  },
                ],
              }
            : {
                researchHeader: {
                  version: 2 as const,
                  artifactId: 'handoff',
                  kind: 'EvidenceSet' as const,
                  revision: old,
                  stage: 'reading',
                  status: 'partial' as const,
                  parents: [],
                  gaps: ['Later paper pending'],
                  inputs: [{ artifactId: 'scope', revision: head, rowIds: ['question'] }],
                },
                researchRows: [
                  {
                    rowId: 'result',
                    fields: {},
                    origin: 'author-report' as const,
                    sources: [
                      { sourceId: 'read:0', quote: 'observed phrase', relation: 'limits' as const },
                    ],
                    observations: [
                      {
                        id: 'read:0',
                        callId: 'read',
                        kind: 'fulltext' as const,
                        ref: 'paper',
                        text: 'The observed phrase appears here.',
                        fingerprint: 'c'.repeat(64),
                        attachmentRef: 'zotero://user/0/item/QWER1234?server=connected',
                      },
                    ],
                  },
                ],
              }
      return {
        ok: true,
        value: {
          ...request,
          revision: 15,
          offset: request.offset ?? 0,
          limit: 1,
          total: target.kind === 'research-list' ? 2 : 1,
          workspace: { ...view, ...content },
        },
      }
    }
    const openPdf = vi.fn(async () => {
      throw new Error('Missing PDF')
    })
    const view = render(
      <ResearchArtifacts artifacts={[{ ...stage, heads: [head], id: 'first' }]} t={mockT} />,
    )
    expect(screen.getByText(mockT('researchLimitedHistory'))).toBeTruthy()
    view.rerender(
      <ResearchArtifacts
        artifacts={[{ ...stage, heads: [head], id: 'first' }]}
        total={2}
        t={mockT}
        sessionId="flow"
        sourcePage={sourcePage}
        currentServerId="connected"
        openPdf={openPdf}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: mockT('sourcePageMore') }))
    const item = (await screen.findByText('handoff')).closest('li')!
    const toggle = within(item).getByRole('button', { name: mockT('researchHistory') })
    fireEvent.click(toggle)
    const revise = `bbbbbbbb · ${mockT('researchStatusPartial')}`
    fireEvent.click(await screen.findByRole('button', { name: revise }))
    expect(await screen.findByText('Later paper pending')).toBeTruthy()
    expect(
      screen.getByRole('button', { name: `${mockT('researchOpenRevision')} · aaaaaaaa` }),
    ).toBeTruthy()
    const summary = screen.getByText(
      new RegExp(`paper · ${mockT('researchSourceFulltext')} ${mockT('researchRelationLimits')}`),
    )
    const observation = summary.closest('details')!
    fireEvent.click(summary)
    expect(within(observation).getByText(mockT('researchObservedQuote'))).toBeTruthy()
    expect(within(observation).getByText(mockT('researchInstanceMatched'))).toBeTruthy()
    fireEvent.click(within(observation).getByRole('button', { name: mockT('researchOpenSource') }))
    expect(openPdf).toHaveBeenCalledWith('zotero://user/0/item/QWER1234?server=connected', {
      quote: 'observed phrase',
      contentFingerprint: 'sha256:' + 'c'.repeat(64),
      sourceType: 'search',
    })
    expect(await screen.findByRole('alert')).toBeTruthy()
    fireEvent.click(toggle)
    expect(screen.queryByRole('button', { name: revise })).toBeNull()
    view.rerender(
      <ResearchArtifacts
        artifacts={[{ ...stage, heads: [head], id: 'first' }]}
        total={2}
        t={mockT}
        sessionId="flow"
        sourcePage={sourcePage}
        currentServerId="another-instance"
        openPdf={openPdf}
      />,
    )
    expect(await screen.findByText(mockT('researchLocationUnverified'))).toBeTruthy()
  })

  it('keeps observations accessible when Reader is unavailable', async () => {
    const revision = 'b'.repeat(64)
    const sourcePage: SourcePageCall = async (request) => ({
      ok: true,
      value: {
        ...request,
        offset: request.offset ?? 0,
        revision: 15,
        limit: 50,
        total: 1,
        workspace: {
          ...buildSourceWorkspace([]),
          researchRows: [
            {
              rowId: 'finding',
              fields: { value: null },
              text: 'Evidence is incomplete',
              observations: [
                {
                  id: 'one',
                  callId: 'read',
                  ref: '10.1000/a',
                  kind: 'fulltext',
                  start: 5,
                  end: 15,
                  text: 'window excerpt',
                },
                { id: 'two', callId: 'read', ref: '10.1000/b', kind: 'fulltext', start: 0 },
                {
                  id: 'three',
                  callId: 'read',
                  ref: '10.1000/c',
                  kind: 'fulltext',
                  locator: 'Results',
                  attachmentRef: 'attachment',
                },
                { id: 'four', callId: 'read', ref: '10.1000/d', kind: 'metadata' },
              ],
            },
          ],
        },
      },
    })
    const artifacts = [
      {
        id: 'comparison',
        kind: 'ClaimEvidenceMap' as const,
        heads: [revision],
        rowCount: 1,
        status: 'partial' as const,
        stage: 'compare',
      },
    ]
    const view = render(<ResearchArtifacts artifacts={[]} t={mockT} />)
    expect(screen.queryByText('bbbbbbbb')).toBeNull()
    view.rerender(
      <ResearchArtifacts
        artifacts={artifacts}
        sessionId="research-session"
        sourcePage={sourcePage}
        t={mockT}
      />,
    )
    fireEvent.click(screen.getByText('bbbbbbbb'))
    expect(await screen.findByText('Evidence is incomplete')).toBeTruthy()
    expect(screen.getByText(/5–15/)).toBeTruthy()
    expect(screen.getByText('window excerpt')).toBeTruthy()
    expect(screen.getByText(/Results/)).toBeTruthy()
    expect(await screen.findByText(mockT('researchLocationUnverified'))).toBeTruthy()
    expect(screen.queryByText('打开来源')).toBeNull()
  })

  it('uses the authorized revision page and opens observed source geometry', async () => {
    const revision = 'a'.repeat(64)
    const position = { pageIndex: 2, rects: [{ x: 0, y: 1, width: 2, height: 3 }] }
    const page = vi.fn<SourcePageCall>(async (request) => ({
      ok: true,
      value: {
        sessionId: request.sessionId,
        target: request.target,
        revision: 15,
        offset: 0,
        limit: 50,
        total: 1,
        workspace: {
          ...buildSourceWorkspace([]),
          researchRows: [
            {
              rowId: 'finding',
              fields: { result: 28 },
              observations: [
                {
                  id: 'retrieve:0',
                  callId: 'retrieve',
                  ref: 'paper',
                  kind: 'annotation',
                  text: 'Reported result',
                  attachmentRef: 'zotero://user/0/item/QWER1234?server=connected',
                  pageLabel: '3',
                  position,
                },
              ],
            },
          ],
        },
      },
    }))
    const openPdf = vi.fn(async () => {})
    render(
      <ResearchArtifacts
        sessionId="research-session"
        sourcePage={page}
        openPdf={openPdf}
        currentServerId="connected"
        artifacts={[
          {
            id: 'comparison',
            kind: 'ClaimEvidenceMap',
            heads: [revision],
            rowCount: 1,
            status: 'complete',
            stage: 'compare',
          },
        ]}
        t={mockT}
      />,
    )
    fireEvent.click(screen.getByText('aaaaaaaa'))
    expect(await screen.findByText('Reported result')).toBeTruthy()
    expect(page).toHaveBeenCalledWith(
      {
        sessionId: 'research-session',
        researchScope: 'session',
        offset: 0,
        target: { kind: 'research', id: 'comparison', revision },
      },
      expect.any(AbortSignal),
    )
    fireEvent.click(screen.getByText('打开来源'))
    expect(openPdf).toHaveBeenCalledWith('zotero://user/0/item/QWER1234?server=connected', position)
  })
})
