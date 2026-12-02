// @vitest-environment jsdom
/** Two mounted feeds share one search; the wire signal outlives the first. */
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createLibraryDataPlane } from '../../../src/client/components/library/library-data-plane.ts'
import type { LibraryPanelWireFace } from '../../../src/client/components/library/library-feed-types.ts'
import { createLibraryViewStore } from '../../../src/client/components/library/library-view-store.ts'
import { useLibraryFeed } from '../../../src/client/components/library/useLibraryFeed.ts'
import { deferred } from '../../helpers/sync.ts'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

/**
 * The React half of the split transport spec: the plane's reference count is
 * driven by two real feed hooks, and the fake face records the one signal the
 * plane handed to the wire. The host half proves that signal reaches Local API.
 */
it('keeps a shared search open until the last React feed unmounts', async () => {
  const started = deferred<void>()
  let wire: AbortSignal | undefined
  const search = vi.fn<LibraryPanelWireFace['search']>(async (_request, signal) => {
    wire = signal
    started.resolve()
    return await new Promise<never>(() => {})
  })
  const unsupported = () => Promise.reject(new Error('unexpected feed request'))
  const plane = createLibraryDataPlane({
    search,
    browse: async (request) => ({
      ok: true,
      value: {
        kind: request.kind,
        limit: request.limit,
        items: [],
        offset: 0,
        total: 0,
        returned: 0,
      },
    }),
    collectionPath: unsupported,
    item: unsupported,
    childPage: unsupported,
    export: unsupported,
  })
  const joined = vi.spyOn(plane, 'search')
  const mount = (id: string) =>
    renderHook(() => useLibraryFeed(plane, 'S1', true, id, createLibraryViewStore()))
  const first = mount('session-one')
  const second = mount('session-two')
  await act(async () => await started.promise)
  expect(second.result.current.list.phase).toBe('loading')
  expect(joined).toHaveBeenCalledTimes(2)
  expect(search).toHaveBeenCalledOnce()
  await act(async () => first.unmount())
  expect(wire?.aborted).toBe(false)
  await act(async () => second.unmount())
  expect(wire?.aborted).toBe(true)
})
