/**
 * Deterministic operation budgets: request/byte counts, archive shape, and
 * fusion candidates. Wall-clock measurements stay in the release-machine
 * reports; these assertions never depend on CPU speed.
 * @module tests/host/perf-budget
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fuseEvidenceRoutes } from '../../src/local/evidence-ranker.js'
import { LocalApiProvider } from '../../src/local/provider.js'
import { extractParsedFiles } from '../../src/enrichment/zip.js'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUnpublishedSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { SessionId } from '@deepseek-ai/dsh-session'
import { resultStorage } from '../helpers/result-storage.js'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'
import { searchHit } from '../helpers/server/objects.js'

const baseline = JSON.parse(
  await readFile(fileURLToPath(new URL('../fixtures/perf/baseline.json', import.meta.url)), 'utf8'),
) as {
  search: { requests: number; responseBytes: number }
  locate: { requests: number }
  archive: { images: number; imageBytes: number; markdownBytes: number }
  semantic: { candidates: number; fused: number }
}

const lanes: HostLane[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  for (const lane of lanes.splice(0)) await lane.teardown()
})

describe('deterministic performance budgets', () => {
  it('bounds one filtered search to its request and response budget', async () => {
    const lane = await setupHostLane()
    lanes.push(lane)
    const hits = Array.from({ length: 50 }, (_, index) =>
      searchHit({
        key: `PERF` + String(index).padStart(4, '0'),
        data: {
          itemType: 'journalArticle',
          title: `论文 ${index}`,
          tags: [{ tag: 'perf' }],
          collections: [],
          relations: {},
        },
      }),
    )
    lane.mock.route('GET', /^\/api\/users\/0\/items(\/top)?$/, (req, res, helpers) => {
      const start = Number(new URL(req.url ?? '', 'http://mock').searchParams.get('start') ?? 0)
      helpers.json(hits.slice(start, start + 20), {
        'Total-Results': String(hits.length),
        'Zotero-Server-ID': 'S1',
      })
    })

    const result = await lane.runTool('zotero_search', {
      query: 'perf',
      limit: 20,
    })
    expect(result.isError).toBe(false)
    expect(lane.mock.requests.length).toBeLessThanOrEqual(baseline.search.requests)
    const responseBytes = lane.mock.requests.reduce(
      (total, request) => total + request.responseBytes,
      0,
    )
    const payload = JSON.stringify(hits.slice(0, 20))
    expect(responseBytes).toBe(Buffer.byteLength(payload, 'utf8'))
    expect(responseBytes).toBeGreaterThan(payload.length)
    expect(responseBytes).toBeLessThanOrEqual(baseline.search.responseBytes)
  })

  it('fails closed on an oversized response even when a search makes exactly one request', async () => {
    const lane = await setupHostLane(
      {},
      {
        sessions: 'memory',
        compose: async (ctx) => {
          resultStorage(ctx)
        },
      },
    )
    lanes.push(lane)
    const payload = [searchHit({ data: { title: '研'.repeat(25_000) } })]
    lane.mock.route('GET', /^\/api\/users\/0\/items(\/top)?$/, (_req, _res, helpers) => {
      helpers.json(payload, { 'Total-Results': '1', 'Zotero-Server-ID': 'S1' })
    })

    const agent = {
      session: await createUnpublishedSession(lane.ctx, { id: SessionId('perf-oversize') }),
    } as unknown as Agent
    const result = await lane.runTool('zotero_search', { query: '研', limit: 1 }, agent)
    expect(result.isError).toBe(false)
    expect(lane.mock.requests).toHaveLength(1)
    const [{ responseBytes }] = lane.mock.requests
    expect(responseBytes).toBe(Buffer.byteLength(JSON.stringify(payload), 'utf8'))
    expect(responseBytes).toBeGreaterThan(baseline.search.responseBytes)
  })

  it('bounds fallback lookup calls, concurrent evidence reads, and HTTP requests', async () => {
    const lane = await setupHostLane()
    lanes.push(lane)
    const service = lane.ctx.zotero
    const text = 'a search phrase recorded in the abstract'
    const hits = Array.from({ length: 10 }, (_, index) =>
      searchHit({ key: `PERFLOC${index}`, data: { abstractNote: text } }),
    )
    const headers = { 'Zotero-Server-ID': 'S1' }
    lane.mock.route('GET', /^\/api\/users\/0\/items(\/top)?$/, (_req, _res, helpers) =>
      helpers.json(hits.slice(0, 8), { ...headers, 'Total-Results': String(hits.length) }),
    )
    for (const hit of hits) {
      lane.mock.route('GET', `/api/users/0/items/${hit.key}`, (_req, _res, helpers) =>
        helpers.json(hit, headers),
      )
      lane.mock.route('GET', `/api/users/0/items/${hit.key}/children`, (_req, _res, helpers) =>
        helpers.json([], { ...headers, 'Total-Results': '0' }),
      )
    }

    const search = vi.spyOn(service, 'search')
    const read = LocalApiProvider.prototype.retrieveLocalEvidence
    let active = 0
    let peak = 0
    const retrieve = vi.spyOn(LocalApiProvider.prototype, 'retrieveLocalEvidence')
    retrieve.mockImplementation(async function (this: LocalApiProvider, request, signal) {
      active += 1
      peak = Math.max(peak, active)
      try {
        return await read.call(this, request, signal)
      } finally {
        active -= 1
      }
    })

    const result = await service.locatePassage(
      { scope: 'library', sessionId: 'perf', text },
      new AbortController().signal,
    )
    expect(result.candidates).toHaveLength(5)
    expect(search).toHaveBeenCalledOnce()
    expect(retrieve).toHaveBeenCalledTimes(8)
    expect(peak).toBeLessThanOrEqual(2)
    expect(lane.mock.requests).toHaveLength(baseline.locate.requests)
  })

  it('bounds a fixed archive extraction by image and markdown bytes', () => {
    const png = Uint8Array.from(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      ),
    )
    const markdown = '# Fixed archive\n\n![one](images/one.png)\n\n![two](images/two.png)\n'
    const archive = zipSync({
      'full.md': new TextEncoder().encode(markdown),
      'images/one.png': png,
      'images/two.png': png,
    })

    const extracted = extractParsedFiles(archive)
    expect(extracted.images).toHaveLength(baseline.archive.images)
    expect(extracted.images.reduce((total, image) => total + image.data.byteLength, 0)).toBe(
      baseline.archive.imageBytes,
    )
    expect(Buffer.byteLength(extracted.markdown, 'utf8')).toBe(baseline.archive.markdownBytes)
  })

  it('bounds fused candidates without loading a model', () => {
    const lexical = new Map([
      [0, 3],
      [1, 2],
      [2, 1],
    ])
    const semantic = new Map([
      [1, 0.9],
      [3, 0.8],
      [2, 0.7],
    ])
    const candidates = new Set([...lexical.keys(), ...semantic.keys()]).size
    const fused = fuseEvidenceRoutes(lexical, semantic)
    expect(candidates).toBeLessThanOrEqual(baseline.semantic.candidates)
    expect(fused).toHaveLength(baseline.semantic.fused)
  })
})
