// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useScholarlyJob } from '../../../src/client/toolviews/useScholarlyJob.ts'
import type { IJobs, JobsSnapshot } from '@deepseek-ai/dsh-api-job-controller/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { settled } from '../helpers/blocks.ts'
import { createToolViewProps } from '../helpers/mock-disclosure.ts'
import { EvidenceToolView } from '../../../src/client/toolviews/EvidenceToolView.tsx'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function fakeJobs(initial: JobsSnapshot) {
  let snapshot = initial
  const listeners = new Set<() => void>()
  const state = {
    getSnapshot() {
      return snapshot
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
  const watchRows = vi.fn((_sessionId: SessionId) => () => {})
  const jobs: IJobs = {
    state,
    watchRows,
    observe: vi.fn(() => () => {}),
    kill: vi.fn(),
  } as unknown as IJobs
  return {
    jobs,
    watchRows,
    state,
    replace(next: JobsSnapshot) {
      snapshot = next
      for (const listener of listeners) listener()
    },
  }
}

function Probe({
  jobs,
  sessionId,
  seq,
  jobId,
  owner,
  mayObserve,
}: {
  jobs: IJobs
  sessionId: SessionId
  seq: number
  jobId: string
  owner?: string
  mayObserve?: boolean
}) {
  const job = useScholarlyJob(jobs, sessionId, seq, jobId, owner ?? sessionId, mayObserve ?? true)
  return (
    <div>
      <span data-testid="status">{job.status ?? 'none'}</span>
      <span data-testid="card">
        {job.result?.card?.returned === undefined ? 'none' : String(job.result.card.returned)}
      </span>
      <span data-testid="loading">{job.loading ? 'yes' : 'no'}</span>
    </div>
  )
}

it('binds live job state to the jobs service and releases its session roster', async () => {
  const sessionId = 'session' as SessionId
  const running = {
    rows: {
      [sessionId]: [
        {
          id: 'job',
          kind: 'scholarly',
          label: 'Search',
          status: 'running',
          owner: sessionId,
          startedAt: 1,
          output: { total: 0, earliest: 0 },
        },
      ],
    },
    observed: {},
  } as unknown as JobsSnapshot
  const fixture = fakeJobs(running)
  const fetch = vi.fn(async () =>
    Response.json({ status: 'completed', hasResult: true, card: { version: 1, returned: 2 } }),
  )
  vi.stubGlobal('fetch', fetch)
  const { unmount } = render(
    <Probe jobs={fixture.jobs} sessionId={sessionId} seq={4} jobId="job" />,
  )
  expect(screen.getByTestId('status').textContent).toBe('running')
  expect(fixture.watchRows).toHaveBeenCalledWith(sessionId)
  expect(fetch).not.toHaveBeenCalled()
  act(() => {
    fixture.replace({
      rows: {
        [sessionId]: [
          {
            id: 'job',
            kind: 'scholarly',
            label: 'Search',
            status: 'completed',
            owner: sessionId,
            startedAt: 1,
            output: { total: 0, earliest: 0 },
          },
        ],
      },
      observed: {},
    } as unknown as JobsSnapshot)
  })
  await waitFor(() => expect(screen.getByTestId('card').textContent).toBe('2'))
  expect(screen.getByTestId('status').textContent).toBe('completed')
  unmount()
})

it('renders the completed background result on the original card with job facts and full papers', async () => {
  const sessionId = 'session' as SessionId
  const fixture = fakeJobs({
    rows: {
      [sessionId]: [
        {
          id: 'job',
          kind: 'scholarly',
          label: 'Search',
          status: 'completed',
          owner: sessionId,
          startedAt: 1,
          output: { total: 0, earliest: 0 },
        },
      ],
    },
    observed: {},
  } as unknown as JobsSnapshot)
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('view=scholarly-job'))
      return Response.json({
        status: 'completed',
        hasResult: true,
        card: { version: 1, returned: 2, attempted: 2, answered: 2 },
      })
    return Response.json({
      version: 1,
      data: {
        papers: [{ title: 'Paper one' }, { title: 'Paper two' }],
        cardFacts: { returned: 2, attempted: 2, answered: 2 },
      },
    })
  })
  vi.stubGlobal('fetch', fetch)
  const block = settled({
    seq: 8,
    name: 'scholarly_search',
    call: { name: 'scholarly_search', argsRaw: JSON.stringify({ query: 'flood' }) },
    meta: {
      kind: 'background',
      jobId: 'job',
      resultSessionId: 'session',
      cardTool: 'scholarly_search',
    },
  })
  const props = createToolViewProps({
    toolName: 'scholarly_search',
    block,
    useZoteroClient: () => ({ ...{}, jobs: fixture.jobs }) as never,
  })
  render(<EvidenceToolView {...props} />)
  expect(await screen.findByText('Paper one')).toBeTruthy()
  expect(screen.getByText('Paper two')).toBeTruthy()
  expect(screen.getByText(/后台作业已完成/)).toBeTruthy()
  expect(screen.getByText(/2\/2 个索引应答/)).toBeTruthy()
  expect(fetch).toHaveBeenCalledWith(
    '/api/zotero/result?sessionId=session&seq=8&index=0',
    expect.anything(),
  )
})
