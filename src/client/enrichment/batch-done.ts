import type { ZoteroBatchParseView } from '../../contract.ts'

/** Settled documents in a batch: parsed, reused, and failed. */
export function batchDone(batch: ZoteroBatchParseView) {
  return batch.parsed + batch.reused + batch.failed
}
