/** Classifies failed translation reads and retries a failed legacy sweep. */
import { afterEach, expect, it, vi } from 'vitest'
import type {
  ParsedTranslationEntry,
  ParsedTranslationPersistence,
} from '../../../src/client/components/library/parsed-translation-indexeddb.ts'
import {
  loadLatestParsedTranslation,
  loadParsedTranslation,
} from '../../../src/client/components/library/parsed-translation-storage.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const legacyKey = 'dsh-zotero:parsed-translation:v1:paper:version:zh'

function memoryStore(): ParsedTranslationPersistence & {
  readonly entries: Map<string, ParsedTranslationEntry>
} {
  const entries = new Map<string, ParsedTranslationEntry>()
  return {
    async load(key) {
      return entries.get(key)
    },
    async list(artifactId, fingerprint) {
      return [...entries.values()].filter(
        (entry) => entry.artifactId === artifactId && entry.fingerprint === fingerprint,
      )
    },
    async save(entry) {
      entries.set(entry.key, entry)
    },
    async remove(artifactId, fingerprint) {
      for (const [key, entry] of entries)
        if (entry.artifactId === artifactId && entry.fingerprint === fingerprint)
          entries.delete(key)
    },
    async removeOldest(count) {
      const oldest = [...entries.values()].sort((left, right) => left.savedAt - right.savedAt)
      for (const entry of oldest.slice(0, count)) entries.delete(entry.key)
    },
    entries,
  }
}

it('classifies an unreadable store as unavailable instead of a cache miss', async () => {
  const store: ParsedTranslationPersistence = {
    load: async () => {
      throw new Error('storage blocked')
    },
    list: async () => {
      throw new Error('storage blocked')
    },
    save: async () => {},
    remove: async () => {},
    removeOldest: async () => {},
  }
  expect(
    await loadParsedTranslation(
      { artifactId: 'paper', fingerprint: 'version', target: 'en' },
      store,
    ),
  ).toEqual({ kind: 'unavailable' })
  expect(
    await loadParsedTranslation(
      { artifactId: 'paper', fingerprint: 'version', target: 'en', revision: 'rev' },
      store,
    ),
  ).toEqual({ kind: 'unavailable' })
  expect(
    await loadLatestParsedTranslation({ artifactId: 'paper', fingerprint: 'version' }, store),
  ).toEqual({ kind: 'unavailable' })
})

it('reports a browser without IndexedDB as a cache miss rather than a failure', async () => {
  vi.stubGlobal('indexedDB', undefined)
  expect(
    await loadParsedTranslation({ artifactId: 'paper', fingerprint: 'version', target: 'en' }),
  ).toEqual({ kind: 'missing' })
})

it('retries a failed legacy cleanup and reports the read as unavailable', async () => {
  // A fresh module instance owns its own "legacy cleared" flag.
  vi.resetModules()
  const storage =
    await import('../../../src/client/components/library/parsed-translation-storage.ts')
  const values = new Map([
    [legacyKey, '{"text":"old"}'],
    ['unrelated', 'keep'],
  ])
  let removals = 0
  const removeItem = vi.fn((key: string) => {
    removals += 1
    if (removals === 1) throw new Error('storage denied')
    values.delete(key)
  })
  vi.stubGlobal('localStorage', {
    get length() {
      return values.size
    },
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem,
  })
  const input = { artifactId: 'paper', fingerprint: 'version', target: 'zh' }
  expect(await storage.loadParsedTranslation(input, memoryStore())).toEqual({
    kind: 'unavailable',
  })
  expect(values.has(legacyKey)).toBe(true)
  expect(await storage.loadParsedTranslation(input, memoryStore())).toEqual({ kind: 'missing' })
  expect(removeItem).toHaveBeenCalledTimes(2)
  expect(values.has(legacyKey)).toBe(false)
  expect(values.get('unrelated')).toBe('keep')
  // Once the sweep succeeds the flag holds for later reads.
  expect(await storage.loadParsedTranslation(input, memoryStore())).toEqual({ kind: 'missing' })
  expect(removeItem).toHaveBeenCalledTimes(2)
})

it('does not save a translation while the legacy cleanup keeps failing', async () => {
  vi.resetModules()
  const storage =
    await import('../../../src/client/components/library/parsed-translation-storage.ts')
  vi.stubGlobal('localStorage', {
    length: 1,
    key: () => legacyKey,
    removeItem: () => {
      throw new Error('storage denied')
    },
  })
  const store = memoryStore()
  expect(
    await storage.saveParsedTranslation(
      { artifactId: 'paper', fingerprint: 'version', target: 'en', engine: 'model', text: 'Text' },
      store,
    ),
  ).toBe('unavailable')
  expect(store.entries.size).toBe(0)
})
