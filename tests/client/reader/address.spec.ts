import { expect, it } from 'vitest'
import { readerAddress, readerTarget } from '../../../src/client/reader/address.ts'

it('refuses foreign, incomplete, and undecodable reader addresses', () => {
  expect(readerTarget('https://example.com/zotero-reader/session/ref')).toBeUndefined()
  expect(readerTarget('dsh-resource://zotero-reader//ref')).toBeUndefined()
  expect(readerTarget('dsh-resource://zotero-reader/session/%E0%A4%A')).toBeUndefined()
})

it('round-trips a note target and keeps the note kind', () => {
  const address = readerAddress('session-1', 'zotero://user/0/item/ITEM0001', 'note')
  expect(readerTarget(address)).toEqual({
    sessionId: 'session-1',
    ref: 'zotero://user/0/item/ITEM0001',
    kind: 'note',
  })
})
