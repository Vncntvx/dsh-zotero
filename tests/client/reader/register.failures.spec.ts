import { expect, it, vi } from 'vitest'
import { ATTACHMENT, REF, SESSION, SIGNAL, register } from './support/register.ts'
import { deferred } from '../../helpers/sync.ts'

it('rejects queued and completed PDF ranges after workspace byte access is revoked', async () => {
  const reader = register()
  const pdf = await reader.face!.read(SESSION, '/tests/paper.pdf', SIGNAL)
  if (pdf instanceof Uint8Array) throw new Error('Expected a versioned PDF range source')
  reader.readAccess.mockReturnValue(false)
  await expect(pdf.read(0, 1, SIGNAL)).rejects.toThrow('unavailable')
  expect(reader.readBytes).toHaveBeenCalledOnce()
  reader.readAccess.mockReturnValue(true)
  const response = deferred<{ ok: true; value: typeof reader.fileWindow }>()
  reader.readBytes.mockImplementationOnce(() => response.promise)
  const pending = pdf.read(0, 1, SIGNAL)
  await vi.waitFor(() => expect(reader.readBytes).toHaveBeenCalledTimes(2))
  reader.readAccess.mockReturnValue(false)
  response.resolve({
    ok: true,
    value: { ...reader.fileWindow, eof: false, data: reader.bytes.slice(0, 1) },
  })
  await expect(pending).rejects.toThrow('unavailable')
  reader.dispose()
})

it.each([
  { eof: false },
  { offset: 1 },
  { absolutePath: '/workspace/replaced.txt' },
  { version: '2' },
  { data: new Uint8Array([65]) },
])(
  'rejects text bytes that do not describe the complete current attachment (%j)',
  async (change) => {
    const reader = register()
    reader.zotero.resolveAttachment.mockResolvedValue({
      ok: true,
      value: { ...ATTACHMENT, path: '/tests/paper.txt', contentType: 'text/plain' },
    })
    reader.readBytes.mockResolvedValueOnce({ ok: true, value: { ...reader.fileWindow, ...change } })
    await expect(reader.face!.readTextAttachment(SESSION, REF, SIGNAL)).rejects.toMatchObject({
      code: 'zotero/text-attachment-changed',
    })
    expect(reader.readBytes).toHaveBeenCalledExactlyOnceWith(
      SESSION,
      { path: '/tests/paper.txt' },
      {},
      SIGNAL,
    )
    expect(reader.stat).toHaveBeenCalledExactlyOnceWith(
      SESSION,
      { path: '/tests/paper.txt' },
      SIGNAL,
    )
    reader.dispose()
  },
)

it('preserves Host read and stat errors for text attachments', async () => {
  const reader = register()
  reader.zotero.resolveAttachment.mockResolvedValue({
    ok: true,
    value: { ...ATTACHMENT, path: '/tests/paper.txt', contentType: 'text/plain' },
  })
  const oversized = Object.assign(new Error('Attachment exceeds the Host limit'), {
    code: 'workspace-file/too-large',
  })
  reader.readBytes.mockResolvedValueOnce({ ok: false, error: oversized })
  await expect(reader.face!.readTextAttachment(SESSION, REF, SIGNAL)).rejects.toBe(oversized)
  expect(reader.stat).not.toHaveBeenCalled()
  const unavailable = new Error('Attachment was removed')
  reader.stat.mockResolvedValueOnce({ ok: false, error: unavailable })
  await expect(reader.face!.readTextAttachment(SESSION, REF, SIGNAL)).rejects.toBe(unavailable)
  reader.dispose()
})

it('does not read a text attachment if resolution returns a different ref or an unsupported format', async () => {
  const reader = register()
  const resolved = {
    ...ATTACHMENT,
    ref: REF.replace('ABCD1234', 'TEXT1234'),
    path: '/tests/paper.txt',
    contentType: 'text/plain',
  }
  reader.zotero.resolveAttachment.mockResolvedValueOnce({ ok: true, value: resolved })
  await expect(reader.face!.readTextAttachment(SESSION, REF, SIGNAL)).rejects.toThrow('unavailable')

  reader.zotero.resolveAttachment.mockResolvedValueOnce({
    ok: true,
    value: { ...ATTACHMENT, path: '/tests/supplement.zip', contentType: 'application/zip' },
  })
  await expect(reader.face!.readTextAttachment(SESSION, REF, SIGNAL)).rejects.toThrow('unavailable')
  expect(reader.readBytes).not.toHaveBeenCalled()
  expect(reader.stat).not.toHaveBeenCalled()
  reader.dispose()
})

it('accepts a complete text attachment when the Host can verify its version but omits its size', async () => {
  const reader = register()
  const parentRef = 'zotero://user/0/item/PARENT01?server=instance-a'
  reader.zotero.resolveAttachment.mockResolvedValueOnce({
    ok: true,
    value: { ...ATTACHMENT, path: '/tests/paper.txt', contentType: 'text/plain', parentRef },
  })
  reader.stat.mockResolvedValueOnce({
    ok: true,
    value: { absolutePath: reader.fileWindow.absolutePath, version: reader.fileWindow.version },
  })
  await expect(reader.face!.readTextAttachment(SESSION, REF, SIGNAL)).resolves.toEqual({
    parentRef,
    format: 'text',
    data: reader.bytes,
    eof: true,
  })
  reader.dispose()
})

it('refuses unsupported attachments, revoked access, and failed reader reads', async () => {
  const reader = register()
  const textAttachment = {
    ...ATTACHMENT,
    ref: REF.replace('ABCD1234', 'TEXT1234'),
    contentType: 'text/markdown',
    path: '/notes.md',
  }
  await expect(
    reader.open(SESSION, { ...ATTACHMENT, kind: 'url' }, 'sidebar', SIGNAL),
  ).resolves.toBe(false)
  await expect(
    reader.open(SESSION, textAttachment, 'sidebar', SIGNAL, {
      evidence: { quote: 'not a PDF', sourceType: 'selection' },
    }),
  ).resolves.toBe(false)
  await expect(
    reader.open(SESSION, textAttachment, 'sidebar', SIGNAL, {
      textCitation: { documentType: 'html', textRange: { start: 0, end: 1 } },
    }),
  ).resolves.toBe(false)
  reader.readAccess.mockReturnValue(false)
  await expect(reader.open(SESSION, ATTACHMENT, 'sidebar', SIGNAL)).resolves.toBe(false)
  reader.readAccess.mockReturnValue(true)

  reader.zotero.resolveAttachment.mockResolvedValueOnce({
    ok: false,
    error: new Error('resolve refused'),
  })
  await expect(reader.face!.resolve(REF, SIGNAL)).rejects.toThrow('resolve refused')
  reader.zotero.resolveAttachment.mockResolvedValueOnce({
    ok: true,
    value: { ...ATTACHMENT, kind: 'url', path: undefined, contentType: 'text/html' },
  })
  await expect(reader.face!.resolve(REF, SIGNAL)).rejects.toThrow()

  reader.readBytes.mockResolvedValueOnce({ ok: false, error: new Error('read refused') })
  await expect(reader.face!.read(SESSION, '/tests/paper.pdf', SIGNAL)).rejects.toThrow(
    'read refused',
  )
  reader.readBytes.mockResolvedValueOnce({
    ok: true,
    value: { ...reader.fileWindow, offset: 1 },
  })
  await expect(reader.face!.read(SESSION, '/tests/paper.pdf', SIGNAL)).rejects.toThrow()
  reader.readBytes.mockResolvedValueOnce({
    ok: true,
    value: { ...reader.fileWindow, eof: false },
  })
  await expect(reader.face!.read(SESSION, '/tests/paper.pdf', SIGNAL)).rejects.toThrow()
  await expect(reader.face!.read(SESSION, '/tests/paper.pdf', SIGNAL)).resolves.toMatchObject({
    length: reader.bytes.length,
    initialData: reader.bytes,
  })

  reader.zotero.resolveAttachment.mockResolvedValueOnce({
    ok: false,
    error: new Error('text resolve refused'),
  })
  await expect(reader.face!.readTextAttachment(SESSION, REF, SIGNAL)).rejects.toThrow(
    'text resolve refused',
  )
  reader.zotero.resolveAttachment.mockResolvedValueOnce({
    ok: true,
    value: { ...ATTACHMENT, kind: 'url', contentType: 'text/html', path: undefined },
  })
  await expect(reader.face!.readTextAttachment(SESSION, REF, SIGNAL)).rejects.toThrow()
  reader.zotero.resolveAttachment.mockResolvedValueOnce({ ok: true, value: textAttachment })
  await expect(
    reader.face!.readTextAttachment(SESSION, textAttachment.ref, SIGNAL),
  ).resolves.toMatchObject({ format: 'markdown' })
  reader.dispose()
})
