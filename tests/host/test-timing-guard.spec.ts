/**
 * Tests must not sleep on the wall clock. A positive `setTimeout` makes a
 * passing test depend on machine speed; deferred gates and fake timers are the
 * supported substitutes.
 */

import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const tests = fileURLToPath(new URL('..', import.meta.url))
const wallClock =
  /setTimeout\(\s*(?:\(\)\s*=>\s*)?(?:resolve|done|next|finish)\b[^;\n]*,\s*[1-9][0-9]*\s*\)/u
const files = async (directory: string): Promise<string[]> => {
  const entries = await readdir(directory, { withFileTypes: true })
  const nested = await Promise.all(
    entries.map((entry) => {
      const path = join(directory, entry.name)
      if (entry.isDirectory())
        return entry.name === 'node_modules' || entry.name === 'fixtures' ? [] : files(path)
      return /\.(?:ts|tsx)$/u.test(entry.name) ? [path] : []
    }),
  )
  return nested.flat()
}

describe('test timing', () => {
  it('has no positive wall-clock timeout', async () => {
    const nestedCallback = 'set' + "Timeout(() => resolve(text.replaceAll('a', 'b')), 50)"
    expect(wallClock.test(nestedCallback)).toBe(true)
    const offenders: string[] = []
    for (const file of await files(tests)) {
      const text = await readFile(file, 'utf8')
      if (wallClock.test(text)) offenders.push(file)
    }
    expect(offenders).toEqual([])
  })
})
