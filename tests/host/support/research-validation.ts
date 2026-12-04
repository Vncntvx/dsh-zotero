import { ResearchIndex } from '../../../src/sources/research-index.js'
import type {
  ResearchCommit,
  ResearchRow,
  ResearchSubmission,
} from '../../../src/sources/research-model.js'

export const revision = (n: number) => n.toString(16).padStart(64, '0')
export const row = (fields: ResearchRow['fields'], extra: Omit<ResearchRow, 'fields'> = {}) => ({
  fields,
  ...extra,
})

export function store(
  index: ResearchIndex,
  artifactId: string,
  stage: string,
  kind: ResearchCommit['kind'],
  rows: Record<string, ResearchRow>,
): ResearchCommit {
  const n = index.size + 1
  const commit: ResearchCommit = {
    version: 2,
    artifactId,
    revision: revision(n),
    kind,
    status: 'complete',
    stage,
    parents: [],
    inputs: [],
    gaps: [],
    changes: Object.entries(rows).map(([rowId, value]) => ({ op: 'upsert', rowId, row: value })),
  }
  index.restore(commit, [], [], undefined, n)
  return commit
}

export function submission(patch: Partial<ResearchSubmission> = {}): ResearchSubmission {
  return {
    artifactId: 'output',
    kind: 'EvidenceSet',
    parents: [],
    inputs: [],
    stage: 'protocol/output',
    status: 'complete',
    gaps: [],
    changes: [{ op: 'upsert', rowId: 'row', row: { fields: {} } }],
    ...patch,
  }
}
