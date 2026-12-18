import { WRITE_SERVER_ID as SERVER_ID } from '../../helpers/server/keys.js'
/**
 * `zotero_update_item`, the metadata correction tool: every refusal its
 * argument layer raises before a PATCH exists (empty `set`, unknown field,
 * blank value), the plan it shows, the receipt arms, and the card titles:
 * including the arm that claims nothing when the meta never arrived.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { definition, ok, refusal as refusalText } from '../support/tool-result.js'
import { type HostLane, expectValue, setupHostLane } from '../../helpers/lanes/host-lane.js'
import { approvalLane, ApprovingQuestions, StubApproval } from '../../helpers/approval-stub.js'
import { serveItemRead } from '../../helpers/write-domain-fixtures.js'
import { parseRef } from '../../../src/refs.js'
import {
  WRITE_APPROVAL_UNAVAILABLE_MESSAGE,
  writeLibraryUnsupportedMessage,
  writeListEmptyMessage,
  writeNonBlankMessage,
} from '../../../src/errors.js'
import { updateItemPlan } from '../../../src/tools/update-item.js'

const REF = 'zotero://user/0/item/ITEMABC1'

let lane: HostLane

beforeEach(async () => {
  lane = await setupHostLane({ writeEnabled: true })
})

afterEach(async () => {
  await lane.teardown()
})

const refusal = (args: Record<string, unknown>) => refusalText(lane, 'zotero_update_item', args)

describe('zotero_update_item argument refusals', () => {
  it('refuses an empty field set, named per shape', async () => {
    expect(await refusal({ ref: REF, expectedVersion: 10, set: {} })).toContain(
      writeListEmptyMessage('set'),
    )
    expect(lane.mock.requests.filter((r) => r.method === 'PATCH')).toHaveLength(0)
  })

  it('requires a version and an explicit operation', async () => {
    expect(await refusal({ ref: REF, clear: ['url'] })).toContain(
      'missing required property "expectedVersion"',
    )
    expect(await refusal({ ref: REF, expectedVersion: 10 })).toContain('Provide set or clear')
    expect(lane.mock.requests.filter((r) => r.method === 'PATCH')).toHaveLength(0)
  })

  it('refuses a field outside the closed set at the parameter schema', async () => {
    // The schema's `set` is `additionalProperties: false` over exactly the
    // updatable fields, so an undeclared name never reaches the request body.
    const text = await refusal({ ref: REF, expectedVersion: 10, set: { abstractNotes: 'x' } })
    expect(text).toContain('"set.abstractNotes"')
    expect(text).toContain('additionalProperties: false')
    expect(lane.mock.requests.filter((r) => r.method === 'PATCH')).toHaveLength(0)
  })

  it('refuses a blank field value', async () => {
    expect(await refusal({ ref: REF, expectedVersion: 10, set: { date: '   ' } })).toContain(
      writeNonBlankMessage('set.date'),
    )
    expect(lane.mock.requests.filter((r) => r.method === 'PATCH')).toHaveLength(0)
  })

  it('refuses a group-library ref: the write domain is personal-library only', async () => {
    expect(
      await refusal({
        ref: 'zotero://group/7/item/ITEMABC1',
        expectedVersion: 10,
        set: { date: '2026' },
      }),
    ).toContain(writeLibraryUnsupportedMessage({ type: 'group', id: 7 }))
    expect(lane.mock.requests.filter((r) => r.method === 'PATCH')).toHaveLength(0)
  })
})

describe('updateItemPlan', () => {
  it('lists each field it is about to set', () => {
    const plan = updateItemPlan({
      ref: REF,
      expectedVersion: 10,
      set: { title: '  New title  ', date: '2026' },
    })
    expect(plan).toContain('- Item: zotero://user/0/item/ITEMABC1')
    expect(plan).toContain('- title: New title')
    expect(plan).toContain('- date: 2026')
    expect(plan).toContain('an invalid field refuses the write before any PATCH')
  })

  it('states no fields when the caller sent an empty set or omitted set', () => {
    const plan = updateItemPlan({ ref: REF, expectedVersion: 10, set: {} })
    expect(plan).not.toContain('- title:')
    expect(plan).not.toContain('- date:')
    expect(plan).toContain('- Item: zotero://user/0/item/ITEMABC1')
    const omitted = updateItemPlan({
      ref: REF,
      expectedVersion: 10,
      set: undefined as unknown as Record<string, string>,
    })
    expect(omitted).toContain('- Item: zotero://user/0/item/ITEMABC1')
  })
})

describe('zotero_update_item presentation', () => {
  const ARGS = { ref: REF, expectedVersion: 10, set: { date: '2026' } }
  const tool = () => definition(lane, 'zotero_update_item')

  it('renders the receipt with and without a served-by line', () => {
    const served = tool().output.render(ARGS, {
      kind: 'applied',
      ref: REF,
      version: 21,
      changed: ['title', 'date'],
      libraryVersion: 21,
      serverId: SERVER_ID,
    })[0] as { text: string }
    expect(served.text).toContain(`Updated ${REF} (version 21); changed title, date.`)
    expect(served.text).toContain(`Library version: 21 (served by ${SERVER_ID})`)
    const unserved = tool().output.render(
      { ref: REF },
      {
        kind: 'applied',
        ref: REF,
        version: 4,
        changed: ['date'],
        libraryVersion: 4,
      },
    )[0] as { text: string }
    expect(unserved.text).toContain('Library version: 4')
    expect(unserved.text).not.toContain('served by')
    expect(tool().output.render(ARGS, { kind: 'declined' })[0]).toEqual({
      type: 'text',
      text: 'Declined: the write was not approved. Nothing was written.',
    })
  })

  it('names the card for every settle state', () => {
    const present = tool().presentResult!
    expect(present(ARGS, ok({ kind: 'declined' }))).toEqual({
      card: 'generic',
      title: 'Zotero item: declined, nothing written',
    })
    expect(present(ARGS, ok({ kind: 'applied', ref: REF }))).toEqual({
      card: 'generic',
      title: `Zotero item updated: ${REF}`,
    })
    expect(present(ARGS, ok({ kind: 'applied' }))).toEqual({
      card: 'generic',
      title: 'Zotero item updated',
    })
    // Error and non-object meta are the only no-claim arms: the generic card
    // takes over rather than repeating a title the meta never earned.
    expect(
      present(ARGS, { content: [{ type: 'text', text: 'Error' }], isError: true }),
    ).toBeUndefined()
    expect(present(ARGS, ok('loose meta'))).toBeUndefined()
  })

  it('projects the meta the card reads', () => {
    expect(
      tool().output.presentationMeta!(ARGS, {
        kind: 'applied',
        ref: REF,
        version: 7,
        changed: ['date'],
        libraryVersion: 7,
      }),
    ).toEqual({ kind: 'applied', ref: REF, version: 7, changedCount: 1 })
    expect(tool().output.presentationMeta!(ARGS, { kind: 'declined' })).toEqual({
      kind: 'declined',
    })
  })

  it('reports an unchanged receipt without claiming a new write version', () => {
    const value = { kind: 'applied', ref: REF, version: 7, changed: [], unchanged: true }
    const blocks = tool().output.render(ARGS, value)
    expect(blocks).toEqual([
      { type: 'text', text: `Already satisfied: ${REF} (version 7); no fields changed.` },
    ])
    const meta = tool().output.presentationMeta!(ARGS, value)
    expect(meta).toEqual({
      kind: 'applied',
      ref: REF,
      version: 7,
      changedCount: 0,
      unchanged: true,
    })
    expect(tool().presentResult!(ARGS, ok(meta))?.title).toBe(
      `Zotero item: already satisfied: ${REF}`,
    )
    expect(
      tool().output.render(ARGS, { kind: 'applied', ref: REF, version: 8, changed: ['date'] })[0],
    ).toEqual({ type: 'text', text: `Updated ${REF} (version 8); changed date.` })
  })

  it('offers the pending card with the ref', () => {
    expect(tool().presentCall!({ ref: REF, expectedVersion: 10, set: { date: '2026' } })).toEqual({
      card: 'generic',
      kind: 'edit',
      title: 'Update Zotero item',
      rawInput: REF,
    })
  })
})

describe('zotero_update_item approval boundary', () => {
  it('shows annotation current values and targets in the plan card', async () => {
    const lane2 = await setupHostLane(
      { writeEnabled: true },
      {
        compose: async (ctx) => {
          await ctx.plugin(StubApproval)
          await ctx.plugin(ApprovingQuestions)
        },
      },
    )
    try {
      lane2.mock.route('GET', '/api/', (_req, _res, h) =>
        h.json({}, { 'Zotero-Server-ID': SERVER_ID }),
      )
      lane2.mock.route('POST', '/api/local/authorize', (_req, _res, h) =>
        h.json({ key: 'R'.repeat(32), remember: false }, { 'Zotero-Server-ID': SERVER_ID }),
      )
      serveItemRead(lane2.mock, {
        key: 'ANNOABC1',
        version: 10,
        data: {
          itemType: 'annotation',
          annotationType: 'highlight',
          annotationComment: 'old comment',
          annotationColor: '#FFD400',
          annotationPageLabel: '1',
        },
      })
      lane2.mock.route('PATCH', '/api/users/0/items/ANNOABC1', (_req, _res, h) =>
        h.raw(204, { 'Zotero-Server-ID': SERVER_ID, 'Last-Modified-Version': '11' }, ''),
      )

      const result = expectValue(
        await lane2.runTool('zotero_update_item', {
          ref: 'zotero://user/0/annotation/ANNOABC1',
          expectedVersion: 10,
          set: { annotationComment: 'new comment', annotationColor: '#FFD400' },
        }),
        'zotero_update_item',
      )
      expect(result.value).toMatchObject({ kind: 'applied' })
      const questions = lane2.ctx.get('userQuestions') as unknown as ApprovingQuestions
      const plan = JSON.stringify(questions.asks[0])
      expect(plan).toContain('annotationComment: old comment -> new comment')
      expect(plan).toContain('annotationColor: \\\\#ffd400 (unchanged)')
      expect(plan).toContain(`?server=${SERVER_ID}`)
      expect(plan).toContain(`- Zotero instance: ${SERVER_ID}`)
      const patch = lane2.mock.requests.find(({ method }) => method === 'PATCH')
      expect(patch?.headers['zotero-server-id']).toBe(SERVER_ID)
      expect(JSON.parse(patch?.body ?? '{}')).toMatchObject({
        version: 10,
        annotationComment: 'new comment',
      })
    } finally {
      await lane2.teardown()
    }
  })

  it('refuses the write when the Zotero instance changed after the plan was approved', async () => {
    // The plan was reviewed against one instance. A read carrying the old
    // instance id then fails with 412, the client refreshes its identity to the
    // new instance, and the write would silently land on a different object
    // that happens to carry the same key and version.
    const lane2 = await setupHostLane(
      { writeEnabled: true },
      {
        compose: async (ctx) => {
          await ctx.plugin(StubApproval)
          await ctx.plugin(ApprovingQuestions)
        },
      },
    )
    try {
      const switched = { value: false }
      const itemBody = JSON.stringify({
        key: 'ANNOABC1',
        version: 10,
        library: { type: 'user', id: 0 },
        links: {},
        meta: {},
        data: {
          key: 'ANNOABC1',
          version: 10,
          itemType: 'annotation',
          annotationType: 'highlight',
          annotationComment: 'old comment',
        },
      })
      lane2.mock.route('GET', '/api/', (_req, _res, h) =>
        switched.value
          ? h.raw(200, { 'Zotero-Server-ID': 'OTHER1234' }, '{}')
          : h.json({}, { 'Zotero-Server-ID': SERVER_ID }),
      )
      lane2.mock.route('POST', '/api/local/authorize', (_req, _res, h) =>
        h.json({ key: 'R'.repeat(32), remember: false }, { 'Zotero-Server-ID': 'OTHER1234' }),
      )
      lane2.mock.route('GET', '/api/users/0/items/ANNOABC1', (req, _res, h) => {
        const claimed = req.headers['zotero-server-id']
        if (switched.value && claimed === SERVER_ID) return h.raw(412, {}, 'Stale')
        return h.raw(
          200,
          {
            'Zotero-Server-ID': switched.value ? 'OTHER1234' : SERVER_ID,
            'Last-Modified-Version': '10',
          },
          itemBody,
        )
      })
      lane2.mock.route('PATCH', '/api/users/0/items/ANNOABC1', (_req, _res, h) =>
        h.raw(204, { 'Zotero-Server-ID': 'OTHER1234', 'Last-Modified-Version': '11' }, ''),
      )

      const questions = lane2.ctx.get('userQuestions') as unknown as ApprovingQuestions
      const originalAsk = questions.ask.bind(questions)
      questions.ask = async (request) => {
        // The instance switches while the plan card is open; the read that
        // still carries the old instance id is refused and refreshes it.
        switched.value = true
        await lane2.ctx.zotero
          .get({ ref: parseRef('zotero://user/0/item/ANNOABC1'), include: new Set() })
          .catch(() => undefined)
        return await originalAsk(request)
      }

      const result = await lane2.runTool('zotero_update_item', {
        ref: 'zotero://user/0/annotation/ANNOABC1',
        expectedVersion: 10,
        set: { annotationComment: 'new comment' },
      })

      expect(result.isError).toBe(true)
      if (!result.isError) throw new Error('the switched instance unexpectedly succeeded')
      expect(result.error.info?.code).toBe('ZOTERO_WRITE_CONFLICT')
      expect(lane2.mock.requests.filter((r) => r.method === 'PATCH')).toHaveLength(0)
      expect(lane2.mock.requests.filter((r) => r.method === 'POST')).toHaveLength(0)
    } finally {
      await lane2.teardown()
    }
  })

  it('refuses the assembled write before any PATCH when the plan card has no channel', async () => {
    const lane2 = await approvalLane({ writeEnabled: true })
    try {
      lane2.mock.route('GET', '/api/', (_req, _res, h) =>
        h.json({}, { 'Zotero-Server-ID': SERVER_ID }),
      )
      lane2.mock.route('GET', '/api/itemTypeFields', (_req, _res, h) =>
        h.json([{ field: 'date' }], { 'Zotero-Server-ID': SERVER_ID }),
      )
      serveItemRead(lane2.mock, { key: 'ITEMABC1' })
      const result = await lane2.runTool('zotero_update_item', {
        ref: REF,
        expectedVersion: 10,
        set: { date: '2026' },
      })
      expect(result.isError).toBe(true)
      expect((result.content[0] as { text: string }).text).toContain(
        WRITE_APPROVAL_UNAVAILABLE_MESSAGE,
      )
      expect(lane2.mock.requests.filter((r) => r.method === 'PATCH')).toHaveLength(0)
    } finally {
      await lane2.teardown()
    }
  })
})
