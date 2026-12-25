import { afterEach, expect, it, vi } from 'vitest'
import type {
  ParsedTranslationEntry,
  ParsedTranslationPersistence,
} from '../../../src/client/components/library/parsed-translation-indexeddb.ts'
import {
  clearParsedTranslation,
  loadLatestParsedTranslation,
  loadParsedTranslation,
  saveParsedTranslation,
} from '../../../src/client/components/library/parsed-translation-storage.ts'
import { createIndexedDbPersistence } from '../../../src/client/components/library/parsed-translation-indexeddb.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function quota(): Error {
  const error = new Error('The quota has been exceeded.')
  error.name = 'QuotaExceededError'
  return error
}

function memoryStore(options: { failQuota?: () => boolean } = {}): ParsedTranslationPersistence & {
  readonly entries: Map<string, ParsedTranslationEntry>
  readonly oldestRemoved: () => number
} {
  const entries = new Map<string, ParsedTranslationEntry>()
  let removed = 0
  const store: ParsedTranslationPersistence = {
    async load(key) {
      return entries.get(key)
    },
    async list(artifactId, fingerprint) {
      return [...entries.values()].filter(
        (entry) => entry.artifactId === artifactId && entry.fingerprint === fingerprint,
      )
    },
    async save(entry) {
      if (options.failQuota?.() === true) throw quota()
      entries.set(entry.key, entry)
    },
    async remove(artifactId, fingerprint) {
      for (const [key, entry] of entries)
        if (entry.artifactId === artifactId && entry.fingerprint === fingerprint)
          entries.delete(key)
    },
    async removeOldest(count) {
      const oldest = [...entries.values()].sort((left, right) => left.savedAt - right.savedAt)
      for (const entry of oldest.slice(0, count)) {
        entries.delete(entry.key)
        removed += 1
      }
    },
  }
  return { ...store, entries, oldestRemoved: () => removed }
}

const legacyKey = 'dsh-zotero:parsed-translation:v1:paper:version:zh'

it('leaves legacy localStorage records untouched across load, save, and clear', async () => {
  const values = new Map([
    [legacyKey, '{"text":"old"}'],
    ['unrelated', 'keep'],
  ])
  const removeItem = vi.fn((key: string) => {
    values.delete(key)
  })
  vi.stubGlobal('localStorage', {
    get length() {
      return values.size
    },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    removeItem,
  })
  const store = memoryStore()
  expect(
    await loadParsedTranslation(
      { artifactId: 'paper', fingerprint: 'version', target: 'zh' },
      store,
    ),
  ).toEqual({ kind: 'missing' })
  expect(
    await saveParsedTranslation(
      { artifactId: 'paper', fingerprint: 'version', target: 'zh', engine: 'model', text: '新' },
      store,
    ),
  ).toBe('saved')
  await clearParsedTranslation({ artifactId: 'paper', fingerprint: 'version' }, store)
  expect(removeItem).not.toHaveBeenCalled()
  expect(values.has(legacyKey)).toBe(true)
  expect(values.get('unrelated')).toBe('keep')
})

it('reports unavailable when the browser has no IndexedDB', async () => {
  vi.stubGlobal('indexedDB', undefined)
  const result = await saveParsedTranslation(
    {
      artifactId: 'paper',
      fingerprint: 'version',
      target: 'en',
      engine: 'model',
      text: 'Translated',
    },
    createIndexedDbPersistence(),
  )
  expect(result).toBe('unavailable')
})

it('round-trips a complete translation with its aligned segments', async () => {
  const store = memoryStore()
  const source = 'Source paragraph. '.repeat(60_000)
  const text = '# 标题\n\n正文'
  expect(
    await saveParsedTranslation(
      {
        artifactId: 'paper',
        fingerprint: 'version',
        target: 'zh',
        engine: 'browser',
        text,
        segments: [{ source, translated: '# 标题' }],
      },
      store,
    ),
  ).toBe('saved')
  expect(
    await loadParsedTranslation(
      { artifactId: 'paper', fingerprint: 'version', target: 'zh' },
      store,
    ),
  ).toMatchObject({
    kind: 'saved',
    translation: {
      artifactId: 'paper',
      fingerprint: 'version',
      target: 'zh',
      engine: 'browser',
      text,
      segments: [{ source, translated: '# 标题' }],
    },
  })
  expect(
    await loadParsedTranslation({ artifactId: 'paper', fingerprint: 'other', target: 'zh' }, store),
  ).toEqual({ kind: 'missing' })
})

it('keeps a 900k-character source and translation in one record', async () => {
  const store = memoryStore()
  const source = 'a'.repeat(900_000)
  const text = '译'.repeat(900_000)
  expect(
    await saveParsedTranslation(
      {
        artifactId: 'big',
        fingerprint: 'version',
        target: 'zh',
        engine: 'model',
        text,
        segments: [{ source, translated: text }],
      },
      store,
    ),
  ).toBe('saved')
  const saved = await loadParsedTranslation(
    { artifactId: 'big', fingerprint: 'version', target: 'zh' },
    store,
  )
  expect(saved.kind === 'saved' ? saved.translation.text.length : undefined).toBe(900_000)
  expect(saved.kind === 'saved' ? saved.translation.segments?.[0]?.source.length : undefined).toBe(
    900_000,
  )
})

it('restores the most recent target for one document version', async () => {
  const store = memoryStore()
  vi.spyOn(Date, 'now').mockReturnValueOnce(1).mockReturnValueOnce(2)
  await saveParsedTranslation(
    { artifactId: 'paper', fingerprint: 'version', target: 'en', engine: 'model', text: 'English' },
    store,
  )
  await saveParsedTranslation(
    { artifactId: 'paper', fingerprint: 'version', target: 'zh', engine: 'browser', text: '中文' },
    store,
  )
  const latest = await loadLatestParsedTranslation(
    { artifactId: 'paper', fingerprint: 'version' },
    store,
  )
  expect(latest.kind === 'saved' ? latest.translation.target : undefined).toBe('zh')
})

it('reports too-large without writing a record over the declared cap', async () => {
  const store = memoryStore()
  expect(
    await saveParsedTranslation(
      {
        artifactId: 'paper',
        fingerprint: 'version',
        target: 'en',
        engine: 'model',
        text: 'x'.repeat(3_000_001),
      },
      store,
    ),
  ).toBe('too-large')
  expect(store.entries.size).toBe(0)
})

it('deletes the oldest record and retries once after a quota failure', async () => {
  let failNext = false
  const store = memoryStore({
    failQuota: () => {
      const fail = failNext
      failNext = false
      return fail
    },
  })
  await store.save({
    key: 'old:v:en',
    artifactId: 'old',
    fingerprint: 'v',
    target: 'en',
    engine: 'model',
    text: 'Old',
    savedAt: 1,
  })
  failNext = true
  expect(
    await saveParsedTranslation(
      { artifactId: 'new', fingerprint: 'v', target: 'en', engine: 'model', text: 'New' },
      store,
    ),
  ).toBe('saved')
  expect(store.oldestRemoved()).toBe(1)
  expect(
    await loadParsedTranslation({ artifactId: 'old', fingerprint: 'v', target: 'en' }, store),
  ).toEqual({ kind: 'missing' })
  const saved = await loadParsedTranslation(
    { artifactId: 'new', fingerprint: 'v', target: 'en' },
    store,
  )
  expect(saved.kind === 'saved' ? saved.translation.text : undefined).toBe('New')
})

it('reports quota when the retry still cannot write', async () => {
  const store = memoryStore({ failQuota: () => true })
  expect(
    await saveParsedTranslation(
      { artifactId: 'paper', fingerprint: 'version', target: 'en', engine: 'model', text: 'Text' },
      store,
    ),
  ).toBe('quota')
})

it('clears one document version when its artifact changes', async () => {
  const store = memoryStore()
  await saveParsedTranslation(
    { artifactId: 'paper', fingerprint: 'old', target: 'en', engine: 'model', text: 'Old' },
    store,
  )
  await clearParsedTranslation({ artifactId: 'paper', fingerprint: 'old' }, store)
  expect(
    await loadLatestParsedTranslation({ artifactId: 'paper', fingerprint: 'old' }, store),
  ).toEqual({ kind: 'missing' })
})

it('round-trips a translation without a fingerprint and loads it by its generated revision', async () => {
  const store = memoryStore()
  expect(
    await saveParsedTranslation(
      { artifactId: 'paper', target: 'en', engine: 'browser', text: 'No version' },
      store,
    ),
  ).toBe('saved')
  const entry = [...store.entries.values()][0]!
  expect(entry.fingerprint).toBe('')
  const saved = await loadParsedTranslation(
    { artifactId: 'paper', target: 'en', revision: entry.revision },
    store,
  )
  expect(saved).toMatchObject({
    kind: 'saved',
    translation: { artifactId: 'paper', text: 'No version' },
  })
  if (saved.kind !== 'saved') throw new Error('expected a saved translation')
  expect(saved.translation).not.toHaveProperty('fingerprint')
  const latest = await loadLatestParsedTranslation({ artifactId: 'paper' }, store)
  expect(latest.kind === 'saved' ? latest.translation.text : undefined).toBe('No version')
})

it('classifies a stored record whose identity does not match the request as invalid', async () => {
  const record: ParsedTranslationEntry = {
    key: 'paper:version:en:rev',
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'en',
    engine: 'model',
    text: 'Text',
    savedAt: 1,
  }
  const store: ParsedTranslationPersistence = {
    load: async () => record,
    list: async () => [record],
    save: async () => {},
    remove: async () => {},
    removeOldest: async () => {},
  }
  expect(
    await loadParsedTranslation(
      { artifactId: 'other', fingerprint: 'version', target: 'en' },
      store,
    ),
  ).toEqual({ kind: 'invalid' })
  expect(
    await loadParsedTranslation({ artifactId: 'paper', fingerprint: 'other', target: 'en' }, store),
  ).toEqual({ kind: 'invalid' })
  expect(
    await loadParsedTranslation(
      { artifactId: 'paper', fingerprint: 'version', target: 'zh' },
      store,
    ),
  ).toEqual({ kind: 'missing' })
  expect(
    await loadParsedTranslation(
      { artifactId: 'paper', fingerprint: 'version', target: 'en', revision: 'missing' },
      store,
    ),
  ).toEqual({ kind: 'invalid' })
})

it('reports unavailable when the quota retry fails for a non-quota reason', async () => {
  let attempts = 0
  const store: ParsedTranslationPersistence = {
    load: async () => undefined,
    list: async () => [],
    save: async () => {
      attempts += 1
      if (attempts === 1) throw quota()
      throw new Error('storage offline')
    },
    remove: async () => {},
    removeOldest: async () => {},
  }
  expect(
    await saveParsedTranslation(
      { artifactId: 'paper', fingerprint: 'version', target: 'en', engine: 'model', text: 'Text' },
      store,
    ),
  ).toBe('unavailable')
})

it('treats a clear failure as best effort', async () => {
  const store: ParsedTranslationPersistence = {
    load: async () => undefined,
    list: async () => [],
    save: async () => {},
    remove: async () => {
      throw new Error('storage offline')
    },
    removeOldest: async () => {},
  }
  await expect(
    clearParsedTranslation({ artifactId: 'paper', fingerprint: 'version' }, store),
  ).resolves.toBeUndefined()
})
