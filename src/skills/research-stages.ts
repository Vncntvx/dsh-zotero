import type { ResearchIndex } from '../sources/research-index.js'
import type { ResearchSubmission, ResearchSummary } from '../sources/research-model.js'
import { researchSopContractOf } from '../sources/research-validation.js'

type Kind = ResearchSubmission['kind']
type Input = { stage: string; partial?: boolean; optional?: boolean }
export type Stage = {
  id: string
  sop: string
  requires: readonly string[]
  produces: Kind
  optional?: boolean
  inputs?: readonly Input[]
  gate?:
    | 'manifest'
    | 'candidates'
    | 'screen'
    | 'extraction'
    | 'compare'
    | 'draft'
    | 'audit'
    | 'response'
    | 'verification'
}
export type WorkflowDefinition = {
  description: string
  condition: string
  stages: readonly Stage[]
}

export const CORE_RESEARCH_SOP_IDS = [
  'paper-digest',
  'evidence-synthesis',
  'manuscript-reference-audit',
  'library-governance',
  'targeted-search',
  'literature-screening',
  'deep-reading',
  'method-reconstruction',
  'data-extraction',
  'scientific-qa',
  'contradictory-evidence',
  'research-gap-hypothesis',
  'critical-appraisal',
  'review-synthesis',
] as const

export const SCHOLARLY_RESEARCH_SOP_IDS = [
  'research-landscape',
  'citation-lineage',
  'publication-integrity',
  'literature-intake',
] as const

export const RESEARCH_LEAF_SOPS = [...CORE_RESEARCH_SOP_IDS, ...SCHOLARLY_RESEARCH_SOP_IDS] as const

const leafSops: ReadonlySet<string> = new Set<string>(RESEARCH_LEAF_SOPS)

export function isResearchLeafSop(name: string): boolean {
  return leafSops.has(name.replace(/^zotero-/, ''))
}
const from = (stage: string, partial?: true, optional?: true): Input => ({
  stage,
  ...(partial && { partial }),
  ...(optional && { optional }),
})
const search = {
  id: 'search',
  sop: 'targeted-search',
  requires: [],
  produces: 'SearchManifest',
  optional: true,
  gate: 'manifest',
} as const
const candidates = {
  id: 'candidates',
  sop: 'targeted-search',
  requires: [],
  inputs: [from('search', true, true)],
  produces: 'LiteratureSet',
  gate: 'candidates',
} as const
const screen = {
  id: 'screen',
  sop: 'literature-screening',
  requires: ['candidates'],
  produces: 'LiteratureSet',
  gate: 'screen',
} as const
const appraise = {
  id: 'appraise',
  sop: 'critical-appraisal',
  requires: ['screen'],
  inputs: [from('screen', true)],
  produces: 'CriticalAppraisal',
} as const
const extract = {
  id: 'extract',
  sop: 'data-extraction',
  requires: ['screen'],
  inputs: [from('screen', true)],
  produces: 'ExtractionTable',
  gate: 'extraction',
} as const

export const workflows = {
  'systematic-review': {
    description:
      'Deliver a protocol-led systematic review with screening, appraisal, synthesis and citation audit. For condition-aware cross-study data, use cross-study analysis.',
    condition:
      'Block discovery until eligibility, extraction fields and scope are fixed. A supplied corpus may replace discovery, with coverage scoped to that corpus. Partial source coverage may proceed with gaps recorded. Use the systematic-review label only when its methods were met; claim meta-analysis only after checked statistical analysis.',
    stages: [
      search,
      candidates,
      screen,
      appraise,
      extract,
      {
        id: 'compare',
        sop: 'evidence-synthesis',
        requires: ['extract', 'appraise'],
        inputs: [from('extract', true), from('appraise', true)],
        produces: 'ClaimEvidenceMap',
        gate: 'compare',
      },
      {
        id: 'write',
        sop: 'review-synthesis',
        requires: ['compare'],
        inputs: [from('compare', true)],
        produces: 'ManuscriptDraft',
        gate: 'draft',
      },
      {
        id: 'audit',
        sop: 'manuscript-reference-audit',
        requires: ['write'],
        inputs: [from('write', true)],
        produces: 'AuditReport',
        gate: 'audit',
      },
    ],
  },
  'research-proposal': {
    description:
      'Deliver a research proposal linking field evidence and disagreements to hypotheses and verification designs. For a bounded hypothesis without a field map, use research-gap hypothesis.',
    condition:
      'Use supplied anchor papers in place of optional discovery when provided. Record sources checked for novelty, rival explanations and falsifying observations. Missing optional discovery limits coverage; unresolved evidence must remain explicit.',
    stages: [
      {
        id: 'landscape',
        sop: 'research-landscape',
        requires: [],
        produces: 'SearchManifest',
        optional: true,
      },
      {
        id: 'lineage',
        sop: 'citation-lineage',
        requires: [],
        inputs: [from('landscape', true, true)],
        produces: 'LiteratureSet',
        optional: true,
      },
      {
        id: 'read',
        sop: 'deep-reading',
        requires: [],
        inputs: [from('landscape', true, true), from('lineage', true, true)],
        produces: 'ClaimEvidenceMap',
      },
      {
        id: 'contrast',
        sop: 'contradictory-evidence',
        requires: ['read'],
        inputs: [from('read', true)],
        produces: 'ClaimEvidenceMap',
        optional: true,
      },
      {
        id: 'hypothesize',
        sop: 'research-gap-hypothesis',
        requires: ['read'],
        inputs: [from('read', true), from('contrast', true, true)],
        produces: 'ResearchGapMap',
        gate: 'verification',
      },
    ],
  },
  'manuscript-writing': {
    description:
      'Deliver an evidence-backed manuscript draft with a citation audit from supplied research results. For review prose without a manuscript deliverable, use review synthesis.',
    condition:
      'Use the user’s actual results and writing scope. Label user findings separately from literature. Missing required results block claims that depend on them; retain placeholders and audit the exact draft revision.',
    stages: [
      search,
      {
        id: 'claims',
        sop: 'scientific-qa',
        requires: [],
        inputs: [from('search', true, true)],
        produces: 'ClaimEvidenceMap',
      },
      {
        id: 'draft',
        sop: 'review-synthesis',
        requires: ['claims'],
        inputs: [from('claims', true)],
        produces: 'ManuscriptDraft',
        gate: 'draft',
      },
      {
        id: 'audit',
        sop: 'manuscript-reference-audit',
        requires: ['draft'],
        inputs: [from('draft', true)],
        produces: 'AuditReport',
        gate: 'audit',
      },
    ],
  },
  'peer-review': {
    description:
      'Deliver issue-by-issue manuscript judgments, revision suggestions or reviewer replies. For citation support alone, use manuscript reference audit.',
    condition:
      'Block response drafting until each review issue has a stable issueId. Citation and search stages may be skipped with a reason when not requested. Claim a revision only when its location is present in the supplied revised manuscript; unresolved issue inputs remain open.',
    stages: [
      { id: 'appraise', sop: 'critical-appraisal', requires: [], produces: 'CriticalAppraisal' },
      {
        id: 'citations',
        sop: 'manuscript-reference-audit',
        requires: [],
        produces: 'AuditReport',
        optional: true,
      },
      search,
      {
        id: 'response',
        sop: 'review-synthesis',
        requires: ['appraise'],
        inputs: [from('appraise', true), from('citations', true, true), from('search', true, true)],
        produces: 'ManuscriptDraft',
        gate: 'response',
      },
    ],
  },
  'cross-study-analysis': {
    description:
      'Deliver a condition-aware cross-study dataset and comparison from screened papers and structured extraction. For an already fixed evidence matrix, use evidence synthesis.',
    condition:
      'Block screening until eligibility and required extraction fields are fixed. Retain raw units and conversion rules. Missing measurements remain unavailable; separate non-comparable effects and explain exclusions from comparison groups.',
    stages: [
      search,
      candidates,
      screen,
      {
        id: 'methods',
        sop: 'method-reconstruction',
        requires: ['screen'],
        inputs: [from('screen', true)],
        produces: 'MethodProtocol',
      },
      extract,
      {
        id: 'compare',
        sop: 'evidence-synthesis',
        requires: ['extract', 'methods'],
        inputs: [from('extract', true), from('methods', true)],
        produces: 'ClaimEvidenceMap',
        gate: 'compare',
      },
      {
        id: 'contrast',
        sop: 'contradictory-evidence',
        requires: ['compare'],
        inputs: [from('compare', true)],
        produces: 'ClaimEvidenceMap',
        optional: true,
      },
    ],
  },
} as const satisfies Readonly<Record<string, WorkflowDefinition>>

export function workflowOf(name: unknown): WorkflowDefinition | undefined {
  if (typeof name !== 'string') return undefined
  const id = name.replace(/^zotero-/, '')
  return Object.hasOwn(workflows, id)
    ? (workflows as Readonly<Record<string, WorkflowDefinition>>)[id]
    : undefined
}

export type CoreResearchWorkflowId = keyof typeof workflows | 'research-workflow'
export type ResearchSkillId = (typeof CORE_RESEARCH_SOP_IDS)[number] | CoreResearchWorkflowId

export const CORE_RESEARCH_WORKFLOW_IDS: readonly CoreResearchWorkflowId[] = [
  ...(Object.keys(workflows) as CoreResearchWorkflowId[]),
  'research-workflow',
]
export const CORE_RESEARCH_SKILL_IDS: readonly ResearchSkillId[] = [
  ...CORE_RESEARCH_SOP_IDS,
  ...CORE_RESEARCH_WORKFLOW_IDS,
]

/**
 * The SOP stages one workflow selects, preserving stage order and the
 * stage-level optional flag. A SOP can appear in both an optional and a
 * required stage; callers that need SOP-level requiredness union the
 * non-optional entries.
 * @param id - the workflow id, with or without the `zotero-` prefix.
 * @returns one entry per stage; the full core SOP list for the coordinator,
 * and empty for unknown ids.
 */
export function workflowSops(
  id: string,
): readonly { readonly sop: string; readonly optional: boolean }[] {
  const normalized = id.replace(/^zotero-/, '')
  if (normalized === 'research-workflow')
    return CORE_RESEARCH_SOP_IDS.map((sop) => ({ sop, optional: false }))
  const workflow = workflowOf(normalized)
  return workflow === undefined
    ? []
    : workflow.stages.map((stage) => ({ sop: stage.sop, optional: stage.optional === true }))
}

function inputsOf(stage: Stage): readonly Input[] {
  return stage.inputs ?? stage.requires.map((required) => from(required))
}

export function validateResearchStages(name: string, definitions: readonly Stage[]): void {
  const stages = new Map(definitions.map((stage) => [stage.id, stage]))
  const pending = new Set(stages.keys())
  if (stages.size !== definitions.length) throw new Error(`Duplicate research stage in ${name}.`)
  for (const stage of definitions) {
    if (!isResearchLeafSop(stage.sop))
      throw new Error(`Unknown research leaf SOP ${stage.sop} in ${name}.`)
    const contract = researchSopContractOf(stage.sop.replace(/^zotero-/, ''))
    if (!contract?.outputs.includes(stage.produces))
      throw new Error(
        `Research stage ${name}/${stage.id} declares ${stage.produces}, which ${stage.sop} cannot produce.`,
      )
    if (new Set(stage.requires).size !== stage.requires.length)
      throw new Error(`Duplicate research dependency in ${name}/${stage.id}.`)
    const inputDependencies = inputsOf(stage).map(({ stage }) => stage)
    if (new Set(inputDependencies).size !== inputDependencies.length)
      throw new Error(`Duplicate research dependency in ${name}/${stage.id}.`)
    const dependencies = [...new Set([...stage.requires, ...inputDependencies])]
    for (const dependency of dependencies)
      if (!stages.has(dependency))
        throw new Error(`Invalid research dependency ${dependency} in ${name}/${stage.id}.`)
  }
  while (pending.size > 0) {
    const ready = [...pending].filter((id) => {
      const stage = stages.get(id)!
      return [...stage.requires, ...inputsOf(stage).map(({ stage }) => stage)].every(
        (dependency) => !pending.has(dependency),
      )
    })
    if (ready.length === 0) throw new Error(`Invalid research stage dependencies in ${name}.`)
    for (const id of ready) pending.delete(id)
  }
}

for (const [name, workflow] of Object.entries(workflows))
  validateResearchStages(name, workflow.stages)

export function describeStages(
  workflow: WorkflowDefinition,
  artifacts: readonly ResearchSummary[],
  protocol?: string,
) {
  return workflow.stages.map((stage) => {
    const forStage = (id: string, kind: Kind) =>
      artifacts.filter((item) => item.stage === `${protocol}/${id}` && item.kind === kind)
    const saved = forStage(stage.id, stage.produces)
    const inputs = inputsOf(stage).map((requirement) => {
      const required = requirement.stage
      const results = forStage(
        required,
        workflow.stages.find(({ id }) => id === required)!.produces,
      )
      const options = results
        .filter(
          (item) =>
            item.status === 'complete' || (item.status === 'partial' && requirement.partial),
        )
        .map((item) => ({ artifactId: item.id, revision: item.heads[0]! }))
      return {
        ...requirement,
        required,
        options,
        needed: !requirement.optional || options.length > 0,
      }
    })
    return {
      ...stage,
      sop: `zotero-${stage.sop}`,
      inputs,
      missing: inputs
        .filter(({ needed, options }) => needed && options.length === 0)
        .map(({ required }) => required),
      ...(saved.length > 1 && { competingArtifacts: saved.map(({ id }) => id) }),
      ...(saved[0] && { saved: saved[0] }),
    }
  })
}

export function workflowStatus(stages: ReturnType<typeof describeStages>) {
  if (stages.some(({ saved }) => saved?.status === 'waiting-user')) return 'waiting-user'
  if (
    stages.some(
      ({ saved, competingArtifacts }) =>
        competingArtifacts || saved?.status === 'conflict' || saved?.status === 'needs-review',
    )
  )
    return 'needs-review'
  if (stages.some(({ saved, optional }) => !optional && saved?.status === 'blocked'))
    return 'blocked'
  if (
    stages.every(
      ({ saved, optional }) =>
        saved?.status === 'complete' || (optional && (!saved || saved.status === 'skipped')),
    )
  )
    return 'complete'
  if (stages.some(({ saved }) => saved?.status === 'complete' || saved?.status === 'partial'))
    return 'partial'
  return 'active'
}

export function validateResearchStage(
  value: ResearchSubmission,
  index: ResearchIndex,
): string | undefined {
  const slash = value.stage.lastIndexOf('/')
  if (slash < 1) return undefined
  const protocol = value.stage.slice(0, slash)
  const stageId = value.stage.slice(slash + 1)
  const question = index.get(protocol)
  const workflowName = question?.rows.get('protocol')?.fields['workflow']
  const workflow =
    workflowOf(workflowName) ??
    (workflowName === 'custom' && question?.commit.workflowPlan
      ? {
          description: 'Custom research workflow',
          condition: '',
          stages: question.commit.workflowPlan,
        }
      : undefined)
  if (!workflow || question?.commit.kind !== 'ResearchQuestion')
    return 'Save a protocol row naming the workflow.'
  const stage = describeStages(workflow, index.summaries(), protocol).find(
    ({ id }) => id === stageId,
  )
  if (!stage || stage.produces !== value.kind)
    return 'This artifact does not satisfy the named workflow stage.'
  if (stage.competingArtifacts)
    return 'This stage has competing artifact IDs. Review their rows and start a revised protocol.'
  if (stage.saved && stage.saved.id !== value.artifactId)
    return `Continue stage ${stageId} using artifact ${stage.saved.id}.`
  if (
    !value.inputs.some(
      (input) =>
        input.artifactId === protocol &&
        input.revision === question.commit.revision &&
        !input.rowIds,
    )
  )
    return 'Supply the exact current protocol revision as a whole-artifact input.'
  if (value.status === 'skipped' && (!stage.optional || !value.gaps.length))
    return 'Only optional stages with a reason may be skipped.'
  if (value.status !== 'complete' && value.status !== 'partial') return undefined
  if (
    stage.gate === 'response' &&
    ![...question.rows.values()].some(({ fields }) => typeof fields['issueId'] === 'string')
  )
    return 'Define review issues with stable issue IDs in the protocol.'
  for (const { required, needed, options } of stage.inputs)
    if (
      needed &&
      !options.some((option) =>
        value.inputs.some(
          (input) =>
            input.artifactId === option.artifactId &&
            (input.revision === option.revision || index.isCurrentInput(input)),
        ),
      )
    )
      return `Supply the settled input revision for stage ${required}.`
  if (
    value.status === 'complete' &&
    stage.inputs.some(
      ({ options, optional }) =>
        !optional &&
        options.some(({ artifactId }) =>
          value.inputs.some(
            (input) =>
              input.artifactId === artifactId && index.get(artifactId)?.commit.status === 'partial',
          ),
        ),
    ) &&
    !value.gaps.length
  )
    return 'Record the upstream limits inherited by this completed stage in gaps.'
  return index.validateRows(value, stage.gate, stage.sop)
}
