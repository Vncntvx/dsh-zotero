import { describe, expect, it } from 'vitest'
import { ResearchIndex, sourceIdFor } from '../../src/sources/research-index.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'
import { pageResearchArtifacts } from '../../src/sources/ledger.js'

const revision = (n: number) => n.toString(16).padStart(64, '0')

describe('Literature Trail research pages', () => {
  it('pages scoped artifact summaries, revision history and provenance-backed rows', () => {
    const index = new ResearchIndex()
    const source = {
      id: sourceIdFor('origin-session', 'read-call:0'),
      callId: 'read-call',
      originSessionId: 'origin-session',
      originTool: 'zotero_retrieve',
      serverId: 'zotero-one',
      ref: 'zotero://user/0/item/ABCD1234?server=zotero-one',
      kind: 'fulltext' as const,
      text: 'Observed phrase in the article.',
      attachmentRef: 'zotero://user/0/item/ABCD1234?server=zotero-one',
      fingerprint: 'a'.repeat(64),
    }
    index.addSource(source)
    const initial: ResearchCommit = {
      version: 2,
      artifactId: 'evidence',
      revision: revision(1),
      kind: 'EvidenceSet',
      status: 'complete',
      stage: 'reading',
      parents: [],
      inputs: [],
      gaps: [],
      changes: [
        {
          op: 'upsert',
          rowId: 'finding',
          row: { text: 'A finding', fields: { result: 20 }, sources: [{ sourceId: source.id }] },
        },
      ],
    }
    const revised: ResearchCommit = {
      ...initial,
      revision: revision(2),
      parents: [initial.revision],
      changes: [
        {
          op: 'upsert',
          rowId: 'other',
          row: { fields: { result: 21 } },
        },
      ],
    }
    index.restore(initial, [], [], 'origin-session', 1, 'workspace')
    index.restore(revised, [], [], 'origin-session', 2, 'workspace')

    expect(pageResearchArtifacts(index, { kind: 'research-list' }, 0, 1)).toMatchObject({
      total: 1,
      workspace: {
        research: [{ id: 'evidence', scope: 'workspace', originSessionId: 'origin-session' }],
      },
    })
    expect(
      pageResearchArtifacts(index, { kind: 'research-history', id: 'evidence' }, 0, 1),
    ).toMatchObject({ total: 2, workspace: { researchHistory: [{ revision: revision(2) }] } })
    expect(pageResearchArtifacts(index, { kind: 'research-history', id: 'missing' }, 0, 1)).toBe(
      undefined,
    )
    const detail = pageResearchArtifacts(
      index,
      { kind: 'research', id: 'evidence', revision: initial.revision },
      0,
      1,
    )
    expect(detail).toMatchObject({
      total: 1,
      workspace: {
        researchHeader: { revision: initial.revision },
        researchRows: [
          {
            rowId: 'finding',
            observations: [
              {
                id: source.id,
                originSessionId: 'origin-session',
                originTool: 'zotero_retrieve',
                serverId: 'zotero-one',
                fingerprint: 'a'.repeat(64),
              },
            ],
          },
        ],
      },
    })
    expect(
      pageResearchArtifacts(
        index,
        { kind: 'research', id: 'missing', revision: revision(99) },
        0,
        20,
      ),
    ).toBeUndefined()
  })
})
