import { afterEach, describe, it, vi } from 'vitest'
import { ZoteroHttpClient } from '../../src/http-client.js'
import { ZOTERO_NOT_FOUND, ZOTERO_RESPONSE_TOO_LARGE, ZOTERO_UNEXPECTED } from '../../src/errors.js'
import { ZoteroWriteHttpClient } from '../../src/write-http.js'
import { ConcurrencyGate } from '../../src/concurrency.js'
import { expectZoteroError } from '../helpers/error-expectations.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('HTTP response body cancellation', () => {
  it('keeps the dedicated overflow code when cancelling the oversized response fails', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(11))
      },
      cancel() {
        throw new Error('cancel failed')
      },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body)),
    )
    const client = new ZoteroHttpClient({
      baseUrl: 'http://127.0.0.1:23119/api',
      timeoutMs: 1000,
      maxResponseBytes: 10,
      maxInFlight: 1,
    })
    await expectZoteroError(client.getJson('users/0/items'), ZOTERO_RESPONSE_TOO_LARGE)
  })

  it('does not leak a rejected cancellation from an HTTP error body', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([65]))
      },
      cancel() {
        throw new Error('cancel failed')
      },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 404 })),
    )
    const client = new ZoteroHttpClient({
      baseUrl: 'http://127.0.0.1:23119/api',
      timeoutMs: 1000,
      maxResponseBytes: 1024,
      maxInFlight: 1,
    })
    await expectZoteroError(client.getJson('users/0/items'), ZOTERO_NOT_FOUND)
  })

  it('preserves a write status when cancelling its unneeded response body fails', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([65]))
      },
      cancel() {
        throw new Error('cancel failed')
      },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(body, {
            status: 500,
            headers: { 'Zotero-Server-ID': 'server-1' },
          }),
      ),
    )
    const client = new ZoteroWriteHttpClient({
      baseUrl: 'http://127.0.0.1:23119/api',
      timeoutMs: 1000,
      maxResponseBytes: 1024,
      authorizeDeadlineMs: 1000,
      gate: new ConcurrencyGate(1),
    })
    await expectZoteroError(
      client.batch('users/0/items', [{ itemType: 'note' }], {
        serverId: 'server-1',
        apiKey: 'local-key',
      }),
      ZOTERO_UNEXPECTED,
    )
  })
})
