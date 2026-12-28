import { expect, it } from 'vitest'
import { readerAddress } from '../../../src/client/reader/address.ts'
import { readerEn, readerZh } from '../../../src/client/reader/locales.ts'
import { deferred } from '../../helpers/sync.ts'
import { itemRef, NOTE_KEY } from '../../helpers/server/keys.ts'
import { ATTACHMENT, REF, SESSION, SIGNAL, loadPdf, runtime, register } from './support/register.ts'

it('re-resolves the exact historical attachment before opening with the cited fingerprint', async () => {
  const reader = register()
  const { openCitation } = reader.citations
  const fingerprint = `sha256:${'a'.repeat(64)}`
  const position = { pageIndex: 1, rects: [] }
  const citation = { attachmentRef: REF, title: ATTACHMENT.title, fingerprint, position }
  await expect(openCitation(SESSION, citation, SIGNAL)).resolves.toBe(true)
  expect(reader.zotero.resolveAttachment).toHaveBeenCalledExactlyOnceWith(REF)
  expect(reader.openResourceIn).toHaveBeenCalledExactlyOnceWith(
    SESSION,
    readerAddress(SESSION, REF),
    {
      destination: 'sidebar',
      params: { title: ATTACHMENT.title, expectedFingerprint: fingerprint, position },
    },
  )
  reader.zotero.resolveAttachment.mockResolvedValueOnce({
    ok: true,
    value: { ...ATTACHMENT, ref: REF.replace('instance-a', 'instance-b') },
  })
  await expect(openCitation(SESSION, citation, SIGNAL)).resolves.toBe(false)
  expect(reader.openResourceIn).toHaveBeenCalledOnce()
  reader.dispose()
})

it('only claims a local PDF after the Reader is served and both chunks are available', async () => {
  const disabled = register(false)
  await expect(disabled.open(SESSION, ATTACHMENT, 'sidebar', SIGNAL)).resolves.toBe(false)
  const enabled = register()
  expect(enabled.registerLocale).toHaveBeenCalledExactlyOnceWith(
    'zoteroReaderShell',
    expect.anything(),
  )
  const position = { pageIndex: 1, rects: [{ x: 2, y: 6, width: 9, height: 10 }] }
  await expect(
    enabled.open(SESSION, ATTACHMENT, 'sidebar', SIGNAL, { evidence: position }),
  ).resolves.toBe(true)
  expect(enabled.registerLocale).toHaveBeenLastCalledWith('zoteroReader', {
    en: readerEn,
    zh: readerZh,
  })
  expect(enabled.openResourceIn).toHaveBeenCalledExactlyOnceWith(
    SESSION,
    readerAddress(SESSION, REF),
    {
      destination: 'sidebar',
      params: { title: ATTACHMENT.title, position },
    },
  )

  enabled.dispose()
  expect(enabled.closeSlot).toHaveBeenCalledTimes(3)
  expect(enabled.closeTab).toHaveBeenCalledTimes(1)
  expect(enabled.closeLocale).toHaveBeenCalledTimes(2)
  await expect(enabled.open(SESSION, ATTACHMENT, 'sidebar', SIGNAL)).resolves.toBe(false)
})

it('opens a note without loading the PDF worker and stops opening after revocation', async () => {
  const reader = register()
  const ref = `${itemRef(NOTE_KEY)}?server=instance-a`
  const title = 'Field notes'
  await expect(reader.openNote(SESSION, REF, title, SIGNAL)).resolves.toBe(false)
  await expect(reader.openNote(SESSION, ref, title, SIGNAL)).resolves.toBe(true)
  expect(reader.openResourceIn).toHaveBeenCalledExactlyOnceWith(
    SESSION,
    readerAddress(SESSION, ref, 'note'),
    { destination: 'sidebar', params: { title } },
  )
  expect(loadPdf).not.toHaveBeenCalled()
  expect(reader.zotero.resolveAttachment).not.toHaveBeenCalled()
  reader.readAccess.mockReturnValue(false)
  await expect(reader.openNote(SESSION, ref, title, SIGNAL)).resolves.toBe(false)
  reader.dispose()
})

it('reads only a complete, local raster attachment belonging to the selected note', async () => {
  const reader = register()
  const note = `${itemRef(NOTE_KEY)}?server=instance-a`
  const image = {
    ...ATTACHMENT,
    parentRef: note,
    contentType: 'image/png',
    path: '/tests/image.png',
  }
  const resolve = reader.zotero.resolveAttachment
  const read = () => reader.face?.readNoteImage?.(SESSION, note, REF, SIGNAL)
  for (const value of [
    { ...image, ref: REF.replace('instance-a', 'instance-b') },
    { ...image, parentRef: itemRef(NOTE_KEY) },
    { ...image, kind: 'url', url: 'https://example.com/image.png' },
    { ...image, contentType: 'image/svg+xml' },
  ]) {
    resolve.mockResolvedValueOnce({ ok: true, value })
    await expect(read()).rejects.toThrow('unavailable')
  }
  expect(reader.readBytes).not.toHaveBeenCalled()
  resolve.mockResolvedValue({ ok: true, value: image })
  reader.readBytes.mockResolvedValueOnce({ ok: true, value: { offset: 0, eof: false } })
  await expect(read()).rejects.toThrow('unavailable')
  await expect(read()).resolves.toMatchObject({ type: 'image/png', size: 3 })
  expect(reader.readBytes).toHaveBeenLastCalledWith(
    SESSION,
    { path: image.path },
    { range: { length: 2 * 1024 * 1024 } },
    SIGNAL,
  )
  reader.dispose()
  await expect(read()).rejects.toThrow('unavailable')
  expect(reader.readBytes).toHaveBeenCalledTimes(2)
})

it('opens a local snapshot and reads the whole attachment', async () => {
  const reader = register()
  const snapshot = { ...ATTACHMENT, path: '/tests/snapshot.html', contentType: 'text/html' }
  reader.zotero.resolveAttachment.mockResolvedValue({ ok: true, value: snapshot })
  await expect(reader.open(SESSION, snapshot, 'sidebar', SIGNAL)).resolves.toBe(true)
  expect(loadPdf).not.toHaveBeenCalled()
  expect(reader.openResourceIn).toHaveBeenCalledExactlyOnceWith(
    SESSION,
    readerAddress(SESSION, REF, 'text'),
    { destination: 'sidebar', params: { title: ATTACHMENT.title } },
  )
  await expect(reader.face?.readTextAttachment(SESSION, REF, SIGNAL)).resolves.toMatchObject({
    format: 'html',
    data: reader.bytes,
    eof: true,
  })
  expect(reader.readBytes).toHaveBeenCalledExactlyOnceWith(
    SESSION,
    { path: snapshot.path },
    {},
    SIGNAL,
  )
  reader.zotero.resolveAttachment.mockResolvedValue({
    ok: true,
    value: { ...snapshot, ref: REF.replace('instance-a', 'instance-b') },
  })
  await expect(reader.face?.readTextAttachment(SESSION, REF, SIGNAL)).rejects.toThrow()
  expect(reader.readBytes).toHaveBeenCalledOnce()
  reader.dispose()
})

it('revokes the recent visits snapshot when reading state is disabled', () => {
  const reader = register()
  reader.config.set({
    value: {
      historyLimit: 3,
      persistReadingState: true,
      defaultFitMode: 'width',
      defaultPanel: 'none',
      annotationColor: '#ffd400',
      captureScale: 2,
      defaultTranslationTarget: 'auto',
      translationEngine: 'browser',
      translationConcurrency: 4,
      captureWatermark: false,
    },
  })
  const visit = {
    attachmentRef: REF,
    fingerprint: 'copy-1',
    format: 'pdf',
    pageIndex: 0,
    pageOffset: 0,
    fitMode: 'width',
    zoom: 1,
    rotation: 0,
    panels: { outline: false, info: false },
    readingSeconds: 0,
    lastVisitedAt: 1000,
  } as const
  reader.face?.history.save(visit)
  expect(reader.visits.getSnapshot()).toEqual([visit])
  reader.config.set({
    value: {
      historyLimit: 3,
      persistReadingState: false,
      defaultFitMode: 'width',
      defaultPanel: 'none',
      annotationColor: '#ffd400',
      captureScale: 2,
      defaultTranslationTarget: 'auto',
      translationEngine: 'browser',
      translationConcurrency: 4,
      captureWatermark: false,
    },
  })
  expect(reader.visits.getSnapshot()).toEqual([])
  reader.dispose()
})

it('publishes live translation preferences to an open Reader tab', () => {
  const reader = register()
  expect(reader.face?.hooks.translationPreferences.getSnapshot()).toEqual({
    target: 'auto',
    engine: 'browser',
  })
  expect(reader.face?.defaultCaptureWatermark?.()).toBe(false)
  reader.config.set({
    value: {
      historyLimit: 3,
      persistReadingState: true,
      defaultFitMode: 'width',
      defaultPanel: 'none',
      annotationColor: '#ffd400',
      captureScale: 2,
      defaultTranslationTarget: 'fr',
      translationEngine: 'model',
      translationProvider: 'deepseek',
      translationModel: 'deepseek-chat',
      translationConcurrency: 4,
      captureWatermark: true,
    },
  })
  expect(reader.face?.hooks.translationPreferences.getSnapshot()).toEqual({
    target: 'fr',
    engine: 'model',
    route: { provider: 'deepseek', model: 'deepseek-chat' },
  })
  expect(reader.face?.defaultCaptureWatermark?.()).toBe(true)
  reader.dispose()
})

it('leaves the native preview to the caller when chunk loading fails or access is denied', async () => {
  const reader = register()
  reader.readAccess.mockReturnValue(false)
  await expect(reader.open(SESSION, ATTACHMENT, 'sidebar', SIGNAL)).resolves.toBe(false)
  expect(loadPdf).not.toHaveBeenCalled()

  reader.readAccess.mockReturnValue(true)
  loadPdf.mockRejectedValue(new Error('PDF chunk unavailable'))
  await expect(reader.open(SESSION, ATTACHMENT, 'sidebar', SIGNAL)).resolves.toBe(false)
  expect(reader.openResourceIn).not.toHaveBeenCalled()
  reader.dispose()
})

it('cannot open a tab after Reader unmounts while chunks are loading', async () => {
  const reader = register()
  const pending = deferred<typeof runtime>()
  loadPdf.mockReturnValue(pending.promise)
  const opening = reader.open(SESSION, ATTACHMENT, 'sidebar', SIGNAL)
  reader.dispose()
  pending.resolve(runtime)

  await expect(opening).resolves.toBe(false)
  expect(reader.openResourceIn).not.toHaveBeenCalled()
})

it('rechecks workspace file access before opening a tab after the Reader chunks load', async () => {
  const reader = register()
  const pending = deferred<typeof runtime>()
  loadPdf.mockReturnValue(pending.promise)
  const opening = reader.open(SESSION, ATTACHMENT, 'sidebar', SIGNAL)
  reader.readAccess.mockReturnValue(false)
  pending.resolve(runtime)

  await expect(opening).resolves.toBe(false)
  expect(reader.openResourceIn).not.toHaveBeenCalled()
  reader.dispose()
})
