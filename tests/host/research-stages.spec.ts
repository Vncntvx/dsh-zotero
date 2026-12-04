import { describe, expect, it } from 'vitest'
import { ResearchIndex } from '../../src/sources/research-index.js'
import {
  researchGuide,
  validateResearchStage,
  validateResearchStages,
} from '../../src/skills/research-workflows.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'
import { settledBlock } from './support/source-ledger-arms.js'
import { describeStages, workflowOf, workflowStatus } from '../../src/skills/research-stages.js'

describe('research workflow dependencies', () => {
  const stage = { id: 'one', sop: 'paper-digest', requires: [], produces: 'EvidenceSet' as const }

  it.each([
    [[stage, stage], 'Duplicate'],
    [[{ ...stage, requires: ['one', 'one'] }], 'Duplicate research dependency'],
    [[{ ...stage, inputs: [{ stage: 'one' }, { stage: 'one' }] }], 'Duplicate research dependency'],
    [[{ ...stage, requires: ['missing'] }], 'Invalid'],
    [[{ ...stage, requires: ['one'] }], 'Invalid'],
    [[{ ...stage, sop: 'systematic-review' }], 'Unknown'],
    [[{ ...stage, produces: 'AuditReport' }], 'cannot produce'],
    [[{ ...stage, inputs: [{ stage: 'missing' }] }], 'Invalid'],
    [
      [
        { ...stage, inputs: [{ stage: 'two' }] },
        {
          id: 'two',
          sop: 'paper-digest',
          requires: [],
          inputs: [{ stage: 'one' }],
          produces: 'EvidenceSet',
        },
      ],
      'Invalid',
    ],
  ] as const)('rejects invalid static stage graphs', (stages, error) => {
    expect(() => validateResearchStages('test', stages)).toThrow(error)
  })

  it('requires the coordinator to resolve a protocol in its selected scope', () => {
    expect(() =>
      researchGuide(
        'zotero-research-workflow',
        'general',
        undefined,
        new ResearchIndex(),
        'missing',
      ),
    ).toThrow('not found in the selected scope')
  })

  it('guides custom and standard protocols and rejects unknown or mismatched selections', () => {
    const index = new ResearchIndex()
    const hash = (n: number) => n.toString(16).padStart(64, '0')
    const custom: ResearchCommit = {
      version: 2,
      artifactId: 'custom',
      revision: hash(30),
      kind: 'ResearchQuestion',
      status: 'complete',
      stage: 'protocol',
      parents: [],
      inputs: [],
      gaps: [],
      workflowPlan: [stage],
      changes: [
        {
          op: 'upsert',
          rowId: 'protocol',
          row: { fields: { workflow: 'custom', question: 'A question', scope: 'Supplied set' } },
        },
      ],
    }
    const standard: ResearchCommit = {
      ...custom,
      artifactId: 'proposal',
      revision: hash(31),
      workflowPlan: undefined,
      changes: [
        {
          op: 'upsert',
          rowId: 'protocol',
          row: {
            fields: {
              workflow: 'zotero-research-proposal',
              question: 'A question',
              scope: 'Supplied set',
              profile: 'materials-chemistry',
              discipline: 'battery interfaces',
              researchParadigm: 'experimental',
              appraisalCriteria: 'replication and calibration',
              outputRequirements: 'include raw units and conditions',
            },
          },
        },
      ],
    }
    const unrecognized: ResearchCommit = {
      ...standard,
      artifactId: 'unrecognized',
      revision: hash(32),
      changes: [
        {
          op: 'upsert',
          rowId: 'protocol',
          row: {
            fields: { workflow: 'unrecognized', question: 'A question', scope: 'Supplied set' },
          },
        },
      ],
    }
    index.restore(custom)
    index.restore(standard)
    index.restore(unrecognized)

    expect(researchGuide('zotero-research-workflow').templates).toContain(
      'zotero-research-proposal',
    )
    expect(
      researchGuide('zotero-research-workflow', 'general', undefined, index, 'custom').stages,
    ).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'one' })]))
    const inherited = researchGuide(
      'zotero-research-proposal',
      undefined,
      undefined,
      index,
      'proposal',
      { components: [] },
    )
    expect(inherited).toMatchObject({
      profile: 'materials-chemistry',
      domainProfile: {
        discipline: 'battery interfaces',
        researchParadigm: 'experimental',
        appraisalCriteria: 'replication and calibration',
        outputRequirements: 'include raw units and conditions',
      },
    })
    expect(inherited.stages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'landscape',
          capability: expect.objectContaining({ status: 'limited' }),
        }),
        expect.objectContaining({
          id: 'lineage',
          capability: expect.objectContaining({ status: 'unavailable' }),
        }),
      ]),
    )
    expect(
      researchGuide('zotero-research-proposal', 'computing', undefined, index, 'proposal').profile,
    ).toBe('computing')
    const lineageGuide = researchGuide(
      'zotero-citation-lineage',
      undefined,
      undefined,
      undefined,
      undefined,
      { components: [] },
    )
    expect('capability' in lineageGuide ? lineageGuide.capability.status : undefined).toBe(
      'unavailable',
    )
    expect(() => researchGuide('unknown-sop', 'general')).toThrow('Unknown research SOP')
    expect(() => researchGuide('zotero-paper-digest', 'unknown-discipline')).toThrow(
      'Unknown profile',
    )
    expect(() =>
      researchGuide('zotero-systematic-review', 'general', undefined, index, 'unrecognized'),
    ).toThrow('another workflow')
  })

  it('marks competing stage IDs for review and retains the individual heads', () => {
    const workflow = workflowOf('cross-study-analysis')!
    const stage = {
      id: 'candidate',
      kind: 'LiteratureSet',
      heads: ['a'.repeat(64)],
      rowCount: 1,
      status: 'complete',
      stage: 'scope/candidates',
    } as const
    const stages = describeStages(
      workflow,
      [
        { ...stage, heads: [...stage.heads] },
        { ...stage, heads: [...stage.heads], id: 'other' },
      ],
      'scope',
    )
    expect(workflowStatus(stages)).toBe('needs-review')
    expect(stages.find(({ id }) => id === 'candidates')?.competingArtifacts).toEqual([
      'candidate',
      'other',
    ])
  })

  it('distinguishes partial usable evidence from missing and incompatible stage outputs', () => {
    const index = new ResearchIndex()
    const hash = (n: number) => n.toString(16).padStart(64, '0')
    let count = 0
    const save = (patch: Partial<ResearchCommit>) => {
      const commit: ResearchCommit = {
        version: 1,
        revision: hash(++count),
        artifactId: 'protocol',
        kind: 'ResearchQuestion',
        parents: [],
        inputs: [],
        status: 'complete',
        gaps: [],
        stage: 'scope',
        changes: [
          {
            op: 'upsert',
            rowId: 'protocol',
            row: { fields: { workflow: 'zotero-cross-study-analysis', readLimit: 1 } },
          },
        ],
        ...patch,
      }
      index.apply(
        settledBlock(commit.revision, 'zotero_research', {}, { researchCommit: commit }, count),
      )
      return commit
    }

    const candidate = {
      artifactId: 'comparison',
      kind: 'ClaimEvidenceMap',
      parents: [],
      inputs: [],
      status: 'complete',
      gaps: [],
      stage: 'protocol/compare',
      changes: [
        {
          op: 'upsert',
          rowId: 'result',
          row: {
            origin: 'user',
            fields: {
              claimId: 'finding',
              endpoint: 'yield',
              comparability: 'comparable',
              group: 'same',
            },
          },
        },
      ],
    } as const
    const outcome = {
      ...candidate,
      parents: [],
      inputs: [],
      gaps: ['Method settings unavailable'],
      changes: [...candidate.changes],
    }
    expect(validateResearchStage(outcome, index)).toContain('protocol row')
    const question = save({})
    expect(validateResearchStage(outcome, index)).toContain('current protocol')
    expect(
      validateResearchStage(
        {
          ...outcome,
          inputs: [{ artifactId: question.artifactId, revision: question.revision }],
          status: 'skipped',
        },
        index,
      ),
    ).toContain('Only optional')
    const method = save({
      version: 2,
      artifactId: 'method',
      stage: 'protocol/methods',
      kind: 'MethodProtocol',
      status: 'partial',
      gaps: ['Missing settings'],
    })
    const extraction = save({
      version: 2,
      artifactId: 'extraction',
      stage: 'protocol/extract',
      kind: 'ExtractionTable',
    })
    const wrongKind = save({ artifactId: 'wrong', stage: 'protocol/extract', kind: 'EvidenceSet' })
    const inputOf = ({ artifactId, revision }: ResearchCommit) => ({ artifactId, revision })
    expect(
      validateResearchStage(
        { ...outcome, inputs: [inputOf(question), inputOf(method), inputOf(wrongKind)] },
        index,
      ),
    ).toContain('extract')
    expect(
      validateResearchStage(
        { ...outcome, inputs: [inputOf(question), inputOf(method), inputOf(extraction)] },
        index,
      ),
    ).toBeUndefined()
    expect(
      validateResearchStage(
        { ...outcome, inputs: [inputOf(question), inputOf(method), inputOf(extraction)], gaps: [] },
        index,
      ),
    ).toContain('inherited')
    save({
      ...outcome,
      version: 2,
      inputs: [inputOf(question), inputOf(method), inputOf(extraction)],
    })
    expect(validateResearchStage({ ...outcome, artifactId: 'second-comparison' }, index)).toContain(
      'Continue stage',
    )
    save({
      ...outcome,
      artifactId: 'competing-comparison',
      version: 2,
      inputs: [inputOf(question), inputOf(method), inputOf(extraction)],
    })
    expect(validateResearchStage(outcome, index)).toContain('competing artifact IDs')
    const guide = researchGuide(
      'zotero-cross-study-analysis',
      'general',
      undefined,
      index,
      'protocol',
    )
    expect(guide.stages?.find(({ id }) => id === 'compare')?.missing).toEqual([])
  })
})
