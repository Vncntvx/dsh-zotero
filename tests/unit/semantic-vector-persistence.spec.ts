import { access, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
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

it('leaves a legacy vectors.sqlite file in place', async () => {
  await withTempDir(async (root) => {
    const directory = join(root, '.semantic-vectors')
    const legacyPath = join(directory, 'vectors.sqlite')
    await mkdir(directory, { recursive: true })
    await writeFile(legacyPath, 'legacy', { mode: 0o600 })
    const store = createPersistentVectorStore(root)
    try {
      expect(await store.read([])).toEqual([])
      await expect(access(legacyPath)).resolves.toBeUndefined()
    } finally {
      await store.close()
    }
  })
})

it('has a disk hit after cache recreation and recomputes a changed chunk or generation', async () => {
  await withTempDir(async (root) => {
    const artifactId = 'a'.repeat(64)
    let generation = randomUUID()
    const run = vi.fn(async (texts: readonly string[]) =>
      texts.map((text) => new Float32Array([text.length, 1])),
    )
    const read = async (texts: readonly string[]) => {
      const cache = createVectorCache(identity)
      const store = createPersistentVectorStore(root)
      try {
        return await cache.embed(texts, 'document', run, undefined, undefined, {
          store,
          artifacts: texts.map((_, chunkIndex) => [{ artifactId, generation, chunkIndex }]),
        })
      } finally {
        cache.dispose()
        await store.close()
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

it('stores one vector per unique text even when it recurs in several chunks', async () => {
  await withTempDir(async (root) => {
    const artifactId = 'a'.repeat(64)
    const generation = randomUUID()
    const run = vi.fn(async (texts: readonly string[]) =>
      texts.map((text) => new Float32Array([text.length, 1])),
    )
    const backing = createPersistentVectorStore(root)
    const written: string[] = []
    const store = {
      read: (keys: readonly string[], signal?: AbortSignal) => backing.read(keys, signal),
      write: (keys: readonly string[], vectors: readonly Float32Array[], signal?: AbortSignal) => {
        written.push(...keys)
        return backing.write(keys, vectors, signal)
      },
      close: () => backing.close(),
    }
    const cache = createVectorCache(identity)
    try {
      const texts = ['same', 'same']
      const result = await cache.embed(texts, 'document', run, undefined, undefined, {
        store,
        artifacts: texts.map((_, chunkIndex) => [{ artifactId, generation, chunkIndex }]),
      })
      expect(run).toHaveBeenCalledOnce()
      expect(written).toHaveLength(1)
      expect(result[0]).toEqual(result[1])
      expect(await backing.read(written)).toEqual([result[0]])
    } finally {
      cache.dispose()
      await backing.close()
    }
  })
})

it('keeps one row per artifact for the same text', async () => {
  await withTempDir(async (root) => {
    const store = createPersistentVectorStore(root)
    const digest = 'b'.repeat(64)
    const generation = randomUUID()
    const keyFor = (artifact: string) =>
      `${'a'.repeat(64)}|document|${digest}|${artifact}|${generation}`
    const first = keyFor('1'.repeat(64))
    const second = keyFor('2'.repeat(64))
    await store.write([first, second], [new Float32Array([1, 0]), new Float32Array([0, 1])])
    expect(await store.read([first, second])).toEqual([
      new Float32Array([1, 0]),
      new Float32Array([0, 1]),
    ])
    await store.close()
  })
})

it('keeps a concurrent vector write readable through the owned database process', async () => {
  await withTempDir(async (root) => {
    const store = createPersistentVectorStore(root)
    const key = `${'a'.repeat(64)}|document|${'b'.repeat(64)}|${'c'.repeat(64)}|${randomUUID()}`
    const original = new Float32Array([1, 0])
    const replacement = new Float32Array([0, 1])
    try {
      await store.write([key], [original])
      const [concurrentRead] = await Promise.all([
        store.read([key]),
        store.write([key], [replacement]),
      ])
      expect([original, replacement]).toContainEqual(concurrentRead[0])
      expect(await store.read([key])).toEqual([replacement])
    } finally {
      await store.close()
    }
  })
})

it('rolls back a vector batch when a later association is invalid', async () => {
  await withTempDir(async (root) => {
    const store = createPersistentVectorStore(root)
    const key = `${'a'.repeat(64)}|document|${'b'.repeat(64)}|${'c'.repeat(64)}|${randomUUID()}`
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
    await store.close()
  })
})

it('cancels a submitted request, reopens the process and awaits concurrent teardown', async () => {
  await withTempDir(async (root) => {
    const store = createPersistentVectorStore(root)
    try {
      await store.read([])
      const controller = new AbortController()
      const cancelled = expect(store.read([], controller.signal)).rejects.toThrow('ranking ended')
      await Promise.resolve()
      controller.abort(new Error('ranking ended'))
      await cancelled
      expect(await store.read([])).toEqual([])

      const interrupted = expect(store.read([])).rejects.toThrow('store is closed')
      await Promise.resolve()
      await Promise.all([store.close(), store.close()])
      await interrupted
      await expect(store.read([])).rejects.toThrow('store is closed')
    } finally {
      await store.close()
    }
  })
})
