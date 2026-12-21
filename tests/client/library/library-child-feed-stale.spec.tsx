// @vitest-environment jsdom
/** Child-page recovery when its parent proof goes stale: reread the parent once, then retry or report. */

import { act, cleanup, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { ITEM_DETAIL } from '../helpers/library-panel-harness.tsx'
import { setupLibraryFeed as setup } from '../helpers/library-feed-harness.ts'

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function selectItem(result: ReturnType<typeof setup>['result']) {
  await waitFor(() => expect(result.current.list.phase).toBe('ready'))
  act(() => result.current.selectItem(ITEM_DETAIL.ref))
  await waitFor(() => expect(result.current.inspector?.phase).toBe('ready'))
}

function emptyPage(kind: 'notes' | 'attachments' | 'annotations', offset: number, limit: number) {
  return {
    ok: true as const,
    value: { kind, page: { total: 0, returned: 0, offset, limit, items: [] } },
  }
}

describe('child feed stale parent recovery', () => {
  const stale = { ok: false as const, error: new RemoteError('zotero/item-stale', 'stale', {}) }
  const fresh = { ...ITEM_DETAIL, parentProof: 'proof-2', title: 'Refreshed title' }

  it('rereads the parent once for a fresh proof and retries the child page', async () => {
    const readItem = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true as const,
        value: { ...ITEM_DETAIL, parentProof: 'proof-1' },
      })
      .mockResolvedValue({ ok: true as const, value: fresh })
    const { result, face } = setup({ readItem })
    await selectItem(result)
    const page = { total: 1, returned: 1, offset: 50, limit: 50, items: [] }
    vi.mocked(face.childPage).mockImplementation(async (request) =>
      request.kind === 'notes' && request.offset === 50
        ? request.parentProof === 'proof-2'
          ? { ok: true, value: { kind: 'notes', page } }
          : stale
        : emptyPage(request.kind, request.offset, request.limit),
    )

    act(() => result.current.pageChild('notes', 50))

    await waitFor(() =>
      expect(result.current.inspector).toMatchObject({
        phase: 'ready',
        detail: { title: 'Refreshed title', notes: page },
      }),
    )
    expect(readItem).toHaveBeenCalledTimes(2)
    expect(readItem).toHaveBeenLastCalledWith(ITEM_DETAIL.ref, expect.any(AbortSignal))
    const notesAtFifty = vi
      .mocked(face.childPage)
      .mock.calls.map(([request]) => request)
      .filter((request) => request.kind === 'notes' && request.offset === 50)
    expect(notesAtFifty.map((request) => request.parentProof)).toEqual(['proof-1', 'proof-2'])
    expect(result.current.childStates.notes).toBeUndefined()
  })

  it('reports a localized stale failure when the retried page is still stale', async () => {
    const readItem = vi.fn(async () => ({ ok: true as const, value: fresh }))
    const { result, face } = setup({ readItem })
    await selectItem(result)
    vi.mocked(face.childPage).mockImplementation(async (request) =>
      request.kind === 'notes' && request.offset === 50
        ? stale
        : emptyPage(request.kind, request.offset, request.limit),
    )

    act(() => result.current.pageChild('notes', 50))

    await waitFor(() =>
      expect(result.current.childStates.notes).toEqual({
        phase: 'error',
        message: 'libraryErrorStale',
      }),
    )
    expect(readItem).toHaveBeenCalledTimes(2)
    expect(
      vi
        .mocked(face.childPage)
        .mock.calls.filter(([request]) => request.kind === 'notes' && request.offset === 50),
    ).toHaveLength(2)
  })

  it('surfaces a parent reread failure without retrying the child page', async () => {
    const readItem = vi
      .fn()
      .mockResolvedValueOnce({ ok: true as const, value: fresh })
      .mockResolvedValueOnce({
        ok: false as const,
        error: new RemoteError('zotero/item-read', 'parent gone', {}),
      })
    const { result, face } = setup({ readItem })
    await selectItem(result)
    vi.mocked(face.childPage).mockImplementation(async (request) =>
      request.kind === 'notes' && request.offset === 50
        ? stale
        : emptyPage(request.kind, request.offset, request.limit),
    )

    act(() => result.current.pageChild('notes', 50))

    await waitFor(() =>
      expect(result.current.childStates.notes).toEqual({ phase: 'error', message: 'parent gone' }),
    )
    expect(
      vi
        .mocked(face.childPage)
        .mock.calls.filter(([request]) => request.kind === 'notes' && request.offset === 50),
    ).toHaveLength(1)
  })

  it('does not retry without a resource reader face', async () => {
    const { result, face } = setup()
    await selectItem(result)
    vi.mocked(face.childPage).mockImplementation(async (request) =>
      request.kind === 'notes' && request.offset === 50
        ? stale
        : emptyPage(request.kind, request.offset, request.limit),
    )

    act(() => result.current.pageChild('notes', 50))

    await waitFor(() =>
      expect(result.current.childStates.notes).toEqual({
        phase: 'error',
        message: 'libraryErrorStale',
      }),
    )
    expect(
      vi
        .mocked(face.childPage)
        .mock.calls.filter(([request]) => request.kind === 'notes' && request.offset === 50),
    ).toHaveLength(1)
  })
})
