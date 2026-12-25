/** Test scratch root: honor the external scratch policy when a runner sets it. */
import { tmpdir } from 'node:os'

export function scratchRoot(): string {
  return process.env.DSH_TEST_SCRATCH_ROOT?.trim() || tmpdir()
}
