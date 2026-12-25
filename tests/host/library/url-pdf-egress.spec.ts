/**
 * URL PDF egress: a proxied download reaches the installed proxy, skips DNS
 * pinning, and keeps the process-wide route dispatcher open.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server } from 'node:http'
import { installProxyFromEnvironment } from '@deepseek-ai/dsh-http-proxy'
import { publicFetch } from '../../../src/transport/connections.js'
import { UrlPdfReader } from '../../../src/library/url-pdf.js'
import type { UrlPdfDependencies } from '../../../src/library/url-pdf.js'

const attachment = {
  ref: 'zotero://user/0/attachment/ATTAC001?server=S1',
  title: 'paper.pdf',
  contentType: 'application/pdf',
  kind: 'url',
  url: 'http://papers.example/document.pdf',
} as const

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
  process.env.http_proxy = `http://127.0.0.1:${port}`
  delete process.env.HTTP_PROXY
  delete process.env.no_proxy
  delete process.env.NO_PROXY
  return installProxyFromEnvironment(
    { get: (name) => (process.env[name] === undefined ? undefined : { value: process.env[name] }) },
    () => undefined,
  )
}

describe('URL PDF egress through the installed proxy', () => {
  it('carries the download to the proxy and keeps the route dispatcher open', async () => {
    const seen: string[] = []
    const server = createServer((request, response) => {
      seen.push(request.url ?? '')
      response.writeHead(200, { 'content-type': 'application/pdf' })
      response.end('%PDF-1.7\nbody')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    servers.push(server)
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no server address')
    disposers.push(await installProxy(address.port))

    const resolver = vi.fn<UrlPdfDependencies['resolver']>(async () => [
      { address: '93.184.216.34', family: 4 },
    ])
    const close = vi.fn(async () => {})
    const dispatcher = vi.fn(() => ({ dispatcher: {} as never, close }))
    let routeDispatcher: unknown
    const fetch = vi.fn(async (input: string, init?: RequestInit) => {
      routeDispatcher = init?.dispatcher
      return await publicFetch(input as never, init as never)
    })
    const reader = new UrlPdfReader({
      allowed: () => true,
      resolver,
      dispatcher,
      fetch: fetch as unknown as UrlPdfDependencies['fetch'],
    })
    const result = await reader.read(attachment, new AbortController().signal)
    expect(new TextDecoder().decode(result.data)).toBe('%PDF-1.7\nbody')
    expect(resolver).not.toHaveBeenCalled()
    expect(dispatcher).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    expect(seen).toEqual(['http://papers.example/document.pdf'])

    // The shared route dispatcher is still usable after the download: closing
    // it would make this second request fail before the proxy sees it.
    const response = await publicFetch('http://papers.example/again', {
      dispatcher: routeDispatcher as never,
    })
    await response.text()
    expect(seen).toEqual(['http://papers.example/document.pdf', 'http://papers.example/again'])
  })

  it('refuses trailing-dot internal names before the proxy or resolver runs', async () => {
    const seen: string[] = []
    const server = createServer((request, response) => {
      seen.push(request.url ?? '')
      response.writeHead(200, { 'content-type': 'application/pdf' })
      response.end('%PDF-1.7\nbody')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    servers.push(server)
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no server address')
    disposers.push(await installProxy(address.port))

    const resolver = vi.fn<UrlPdfDependencies['resolver']>(async () => [
      { address: '93.184.216.34', family: 4 },
    ])
    const dispatcher = vi.fn(() => ({ dispatcher: {} as never, close: vi.fn(async () => {}) }))
    const fetch = vi.fn(async () => {
      throw new Error('network fetch must not run for an internal name')
    })
    const reader = new UrlPdfReader({
      allowed: () => true,
      resolver,
      dispatcher,
      fetch: fetch as unknown as UrlPdfDependencies['fetch'],
    })
    for (const url of [
      'http://printer.local./document.pdf',
      'http://metadata.google.internal./document.pdf',
      'http://intranet./document.pdf',
      'http://localhost%2e/document.pdf',
    ]) {
      await expect(
        reader.read({ ...attachment, url }, new AbortController().signal),
      ).rejects.toThrow()
    }
    expect(fetch).not.toHaveBeenCalled()
    expect(resolver).not.toHaveBeenCalled()
    expect(dispatcher).not.toHaveBeenCalled()
    expect(seen).toEqual([])
  })
})
