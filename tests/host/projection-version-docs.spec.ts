/**
 * The architecture page and the ledger projection state version move together.
 *
 * A stale version in prose sends operators to the wrong checkpoint story; the
 * guard reads the source-of-truth constant and both document languages.
 * @module tests/host/projection-version-docs
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (path: string) =>
  readFile(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8')

describe('projection version documentation', () => {
  it('states the ledger stateVersion in both architecture languages', async () => {
    const source = await read('src/session-projection/source-ledger.ts')
    const version = /stateVersion:\s*(\d+)/u.exec(source)?.[1]
    expect(version).toBeDefined()
    const zh = await read('docs/architecture.md')
    const en = await read('docs/architecture.en.md')
    expect(zh).toContain(`投影状态版本为 ${version}`)
    expect(zh).toContain(`投影版本 ${version}`)
    expect(en).toContain(`Projection state version ${version}`)
    expect(en).toContain(`Projection version ${version}`)
  })
})
