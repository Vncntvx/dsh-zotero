// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { afterEach, expect, it, vi } from 'vitest'
import {
  abstractAddress,
  abstractNavigationParams,
  EvidenceAbstract,
} from '../../src/client/components/EvidenceAbstract.tsx'
import { itemAddress } from '../../src/client/item-resources.ts'
import { itemDetail } from '../helpers/library-fixtures.ts'
import { mockT } from './helpers/mock-translate.ts'

const sessionId = SessionId('s1')
const ref = 'zotero://user/0/item/PAPER001'
const quote = 'verified occurrence'

function fixture(useResource: unknown, allowed = true, address = abstractAddress(sessionId, ref)) {
  return {
    useResource,
    sessionId,
    useTabInfo: () => ({ tab: { navigation: { address, params: { quote } } } }),
    useRemoteAccess: () => allowed,
    t: mockT,
  } as Parameters<typeof EvidenceAbstract>[0]
}

afterEach(cleanup)

it('shares the item address and highlights each occurrence in the current abstract', () => {
  const useResource = vi.fn(() => ({
    status: 'live',
    value: {
      phase: 'ready',
      item: itemDetail({
        title: 'Paper',
        abstract: `First ${quote}, then ${quote}.`,
        abstractTruncated: true,
      }),
    },
  }))
  const { container, rerender } = render(<EvidenceAbstract {...fixture(useResource)} />)
  expect(useResource).toHaveBeenCalledWith(itemAddress(sessionId, ref))
  expect(Array.from(container.querySelectorAll('mark'), (mark) => mark.textContent)).toEqual([
    quote,
    quote,
  ])
  expect(screen.getByText(mockT('libraryAbstractTruncated'))).toBeTruthy()
  useResource.mockReturnValue({
    status: 'live',
    value: { phase: 'ready', item: itemDetail({ abstract: 'New abstract' }) },
  })
  rerender(<EvidenceAbstract {...fixture(useResource)} />)
  expect(screen.getByText(mockT('chatEvidenceNoMatch'))).toBeTruthy()
})

it('clears the previously observed abstract on permission loss', () => {
  const useResource = vi.fn(() => ({
    status: 'live',
    value: { phase: 'ready', item: itemDetail({ title: 'Paper' }) },
  }))
  const { rerender } = render(<EvidenceAbstract {...fixture(useResource)} />)
  expect(screen.getByText('Paper')).toBeTruthy()
  rerender(<EvidenceAbstract {...fixture(useResource, false)} />)
  expect(useResource).toHaveBeenLastCalledWith('')
  expect(screen.queryByText('Paper')).toBeNull()
})

it('narrows navigation parameters only for a canonical abstract address of this session', () => {
  const params = { title: 'Paper', quote }
  expect(abstractNavigationParams(sessionId, abstractAddress(sessionId, ref), params)).toBe(params)
  for (const [candidateSession, address] of [
    ['another-session', abstractAddress(sessionId, ref)],
    [sessionId, abstractAddress('another-session', ref)],
    [sessionId, abstractAddress(sessionId, 'zotero://user/0/attachment/PDF00001')],
    [sessionId, 'dsh-resource://zotero-abstract/s1/%broken'],
  ] as const) {
    expect(abstractNavigationParams(candidateSession, address, params)).toBeUndefined()
  }
})

it.each([
  abstractAddress('another-session', ref),
  abstractAddress(sessionId, 'zotero://user/0/attachment/PDF00001'),
  'dsh-resource://zotero-abstract/s1/%broken',
])('rejects invalid and foreign navigation targets: %s', (address) => {
  const useResource = vi.fn(() => ({ status: 'none' }))
  render(<EvidenceAbstract {...fixture(useResource, true, address)} />)
  expect(useResource).toHaveBeenCalledWith('')
  expect(screen.getByRole('alert')).toBeTruthy()
})
