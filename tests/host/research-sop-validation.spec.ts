import { describe, expect, it } from 'vitest'
import { ResearchIndex } from '../../src/sources/research-index.js'
import { revision, row, submission } from './support/research-validation.js'

describe('standalone research SOP output contracts', () => {
  it('requires a located source for author-attributed claims', () => {
    const index = new ResearchIndex()
    index.addSource({
      id: 'passage:0',
      callId: 'read-call',
      ref: '10.1000/example',
      kind: 'fulltext',
      text: 'The paper reports the measured result.',
    })
    const draft = submission({
      kind: 'ClaimEvidenceMap',
      stage: 'zotero-deep-reading',
      changes: [
        {
          op: 'upsert',
          rowId: 'claim-1',
          row: row(
            { claimId: 'claim-1' },
            {
              text: 'The paper reports the measured result.',
              origin: 'author-report',
              sources: [{ sourceId: 'passage:0' }],
            },
          ),
        },
      ],
    })
    expect(index.validateRows(draft)).toContain('located source text')

    index.addSource({
      id: 'located:0',
      callId: 'read-call',
      ref: '10.1000/example',
      kind: 'fulltext',
      text: 'The paper reports the measured result.',
      locator: 'Results, paragraph 2',
    })
    const located = {
      ...draft,
      changes: draft.changes.map((change) =>
        change.op === 'upsert'
          ? { ...change, row: { ...change.row, sources: [{ sourceId: 'located:0' }] } }
          : change,
      ),
    }
    expect(index.validateRows(located)).toBeUndefined()
  })

  it('requires proposal fields, explicit domain profiles and bounded protocol budgets', () => {
    const index = new ResearchIndex()
    const protocol = submission({
      kind: 'ResearchQuestion',
      stage: 'protocol',
      changes: [
        {
          op: 'upsert',
          rowId: 'protocol',
          row: row({ question: 'Which conditions change the result?' }),
        },
      ],
    })
    expect(index.validate(protocol)).toContain('question, scope and workflow')

    const complete = {
      ...protocol,
      changes: [
        {
          op: 'upsert' as const,
          rowId: 'protocol',
          row: row({
            question: 'Which conditions change the result?',
            scope: 'Supplied corpus',
            workflow: 'zotero-cross-study-analysis',
            profile: 'materials-chemistry',
            searchLimit: 3,
            readLimit: 24,
          }),
        },
      ],
    }
    expect(index.validate(complete)).toBeUndefined()
    expect(
      index.validate({
        ...complete,
        changes: [
          {
            ...complete.changes[0]!,
            row: row({
              question: 'Which conditions change the result?',
              scope: 'Supplied corpus',
              workflow: 'zotero-cross-study-analysis',
              profile: 'chemistry',
            }),
          },
        ],
      }),
    ).toContain('Unknown profile')
  })

  it('matches search manifests to observed calls and rejects guessed measurement values', () => {
    const index = new ResearchIndex()
    index.searches.set('search-call', {
      id: 'search-call',
      callId: 'search-call',
      tool: 'zotero_search',
      query: 'surface treatment',
      returned: 2,
      failed: false,
      observedAt: 1,
    })
    const manifest = submission({
      kind: 'SearchManifest',
      stage: 'zotero-targeted-search',
      changes: [
        {
          op: 'upsert',
          rowId: 'search-1',
          row: {
            origin: 'system-observation',
            fields: {
              callId: 'search-call',
              query: 'surface treatment',
              database: 'Zotero',
              coverage: 'partial',
              returned: 2,
            },
          },
        },
      ],
    })
    expect(index.validateRows(manifest)).toBeUndefined()
    expect(
      index.validateRows({
        ...manifest,
        changes: manifest.changes.map((change) =>
          change.op === 'upsert'
            ? { ...change, row: { ...change.row, origin: 'agent-inference' as const } }
            : change,
        ),
      }),
    ).toContain('system-observation or user origin')

    const guessed = submission({
      kind: 'ExtractionTable',
      stage: 'zotero-data-extraction',
      changes: [
        {
          op: 'upsert',
          rowId: 'sample-size',
          row: row(
            { inputId: 'paper-1', field: 'sample-size', availability: 'not-reported', value: 12 },
            { origin: 'user' },
          ),
        },
      ],
    })
    expect(index.validateRows(guessed)).toContain('explicit missing-value state')
  })

  it('requires complete screening to account for each candidate exactly once', () => {
    const index = new ResearchIndex()
    const candidates = {
      version: 2 as const,
      artifactId: 'candidates',
      revision: revision(80),
      kind: 'LiteratureSet' as const,
      parents: [],
      inputs: [],
      stage: 'candidate-set',
      status: 'complete' as const,
      gaps: [],
      changes: [
        { op: 'upsert' as const, rowId: 'paper-a', row: row({ ref: '10.1000/a' }) },
        { op: 'upsert' as const, rowId: 'paper-b', row: row({ ref: '10.1000/b' }) },
      ],
    }
    index.restore(candidates)
    const screen = submission({
      kind: 'LiteratureSet',
      stage: 'zotero-literature-screening',
      inputs: [{ artifactId: candidates.artifactId, revision: candidates.revision }],
      changes: [
        {
          op: 'upsert',
          rowId: 'paper-a',
          row: row(
            {
              inputId: 'paper-a',
              decision: 'include',
              reason: 'Meets criteria',
              ruleRevision: revision(81),
            },
            { origin: 'user' },
          ),
        },
      ],
    })
    expect(index.validateRows(screen)).toContain('missing candidate paper-b')
  })
})
