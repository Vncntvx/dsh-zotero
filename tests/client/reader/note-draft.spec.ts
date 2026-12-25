// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { noteDraftKey, createNoteDraftRepository } from '../../../src/client/reader/note-draft.ts'
import {
  ZOTERO_READER_NOTE_HTML_CHARS,
  ZOTERO_READER_NOTE_TEXT_CHARS,
} from '../../../src/constants.ts'

const repository = createNoteDraftRepository()
const ref = 'zotero://user/0/item/NOTE0001?server=instance-a'

beforeEach(() => sessionStorage.clear())
afterEach(() => vi.restoreAllMocks())

it('reports a real absence only when the key or stored record is missing', () => {
  expect(noteDraftKey('s', ref, 'delete')).toBeUndefined()
  expect(noteDraftKey('s', 'not-a-ref', 'create')).toBeUndefined()
  expect(repository.read(undefined)).toEqual({ kind: 'missing' })
  expect(repository.read(noteDraftKey('s', ref, 'create'))).toEqual({ kind: 'missing' })
})

it('reads a bounded, well-formed stored draft', () => {
  const key = noteDraftKey('s', ref, 'create', 'origin')
  sessionStorage.setItem(
    key!,
    JSON.stringify({ version: 2, submitted: true, fields: { markdown: 'ok' } }),
  )
  expect(repository.read(key)).toEqual({
    kind: 'loaded',
    retention: 'stored',
    draft: { version: 2, submitted: true, fields: { markdown: 'ok' } },
  })
})

it('reads a draft kept in tab memory when storage rejects writes', () => {
  // The last case replaces this key so the bounded-memory cap starts at one entry.
  const key = noteDraftKey('s', ref, 'create', 'origin-0')
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage quota', 'QuotaExceededError')
  })
  expect(repository.write(key, { fields: { markdown: 'kept' } })).toBe('memory')
  expect(repository.read(key)).toEqual({
    kind: 'loaded',
    retention: 'memory',
    draft: { submitted: false, fields: { markdown: 'kept' } },
  })
})

it.each([
  ['oversized record', 'x'.repeat(ZOTERO_READER_NOTE_HTML_CHARS + 1)],
  ['malformed JSON', '{'],
  ['non-object payload', 'null'],
  ['array fields', JSON.stringify({ fields: [] })],
  ['an invalid field name', JSON.stringify({ fields: { bad: 'x' } })],
  [
    'an oversized field',
    JSON.stringify({ fields: { markdown: 'x'.repeat(ZOTERO_READER_NOTE_TEXT_CHARS + 1) } }),
  ],
])('reports a corrupt draft for %s', (_, raw) => {
  const key = noteDraftKey('s', ref, 'create')
  sessionStorage.setItem(key!, raw)
  expect(repository.read(key)).toEqual({ kind: 'corrupt' })
})

it('reports storage denial as unavailable instead of a missing draft', () => {
  const key = noteDraftKey('s', ref, 'create')
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Storage denied', 'SecurityError')
  })
  expect(repository.read(key)).toEqual({ kind: 'unavailable' })
})

it('falls back to bounded tab memory when storage rejects a draft', () => {
  expect(repository.write(undefined)).toBe('unavailable')
  const oversizedKey = noteDraftKey('s', ref, 'create')
  expect(
    repository.write(oversizedKey, {
      fields: { markdown: 'x'.repeat(ZOTERO_READER_NOTE_HTML_CHARS) },
    }),
  ).toBe('unavailable')
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage quota', 'QuotaExceededError')
  })
  const keys = Array.from({ length: 17 }, (_, index) =>
    noteDraftKey('s', ref, 'create', `origin-${index}`),
  )
  for (const key of keys.slice(0, 16)) {
    expect(repository.write(key, { fields: { markdown: 'draft' } })).toBe('memory')
  }
  expect(repository.write(keys[16], { fields: { markdown: 'draft' } })).toBe('unavailable')
})
