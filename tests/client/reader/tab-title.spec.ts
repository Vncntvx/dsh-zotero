// @vitest-environment jsdom
/**
 * Reader titles kept in memory per tab address for the host's open-time
 * `title(address)` call. A reload clears the map; the host's persisted
 * `TabRecord.title` restores the name.
 */

import { beforeEach, expect, it, vi } from 'vitest'
import { createReaderTabTitles } from '../../../src/client/reader/tab-title.ts'

const titles = createReaderTabTitles()

beforeEach(() => {
  globalThis.localStorage.clear()
})

it('remembers what an address last showed', () => {
  expect(titles.get('reader://a')).toBeUndefined()
  titles.remember('reader://a', 'A research paper')
  expect(titles.get('reader://a')).toBe('A research paper')
})

it('keeps the address title in memory without writing a localStorage copy', () => {
  const write = vi.spyOn(Storage.prototype, 'setItem')
  titles.remember('reader://a', 'A research paper')
  expect(write).not.toHaveBeenCalled()
})

it('keeps one title per address and lets the newest open win', () => {
  titles.remember('reader://a', 'Old name')
  titles.remember('reader://b', 'Another paper')
  titles.remember('reader://a', 'Renamed paper')
  expect(titles.get('reader://a')).toBe('Renamed paper')
  expect(titles.get('reader://b')).toBe('Another paper')
})

it('ignores a blank title instead of erasing the remembered name', () => {
  titles.remember('reader://a', 'A research paper')
  titles.remember('reader://a', '   ')
  expect(titles.get('reader://a')).toBe('A research paper')
})

it('bounds the map to the most recently opened addresses', () => {
  for (let index = 0; index <= 64; index += 1)
    titles.remember(`reader://${index}`, `Paper ${index}`)
  expect(titles.get('reader://0')).toBeUndefined()
  expect(titles.get('reader://1')).toBe('Paper 1')
  expect(titles.get('reader://64')).toBe('Paper 64')
})

it('isolates titles per repository and clears them on dispose', () => {
  const other = createReaderTabTitles()
  titles.remember('reader://a', 'A research paper')
  expect(other.get('reader://a')).toBeUndefined()
  titles.dispose()
  expect(titles.get('reader://a')).toBeUndefined()
})
