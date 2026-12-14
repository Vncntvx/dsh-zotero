/**
 * Validates and stores completed parsed-document translations by artifact,
 * fingerprint, and target language. Reports whether each result was saved or
 * remains in memory, and classifies each read as missing, saved, invalid, or
 * unavailable.
 */

import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import {
  createIndexedDbPersistence,
  type ParsedTranslationEngine,
  type ParsedTranslationEntry,
  type ParsedTranslationPersistence,
  type ParsedTranslationSegment,
} from './parsed-translation-indexeddb.ts'

/** The legacy localStorage prefix, cleared once on first use. */
const LEGACY_PREFIX = 'dsh-zotero:parsed-translation:v1:'
const MAX_TEXT_CHARS = 3_000_000

/** One source/translation pair persisted with the document result. */
type SavedParsedTranslationSegment = ParsedTranslationSegment

/** One persisted full-document translation, validated against its request. */
export type SavedParsedTranslation = Omit<ParsedTranslationEntry, 'key' | 'fingerprint'> & {
  readonly fingerprint?: string
}

/** Outcome of saving a translation; callers report persistence failures. */
export type ParsedTranslationPersistenceResult = 'saved' | 'too-large' | 'quota' | 'unavailable'

/**
 * Outcome of reading a saved translation. `invalid` marks a record that does
 * not match the requested identity; `unavailable` marks an unreadable store.
 */
export type ParsedTranslationLoadResult =
  | { readonly kind: 'missing' }
  | { readonly kind: 'saved'; readonly translation: SavedParsedTranslation }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'unavailable' }

let defaultPersistence: ParsedTranslationPersistence | undefined
let legacyCleared = false

function persistenceOf(explicit?: ParsedTranslationPersistence): ParsedTranslationPersistence {
  if (explicit !== undefined) return explicit
  defaultPersistence ??= createIndexedDbPersistence()
  return defaultPersistence
}

/** A browser without IndexedDB has no saved translation; an unreadable store is unavailable. */
function storeAbsent(persistence: ParsedTranslationPersistence | undefined): boolean {
  if (persistence !== undefined) return false
  try {
    return globalThis.indexedDB === undefined
  } catch {
    return true
  }
}

/**
 * Clear legacy translation keys from localStorage on first use. The flag is
 * set after every key is removed, so a failed cleanup is retried and reported
 * through the caller's classified result. Removing the keys again is a no-op.
 */
function clearLegacyTranslations(): void {
  if (legacyCleared) return
  const storage = globalThis.localStorage as Storage | undefined
  if (storage === undefined) {
    legacyCleared = true
    return
  }
  const keys: string[] = []
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index)
    if (key !== null && key.startsWith(LEGACY_PREFIX)) keys.push(key)
  }
  for (const key of keys) storage.removeItem(key)
  legacyCleared = true
}

function storageKey(
  artifactId: string,
  fingerprint: string | undefined,
  target: string,
  revision: string,
): string {
  return [artifactId, fingerprint ?? '', target, revision].map(encodeURIComponent).join(':')
}

function entryOf(translation: {
  readonly artifactId: string
  readonly fingerprint?: string
  readonly target: string
  readonly engine: ParsedTranslationEngine
  readonly revision?: string
  readonly text: string
  readonly segments?: readonly SavedParsedTranslationSegment[]
}): ParsedTranslationEntry {
  const revision = translation.revision ?? randomUUID()
  return {
    key: storageKey(translation.artifactId, translation.fingerprint, translation.target, revision),
    artifactId: translation.artifactId,
    fingerprint: translation.fingerprint ?? '',
    target: translation.target,
    engine: translation.engine,
    revision,
    text: translation.text,
    ...(translation.segments === undefined ? {} : { segments: translation.segments }),
    savedAt: Date.now(),
  }
}

function savedOf(entry: ParsedTranslationEntry): SavedParsedTranslation {
  const { key: _key, fingerprint, ...rest } = entry
  return fingerprint === '' ? rest : { ...rest, fingerprint }
}

/** A stored record belongs to the request only when every identity field matches. */
function belongsTo(
  entry: ParsedTranslationEntry,
  input: {
    readonly artifactId: string
    readonly fingerprint?: string
    readonly target: string
    readonly revision?: string
  },
): boolean {
  return (
    entry.artifactId === input.artifactId &&
    entry.fingerprint === (input.fingerprint ?? '') &&
    entry.target === input.target &&
    (input.revision === undefined || entry.revision === input.revision)
  )
}

function isQuotaError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'QuotaExceededError'
  )
}

/**
 * Read a saved translation for this exact document version and target.
 * @param input - artifact identity and target language.
 * @param persistence - the store, injectable for tests.
 * @returns the saved translation, or the classified reason none can be shown.
 */
export async function loadParsedTranslation(
  input: {
    readonly artifactId: string
    readonly fingerprint?: string
    readonly target: string
    readonly revision?: string
  },
  persistence?: ParsedTranslationPersistence,
): Promise<ParsedTranslationLoadResult> {
  const store = persistenceOf(persistence)
  try {
    clearLegacyTranslations()
    if (storeAbsent(persistence)) return { kind: 'missing' }
    const entry = input.revision
      ? await store.load(
          storageKey(input.artifactId, input.fingerprint, input.target, input.revision),
        )
      : (await store.list(input.artifactId, input.fingerprint ?? ''))
          .filter((candidate) => candidate.target === input.target)
          .sort((left, right) => right.savedAt - left.savedAt)[0]
    if (entry === undefined) return { kind: 'missing' }
    return belongsTo(entry, input)
      ? { kind: 'saved', translation: savedOf(entry) }
      : { kind: 'invalid' }
  } catch {
    return { kind: 'unavailable' }
  }
}

/**
 * Read the most recent saved translation for one document version, regardless
 * of target. Reopening a tab restores the last result the reader chose.
 * @param input - artifact identity.
 * @param persistence - the store, injectable for tests.
 * @returns the newest saved translation, or the classified reason none can be shown.
 */
export async function loadLatestParsedTranslation(
  input: { readonly artifactId: string; readonly fingerprint?: string },
  persistence?: ParsedTranslationPersistence,
): Promise<ParsedTranslationLoadResult> {
  const store = persistenceOf(persistence)
  try {
    clearLegacyTranslations()
    if (storeAbsent(persistence)) return { kind: 'missing' }
    const entries = await store.list(input.artifactId, input.fingerprint ?? '')
    if (entries.length === 0) return { kind: 'missing' }
    let latest: ParsedTranslationEntry | undefined
    for (const entry of entries) {
      if (entry.artifactId !== input.artifactId || entry.fingerprint !== (input.fingerprint ?? ''))
        continue
      if (latest === undefined || entry.savedAt > latest.savedAt) latest = entry
    }
    return latest === undefined
      ? { kind: 'invalid' }
      : { kind: 'saved', translation: savedOf(latest) }
  } catch {
    return { kind: 'unavailable' }
  }
}

/**
 * Persist one complete translation. The adapter keeps the newest six across
 * all documents; a quota failure deletes the oldest record and retries once.
 * @param translation - the complete translated Markdown and its identity.
 * @param persistence - the store, injectable for tests.
 * @returns whether the record is durable, and why not when it is not.
 */
export async function saveParsedTranslation(
  translation: {
    readonly artifactId: string
    readonly fingerprint?: string
    readonly target: string
    readonly engine: ParsedTranslationEngine
    readonly revision?: string
    readonly text: string
    readonly segments?: readonly SavedParsedTranslationSegment[]
  },
  persistence?: ParsedTranslationPersistence,
): Promise<ParsedTranslationPersistenceResult> {
  if (translation.text.length > MAX_TEXT_CHARS) return 'too-large'
  const store = persistenceOf(persistence)
  const entry = entryOf(translation)
  try {
    // A failed legacy sweep invalidates this save; report `unavailable` below.
    clearLegacyTranslations()
    await store.save(entry)
    return 'saved'
  } catch (error) {
    if (!isQuotaError(error)) return 'unavailable'
    try {
      await store.removeOldest(1)
      await store.save(entry)
      return 'saved'
    } catch (retry) {
      return isQuotaError(retry) ? 'quota' : 'unavailable'
    }
  }
}

/** Clear the local full-document translations for one parsed artifact version. */
export async function clearParsedTranslation(
  input: {
    readonly artifactId: string
    readonly fingerprint?: string
  },
  persistence?: ParsedTranslationPersistence,
): Promise<void> {
  clearLegacyTranslations()
  const store = persistenceOf(persistence)
  try {
    await store.remove(input.artifactId, input.fingerprint ?? '')
  } catch {
    // Clearing a cache is best effort once the legacy sweep has run.
  }
}
