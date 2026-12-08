/**
 * Real data lists use entity identity, not iteration position.
 *
 * React keys must survive insertion and reordering. A skeleton placeholder is
 * the one legitimate index key: its rows have no entity and never reorder.
 * @module tests/client/stable-list-keys
 */

import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../src/client/', import.meta.url))
const skeletons = new Set(['enrichment/ParsedManagerTab.tsx'])

async function clientFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true })
  return entries
    .filter((entry) => entry.endsWith('.tsx'))
    .map((entry) => join(dir, entry))
    .sort()
}

describe('client list keys', () => {
  it('keeps index keys out of real data lists', async () => {
    const hits: string[] = []
    for (const path of await clientFiles(root)) {
      const name = relative(root, path)
      if (skeletons.has(name)) continue
      const source = await readFile(path, 'utf8')
      for (const [index, line] of source.split('\n').entries()) {
        if (/\bkey=\{[^}]*\b(?:index|i|idx)\b[^}]*\}/u.test(line)) {
          hits.push(`src/client/${name}:${index + 1}`)
        }
      }
    }
    expect(hits, `use a stable entity key:\n${hits.join('\n')}`).toEqual([])
  })
})
