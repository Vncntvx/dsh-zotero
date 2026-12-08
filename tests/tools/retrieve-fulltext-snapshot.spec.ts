import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { setupHostLane, expectValue, type HostLane } from '../helpers/lanes/host-lane.js'
import {
  RETRIEVE_ATTACHMENT,
  RETRIEVE_ATTACHMENT_CHILDREN,
  RETRIEVE_CHILDREN,
  RETRIEVE_PARENT,
  fulltextHit,
} from '../helpers/retrieve-fixtures.js'
import { attachmentRef } from '../helpers/server/keys.js'
import { serveFulltext, serveItemGraph } from '../helpers/server/serve.js'
import { deferred } from '../helpers/sync.js'
import type { ZoteroFulltextRetrieveResult } from '../../src/types.js'

const REF = attachmentRef(RETRIEVE_ATTACHMENT.key)
const request = {
  mode: 'fulltext',
  consistency: 'snapshot',
  source: { kind: 'ref', ref: REF },
} as const

let lane: HostLane
beforeEach(async () => {
  lane = await setupHostLane({ fulltextWindowChars: 8 })
  serveItemGraph(lane.mock, {
    parent: RETRIEVE_PARENT,
    children: RETRIEVE_CHILDREN,
    annotations: RETRIEVE_ATTACHMENT_CHILDREN,
    attachmentItem: RETRIEVE_ATTACHMENT,
    serverId: null,
  })
})

afterEach(async () => {
  await lane.teardown()
})

async function read(options: Record<string, unknown> = {}) {
  const result = expectValue(
    await lane.runTool('zotero_retrieve', { ...request, ...options }),
    'zotero_retrieve',
  )
  expect(result.value).toMatchObject({ mode: 'fulltext', fulltext: { text: expect.any(String) } })
  return (result.value as unknown as ZoteroFulltextRetrieveResult).fulltext
}

function next(page: ZoteroFulltextRetrieveResult['fulltext']) {
  return { start: page.nextStart, continuation: page.continuation }
}

describe('session fulltext snapshots', () => {
  it('rejects a complete snapshot read called directly through the service', async () => {
    const complete = { ...request, complete: true } as const
    await expect(lane.ctx.zotero.retrieve(complete)).rejects.toMatchObject({
      code: 'ZOTERO_INVALID_ARGUMENT',
    })
    expect(lane.mock.requests).toHaveLength(0)
  })

  it('stitches ten windows after three first-window requests, preserving UTF-16 pairs', async () => {
    const body = '🧬abcdef'.repeat(10)
    serveFulltext(lane.mock, RETRIEVE_ATTACHMENT.key, { content: body })
    let page = await read()
    const windows = [page.text]
    expect(lane.mock.requests).toHaveLength(3)
    while (page.isTruncated && windows.length <= 10) {
      expect(page.consistency).toBe('snapshot')
      page = await read(next(page))
      windows.push(page.text)
    }
    expect(page.isTruncated).toBe(false)
    expect(windows).toHaveLength(10)
    expect(windows.join('')).toBe(body)
    expect(lane.mock.requests).toHaveLength(3)
  })

  it('rejects other sessions and consistency modes before reading Zotero', async () => {
    serveFulltext(lane.mock, RETRIEVE_ATTACHMENT.key, { content: 'a'.repeat(32) })
    const snapshot = await read()
    const legacy = await read({ consistency: undefined })
    const initialRequests = lane.mock.requests.length
    const other = {
      id: 'other',
      session: {
        header: { id: 'other' },
        inheritedEventCount: 0,
        seq: 0,
        snapshotEvents: () => [],
        eventAt: () => undefined,
        readonlyView() {
          return this
        },
      },
    } as unknown as Agent
    const rejected = await lane.runTool('zotero_retrieve', { ...request, ...next(snapshot) }, other)
    expect(rejected.error?.info).toMatchObject({ code: 'ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED' })
    const wrongMode = await lane.runTool('zotero_retrieve', {
      ...request,
      ...next(snapshot),
      consistency: undefined,
    })
    expect(wrongMode.isError).toBe(true)
    const wrongToken = await lane.runTool('zotero_retrieve', { ...request, ...next(legacy) })
    expect(wrongToken.error?.info).toMatchObject({ code: 'ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED' })
    expect(lane.mock.requests).toHaveLength(initialRequests)
  })

  it('supports concurrent continuations and rejects the least-recently used of five snapshots', async () => {
    serveFulltext(lane.mock, RETRIEVE_ATTACHMENT.key, { content: 'a'.repeat(32) })
    const first = await read()
    const second = await read()
    for (let index = 0; index < 2; index++) await read()
    expect(await Promise.all([read(next(first)), read(next(first))])).toEqual([
      expect.objectContaining({ start: 8, text: 'aaaaaaaa' }),
      expect.objectContaining({ start: 8, text: 'aaaaaaaa' }),
    ])
    await read()
    const rejected = await lane.runTool('zotero_retrieve', { ...request, ...next(second) })
    expect(rejected.error?.info).toMatchObject({ code: 'ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED' })
  })

  it('rechecks published artifacts and invalidates tokens when enrichment is withdrawn', async () => {
    let current = true
    const hit = fulltextHit('a'.repeat(32), REF)
    lane.ctx.zotero.setFulltextEnhancer({
      lookup: async (_input, _signal, observe) => {
        observe?.(() => current)
        return hit
      },
    })
    const revoked = await read()
    current = false
    let rejected = await lane.runTool('zotero_retrieve', { ...request, ...next(revoked) })
    expect(rejected.error?.info).toMatchObject({ code: 'ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED' })
    current = true
    const withdrawn = await read()
    lane.ctx.zotero.setFulltextEnhancer(undefined)
    rejected = await lane.runTool('zotero_retrieve', { ...request, ...next(withdrawn) })
    expect(rejected.error?.info).toMatchObject({ code: 'ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED' })
  })

  it('keeps a fixed ten-minute lifetime even after a successful continuation', async () => {
    const now = 1000
    const clock = vi.spyOn(performance, 'now').mockReturnValue(now)
    try {
      serveFulltext(lane.mock, RETRIEVE_ATTACHMENT.key, { content: 'a'.repeat(32) })
      const first = await read()
      clock.mockReturnValue(now + 599_999)
      const second = await read(next(first))
      clock.mockReturnValue(now + 600_000)
      const rejected = await lane.runTool('zotero_retrieve', { ...request, ...next(second) })
      expect(rejected.error?.info).toMatchObject({ code: 'ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED' })
    } finally {
      clock.mockRestore()
    }
  })

  it('rejects a continuation whose component goes away during publication validation', async () => {
    const started = deferred()
    const finish = deferred()
    const validate = vi.fn(async () => true)
    lane.ctx.zotero.setFulltextEnhancer({
      lookup: async (_input, _signal, observe) => {
        observe?.(validate)
        return fulltextHit('a'.repeat(32), REF)
      },
    })
    const page = await read()
    validate.mockImplementationOnce(async () => {
      started.resolve()
      await finish.promise
      return true
    })
    const continuation = lane.runTool('zotero_retrieve', { ...request, ...next(page) })
    await started.promise
    lane.ctx.zotero.setFulltextEnhancer(undefined)
    finish.resolve()
    const rejected = await continuation
    expect(rejected.error?.info).toMatchObject({ code: 'ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED' })
  })
})
