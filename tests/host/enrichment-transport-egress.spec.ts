/**
 * MinerU egress: a proxied API request reaches the installed proxy as a
 * CONNECT that never carries the token, skips DNS pinning, and keeps the
 * route dispatcher open.
 * @module tests/host/enrichment-transport-egress
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server } from 'node:http'
import { installProxyFromEnvironment } from '@deepseek-ai/dsh-http-proxy'
import { publicFetch } from '../../src/transport/connections.js'
import { MineruClient } from '../../src/enrichment/transport.ts'

const API = 'https://mineru.net/api/v4/extract-results/batch/b1'
const TOKEN = 'secret-token'

const servers: Server[] = []
const disposers: Array<() => Promise<void>> = []
const envNames = [
  'http_proxy',
  'HTTP_PROXY',
  'https_proxy',
  'HTTPS_PROXY',
  'no_proxy',
  'NO_PROXY',
  'all_proxy',
  'ALL_PROXY',
  'NODE_USE_ENV_PROXY',
] as const
const envSnapshot = new Map<string, string | undefined>()

afterEach(async () => {
  try {
    for (const dispose of disposers.splice(0).reverse()) await dispose()
  } finally {
    try {
      for (const server of servers.splice(0).reverse()) {
        server.closeAllConnections()
        await new Promise<void>((resolve) => server.close(() => resolve()))
      }
    } finally {
      for (const [name, value] of envSnapshot) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
      envSnapshot.clear()
    }
  }
})

function pinProxyEnv(): void {
  if (envSnapshot.size > 0) return
  for (const name of envNames) envSnapshot.set(name, process.env[name])
}

function installProxy(port: number): Promise<() => Promise<void>> {
  pinProxyEnv()
  process.env.https_proxy = `http://127.0.0.1:${port}`
  delete process.env.HTTPS_PROXY
  delete process.env.no_proxy
  delete process.env.NO_PROXY
  return installProxyFromEnvironment(
    { get: (name) => (process.env[name] === undefined ? undefined : { value: process.env[name] }) },
    () => undefined,
  )
}

describe('MinerU egress through the installed proxy', () => {
  it('opens one CONNECT per attempt without the token and keeps the route dispatcher open', async () => {
    const connects: Array<{ url: string; authorization: string | undefined }> = []
    const server = createServer()
    server.on('connect', (request, socket) => {
      connects.push({ url: request.url ?? '', authorization: request.headers.authorization })
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      // No tunnel: the TLS handshake fails after the proxy observed the CONNECT.
      socket.destroy()
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    servers.push(server)
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no server address')
    disposers.push(await installProxy(address.port))

    let initHeaders: Record<string, string> | undefined
    let routeDispatcher: unknown
    const fetch = vi.fn(async (input: string, init?: RequestInit) => {
      initHeaders = init?.headers as Record<string, string> | undefined
      routeDispatcher = init?.dispatcher
      return await publicFetch(input as never, init as never)
    })
    const resolver = vi.fn(async () => [{ address: '93.184.216.34', family: 4 as const }])
    const close = vi.fn(async () => {})
    const dispatcher = vi.fn(() => ({ dispatcher: {} as never, close }))
    const client = new MineruClient({
      resolver,
      dispatcher,
      fetch: fetch as never,
    })

    await expect(client.json(API, { method: 'POST', token: TOKEN })).rejects.toThrow()
    expect(connects).toEqual([{ url: 'mineru.net:443', authorization: undefined }])
    expect(initHeaders?.authorization).toBe(`Bearer ${TOKEN}`)
    expect(resolver).not.toHaveBeenCalled()
    expect(dispatcher).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()

    // The shared route dispatcher is still usable after the failed attempt:
    // closing it would make the second request fail before the proxy sees it.
    await expect(client.json(API, { method: 'POST', token: TOKEN })).rejects.toThrow()
    expect(connects).toHaveLength(2)
    expect(connects.every((entry) => entry.url === 'mineru.net:443')).toBe(true)
    expect(connects.every((entry) => entry.authorization === undefined)).toBe(true)
    expect(routeDispatcher).toBeDefined()
  })
})
