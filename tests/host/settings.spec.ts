import { resultStorage } from '../helpers/result-storage.ts'
/**
 * Live configuration: the entry applies at boot, violating commits are
 * vetoed before they land, and volatile commits rebuild the structural
 * surface without remounting.
 *
 * Every schema field is `volatile`, so the settings page edits the running
 * fiber's references: `internal/config` vetoes a commit the schema alone
 * cannot refuse (loopback-only baseUrl, positive limits), and
 * `loader/volatile-update` rebuilds transport and reconciles the write tools
 * on the same service instance. The tests drive that contract the way the
 * loader does (committed references plus the update event) through public
 * seams only (`fiber.config` references, cosmokit's volatile helpers, and
 * cordis waterfall/emit).
 */

import { afterEach, describe, expect, it } from 'vitest'
import { volatileEntries } from '@deepseek-ai/cosmokit'
import { ZOTERO_PROVIDER_UNAVAILABLE } from '../../src/errors.js'
import { ZOTERO_WRITE_TOOL_NAMES } from '../../src/constants.js'
import { intRangeArgumentMessage } from '../../src/tools/validate.js'
import {
  commitLive,
  expectValue,
  type HostLane,
  setupHostLane,
} from '../helpers/lanes/host-lane.js'

let lane: HostLane | undefined

afterEach(async () => {
  await lane?.ctx.fiber.dispose()
  await lane?.teardown()
  lane = undefined
})

describe('live configuration', () => {
  it('applies the composition entry at boot', async () => {
    lane = await setupHostLane({ baseUrl: 'http://127.0.0.1:1/api' })
    const scope = lane.ctx.zotero
    expect(scope.config.baseUrl).toBe('http://127.0.0.1:1/api')
    expect(scope.config.timeoutMs).toBe(5000)
    expect(scope.config.maxSearchResults).toBe(20)
  })

  it('vetoes a commit that violates the config constraints', async () => {
    lane = await setupHostLane({ baseUrl: 'http://127.0.0.1:1/api' })
    const { zoteroFiber } = lane
    // `ctx.plugin()` returns a prototype-linked face; the waterfall itself is
    // dispatched with the real fiber (`vendor/cordis/src/fiber.ts:676-679`),
    // which is the identity the service's veto registered on.
    expect(() =>
      zoteroFiber.ctx.waterfall('internal/config', zoteroFiber.ctx.fiber, () => ({
        baseUrl: 'http://example.com/api',
      })),
    ).toThrow(/loopback/)
    expect(lane.ctx.zotero.config.baseUrl).toBe('http://127.0.0.1:1/api')
  })

  it('passes a valid commit through the veto untouched', async () => {
    lane = await setupHostLane({ baseUrl: 'http://127.0.0.1:1/api' })
    const { zoteroFiber } = lane
    const raw = { baseUrl: 'http://127.0.0.1:1/api', timeoutMs: 7000 }
    // The waterfall returns the resolved config with volatile references;
    // the veto must preserve the submitted values in those references.
    const resolved = zoteroFiber.ctx.waterfall('internal/config', zoteroFiber.ctx.fiber, () => raw)
    const refs = new Map(volatileEntries(resolved).map(({ path, ref }) => [path.join('.'), ref]))
    expect(refs.get('baseUrl')?.get()).toBe(raw.baseUrl)
    expect(refs.get('timeoutMs')?.get()).toBe(raw.timeoutMs)
  })

  it('live-applies a baseUrl edit by rebuilding the transport', async () => {
    lane = await setupHostLane({ baseUrl: 'http://127.0.0.1:1/api' })
    lane.mock.route('GET', '/api/', (req, res, helpers) =>
      helpers.json({}, { 'Zotero-Server-ID': 'S1', 'Zotero-API-Version': '3' }),
    )
    const { ctx, mock } = lane
    expect((await ctx.zotero.status()).connected).toBe(false)
    await commitLive(lane as HostLane, { baseUrl: mock.baseUrl })
    expect(ctx.zotero.config.baseUrl).toBe(mock.baseUrl)
    const status = await ctx.zotero.status()
    expect(status.connected).toBe(true)
    expect(status.serverId).toBe('S1')
    expect(mock.requests.length).toBeGreaterThan(0)
  })

  it('keeps the service instance identity across transport rebuilds', async () => {
    // Volatile commits rebuild transport on the same ZoteroService instance,
    // not replacing the service.
    lane = await setupHostLane({ baseUrl: 'http://127.0.0.1:1/api' })
    const diagnostics = lane.ctx.zotero.diagnostics
    await commitLive(lane as HostLane, { timeoutMs: 7000, maxSearchResults: 5 })
    expect(lane.ctx.zotero.config.timeoutMs).toBe(7000)
    expect(lane.ctx.zotero.config.maxSearchResults).toBe(5)
    expect(lane.ctx.zotero.diagnostics).toBe(diagnostics)
  })

  it('live-applies a provider selection change without rebuilding the transport', async () => {
    lane = await setupHostLane()
    // `provider` is a live lookup in `resolveProvider()`; it is not a
    // transport key, so the edit must land through the entry read alone.
    await commitLive(lane as HostLane, { provider: 'missing' })
    await expect(
      lane.ctx.zotero.search(
        {
          scope: { kind: 'library' },
          mode: 'metadata',
          sort: 'dateModified',
          direction: 'desc',
          offset: 0,
          limit: 5,
        },
        undefined,
        { includeSupplemental: false },
      ),
    ).rejects.toMatchObject({ code: ZOTERO_PROVIDER_UNAVAILABLE })
    await commitLive(lane as HostLane, { provider: 'local' })
    expect(lane.ctx.zotero.config.provider).toBe('local')
  })

  it('live-applies writePersistKey without rebuilding the transport', async () => {
    lane = await setupHostLane({ writeEnabled: true })
    const diagnostics = lane.ctx.zotero.diagnostics
    await commitLive(lane as HostLane, { writePersistKey: false })
    expect(lane.ctx.zotero.config.writePersistKey).toBe(false)
    expect(lane.ctx.zotero.diagnostics).toBe(diagnostics)
    expect(lane.tool('zotero_create_note')).toBeDefined()
  })

  it('live-applies a tool validation limit', async () => {
    lane = await setupHostLane({ baseUrl: 'http://127.0.0.1:1/api' })
    const definition = lane.tool('zotero_search')
    await commitLive(lane as HostLane, { maxSearchResults: 5 })
    expect(lane.tool('zotero_search')).toBe(definition)
    const { tools } = await lane.ctx.systemPrompt.assemble()
    expect(tools.find(({ name }) => name === 'zotero_search')?.description).toContain('limit: 1–5')
    const result = await lane.runTool('zotero_search', { query: 'x', limit: 10 })
    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect((result.content[0] as { text: string }).text).toContain(
      `${intRangeArgumentMessage('limit', 10, 1, 5)}. Set limit <= 5 and use offset for the next page.`,
    )
  })

  it('registers and retires the write tools as writeEnabled flips', async () => {
    lane = await setupHostLane()
    expect(lane.tool('zotero_create_note')).toBeUndefined()
    for (const name of ZOTERO_WRITE_TOOL_NAMES) expect(lane.tool(name)).toBeUndefined()
    await commitLive(lane as HostLane, { writeEnabled: true })
    for (const name of ZOTERO_WRITE_TOOL_NAMES) expect(lane.tool(name)).toBeDefined()
    await commitLive(lane as HostLane, { writeEnabled: false })
    for (const name of ZOTERO_WRITE_TOOL_NAMES) expect(lane.tool(name)).toBeUndefined()
  })

  it('does not let a write-enabled listener veto the committed registration state', async () => {
    lane = await setupHostLane()
    const dispose = lane.ctx.on('zotero/write-enabled', () => {
      throw new Error('listener boom')
    })
    try {
      await commitLive(lane as HostLane, { writeEnabled: true })
      expect(lane.ctx.zotero.config.writeEnabled).toBe(true)
      expect(lane.tool('zotero_create_note')).toBeDefined()
      expect(lane.ctx.zotero.writeSurfaceEnabled()).toBe(false)
      const status = await lane.ctx.zotero.status(AbortSignal.timeout(1000))
      expect(status.writeSurface).toEqual({
        state: 'degraded',
        code: 'ZOTERO_WRITE_SURFACE_FAILED',
      })
      const refused = await lane.runTool('zotero_create_note', { markdown: 'x' })
      expect(refused.isError).toBe(true)
      if (!refused.isError) throw new Error('unreachable')
      expect((refused.content[0] as { text: string }).text).toContain(
        'Zotero writes are unavailable',
      )
    } finally {
      dispose()
    }
  })

  it('keeps a listener failure latched across a transport failure and retries the listener', async () => {
    lane = await setupHostLane()
    const service = lane.ctx.zotero
    const original = service['buildTransport'].bind(service)
    const signal = AbortSignal.timeout(1000)
    let notifications = 0
    let failListener = true
    const dispose = lane.ctx.on('zotero/write-enabled', () => {
      notifications += 1
      if (failListener) throw new Error('listener unavailable')
    })
    try {
      await commitLive(lane, { writeEnabled: true })
      service['buildTransport'] = () => {
        throw new Error('transport unavailable')
      }
      await commitLive(lane, { timeoutMs: 999 })
      expect(await service.status(signal)).toMatchObject({
        transport: { state: 'failed' },
        writeSurface: { state: 'degraded' },
      })
      expect(notifications).toBe(2)
      expect(service.writeSurfaceEnabled()).toBe(false)
      expect(lane.tool('zotero_create_note')).toBeUndefined()
      service['buildTransport'] = original
      await commitLive(lane, { timeoutMs: 5_000 })
      expect(notifications).toBe(3)
      expect(service.writeSurfaceEnabled()).toBe(false)
      expect(lane.tool('zotero_create_note')).toBeDefined()
      expect((await service.status(signal)).transport).toBeUndefined()
      failListener = false
      await commitLive(lane, { timeoutMs: 5_000 })
      expect(notifications).toBe(4)
      expect(service.writeSurfaceEnabled()).toBe(true)
    } finally {
      service['buildTransport'] = original
      dispose()
    }
  })

  it('retires write tools during a transport failure and restores them on recovery', async () => {
    lane = await setupHostLane({ writeEnabled: true })
    const service = lane.ctx.zotero
    const original = service['buildTransport'].bind(service)
    try {
      expect(service.writeSurfaceEnabled()).toBe(true)
      expect(lane.tool('zotero_create_note')).toBeDefined()
      service['buildTransport'] = () => {
        throw new Error('transport unavailable')
      }
      await commitLive(lane, { timeoutMs: 999 })
      expect(service.writeSurfaceEnabled()).toBe(false)
      expect(lane.tool('zotero_create_note')).toBeUndefined()
      service['buildTransport'] = original
      await commitLive(lane, { timeoutMs: 5_000 })
      expect(service.writeSurfaceEnabled()).toBe(true)
      expect(lane.tool('zotero_create_note')).toBeDefined()
    } finally {
      service['buildTransport'] = original
    }
  })

  it('live-applies result budgets without truncating the underlying data', async () => {
    lane = await setupHostLane(
      { maxInlineResultBytes: 65536 },
      {
        compose: async (ctx) => {
          resultStorage(ctx)
        },
      },
    )
    lane.mock.route('GET', '/api/', (req, res, helpers) =>
      helpers.json({}, { 'Zotero-Server-ID': 'S1', 'Zotero-API-Version': '3' }),
    )
    lane.mock.route('GET', '/api/users/0/items/ABCD1234', (req, res, helpers) =>
      helpers.json(
        {
          key: 'ABCD1234',
          version: 1,
          links: {
            self: {
              href: `${lane?.mock.baseUrl}/users/0/items/ABCD1234`,
              type: 'application/json',
            },
          },
          data: {
            itemType: 'journalArticle',
            title: 'Paper Title',
            abstractNote: 'A'.repeat(4000),
          },
        },
        { 'Zotero-Server-ID': 'S1' },
      ),
    )

    const initial = expectValue(
      await lane.runTool('zotero_get', { ref: 'zotero://user/0/item/ABCD1234' }),
      'zotero_get',
    )
    expect(initial.value).toMatchObject({
      abstract: 'A'.repeat(4000),
      abstractTruncated: false,
    })

    await commitLive(lane as HostLane, { maxInlineResultBytes: 2048 })
    expect(lane.ctx.zotero.config.maxInlineResultBytes).toBe(2048)

    const updated = expectValue(
      await lane.runTool('zotero_get', { ref: 'zotero://user/0/item/ABCD1234' }),
      'zotero_get',
    )
    expect(updated.value).toEqual(initial.value)
    expect(updated.meta).toMatchObject({
      researchAbstract: { text: expect.stringMatching(/^A+$/) },
    })
    expect(updated.content.some((block) => block.type === 'file')).toBe(true)
  })

  it('live-applies the scope-listing TTL without rebuilding the transport', async () => {
    // The TTL is a provider limit, not a transport key: `touchesTransport` is
    // pinned false for it in the unit lane, and the local lane proves the
    // directory comparison reads the committed value. This case pins the host
    // wiring between them: the volatile commit reaches the config the
    // provider's live limits getter projects.
    lane = await setupHostLane({ scopeListingTtlMs: 30_000 })
    const diagnostics = lane.ctx.zotero.diagnostics
    await commitLive(lane as HostLane, { scopeListingTtlMs: 60_000 })
    expect(lane.ctx.zotero.config.scopeListingTtlMs).toBe(60_000)
    expect(lane.ctx.zotero.diagnostics).toBe(diagnostics)
  })
})
