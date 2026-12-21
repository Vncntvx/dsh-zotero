import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { updateItem } from '../../../src/local/write-domain.js'
import { preflightWrite } from '../../../src/local/write-preflight.js'
import { parseRef } from '../../../src/refs.js'
import { WRITE_APPROVED_INSTANCE_CHANGED_MESSAGE } from '../../../src/errors.js'
import type { MockZotero } from '../../helpers/mock-zotero.js'
import {
  batchHeaders,
  grantAuthorize,
  ITEM_KEY,
  SERVER_ID,
  serveItemRead,
  startWriteDomainMock,
  writeDeps,
} from '../../helpers/write-domain-fixtures.js'

const ref = `zotero://user/0/annotation/${ITEM_KEY}?server=${SERVER_ID}`
const item = parseRef(ref)
const annotation = {
  itemType: 'annotation',
  annotationType: 'highlight',
  annotationComment: 'Replace me',
}
let mock: MockZotero

beforeEach(async () => {
  mock = await startWriteDomainMock()
})

afterEach(async () => {
  await mock.close()
})

describe('annotation preflight', () => {
  it('previews annotation edits with current and target values', async () => {
    serveItemRead(mock, {
      version: 10,
      data: {
        ...annotation,
        annotationColor: '#FFD400',
        annotationPageLabel: '1',
      },
    })
    const { deps } = writeDeps(mock)

    const result = await preflightWrite(deps, {
      operation: 'annotation-update',
      request: {
        item,
        expectedVersion: 10,
        set: { annotationComment: 'New', annotationColor: '#FFD400' },
      },
    })

    expect(result).toMatchObject({
      kind: 'annotation-update',
      target: {
        ref,
        serverId: SERVER_ID,
        version: 10,
        current: {
          annotationComment: 'Replace me',
          annotationColor: '#FFD400',
          annotationPageLabel: '1',
          annotationType: 'highlight',
        },
      },
    })
    if (result?.kind !== 'annotation-update') throw new Error('Expected an annotation preview')
    expect(result.plan).toContain('- annotationComment: Replace me -> New')
    expect(result.plan).toContain('- annotationColor: \\#ffd400 (unchanged)')
    expect(mock.requests.every(({ method }) => method === 'GET')).toBe(true)
  })

  it('rejects an annotation patch when the approved version drifted from the saved item', async () => {
    serveItemRead(mock, { version: 11, data: annotation })
    const { deps } = writeDeps(mock)

    await expect(
      updateItem(deps, {
        item,
        expectedVersion: 11,
        approvedVersion: 10,
        set: { annotationComment: 'New' },
      }),
    ).rejects.toMatchObject({ code: 'ZOTERO_WRITE_CONFLICT' })
    expect(mock.requests.every(({ method }) => method === 'GET')).toBe(true)
  })

  it('rejects an annotation patch whose approved instance is not the one serving the write', async () => {
    // The same key and version on another instance name a different object:
    // the approval named the instance, not just the key.
    serveItemRead(mock, { version: 10, data: annotation })
    const { deps } = writeDeps(mock)

    await expect(
      updateItem(deps, {
        item,
        expectedVersion: 10,
        approvedVersion: 10,
        approvedServerId: 'OTHER1234',
        set: { annotationComment: 'New' },
      }),
    ).rejects.toMatchObject({
      code: 'ZOTERO_WRITE_CONFLICT',
      message: WRITE_APPROVED_INSTANCE_CHANGED_MESSAGE,
    })
    expect(mock.requests.every(({ method }) => method === 'GET')).toBe(true)
  })

  it('accepts an annotation patch whose approved instance still serves the target', async () => {
    grantAuthorize(mock)
    serveItemRead(mock, { version: 10, data: annotation })
    mock.route('PATCH', `/api/users/0/items/${ITEM_KEY}`, (_req, _res, helpers) =>
      helpers.raw(204, batchHeaders(21), ''),
    )
    const { deps } = writeDeps(mock)

    const outcome = await updateItem(deps, {
      item,
      expectedVersion: 10,
      approvedVersion: 10,
      approvedServerId: SERVER_ID,
      set: { annotationComment: 'New' },
    })

    expect(outcome).toMatchObject({ kind: 'applied', changed: ['annotationComment'] })
    const patches = mock.requests.filter(({ method }) => method === 'PATCH')
    expect(patches).toHaveLength(1)
    expect(patches[0]?.headers['zotero-server-id']).toBe(SERVER_ID)
    expect(JSON.parse(patches[0]?.body ?? '{}')).toMatchObject({
      version: 10,
      annotationComment: 'New',
    })
  })

  it('rejects an unchanged annotation request on a different approved instance before authorization', async () => {
    serveItemRead(mock, { version: 10, data: annotation })
    const { deps } = writeDeps(mock)

    await expect(
      updateItem(deps, {
        item,
        expectedVersion: 10,
        approvedVersion: 10,
        approvedServerId: 'OTHER1234',
        set: { annotationComment: 'Replace me' },
      }),
    ).rejects.toMatchObject({
      code: 'ZOTERO_WRITE_CONFLICT',
      message: WRITE_APPROVED_INSTANCE_CHANGED_MESSAGE,
    })
    expect(mock.requests.every(({ method }) => method === 'GET')).toBe(true)
  })

  it('allows a direct annotation write with the displayed version when no approval is attached', async () => {
    grantAuthorize(mock)
    serveItemRead(mock, { version: 10, data: annotation })
    mock.route('PATCH', `/api/users/0/items/${ITEM_KEY}`, (_req, _res, helpers) =>
      helpers.raw(204, batchHeaders(21), ''),
    )
    const { deps } = writeDeps(mock)

    const outcome = await updateItem(deps, {
      item,
      expectedVersion: 10,
      set: { annotationComment: 'New' },
    })

    expect(outcome).toMatchObject({ kind: 'applied', changed: ['annotationComment'] })
    const patches = mock.requests.filter(({ method }) => method === 'PATCH')
    expect(patches).toHaveLength(1)
    expect(patches[0]?.headers['zotero-server-id']).toBe(SERVER_ID)
    expect(JSON.parse(patches[0]?.body ?? '{}')).toMatchObject({
      version: 10,
      annotationComment: 'New',
    })
  })

  it('keeps version enforcement for a direct annotation write without an approval', async () => {
    serveItemRead(mock, { version: 11, data: annotation })
    const { deps } = writeDeps(mock)

    await expect(
      updateItem(deps, {
        item,
        expectedVersion: 10,
        set: { annotationComment: 'New' },
      }),
    ).rejects.toMatchObject({ code: 'ZOTERO_WRITE_CONFLICT' })
    expect(mock.requests.every(({ method }) => method === 'GET')).toBe(true)
  })
})

describe('annotation write validation and no-op outcomes', () => {
  it('rejects a clear request and an empty tag selection before reading the item', async () => {
    const { deps } = writeDeps(mock)
    await expect(
      updateItem(deps, {
        item,
        expectedVersion: 10,
        clear: { annotationComment: true } as never,
      }),
    ).rejects.toMatchObject({ code: 'ZOTERO_INVALID_ARGUMENT' })
    await expect(
      updateItem(deps, {
        item,
        expectedVersion: 10,
        set: { annotationComment: 'New' },
        tagChanges: { add: [], remove: [] },
      }),
    ).rejects.toMatchObject({ code: 'ZOTERO_INVALID_ARGUMENT' })
    expect(mock.requests).toHaveLength(0)
  })

  it('reports an unchanged annotation patch without sending a write', async () => {
    serveItemRead(mock, { version: 10, data: annotation })
    const { deps } = writeDeps(mock)
    const result = await updateItem(deps, {
      item,
      expectedVersion: 10,
      set: { annotationComment: 'Replace me' },
    })
    expect(result).toMatchObject({ kind: 'applied', unchanged: true, changed: [] })
    expect(mock.requests.every(({ method }) => method === 'GET')).toBe(true)
  })
})
