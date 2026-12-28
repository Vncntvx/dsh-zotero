// @vitest-environment jsdom
import { expect, it } from 'vitest'
import type { PdfFile } from '../../../src/client/reader/pdf-file.ts'
import { itemRef, NOTE_KEY } from '../../helpers/server/keys.ts'
import { deferred } from '../../helpers/sync.ts'
import { ATTACHMENT, REF, SESSION, SIGNAL, register } from './support/register.ts'

it('binds workspace bytes to the exact attachment instance and rejects a partial file', async () => {
  const reader = register()
  const face = reader.face!
  await expect(face.resolve(REF, SIGNAL)).resolves.toEqual({
    ref: REF,
    path: ATTACHMENT.path,
    contentType: 'application/pdf',
  })
  await expect(face.read(SESSION, ATTACHMENT.path, SIGNAL)).resolves.toMatchObject({
    length: reader.bytes.length,
    initialData: reader.bytes,
  })
  expect(reader.readBytes).toHaveBeenCalledExactlyOnceWith(
    SESSION,
    { path: ATTACHMENT.path },
    { range: { offset: 0, length: 65536 } },
    SIGNAL,
  )

  reader.zotero.resolveAttachment.mockResolvedValue({
    ok: true,
    value: {
      ...ATTACHMENT,
      ref: REF.replace('instance-a', 'instance-b'),
    },
  })
  await expect(face.resolve(REF, SIGNAL)).rejects.toThrow('unavailable')
  reader.readBytes.mockResolvedValue({
    ok: true,
    value: { ...reader.fileWindow, eof: false },
  })
  await expect(face.read(SESSION, ATTACHMENT.path, SIGNAL)).rejects.toThrow('unavailable')
  reader.dispose()
})

it('pins the host digest to the probed PDF and discards a reply received after revocation', async () => {
  const reader = register()
  const face = reader.face!
  const file = (await face.read(SESSION, ATTACHMENT.path, SIGNAL)) as PdfFile
  const fingerprint = `sha256:${'a'.repeat(64)}`
  reader.zotero.readerPdfDigest.mockResolvedValue({ ok: true, value: fingerprint })
  await expect(file.digest(SIGNAL)).resolves.toBe(fingerprint)
  expect(reader.zotero.readerPdfDigest).toHaveBeenCalledExactlyOnceWith(
    {
      sessionId: SESSION,
      path: ATTACHMENT.path,
      absolutePath: reader.fileWindow.absolutePath,
      version: reader.fileWindow.version,
      length: reader.bytes.length,
    },
    expect.any(AbortSignal),
  )
  const result = deferred<{ ok: true; value: string }>()
  reader.zotero.readerPdfDigest.mockReturnValueOnce(result.promise)
  const pending = file.digest(SIGNAL)
  reader.readAccess.mockReturnValue(false)
  result.resolve({ ok: true, value: fingerprint })
  await expect(pending).rejects.toThrow('unavailable')
  await expect(file.digest(SIGNAL)).rejects.toThrow('unavailable')
  expect(reader.zotero.readerPdfDigest).toHaveBeenCalledTimes(2)
  reader.dispose()
})

it('discards PDF and text bytes that finish after their Reader request is aborted', async () => {
  const reader = register()
  const face = reader.face!
  const pdfController = new AbortController()
  const pdfBytes = deferred<{
    ok: true
    value: { offset: number; eof: boolean; data: Uint8Array<ArrayBuffer> }
  }>()
  reader.readBytes.mockReturnValueOnce(pdfBytes.promise)
  const pdfRead = face.read(SESSION, ATTACHMENT.path, pdfController.signal)
  const pdfReason = new Error('PDF tab closed')
  pdfController.abort(pdfReason)
  pdfBytes.resolve({ ok: true, value: { offset: 0, eof: true, data: reader.bytes } })
  await expect(pdfRead).rejects.toBe(pdfReason)

  const textController = new AbortController()
  const textBytes = deferred<{
    ok: true
    value: { offset: number; eof: boolean; data: Uint8Array<ArrayBuffer> }
  }>()
  reader.readBytes.mockReturnValueOnce(textBytes.promise)
  reader.zotero.resolveAttachment.mockResolvedValueOnce({
    ok: true,
    value: { ...ATTACHMENT, contentType: 'text/plain' },
  })
  const textRead = face.readTextAttachment(SESSION, REF, textController.signal)
  await Promise.resolve()
  expect(reader.readBytes).toHaveBeenCalledTimes(2)
  const textReason = new Error('Text tab closed')
  textController.abort(textReason)
  textBytes.resolve({ ok: true, value: { offset: 0, eof: true, data: reader.bytes } })
  await expect(textRead).rejects.toBe(textReason)
  reader.dispose()
})

it('passes the Reader session and cancellation signal to parent details and note reads', async () => {
  const reader = register()
  const face = reader.face!
  const noteRef = itemRef(NOTE_KEY)
  const details = { ref: itemRef(), title: 'Paper', notes: { items: [{ ref: noteRef }] } }
  const note = { ref: noteRef, title: 'Findings', text: 'The sample was small.' }
  const detailsRequest = { sessionId: SESSION, ref: REF, offset: 0 }
  const noteRequest = { sessionId: SESSION, ref: noteRef }
  reader.zotero.readerDetails.mockResolvedValue({ ok: true, value: details })
  reader.zotero.readerNote.mockResolvedValue({ ok: true, value: note })
  await expect(face.details(detailsRequest, SIGNAL)).resolves.toBe(details)
  await expect(face.readNote(noteRequest, SIGNAL)).resolves.toBe(note)
  expect(reader.zotero.readerDetails).toHaveBeenCalledExactlyOnceWith(detailsRequest, SIGNAL)
  expect(reader.zotero.readerNote).toHaveBeenCalledExactlyOnceWith(noteRequest, SIGNAL)

  const refusal = { code: 'gateway/access-denied', message: 'Session access is required' }
  reader.zotero.readerDetails.mockResolvedValue({ ok: false, error: refusal })
  reader.zotero.readerNote.mockResolvedValue({ ok: false, error: refusal })
  await expect(face.details(detailsRequest, SIGNAL)).rejects.toBe(refusal)
  await expect(face.readNote(noteRequest, SIGNAL)).rejects.toBe(refusal)
  reader.dispose()
})

it('drops an attachment resolution that finishes after its tab closes', async () => {
  const reader = register()
  const face = reader.face!
  const controller = new AbortController()
  const pending = deferred<{ ok: true; value: typeof ATTACHMENT }>()
  reader.zotero.resolveAttachment.mockReturnValue(pending.promise)
  const resolved = face.resolve(REF, controller.signal)
  const reason = new Error('Reader tab closed')
  controller.abort(reason)
  pending.resolve({ ok: true, value: ATTACHMENT })

  await expect(resolved).rejects.toBe(reason)
  await expect(face.resolve(REF, controller.signal)).rejects.toBe(reason)
  expect(reader.zotero.resolveAttachment).toHaveBeenCalledExactlyOnceWith(REF, controller.signal)
  reader.dispose()
})

it('relays an ambiguous note receipt once with the session and tab cancellation signal', async () => {
  const reader = register()
  const request = {
    operation: 'create',
    sessionId: SESSION,
    ref: itemRef(),
    markdown: 'A verified finding.',
  } as const
  const receipt = { kind: 'committed-unverified', message: 'Check the note in Zotero.' }
  reader.zotero.readerWriteNote.mockResolvedValue({ ok: true, value: receipt })
  await expect(reader.face!.writeNote(request, SIGNAL)).resolves.toBe(receipt)
  expect(reader.zotero.readerWriteNote).toHaveBeenCalledExactlyOnceWith(request, SIGNAL)
  reader.dispose()
})
