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
    const fields = complete.changes[0]!.row.fields
    for (const [limit, value] of [
      ['searchLimit', 101],
      ['readLimit', 501],
      ['searchLimit', 1.5],
    ] as const) {
      expect(
        index.validate({
          ...complete,
          changes: [{ ...complete.changes[0]!, row: row({ ...fields, [limit]: value }) }],
        }),
      ).toContain('searchLimit must be 1–100 and readLimit must be 1–500')
    }
    expect(
      index.validate({
        ...complete,
        changes: [{ ...complete.changes[0]!, row: row({ ...fields, discipline: ' ' }) }],
      }),
    ).toContain('discipline must be a non-empty string')
  })

  it('qualifies method parameters against observed steps and explicit availability', () => {
    const index = new ResearchIndex()
    index.addSource({
      id: 'method:0',
      callId: 'read-call',
      ref: '10.1000/example',
      kind: 'fulltext',
      text: 'The mixture was held at 20 °C.',
      locator: 'Methods, paragraph 1',
    })
    const validate = (fields: Parameters<typeof row>[0], sources = false) =>
      index.validateRows(
        submission({
          kind: 'MethodProtocol',
          stage: 'zotero-method-reconstruction',
          changes: [
            {
              op: 'upsert',
              rowId: 'temperature',
              row: row(fields, {
                origin: 'user',
                ...(sources ? { sources: [{ sourceId: 'method:0' }] } : {}),
              }),
            },
          ],
        }),
      )
    expect(validate({ order: 1 })).toContain('requires a procedure or parameter')
    expect(validate({ procedure: 'Hold the mixture' })).toContain(
      'requires its observed step order',
    )
    const parameter = { order: 1, parameter: 'temperature' }
    expect(validate(parameter)).toContain('requires an explicit availability state')
    expect(validate({ ...parameter, availability: 'reported', value: 20 })).toContain(
      'requires a value and source',
    )
    expect(validate({ ...parameter, availability: 'not-reported', value: 20 })).toContain(
      'cannot contain a value',
    )
    expect(validate({ ...parameter, availability: 'not-reported' })).toBeUndefined()
    expect(validate({ ...parameter, availability: 'reported', value: 20 }, true)).toBeUndefined()
  })

  it('requires a located supporting passage for an inferred claim', () => {
    const index = new ResearchIndex()
    const source = {
      id: 'claim:0',
      callId: 'read-call',
      ref: '10.1000/example',
      kind: 'fulltext' as const,
      text: 'The treatment and control converged by day six.',
    }
    index.addSource(source)
    index.addSource({ ...source, id: 'claim:1', locator: 'Figure 2' })
    const validate = (sourceId: string) =>
      index.validateRows(
        submission({
          kind: 'ClaimEvidenceMap',
          stage: 'zotero-scientific-qa',
          changes: [
            {
              op: 'upsert',
              rowId: 'claim',
              row: row(
                { claimId: 'claim', claim: 'The initial effect appears transient.' },
                { origin: 'agent-inference', sources: [{ sourceId }] },
              ),
            },
          ],
        }),
      )
    expect(validate('claim:0')).toContain('requires located supporting or limiting text')
    expect(validate('claim:1')).toBeUndefined()
  })

  it('accepts citation and registry findings only with observations of the right kind', () => {
    const index = new ResearchIndex()
    for (const kind of ['check', 'citation', 'fulltext'] as const)
      index.addSource({
        id: kind,
        kind,
        callId: 'lookup',
        ref: '10.1000/example',
        text: 'Observed finding.',
      })
    const validate = (
      kind: 'LiteratureSet' | 'AuditReport',
      stage: string,
      fields: Parameters<typeof row>[0],
      sourceId?: string,
      origin: 'system-observation' | 'user' = 'system-observation',
    ) =>
      index.validateRows(
        submission({
          kind,
          stage,
          changes: [
            {
              op: 'upsert',
              rowId: 'finding',
              row: row(fields, { origin, ...(sourceId ? { sources: [{ sourceId }] } : {}) }),
            },
          ],
        }),
      )
    const edge = { ref: '10.1000/example', targetRef: '10.1000/other', direction: 'related' }
    expect(validate('LiteratureSet', 'zotero-citation-lineage', edge, 'check')).toContain(
      'requires an observed direction and citation source',
    )
    expect(
      validate('LiteratureSet', 'zotero-citation-lineage', edge, 'citation', 'user'),
    ).toContain('requires system-observation origin')
    expect(validate('LiteratureSet', 'zotero-citation-lineage', edge, 'citation')).toBeUndefined()
    const registry = {
      inputId: 'paper',
      verdict: 'CHECK',
      checkedAt: 'today',
      registry: 'Crossref',
    }
    expect(validate('AuditReport', 'zotero-publication-integrity', registry)).toContain(
      'requires a registry verdict and its observed check source',
    )
    expect(
      validate('AuditReport', 'zotero-publication-integrity', registry, 'check'),
    ).toBeUndefined()
    const audit = { subjectId: 'claim', verdict: 'supported', reason: 'Matches the abstract' }
    expect(
      validate('AuditReport', 'zotero-manuscript-reference-audit', audit, 'citation'),
    ).toContain('requires a verdict, reason and observed text')
    expect(
      validate('AuditReport', 'zotero-manuscript-reference-audit', audit, 'fulltext'),
    ).toBeUndefined()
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
