/** PDF byte windows pinned to one workspace file version for the lifetime of a tab. */
import { tooLargeLimitOf } from '../../too-large-limit.ts'

export interface WorkspacePdfWindow {
  readonly absolutePath: string
  readonly version: string
  readonly bytes?: number
  readonly offset: number
  readonly eof: boolean
  readonly data: Uint8Array<ArrayBuffer>
}

export const PDF_CHUNK_BYTES = 64 * 1024
export const PDF_RANGE_BYTES = 1024 * 1024
/** Cross-reference recovery in the pinned PDF.js build uses signed 32-bit offsets. */
const MAX_FILE_BYTES = 0x7fffffff

export interface PdfFile {
  readonly length: number
  readonly identity: { readonly absolutePath: string; readonly version: string }
  readonly initialData: Uint8Array<ArrayBuffer>
  read(
    begin: number,
    end: number,
    signal: AbortSignal,
    foreground?: boolean,
  ): Promise<Uint8Array<ArrayBuffer>>
  digest(signal: AbortSignal): Promise<string>
}

interface WindowJob {
  readonly owner: symbol
  readonly foreground: boolean
  readonly run: () => Promise<void>
  readonly cancel: (reason: Error) => void
}

export type OpenPdfFile = (
  readWindow: (offset: number, length: number, signal: AbortSignal) => Promise<WorkspacePdfWindow>,
  lifetime: AbortSignal,
  invalidFile: () => Error,
  fingerprint: (
    identity: { absolutePath: string; version: string; length: number },
    signal: AbortSignal,
  ) => Promise<string>,
) => Promise<PdfFile>

export interface PdfFileScheduler {
  readonly open: OpenPdfFile
  dispose(): void
}

export function createPdfWindowScheduler(): PdfFileScheduler {
  const pending: WindowJob[] = []
  const owners = new Map<symbol, number>()
  let active = 0
  let disposed = false

  function drain(): void {
    while (active < 4) {
      const eligible = (job: WindowJob) => (owners.get(job.owner) ?? 0) < 2
      const foreground = pending.findIndex((job) => job.foreground && eligible(job))
      const selected = foreground < 0 ? pending.findIndex(eligible) : foreground
      if (selected < 0) break
      const [job] = pending.splice(selected, 1)
      const { owner } = job!
      active += 1
      owners.set(owner, (owners.get(owner) ?? 0) + 1)
      void job!.run().finally(() => {
        active -= 1
        const remaining = owners.get(owner)! - 1
        if (remaining === 0) owners.delete(owner)
        else owners.set(owner, remaining)
        drain()
      })
    }
  }

  function schedule<T>(
    owner: symbol,
    signal: AbortSignal,
    foreground: boolean,
    read: () => Promise<T>,
  ): Promise<T> {
    signal.throwIfAborted()
    return new Promise<T>((resolve, reject) => {
      if (disposed) {
        reject(new Error('The reader scope was disposed.'))
        return
      }
      const abort = () => {
        const index = pending.indexOf(job)
        if (index !== -1) pending.splice(index, 1)
        reject(signal.reason)
      }
      const job: WindowJob = {
        owner,
        foreground,
        cancel(reason) {
          const index = pending.indexOf(job)
          if (index !== -1) pending.splice(index, 1)
          signal.removeEventListener('abort', abort)
          reject(reason)
        },
        async run() {
          try {
            signal.throwIfAborted()
            const value = await read()
            signal.throwIfAborted()
            resolve(value)
          } catch (error) {
            reject(error)
          } finally {
            signal.removeEventListener('abort', abort)
          }
        },
      }
      signal.addEventListener('abort', abort, { once: true })
      pending.push(job)
      drain()
    })
  }

  const open: OpenPdfFile = async (
    readWindow: (
      offset: number,
      length: number,
      signal: AbortSignal,
    ) => Promise<WorkspacePdfWindow>,
    lifetime: AbortSignal,
    invalidFile: () => Error,
    fingerprint: (
      identity: { absolutePath: string; version: string; length: number },
      signal: AbortSignal,
    ) => Promise<string>,
  ): Promise<PdfFile> => {
    const owner = Symbol()
    let rpcLimit = PDF_RANGE_BYTES
    let first: WorkspacePdfWindow | undefined
    let size: number | undefined
    const window = async (
      offset: number,
      wanted: number,
      signal: AbortSignal,
      foreground: boolean,
    ) => {
      let length = Math.min(wanted, rpcLimit)
      let row: WorkspacePdfWindow
      for (;;) {
        try {
          row = await schedule(owner, signal, foreground, () => readWindow(offset, length, signal))
          break
        } catch (error) {
          if (
            typeof error !== 'object' ||
            error === null ||
            !('code' in error) ||
            error.code !== 'workspace-file/too-large'
          )
            throw error
          const limit = tooLargeLimitOf(error)
          if (limit === undefined || length <= limit) throw error
          length = limit
          rpcLimit = Math.min(rpcLimit, length)
        }
      }
      if (
        !/^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(row.absolutePath) ||
        !row.version ||
        row.offset !== offset ||
        row.data.byteLength > length ||
        (!row.eof && row.data.byteLength !== length) ||
        (first !== undefined &&
          (row.absolutePath !== first.absolutePath || row.version !== first.version))
      )
        throw invalidFile()
      if (row.bytes !== undefined) {
        if (
          !Number.isSafeInteger(row.bytes) ||
          row.bytes <= 0 ||
          row.bytes > MAX_FILE_BYTES ||
          (size !== undefined && size !== row.bytes)
        )
          throw invalidFile()
        size = row.bytes
      }
      if (size !== undefined) {
        const expected = Math.max(0, Math.min(length, size - offset))
        const end = offset + expected
        // Backends without stat size may report EOF only on a short read.
        if (
          row.data.byteLength !== expected ||
          (row.eof && end < size) ||
          (!row.eof && (expected < length || (row.bytes !== undefined && end >= size)))
        )
          throw invalidFile()
      }
      return row
    }
    const initial = await window(0, PDF_CHUNK_BYTES, lifetime, true)
    if (initial.data.byteLength === 0) throw invalidFile()
    first = initial
    if (initial.eof) size = initial.data.byteLength
    if (size === undefined) {
      let low = initial.data.byteLength - 1
      let high = initial.data.byteLength
      while (size === undefined) {
        const probe = await window(high, 1, lifetime, true)
        if (probe.eof && probe.data.length === 1) size ??= high + 1
        if (probe.eof || size !== undefined) break
        low = high
        if (high === MAX_FILE_BYTES) throw invalidFile()
        high = Math.min(MAX_FILE_BYTES, high * 2)
      }
      while (size === undefined && low + 1 < high) {
        const mid = low + Math.floor((high - low) / 2)
        const probe = await window(mid, 1, lifetime, true)
        if (probe.data.length === 1) low = mid
        else high = mid
      }
      size ??= low + 1
    }
    const length = size
    return {
      length,
      identity: { absolutePath: initial.absolutePath, version: initial.version },
      initialData: initial.data,
      async digest(request) {
        const signal = AbortSignal.any([lifetime, request])
        signal.throwIfAborted()
        const result = await fingerprint(
          { absolutePath: initial.absolutePath, version: initial.version, length },
          signal,
        )
        signal.throwIfAborted()
        return result
      },
      async read(begin, end, request, foreground = true) {
        if (
          !Number.isSafeInteger(begin) ||
          !Number.isSafeInteger(end) ||
          begin < 0 ||
          end <= begin ||
          end > length ||
          end - begin > PDF_RANGE_BYTES
        )
          throw invalidFile()
        const signal = AbortSignal.any([lifetime, request])
        const first = await window(begin, end - begin, signal, foreground)
        if (first.data.length === end - begin) return first.data
        const result = new Uint8Array(end - begin)
        result.set(first.data)
        let next = begin + first.data.length
        while (next < end) {
          const row = await window(next, end - next, signal, foreground)
          result.set(row.data, next - begin)
          next += row.data.length
        }
        return result
      },
    }
  }

  return {
    open,
    dispose() {
      if (disposed) return
      disposed = true
      const reason = new Error('The reader scope was disposed.')
      for (const job of pending.splice(0)) job.cancel(reason)
      pending.length = 0
      owners.clear()
    },
  }
}

/** Convenience opener with a call-local scheduler for tests and one-shot callers. */
export function openPdfFile(
  readWindow: (offset: number, length: number, signal: AbortSignal) => Promise<WorkspacePdfWindow>,
  lifetime: AbortSignal,
  invalidFile: () => Error,
  fingerprint: (
    identity: { absolutePath: string; version: string; length: number },
    signal: AbortSignal,
  ) => Promise<string>,
): Promise<PdfFile> {
  return createPdfWindowScheduler().open(readWindow, lifetime, invalidFile, fingerprint)
}
