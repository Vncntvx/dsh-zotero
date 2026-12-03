// @vitest-environment jsdom
/**
 * Reader chip titles remembered per tab address, so a browser reload can
 * restore the document's name the host drops with the tab's navigation params.
 * @module tests/client/reader/tab-title
 */

import { beforeEach, expect, it, vi } from 'vitest'
import {
  READER_TAB_TITLES_KEY,
  readerTabTitle,
  rememberReaderTabTitle,
} from '../../../src/client/reader/tab-title.ts'

beforeEach(() => {
  globalThis.localStorage.clear()
})

it('remembers what an address last showed', () => {
  expect(readerTabTitle('reader://a')).toBeUndefined()
  rememberReaderTabTitle('reader://a', 'A research paper')
  expect(readerTabTitle('reader://a')).toBe('A research paper')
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

it('restores remembered titles from storage on a fresh client load', async () => {
  rememberReaderTabTitle('reader://a', 'A research paper')
  vi.resetModules()
  const fresh = await import('../../../src/client/reader/tab-title.ts')
  expect(fresh.READER_TAB_TITLES_KEY).toBe(READER_TAB_TITLES_KEY)
  expect(fresh.readerTabTitle('reader://a')).toBe('A research paper')
})

it('starts from an empty memory when storage cannot be read', async () => {
  globalThis.localStorage.setItem(READER_TAB_TITLES_KEY, '{not json')
  vi.resetModules()
  const fresh = await import('../../../src/client/reader/tab-title.ts')
  expect(fresh.readerTabTitle('reader://a')).toBeUndefined()
})
