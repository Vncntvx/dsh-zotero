import { asRecord } from '../json.js'

export const EVIDENCE_CARD_TOOLS = [
  'zotero_search_parsed',
  'scholarly_search',
  'scholarly_get',
  'scholarly_citations',
  'scholarly_read',
  'scholarly_verify',
  'scholarly_cite',
] as const

export type EvidenceCardTool = (typeof EVIDENCE_CARD_TOOLS)[number]

export function isEvidenceCardTool(name: string): name is EvidenceCardTool {
  return (EVIDENCE_CARD_TOOLS as readonly string[]).includes(name)
}

export function cardResultOf(value: unknown): Record<string, unknown> | undefined {
  const record = asRecord(value)
  return record?.version === 1 ? record : undefined
}
