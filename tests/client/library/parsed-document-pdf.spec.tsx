// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { documentRead, parsedRuntime, METADATA, REF, SESSION } from './support/parsed-document.tsx'
import { parsedArtifactTabAddress } from '../../../src/client/parsed-tab.ts'
import { ParsedDocumentTab } from '../../../src/client/components/library/ParsedDocumentTab.tsx'
import { mockT } from '../helpers/mock-translate.ts'
import { deferred } from '../../helpers/sync.ts'

const owned: Awaited<ReturnType<typeof parsedRuntime>>[] = []
afterEach(async () => {
  cleanup()
  for (const runtime of owned.splice(0)) await runtime.dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Select a parsed block and open the selection menu, which stays mounted. */
async function openSelectionMenu(text: string) {
  fireEvent.pointerDown(document.body)
  const range = document.createRange()
  Object.defineProperties(range, {
    getClientRects: { value: () => [] },
    getBoundingClientRect: { value: () => ({ left: 12, right: 88, bottom: 30 }) },
  })
  vi.spyOn(window.getSelection()!, 'getRangeAt').mockReturnValue(range)
  range.selectNodeContents(await screen.findByText(text))
  const selection = window.getSelection()!
  selection.removeAllRanges()
  selection.addRange(range)
  await act(async () =>
    document.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })),
  )
  await screen.findByRole('menu')
  selection.removeAllRanges()
}

/** Jump from a parsed-text selection to the source PDF. */
async function locateSelection(text: string) {
  await openSelectionMenu(text)
  await act(async () =>
    fireEvent.click(screen.getByRole('menuitem', { name: mockT('parsedLocatePdf') })),
  )
}

it('locates the captured plain text in the exact source attachment from an artifact tab', async () => {
  const runtime = await parsedRuntime(documentRead('**Selected passage**', { sourceRef: REF }))
  owned.push(runtime)
  const locatePdf = vi.fn().mockResolvedValue(true)
  runtime.mount({
    locatePdf,
    address: parsedArtifactTabAddress({ sessionId: SESSION, artifactId: METADATA.artifactId }),
  })
  await locateSelection('Selected passage')
  expect(locatePdf).toHaveBeenCalledExactlyOnceWith(
    SESSION,
    REF,
    {
      quote: 'Selected passage',
      sourceType: 'mineru',
      contentFingerprint: `sha256:${METADATA.fingerprint}`,
    },
    expect.any(AbortSignal),
  )
})

it('marks a unique parsed block and removes it when the navigation fingerprint changes', async () => {
  const runtime = await parsedRuntime(
    documentRead('First block\n\nSelected passage', { sourceRef: REF }),
  )
  owned.push(runtime)
  const passage = {
    quote: 'Selected passage',
    fingerprint: METADATA.fingerprint,
    attachmentRef: REF,
  }
  const view = runtime.mount({ passage })
  await waitFor(() =>
    expect(runtime.notify).toHaveBeenCalledWith(mockT('parsedPassageFound'), 'success'),
  )
  expect(screen.getByText('Selected passage').hasAttribute('data-parsed-passage')).toBe(true)
  view.rerender(
    <ParsedDocumentTab {...runtime.props({ passage: { ...passage, fingerprint: 'stale' } })} />,
  )
  await screen.findByText(mockT('parsedPassageChanged'))
  expect(screen.getByText('Selected passage').hasAttribute('data-parsed-passage')).toBe(false)
})

it('offers no arbitrary target when the parsed passage repeats', async () => {
  const runtime = await parsedRuntime(
    documentRead('Selected passage\n\nSecond Selected passage', { sourceRef: REF }),
  )
  owned.push(runtime)
  const view = runtime.mount({
    passage: { quote: 'Selected passage', fingerprint: METADATA.fingerprint, attachmentRef: REF },
  })
  await screen.findByText(mockT('parsedPassageAmbiguous'))
  expect(view.container.querySelector('[data-parsed-passage]')).toBeNull()
})

it('reopens a cited range across rich markup and drops it if its source text has shifted', async () => {
  const runtime = await parsedRuntime(
    documentRead('Uncited **Selected** passage', { sourceRef: REF }),
  )
  owned.push(runtime)
  const registry = new Map<string, Set<Range>>()
  vi.stubGlobal('CSS', { highlights: registry })
  vi.stubGlobal('Highlight', Set)
  const passage = {
    textRange: { start: 8, end: 24 },
    textPrefix: 'Selected passage',
    fingerprint: METADATA.fingerprint,
    attachmentRef: REF,
  }
  const view = runtime.mount({ passage })
  await waitFor(() =>
    expect(runtime.notify).toHaveBeenCalledWith(mockT('parsedPassageFound'), 'success'),
  )
  const highlights = () => [...(registry.get('zotero-parsed-cited-text') ?? [])]
  expect(highlights().map((range) => range.toString())).toEqual([passage.textPrefix])
  // The fingerprint still matches the cached source. Its rendered offset has moved.
  const shifted = { ...passage, textRange: { start: 7, end: 23 } }
  view.rerender(<ParsedDocumentTab {...runtime.props({ passage: shifted })} />)
  await screen.findByText(mockT('parsedPassageMissing'))
  expect(highlights()).toEqual([])
})

it('matches a textless cited region without listing parse locations in the body', async () => {
  const box = [100, 200, 300, 400] as const
  const runtime = await parsedRuntime(
    documentRead('Cached Markdown', {
      sourceRef: REF,
      locations: [{ pageIndex: 1, kind: 'image', box }],
    }),
  )
  owned.push(runtime)
  const view = runtime.mount({
    passage: {
      region: { pageIndex: 1, box: [110, 220, 290, 390] },
      fingerprint: METADATA.fingerprint,
      attachmentRef: REF,
    },
  })
  await waitFor(() =>
    expect(runtime.notify).toHaveBeenCalledWith(mockT('parsedRegionFound'), 'success'),
  )
  expect(view.container.querySelector('[data-parsed-passage]')).toBeNull()
  expect(view.container.querySelector('details')).toBeNull()
})

it('requires a single region match when the selection spans two parsed entries', async () => {
  const runtime = await parsedRuntime(
    documentRead('Cached Markdown', {
      sourceRef: REF,
      locations: [
        { pageIndex: 1, kind: 'image', box: [100, 200, 300, 400] },
        { pageIndex: 1, kind: 'table', box: [500, 500, 700, 600] },
      ],
    }),
  )
  owned.push(runtime)
  const view = runtime.mount({
    passage: {
      region: { pageIndex: 1, box: [100, 200, 900, 900] },
      fingerprint: METADATA.fingerprint,
      attachmentRef: REF,
    },
  })
  await screen.findByText(mockT('parsedRegionMissing'))
  expect(view.container.querySelector('[data-parsed-passage]')).toBeNull()
})

it('highlights a uniquely matched figure caption for parsed region navigation', async () => {
  const box = [100, 200, 300, 400] as const
  const caption = 'Reaction time by condition'
  const runtime = await parsedRuntime(
    documentRead(`Baseline and control\n\n${caption}`, {
      sourceRef: REF,
      locations: [{ pageIndex: 1, kind: 'image', label: caption, box }],
    }),
  )
  owned.push(runtime)
  const passage = {
    region: { pageIndex: 1, box },
    fingerprint: METADATA.fingerprint,
    attachmentRef: REF,
  }
  const view = runtime.mount({ passage })
  await waitFor(() =>
    expect(runtime.notify).toHaveBeenCalledWith(mockT('parsedRegionFound'), 'success'),
  )
  expect(view.container.querySelector('p[data-parsed-passage]')?.textContent).toBe(caption)
  view.rerender(<ParsedDocumentTab {...runtime.props({})} />)
  expect(view.container.querySelector('p[data-parsed-passage]')).toBeNull()
})

it('reports rejected and failed PDF navigation and clears the message on retry', async () => {
  const runtime = await parsedRuntime(documentRead('Cached Markdown', { sourceRef: REF }))
  owned.push(runtime)
  const locatePdf = vi
    .fn()
    .mockResolvedValueOnce(false)
    .mockRejectedValueOnce(new Error('Source unavailable'))
    .mockResolvedValueOnce(true)
  runtime.mount({ locatePdf })
  await locateSelection('Cached Markdown')
  await screen.findByText(mockT('parsedLocatePdfFailed'))
  await locateSelection('Cached Markdown')
  expect(screen.getByText(mockT('parsedLocatePdfFailed'))).toBeTruthy()
  await locateSelection('Cached Markdown')
  expect(screen.queryByText(mockT('parsedLocatePdfFailed'))).toBeNull()
  expect(locatePdf).toHaveBeenCalledTimes(3)
})

it('keeps only the latest PDF jump and ignores failure from a superseded jump', async () => {
  const runtime = await parsedRuntime(
    documentRead('First passage\n\nSecond passage', { sourceRef: REF }),
  )
  owned.push(runtime)
  const first = deferred<boolean>()
  const locatePdf = vi
    .fn<NonNullable<Parameters<typeof ParsedDocumentTab>[0]['locatePdf']>>()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(true)
  runtime.mount({ locatePdf })
  await locateSelection('First passage')
  await locateSelection('Second passage')

  expect(locatePdf.mock.calls[0]![3].aborted).toBe(true)
  expect(locatePdf.mock.calls[1]![2]).toMatchObject({ quote: 'Second passage' })
  expect(locatePdf.mock.calls[1]![3].aborted).toBe(false)
  await act(async () => first.reject(new Error('Original source lookup failed')))
  expect(screen.queryByText(mockT('parsedLocatePdfFailed'))).toBeNull()
})

it.each(['zotero/resolveAttachment', 'workspaceFiles/readBytes'])(
  'cancels an in-flight PDF jump when %s is revoked',
  async (method) => {
    const runtime = await parsedRuntime(documentRead('Cached Markdown', { sourceRef: REF }))
    owned.push(runtime)
    const answer = deferred<boolean>()
    const locatePdf = vi
      .fn<NonNullable<Parameters<typeof ParsedDocumentTab>[0]['locatePdf']>>()
      .mockReturnValueOnce(answer.promise)
      .mockResolvedValueOnce(true)
    runtime.mount({ locatePdf })
    await locateSelection('Cached Markdown')
    const signal = locatePdf.mock.calls[0]![3]

    act(() => runtime.grant(method).publish(false))
    expect(signal.aborted).toBe(true)
    await openSelectionMenu('Cached Markdown')
    expect(screen.queryByRole('menuitem', { name: mockT('parsedLocatePdf') })).toBeNull()
    await act(async () => answer.resolve(false))
    expect(screen.queryByText(mockT('parsedLocatePdfFailed'))).toBeNull()
    act(() => runtime.grant(method).publish(true))
    await locateSelection('Cached Markdown')
    expect(locatePdf).toHaveBeenCalledTimes(2)
  },
)
