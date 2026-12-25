/**
 * Persists completed full-document translations and their segments in
 * IndexedDB. This adapter owns the database schema and six-entry cap;
 * `parsed-translation-storage.ts` validates records and reports save outcomes.
 */

import { PARSED_TRANSLATION_REVISION } from '../../parsed-tab.ts'

/** The engine that produced one saved translation. */
export type ParsedTranslationEngine = 'browser' | 'model'

/** One source/translation pair persisted with the document result. */
export interface ParsedTranslationSegment {
  readonly source: string
  readonly translated: string
}

/** A stored translation; `fingerprint` is indexed with `artifactId`. */
export interface ParsedTranslationEntry {
  /** Encoded artifact, fingerprint, target and revision separated by `:`. */
  readonly key: string
  readonly artifactId: string
  /** Empty string when the parsed artifact has no fingerprint. */
  readonly fingerprint: string
  readonly target: string
  readonly engine: ParsedTranslationEngine
  readonly revision?: string
  readonly text: string
  readonly segments?: readonly ParsedTranslationSegment[]
  readonly savedAt: number
}

export interface ParsedTranslationPersistence {
  load(key: string): Promise<ParsedTranslationEntry | undefined>
  list(artifactId: string, fingerprint: string): Promise<readonly ParsedTranslationEntry[]>
  /** Put one record and cap the store at the newest six, in one transaction. */
  save(entry: ParsedTranslationEntry): Promise<void>
  /** Delete both targets of one artifact version. */
  remove(artifactId: string, fingerprint: string): Promise<void>
  /** Delete the oldest `count` records across all documents. */
  removeOldest(count: number): Promise<void>
}

const DATABASE_NAME = 'dsh-zotero-parsed-translation'
const DATABASE_VERSION = 1
const STORE = 'translations'
const SAVED_AT_INDEX = 'bySavedAt'
const DOCUMENT_INDEX = 'byDocument'

/** The newest translations the store retains, across documents and targets. */
export const MAX_PARSED_TRANSLATION_ENTRIES = 6

function factoryOf(explicit: IDBFactory | undefined): IDBFactory | undefined {
  if (explicit !== undefined) return explicit
  try {
    return globalThis.indexedDB
  } catch {
    return undefined
  }
}

function openDatabase(factory: IDBFactory | undefined, name: string): Promise<IDBDatabase> {
  if (factory === undefined) return Promise.reject(new Error('IndexedDB is unavailable.'))
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest
    try {
      request = factory.open(name, DATABASE_VERSION)
    } catch (error) {
      reject(error)
      return
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (db.objectStoreNames.contains(STORE)) return
      const store = db.createObjectStore(STORE, { keyPath: 'key' })
      store.createIndex(SAVED_AT_INDEX, 'savedAt')
      store.createIndex(DOCUMENT_INDEX, ['artifactId', 'fingerprint'])
    }
    request.onsuccess = () => {
      const db = request.result
      // A test deleting the database must not be blocked by this connection.
      db.onversionchange = () => db.close()
      resolve(db)
    }
    request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened.'))
    request.onblocked = () => reject(new Error('IndexedDB open was blocked.'))
  })
}

function settlement(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'))
  })
}

function resultOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'))
  })
}

function entryOf(value: unknown): ParsedTranslationEntry | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const record = value as Partial<ParsedTranslationEntry>
  if (
    typeof record.key !== 'string' ||
    typeof record.artifactId !== 'string' ||
    typeof record.fingerprint !== 'string' ||
    typeof record.target !== 'string' ||
    (record.engine !== 'browser' && record.engine !== 'model') ||
    (record.revision !== undefined &&
      (typeof record.revision !== 'string' ||
        !PARSED_TRANSLATION_REVISION.test(record.revision))) ||
    typeof record.text !== 'string' ||
    record.text === '' ||
    typeof record.savedAt !== 'number'
  )
    return undefined
  const segments = record.segments
  if (
    segments !== undefined &&
    (!Array.isArray(segments) ||
      segments.some(
        (segment) =>
          typeof segment !== 'object' ||
          segment === null ||
          typeof segment.source !== 'string' ||
          typeof segment.translated !== 'string',
      ))
  )
    return undefined
  return record as ParsedTranslationEntry
}

/**
 * One IndexedDB-backed persistence. The connection opens lazily and is shared
 * for the lifetime of the returned object; a failed open is retried by the
 * next call.
 * @param options - an explicit factory/name for specs, or the browser defaults.
 * @returns the persistence surface the storage module consumes.
 */
export function createIndexedDbPersistence(
  options: { readonly factory?: IDBFactory; readonly databaseName?: string } = {},
): ParsedTranslationPersistence {
  const factory = factoryOf(options.factory)
  const name = options.databaseName ?? DATABASE_NAME
  let opening: Promise<IDBDatabase> | undefined
  const database = (): Promise<IDBDatabase> => {
    if (opening === undefined)
      opening = openDatabase(factory, name).catch((error: unknown) => {
        opening = undefined
        throw error
      })
    return opening
  }

  return {
    async load(key) {
      if (factory === undefined) return undefined
      const db = await database()
      const tx = db.transaction(STORE, 'readonly')
      const record = resultOf(tx.objectStore(STORE).get(key))
      const [value] = await Promise.all([record, settlement(tx)])
      return entryOf(value)
    },
    async list(artifactId, fingerprint) {
      if (factory === undefined) return []
      const db = await database()
      const tx = db.transaction(STORE, 'readonly')
      const records = resultOf(
        tx.objectStore(STORE).index(DOCUMENT_INDEX).getAll([artifactId, fingerprint]),
      )
      const [values] = await Promise.all([records, settlement(tx)])
      return values.flatMap((value) => {
        const entry = entryOf(value)
        return entry === undefined ? [] : [entry]
      })
    },
    async save(entry) {
      const db = await database()
      const tx = db.transaction(STORE, 'readwrite')
      const done = settlement(tx)
      const store = tx.objectStore(STORE)
      store.put(entry)
      const cursor = store.index(SAVED_AT_INDEX).openCursor(undefined, 'prev')
      let seen = 0
      cursor.onsuccess = () => {
        const current = cursor.result
        if (current === null) return
        seen += 1
        if (seen > MAX_PARSED_TRANSLATION_ENTRIES) current.delete()
        current.continue()
      }
      await done
    },
    async remove(artifactId, fingerprint) {
      const db = await database()
      const tx = db.transaction(STORE, 'readwrite')
      const done = settlement(tx)
      const cursor = tx
        .objectStore(STORE)
        .index(DOCUMENT_INDEX)
        .openCursor([artifactId, fingerprint])
      cursor.onsuccess = () => {
        const current = cursor.result
        if (current === null) return
        current.delete()
        current.continue()
      }
      await done
    },
    async removeOldest(count) {
      if (count <= 0) return
      const db = await database()
      const tx = db.transaction(STORE, 'readwrite')
      const done = settlement(tx)
      const cursor = tx.objectStore(STORE).index(SAVED_AT_INDEX).openCursor(undefined, 'next')
      let removed = 0
      cursor.onsuccess = () => {
        const current = cursor.result
        if (current === null || removed >= count) return
        removed += 1
        current.delete()
        current.continue()
      }
      await done
    },
  }
}
