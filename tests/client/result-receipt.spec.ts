import { resultReceipt } from '../helpers/result-receipts.ts'
/** The durable-result receipt line is parsed identically by the host and the browser. */
import { describe, expect, it } from 'vitest'
import { RESULT_RECEIPT_PREFIX } from '../../src/constants.js'
import {
  announcedReceipt,
  parseReceiptLine,
  RESULT_RECEIPT_REQUIRED_KEYS,
} from '../../src/result-receipt.js'
import { receiptOf } from '../../src/client/result-reader.ts'

const RECEIPT = resultReceipt({
  delivery: 'file',
  version: 1,
  tool: 'zotero_get',
  sessionId: 'session',
  callId: 'call',
  summary: 'zotero_get: full result persisted (12 bytes).',
  createdAt: 0,
  file: { attachmentId: 'attachment', name: 'zotero_get-result.json', bytes: 12 },
})
const TEXT = `${RESULT_RECEIPT_PREFIX}${JSON.stringify(RECEIPT)}\nFull versioned JSON is in the attached file.`

const BLOCKS = [
  { type: 'text', text: TEXT },
  { type: 'file', attachment: { attachmentId: 'attachment', name: 'r.json', bytes: 12 } },
]

describe('result receipt enrichment', () => {
  it.each(RESULT_RECEIPT_REQUIRED_KEYS)('rejects a receipt missing %s', (key) => {
    const incomplete: Record<string, unknown> = { ...RECEIPT }
    delete incomplete[key]
    expect(
      parseReceiptLine(`${RESULT_RECEIPT_PREFIX}${JSON.stringify(incomplete)}`),
    ).toBeUndefined()
  })
  it('accepts one complete receipt line the same way on both halves', () => {
    expect(parseReceiptLine(TEXT)).toEqual(RECEIPT)
    expect(announcedReceipt(BLOCKS, 'attachment')).toEqual(RECEIPT)
    expect(receiptOf({ content: BLOCKS, isError: false } as never)).toEqual(RECEIPT)
  })

  it('refuses a receipt for another attachment and a failed block', () => {
    expect(announcedReceipt(BLOCKS, 'other')).toBeUndefined()
    expect(receiptOf({ content: BLOCKS, isError: true } as never)).toBeNull()
  })

  it('refuses a line that is not a complete owned delivery receipt', () => {
    expect(parseReceiptLine('not a receipt')).toBeUndefined()
    expect(parseReceiptLine(`${RESULT_RECEIPT_PREFIX}{`)).toBeUndefined()
    expect(
      parseReceiptLine(
        `${RESULT_RECEIPT_PREFIX}${JSON.stringify({ ...RECEIPT, tool: 'job_output' })}`,
      ),
    ).toBeUndefined()
    expect(
      parseReceiptLine(`${RESULT_RECEIPT_PREFIX}${JSON.stringify({ ...RECEIPT, version: 2 })}`),
    ).toBeUndefined()
  })

  it.each([
    ['array root', []],
    ['unknown receipt field', { ...RECEIPT, debug: true }],
    ['wrong delivery mode', { ...RECEIPT, delivery: 'inline' }],
    ['non-string tool', { ...RECEIPT, tool: 42 }],
    ['unowned tool', { ...RECEIPT, tool: 'job_output' }],
    ['overlong tool', { ...RECEIPT, tool: `zotero_${'x'.repeat(64)}` }],
    ['empty session', { ...RECEIPT, sessionId: '' }],
    ['non-string call id', { ...RECEIPT, callId: 4 }],
    ['non-string summary', { ...RECEIPT, summary: 1 }],
    ['overlong summary', { ...RECEIPT, summary: 'x'.repeat(257) }],
    ['fractional timestamp', { ...RECEIPT, createdAt: 0.5 }],
    ['negative timestamp', { ...RECEIPT, createdAt: -1 }],
    ['non-string job id', { ...RECEIPT, jobId: 1 }],
    ['non-object facts', { ...RECEIPT, facts: [] }],
    ['non-object file', { ...RECEIPT, file: [] }],
    ['unknown file field', { ...RECEIPT, file: { ...RECEIPT.file, path: '/tmp/result' } }],
    ['non-string attachment id', { ...RECEIPT, file: { ...RECEIPT.file, attachmentId: 1 } }],
    ['empty attachment name', { ...RECEIPT, file: { ...RECEIPT.file, name: '' } }],
    ['fractional byte length', { ...RECEIPT, file: { ...RECEIPT.file, bytes: 1.5 } }],
    ['negative byte length', { ...RECEIPT, file: { ...RECEIPT.file, bytes: -1 } }],
  ] as const)('rejects a malformed receipt with %s', (_name, value) => {
    expect(parseReceiptLine(`${RESULT_RECEIPT_PREFIX}${JSON.stringify(value)}`)).toBeUndefined()
  })
})
