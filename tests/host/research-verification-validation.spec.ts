import { describe, expect, it } from 'vitest'
import { ResearchIndex } from '../../src/sources/research-index.js'
import { revision, row, store, submission } from './support/research-validation.js'

describe('research verification row validation', () => {
  it('checks comparison, drafting, citation audit, reviewer responses and proposal verification', () => {
    const index = new ResearchIndex()
    index.addSource({
      id: 'passage:0',
      callId: 'passage',
      ref: 'paper',
      kind: 'fulltext',
      text: 'Observed result',
    })
    const protocol = store(index, 'protocol', 'protocol', 'ResearchQuestion', {
      protocol: row({ issueId: 'R1' }),
    })
    const protocolInput = { artifactId: protocol.artifactId, revision: protocol.revision }
    const compare = submission({
      kind: 'ClaimEvidenceMap',
      stage: 'protocol/compare',
      inputs: [protocolInput],
      changes: [
        {
          op: 'upsert',
          rowId: 'claim',
          row: row({ claimId: 'C1', endpoint: 'yield', comparability: 'comparable', group: 'G1' }),
        },
      ],
    })
    expect(index.validateRows(compare, 'compare')).toBeUndefined()
    expect(
      index.validateRows(
        submission({
          ...compare,
          changes: [
            ...compare.changes,
            {
              op: 'upsert',
              rowId: 'other',
              row: row({
                claimId: 'C2',
                endpoint: 'survival',
                comparability: 'comparable',
                group: 'G1',
              }),
            },
          ],
        }),
        'compare',
      ),
    ).toContain('cannot mix endpoints')
    const draft = store(index, 'draft', 'protocol/draft', 'ManuscriptDraft', {
      section: row({ claimIds: ['C1'] }),
    })
    const audit = submission({
      kind: 'AuditReport',
      stage: 'protocol/audit',
      inputs: [protocolInput, { artifactId: draft.artifactId, revision: draft.revision }],
      changes: [
        {
          op: 'upsert',
          rowId: 'C1',
          row: row(
            { subjectId: 'C1', verdict: 'supported', reason: 'Direct evidence' },
            { sources: [{ sourceId: 'passage:0' }] },
          ),
        },
      ],
    })
    expect(index.validateRows(audit, 'audit')).toBeUndefined()
    expect(
      index.validateRows(
        submission({
          ...audit,
          inputs: [protocolInput, { ...audit.inputs[1]!, rowIds: ['section'] }],
        }),
        'audit',
      ),
    ).toContain('whole draft revision')

    const response = submission({
      kind: 'EvidenceSet',
      stage: 'protocol/response',
      inputs: [protocolInput],
      changes: [
        {
          op: 'upsert',
          rowId: 'R1',
          row: { text: 'We added a citation.', fields: { issueId: 'R1' } },
        },
      ],
    })
    expect(index.validateRows(response, 'response')).toBeUndefined()
    expect(index.validateRows(submission({ ...response, changes: [] }), 'response')).toContain(
      'Missing output',
    )

    const verification = submission({
      kind: 'ResearchGapMap',
      stage: 'proposal/verification',
      changes: [
        {
          op: 'upsert',
          rowId: 'hypothesis',
          row: row({
            scope: 'Matched exposure',
            prediction: 'Yield increases',
            alternative: 'Selection explains the association',
            falsifier: 'Yield does not increase',
          }),
        },
      ],
    })
    expect(index.validateRows(verification, 'verification')).toContain('verificationDesign')
    expect(
      index.validateRows(
        submission({
          ...verification,
          changes: [
            {
              op: 'upsert',
              rowId: 'hypothesis',
              row: row({
                scope: 'Matched exposure',
                prediction: 'Yield increases',
                alternative: 'Selection explains the association',
                falsifier: 'Yield does not increase',
                verificationDesign: 'Randomize exposure and measure yield.',
              }),
            },
          ],
        }),
        'verification',
      ),
    ).toBeUndefined()
  })

  it('keeps imported evidence and author attribution tied to locally observed passages', () => {
    const index = new ResearchIndex()
    index.addSource({
      id: 'metadata:0',
      callId: 'metadata',
      ref: 'paper',
      kind: 'metadata',
      text: 'A title',
      identityStatus: 'title-only',
    })
    const imported = submission({
      changes: [
        {
          op: 'upsert',
          rowId: 'imported',
          row: row(
            {
              originalArtifactId: 'prior',
              originalRevision: revision(9),
              originalRowId: 'row',
              ref: 'paper',
            },
            { origin: 'import', sources: [{ sourceId: 'metadata:0' }] },
          ),
        },
      ],
    })
    const importedChange = imported.changes[0]
    if (importedChange?.op !== 'upsert') throw new Error('Expected an imported row.')
    expect(index.validateRows(imported)).toContain('awaits local verification')
    index.addSource({
      id: 'passage:0',
      callId: 'passage',
      ref: 'paper',
      kind: 'fulltext',
      text: 'Locally observed evidence',
    })
    expect(
      index.validateRows(
        submission({
          changes: [
            {
              op: 'upsert',
              rowId: 'imported',
              row: row(
                { ...importedChange.row.fields },
                { origin: 'import', sources: [{ sourceId: 'passage:0' }] },
              ),
            },
          ],
        }),
      ),
    ).toBeUndefined()
    expect(
      index.validateRows(
        submission({
          changes: [
            {
              op: 'upsert',
              rowId: 'authored',
              row: row(
                { claim: 'Author claim' },
                { origin: 'author-report', sources: [{ sourceId: 'metadata:0' }] },
              ),
            },
          ],
        }),
      ),
    ).toContain('requires an observed abstract')
    expect(
      index.validateRows(
        submission({
          changes: [
            {
              op: 'upsert',
              rowId: 'imported',
              row: row({ originalArtifactId: 'prior' }, { origin: 'import' }),
            },
          ],
        }),
      ),
    ).toContain('original artifact, revision and row')
  })
})
