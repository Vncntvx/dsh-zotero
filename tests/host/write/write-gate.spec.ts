import { WRITE_SERVER_ID as SERVER_ID } from '../../helpers/server/keys.js'
/** The service write seam's approval, capability, and owner-principal gates. */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { TOOL_ABORTED } from '@deepseek-ai/dsh-tools'
import type {
  AskUserQuestionAnswer,
  AskUserQuestionItem,
  AskUserQuestionRequest,
} from '@deepseek-ai/dsh-user-questions'
import type { Options } from '../../../src/config.js'
import {
  ZOTERO_CAPABILITY_UNAVAILABLE,
  ZOTERO_WRITE_APPROVAL_UNAVAILABLE,
} from '../../../src/errors.js'
import type { ZoteroWriteCall } from '../../../src/write-call.js'
import { setupHostLane, type HostLane } from '../../helpers/lanes/host-lane.js'
import { itemJson } from '../../helpers/write-domain-fixtures.js'
import { MockZotero } from '../../helpers/mock-zotero.js'
import { zoteroError } from '../../helpers/provider-harness.js'
import {
  approvalAsks,
  resetApprovalStub,
  setApprovalOutcome,
  StubApproval,
} from '../../helpers/approval-stub.js'

const NEW_KEY = 'GATENOTE'

const script: string[][] = []
const asks: AskUserQuestionRequest[] = []
let noApprovalService = false

/**
 * The smallest user-questions seam the gate can find: answers from a scripted
 * queue and records every ask, so a spec can assert what the user was shown.
 */
class RecordingQuestions extends Service {
  constructor(ctx: Context) {
    super(ctx, 'userQuestions')
  }

  async ask(request: AskUserQuestionRequest): Promise<AskUserQuestionAnswer> {
    asks.push(request)
    return {
      answers: request.questions.map((question: AskUserQuestionItem, index: number) => ({
        id: question.id,
        selected: script[index] ?? ['Apply'],
      })),
    }
  }
}

/** Standard write routes: identity probe, authorize dialog, item batch. */
function serveWrites(mock: MockZotero): void {
  mock.route('GET', '/api/', (_req, res, helpers) =>
    helpers.raw(200, { 'Zotero-Server-ID': SERVER_ID }, JSON.stringify({})),
  )
  mock.route('POST', '/api/local/authorize', (_req, res, helpers) =>
    helpers.raw(
      200,
      { 'Zotero-Server-ID': SERVER_ID },
      JSON.stringify({ key: 'C'.repeat(32), remember: true }),
    ),
  )
  mock.route('POST', '/api/users/0/items', (_req, res, helpers) =>
    helpers.raw(
      200,
      { 'Zotero-Server-ID': SERVER_ID, 'Last-Modified-Version': '7' },
      JSON.stringify({
        successful: {
          '0': {
            key: NEW_KEY,
            version: 7,
            data: {
              key: NEW_KEY,
              version: 7,
              itemType: 'note',
              note: '<p>x</p>',
              tags: [],
              collections: [],
              relations: { 'dc:relation': [] },
            },
          },
        },
        success: { '0': NEW_KEY },
        unchanged: {},
        failed: {},
      }),
    ),
  )
}

/** The lanes booted in the current test; the module-level afterEach closes them. */
const openLanes: HostLane[] = []

async function bootLane(
  config: Options,
  withQuestions = true,
  withApproval = true,
): Promise<HostLane> {
  const lane = await setupHostLane(config, {
    compose: async (ctx) => {
      if (withQuestions) await ctx.plugin(RecordingQuestions)
      if (withApproval && !noApprovalService) await ctx.plugin(StubApproval)
    },
  })
  openLanes.push(lane)
  return lane
}

let callCounter = 0

/** One asking write call, built the way a tool would build it. */
function callOf(plan: string, name = 'zotero_create_note'): ZoteroWriteCall {
  return {
    exec: {
      signal: new AbortController().signal,
      name,
      callId: ToolCallId(`write-gate-${++callCounter}`),
      agent: {} as never,
    },
    plan,
  }
}

/** The item-batch write requests the mock actually served. */
function itemWrites(mock: MockZotero): readonly { method: string; pathname: string }[] {
  return mock.requests.filter(
    (request) => request.method === 'POST' && request.pathname === '/api/users/0/items',
  )
}

beforeEach(() => {
  script.length = 0
  asks.length = 0
  resetApprovalStub()
  noApprovalService = false
})

afterEach(async () => {
  for (const lane of openLanes) await lane.teardown()
  openLanes.length = 0
})

describe('the write gate at the service seam', () => {
  it('asks the caller’s exact plan and writes only after approval', async () => {
    const lane = await bootLane({ writeEnabled: true })
    serveWrites(lane.mock)
    const plan = '**Create note**\n- parent: zotero://user/0/item/ITEMABC1\n'
    const result = await lane.ctx.zotero.createNote({ markdown: 'x' }, callOf(plan))

    expect(result).toMatchObject({ kind: 'applied', key: NEW_KEY, libraryVersion: 7 })
    expect(asks).toHaveLength(1)
    expect(asks[0]?.questions[0]?.detail).toBe(plan)
    expect(asks[0]?.questions[0]?.intent).toEqual({ kind: 'plan-review', approve: 'Apply' })
    expect(itemWrites(lane.mock)).toHaveLength(1)
  })

  it('writes nothing and contacts nothing when the plan is not approved', async () => {
    const lane = await bootLane({ writeEnabled: true })
    serveWrites(lane.mock)
    script[0] = ['Cancel']

    const result = await lane.ctx.zotero.createNote({ markdown: 'x' }, callOf('- plan'))

    expect(result).toEqual({ kind: 'declined' })
    expect(lane.mock.requests).toHaveLength(0)
  })

  it('fails closed when no channel can answer', async () => {
    const lane = await bootLane({ writeEnabled: true }, false)
    serveWrites(lane.mock)

    await zoteroError(
      lane.ctx.zotero.createNote({ markdown: 'x' }, callOf('- plan')),
      ZOTERO_WRITE_APPROVAL_UNAVAILABLE,
    )
    expect(lane.mock.requests).toHaveLength(0)
  })

  it('rejects a claimed owner submission without an owner Remote principal', async () => {
    const lane = await bootLane({ userWriteEnabled: true })
    const call = { ...callOf('- direct owner write'), source: 'owner-submitted' as const }

    await zoteroError(
      lane.ctx.zotero.createNote({ markdown: 'x' }, call),
      ZOTERO_WRITE_APPROVAL_UNAVAILABLE,
    )
    expect(asks).toHaveLength(0)
    expect(approvalAsks).toHaveLength(0)
    expect(lane.mock.requests).toHaveLength(0)
  })

  it('asks on every write, and a stale writeConfirm: false entry cannot opt out', async () => {
    const legacy = { writeEnabled: true, writeConfirm: false } as unknown as Options
    const lane = await bootLane(legacy)
    serveWrites(lane.mock)

    const result = await lane.ctx.zotero.createNote({ markdown: 'x' }, callOf('- plan'))

    expect(result).toMatchObject({ kind: 'applied', key: NEW_KEY })
    expect(asks).toHaveLength(1)
    expect(itemWrites(lane.mock)).toHaveLength(1)
  })

  it('answers the capability gate before the plan', async () => {
    const lane = await bootLane({})
    serveWrites(lane.mock)

    await zoteroError(
      lane.ctx.zotero.createNote({ markdown: 'x' }, callOf('- plan')),
      ZOTERO_CAPABILITY_UNAVAILABLE,
    )
    expect(asks).toHaveLength(0)
    expect(lane.mock.requests).toHaveLength(0)
  })

  it('gates every write method, not just note creation', async () => {
    const lane = await bootLane({ writeEnabled: true })
    serveWrites(lane.mock)
    const item = { library: { type: 'user', id: 0 }, kind: 'item', key: 'ITEMABC1' } as const
    lane.mock.route('GET', '/api/users/0/items/ITEMABC1', (_req, _res, h) =>
      h.json(itemJson('ITEMABC1', 7, { collections: [] }), {
        'Zotero-Server-ID': SERVER_ID,
        'Last-Modified-Version': '7',
      }),
    )
    lane.mock.route('GET', '/api/users/0/collections/top', (_req, _res, h) =>
      h.json([], {
        'Zotero-Server-ID': SERVER_ID,
        'Last-Modified-Version': '7',
        'Total-Results': '0',
      }),
    )
    const collection = 'zotero://user/0/collection/COLL1234'
    lane.mock.route('GET', '/api/users/0/collections/COLL1234', (_req, _res, helpers) =>
      helpers.json(
        { key: 'COLL1234', version: 7, data: { key: 'COLL1234', name: 'Field notes' } },
        { 'Zotero-Server-ID': SERVER_ID, 'Last-Modified-Version': '7' },
      ),
    )
    lane.mock.route('GET', '/api/users/0/collections/COLL1234/collections', (_req, _res, helpers) =>
      helpers.json([], {
        'Zotero-Server-ID': SERVER_ID,
        'Last-Modified-Version': '7',
        'Total-Results': '0',
      }),
    )
    lane.mock.route('GET', '/api/users/0/collections', (_req, _res, helpers) =>
      helpers.json(
        [
          {
            key: 'COLL1234',
            version: 7,
            data: { key: 'COLL1234', version: 7, name: 'Field notes' },
          },
        ],
        { 'Zotero-Server-ID': SERVER_ID, 'Last-Modified-Version': '7', 'Total-Results': '1' },
      ),
    )
    const plans = [
      '- tags plan',
      '- collections plan',
      '- create collection plan',
      '- delete collection plan',
      '- create item plan',
      '- update item plan',
      '- delete library tags plan',
      '- note plan',
    ]
    plans.forEach((_, index) => {
      script[index] = ['Cancel']
    })

    const results = [
      await lane.ctx.zotero.updateItemTags(
        { item, add: ['a'] },
        callOf(plans[0]!, 'zotero_update_item_tags'),
      ),
      await lane.ctx.zotero.updateItemCollections(
        { item, add: [collection] },
        callOf(plans[1]!, 'zotero_update_item_collections'),
      ),
      await lane.ctx.zotero.createCollection(
        { name: 'Field notes' },
        callOf(plans[2]!, 'zotero_create_collection'),
      ),
      await lane.ctx.zotero.deleteCollection(
        { collection },
        callOf(plans[3]!, 'zotero_delete_collection'),
      ),
      await lane.ctx.zotero.createItem(
        { itemType: 'book', title: 'T' },
        callOf(plans[4]!, 'zotero_create_item'),
      ),
      await lane.ctx.zotero.updateItem(
        { item, set: { title: 'T' } },
        callOf(plans[5]!, 'zotero_update_item'),
      ),
      await lane.ctx.zotero.deleteLibraryTags(
        { tags: ['a'] },
        callOf(plans[6]!, 'zotero_delete_library_tags'),
      ),
      await lane.ctx.zotero.createNote({ markdown: 'x' }, callOf(plans[7]!, 'zotero_create_note')),
    ]

    expect(results).toEqual(plans.map(() => ({ kind: 'declined' })))
    const details = asks.map((ask) => ask.questions[0]?.detail)
    expect(details[0]).toBe(plans[0])
    expect(details[1]).toBe(plans[1])
    expect(details[2]).toBe(plans[2])
    expect(details[3]).toContain(
      `${plans[3]}\n- Resolved target: ${collection}?server=${SERVER_ID}`,
    )
    expect(details[3]).toContain('- Target version: 7')
    expect(details[3]).toContain('- Library version: 7')
    expect(details[3]).toContain('- Exact descendants: none')
    expect(details.slice(4)).toEqual(plans.slice(4))
    expect(lane.mock.requests.every((request) => request.method === 'GET')).toBe(true)
  })
})

describe('the session approval policy gate', () => {
  it('auto-rejects under never without a plan card or any network', async () => {
    const lane = await bootLane({ writeEnabled: true })
    serveWrites(lane.mock)
    setApprovalOutcome('rejected') // what `approval/policy: never` settles every ask with

    const result = await lane.ctx.zotero.createNote({ markdown: 'x' }, callOf('- plan'))

    expect(result).toEqual({ kind: 'declined' })
    expect(approvalAsks).toHaveLength(1)
    expect(approvalAsks[0]?.toolName).toBe('zotero_create_note')
    expect(approvalAsks[0]?.reason).toBe('Zotero library write: zotero_create_note')
    expect(asks).toHaveLength(0)
    expect(lane.mock.requests).toHaveLength(0)
  })

  it('declines when the user rejects the permission ask', async () => {
    const lane = await bootLane({ writeEnabled: true })
    serveWrites(lane.mock)
    setApprovalOutcome('rejected')

    const result = await lane.ctx.zotero.createNote(
      { markdown: 'x' },
      callOf('- plan', 'zotero_update_item_tags'),
    )

    expect(result).toEqual({ kind: 'declined' })
    expect(approvalAsks[0]?.toolName).toBe('zotero_update_item_tags')
    expect(asks).toHaveLength(0)
    expect(lane.mock.requests).toHaveLength(0)
  })

  it('fails closed when the approval channel is unavailable', async () => {
    const lane = await bootLane({ writeEnabled: true })
    serveWrites(lane.mock)
    setApprovalOutcome('unavailable')

    await zoteroError(
      lane.ctx.zotero.createNote({ markdown: 'x' }, callOf('- plan')),
      ZOTERO_WRITE_APPROVAL_UNAVAILABLE,
    )
    expect(asks).toHaveLength(0)
    expect(lane.mock.requests).toHaveLength(0)
  })

  it('runs plan-review only after allowed-once', async () => {
    const lane = await bootLane({ writeEnabled: true })
    serveWrites(lane.mock)
    setApprovalOutcome('allowed-once')

    const result = await lane.ctx.zotero.createNote({ markdown: 'x' }, callOf('- plan'))

    expect(result).toMatchObject({ kind: 'applied', key: NEW_KEY })
    expect(approvalAsks).toHaveLength(1)
    expect(approvalAsks[0]?.callId).toBeDefined()
    expect(asks).toHaveLength(1)
    expect(itemWrites(lane.mock)).toHaveLength(1)
  })

  it('fails closed when no approval service is composed', async () => {
    noApprovalService = true
    const lane = await bootLane({ writeEnabled: true })
    serveWrites(lane.mock)

    await zoteroError(
      lane.ctx.zotero.createNote({ markdown: 'x' }, callOf('- plan')),
      ZOTERO_WRITE_APPROVAL_UNAVAILABLE,
    )
    expect(approvalAsks).toHaveLength(0)
    expect(asks).toHaveLength(0)
    expect(itemWrites(lane.mock)).toHaveLength(0)
  })

  it('reports a cancelled permission ask as the harness abort, not a decline', async () => {
    const lane = await bootLane({ writeEnabled: true })
    serveWrites(lane.mock)
    setApprovalOutcome('cancelled')

    await expect(
      lane.ctx.zotero.createNote({ markdown: 'x' }, callOf('- plan')),
    ).rejects.toMatchObject({ code: TOOL_ABORTED })
    expect(asks).toHaveLength(0)
    expect(lane.mock.requests).toHaveLength(0)
  })
})
