import { afterEach, expect, it, vi } from 'vitest'
import { prepareTextDocument, createTextSearch } from '../../../src/client/reader/text-document.ts'
import {
  createTextDocumentWorker,
  type TextDocumentWorkerRequest,
} from '../../../src/client/reader/text-document-bytes.ts'

class WorkerPort {
  static opened: WorkerPort[] = []
  static suspendDecoding = false
  onmessage?: (event: MessageEvent) => void
  onerror?: (error: Error) => void
  readonly terminate = vi.fn()
  readonly handler = createTextDocumentWorker()
  readonly pendingSearches: TextDocumentWorkerRequest[] = []
  readonly requests: string[] = []

  constructor(readonly url: string) {
    WorkerPort.opened.push(this)
  }

  postMessage(request: TextDocumentWorkerRequest, transfers: Transferable[] = []) {
    const data = structuredClone(request, { transfer: transfers })
    this.requests.push(data.kind)
    if (data.kind === 'search') this.pendingSearches.push(data)
    else if (data.kind !== 'decode' || !WorkerPort.suspendDecoding) void this.dispatch(data)
  }

  dispatch(data: TextDocumentWorkerRequest) {
    vi.stubGlobal('postMessage', (result: unknown, options?: StructuredSerializeOptions) =>
      this.onmessage?.({ data: structuredClone(result, options) } as MessageEvent),
    )
    return this.handler({ data } as MessageEvent<TextDocumentWorkerRequest>)
  }
}

function workerPort() {
  vi.stubGlobal('__DSH_ZOTERO_TEXT_WORKER__', '// launched through WorkerPort')
  vi.stubGlobal('Worker', WorkerPort)
  return vi.spyOn(URL, 'revokeObjectURL')
}

afterEach(() => {
  WorkerPort.opened.length = 0
  WorkerPort.suspendDecoding = false
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('transfers owned attachment bytes and releases the Worker after decoding Markdown', async () => {
  const revoke = workerPort()
  const data = new TextEncoder().encode('![Test &amp; caption](https://example.org/figure.png)')
  const result = await prepareTextDocument(data, true, new AbortController().signal, 'Image')
  expect(data.byteLength).toBe(0)
  expect(result.text).toBe('Test \\& caption')
  expect(result.fingerprint).toMatch(/^sha256:[a-f\d]{64}$/u)
  const [active] = WorkerPort.opened
  expect(active?.terminate).toHaveBeenCalledOnce()
  expect(revoke).toHaveBeenCalledExactlyOnceWith(active?.url)
})

it('gates Markdown even when no placeholder label is supplied', async () => {
  workerPort()
  const result = await prepareTextDocument(
    new TextEncoder().encode('![figure](https://example.org/figure.png)'),
    true,
    new AbortController().signal,
    undefined,
    true,
  )
  expect(result.text).toBe('[figure](<https://example.org/figure.png>)')
})

it('leaves plain text untouched when the format is not Markdown', async () => {
  workerPort()
  const source = '![figure](https://example.org/figure.png)'
  const result = await prepareTextDocument(
    new TextEncoder().encode(source),
    true,
    new AbortController().signal,
    undefined,
    false,
  )
  expect(result.text).toBe(source)
})

it('rejects malformed UTF-8 and releases the Worker', async () => {
  const revoke = workerPort()
  await expect(
    prepareTextDocument(Uint8Array.of(0xc3, 0x28), true, new AbortController().signal),
  ).rejects.toThrow('Invalid text document')
  const [active] = WorkerPort.opened
  expect(active?.terminate).toHaveBeenCalledOnce()
  expect(revoke).toHaveBeenCalledExactlyOnceWith(active?.url)
})

it('transfers only the attachment bytes when the supplied view shares a larger buffer', async () => {
  workerPort()
  const buffered = new TextEncoder().encode('header|actual text|footer')
  const result = await prepareTextDocument(
    buffered.subarray(7, 18),
    true,
    new AbortController().signal,
  )
  expect(result.text).toBe('actual text')
  expect(new TextDecoder().decode(buffered)).toBe('header|actual text|footer')
})

it('aborts a pending attachment decode and releases the Worker once', async () => {
  const revoke = workerPort()
  WorkerPort.suspendDecoding = true
  const controller = new AbortController()
  const loading = prepareTextDocument(Uint8Array.of(0x61), true, controller.signal)
  const reason = new DOMException('Attachment closed', 'AbortError')
  const cancelled = expect(loading).rejects.toBe(reason)
  controller.abort(reason)
  await cancelled
  const [active] = WorkerPort.opened
  expect(active?.terminate).toHaveBeenCalledOnce()
  expect(revoke).toHaveBeenCalledExactlyOnceWith(active?.url)
})

it('revokes the object URL when the browser rejects construction of the Worker', async () => {
  const revoke = workerPort()
  const error = new Error('The browser rejected the document Worker')
  vi.stubGlobal(
    'Worker',
    class {
      constructor() {
        throw error
      }
    },
  )
  await expect(
    prepareTextDocument(Uint8Array.of(0x61), true, new AbortController().signal),
  ).rejects.toBe(error)
  expect(revoke).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^blob:/))
})

it('loads once, drops a superseded query, and releases the worker on close', async () => {
  const revoke = workerPort()
  const session = createTextSearch('First result, second result')
  const abort = new AbortController()
  const first = session.search('First', abort.signal)
  const rejected = expect(first).rejects.toBeInstanceOf(DOMException)
  await vi.waitFor(() => expect(WorkerPort.opened).toHaveLength(1))
  const [active] = WorkerPort.opened
  expect(active!.requests).toEqual(['load', 'search'])
  const previous = new AbortController()
  const queued = session.search('second', previous.signal)
  const discarded = expect(queued).rejects.toBeInstanceOf(DOMException)
  previous.abort()
  const latest = session.search('result', new AbortController().signal)
  abort.abort()
  await active!.dispatch(active!.pendingSearches.shift()!)
  await rejected
  await discarded
  await vi.waitFor(() => expect(active!.requests).toEqual(['load', 'search', 'search']))
  await active!.dispatch(active!.pendingSearches.shift()!)
  await expect(latest).resolves.toMatchObject({ count: 2 })
  expect(WorkerPort.opened).toHaveLength(1)
  const pending = session.search('Second', new AbortController().signal)
  const terminated = expect(pending).rejects.toBeInstanceOf(DOMException)
  await vi.waitFor(() => expect(active!.pendingSearches).toHaveLength(1))
  session.dispose()
  await terminated
  expect(active?.terminate).toHaveBeenCalledOnce()
  expect(revoke).toHaveBeenCalledExactlyOnceWith(active?.url)
})

it('starts a fresh search Worker after an error during the previous search', async () => {
  const revoke = workerPort()
  const session = createTextSearch('First result, second result')
  const signal = new AbortController().signal
  const error = new Error('Search worker failed')
  const failed = expect(session.search('First', signal)).rejects.toBe(error)
  await vi.waitFor(() => expect(WorkerPort.opened[0]?.pendingSearches).toHaveLength(1))
  const [first] = WorkerPort.opened
  first!.onerror!(error)
  await failed
  expect(first?.terminate).toHaveBeenCalledOnce()
  expect(revoke).toHaveBeenCalledExactlyOnceWith(first?.url)

  const search = session.search('result', signal)
  await vi.waitFor(() => expect(WorkerPort.opened[1]?.pendingSearches).toHaveLength(1))
  const [, second] = WorkerPort.opened
  expect(second?.requests).toEqual(['load', 'search'])
  await second!.dispatch(second!.pendingSearches.shift()!)
  await expect(search).resolves.toMatchObject({ count: 2 })
  session.dispose()
  expect(second?.terminate).toHaveBeenCalledOnce()
})
