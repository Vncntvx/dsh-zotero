import { describe, expect, it } from 'vitest'
import { ResearchIndex } from '../../src/sources/research-index.js'
import { row, store, submission } from './support/research-validation.js'

describe('research stage row validation', () => {
  it('checks observed manifests, candidate provenance, screening and extraction coverage', () => {
    const index = new ResearchIndex()
    index.addSource({
      id: 'observed:0',
      callId: 'observed',
      ref: '10.1000/a',
      kind: 'metadata',
      text: 'Paper A',
    })
    index.addSource({
      id: 'passage:0',
      callId: 'passage',
      ref: '10.1000/a',
      kind: 'fulltext',
      text: 'The measured value was 20.',
    })
    index.searches.set('observed', {
      id: 'observed',
      callId: 'observed',
      tool: 'zotero_search',
      query: 'yield',
      returned: 1,
      failed: false,
      observedAt: 1,
    })
    const protocol = store(index, 'protocol', 'protocol', 'ResearchQuestion', {
      protocol: row({
        eligibility: 'Reports yield',
        extractionFields: ['n'],
        issueId: 'R1',
      }),
    })
    const protocolInput = { artifactId: protocol.artifactId, revision: protocol.revision }
    const search = store(index, 'search', 'protocol/search', 'SearchManifest', {
      observed: row({ callId: 'observed' }),
    })
    const searchInput = { artifactId: search.artifactId, revision: search.revision }
    const manifest = submission({
      kind: 'SearchManifest',
      stage: 'protocol/search',
      changes: [
        {
          op: 'upsert',
          rowId: 'query',
          row: {
            fields: {
              callId: 'observed',
              query: 'yield',
              database: 'Zotero',
              coverage: 'partial',
              returned: 1,
            },
          },
        },
      ],
    })
    expect(index.validateRows(manifest, 'manifest')).toBeUndefined()
    expect(
      index.validateRows(
        submission({
          kind: 'SearchManifest',
          stage: 'protocol/search',
          changes: [
            {
              op: 'upsert',
              rowId: 'query',
              row: {
                fields: {
                  callId: 'missing',
                  query: 'yield',
                  database: 'Zotero',
                  coverage: 'partial',
                },
              },
            },
          ],
        }),
        'manifest',
      ),
    ).toContain('observed search attempt')

    const candidates = store(index, 'candidates', 'protocol/candidates', 'LiteratureSet', {
      A: row(
        { ref: '10.1000/a' },
        { origin: 'author-report', sources: [{ sourceId: 'observed:0' }] },
      ),
      B: row({ ref: '10.1000/b' }, { origin: 'user' }),
    })
    const candidateInput = { artifactId: candidates.artifactId, revision: candidates.revision }
    const candidate = submission({
      kind: 'LiteratureSet',
      stage: 'protocol/candidates',
      inputs: [protocolInput, searchInput],
      changes: [
        {
          op: 'upsert',
          rowId: 'A',
          row: row(
            { ref: '10.1000/a' },
            { origin: 'agent-inference', sources: [{ sourceId: 'observed:0' }] },
          ),
        },
      ],
    })
    expect(index.validateRows(candidate, 'candidates')).toBeUndefined()
    expect(
      index.validateRows(
        submission({
          kind: 'LiteratureSet',
          stage: 'protocol/candidates',
          inputs: [protocolInput, searchInput],
          changes: [{ op: 'upsert', rowId: 'A', row: row({ ref: 'unknown' }) }],
        }),
        'candidates',
      ),
    ).toContain('observed ref or user-supplied corpus')

    const screen = submission({
      kind: 'LiteratureSet',
      stage: 'protocol/screen',
      inputs: [protocolInput, candidateInput],
      changes: [
        {
          op: 'upsert',
          rowId: 'A',
          row: row({
            inputId: 'A',
            decision: 'include',
            reason: 'In scope',
            ruleRevision: protocol.revision,
          }),
        },
      ],
    })
    expect(index.validateRows(screen, 'screen')).toContain('Missing output')
    const completeScreen = submission({
      ...screen,
      changes: [
        ...screen.changes,
        {
          op: 'upsert',
          rowId: 'B',
          row: row({
            inputId: 'B',
            decision: 'exclude',
            reason: 'Out of scope',
            ruleRevision: protocol.revision,
          }),
        },
      ],
    })
    expect(index.validateRows(completeScreen, 'screen')).toBeUndefined()
    expect(
      index.validateRows(
        submission({
          ...completeScreen,
          inputs: [protocolInput, { ...candidateInput, rowIds: ['A'] }],
        }),
        'screen',
      ),
    ).toContain('whole candidate set')

    const screening = store(index, 'screen', 'protocol/screen', 'LiteratureSet', {
      A: row({ inputId: 'A', decision: 'include' }),
      B: row({ inputId: 'B', decision: 'exclude' }),
    })
    const extraction = submission({
      kind: 'ExtractionTable',
      stage: 'protocol/extract',
      inputs: [protocolInput, { artifactId: screening.artifactId, revision: screening.revision }],
      changes: [
        {
          op: 'upsert',
          rowId: 'A-n',
          row: row(
            { inputId: 'A', field: 'n', availability: 'reported', value: 20 },
            { origin: 'user' },
          ),
        },
      ],
    })
    expect(index.validateRows(extraction, 'extraction')).toBeUndefined()
    expect(
      index.validateRows(
        submission({
          ...extraction,
          inputs: [
            protocolInput,
            { artifactId: screening.artifactId, revision: screening.revision, rowIds: ['A'] },
          ],
        }),
        'extraction',
      ),
    ).toContain('whole screening revision')
  })
})
