// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { afterEach, expect, it, vi } from 'vitest'
import { abstractAddress, EvidenceAbstract } from '../../src/client/components/EvidenceAbstract.tsx'
import { deferred } from '../helpers/sync.ts'
import { mockT } from './helpers/mock-translate.ts'

type Props = Parameters<typeof EvidenceAbstract>[0]
const sessionId = SessionId('s1')
const ref = 'zotero://user/0/item/PAPER001'
const quote = 'verified occurrence'
const signal = new AbortController().signal

function fixture(item: Props['item'], allowed = true, address = abstractAddress(sessionId, ref)) {
  return {
    item,
    sessionId,
    useTabInfo: () => ({
      tab: { signal, navigation: { address, revision: 1, params: { quote } } },
    }),
    useRemoteAccess: () => allowed,
    t: mockT,
  } as unknown as Props
}

function detail(abstract: string, abstractTruncated = false): Awaited<ReturnType<Props['item']>> {
  return {
    ok: true,
    value: { title: 'Paper', abstract, abstractTruncated },
  } as Awaited<ReturnType<Props['item']>>
}

afterEach(cleanup)

it('highlights every verified occurrence in the item abstract', async () => {
  const item = vi.fn<Props['item']>(async () =>
    detail(`First ${quote}, then another ${quote}.`, true),
  )
  const { container } = render(<EvidenceAbstract {...fixture(item)} />)
  expect(screen.getByText(mockT('sessionPanelChecking'))).toBeTruthy()
  await screen.findByText('Paper')
  expect(item).toHaveBeenCalledWith(ref, expect.any(AbortSignal))
  expect(Array.from(container.querySelectorAll('mark'), (mark) => mark.textContent)).toEqual([
    quote,
    quote,
  ])
  expect(screen.getByText(mockT('libraryAbstractTruncated'))).toBeTruthy()
})

it('preserves the current abstract and explains when its text has changed', async () => {
  const item = vi.fn<Props['item']>(async () => detail('The current abstract'))
  render(<EvidenceAbstract {...fixture(item)} />)
  expect(await screen.findByText(mockT('chatEvidenceNoMatch'))).toBeTruthy()
  expect(screen.getByText('The current abstract')).toBeTruthy()
})

it('renders an alert when the transport rejects', async () => {
  const item = vi.fn<Props['item']>(async () => {
    throw new Error('offline')
  })
  render(<EvidenceAbstract {...fixture(item)} />)
  expect((await screen.findByRole('alert')).textContent).toBe(mockT('chatEvidenceLookupFailed'))
})

it('cancels the request and ignores its outcome after permission is revoked', async () => {
  const result = deferred<Awaited<ReturnType<Props['item']>>>()
  const item = vi.fn<Props['item']>(() => result.promise)
  const { rerender } = render(<EvidenceAbstract {...fixture(item)} />)
  const owned = item.mock.calls[0]?.[1]
  rerender(<EvidenceAbstract {...fixture(item, false)} />)
  expect(owned?.aborted).toBe(true)
  await act(async () => result.resolve(detail(quote)))
  expect(item).toHaveBeenCalledOnce()
  expect(screen.queryByText('Paper')).toBeNull()
})

it.each([
  abstractAddress('another-session', ref),
  abstractAddress(sessionId, 'zotero://user/0/attachment/PDF00001'),
  'dsh-resource://zotero-abstract/s1/%broken',
])('rejects an invalid or foreign resource %s without reading it', (address) => {
  const item = vi.fn<Props['item']>()
  render(<EvidenceAbstract {...fixture(item, true, address)} />)
  expect(item).not.toHaveBeenCalled()
  expect(screen.getByRole('alert')).toBeTruthy()
})
