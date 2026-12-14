// @vitest-environment jsdom
import { parseReceipt, probeFace } from '../helpers/parse-ports.ts'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useParsedArtifacts } from '../../../src/client/components/library/LibraryItemList.tsx'
import type { ZoteroSearchItemView } from '../../../src/contract.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const REF = 'zotero://user/0/attachment/PDF00001'
const OTHER = 'zotero://user/0/attachment/PDF00002'
const items = (refs: readonly string[]) =>
  refs.map(
    (ref) =>
      ({
        ref,
        title: 'Paper',
        creatorSummary: '',
        itemType: 'journalArticle',
        bestAttachmentType: 'application/pdf',
        bestAttachmentRef: ref,
      }) as ZoteroSearchItemView,
  )

function ProbeHost(props: {
  items: readonly ZoteroSearchItemView[]
  face: Parameters<typeof useParsedArtifacts>[1]
}) {
  const parsed = useParsedArtifacts(props.items, props.face)
  return (
    <ul>
      {[...parsed].map((ref) => (
        <li key={ref}>{ref}</li>
      ))}
    </ul>
  )
}

it('answers one batched probe per page and maps ready states to badges', async () => {
  const { read } = probeFace({ ready: new Set([REF]) })
  const view = render(
    <ProbeHost items={items([REF, OTHER])} face={{ sessionId: 's1', read, revision: 0 }} />,
  )
  await act(async () => {})
  expect(read).toHaveBeenCalledTimes(1)
  expect(read.mock.calls[0]![0]).toMatchObject({ op: 'probe', refs: [REF, OTHER] })
  expect(screen.getByText(REF)).toBeDefined()
  expect(screen.queryByText(OTHER)).toBeNull()
  view.unmount()
})

it('renders no badges without read access and never probes', async () => {
  const { read } = probeFace({ ready: new Set([REF]) })
  const view = render(<ProbeHost items={items([REF])} face={{ sessionId: 's1', revision: 0 }} />)
  await act(async () => {})
  expect(read).not.toHaveBeenCalled()
  expect(screen.queryByText(REF)).toBeNull()
  view.unmount()
})

it('re-probes only the unknown rows on a page turn and honours the cache', async () => {
  const { read } = probeFace({ ready: new Set([REF]) })
  const view = render(
    <ProbeHost items={items([REF])} face={{ sessionId: 's1', read, revision: 0 }} />,
  )
  await act(async () => {})
  view.rerender(
    <ProbeHost items={items([REF, OTHER])} face={{ sessionId: 's1', read, revision: 0 }} />,
  )
  await act(async () => {})
  expect(read).toHaveBeenCalledTimes(2)
  expect(read.mock.calls[1]![0]).toMatchObject({ op: 'probe', refs: [OTHER] })
  view.unmount()
})

it('does not carry a cached badge across sessions with the same attachment ref', async () => {
  const ready = new Set([REF])
  const { read } = probeFace({ ready })
  const rows = items([REF])
  const view = render(<ProbeHost items={rows} face={{ sessionId: 's1', read }} />)
  await screen.findByText(REF)
  ready.clear()
  await act(async () => view.rerender(<ProbeHost items={rows} face={{ sessionId: 's2', read }} />))
  expect(read).toHaveBeenCalledTimes(2)
  expect(screen.queryByText(REF)).toBeNull()
})

it('keeps badges unknown after a failed probe and retries on the next revision', async () => {
  let fail = true
  const read = vi.fn(async (request: { op: string; refs?: readonly string[] }) => {
    if (request.op !== 'probe') throw new Error(`unexpected ${request.op}`)
    if (fail) {
      fail = false
      throw new Error('probe unavailable')
    }
    return {
      ok: true as const,
      value: {
        kind: 'probed' as const,
        results: (request.refs ?? []).map((ref) => ({ ref, state: 'ready' as const })),
      },
    }
  })
  const view = render(
    <ProbeHost items={items([REF])} face={{ sessionId: 's1', read, revision: 0 }} />,
  )
  await act(async () => {})
  expect(screen.queryByText(REF)).toBeNull()
  view.rerender(<ProbeHost items={items([REF])} face={{ sessionId: 's1', read, revision: 1 }} />)
  await act(async () => {})
  expect(screen.getByText(REF)).toBeDefined()
  expect(read).toHaveBeenCalledTimes(2)
})

it('re-probes when the parse dialog revision changes', async () => {
  const ready = new Set<string>([REF])
  const { read } = probeFace({ ready })
  const view = render(
    <ProbeHost items={items([REF])} face={{ sessionId: 's1', read, revision: 0 }} />,
  )
  await act(async () => {})
  expect(screen.getByText(REF)).toBeDefined()
  ready.delete(REF)
  view.rerender(<ProbeHost items={items([REF])} face={{ sessionId: 's1', read, revision: 1 }} />)
  await act(async () => {})
  expect(read).toHaveBeenCalledTimes(2)
  expect(screen.queryByText(REF)).toBeNull()
  view.unmount()
})

it('re-probes when the provider reports a commit or discard', async () => {
  const ready = new Set<string>([REF])
  const { read, documents } = probeFace({ ready })
  const view = render(
    <ProbeHost items={items([REF])} face={{ sessionId: 's1', read, revision: 0, documents }} />,
  )
  await act(async () => {})
  expect(screen.getByText(REF)).toBeDefined()
  // A discard from the manager tab: the badge disappears without any dialog.
  ready.delete(REF)
  act(() => documents.discarded('s1', 'b'.repeat(64)))
  await act(async () => {})
  expect(read).toHaveBeenCalledTimes(2)
  expect(screen.queryByText(REF)).toBeNull()
  // A commit from the inspector: the badge returns.
  ready.add(REF)
  act(() => documents.committed('s1', { kind: 'attachment', ref: REF }, parseReceipt()))
  await act(async () => {})
  expect(read).toHaveBeenCalledTimes(3)
  expect(screen.getByText(REF)).toBeDefined()
  view.unmount()
})
