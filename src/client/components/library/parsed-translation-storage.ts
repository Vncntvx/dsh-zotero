/**
 * Stores completed Markdown translations by parsed artifact, fingerprint,
 * and target language for reuse when the document is reopened.
 * @module dsh-zotero/client/components/library/parsed-translation-storage
 */
const PREFIX = 'dsh-zotero:parsed-translation:v1:'
const MAX_ENTRIES = 6
const MAX_TEXT_CHARS = 3_000_000

type TranslationEngine = 'browser' | 'model'

/** One source/translation pair persisted with the document result. */
export interface SavedParsedTranslationSegment {
  readonly source: string
  readonly translated: string
}

/** One persisted full-document translation. */
export interface SavedParsedTranslation {
  readonly artifactId: string
  readonly fingerprint?: string
  readonly target: string
  readonly engine: TranslationEngine
  readonly text: string
  readonly segments?: readonly SavedParsedTranslationSegment[]
  readonly savedAt: number
}

/** The storage surface the browser offers, injectable for tests. */
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

function localStore(storage?: StorageLike): StorageLike | undefined {
  if (storage !== undefined) return storage
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

function storageKey(artifactId: string, fingerprint: string | undefined, target: string): string {
  return `${PREFIX}${encodeURIComponent(artifactId)}:${encodeURIComponent(fingerprint ?? '')}:${encodeURIComponent(target)}`
}

function documentPrefix(artifactId: string, fingerprint: string | undefined): string {
  return `${PREFIX}${encodeURIComponent(artifactId)}:${encodeURIComponent(fingerprint ?? '')}:`
}

function readRecord(value: string | null): SavedParsedTranslation | undefined {
  if (value === null) return undefined
  try {
    const record = JSON.parse(value) as Partial<SavedParsedTranslation>
    if (
      typeof record.artifactId !== 'string' ||
      typeof record.text !== 'string' ||
      record.text === '' ||
      typeof record.target !== 'string' ||
      (record.engine !== 'browser' && record.engine !== 'model') ||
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
    return record as SavedParsedTranslation
  } catch {
    return undefined
  }
}

function prune(storage: StorageLike): void {
  const entries: { key: string; savedAt: number }[] = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (key === null || !key.startsWith(PREFIX)) continue
    const record = readRecord(storage.getItem(key))
    if (record === undefined) {
      storage.removeItem(key)
      continue
    }
    entries.push({ key, savedAt: record.savedAt })
  }
  entries.sort((a, b) => a.savedAt - b.savedAt)
  for (const entry of entries.slice(0, Math.max(0, entries.length - MAX_ENTRIES)))
    storage.removeItem(entry.key)
}

/**
 * Read a saved translation for this exact document version and target.
 * @param input - artifact identity and target language.
 * @param storage - browser storage, injectable for tests.
 * @returns the saved translation, or nothing when none exists.
 */
export function loadParsedTranslation(
  input: {
    readonly artifactId: string
    readonly fingerprint?: string
    readonly target: string
  },
  storage?: StorageLike,
): SavedParsedTranslation | undefined {
  const store = localStore(storage)
  if (store === undefined) return undefined
  try {
    const record = readRecord(
      store.getItem(storageKey(input.artifactId, input.fingerprint, input.target)),
    )
    if (
      record === undefined ||
      record.artifactId !== input.artifactId ||
      record.fingerprint !== input.fingerprint ||
      record.target !== input.target
    )
      return undefined
    return record
  } catch {
    return undefined
  }
}

/**
 * Read the most recent saved translation for one document version, regardless
 * of target. Reopening a tab restores the last result the reader chose.
 * @param input - artifact identity.
 * @param storage - browser storage, injectable for tests.
 * @returns the newest saved translation, or nothing when none exists.
 */
export function loadLatestParsedTranslation(
  input: { readonly artifactId: string; readonly fingerprint?: string },
  storage?: StorageLike,
): SavedParsedTranslation | undefined {
  const store = localStore(storage)
  if (store === undefined) return undefined
  try {
    const prefix = documentPrefix(input.artifactId, input.fingerprint)
    let latest: SavedParsedTranslation | undefined
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index)
      if (key === null || !key.startsWith(prefix)) continue
      const record = readRecord(store.getItem(key))
      if (
        record === undefined ||
        record.artifactId !== input.artifactId ||
        record.fingerprint !== input.fingerprint
      )
        continue
      if (latest === undefined || record.savedAt > latest.savedAt) latest = record
    }
    return latest
  } catch {
    return undefined
  }
}

/**
 * Persist one complete translation, pruning older entries and retrying once
 * after a storage error.
 * @param translation - the complete translated Markdown and its identity.
 * @param storage - browser storage, injectable for tests.
 */
export function saveParsedTranslation(
  translation: {
    readonly artifactId: string
    readonly fingerprint?: string
    readonly target: string
    readonly engine: TranslationEngine
    readonly text: string
    readonly segments?: readonly SavedParsedTranslationSegment[]
  },
  storage?: StorageLike,
): void {
  const store = localStore(storage)
  if (store === undefined || translation.text.length > MAX_TEXT_CHARS) return
  const key = storageKey(translation.artifactId, translation.fingerprint, translation.target)
  const value = JSON.stringify({
    artifactId: translation.artifactId,
    ...(translation.fingerprint === undefined ? {} : { fingerprint: translation.fingerprint }),
    target: translation.target,
    engine: translation.engine,
    text: translation.text,
    ...(translation.segments === undefined ? {} : { segments: translation.segments }),
    savedAt: Date.now(),
  } satisfies SavedParsedTranslation)
  try {
    store.setItem(key, value)
    prune(store)
  } catch {
    try {
      prune(store)
      store.setItem(key, value)
      prune(store)
    } catch {
      // Keep local caching best-effort when browser storage is unavailable.
    }
  }
}

/** Clear the local full-document translation for one parsed artifact version. */
export function clearParsedTranslation(
  input: {
    readonly artifactId: string
    readonly fingerprint?: string
  },
  storage?: StorageLike,
): void {
  const store = localStore(storage)
  if (store === undefined) return
  try {
    const prefix = documentPrefix(input.artifactId, input.fingerprint)
    const keys: string[] = []
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index)
      if (key !== null && key.startsWith(prefix)) keys.push(key)
    }
    for (const key of keys) store.removeItem(key)
  } catch {
    // Clearing a cache is best effort.
  }
}
