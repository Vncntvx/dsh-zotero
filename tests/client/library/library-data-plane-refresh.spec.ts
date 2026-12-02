import { expect, it, vi } from 'vitest'
import { createLibraryDataPlane } from '../../../src/client/components/library/library-data-plane.ts'
import type { LibraryPanelWireFace } from '../../../src/client/components/library/library-feed-types.ts'
import { itemViewOf } from '../../../src/library-views.ts'
import { itemDetail } from '../../helpers/library-fixtures.js'
import { deferred } from '../../helpers/sync.js'

it('retires an invalidated wire read once its final cancellable waiter leaves', async () => {
  const item = vi.fn<LibraryPanelWireFace['item']>(async () => ({
    ok: true,
    value: itemViewOf(itemDetail()),
  }))
  const stale = deferred<Awaited<ReturnType<LibraryPanelWireFace['item']>>>()
  item.mockReturnValueOnce(stale.promise)
  const report = vi.fn()
  const plane = createLibraryDataPlane({ item } as unknown as LibraryPanelWireFace, report)
  const request = { ref: 'zotero://user/0/item/ABCD1234', include: [], childPages: {} }
  const first = new AbortController()
  const second = new AbortController()
  const left = plane.item(request, first.signal)
  const right = plane.item(request, second.signal)
  const wire = item.mock.calls[0]?.[1] as AbortSignal
  plane.invalidate()
  const fresh = await plane.item(request)
  expect(report).toHaveBeenCalledExactlyOnceWith('refreshWireOverlap')
  const leftRejected = expect(left).rejects.toMatchObject({ name: 'AbortError' })
  first.abort()
  await leftRejected
  expect(wire.aborted).toBe(false)
  const rightRejected = expect(right).rejects.toMatchObject({ name: 'AbortError' })
  second.abort()
  await rightRejected
  expect(wire.aborted).toBe(true)
  expect(report.mock.calls).toEqual([['refreshWireOverlap'], ['staleFlightAborted']])
  stale.resolve({ ok: true, value: itemViewOf(itemDetail({ title: 'Old title' })) })
  expect(await plane.item(request)).toEqual(fresh)
})
