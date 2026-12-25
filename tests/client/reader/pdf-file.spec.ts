import { describe, expect, it, vi } from 'vitest'
import {
  createPdfWindowScheduler,
  openPdfFile,
  PDF_CHUNK_BYTES,
  PDF_RANGE_BYTES,
  type WorkspacePdfWindow,
} from '../../../src/client/reader/pdf-file.ts'
import { deferred } from '../../helpers/sync.ts'

const invalid = () => new Error('Read no longer names this PDF')
const digestFixture = async () => `sha256:${'a'.repeat(64)}`

function source(size: number, omitSize = false) {
  const body = Uint8Array.from({ length: size }, (_, offset) => offset % 251)
  let version = 'initial'
  const read = vi.fn(async (offset: number, length: number): Promise<WorkspacePdfWindow> => {
    const data = body.slice(offset, offset + length)
    return {
      absolutePath: '/work/report.pdf',
      version,
      offset,
      data,
      ...(omitSize ? {} : { bytes: body.length }),
      eof: omitSize ? data.length < length : offset + data.length >= body.length,
    }
  })
  return {
    body,
    read,
    replace: () => {
      version = 'replacement'
    },
  }
}

describe('versioned PDF byte windows', () => {
  it.each([PDF_CHUNK_BYTES + 9, PDF_CHUNK_BYTES * 2, PDF_CHUNK_BYTES * 4 + 1])(
    'finds the size %s from EOF probes and reads exactly through the last byte',
    async (size) => {
      const { body, read } = source(size, true)
      const signal = new AbortController().signal
      const file = await openPdfFile(read, signal, invalid, digestFixture)
      expect(file.length).toBe(size)
      expect(file.initialData).toEqual(body.slice(0, PDF_CHUNK_BYTES))
      expect(read.mock.calls.slice(1).every(([, length]) => length === 1)).toBe(true)
      expect(read.mock.calls.length).toBeLessThan(40)
      expect(await file.read(size - 7, size, signal)).toEqual(body.slice(-7))
    },
  )

  it('learns the workspace byte limit and assembles one bounded PDF range in offset order', async () => {
    const { body, read } = source(PDF_RANGE_BYTES + PDF_CHUNK_BYTES)
    const accepted = PDF_RANGE_BYTES / 4
    const gateway = vi.fn(async (offset: number, length: number) => {
      if (length > accepted)
        throw { code: 'workspace-file/too-large', details: { limit: accepted } }
      return await read(offset, length)
    })
    const signal = new AbortController().signal
    const file = await openPdfFile(gateway, signal, invalid, digestFixture)
    const tail = await file.read(PDF_CHUNK_BYTES, body.length, signal)
    expect(Buffer.compare(tail, body.slice(PDF_CHUNK_BYTES))).toBe(0)
    await file.read(PDF_CHUNK_BYTES, PDF_CHUNK_BYTES + accepted * 2, signal)
    expect(gateway.mock.calls.filter(([, length]) => length > accepted)).toHaveLength(1)
    for (const [begin, end] of [
      [-1, 1],
      [0.5, 2],
      [0, 0],
      [0, body.length],
      [body.length, body.length + 1],
    ]) {
      await expect(file.read(begin!, end!, signal)).rejects.toThrow(invalid().message)
    }
  })

  it.each([undefined, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '256'])(
    'does not retry an invalid workspace byte limit %s',
    async (limit) => {
      const { read } = source(PDF_RANGE_BYTES + PDF_CHUNK_BYTES)
      const gateway = vi.fn(async (offset: number, length: number) => {
        if (offset >= PDF_CHUNK_BYTES && length > PDF_CHUNK_BYTES)
          throw { code: 'workspace-file/too-large', details: limit === undefined ? {} : { limit } }
        return await read(offset, length)
      })
      const signal = new AbortController().signal
      const file = await openPdfFile(gateway, signal, invalid, digestFixture)
      await expect(
        file.read(PDF_CHUNK_BYTES, PDF_RANGE_BYTES + PDF_CHUNK_BYTES, signal),
      ).rejects.toMatchObject({ code: 'workspace-file/too-large' })
      expect(gateway.mock.calls.filter(([, length]) => length > PDF_CHUNK_BYTES)).toHaveLength(1)
    },
  )

  it.each([
    { absolutePath: 'relative.pdf' },
    { absolutePath: '/work/other.pdf' },
    { version: '' },
    { offset: 17 },
    { bytes: 0 },
    { bytes: 4 },
    { bytes: 2 ** 31 },
    { eof: true },
    { data: new Uint8Array(3) },
    { data: new Uint8Array(5) },
  ])('rejects a mismatched segment %o', async (invalidWindow) => {
    const { read } = source(PDF_CHUNK_BYTES + 9)
    const signal = new AbortController().signal
    const file = await openPdfFile(
      async (offset, length) => ({
        ...(await read(offset, length)),
        ...(offset === 0 ? {} : invalidWindow),
      }),
      signal,
      invalid,
      digestFixture,
    )
    await expect(file.read(PDF_CHUNK_BYTES, PDF_CHUNK_BYTES + 4, signal)).rejects.toThrow(
      invalid().message,
    )
  })

  it('refuses a page range after a same-length replacement', async () => {
    const { read, replace } = source(1024)
    const signal = new AbortController().signal
    const file = await openPdfFile(read, signal, invalid, digestFixture)
    replace()
    await expect(file.read(0, 1, signal)).rejects.toThrow(invalid().message)
  })

  it('caps per-tab and global work, gives foreground reads priority, and drops aborted queued work', async () => {
    const { read } = source(PDF_CHUNK_BYTES + 32)
    const permits = Array.from({ length: 10 }, () => deferred<void>())
    const started: number[] = []
    const lifetime = new AbortController()
    const signal = lifetime.signal
    const readWindow = async (offset: number, length: number) => {
      if (offset !== 0) {
        const index = offset - PDF_CHUNK_BYTES
        started.push(index)
        await permits[index]!.promise
      }
      return await read(offset, length)
    }
    const scheduler = createPdfWindowScheduler()
    const [a, b, c] = await Promise.all(
      Array.from({ length: 3 }, () => scheduler.open(readWindow, signal, invalid, digestFixture)),
    )
    const at = (index: number) => [PDF_CHUNK_BYTES + index, PDF_CHUNK_BYTES + index + 1] as const
    const abort = new AbortController()
    const jobs = [
      a!.read(...at(0), signal),
      a!.read(...at(1), signal),
      a!.read(...at(2), signal),
      b!.read(...at(3), signal),
      c!.read(...at(4), signal),
      b!.read(...at(5), signal, false),
      b!.read(...at(6), abort.signal),
      c!.read(...at(7), signal),
    ]
    const settled = Promise.allSettled(jobs)
    try {
      expect(started).toEqual([0, 1, 3, 4])
      abort.abort()
      permits[3]!.resolve()
      await vi.waitFor(() => expect(started).toEqual([0, 1, 3, 4, 7]))
      permits[1]!.resolve()
      await vi.waitFor(() => expect(started).toEqual([0, 1, 3, 4, 7, 2]))
    } finally {
      for (const permit of permits) permit.resolve()
      await settled
    }
    expect((await settled)[6]).toMatchObject({ status: 'rejected', reason: abort.signal.reason })
    expect(started).toContain(5)
    expect(started).not.toContain(6)
  })
})
