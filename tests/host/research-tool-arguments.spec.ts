import { describe, expect, it, vi } from 'vitest'
import { setupHostLane } from '../helpers/lanes/host-lane.js'
import { researchSubmission, researchToolDriver } from './support/research-tool-fixtures.js'
import type ZoteroService from '../../src/index.js'

describe('zotero_research argument contract', () => {
  it('rejects inapplicable parameters before reading research state or storage', async () => {
    const lane = await setupHostLane({}, { sessions: 'memory' })
    try {
      const service = lane.ctx.get('zotero') as ZoteroService
      const state = vi.spyOn(service, 'researchState')
      const load = vi.spyOn(service.researchStore, 'load')
      const save = vi.spyOn(service.researchStore, 'save')
      const copy = vi.spyOn(service.researchStore, 'copyArtifact')
      const { call } = researchToolDriver(lane)
      const revision = 'a'.repeat(64)
      const invalid = [
        { action: 'list', target: 'artifacts', sop: 'zotero-research-workflow' },
        { action: 'read', target: 'artifacts', id: 'q', activate: true },
        { action: 'promote', id: 'q', profile: 'general' },
        { action: 'promote', id: 'q', sourceScope: 'profile' },
        { action: 'list', target: 'history' },
        { action: 'list', target: 'artifacts', ref: '10.1000/a' },
        { action: 'list', target: 'artifacts', sourceKind: 'fulltext' },
        { action: 'list', target: 'artifacts', callId: 'call-1' },
        { action: 'list', target: 'sources', kind: 'EvidenceSet' },
        { action: 'list', target: 'sources', status: 'complete' },
        { action: 'list', target: 'sources', stage: 'scope' },
        { action: 'read', target: 'history', id: 'q', revision },
        { action: 'read', target: 'sources', id: 'q', revision },
        { action: 'read', target: 'sources', id: 'q', limit: 1 },
        { action: 'read', target: 'sources', id: 'q', cursor: 'cursor' },
        { ...researchSubmission, scope: 'profile' },
        { action: 'guide', sop: 'zotero-research-workflow', activate: true },
      ]
      for (const args of invalid) {
        const result = await call(undefined, args)
        expect(result.isError, JSON.stringify(args)).toBe(true)
        expect(result.error?.info, JSON.stringify(args)).toMatchObject({
          name: 'ToolArgsError',
          code: 'INVALID_ARGS',
        })
      }
      expect(state).not.toHaveBeenCalled()
      expect(load).not.toHaveBeenCalled()
      expect(save).not.toHaveBeenCalled()
      expect(copy).not.toHaveBeenCalled()
    } finally {
      await lane.teardown()
    }
  })

  it('accepts target-appropriate filters and validates cursors after reading research state', async () => {
    const lane = await setupHostLane({}, { sessions: 'memory' })
    try {
      const service = lane.ctx.get('zotero') as ZoteroService
      const state = vi.spyOn(service, 'researchState')
      const { agentFor, call } = researchToolDriver(lane)
      const owner = await agentFor('research-arguments')
      owner.session.append('turn/start', { turn: 1 })
      owner.session.append('step/start', { turn: 1, step: 1 })

      expect(
        await call(owner, {
          action: 'list',
          target: 'artifacts',
          kind: 'ResearchQuestion',
          status: 'complete',
          stage: 'scope',
        }),
      ).toMatchObject({ value: { result: { total: 0 } } })
      expect(
        await call(owner, {
          action: 'list',
          target: 'sources',
          ref: '10.1000/a',
          sourceKind: 'fulltext',
          callId: 'call-1',
        }),
      ).toMatchObject({ value: { result: { total: 0 } } })
      expect(
        await call(owner, { action: 'read', target: 'history', id: 'q', limit: 2 }),
      ).toMatchObject({ value: { result: { total: 0 } } })
      expect(await call(owner, { action: 'read', target: 'sources', id: 'q' })).toMatchObject({
        value: { result: { status: 'not-found' } },
      })
      expect(
        await call(owner, { action: 'read', target: 'artifacts', id: 'q', limit: 5 }),
      ).toMatchObject({ value: { result: { status: 'not-found' } } })
      expect(state).toHaveBeenCalledTimes(5)

      const cursor = await call(owner, {
        action: 'list',
        target: 'artifacts',
        cursor: 'stale',
      })
      expect(cursor).toMatchObject({
        isError: true,
        error: { info: { name: 'ToolArgsError', code: 'INVALID_ARGS' } },
      })
      expect((cursor.content[0] as { text: string }).text).toContain('cursor is invalid or stale')
      expect(state).toHaveBeenCalledTimes(6)

      const guide = await call(undefined, {
        action: 'guide',
        sop: 'zotero-research-workflow',
        activate: false,
      })
      expect(guide.isError).toBe(false)
      expect(state).toHaveBeenCalledTimes(6)
    } finally {
      await lane.teardown()
    }
  })
})
