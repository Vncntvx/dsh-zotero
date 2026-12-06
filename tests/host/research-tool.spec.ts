import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUnpublishedSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { describe, expect, it } from 'vitest'
import { setupHostLane } from '../helpers/lanes/host-lane.js'
import { composeResearchStorage } from '../helpers/research-storage.js'

describe('zotero_research', () => {
  it('uses the Harness settlement as the commit point and fences reads to the calling session', async () => {
    const lane = await setupHostLane(
      {},
      {
        sessions: 'memory',
        compose: async (ctx) =>
          composeResearchStorage(ctx, [
            { id: 'research-workspace', sessionIds: ['research-owner', 'research-other'] },
          ]),
      },
    )
    try {
      async function agentFor(id: string) {
        const session = await createUnpublishedSession(lane.ctx, { id: SessionId(id) })
        return { id: session.header.id, session, ctx: lane.ctx } as unknown as Agent
      }
      const owner = await agentFor('research-owner')
      const other = await agentFor('research-other')
      owner.session.append('turn/start', { turn: 1 })
      owner.session.append('step/start', { turn: 1, step: 1 })
      let counter = 0
      async function call(agent: Agent | undefined, args: object, log = false) {
        const result = await lane.ctx.tools.execute({
          agent,
          signal: AbortSignal.timeout(1000),
          calls: [
            {
              type: 'tool-call',
              id: ToolCallId(`research-${++counter}`),
              name: 'zotero_research',
              arguments: JSON.stringify(args),
            },
          ],
          ...(log ? { log: { turn: 1, step: 1 } } : {}),
        })
        return result.results[0]!.result
      }
      const submission = {
        action: 'record',
        artifactId: 'q',
        kind: 'ResearchQuestion',
        parents: [],
        inputs: [],
        stage: 'scope',
        status: 'complete',
        gaps: [],
        changes: ['protocol', 'eligibility'].map((rowId) => ({
          op: 'upsert',
          rowId,
          row: {
            text: rowId,
            fields:
              rowId === 'protocol'
                ? {
                    question: 'question',
                    scope: 'eligibility',
                    workflow: 'zotero-systematic-review',
                  }
                : {},
          },
        })),
      }
      const read = { action: 'read', target: 'artifacts', id: 'q', limit: 1 }
      const staged = await call(owner, submission)
      expect(staged.isError).toBe(false)
      expect(await call(owner, read)).toMatchObject({ value: { result: { status: 'not-found' } } })
      expect(await call(owner, submission, true)).toMatchObject({
        value: staged.isError ? {} : staged.value,
      })
      const visible = await call(owner, read)
      expect(visible).toMatchObject({ value: { result: { total: 2, cursor: expect.any(String) } } })
      if (visible.isError) throw new Error('Artifact read failed.')
      const cursor = (visible.value as { result: { cursor: string } }).result.cursor
      expect(await call(owner, { ...read, cursor })).toMatchObject({
        value: { result: { total: 2, items: [expect.objectContaining({ rowId: 'protocol' })] } },
      })
      expect(await call(owner, { ...read, cursor: `${cursor}.unexpected` })).toMatchObject({
        isError: true,
      })
      expect(await call(other, { ...read, cursor })).toMatchObject({
        isError: true,
      })
      expect(await call(owner, { ...read, id: 'foreign', cursor })).toMatchObject({
        isError: true,
      })
      for (const bad of [
        cursor.replace(/\.\d+$/, '.0'),
        cursor.replace(/\.\d+$/, '.2'),
        cursor.replace(/\.\d+$/, '.word'),
      ])
        expect(await call(owner, { ...read, cursor: bad })).toMatchObject({ isError: true })
      expect(await call(undefined, read)).toMatchObject({ isError: true })
      expect(await call(owner, { ...submission, gaps: ['x'.repeat(33_000)] })).toMatchObject({
        isError: true,
      })
      expect(
        await call(owner, { ...submission, changes: [{ op: 'upsert', rowId: 'invalid' }] }),
      ).toMatchObject({ isError: true })
      expect(
        await call(owner, {
          ...submission,
          changes: Array.from({ length: 51 }, (_, index) => ({
            op: 'remove',
            rowId: String(index),
          })),
        }),
      ).toMatchObject({ isError: true })
      expect(await call(owner, submission, true)).toMatchObject({
        value: { result: { id: 'q' } },
      })
      const list = { action: 'list', target: 'artifacts' }
      expect(await call(owner, list)).toMatchObject({ value: { result: { total: 1 } } })
      expect(
        await call(owner, { ...list, kind: 'ResearchQuestion', status: 'complete' }),
      ).toMatchObject({
        value: { result: { total: 1 } },
      })
      for (const filter of [{ status: 'partial' }, { kind: 'EvidenceSet' }])
        expect(await call(owner, { ...list, ...filter })).toMatchObject({
          value: { result: { total: 0 } },
        })
      expect(await call(other, read)).toMatchObject({ value: { result: { status: 'not-found' } } })
      expect(await call(owner, { ...read, sessionId: other.session.header.id })).toMatchObject({
        isError: true,
      })
      expect(
        await call(owner, {
          action: 'guide',
          sop: 'zotero-cross-study-analysis',
          profile: 'computing',
        }),
      ).toMatchObject({
        value: { result: { fields: expect.arrayContaining(['datasetSplit', 'baseline']) } },
      })
      expect(
        await call(owner, { action: 'guide', sop: 'zotero-paper-digest', kind: 'EvidenceSet' }),
      ).toMatchObject({
        value: { result: { fields: expect.arrayContaining(['coverage']) } },
      })
      expect(
        await call(owner, { action: 'guide', sop: 'zotero-paper-digest', profile: 'other' }),
      ).toMatchObject({ isError: true })
      expect(
        await call(undefined, { action: 'guide', sop: 'zotero-research-workflow' }),
      ).toMatchObject({
        value: {
          result: {
            templates: expect.arrayContaining(['zotero-systematic-review']),
            leafSops: expect.any(Array),
          },
        },
      })
      const sourceCallId = ToolCallId('observed-reading')
      owner.session.append('tool/call', {
        turn: 1,
        step: 1,
        callId: sourceCallId,
        name: 'scholarly_read',
        arguments: '{}',
      })
      owner.session.append(
        'tool/result',
        {
          turn: 1,
          step: 1,
          message: createToolResultMessage({ callId: sourceCallId, content: [], isError: false }),
          meta: {
            researchSources: [
              { kind: 'fulltext', ref: '10.1000/a', text: 'Reported result' },
              { kind: 'metadata', ref: '10.1000/b', text: 'Paper B' },
              { kind: 'check', ref: '10.1000/c', text: 'Registry check' },
              { kind: 'citation', ref: '10.1000/d', text: 'Citation record' },
              { kind: 'fulltext', ref: '10.1000/e' },
            ],
          },
        },
        { surfaceOp: 'append' },
      )
      expect(await call(owner, { action: 'list', target: 'sources' })).toMatchObject({
        value: { result: { total: 5 } },
      })
      for (const nr of [0, 1, 2, 3, 4])
        expect(
          await call(owner, { action: 'read', target: 'sources', id: `${sourceCallId}:${nr}` }),
        ).toMatchObject({
          value: { result: { locationStatus: nr === 0 ? 'observed' : 'metadata-only' } },
        })
      expect(
        await call(other, { action: 'read', target: 'sources', id: `${sourceCallId}:0` }),
      ).toMatchObject({
        value: { result: { status: 'not-found' } },
      })
      const protocol = {
        ...submission,
        artifactId: 'cross-study',
        changes: [
          {
            op: 'upsert',
            rowId: 'protocol',
            row: {
              fields: {
                workflow: 'zotero-cross-study-analysis',
                question: 'How does yield vary?',
                scope: 'Papers supplied by the user',
                eligibility: 'Reports on yield',
                extractionFields: ['sampleSize'],
              },
            },
          },
        ],
      }
      const protocolResult = await call(owner, protocol, true)
      if (protocolResult.isError) throw new Error(JSON.stringify(protocolResult))
      const revisionOf = (data: typeof protocolResult) =>
        (data.value as { result: { revision: string } }).result.revision
      const protocolRevision = revisionOf(protocolResult)
      const protocolInput = { artifactId: 'cross-study', revision: protocolRevision }
      const candidateResult = await call(
        owner,
        {
          ...submission,
          kind: 'LiteratureSet',
          artifactId: 'candidate',
          stage: 'cross-study/candidates',
          inputs: [protocolInput],
          changes: [
            {
              op: 'upsert',
              rowId: 'A',
              row: { origin: 'user', fields: { ref: '10.1000/a', reason: 'User-supplied corpus' } },
            },
          ],
        },
        true,
      )
      if (candidateResult.isError) throw new Error(JSON.stringify(candidateResult))
      const candidateInput = { artifactId: 'candidate', revision: revisionOf(candidateResult) }
      const extraction = {
        ...submission,
        artifactId: 'extraction',
        stage: 'cross-study/extract',
        kind: 'ExtractionTable',
        changes: [
          {
            op: 'upsert',
            rowId: 'n',
            row: {
              origin: 'user',
              fields: {
                inputId: 'A',
                field: 'sampleSize',
                value: null,
                availability: 'not-reported',
              },
            },
          },
        ],
      }
      expect((await call(owner, extraction, true)).isError).toBe(true)
      expect(
        (
          await call(
            owner,
            {
              ...extraction,
              changes: [
                {
                  op: 'upsert',
                  rowId: 'n',
                  row: {
                    origin: 'user',
                    fields: {
                      inputId: 'A',
                      field: 'sampleSize',
                      value: 42,
                      availability: 'reported',
                    },
                  },
                },
              ],
            },
            true,
          )
        ).isError,
      ).toBe(true)
      expect(
        (
          await call(
            owner,
            {
              ...submission,
              stage: 'cross-study/screen',
              kind: 'LiteratureSet',
              artifactId: 'invalid-screening',
            },
            true,
          )
        ).isError,
      ).toBe(true)
      expect((await call(owner, { ...extraction, stage: 'cross-study/wrong' }, true)).isError).toBe(
        true,
      )
      const screened = await call(
        owner,
        {
          ...submission,
          artifactId: 'screening',
          inputs: [protocolInput, candidateInput],
          stage: 'cross-study/screen',
          kind: 'LiteratureSet',
          changes: [
            {
              op: 'upsert',
              rowId: 'A',
              row: {
                origin: 'user',
                fields: {
                  inputId: 'A',
                  ruleRevision: protocolRevision,
                  decision: 'include',
                  reason: 'In scope',
                },
              },
            },
          ],
        },
        true,
      )
      if (screened.isError) throw new Error(JSON.stringify(screened))
      const revision = (screened.value as { result: { revision: string } }).result.revision
      expect(
        (
          await call(
            owner,
            {
              ...extraction,
              inputs: [protocolInput, { artifactId: 'screening', revision }],
            },
            true,
          )
        ).isError,
      ).toBe(false)
      expect(
        await call(owner, {
          action: 'guide',
          sop: 'zotero-cross-study-analysis',
          protocol: 'cross-study',
        }),
      ).toMatchObject({
        value: {
          result: {
            stages: expect.arrayContaining([
              expect.objectContaining({
                id: 'extract',
                missing: [],
                inputs: [
                  expect.objectContaining({
                    required: 'screen',
                    options: [{ artifactId: 'screening', revision }],
                  }),
                ],
                saved: expect.objectContaining({ status: 'complete' }),
              }),
            ]),
          },
        },
      })
      expect(
        await call(owner, {
          action: 'read',
          target: 'history',
          id: 'screening',
        }),
      ).toMatchObject({
        value: { result: { total: 1, items: [expect.objectContaining({ revision })] } },
      })
      expect(
        await call(owner, {
          action: 'list',
          target: 'sources',
          sourceKind: 'check',
          callId: sourceCallId,
        }),
      ).toMatchObject({ value: { result: { total: 1 } } })
      expect(lane.mock.requests).toEqual([])
    } finally {
      await lane.teardown()
    }
  })
})
