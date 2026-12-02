/** The two management endpoints keep session authorization and full cleanup on the host. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EnrichmentService } from '../../src/enrichment/service.ts'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { parseDomain } from './support/enrichment-parse-domain.ts'
import { ARTIFACT, CACHE_KEY, SOURCE_RECORD } from './support/enrichment-artifacts.ts'
import { collectStream, deferred } from '../helpers/sync.ts'
import { endpointFixture, OWNER } from './support/enrichment-parse-endpoints.ts'

const owned: ReturnType<typeof parseDomain>[] = []
function domain() {
  const value = parseDomain()
  owned.push(value)
  return value
}
afterEach(async () => {
  await Promise.all(owned.splice(0).map(async (value) => await value.dispose()))
})

function service(world: ReturnType<typeof parseDomain>, allowed: boolean) {
  world.ctx.provide('remoteAccess', {
    allows: vi.fn(() => allowed),
  } as never)
  return new EnrichmentService(
    world.ctx,
    {},
    {
      client: world.deps.client,
      store: async () => world.store,
      parse: vi.fn(async () => {
        throw new Error('management must not parse')
      }),
    },
  )
}

describe('management endpoints', () => {
  it('dispatches the batch as one strict Gateway stream', async () => {
    const fixture = await endpointFixture()
    try {
      const stream = await fixture.ctx.typertGateway.wireStream.open(
        'zotero/discardParsedDocuments',
        { args: { request: { sessionId: OWNER, artifactIds: [CACHE_KEY] } } },
        (async function* () {})(),
        fixture.owner,
        AbortSignal.any([]),
      )
      expect(await collectStream(stream)).toEqual([
        { artifactId: CACHE_KEY, result: { kind: 'missing' } },
      ])
    } finally {
      await fixture.dispose()
    }
  })

  it('lists and discards a committed artifact for an authorized session', async () => {
    const world = domain()
    await world.store.put(CACHE_KEY, ARTIFACT)
    await world.store.putSources(['c'.repeat(64)], SOURCE_RECORD)
    const endpoint = service(world, true)
    const list = await endpoint.listParsedDocuments(
      { sessionId: 's1', offset: 0, limit: 50 },
      new AbortController().signal,
    )
    expect(list.total).toBe(1)
    expect(list.rows[0]!.artifactId).toBe(CACHE_KEY)
    const discarded = await endpoint.discardParsedDocument(
      { sessionId: 's1', artifactId: CACHE_KEY },
      new AbortController().signal,
    )
    expect(discarded.kind).toBe('discarded')
    expect(await world.store.get(CACHE_KEY)).toBeUndefined()
  })

  it('refuses both endpoints when the session is not authorized', async () => {
    const world = domain()
    const endpoint = service(world, false)
    const signal = new AbortController().signal
    await expect(
      endpoint.listParsedDocuments({ sessionId: 's1', offset: 0, limit: 50 }, signal),
    ).rejects.toBeInstanceOf(RemoteError)
    await expect(
      endpoint.discardParsedDocument({ sessionId: 's1', artifactId: CACHE_KEY }, signal),
    ).rejects.toBeInstanceOf(RemoteError)
  })

  it('streams independent outcomes for existing and missing artifacts', async () => {
    const world = domain()
    await world.store.put(CACHE_KEY, ARTIFACT)
    const missing = 'e'.repeat(64)
    const endpoint = service(world, true)
    const result = await collectStream(
      endpoint.discardParsedDocuments(
        { sessionId: 's1', artifactIds: [missing, CACHE_KEY] },
        AbortSignal.any([]),
      ),
    )
    expect(result).toEqual(
      expect.arrayContaining([
        { artifactId: missing, result: { kind: 'missing' } },
        {
          artifactId: CACHE_KEY,
          result: { kind: 'discarded', removedAliases: 0, removedReceipts: 0 },
        },
      ]),
    )
    expect(result).toHaveLength(2)
    expect(await world.store.get(CACHE_KEY)).toBeUndefined()
  })

  it('shares four discard slots across batches and skips queued work after cancellation', async () => {
    const world = domain()
    const endpoint = service(world, true)
    const entered = deferred<void>()
    const release = deferred<void>()
    const controller = new AbortController()
    const group = world.store.groupByArtifact.bind(world.store)
    const lookup = vi.spyOn(world.store, 'groupByArtifact').mockImplementation(async () => {
      if (lookup.mock.calls.length === 4) entered.resolve()
      await release.promise
      return await group()
    })
    const ids = Array.from({ length: 10 }, (_, i) => String(i).repeat(64))
    const first = expect(
      collectStream(
        endpoint.discardParsedDocuments(
          { sessionId: 's1', artifactIds: ids.slice(0, 5) },
          controller.signal,
        ),
      ),
    ).rejects.toMatchObject({ name: 'AbortError' })
    const second = expect(
      collectStream(
        endpoint.discardParsedDocuments(
          { sessionId: 's1', artifactIds: ids.slice(5) },
          controller.signal,
        ),
      ),
    ).rejects.toMatchObject({ name: 'AbortError' })
    try {
      await entered.promise
      expect(lookup).toHaveBeenCalledTimes(4)
    } finally {
      controller.abort()
      release.resolve()
    }
    await Promise.all([first, second])
    expect(lookup).toHaveBeenCalledTimes(4)
  })
})
