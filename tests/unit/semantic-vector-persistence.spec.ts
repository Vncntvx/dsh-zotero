import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { createPersistentVectorStore } from '../../src/enrichment/semantic/persistent-vector-store.js'
import {
  createVectorCache,
  type VectorCacheIdentity,
} from '../../src/enrichment/semantic/vector-cache.js'
import { withTempDir } from '../helpers/temp-dir.ts'

const identity: VectorCacheIdentity = {
  key: 'synthetic',
  physicalKey: 'synthetic',
  revision: 'r1',
  fileDigests: { tokenizer: 'v1' },
  dimension: 2,
  maxTokens: 32,
  pooling: 'mean',
  normalize: true,
  queryPrefix: '',
  documentPrefix: '',
  scoringVersion: 'v1',
}

it('has a disk hit after cache recreation and recomputes a changed chunk or generation', async () => {
  await withTempDir(async (root) => {
    const artifactId = 'a'.repeat(64)
    let generation = randomUUID()
    const run = vi.fn(async (texts: readonly string[]) =>
      texts.map((text) => new Float32Array([text.length, 1])),
    )
    const read = async (texts: readonly string[]) => {
      const cache = createVectorCache(identity)
      try {
        return await cache.embed(texts, 'document', run, undefined, undefined, {
          store: createPersistentVectorStore(root),
          artifacts: texts.map((_, chunkIndex) => [{ artifactId, generation, chunkIndex }]),
        })
      } finally {
        cache.dispose()
      }
    }
    const initial = await read(['one', 'two'])
    expect(await read(['one', 'two'])).toEqual(initial)
    expect(run).toHaveBeenCalledTimes(1)
    await read(['one', 'different'])
    expect(run).toHaveBeenLastCalledWith(['different'], expect.any(AbortSignal))
    generation = randomUUID()
    await read(['one', 'different'])
    expect(run).toHaveBeenLastCalledWith(['one', 'different'], expect.any(AbortSignal))
  })
})

it('rolls back a vector batch when a later association is invalid', async () => {
  await withTempDir(async (root) => {
    const store = createPersistentVectorStore(root)
    const key = `${'a'.repeat(64)}|document|${'b'.repeat(64)}|${'c'.repeat(64)}|${randomUUID()}|0`
    const vector = new Float32Array([1, 0])
    await expect(store.write([key, 'invalid'], [vector, vector])).rejects.toThrow(
      'Invalid persistent',
    )
    expect(await store.read([key])).toEqual([undefined])
    const controller = new AbortController()
    controller.abort()
    await expect(store.write([key], [vector], controller.signal)).rejects.toBe(
      controller.signal.reason,
    )
    expect(await store.read([key])).toEqual([undefined])
  })
})
