import { ZOTERO_UNEXPECTED, ZoteroError } from './errors.js'
import { asRecord, asString, isObjectKey, numberField } from './json.js'

export interface ScopeNameEntry {
  readonly key: string
  readonly name: string
  readonly version?: number
  /** Parent collection key; present only for non-root collections. */
  readonly parentKey?: string
  /** Sub-collections Zotero counted (`meta.numCollections`); absent when unreported. */
  readonly childCount?: number
  /** Items Zotero counted directly in this collection (`meta.numItems`); absent when unreported. */
  readonly itemCount?: number
}

export function normalizeScopeEntry(json: unknown): ScopeNameEntry {
  const record = asRecord(json)
  const key = asString(record?.key)
  if (key === undefined || !isObjectKey(key)) {
    throw new ZoteroError(
      'Zotero returned a scope object without a valid object key.',
      ZOTERO_UNEXPECTED,
    )
  }
  const data = asRecord(record?.data)
  const meta = asRecord(record?.meta) ?? {}
  const parent = asString(data?.parentCollection)
  const parentKey = parent !== undefined && isObjectKey(parent) ? parent : undefined
  const childCount = numberField(meta, 'numCollections')
  const itemCount = numberField(meta, 'numItems')
  const version = record?.version ?? data?.version
  return {
    key,
    name: asString(data?.name) ?? '',
    ...(typeof version === 'number' && Number.isSafeInteger(version) ? { version } : {}),
    ...(parentKey !== undefined ? { parentKey } : {}),
    ...(childCount !== undefined ? { childCount } : {}),
    ...(itemCount !== undefined ? { itemCount } : {}),
  }
}

export function matchScopeName(
  entries: readonly ScopeNameEntry[],
  wanted: string,
): ScopeNameEntry[] {
  const exact = entries.filter((entry) => entry.name === wanted)
  if (exact.length > 0) return exact
  const wantedLower = wanted.toLowerCase()
  return entries.filter((entry) => entry.name.toLowerCase() === wantedLower)
}

export function nearScopeCandidates(
  entries: readonly ScopeNameEntry[],
  wanted: string,
  limit = 5,
): ScopeNameEntry[] {
  const wantedLower = wanted.toLowerCase()
  return entries
    .filter((entry) => entry.name.toLowerCase().includes(wantedLower))
    .sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name))
    .slice(0, limit)
}
