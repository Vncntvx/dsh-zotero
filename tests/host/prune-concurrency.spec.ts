/**
 * The full-text cache prune stats every record to enforce TTL and byte bounds.
 * It must not open one descriptor per entry in a large cache.
 * @module tests/host/prune-concurrency
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScholarlyTextStore } from '../../src/scholarly/fulltext/store.js'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

const record = {
  provider: 'pdf-extract' as const,
  format: 'text' as const,
  text: 'body',
  source: 'https://example.test/paper.pdf',
  url: 'https://example.test/paper.pdf',
  sourceIdentity: 'https://example.test/paper.pdf',
}

describe('scholarly cache prune stat concurrency', () => {
  it('stats a large cache with at most eight concurrent calls', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-zotero-prune-'))
    roots.push(root)
    const directory = join(root, 'v3')
    await mkdir(directory, { recursive: true })
    for (let index = 0; index < 100; index++)
      await writeFile(join(directory, `${index.toString(16).padStart(64, '0')}.json`), '')
    let active = 0
    let peak = 0
    let processed = 0
    const statFile = vi.fn(async () => {
      active += 1
      peak = Math.max(peak, active)
      await Promise.resolve()
      processed += 1
      active -= 1
      return { size: 1, mtimeMs: 0 }
    })
    const store = new ScholarlyTextStore(
      root,
      8,
      { ttlMs: 1_000_000, maxRecords: 1_000, maxBytes: 1_000_000, now: () => 0 },
      statFile,
    )

    await store.set('fresh', record)

    expect(peak).toBeLessThanOrEqual(8)
    expect(peak).toBeGreaterThan(1)
    expect(processed).toBeGreaterThanOrEqual(100)
    expect(statFile).toHaveBeenCalledTimes(101)
  })

  it('reports a stat failure and stops issuing new stats', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-zotero-prune-'))
    roots.push(root)
    const directory = join(root, 'v3')
    await mkdir(directory, { recursive: true })
    for (let index = 0; index < 20; index++)
      await writeFile(join(directory, `${index.toString(16).padStart(64, '0')}.json`), '')
    const failure = Object.assign(new Error('permission denied'), { code: 'EACCES' })
    const statFile = vi.fn(async () => {
      throw failure
    })
    const store = new ScholarlyTextStore(
      root,
      8,
      { ttlMs: 1_000_000, maxRecords: 1_000, maxBytes: 1_000_000, now: () => 0 },
      statFile,
    )

    await expect(store.set('fresh', record)).rejects.toThrow('permission denied')
    expect(statFile.mock.calls.length).toBeLessThanOrEqual(9)
  })
})
