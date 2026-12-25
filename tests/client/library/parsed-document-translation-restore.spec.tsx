// @vitest-environment jsdom
/** Reports unreadable saved translations; cache misses leave the document unchanged. */
import 'fake-indexeddb/auto'
import { cleanup, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  clearParsedTranslation,
  loadParsedTranslation,
  saveParsedTranslation,
} from '../../../src/client/components/library/parsed-translation-storage.ts'
import { createIndexedDbPersistence } from '../../../src/client/components/library/parsed-translation-indexeddb.ts'
import { mockT } from '../helpers/mock-translate.ts'
import { documentRead, METADATA, parsedRuntime } from './support/parsed-document.tsx'

const owned: Awaited<ReturnType<typeof parsedRuntime>>[] = []
afterEach(async () => {
  cleanup()
  for (const runtime of owned.splice(0)) await runtime.dispose()
  window.localStorage.clear()
  await clearParsedTranslation(
    {
      artifactId: METADATA.artifactId,
      fingerprint: METADATA.fingerprint,
    },
    createIndexedDbPersistence(),
  )
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const DATABASE = 'dsh-zotero-parsed-translation'

/** Rewrite one stored record in place, keeping its key, to model a corrupt save. */
async function patchStoredTranslation(
  artifactId: string,
  fingerprint: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const persistence = createIndexedDbPersistence({ factory: indexedDB, databaseName: DATABASE })
  const [entry] = await persistence.list(artifactId, fingerprint)
  if (entry === undefined) throw new Error('expected a saved translation')
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(DATABASE)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('translations', 'readwrite')
      tx.objectStore('translations').put({ ...entry, ...patch })
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => reject(tx.error ?? new Error('write failed'))
    }
    open.onerror = () => reject(open.error ?? new Error('open failed'))
  })
}

it('reports a stored translation it cannot read and keeps the original document', async () => {
  const artifact = { artifactId: METADATA.artifactId, fingerprint: METADATA.fingerprint }
  const revision = '647c80f9-9edd-4edc-a428-087a931a0612'
  await saveParsedTranslation(
    {
      ...artifact,
      target: 'en',
      engine: 'model',
      revision,
      text: 'Cited words.',
    },
    createIndexedDbPersistence(),
  )
  // The record answers the requested key but names another target, so it does
  // not match the citation.
  await patchStoredTranslation(artifact.artifactId, artifact.fingerprint, { target: 'zh' })
  const runtime = await parsedRuntime(documentRead('Source text.'))
  owned.push(runtime)
  runtime.mount({
    passage: {
      attachmentRef: METADATA.sourceRef,
      fingerprint: METADATA.fingerprint,
      textRange: { start: 0, end: 11 },
      textPrefix: 'Cited words',
      textLane: { kind: 'translation', target: 'en', engine: 'model', revision },
    },
  })
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toBe(mockT('parsedTranslationRestoreFailed'))
  expect(screen.queryByText('Cited words.')).toBeNull()
  expect(screen.getByText('Source text.')).toBeTruthy()
  // The unreadable record stays in place.
  expect(
    await loadParsedTranslation(
      { ...artifact, target: 'en', revision },
      createIndexedDbPersistence(),
    ),
  ).toEqual({
    kind: 'invalid',
  })
})

it('reports a translation store it cannot read instead of a cache miss', async () => {
  const runtime = await parsedRuntime(documentRead('Source text.'))
  owned.push(runtime)
  vi.spyOn(globalThis.IDBDatabase.prototype, 'transaction').mockImplementation(() => {
    throw new Error('storage blocked')
  })
  runtime.mount()
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toBe(mockT('parsedTranslationRestoreFailed'))
  expect(screen.getByText('Source text.')).toBeTruthy()
})

it('opens the exact translation revision named by the activity instead of the newest save', async () => {
  const artifact = { artifactId: METADATA.artifactId, fingerprint: METADATA.fingerprint }
  const revision = '647c80f9-9edd-4edc-a428-087a931a0612'
  const translation = {
    fingerprint: artifact.fingerprint,
    target: 'en',
    engine: 'model',
    revision,
  } as const
  await saveParsedTranslation(
    { ...artifact, ...translation, text: 'Activity result.' },
    createIndexedDbPersistence(),
  )
  const otherRevision = '9a01060c-4b25-4e9a-a746-0440e55449e2'
  await saveParsedTranslation(
    {
      ...artifact,
      target: 'en',
      engine: 'browser',
      revision: otherRevision,
      text: 'Other result.',
    },
    createIndexedDbPersistence(),
  )
  const runtime = await parsedRuntime(documentRead('Source text.'))
  owned.push(runtime)
  runtime.mount({ translation })
  expect(await screen.findByText('Activity result.')).toBeTruthy()
  expect(screen.queryByText('Other result.')).toBeNull()
  runtime.translationDestination.set({
    sessionId: 'parsed-session',
    artifactId: artifact.artifactId,
    fingerprint: artifact.fingerprint,
    destination: { target: 'en', engine: 'browser', revision: otherRevision },
  })
  expect(await screen.findByText('Other result.')).toBeTruthy()
  expect(screen.queryByText('Activity result.')).toBeNull()
  expect(runtime.translationDestination.getSnapshot()).toBeUndefined()
})
