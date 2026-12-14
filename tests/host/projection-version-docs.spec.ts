/**
 * The architecture page and the ledger projection state version move together.
 *
 * A stale version in prose sends operators to the wrong checkpoint story; the
 * guard reads the source-of-truth constant and both document languages.
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createSourceLedgerProjection } from '../../src/session-projection/source-ledger.js'

const read = (path: string) =>
  readFile(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8')

describe('projection version documentation', () => {
  it('states the ledger stateVersion in both architecture languages', async () => {
    const { stateVersion: version } = createSourceLedgerProjection().definition
    const zh = await read('docs/architecture.md')
    const en = await read('docs/architecture.en.md')
    expect(zh).toContain(`投影版本 ${version}`)
    expect(en).toContain(`Projection version ${version}`)
  })
})
