import 'fake-indexeddb/auto'
import { randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import {
  createIndexedDbPersistence,
  MAX_PARSED_TRANSLATION_ENTRIES,
  type ParsedTranslationEntry,
} from '../../../src/client/components/library/parsed-translation-indexeddb.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function entry(index: number, savedAt = index): ParsedTranslationEntry {
  return {
    key: `paper:version:en:${index}`,
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'en',
    engine: 'model',
    text: `Text ${index}`,
    savedAt,
  }
}

function store() {
  return createIndexedDbPersistence({
    factory: indexedDB,
    databaseName: `dsh-zotero-test-${randomUUID()}`,
  })
}

it('stores, reads and removes one artifact version', async () => {
  const persistence = store()
  const first = entry(0, 1)
  const second = { ...entry(1, 2), target: 'zh' }
  await persistence.save(first)
  await persistence.save(second)
  expect(await persistence.load(first.key)).toEqual(first)
  expect(await persistence.list('paper', 'version')).toHaveLength(2)
  expect(await persistence.list('paper', 'other')).toEqual([])
  await persistence.remove('paper', 'version')
  expect(await persistence.load(first.key)).toBeUndefined()
  expect(await persistence.list('paper', 'version')).toEqual([])
})

it('keeps the newest translations up to the cap', async () => {
  const persistence = store()
  for (let index = 0; index < MAX_PARSED_TRANSLATION_ENTRIES + 1; index += 1)
    await persistence.save(entry(index))
  expect(await persistence.load(entry(0).key)).toBeUndefined()
  expect(await persistence.load(entry(MAX_PARSED_TRANSLATION_ENTRIES).key)).toBeDefined()
  expect(await persistence.list('paper', 'version')).toHaveLength(MAX_PARSED_TRANSLATION_ENTRIES)
})

it('removes the oldest records across documents', async () => {
  const persistence = store()
  await persistence.save({ ...entry(0, 1), artifactId: 'older' })
  await persistence.save({ ...entry(1, 2), artifactId: 'newer' })
  await persistence.removeOldest(1)
  expect(await persistence.list('older', 'version')).toEqual([])
  expect(await persistence.list('newer', 'version')).toHaveLength(1)
})

it('closes the connection when another tab deletes the database', async () => {
  const name = `dsh-zotero-test-${randomUUID()}`
  const persistence = createIndexedDbPersistence({ factory: indexedDB, databaseName: name })
  await persistence.save(entry(0))
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error ?? new Error('delete failed'))
    request.onblocked = () => reject(new Error('delete was blocked'))
  })
})

function brokenFactory(mode: 'error' | 'blocked'): IDBFactory {
  return {
    open() {
      let onerror: (() => void) | undefined
      let onblocked: (() => void) | undefined
      const request = {
        onupgradeneeded: null,
        onsuccess: null,
        result: undefined,
        error: new Error('open failed'),
        set onerror(handler: () => void) {
          onerror = handler
        },
        set onblocked(handler: () => void) {
          onblocked = handler
        },
      }
      queueMicrotask(() => (mode === 'error' ? onerror?.() : onblocked?.()))
      return request as unknown as IDBOpenDBRequest
    },
  } as unknown as IDBFactory
}

it('reports an open error and a blocked open as unavailable reads', async () => {
  const opening = createIndexedDbPersistence({
    factory: brokenFactory('error'),
    databaseName: 'unused',
  })
  const blocked = createIndexedDbPersistence({
    factory: brokenFactory('blocked'),
    databaseName: 'unused',
  })
  await expect(opening.load('key')).rejects.toThrow('open failed')
  await expect(blocked.load('key')).rejects.toThrow('open was blocked')
})

it.each([
  ['segments', [{ source: 1, translated: 'x' }]],
  ['revision', '-'.repeat(36)],
  ['revision', '01234567-89ab-1cde-8abc-0123456789ab'],
] as const)('ignores malformed %s in a cached translation', async (field, value) => {
  const name = `dsh-zotero-test-${randomUUID()}`
  const persistence = createIndexedDbPersistence({ factory: indexedDB, databaseName: name })
  const record = entry(0)
  await persistence.save(record)
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(name)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('translations', 'readwrite')
      tx.objectStore('translations').put({ ...record, [field]: value })
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => reject(tx.error ?? new Error('write failed'))
    }
    open.onerror = () => reject(open.error ?? new Error('open failed'))
  })
  expect(await persistence.load(record.key)).toBeUndefined()
})

it('reports an unavailable store when the browser exposes no factory', async () => {
  vi.stubGlobal('indexedDB', undefined)
  const persistence = createIndexedDbPersistence()
  await expect(persistence.load('key')).resolves.toBeUndefined()
  await expect(persistence.list('paper', 'version')).resolves.toEqual([])
})

it('rejects an open whose factory throws synchronously', async () => {
  const persistence = createIndexedDbPersistence({
    factory: {
      open() {
        throw new Error('factory exploded')
      },
    } as unknown as IDBFactory,
    databaseName: 'unused',
  })
  await expect(persistence.load('key')).rejects.toThrow('factory exploded')
})

it('filters every malformed record out of a listed document version', async () => {
  const name = `dsh-zotero-test-${randomUUID()}`
  const persistence = createIndexedDbPersistence({ factory: indexedDB, databaseName: name })
  const valid = entry(0)
  await persistence.save(valid)
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(name)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('translations', 'readwrite')
      const store = tx.objectStore('translations')
      store.put({ ...valid, key: 'bad-key', text: '' })
      store.put({ ...valid, key: 'bad-engine', engine: 'other' })
      store.put({ ...valid, key: 'bad-saved-at', savedAt: 'now' })
      store.put({ ...valid, key: 'bad-segments', segments: 'text' })
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => reject(tx.error ?? new Error('write failed'))
    }
    open.onerror = () => reject(open.error ?? new Error('open failed'))
  })
  expect(await persistence.list('paper', 'version')).toEqual([valid])
})

it('leaves the store untouched when no oldest records are requested', async () => {
  const persistence = store()
  const record = entry(0)
  await persistence.save(record)
  await persistence.removeOldest(0)
  await persistence.removeOldest(-1)
  expect(await persistence.load(record.key)).toEqual(record)
})

function failingStore(mode: 'tx-error' | 'tx-abort' | 'request-error'): IDBFactory {
  const request = {
    onupgradeneeded: null,
    onsuccess: null,
    onerror: null,
    onblocked: null,
    result: undefined as unknown,
    error: new Error('open failed'),
  }
  const db = {
    onversionchange: null,
    objectStoreNames: { contains: () => true },
    transaction() {
      const tx: Record<string, unknown> = { error: undefined as unknown, objectStore: undefined }
      tx.objectStore = () => ({
        get: () => {
          const getRequest = {
            onsuccess: null as unknown,
            onerror: null as unknown,
            error: null as unknown,
            result: undefined,
          }
          if (mode === 'request-error')
            queueMicrotask(() => (getRequest.onerror as (() => void) | null)?.())
          else if (mode === 'tx-abort')
            queueMicrotask(() => (tx.onabort as (() => void) | null)?.())
          else queueMicrotask(() => (tx.onerror as (() => void) | null)?.())
          return getRequest
        },
      })
      return tx
    },
  }
  return {
    open() {
      queueMicrotask(() => {
        request.result = db
        ;(request.onupgradeneeded as (() => void) | null)?.()
        ;(request.onsuccess as (() => void) | null)?.()
      })
      return request as unknown as IDBOpenDBRequest
    },
  } as unknown as IDBFactory
}

it('reports transaction errors, aborts and request errors', async () => {
  await expect(
    createIndexedDbPersistence({ factory: failingStore('tx-error') }).load('k'),
  ).rejects.toThrow('IndexedDB transaction failed.')
  await expect(
    createIndexedDbPersistence({ factory: failingStore('tx-abort') }).load('k'),
  ).rejects.toThrow('IndexedDB transaction aborted.')
  await expect(
    createIndexedDbPersistence({ factory: failingStore('request-error') }).load('k'),
  ).rejects.toThrow('IndexedDB request failed.')
})
