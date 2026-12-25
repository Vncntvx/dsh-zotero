import { z } from 'zod'
import { asRecord } from '../json.js'
import type { ResearchCommit } from './research-model.js'

const discovery: ReadonlyMap<string, number> = new Map<string, number>([
  ['zotero_search', 10],
  ['zotero_search_parsed', 8],
  ['scholarly_search', 8],
  ['scholarly_citations', 10],
])
const reads: ReadonlySet<string> = new Set([
  'zotero_get',
  'zotero_get_batch',
  'zotero_match_references',
  'zotero_retrieve',
  'zotero_browse',
  'zotero_export',
  'zotero_changes',
  'scholarly_get',
  'scholarly_verify',
  'scholarly_read',
  'scholarly_cite',
])
export const isResearchBudgetTool = (name: string) => discovery.has(name) || reads.has(name)

const limits = z.strictObject({
  searchLimit: z.number().int().min(1).max(100),
  readLimit: z.number().int().min(1).max(500),
})
type Limits = z.infer<typeof limits>
const defaults: Limits = { searchLimit: 3, readLimit: 24 }
const budgetUsage = z.strictObject({
  searches: z.number(),
  reads: z.number(),
  works: z.array(z.string()),
  uniqueWorks: z.array(z.string()).max(500).optional(),
})
export const researchBudgetSchema = z.strictObject({
  turn: z.number().optional(),
  active: z.string().optional(),
  limits: z.record(z.string(), limits),
  usage: z.record(z.string(), budgetUsage),
  admitted: z.record(z.string(), z.boolean()),
})
export type ResearchBudget = z.infer<typeof researchBudgetSchema>

export function usageOf(budget: ResearchBudget | undefined, protocol: string) {
  const key = ':' + protocol
  const { searches = 0, reads = 0, works = [] } = budget?.usage[key] ?? {}
  return {
    searches,
    reads,
    ...(budget?.limits[key] ?? defaults),
    active: budget?.active === protocol && budget?.turn !== undefined,
    firstBatchWorks: works.length,
  }
}

export function updateLimits(
  budget: ResearchBudget | undefined,
  commit: ResearchCommit,
): ResearchBudget | undefined {
  if (commit.kind !== 'ResearchQuestion') return budget
  const row = commit.changes.find(({ rowId }) => rowId === 'protocol')
  if (row?.op !== 'upsert') return budget
  const { searchLimit = defaults.searchLimit, readLimit = defaults.readLimit } = row.row.fields
  const parsed = limits.safeParse({ searchLimit, readLimit })
  if (!parsed.success) return budget
  return {
    ...(budget ?? { usage: {}, admitted: {} }),
    limits: { ...budget?.limits, [':' + commit.artifactId]: parsed.data },
  }
}

export function activateBudget(
  budget: ResearchBudget | undefined,
  protocol: string,
): ResearchBudget | undefined {
  if (
    !budget ||
    budget.turn === undefined ||
    (budget.active !== undefined && budget.active !== protocol)
  )
    return budget
  return { ...budget, active: protocol }
}

export function resetBudget(budget: ResearchBudget | undefined, turn?: number): ResearchBudget {
  const usage = Object.fromEntries(
    Object.entries(budget?.usage ?? {}).map(([id, counts]) => [
      id,
      { ...counts, works: [], uniqueWorks: counts.uniqueWorks ?? counts.works },
    ]),
  )
  return { limits: budget?.limits ?? {}, usage, admitted: {}, ...(turn !== undefined && { turn }) }
}

export function reserveResearchCall(
  budget: ResearchBudget | undefined,
  name: string,
  callId: string,
  args: unknown,
) {
  if (
    !budget?.active ||
    !isResearchBudgetTool(name) ||
    Object.hasOwn(budget.admitted, ':' + callId)
  )
    return budget
  const key = ':' + budget.active
  const { searches, reads, searchLimit, readLimit } = usageOf(budget, budget.active)
  const existingWorks = budget.usage[key]?.works ?? []
  const allWorks = budget.usage[key]?.uniqueWorks ?? existingWorks
  const input = asRecord(args)
  const fallback = discovery.get(name)
  const limit = input?.['limit'] ?? fallback
  const origin = asRecord(input?.['source'])
  const scope = asRecord(input?.['scope'])
  const batch =
    input?.['refs'] ??
    (name === 'zotero_retrieve' || name === 'scholarly_read' ? scope?.['artifactIds'] : undefined)
  const refs = Array.isArray(batch)
    ? batch
    : [
        input?.['ref'] ??
          input?.['id'] ??
          input?.['doi'] ??
          input?.['artifactId'] ??
          origin?.['ref'] ??
          origin?.['url'] ??
          origin?.['artifactId'],
      ]
  const uniqueRefs = [...new Set(refs.filter((ref): ref is string => typeof ref === 'string'))]
  const works = [...new Set([...existingWorks, ...uniqueRefs])]
  const uniqueWorks = [...new Set([...allWorks, ...uniqueRefs])]
  const newReads =
    uniqueRefs.length === 0 ? 1 : uniqueRefs.filter((ref) => !allWorks.includes(ref)).length
  const allowed =
    fallback !== undefined
      ? typeof limit === 'number' &&
        Number.isSafeInteger(limit) &&
        limit >= 1 &&
        limit <= 8 &&
        searches < searchLimit
      : reads + newReads <= readLimit && works.length <= 12 && uniqueRefs.length <= 12
  return {
    ...budget,
    admitted: { ...budget.admitted, [':' + callId]: allowed },
    usage: !allowed
      ? budget.usage
      : {
          ...budget.usage,
          [key]:
            fallback === undefined
              ? { searches, reads: reads + newReads, works, uniqueWorks }
              : { searches: searches + 1, reads, works: existingWorks },
        },
  }
}
