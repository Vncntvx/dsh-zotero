import { isRecord, numberField, stringArrayOf, stringField } from '../json.js'
import { detailOmittedOf } from './decoders.js'
import type { ExportDocumentItem } from './model.js'

/** The export projection view; a record without refs itemizes none. */
export interface ExportMetaView {
  readonly format: string | null
  readonly style: string | null
  readonly locale: string | null
  readonly refs: readonly string[]
  readonly refsOmitted: number
  /** Resolved workspace path the export wrote, when present. */
  readonly outputFile: string | null
  /** Whether the written target was created or replaced. */
  readonly outputFileOperation: 'create' | 'update' | null
  /** Line-level change summary for the written target, when present. */
  readonly outputFileDiff: { readonly added: number; readonly removed: number } | null
  /** The bounded per-document items; empty when the projection carried none. */
  readonly items: readonly ExportDocumentItem[]
  /** True when the meta budget dropped the detail rows behind these facts. */
  readonly detailOmitted: boolean
}

function exportOutputFileDiffOf(
  value: unknown,
): { readonly added: number; readonly removed: number } | null {
  if (!isRecord(value)) return null
  const added = numberField(value, 'added')
  const removed = numberField(value, 'removed')
  if (
    added === undefined ||
    removed === undefined ||
    !Number.isSafeInteger(added) ||
    !Number.isSafeInteger(removed) ||
    added < 0 ||
    removed < 0
  )
    return null
  return { added, removed }
}

/** The bounded per-document items of an export projection; malformed rows are dropped. */
function exportItemsOf(value: unknown): ExportDocumentItem[] {
  if (!Array.isArray(value)) return []
  const items: ExportDocumentItem[] = []
  for (const entry of value) {
    if (!isRecord(entry)) continue
    const ref = stringField(entry, 'ref')
    if (ref === undefined) continue
    const exportKey = stringField(entry, 'exportKey')
    const citationKey = stringField(entry, 'citationKey')
    const citationKeySourceValue = stringField(entry, 'citationKeySource')
    const citationKeySource =
      citationKeySourceValue === 'native' || citationKeySourceValue === 'extra'
        ? citationKeySourceValue
        : undefined
    const conflictValue = isRecord(entry['citationKeyConflict'])
      ? entry['citationKeyConflict']
      : null
    const citationKeyConflict =
      conflictValue === null
        ? undefined
        : {
            native: stringField(conflictValue, 'native'),
            extra: stringField(conflictValue, 'extra'),
          }
    const title = stringField(entry, 'title')
    const entryIndex = numberField(entry, 'entryIndex')
    const start = numberField(entry, 'start')
    const end = numberField(entry, 'end')
    if (entry['start'] !== undefined || entry['end'] !== undefined) {
      if (
        start === undefined ||
        end === undefined ||
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 0 ||
        end <= start
      )
        continue
    }
    const item: Omit<ExportDocumentItem, 'start' | 'end'> = {
      ref,
      ...(exportKey === undefined ? {} : { exportKey }),
      ...(citationKey === undefined ? {} : { citationKey }),
      ...(citationKeySource === undefined ? {} : { citationKeySource }),
      ...(citationKeyConflict?.native === undefined || citationKeyConflict.extra === undefined
        ? {}
        : {
            citationKeyConflict: {
              native: citationKeyConflict.native,
              extra: citationKeyConflict.extra,
            },
          }),
      ...(title === undefined ? {} : { title }),
      ...(entryIndex === undefined ? {} : { entryIndex }),
    }
    items.push(start === undefined || end === undefined ? item : { ...item, start, end })
  }
  return items
}

export function exportMetaOf(meta: Record<string, unknown>): ExportMetaView {
  const operation = stringField(meta, 'outputFileOperation')
  return {
    format: stringField(meta, 'format') ?? null,
    style: stringField(meta, 'style') ?? null,
    locale: stringField(meta, 'locale') ?? null,
    refs: stringArrayOf(meta['refs']),
    refsOmitted: numberField(meta, 'refsOmitted') ?? 0,
    outputFile: stringField(meta, 'outputFile') ?? null,
    outputFileOperation: operation === 'create' || operation === 'update' ? operation : null,
    outputFileDiff: exportOutputFileDiffOf(meta['outputFileDiff']),
    items: exportItemsOf(meta['items']),
    detailOmitted: detailOmittedOf(meta),
  }
}
