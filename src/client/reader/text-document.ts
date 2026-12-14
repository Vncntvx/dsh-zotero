import {
  decodeTextDocument,
  matchTextOffsets,
  type TextDocumentWorkerRequest,
  type TextMatches,
} from './text-document-bytes.ts'

/**
 * The worker source stamped by `build:client` after the browser graph authority
 * check; the shipped bundle uses the literal directly.
 */
declare const __DSH_ZOTERO_TEXT_WORKER__: string

function openTextWorker() {
  const url = URL.createObjectURL(
    new Blob([__DSH_ZOTERO_TEXT_WORKER__], { type: 'text/javascript' }),
  )
  let worker: Worker
  try {
    worker = new Worker(url, { type: 'module', name: 'zotero-text-document' })
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
  let rejectActive: ((error: unknown) => void) | undefined
  return {
    worker,
    async request<Result>(request: TextDocumentWorkerRequest, transfer: Transferable[] = []) {
      try {
        return await new Promise<Result>((resolve, reject) => {
          rejectActive = reject
          worker.onmessage = ({ data }) => {
            if (data.ok) resolve(data.result)
            else reject(new Error('Invalid text document'))
          }
          worker.onerror = reject
          worker.onmessageerror = reject
          worker.postMessage(request, transfer)
        })
      } finally {
        rejectActive = undefined
        worker.onmessage = worker.onerror = worker.onmessageerror = null
      }
    },
    close(reason = new DOMException('Text worker closed', 'AbortError')) {
      rejectActive?.(reason)
      worker.terminate()
      URL.revokeObjectURL(url)
    },
  }
}

export async function prepareTextDocument(
  data: Uint8Array<ArrayBuffer>,
  eof: boolean,
  signal: AbortSignal,
  markdownImageLabel?: string,
  markdown = markdownImageLabel !== undefined,
) {
  signal.throwIfAborted()
  if (typeof __DSH_ZOTERO_TEXT_WORKER__ === 'undefined')
    return decodeTextDocument(data, eof, markdownImageLabel, markdown)
  const active = openTextWorker()
  const cancel = () => active.close(signal.reason)
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const bytes =
      data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? data : data.slice()
    return await active.request<Awaited<ReturnType<typeof decodeTextDocument>>>(
      { kind: 'decode', data: bytes, eof, markdown, markdownImageLabel },
      [bytes.buffer],
    )
  } finally {
    signal.removeEventListener('abort', cancel)
    if (!signal.aborted) active.close()
  }
}

export function createTextSearch(text: string) {
  let active: ReturnType<typeof openTextWorker> | undefined
  const closed = new AbortController()
  let pending: Promise<unknown> = Promise.resolve()
  return {
    search(query: string, signal: AbortSignal) {
      // Keep one computation in flight and drop superseded requests before they reach the worker.
      const result = pending.then(async () => {
        signal.throwIfAborted()
        closed.signal.throwIfAborted()
        if (typeof __DSH_ZOTERO_TEXT_WORKER__ === 'undefined') return matchTextOffsets(text, query)
        try {
          if (!active) {
            active = openTextWorker()
            active.worker.postMessage({ kind: 'load', text } satisfies TextDocumentWorkerRequest)
          }
          return await active.request<TextMatches>({ kind: 'search', query })
        } catch (error) {
          active?.close()
          active = undefined
          throw error
        }
      })
      pending = result.catch(() => undefined)
      return result.then((matches) => {
        signal.throwIfAborted()
        closed.signal.throwIfAborted()
        return matches
      })
    },
    dispose() {
      closed.abort()
      active?.close(closed.signal.reason)
      active = undefined
    },
  }
}
