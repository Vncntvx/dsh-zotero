/**
 * Reader edit capability follows the same principal split as the save path:
 * an owner saves directly (`userWriteEnabled`), a session invocation runs the
 * agent tool (`writeEnabled`). A view must not advertise an editor when its
 * principal's save path is closed.
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ReaderService from '../../../src/reader/service.js'
import { setupHostLane, type HostLane } from '../../helpers/lanes/host-lane.js'
import {
  ATTACHMENT_KEY,
  GROUP_LIBRARY,
  ITEM_KEY,
  NOTE_ITEM_KEY,
  PERSONAL_LIBRARY,
  SERVER_ID,
  apiPath,
  refOf,
} from '../../helpers/server/keys.js'
import {
  annotationRow,
  attachment,
  item,
  noteRow,
  paperItem,
  versionHeaders,
} from '../../helpers/server/objects.js'
import { serveJson } from '../../helpers/server/serve.js'

const allows = vi.fn()
class ReaderAccess extends Service {
  constructor(ctx: Context) {
    super(ctx, 'remoteAccess')
  }
  allows = allows
}

function viewAs(ctx: Context, kind: 'owner' | 'session'): ReaderService {
  const invocation = { peer: { principal: { kind } } }
  return ctx.extend({ invocation } as never).get('reader') as ReaderService
}

let host: HostLane | undefined

beforeEach(async () => {
  allows.mockReset().mockReturnValue(true)
})

afterEach(async () => {
  await host?.teardown()
  host = undefined
})

async function boot(writeEnabled: boolean, userWriteEnabled: boolean): Promise<HostLane> {
  const lane = await setupHostLane(
    { writeEnabled, userWriteEnabled },
    { compose: async (ctx) => void (await ctx.plugin(ReaderAccess)) },
  )
  await lane.ctx.plugin(ReaderService)
  const base = apiPath(PERSONAL_LIBRARY)
  const pdf = attachment({ data: { parentItem: ITEM_KEY, contentType: 'application/pdf' } })
  serveJson(lane.mock, `${base}/items/${ATTACHMENT_KEY}`, pdf, versionHeaders())
  serveJson(lane.mock, `${base}/items/${ITEM_KEY}`, paperItem(), versionHeaders())
  serveJson(
    lane.mock,
    `${base}/items/${NOTE_ITEM_KEY}`,
    item({
      key: NOTE_ITEM_KEY,
      version: 5,
      data: { itemType: 'note', title: 'Reading note', note: '<p>First thought</p>' },
    }),
    versionHeaders(),
  )
  lane.mock.route('GET', `${base}/items/${ITEM_KEY}/children`, (_req, _res, helpers, query) => {
    const notes = query.get('itemType') === 'note'
    const rows = notes ? [] : [pdf]
    helpers.json(rows, { ...versionHeaders(), 'Total-Results': String(rows.length) })
  })
  lane.mock.route(
    'GET',
    `${base}/items/${ATTACHMENT_KEY}/children`,
    (_req, _res, helpers, query) => {
      const annotations = query.get('itemType') === 'annotation'
      const rows = annotations
        ? [
            annotationRow({
              version: 17,
              data: {
                annotationType: 'highlight',
                annotationComment: 'note',
              },
            }),
          ]
        : []
      helpers.json(rows, { ...versionHeaders(), 'Total-Results': String(rows.length) })
    },
  )
  return lane
}

const annotationRef = `${refOf('attachment', ATTACHMENT_KEY, PERSONAL_LIBRARY)}?server=${SERVER_ID}`
const noteRef = `${refOf('item', NOTE_ITEM_KEY, PERSONAL_LIBRARY)}?server=${SERVER_ID}`

async function capabilities(
  lane: HostLane,
  kind: 'owner' | 'session',
): Promise<{
  annotationsEditable: boolean
  noteWriteEnabled: boolean | undefined
  noteEditable: boolean
}> {
  const view = viewAs(lane.ctx, kind)
  const signal = new AbortController().signal
  const annotations = await view.readerAnnotations(
    { sessionId: 'reader-session', ref: annotationRef, offset: 0, limit: 10 },
    signal,
  )
  const details = await view.readerDetails(
    { sessionId: 'reader-session', ref: annotationRef, offset: 0 },
    signal,
  )
  const note = await view.readerNote({ sessionId: 'reader-session', ref: noteRef }, signal)
  return {
    annotationsEditable: annotations.userWriteEnabled,
    noteWriteEnabled: details.noteWriteEnabled,
    noteEditable: (note.editableRuns?.length ?? 0) > 0,
  }
}

it('gives only a session principal edit capability when only writeEnabled is set', async () => {
  const lane = await boot(true, false)
  host = lane
  const owner = await capabilities(lane, 'owner')
  const session = await capabilities(lane, 'session')
  expect(owner).toEqual({
    annotationsEditable: false,
    noteWriteEnabled: undefined,
    noteEditable: false,
  })
  expect(session).toEqual({
    annotationsEditable: true,
    noteWriteEnabled: true,
    noteEditable: true,
  })
})

it('gives only an owner principal edit capability when only userWriteEnabled is set', async () => {
  const lane = await boot(false, true)
  host = lane
  const owner = await capabilities(lane, 'owner')
  const session = await capabilities(lane, 'session')
  expect(owner).toEqual({
    annotationsEditable: true,
    noteWriteEnabled: true,
    noteEditable: true,
  })
  expect(session).toEqual({
    annotationsEditable: false,
    noteWriteEnabled: undefined,
    noteEditable: false,
  })
})

it('gives both principals edit capability when both write switches are set', async () => {
  const lane = await boot(true, true)
  host = lane
  const owner = await capabilities(lane, 'owner')
  const session = await capabilities(lane, 'session')
  expect(owner).toEqual({
    annotationsEditable: true,
    noteWriteEnabled: true,
    noteEditable: true,
  })
  expect(session).toEqual({
    annotationsEditable: true,
    noteWriteEnabled: true,
    noteEditable: true,
  })
})

it('gives neither principal edit capability when both write switches are off', async () => {
  const lane = await boot(false, false)
  host = lane
  const owner = await capabilities(lane, 'owner')
  const session = await capabilities(lane, 'session')
  expect(owner).toEqual({
    annotationsEditable: false,
    noteWriteEnabled: undefined,
    noteEditable: false,
  })
  expect(session).toEqual({
    annotationsEditable: false,
    noteWriteEnabled: undefined,
    noteEditable: false,
  })
})

it('omits editable runs for group notes and notes without a version or HTML', async () => {
  const lane = await boot(true, true)
  host = lane
  const view = viewAs(lane.ctx, 'session')
  const signal = new AbortController().signal

  const groupKey = 'GRPNOTE1'
  serveJson(
    lane.mock,
    `${apiPath(GROUP_LIBRARY)}/items/${groupKey}`,
    noteRow({ key: groupKey, data: { note: '<p>Group text</p>' } }),
    versionHeaders(),
  )
  const groupRef = `${refOf('item', groupKey, GROUP_LIBRARY)}?server=${SERVER_ID}`
  const group = await view.readerNote({ sessionId: 'reader-session', ref: groupRef }, signal)
  expect(group.text).toContain('Group text')
  expect(group.editableRuns).toBeUndefined()

  const noVersionKey = 'NOVER001'
  lane.mock.route('GET', `${apiPath()}/items/${noVersionKey}`, (_req, _res, h) =>
    h.raw(
      200,
      { 'Zotero-Server-ID': SERVER_ID },
      JSON.stringify({ key: noVersionKey, data: { itemType: 'note', note: '<p>No version</p>' } }),
    ),
  )
  const noVersionRef = `${refOf('item', noVersionKey, PERSONAL_LIBRARY)}?server=${SERVER_ID}`
  const noVersion = await view.readerNote(
    { sessionId: 'reader-session', ref: noVersionRef },
    signal,
  )
  expect(noVersion.text).toContain('No version')
  expect(noVersion.editableRuns).toBeUndefined()

  const noHtmlKey = 'NOHTML01'
  serveJson(
    lane.mock,
    `${apiPath()}/items/${noHtmlKey}`,
    noteRow({ key: noHtmlKey, data: { note: undefined } }),
    versionHeaders(),
  )
  const noHtmlRef = `${refOf('item', noHtmlKey, PERSONAL_LIBRARY)}?server=${SERVER_ID}`
  const noHtml = await view.readerNote({ sessionId: 'reader-session', ref: noHtmlRef }, signal)
  expect(noHtml.html).toBeUndefined()
  expect(noHtml.editableRuns).toBeUndefined()
})
