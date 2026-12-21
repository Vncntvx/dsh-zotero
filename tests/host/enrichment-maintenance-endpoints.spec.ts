/** Batch and index management through the pinned Harness Gateway. */
import { randomUUID } from 'node:crypto'
import { JobId } from '@deepseek-ai/dsh-jobs'
import type { ZoteroBatchParseFrame } from '../../src/contract.ts'
import { afterEach, expect, it, vi } from 'vitest'
import { attachment, listingVersionHeaders } from '../helpers/server/objects.ts'
import { serveJson } from '../helpers/server/serve.ts'
import {
  endpointFixture,
  OTHER,
  OWNER,
  RESULT,
  type EndpointFixture,
} from './support/enrichment-parse-endpoints.ts'

let fixture: EndpointFixture | undefined
afterEach(async () => {
  await fixture?.dispose()
  fixture = undefined
})

it('streams authorized batch snapshots without exposing failure pages or admitting another parse', async () => {
  const world = (fixture = await endpointFixture({ holdResult: true }))
  const abort = new AbortController()
  const open = (sessionId: string) =>
    world.ctx.typertGateway.stream({
      namespace: 'zotero',
      method: 'watchBatchParse',
      args: { request: { sessionId } },
      peer: world.guest,
      signal: abort.signal,
    })
  world.grant(OWNER, ['watchBatchParse', 'batchParseStatus'])
  await expect(open(OTHER)).rejects.toMatchObject({ code: 'remote-access/denied' })
  const iterator = ((await open(OWNER)) as AsyncIterable<ZoteroBatchParseFrame>)[
    Symbol.asyncIterator
  ]()
  try {
    expect(await iterator.next()).toEqual({ done: false, value: { batch: null } })
    const headers = { ...listingVersionHeaders(), 'Total-Results': '1' }
    serveJson(world.lane.mock, '/api/users/0/collections', [], headers)
    serveJson(world.lane.mock, '/api/users/0/items', [attachment()], headers)
    const catalog = (await world.invoke('batchPdfCatalog', {
      sessionId: OWNER,
      kind: 'pdfs',
      source: { library: { type: 'user', id: 0 } },
      query: '',
      offset: 0,
    })) as { catalogId: string }
    const operationId = randomUUID()
    await world.invoke('startBatchParse', {
      sessionId: OWNER,
      operationId,
      catalogId: catalog.catalogId,
      selection: { all: true, refs: [] },
    })
    const running = await iterator.next()
    expect(running.value).toMatchObject({ batch: { operationId, state: 'running', total: 1 } })
    expect(running.value.batch).not.toHaveProperty('failures')
    expect(running.value.batch.current).not.toHaveProperty('ref')
    await expect(
      world.invoke(
        'batchParseStatus',
        { sessionId: OWNER, operationId: randomUUID(), offset: 0 },
        world.guest,
      ),
    ).rejects.toThrow('No matching')

    world.grant(OWNER, ['batchParseStatus'])
    world.http.releaseResult()
    await expect(iterator.next()).rejects.toMatchObject({ code: 'remote-access/denied' })
    expect(world.http.calls.filter(({ init }) => init.method === 'POST')).toHaveLength(1)
  } finally {
    world.http.releaseResult()
    abort.abort()
    await iterator.return?.()
  }
})

it('authorizes batch actions by session and publishes a selected PDF to FTS5 through the existing MinerU path', async () => {
  const world = (fixture = await endpointFixture())
  const methods = [
    'batchPdfCatalog',
    'startBatchParse',
    'batchParseStatus',
    'parsedIndexStatus',
    'rebuildParsedIndex',
  ] as const
  world.grant(OWNER, methods)
  const request = {
    sessionId: OWNER,
    kind: 'pdfs',
    source: { library: { type: 'user', id: 0 } },
    query: '',
    offset: 0,
  }
  await expect(
    world.invoke('batchPdfCatalog', { ...request, sessionId: OTHER }, world.guest),
  ).rejects.toMatchObject({
    code: 'remote-access/denied',
  })
  const headers = { ...listingVersionHeaders(), 'Total-Results': '1' }
  serveJson(world.lane.mock, '/api/users/0/collections', [], headers)
  serveJson(world.lane.mock, '/api/users/0/items', [attachment()], headers)
  const catalog = (await world.invoke('batchPdfCatalog', request, world.guest)) as {
    catalogId: string
    total: number
  }
  expect(catalog.total).toBe(1)
  expect(world.http.calls).toEqual([])
  const admission = {
    sessionId: OWNER,
    catalogId: catalog.catalogId,
    operationId: randomUUID(),
    selection: { all: true, refs: [] },
  }
  await expect(world.invoke('startBatchParse', admission, world.guest)).resolves.toMatchObject({
    total: 1,
  })
  await world.http.activity.when(() => world.http.calls.some(({ url }) => url === RESULT))
  const parseJob = world.started.mock.results[0]?.value
  expect(parseJob).toBeDefined()
  await expect(world.ctx.jobs.wait(parseJob!, 10_000, OWNER)).resolves.toMatchObject({
    status: 'completed',
  })
  await vi.waitFor(async () => {
    await expect(
      world.invoke('batchParseStatus', { sessionId: OWNER, offset: 0 }, world.guest),
    ).resolves.toMatchObject({
      state: 'completed',
      parsed: 1,
      failed: 0,
    })
  })
  await expect(
    world.invoke('parsedIndexStatus', { sessionId: OWNER }, world.guest),
  ).resolves.toMatchObject({ indexed: 1, total: 1 })
  const { jobId } = (await world.invoke(
    'rebuildParsedIndex',
    { sessionId: OWNER },
    world.guest,
  )) as { jobId: string }
  await expect(world.ctx.jobs.wait(JobId(jobId), 5000, OWNER)).resolves.toMatchObject({
    status: 'completed',
  })
  await expect(
    world.invoke('parsedIndexStatus', { sessionId: OWNER }, world.guest),
  ).resolves.toMatchObject({
    indexed: 1,
    total: 1,
    rebuild: { state: 'completed', jobId },
  })
  expect(world.http.calls.filter((call) => call.init.method === 'POST')).toHaveLength(1)
})

it('keeps the entire PDF snapshot across filters and rejects exclusions outside it', async () => {
  const world = (fixture = await endpointFixture({ holdResult: true }))
  const headers = { ...listingVersionHeaders(), 'Total-Results': '2' }
  serveJson(world.lane.mock, '/api/users/0/collections', [], headers)
  serveJson(
    world.lane.mock,
    '/api/users/0/items',
    [
      attachment({ data: { title: 'River paper' } }),
      attachment({ key: 'ATTACH02', data: { title: 'Soil paper' } }),
    ],
    headers,
  )
  const invoke = world.invoke
  const query = { sessionId: OWNER, kind: 'pdfs', offset: 0, query: 'river' }
  const { catalogId, rows } = (await invoke('batchPdfCatalog', {
    ...query,
    source: { library: { type: 'user', id: 0 } },
  })) as { catalogId: string; rows: readonly { ref: string }[] }
  expect(rows).toHaveLength(1)
  await expect(
    invoke('batchPdfCatalog', { ...query, query: 'soil', source: { catalogId } }),
  ).resolves.toMatchObject({ total: 2, matching: 1, rows: [{ title: 'Soil paper' }] })
  await expect(
    invoke('batchPdfCatalog', { ...query, sessionId: OTHER, source: { catalogId } }),
  ).rejects.toThrow('listing expired')
  const operationId = randomUUID()
  const start = { sessionId: OWNER, operationId, catalogId }
  await expect(
    invoke('startBatchParse', { ...start, selection: { all: true, refs: ['not in catalog'] } }),
  ).rejects.toThrow('Select at least one PDF')
  expect(world.http.calls).toEqual([])
  await expect(
    invoke('startBatchParse', { ...start, selection: { all: false, refs: [rows[0]!.ref] } }),
  ).resolves.toMatchObject({ total: 1 })
  await expect(
    invoke('cancelBatchParse', { sessionId: OWNER, operationId: randomUUID() }),
  ).rejects.toThrow('No matching')
  await expect(
    invoke('cancelBatchParse', { sessionId: OWNER, operationId }),
  ).resolves.toMatchObject({ state: 'stopping' })
})
