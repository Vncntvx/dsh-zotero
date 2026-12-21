import { expect, it, vi } from 'vitest'
import { createLibraryDataPlane } from '../../../src/client/components/library/library-data-plane.ts'
import type { LibraryPanelWireFace } from '../../../src/client/components/library/library-feed-types.ts'
import { itemViewOf } from '../../../src/library-views.ts'
import { itemDetail } from '../../helpers/library-fixtures.js'
import { deferred } from '../../helpers/sync.js'

const personal = { type: 'user', id: 0 } as const
const ref = 'zotero://user/0/item/PAPER001?server=S1'

it('retires write targets by identity without evicting another item or accepting a late read', async () => {
  const first = deferred<Awaited<ReturnType<LibraryPanelWireFace['item']>>>()
  const item = vi.fn<LibraryPanelWireFace['item']>(async (request) => ({
    ok: true,
    value: itemViewOf(itemDetail({ ref: request.ref, version: 2 })),
  }))
  item.mockReturnValueOnce(first.promise)
  const plane = createLibraryDataPlane({ item } as unknown as LibraryPanelWireFace)
  plane.setInstance('S1')
  const target = { ref: 'zotero://user/0/item/PAPER001', include: [] }
  const other = { ref: 'zotero://user/0/item/PAPER002?server=S1', include: [] }
  const old = plane.item(target)
  await plane.item(other)

  plane.invalidateLibrary(personal, [ref])
  const fresh = await plane.item(target)
  expect(fresh).toMatchObject({ ok: true, value: { version: 2 } })
  first.resolve({ ok: true, value: itemViewOf(itemDetail({ ref, version: 1 })) })
  await old

  plane.invalidateLibrary(personal, [ref.replace('S1', 'S2')])
  expect(await plane.item(target)).toBe(fresh)
  await plane.item(other)
  expect(item).toHaveBeenCalledTimes(3)
})
