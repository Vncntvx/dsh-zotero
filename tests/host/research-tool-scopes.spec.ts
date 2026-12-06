import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUnpublishedSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session-store'
import { describe, expect, it } from 'vitest'
import { setupHostLane } from '../helpers/lanes/host-lane.js'
import { composeResearchStorage } from '../helpers/research-storage.js'
import ZoteroService from '../../src/index.js'

describe('research tool scopes', () => {
  it('isolates sessions, defaults composite protocols to workspace, and copies explicit promotion and import', async () => {
    const lane = await setupHostLane(
      {},
      {
        sessions: 'memory',
        compose: async (ctx) => {
          composeResearchStorage(ctx, [
            {
              id: 'workspace-stable-id',
              sessionIds: ['research-scope-owner', 'research-scope-reader'],
            },
          ])
        },
      },
    )
    try {
      const ownerSession = await createUnpublishedSession(lane.ctx, {
        id: SessionId('research-scope-owner'),
      })
      const readerSession = await createUnpublishedSession(lane.ctx, {
        id: SessionId('research-scope-reader'),
      })
      const otherSession = await createUnpublishedSession(lane.ctx, {
        id: SessionId('research-scope-other'),
      })
      for (const session of [ownerSession, readerSession, otherSession]) {
        session.append('turn/start', { turn: 1 })
        session.append('step/start', { turn: 1, step: 1 })
      }
      const agent = (session: Session) =>
        ({ id: session.header.id, session, ctx: lane.ctx }) as unknown as Agent
      const owner = agent(ownerSession)
      const reader = agent(readerSession)
      const other = agent(otherSession)
      let nextCall = 0
      const call = async (caller: Agent, args: object) => {
        const result = await lane.ctx.tools.execute({
          agent: caller,
          signal: AbortSignal.timeout(1000),
          log: { turn: 1, step: 1 },
          calls: [
            {
              type: 'tool-call',
              id: ToolCallId(`scope-${++nextCall}`),
              name: 'zotero_research',
              arguments: JSON.stringify(args),
            },
          ],
        })
        return result.results[0]!.result
      }
      const record = (artifactId: string, workflow?: string) => ({
        action: 'record',
        artifactId,
        kind: workflow ? 'ResearchQuestion' : 'EvidenceSet',
        parents: [],
        inputs: [],
        stage: 'scope',
        status: 'complete',
        gaps: [],
        changes: [
          {
            op: 'upsert',
            rowId: workflow ? 'protocol' : 'finding',
            row: {
              ...(!workflow && { origin: 'user' }),
              fields: {
                ...(workflow
                  ? {
                      question: 'Which conditions matter?',
                      scope: 'The supplied literature',
                      workflow,
                    }
                  : { claim: 'A user-supplied finding' }),
              },
            },
          },
        ],
      })
      const read = (id: string, scope: 'session' | 'workspace' | 'profile') => ({
        action: 'read',
        target: 'artifacts',
        id,
        scope,
      })

      expect((await call(owner, record('session-only'))).isError).toBe(false)
      expect((await call(owner, { ...record('direct-profile'), scope: 'profile' })).isError).toBe(
        true,
      )
      expect(await call(reader, read('session-only', 'session'))).toMatchObject({
        value: { result: { status: 'not-found' } },
      })
      expect((await call(owner, { action: 'promote', id: 'session-only' })).isError).toBe(false)
      expect(await call(reader, read('session-only', 'profile'))).toMatchObject({
        value: { result: { artifact: { artifactId: 'session-only' } } },
      })
      expect(
        (await call(reader, { action: 'import', id: 'session-only', sourceScope: 'profile' }))
          .isError,
      ).toBe(false)
      expect(await call(reader, read('session-only', 'workspace'))).toMatchObject({
        value: { result: { artifact: { artifactId: 'session-only' } } },
      })

      const composite = await call(owner, record('composite', 'zotero-systematic-review'))
      expect(composite.isError).toBe(false)
      expect(await call(reader, read('composite', 'workspace'))).toMatchObject({
        value: { result: { artifact: { artifactId: 'composite' } } },
      })
      expect(await call(other, read('composite', 'workspace'))).toMatchObject({ isError: true })

      const stagePlan = [{ id: 'read', sop: 'paper-digest', requires: [], produces: 'EvidenceSet' }]
      expect(
        await call(owner, {
          ...record('invalid-custom', 'custom'),
          workflowPlan: [{ ...stagePlan[0]!, sop: 'systematic-review' }],
        }),
      ).toMatchObject({ isError: true })
      const custom = await call(owner, {
        ...record('custom', 'custom'),
        workflowPlan: stagePlan,
      })
      if (custom.isError) throw new Error(custom.error?.message)
      const customRevision = (custom.value as { result: { revision: string } }).result.revision
      expect(
        await call(reader, {
          action: 'guide',
          sop: 'zotero-research-workflow',
          protocol: 'custom',
          scope: 'workspace',
        }),
      ).toMatchObject({ value: { result: { stages: [expect.objectContaining({ id: 'read' })] } } })
      const output = await call(owner, {
        action: 'record',
        artifactId: 'custom-output',
        kind: 'EvidenceSet',
        parents: [],
        inputs: [{ artifactId: 'custom', revision: customRevision }],
        stage: 'custom/read',
        status: 'complete',
        gaps: [],
        changes: [
          {
            op: 'upsert',
            rowId: 'finding',
            row: {
              origin: 'user',
              fields: { ref: '10.1000/example', claim: 'Observed' },
            },
          },
        ],
      })
      expect(output.isError).toBe(false)
      const revised = await call(owner, {
        ...record('custom', 'custom'),
        parents: [customRevision],
        workflowPlan: [
          ...stagePlan,
          {
            id: 'audit',
            sop: 'manuscript-reference-audit',
            requires: ['read'],
            inputs: [{ stage: 'read', partial: true }],
            produces: 'AuditReport',
          },
        ],
      })
      expect(revised.isError).toBe(false)
      const revisedRevision = (revised.value as { result: { revision: string } }).result.revision
      const amended = await call(owner, {
        ...record('custom', 'custom'),
        parents: [revisedRevision],
        changes: [
          {
            op: 'upsert',
            rowId: 'protocol',
            row: {
              fields: {
                question: 'Which conditions matter across study sites?',
                scope: 'The supplied literature',
                workflow: 'custom',
              },
            },
          },
        ],
      })
      expect(amended.isError).toBe(false)
      expect(
        await call(reader, {
          action: 'guide',
          sop: 'zotero-research-workflow',
          protocol: 'custom',
          scope: 'workspace',
        }),
      ).toMatchObject({
        value: {
          result: {
            stages: [
              expect.objectContaining({ id: 'read' }),
              expect.objectContaining({ id: 'audit' }),
            ],
          },
        },
      })
      const workspaceArtifacts = await call(reader, {
        action: 'list',
        target: 'artifacts',
        scope: 'workspace',
      })
      expect(workspaceArtifacts).toMatchObject({
        value: {
          result: {
            items: expect.arrayContaining([
              expect.objectContaining({ id: 'custom-output', status: 'needs-review' }),
            ]),
          },
        },
      })
    } finally {
      await lane.teardown()
    }
  })

  it('reports missing workspace and persistence capabilities explicitly', async () => {
    const lane = await setupHostLane({}, { sessions: 'memory' })
    try {
      const session = await createUnpublishedSession(lane.ctx, {
        id: SessionId('research-no-capabilities'),
      })
      session.append('turn/start', { turn: 1 })
      session.append('step/start', { turn: 1, step: 1 })
      const headlessState = await (lane.ctx.get('zotero') as ZoteroService).researchState(
        await createUnpublishedSession(lane.ctx, { id: SessionId('research-headless-state') }),
        AbortSignal.timeout(1000),
      )
      expect(headlessState.index.size).toBe(0)
      let callId = 0
      const execute = async (args: object) => {
        const result = await lane.ctx.tools.execute({
          agent: { id: session.header.id, session, ctx: lane.ctx } as unknown as Agent,
          signal: AbortSignal.timeout(1000),
          log: { turn: 1, step: 1 },
          calls: [
            {
              type: 'tool-call',
              id: ToolCallId(`missing-${++callId}`),
              name: 'zotero_research',
              arguments: JSON.stringify(args),
            },
          ],
        })
        return result.results[0]!.result
      }
      const saved = await execute({
        action: 'record',
        artifactId: 'session-artifact',
        kind: 'EvidenceSet',
        parents: [],
        inputs: [],
        stage: 'read',
        status: 'complete',
        gaps: [],
        changes: [{ op: 'upsert', rowId: 'finding', row: { fields: { claim: 'Evidence' } } }],
      })
      expect(saved.isError).toBe(false)
      expect(
        (await execute({ action: 'list', target: 'artifacts', scope: 'workspace' })).error?.message,
      ).toContain('not attached to a Workspace')
      expect(
        (await execute({ action: 'promote', id: 'session-artifact' })).error?.message,
      ).toContain('requires storageDomain')
      await expect(
        (lane.ctx.get('zotero') as ZoteroService).sourceWorkspacePage(
          session,
          AbortSignal.timeout(1000),
          {
            sessionId: String(session.header.id),
            target: { kind: 'research-list' },
          },
          0,
          10,
        ),
      ).rejects.toThrow('literature-trail projection is unavailable')
    } finally {
      await lane.teardown()
    }
  })
})
