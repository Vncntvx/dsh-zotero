import { validateResearchStage } from '../../src/skills/research-stages.js'
import { describe, expect, it, vi } from 'vitest'
import { ResearchIndex, sourceIdFor } from '../../src/sources/research-index.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'
import { settledBlock, runningBlock } from './support/source-ledger-arms.js'

const hash = (n: number) => n.toString(16).padStart(64, '0')
const ref = 'zotero://user/0/item/AAAA1111'
const base: ResearchCommit = {
  version: 2,
  artifactId: 'data',
  revision: hash(1),
  kind: 'ExtractionTable',
  status: 'complete',
  stage: 'analysis',
  parents: [],
  inputs: [],
  gaps: [],
  changes: [{ op: 'upsert', rowId: 'value', row: { fields: { value: 42 } } }],
}

function apply(index: ResearchIndex, commit: ResearchCommit, seq = 1): void {
  index.apply(settledBlock(commit.revision, 'zotero_research', {}, { researchCommit: commit }, seq))
}

describe('research index validation', () => {
  it('merges long ancestry with work proportional to the number of commits', () => {
    const size = 1_000
    const source = new ResearchIndex()
    let parent: string | undefined
    for (let seq = 0; seq < size; seq += 1) {
      const revision = hash(seq + 1)
      const value: ResearchCommit = {
        ...base,
        artifactId: 'merge-chain',
        revision,
        parents: parent === undefined ? [] : [parent],
        changes: [{ op: 'upsert', rowId: 'value', row: { fields: { value: seq } } }],
      }
      source.restore(value, [], [], 'origin-session', seq, 'session')
      parent = revision
    }
    const target = new ResearchIndex()
    const get = vi.spyOn(target, 'get')

    target.mergeArtifacts(source, 'workspace')
    const getCalls = get.mock.calls.length
    get.mockRestore()

    expect(target.history('merge-chain')).toHaveLength(size)
    expect(getCalls).toBeLessThan(size * 10)
  })

  it('reports missing, cyclic, and invalid pending ancestry as incomplete', () => {
    const missing = {
      ...base,
      artifactId: 'missing-input',
      inputs: [{ artifactId: 'absent', revision: hash(30) }],
    }
    const firstCycle = {
      ...base,
      artifactId: 'cycle-a',
      revision: hash(31),
      parents: [hash(32)],
    }
    const secondCycle = {
      ...base,
      artifactId: 'cycle-b',
      revision: hash(32),
      parents: [hash(31)],
    }
    const invalid = { ...base, artifactId: 'invalid', changes: [] }

    expect(new ResearchIndex().restoreCommits([{ commit: missing, seq: 1 }])).toBe(false)
    expect(
      new ResearchIndex().restoreCommits([
        { commit: firstCycle, seq: 1 },
        { commit: secondCycle, seq: 2 },
      ]),
    ).toBe(false)
    expect(new ResearchIndex().restoreCommits([{ commit: invalid, seq: 1 }])).toBe(false)
  })

  it('keeps equal call-local source IDs separate across sessions under one canonical ID', () => {
    const index = new ResearchIndex()
    for (const sessionId of ['session-a', 'session-b'])
      index.addSource({
        id: 'call:0',
        callId: 'call',
        originSessionId: sessionId,
        ref: 'paper',
        kind: 'fulltext',
        text: sessionId,
      })
    const firstId = sourceIdFor('session-a', 'call:0')
    const secondId = sourceIdFor('session-b', 'call:0')
    const first = index.source(firstId)
    const second = index.source(secondId)
    expect(index.sources.size).toBe(2)
    expect(first?.id).toBe(firstId)
    expect(second?.id).toBe(secondId)
    expect(first?.id).not.toBe(second?.id)
    expect(first?.text).toBe('session-a')
    expect(second?.text).toBe('session-b')
    // Canonicalization leaves the call-local producer ID unchanged.
    expect(index.source('call:0')).toBeUndefined()
  })

  it('merges artifact ancestry in dependency order and keeps observations with their origin', () => {
    const sourceIndex = new ResearchIndex()
    const target = new ResearchIndex()
    const sourceId = sourceIdFor('origin-session', 'read:0')
    const question = { ...base, revision: hash(20), artifactId: 'question' }
    const evidence = {
      ...base,
      revision: hash(21),
      artifactId: 'evidence',
      kind: 'EvidenceSet' as const,
      inputs: [{ artifactId: question.artifactId, revision: question.revision }],
      changes: [
        {
          op: 'upsert' as const,
          rowId: 'finding',
          row: { fields: { claim: 'Observed' }, sources: [{ sourceId }] },
        },
      ],
    }
    const orphan = {
      ...evidence,
      artifactId: 'orphan',
      revision: hash(22),
      inputs: [{ artifactId: 'missing', revision: hash(23) }],
    }
    sourceIndex.addSource({
      id: 'read:0',
      callId: 'read',
      originSessionId: 'origin-session',
      ref: 'paper',
      kind: 'fulltext',
      text: 'Observed passage',
    })
    sourceIndex.restore(question, [], [], 'origin-session', 1, 'session')
    sourceIndex.restore(evidence, [], [], 'origin-session', 2, 'session')
    sourceIndex.restore(orphan, [], [], 'origin-session', 3, 'session')
    const revised = {
      ...evidence,
      parents: [evidence.revision],
      revision: hash(24),
    }
    sourceIndex.restore(revised, [], [], 'origin-session', 4, 'session')

    target.mergeArtifacts(sourceIndex, 'workspace')

    expect(
      target
        .summaries()
        .map(({ id }) => id)
        .sort(),
    ).toEqual(['evidence', 'question'])
    expect(target.get('evidence')?.rows.get('finding')?.sources).toEqual([{ sourceId }])
    expect(target.get('evidence')?.commit.revision).toBe(revised.revision)
    expect(target.get('evidence', evidence.revision)).toBeDefined()
    expect(target.source(sourceId)?.text).toBe('Observed passage')
    expect(target.originSessionId('question')).toBe('origin-session')
    expect(target.summaries().every(({ scope }) => scope === 'workspace')).toBe(true)
  })

  it('keeps failed retrieval attempts with their query and session attribution', () => {
    const index = new ResearchIndex()
    index.bindSession('origin-session')
    index.apply({
      ...settledBlock('failed-search', 'scholarly_search', { query: 'missing evidence' }, {}, 1),
      isError: true,
    })
    expect(index.searches.get('failed-search')).toMatchObject({
      callId: 'failed-search',
      query: 'missing evidence',
      sessionId: 'origin-session',
      failed: true,
    })
  })

  it('distinguishes preview text and window bounds, preserving older coordinate-only reads', () => {
    const index = new ResearchIndex()
    const read = {
      sourceKind: 'attachment',
      sourceLabel: ref,
      attachmentRef: ref,
      textFormat: 'text',
      totalChars: 20,
      start: 5,
      end: 15,
      inputTruncated: false,
      isTruncated: true,
      spillAvailable: false,
    }
    index.apply(runningBlock('window', 'zotero_retrieve', {}))
    index.apply(
      settledBlock(
        'window',
        'zotero_retrieve',
        {},
        {
          mode: 'fulltext',
          fulltextRead: read,
          researchPreview: 'observed',
        },
        1,
      ),
    )
    index.apply(settledBlock('legacy', 'zotero_retrieve', {}, { fulltextRead: read }, 2))
    expect(index.source('window:0')).toMatchObject({
      kind: 'fulltext',
      start: 5,
      end: 15,
      text: 'observed',
      truncated: true,
    })
    expect(index.source('legacy:0')?.text).toBeUndefined()
    const link = (sourceId: string, quote: string) => ({
      ...base,
      changes: [
        {
          op: 'upsert' as const,
          rowId: 'value',
          row: { fields: {}, sources: [{ sourceId, quote }] },
        },
      ],
    })
    expect(index.validate(link('window:0', 'observed'))).toBeUndefined()
    expect(index.validate(link('window:0', 'observed plus'))).toContain('outside')
    expect(index.validate(link('legacy:0', 'observed'))).toContain('outside')
    expect(index.validate(link('unknown:0', 'observed'))).toContain('Unknown local source')
  })

  it('keeps records consistent through rebases, explicit merges and row removal', () => {
    const index = new ResearchIndex()
    expect(index.validate({ ...base, parents: [hash(90)] })).toContain('Unknown parent')
    apply(index, base)
    const edit = { ...base, parents: [base.revision], revision: hash(2) }
    expect(index.validate({ ...edit, parents: [hash(1), hash(1)] })).toContain('Duplicate')
    expect(index.validate({ ...edit, parents: [hash(90)] })).toContain('parent revision changed')
    expect(index.validate({ ...edit, parents: [hash(1), hash(90)] })).toContain(
      'parent revision changed',
    )
    expect(index.validate({ ...edit, kind: 'EvidenceSet' })).toContain('kind cannot change')
    expect(index.validate({ ...edit, changes: [...base.changes, ...base.changes] })).toContain(
      'once',
    )
    expect(
      index.validate({ ...edit, inputs: [{ artifactId: 'data', revision: hash(1) }] }),
    ).toContain('parents')
    expect(
      index.validate({ ...edit, inputs: [{ artifactId: 'missing', revision: hash(1) }] }),
    ).toContain('unavailable')
    apply(index, edit, 2)
    apply(
      index,
      {
        ...edit,
        revision: hash(3),
        changes: [{ op: 'upsert', rowId: 'added', row: { fields: {} } }],
      },
      3,
    )
    expect(index.validate(edit)).toContain('every current head')
    const merge = { ...edit, parents: [hash(2), hash(3)], revision: hash(4), changes: [] }
    expect(index.validate(merge)).toContain('Resolve conflicting row added')
    const remove = (rowId: string) => ({ op: 'remove' as const, rowId })
    expect(index.validate({ ...merge, changes: [remove('added'), remove('value')] })).toContain(
      'output rows',
    )
    const chosen = { ...merge, changes: [remove('added')] }
    expect(index.validate(chosen)).toBeUndefined()
    apply(index, chosen, 4)
    expect([...index.get('data')!.rows.keys()]).toEqual(['value'])

    const next = {
      ...base,
      artifactId: 'handoff',
      kind: 'ClaimEvidenceMap' as const,
      revision: hash(5),
      stage: 'protocol/compare',
    }
    expect(validateResearchStage(next, index)).toContain('protocol row')
    expect(
      index.validate({
        ...next,
        inputs: [{ artifactId: 'data', revision: hash(4), rowIds: ['added'] }],
      }),
    ).toContain('unavailable')
    expect(index.validate({ ...next, status: 'partial' })).toContain('require output rows and gaps')
    expect(
      index.validate({ ...next, status: 'partial', gaps: ['unclear settings'] }),
    ).toBeUndefined()
    expect(index.validate({ ...next, status: 'skipped', changes: [] })).toContain(
      'substitute or reason',
    )
    expect(
      index.validate({ ...next, status: 'skipped', changes: [], gaps: ['not applicable'] }),
    ).toBeUndefined()
  })

  it('surfaces an unsupported persisted commit as needs-review instead of not-found', () => {
    const index = new ResearchIndex()
    const legacy = { ...base, version: 1, artifactId: 'legacy', revision: hash(40) }
    index.apply(
      settledBlock('legacy-research', 'zotero_research', {}, { researchCommit: legacy }, 1),
    )
    expect(index.get('legacy')).toBeUndefined()
    expect(index.summaries()).toEqual([
      expect.objectContaining({
        id: 'legacy',
        kind: 'ExtractionTable',
        stage: 'analysis',
        status: 'needs-review',
        heads: [],
        rowCount: 0,
      }),
    ])
  })

  it('rejects an unsupported commit at the restore boundary as needs-review', () => {
    const index = new ResearchIndex()
    const legacy = { ...base, version: 1, artifactId: 'legacy', revision: hash(40) }
    index.restore(legacy as unknown as ResearchCommit, [], [], 'origin-session', 1, 'workspace')
    expect(index.get('legacy')).toBeUndefined()
    expect(index.summaries()).toEqual([
      expect.objectContaining({
        id: 'legacy',
        status: 'needs-review',
        heads: [],
        rowCount: 0,
        originSessionId: 'origin-session',
        scope: 'workspace',
      }),
    ])
  })
})
