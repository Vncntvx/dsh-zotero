// @vitest-environment jsdom
/**
 * Reader titles kept in memory per tab address for the host's open-time
 * `title(address)` call. A reload clears the map; the host's persisted
 * `TabRecord.title` restores the name.
 * @module tests/client/reader/tab-title
 */

import { beforeEach, expect, it, vi } from 'vitest'
import { readerTabTitle, rememberReaderTabTitle } from '../../../src/client/reader/tab-title.ts'

beforeEach(() => {
  globalThis.localStorage.clear()
})

it('remembers what an address last showed', () => {
  expect(readerTabTitle('reader://a')).toBeUndefined()
  rememberReaderTabTitle('reader://a', 'A research paper')
  expect(readerTabTitle('reader://a')).toBe('A research paper')
})

it('keeps the address title in memory without writing a localStorage copy', () => {
  const write = vi.spyOn(Storage.prototype, 'setItem')
  rememberReaderTabTitle('reader://a', 'A research paper')
  expect(write).not.toHaveBeenCalled()
})

it('keeps one title per address and lets the newest open win', () => {
  rememberReaderTabTitle('reader://a', 'Old name')
  rememberReaderTabTitle('reader://b', 'Another paper')
  rememberReaderTabTitle('reader://a', 'Renamed paper')
  expect(readerTabTitle('reader://a')).toBe('Renamed paper')
  expect(readerTabTitle('reader://b')).toBe('Another paper')
})

it('ignores a blank title instead of erasing the remembered name', () => {
  rememberReaderTabTitle('reader://a', 'A research paper')
  rememberReaderTabTitle('reader://a', '   ')
  expect(readerTabTitle('reader://a')).toBe('A research paper')
})

it('bounds the map to the most recently opened addresses', () => {
  for (let index = 0; index <= 64; index += 1)
    rememberReaderTabTitle(`reader://${index}`, `Paper ${index}`)
  expect(readerTabTitle('reader://0')).toBeUndefined()
  expect(readerTabTitle('reader://1')).toBe('Paper 1')
  expect(readerTabTitle('reader://64')).toBe('Paper 64')
})

it('keeps the map bounded to this client lifetime', async () => {
  rememberReaderTabTitle('reader://a', 'A research paper')
  vi.resetModules()
  const fresh = await import('../../../src/client/reader/tab-title.ts')
  expect(fresh.readerTabTitle('reader://a')).toBeUndefined()
})
