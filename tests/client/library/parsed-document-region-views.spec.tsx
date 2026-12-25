// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import {
  clearParsedTranslation,
  saveParsedTranslation,
} from '../../../src/client/components/library/parsed-translation-storage.ts'
import { createIndexedDbPersistence } from '../../../src/client/components/library/parsed-translation-indexeddb.ts'
import { mockT } from '../helpers/mock-translate.ts'
import { documentRead, METADATA, parsedRuntime, REF } from './support/parsed-document.tsx'

const owned: Awaited<ReturnType<typeof parsedRuntime>>[] = []
afterEach(async () => {
  cleanup()
  for (const runtime of owned.splice(0)) await runtime.dispose()
  await clearParsedTranslation(
    {
      artifactId: METADATA.artifactId,
      fingerprint: METADATA.fingerprint,
    },
    createIndexedDbPersistence(),
  )
})

it('preserves a cited region across view changes and highlights the caption on return', async () => {
  const caption = 'Reaction time by condition'
  const box = [100, 200, 300, 400] as const
  await saveParsedTranslation(
    {
      artifactId: METADATA.artifactId,
      fingerprint: METADATA.fingerprint,
      target: 'en',
      engine: 'model',
      text: 'Saved caption translation',
    },
    createIndexedDbPersistence(),
  )
  const runtime = await parsedRuntime(
    documentRead(caption, {
      sourceRef: REF,
      locations: [{ pageIndex: 1, kind: 'image', label: caption, box }],
    }),
  )
  owned.push(runtime)
  const view = runtime.mount({
    passage: {
      region: { pageIndex: 1, box },
      fingerprint: METADATA.fingerprint,
      attachmentRef: REF,
    },
  })
  const translation = await screen.findByRole('tab', { name: mockT('parsedViewTranslation') })
  const original = screen.getByRole('tab', { name: mockT('parsedViewOriginal') })
  expect(original.getAttribute('aria-selected')).toBe('true')
  await waitFor(() =>
    expect(view.container.querySelector('p[data-parsed-passage]')?.textContent).toBe(caption),
  )
  fireEvent.click(translation)
  await waitFor(() =>
    expect(runtime.notify).toHaveBeenCalledWith(mockT('parsedRegionFound'), 'success'),
  )
  expect(view.container.querySelector('[data-parsed-passage]')).toBeNull()
  fireEvent.click(original)
  await waitFor(() =>
    expect(view.container.querySelector('p[data-parsed-passage]')?.textContent).toBe(caption),
  )
})
