import { createHash } from 'node:crypto'
import { mkdir, symlink, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { loadPinnedTokenizer, main, optionsOf } from '../../scripts/eval-semantic.mjs'
import type { SemanticModelEntry } from '../../src/enrichment-model-catalog.ts'
import { tinyModel } from '../helpers/semantic-model-bundle.ts'
import { withTempDir } from '../helpers/temp-dir.ts'

const seam = vi.hoisted(() => ({ tokenizer: vi.fn(), worker: vi.fn() }))
vi.mock('../../lib/enrichment/semantic/tokenizer.js', () => ({
  createEmbeddingTokenizer: seam.tokenizer,
}))
vi.mock('../../lib/enrichment/semantic/worker-embedder.js', () => ({
  openWorkerEmbedder: seam.worker,
}))

const tokenizerJson = Buffer.from('{"model":{"type":"WordLevel"}}')
const tokenizerConfig = Buffer.from('{"pad_token":"[PAD]"}')
const bytesOf = {
  'tokenizer.json': tokenizerJson,
  'tokenizer_config.json': tokenizerConfig,
} as const

const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

function fixtureSpec(): SemanticModelEntry {
  return {
    ...tinyModel,
    files: Object.entries(bytesOf).map(([path, bytes]) => ({
      path,
      bytes: bytes.length,
      sha256: digest(bytes),
    })),
  }
}

async function fixture(
  run: (spec: SemanticModelEntry, dir: string) => Promise<void>,
): Promise<void> {
  await withTempDir(async (dir) => {
    const spec = fixtureSpec()
    for (const [path, bytes] of Object.entries(bytesOf)) await writeFile(join(dir, path), bytes)
    await run(spec, dir)
  })
}

describe('eval:semantic pinned tokenizer loading', () => {
  it('parses both pinned files and passes them to the tokenizer factory', async () => {
    await fixture(async (spec, dir) => {
      const tokenizer = { batch: vi.fn() }
      const factory = vi.fn(async () => tokenizer)

      await expect(loadPinnedTokenizer(spec, dir, undefined, factory)).resolves.toBe(tokenizer)
      expect(factory).toHaveBeenCalledExactlyOnceWith(
        JSON.parse(tokenizerJson.toString('utf8')),
        JSON.parse(tokenizerConfig.toString('utf8')),
        spec,
      )
    })
  })

  it('stops on an already-cancelled signal before reading pinned files', async () => {
    await fixture(async (spec, dir) => {
      const factory = vi.fn()
      const reason = new Error('cancelled')
      await expect(loadPinnedTokenizer(spec, dir, AbortSignal.abort(reason), factory)).rejects.toBe(
        reason,
      )
      expect(factory).not.toHaveBeenCalled()
    })
  })

  it('rejects a missing pinned tokenizer file before construction', async () => {
    await fixture(async (spec, dir) => {
      await unlink(join(dir, 'tokenizer_config.json'))
      const factory = vi.fn()
      await expect(loadPinnedTokenizer(spec, dir, undefined, factory)).rejects.toMatchObject({
        code: 'ENOENT',
      })
      expect(factory).not.toHaveBeenCalled()
    })
  })

  it('rejects a symlinked tokenizer file before construction', async () => {
    await fixture(async (spec, dir) => {
      const target = join(dir, 'outside-tokenizer.json')
      await writeFile(target, tokenizerJson)
      await unlink(join(dir, 'tokenizer.json'))
      await symlink(target, join(dir, 'tokenizer.json'))
      const factory = vi.fn()
      await expect(loadPinnedTokenizer(spec, dir, undefined, factory)).rejects.toMatchObject({
        code: 'ELOOP',
      })
      expect(factory).not.toHaveBeenCalled()
    })
  })

  it('rejects an oversized tokenizer file before construction', async () => {
    await fixture(async (spec, dir) => {
      await writeFile(join(dir, 'tokenizer.json'), Buffer.alloc(tokenizerJson.length + 1))
      const factory = vi.fn()
      await expect(loadPinnedTokenizer(spec, dir, undefined, factory)).rejects.toThrow(
        /exceeds its bounded size/,
      )
      expect(factory).not.toHaveBeenCalled()
    })
  })

  it('rejects a same-size tokenizer file with a bad digest before construction', async () => {
    await fixture(async (spec, dir) => {
      await writeFile(join(dir, 'tokenizer.json'), Buffer.alloc(tokenizerJson.length, 0x20))
      const factory = vi.fn()
      await expect(loadPinnedTokenizer(spec, dir, undefined, factory)).rejects.toThrow(
        /tokenizer\.json failed its SHA-256 check before runtime use/,
      )
      expect(factory).not.toHaveBeenCalled()
    })
  })

  it('rejects a corrupt installed tokenizer before creating a tokenizer or worker', async () => {
    await withTempDir(async (dir) => {
      const spec = optionsOf(['--model=english']).spec!
      const release = `r-${'1'.repeat(32)}`
      const releaseDir = join(dir, spec.physicalKey, 'releases', release)
      await mkdir(releaseDir, { recursive: true })
      await writeFile(
        join(dir, spec.physicalKey, 'active.json'),
        JSON.stringify({ version: 1, release }),
      )
      await writeFile(join(releaseDir, 'tokenizer.json'), '{}')
      await writeFile(join(releaseDir, 'tokenizer_config.json'), '{}')

      await expect(main([`--model=${spec.key}`, `--dir=${dir}`])).rejects.toThrow(
        /failed its SHA-256 check before runtime use/,
      )
      expect(seam.tokenizer).not.toHaveBeenCalled()
      expect(seam.worker).not.toHaveBeenCalled()
    })
  })
})
