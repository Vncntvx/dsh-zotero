import { afterEach, describe, expect, it, vi } from 'vitest'
import { createUnpublishedSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { ZoteroService } from '../../src/service.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'
import { type HostLane, setupHostLane } from '../helpers/lanes/host-lane.js'

let lane: HostLane | undefined

afterEach(async () => {
  vi.restoreAllMocks()
  await lane?.ctx.fiber.dispose()
  await lane?.teardown()
  lane = undefined
})

const commit: ResearchCommit = {
  version: 2,
  artifactId: 'question',
  kind: 'ResearchQuestion',
  revision: 'a'.repeat(64),
  parents: [],
  inputs: [],
  stage: 'research',
  status: 'complete',
  gaps: [],
  changes: [],
}

function resultEvent(overrides: Record<string, unknown> = {}, data: Record<string, unknown> = {}) {
  return {
    type: 'tool/result',
    seq: 2,
    time: 2000,
    data: {
      message: { toolCallId: 'origin-call', isError: false },
      meta: {
        researchCommit: commit,
        researchOriginSessionId: 'origin-session',
        researchScope: 'workspace',
        researchRecordedScopeId: 'origin-scope',
      },
      ...data,
    },
    ...overrides,
  }
}

describe('settled research origin listener', () => {
  it('confirms matching tool results and nested PTC dispatches against the research store', async () => {
    lane = await setupHostLane()
    const service = lane.ctx.get('zotero') as ZoteroService
    const confirm = vi.spyOn(service.researchStore, 'confirmOrigin').mockResolvedValue()
    const session = await createUnpublishedSession(lane.ctx, {
      id: SessionId('origin-session'),
    })

    await lane.ctx.emit('session/event', session, resultEvent() as never)
    expect(confirm).toHaveBeenCalledWith('workspace', 'origin-scope', commit, {
      sessionId: 'origin-session',
      callId: 'origin-call',
      seq: 2,
      formatVersion: session.header.version,
      settledAt: 2000,
    })

    await lane.ctx.emit('session/event', session, {
      type: 'tool/ptc-dispatch',
      seq: 3,
      time: 3000,
      data: {
        subCallId: 'nested-call',
        isError: false,
        meta: resultEvent().data.meta,
      },
    } as never)
    expect(confirm).toHaveBeenLastCalledWith(
      'workspace',
      'origin-scope',
      commit,
      expect.objectContaining({ callId: 'nested-call', seq: 3, settledAt: 3000 }),
    )
  })

  it('ignores unrelated, failed, malformed, and other-session events', async () => {
    lane = await setupHostLane()
    const service = lane.ctx.get('zotero') as ZoteroService
    const confirm = vi.spyOn(service.researchStore, 'confirmOrigin').mockResolvedValue()
    const session = await createUnpublishedSession(lane.ctx, {
      id: SessionId('origin-session'),
    })

    const ignored = [
      { ...resultEvent(), type: 'assistant/message' },
      resultEvent({}, { message: { toolCallId: 'origin-call', isError: true } }),
      resultEvent({}, { isError: true }),
      resultEvent({}, { meta: { ...resultEvent().data.meta, researchOriginSessionId: 'other' } }),
      resultEvent({}, { meta: { ...resultEvent().data.meta, researchScope: 'session' } }),
      resultEvent({}, { meta: { ...resultEvent().data.meta, researchRecordedScopeId: 7 } }),
      resultEvent({}, { message: { toolCallId: 7, isError: false } }),
      resultEvent({}, { meta: { ...resultEvent().data.meta, researchCommit: { invalid: true } } }),
    ]
    for (const event of ignored) {
      await lane.ctx.emit('session/event', session, event as never)
    }
    expect(confirm).not.toHaveBeenCalled()
  })

  it('reports a failed origin write without interrupting the event pipeline', async () => {
    lane = await setupHostLane()
    const service = lane.ctx.get('zotero') as ZoteroService
    vi.spyOn(service.researchStore, 'confirmOrigin').mockRejectedValueOnce(new Error('disk full'))
    const warn = vi.spyOn(lane.ctx.logger, 'warn').mockImplementation(() => {})
    const session = await createUnpublishedSession(lane.ctx, {
      id: SessionId('origin-session'),
    })

    await lane.ctx.emit('session/event', session, resultEvent() as never)
    await Promise.resolve()

    expect(warn).toHaveBeenCalledWith('Could not record the settled research revision origin.')
  })
})
