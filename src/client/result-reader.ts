/** Durable result handles are recovered only from recorded tool blocks. */
import { createContext } from 'react'
import { isRecord } from '../json.ts'

export { receiptOf } from '../sources/receipt.js'

export const ResultSessionContext = createContext<string | undefined>(undefined)
export interface ResultCoordinates {
  readonly seq: number
  readonly index: number
}

/** response.json waits for EOF, including the AttachmentStore's integrity check. */
export async function readCompleteResult(
  sessionId: string,
  coordinates: ResultCoordinates,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const query = new URLSearchParams({
    sessionId,
    seq: String(coordinates.seq),
    index: String(coordinates.index),
  })
  const response = await fetch(`/api/zotero/result?${query}`, { signal })
  if (!response.ok) throw new Error(`Result read failed (${response.status})`)
  const value: unknown = await response.json()
  if (!isRecord(value) || value['version'] !== 1 || !isRecord(value['data']))
    throw new Error('Invalid complete result')
  return value['data']
}

export type RecordedJobStatus =
  'running' | 'stopping' | 'completed' | 'failed' | 'killed' | 'unknown'

export interface RecordedJobResult {
  readonly status: RecordedJobStatus
  readonly detail?: string
  readonly hasResult: boolean
  readonly card?: Record<string, unknown>
}

export async function readRecordedJob(
  sessionId: string,
  seq: number,
  signal: AbortSignal,
): Promise<RecordedJobResult> {
  const query = new URLSearchParams({
    sessionId,
    seq: String(seq),
    index: '0',
    view: 'scholarly-job',
  })
  const response = await fetch(`/api/zotero/result?${query}`, { signal })
  if (!response.ok) throw new Error(`Job result read failed (${response.status})`)
  const value: unknown = await response.json()
  if (!isRecord(value)) throw new Error('Invalid job status')
  const { status } = value
  if (status !== 'completed' && status !== 'failed' && status !== 'killed' && status !== 'unknown')
    throw new Error('Invalid job status')
  return {
    status,
    detail: typeof value.detail === 'string' ? value.detail : undefined,
    hasResult: value.hasResult === true,
    card: isRecord(value.card) ? value.card : undefined,
  }
}

/** Preserve native export text, including whitespace; citation mode owns per-ref HTML. */
export function rawExportText(data: Record<string, unknown>): string | undefined {
  if (typeof data['text'] === 'string') return data['text']
  const citations = data['citations']
  if (data['format'] !== 'citation' || !Array.isArray(citations)) return undefined
  const rows: string[] = []
  for (const entry of citations) {
    if (!isRecord(entry) || typeof entry['ref'] !== 'string' || typeof entry['text'] !== 'string')
      return undefined
    rows.push(`${entry['ref']}: ${entry['text']}`)
  }
  return rows.join('\n')
}
