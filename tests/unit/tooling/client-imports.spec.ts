/**
 * Browser source imports the three dynamic client packages through their
 * `/client` entry. The package root is an empty host entry in Node, so a root
 * import loses primitives or slots when the test platform or the loader
 * resolves it.
 * @module tests/unit/client-imports
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const CLIENT_ROOT = new URL('../../../src/client/', import.meta.url)
const ROOT_SPECIFIERS = [
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-dockkit',
]

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.(?:ts|tsx)$/.test(entry.name) ? [path] : []
  })
}

describe('client dynamic-package imports', () => {
  it('uses the /client entry, never the package root', () => {
    const offenders: string[] = []
    for (const file of sourceFiles(CLIENT_ROOT.pathname)) {
      const text = readFileSync(file, 'utf8')
      for (const specifier of ROOT_SPECIFIERS) {
        if (new RegExp(`from ['"]${specifier}['"]`).test(text))
          offenders.push(`${file}: ${specifier}`)
      }
    }
    expect(offenders).toEqual([])
  })
})
