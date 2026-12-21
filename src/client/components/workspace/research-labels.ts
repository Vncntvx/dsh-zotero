import type {
  ResearchSummary,
  ResearchSource,
  ResearchRow,
} from '../../../sources/research-model.ts'
import type { ZoteroLocaleKey } from '../../locales.ts'

export const artifactLabels = {
  ResearchQuestion: 'researchKindQuestion',
  SearchManifest: 'researchKindManifest',
  LiteratureSet: 'researchKindLiterature',
  EvidenceSet: 'researchKindEvidence',
  MethodProtocol: 'researchKindProtocol',
  ExtractionTable: 'researchKindExtraction',
  CriticalAppraisal: 'researchKindAppraisal',
  ClaimEvidenceMap: 'researchKindClaims',
  ResearchGapMap: 'researchKindGaps',
  ManuscriptDraft: 'researchKindDraft',
  AuditReport: 'researchKindAudit',
} as const satisfies Record<ResearchSummary['kind'], ZoteroLocaleKey>

export const statusLabels = {
  active: 'researchStatusActive',
  complete: 'researchStatusComplete',
  partial: 'researchStatusPartial',
  'waiting-user': 'researchStatusWaiting',
  blocked: 'researchStatusBlocked',
  skipped: 'researchStatusSkipped',
  conflict: 'researchStatusConflict',
  'needs-review': 'researchStatusReview',
} as const satisfies Record<ResearchSummary['status'], ZoteroLocaleKey>

export const sourceLabels = {
  metadata: 'researchSourceMetadata',
  abstract: 'researchSourceAbstract',
  note: 'researchSourceNote',
  annotation: 'researchSourceAnnotation',
  comment: 'researchSourceComment',
  fulltext: 'researchSourceFulltext',
  citation: 'researchSourceCitation',
  check: 'researchSourceCheck',
} as const satisfies Record<ResearchSource['kind'], ZoteroLocaleKey>

export const rowOriginLabels = {
  'author-report': 'researchOriginAuthorReport',
  'author-interpretation': 'researchOriginAuthorInterpretation',
  'agent-inference': 'researchOriginAgentInference',
  hypothesis: 'researchOriginHypothesis',
  'system-observation': 'researchOriginObservation',
  user: 'researchOriginUser',
  import: 'researchOriginImport',
} as const satisfies Record<NonNullable<ResearchRow['origin']>, ZoteroLocaleKey>

type Relation = NonNullable<NonNullable<ResearchRow['sources']>[number]['relation']>
export const relationLabels = {
  supports: 'researchRelationSupports',
  refutes: 'researchRelationRefutes',
  limits: 'researchRelationLimits',
  uncertain: 'researchRelationUncertain',
} as const satisfies Record<Relation, ZoteroLocaleKey>

const identityLabels: ReadonlyMap<string, ZoteroLocaleKey> = new Map([
  ['matched', 'researchIdentityMatched'],
  ['ambiguous', 'researchIdentityAmbiguous'],
  ['notFound', 'researchIdentityMissing'],
  ['conflict', 'researchIdentityConflict'],
  ['identified', 'researchIdentityIdentified'],
  ['title-only', 'researchIdentityTitle'],
  ['user-designated', 'researchIdentityDesignated'],
])

export function identityLabel(status: string): ZoteroLocaleKey {
  return identityLabels.get(status) ?? 'researchUnknownIdentity'
}

const stages: ReadonlyMap<string, ZoteroLocaleKey> = new Map([
  ['search', 'researchStageSearch'],
  ['candidates', 'researchStageCandidates'],
  ['screen', 'researchStageScreen'],
  ['appraise', 'researchStageAppraise'],
  ['extract', 'researchStageExtract'],
  ['compare', 'researchStageCompare'],
  ['write', 'researchStageWrite'],
  ['audit', 'researchStageAudit'],
  ['landscape', 'researchStageLandscape'],
  ['lineage', 'researchStageLineage'],
  ['read', 'researchStageRead'],
  ['contrast', 'researchStageContrast'],
  ['hypothesize', 'researchStageHypothesize'],
  ['claims', 'researchStageClaims'],
  ['draft', 'researchStageWrite'],
  ['citations', 'researchStageCitations'],
  ['response', 'researchStageResponse'],
  ['methods', 'researchStageMethods'],
])

export function stageLabel(stage: string): ZoteroLocaleKey | undefined {
  return stages.get(stage.split('/').at(-1) ?? stage)
}

export function researchDate(time: number | undefined, language: string, now: number) {
  if (time === undefined || time <= 0) return undefined
  const date = new Date(time)
  if (!Number.isFinite(date.getTime())) return undefined
  const minutes = Math.round((time - now) / 60_000)
  const hours = Math.round(minutes / 60)
  const relative = new Intl.RelativeTimeFormat(language, { numeric: 'auto' })
  return {
    iso: date.toISOString(),
    absolute: date.toLocaleString(language),
    relative:
      Math.abs(minutes) < 60
        ? relative.format(minutes, 'minute')
        : Math.abs(hours) < 24
          ? relative.format(hours, 'hour')
          : relative.format(Math.round(hours / 24), 'day'),
  }
}
