import { z } from 'zod'

export const RESEARCH_PAGE_SIZE = 20
export const RESEARCH_MAX_ROWS = 50
export const RESEARCH_MAX_BYTES = 32 * 1024
export const RESEARCH_DOMAIN_PROFILES = [
  'general',
  'natural-sciences',
  'materials-chemistry',
  'biomedicine',
  'computing',
  'engineering',
  'social-sciences',
] as const
export const researchKind = z.enum([
  'ResearchQuestion',
  'SearchManifest',
  'LiteratureSet',
  'EvidenceSet',
  'MethodProtocol',
  'ExtractionTable',
  'CriticalAppraisal',
  'ClaimEvidenceMap',
  'ResearchGapMap',
  'ManuscriptDraft',
  'AuditReport',
])
export const researchStatus = z.enum([
  'active',
  'complete',
  'partial',
  'waiting-user',
  'blocked',
  'skipped',
])
const key = z.string().min(1).max(256)
const message = z.string().min(1).max(4000)
const revision = z.hash('sha256')
const scalar = z.union([z.string().max(4000), z.number(), z.boolean(), z.null()])

export const researchEvent = z.strictObject({
  sessionId: key,
  callId: key,
  seq: z.number().int().nonnegative(),
  callSeq: z.number().int().nonnegative().optional(),
  formatVersion: z.number().int().nonnegative(),
  settledAt: z.number().nonnegative(),
})
export type ResearchEvent = z.infer<typeof researchEvent>

export const researchRevisionOrigin = z.strictObject({
  sessionId: key,
  callId: key.optional(),
  event: researchEvent.optional(),
  legacy: z.literal(true).optional(),
})
export type ResearchRevisionOrigin = z.infer<typeof researchRevisionOrigin>

const researchStagePlan = z.strictObject({
  id: key,
  sop: key,
  requires: z.array(key).max(20),
  inputs: z
    .array(
      z.strictObject({
        stage: key,
        partial: z.boolean().optional(),
        optional: z.boolean().optional(),
      }),
    )
    .max(20)
    .optional(),
  produces: researchKind,
  optional: z.boolean().optional(),
  gate: z
    .enum([
      'manifest',
      'candidates',
      'screen',
      'extraction',
      'compare',
      'draft',
      'audit',
      'response',
      'verification',
    ])
    .optional(),
})

export const researchSource = z.strictObject({
  id: z.string().min(1).max(512),
  callId: key,
  originSessionId: key.optional(),
  originTool: key.optional(),
  event: researchEvent.optional(),
  producerEvent: researchEvent.optional(),
  title: z.string().min(1).max(500).optional(),
  serverId: key.optional(),
  ref: z.string().min(1).max(2048),
  identityStatus: z.string().max(50).optional(),
  kind: z.enum([
    'metadata',
    'abstract',
    'note',
    'annotation',
    'comment',
    'fulltext',
    'citation',
    'check',
  ]),
  text: z.string().max(4000).optional(),
  locator: z.string().max(512).optional(),
  attachmentRef: z.string().max(2048).optional(),
  position: z
    .strictObject({
      pageIndex: z.number().int().nonnegative(),
      rects: z
        .array(
          z.strictObject({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
        )
        .max(50),
    })
    .optional(),
  fingerprint: key.optional(),
  artifactId: key.optional(),
  provider: key.optional(),
  identifiers: z.array(key).max(12).optional(),
  retraction: z.enum(['reported', 'unknown']).optional(),
  previewEnd: z.number().int().nonnegative().optional(),
  targetRef: z.string().max(2048).optional(),
  direction: z.enum(['citations', 'references', 'related']).optional(),
  observedAt: z.number().nonnegative().optional(),
  pageLabel: key.optional(),
  truncated: z.boolean().optional(),
  start: z.number().int().nonnegative().optional(),
  end: z.number().int().nonnegative().optional(),
})

const sourceLink = z.strictObject({
  sourceId: z.string().min(1).max(512),
  quote: message.optional(),
  relation: z.enum(['supports', 'refutes', 'limits', 'uncertain']).optional(),
})
const researchRow = z.strictObject({
  text: message.optional(),
  fields: z.record(key, z.union([scalar, z.array(scalar).max(50)])),
  sources: z.array(sourceLink).max(20).optional(),
  origin: z
    .enum([
      'author-report',
      'author-interpretation',
      'agent-inference',
      'hypothesis',
      'system-observation',
      'user',
      'import',
    ])
    .optional(),
})
export const researchSubmission = z.strictObject({
  artifactId: key,
  kind: researchKind,
  parents: z.array(revision).max(16),
  inputs: z
    .array(z.strictObject({ artifactId: key, revision, rowIds: z.array(key).max(500).optional() }))
    .max(50),
  stage: key,
  status: researchStatus,
  gaps: z.array(message).max(20),
  changes: z
    .array(
      z.discriminatedUnion('op', [
        z.strictObject({ op: z.literal('upsert'), rowId: key, row: researchRow }),
        z.strictObject({ op: z.literal('remove'), rowId: key }),
      ]),
    )
    .max(RESEARCH_MAX_ROWS),
  workflowPlan: z.array(researchStagePlan).min(1).max(20).optional(),
})
export const researchCommit = researchSubmission.extend({
  version: z.literal(2),
  revision,
})
export const researchSummary = z.strictObject({
  id: key,
  kind: researchKind,
  stage: key,
  status: z.union([researchStatus, z.enum(['conflict', 'needs-review'])]),
  heads: z.array(revision).max(16),
  rowCount: z.number().int().nonnegative(),
  scope: z.enum(['session', 'workspace', 'profile']).optional(),
  originSessionId: key.optional(),
  headOrigins: z
    .array(z.strictObject({ revision, origin: researchRevisionOrigin }))
    .max(16)
    .optional(),
})

export type ResearchSubmission = z.infer<typeof researchSubmission>
export type ResearchCommit = z.infer<typeof researchCommit>
export type ResearchSource = z.infer<typeof researchSource>
export const researchSearchAttempt = z.strictObject({
  id: key,
  callId: key,
  sessionId: key.optional(),
  tool: key,
  query: z.string().max(4000).optional(),
  returned: z.number().int().nonnegative().optional(),
  failed: z.boolean(),
  observedAt: z.number().nonnegative(),
})
export type ResearchSearchAttempt = z.infer<typeof researchSearchAttempt>
export type ResearchSummary = z.infer<typeof researchSummary>
export const researchHistory = z.strictObject({
  revision,
  parents: z.array(revision).max(16),
  status: researchStatus,
  gaps: z.array(message).max(20),
  seq: z.number().int().nonnegative(),
  origin: researchRevisionOrigin.optional(),
})
export type ResearchHistory = z.infer<typeof researchHistory>
export const researchHeader = researchCommit.omit({ changes: true }).extend({
  origin: researchRevisionOrigin.optional(),
})
export type ResearchHeader = z.infer<typeof researchHeader>
export type ResearchRow = z.infer<typeof researchRow>
export const researchDetail = researchRow.extend({
  rowId: key,
  observations: z.array(researchSource).max(20),
})
export type ResearchDetail = z.infer<typeof researchDetail>
