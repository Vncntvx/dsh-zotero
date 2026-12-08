/**
 * Model redirects stay inside the configured mirror's fixed host family. A
 * public HTTPS host outside that family is still a policy failure, and the
 * second hop is never requested.
 * @module tests/host/model-download-redirect
 */

import { createHash } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadPinnedFile, type FetchLike } from '../../src/enrichment/model-download-client.js'
import type { SemanticModelSpec } from '../../src/enrichment-model-catalog.js'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})

const model = {
  key: 'balanced',
  physicalKey: 'qwen3-0.6b',
  label: 'test',
  physicalModel: 'test',
  shortModel: 'test',
  note: 'test',
  modelId: 'acme/test-model',
  revision: 'a'.repeat(40),
  dimension: 2,
  maxTokens: 16,
  languages: ['*'],
  license: 'MIT',
  pooling: 'mean',
  normalize: true,
  queryPrefix: '',
  documentPrefix: '',
  files: [],
} as SemanticModelSpec

const bytes = Buffer.from('model!')
const file = {
  path: 'onnx/model_quantized.onnx',
  bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
}
const origin = `https://hf-mirror.com/${model.modelId}/resolve/${model.revision}/${file.path}`
const deps = {
  resolver: async () => [{ address: '93.184.216.34', family: 4 as const }],
  dispatcher: () => ({ dispatcher: {}, close: async () => {} }),
}

function scripted(locations: Record<string, string | undefined>) {
  const served: string[] = []
  const fetch: FetchLike = vi.fn(async (url) => {
    served.push(url)
    const location = locations[url]
    return {
      ok: location === undefined,
      status: location === undefined ? 200 : 302,
      headers: {
        get: (name: string) =>
          name.toLowerCase() === 'location'
            ? (location ?? null)
            : name.toLowerCase() === 'content-length'
              ? String(bytes.length)
              : null,
      },
      body:
        location === undefined
          ? new ReadableStream({
              start(controller) {
                controller.enqueue(new Uint8Array(bytes))
                controller.close()
              },
            })
          : null,
    }
  })
  return { fetch, served }
}

const download = async (fetch: FetchLike, dir: string) =>
  await downloadPinnedFile({
    model,
    file,
    dir,
    sources: ['hf-mirror'],
    deps: { fetch, ...deps },
  })

describe('model download redirect host pinning', () => {
  it('follows a 302 to the mirror CDN family and verifies the pinned bytes', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-redirect-'))
    roots.push(dir)
    const { fetch, served } = scripted({
      [origin]: 'https://cdn-lfs.hf-mirror.com/file',
      'https://cdn-lfs.hf-mirror.com/file': undefined,
    })
    await expect(download(fetch, dir)).resolves.toMatchObject({
      source: 'hf-mirror',
      bytes: bytes.length,
    })
    expect(served).toEqual([origin, 'https://cdn-lfs.hf-mirror.com/file'])
  })

  it('refuses a public HTTPS host outside the seed family without a second hop', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-redirect-'))
    roots.push(dir)
    const { fetch, served } = scripted({
      [origin]: 'https://evil.example/file',
      'https://evil.example/file': undefined,
    })
    await expect(download(fetch, dir)).rejects.toThrow(/left the seed hosts \(evil\.example\)/)
    expect(served).toEqual([origin])
  })

  it('refuses a redirect to a private address', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-redirect-'))
    roots.push(dir)
    const { fetch, served } = scripted({
      [origin]: 'https://127.0.0.1/file',
    })
    await expect(download(fetch, dir)).rejects.toThrow(/non-public address \(127\.0\.0\.1\)/)
    expect(served).toEqual([origin])
  })
})
