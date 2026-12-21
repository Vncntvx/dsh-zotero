// @vitest-environment jsdom
/**
 * The inspector's resource-backed load: a stale parent proof triggers one
 * fresh parent read and a bounded retry of its child pages.
 */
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

const stale = { ok: false as const, error: new RemoteError('zotero/item-stale', 'stale', {}) }

function emptyPage(request: {
  kind: 'notes' | 'attachments' | 'annotations'
  offset: number
  limit: number
}) {
  return {
    ok: true as const,
    value: {
      kind: request.kind,
      page: { total: 0, returned: 0, offset: request.offset, limit: request.limit, items: [] },
    },
  }
}

async function selectItem(result: ReturnType<typeof setup>['result']) {
  await waitFor(() => expect(result.current.list.phase).toBe('ready'))
  act(() => result.current.selectItem(ITEM_DETAIL.ref))
}

describe('inspector stale parent recovery', () => {
  it('rereads the parent once for a fresh proof and retries its child pages', async () => {
    const fresh = { ...ITEM_DETAIL, parentProof: 'proof-2', title: 'Refreshed title' }
    const readItem = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true as const,
        value: { ...ITEM_DETAIL, parentProof: 'proof-1' },
      })
      .mockResolvedValue({ ok: true as const, value: fresh })
    const { result, face } = setup({ readItem })
    const page = { total: 2, returned: 1, offset: 0, limit: 50, items: [] }
    vi.mocked(face.childPage).mockImplementation(async (request) => {
      if (request.kind !== 'notes') return emptyPage(request)
      return request.parentProof === 'proof-2'
        ? { ok: true, value: { kind: 'notes', page } }
        : stale
    })

    await selectItem(result)

    await waitFor(() =>
      expect(result.current.inspector).toMatchObject({
        phase: 'ready',
        detail: { title: 'Refreshed title', parentProof: 'proof-2', notes: page },
      }),
    )
    expect(readItem).toHaveBeenCalledTimes(2)
    const proofs = vi
      .mocked(face.childPage)
      .mock.calls.map(([request]) => request.parentProof)
      .filter((proof) => proof !== undefined)
    expect([...new Set(proofs)]).toEqual(['proof-1', 'proof-2'])
    expect(proofs.slice(-3)).toEqual(['proof-2', 'proof-2', 'proof-2'])
  })

  it('reports a localized stale failure after two retries', async () => {
    let reads = 0
    const readItem = vi.fn(async () => {
      reads += 1
      return { ok: true as const, value: { ...ITEM_DETAIL, parentProof: `proof-${reads}` } }
    })
    const { result, face } = setup({ readItem })
    vi.mocked(face.childPage).mockImplementation(async (request) =>
      request.kind === 'notes' ? stale : emptyPage(request),
    )

    await selectItem(result)

    await waitFor(() =>
      expect(result.current.inspector).toEqual({ phase: 'error', message: 'libraryErrorStale' }),
    )
    expect(readItem).toHaveBeenCalledTimes(3)
  })

  it('surfaces a parent reread failure instead of retrying child pages', async () => {
    const readItem = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true as const,
        value: { ...ITEM_DETAIL, parentProof: 'proof-1' },
      })
      .mockResolvedValue({
        ok: false as const,
        error: new RemoteError('zotero/item-read', 'parent unavailable', {}),
      })
    const { result, face } = setup({ readItem })
    vi.mocked(face.childPage).mockImplementation(async (request) =>
      request.kind === 'notes' ? stale : emptyPage(request),
    )

    await selectItem(result)

    await waitFor(() =>
      expect(result.current.inspector).toEqual({ phase: 'error', message: 'parent unavailable' }),
    )
    expect(readItem).toHaveBeenCalledTimes(2)
  })
})
