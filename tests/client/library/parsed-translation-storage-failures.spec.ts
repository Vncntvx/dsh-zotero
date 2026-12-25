/** Classifies failed translation reads. */
import { afterEach, expect, it, vi } from 'vitest'
import {
  loadLatestParsedTranslation,
  loadParsedTranslation,
} from '../../../src/client/components/library/parsed-translation-storage.ts'
import { createIndexedDbPersistence } from '../../../src/client/components/library/parsed-translation-indexeddb.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('classifies an unreadable store as unavailable instead of a cache miss', async () => {
  const store = {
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
    await loadParsedTranslation(
      { artifactId: 'paper', fingerprint: 'version', target: 'en' },
      createIndexedDbPersistence(),
    ),
  ).toEqual({ kind: 'missing' })
})
