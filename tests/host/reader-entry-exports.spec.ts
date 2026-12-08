/**
 * The Reader component entry is a component entry, not a type barrel.
 *
 * Identity keys, evidence shapes, and reading state belong to their modules;
 * the public entry carries the class, its config, and the translation
 * preferences a host resolves.
 * @module tests/host/reader-entry-exports
 */

import { describe, expect, it } from 'vitest'

describe('reader entry exports', () => {
  it('keeps internal reader modules out of the public namespace', async () => {
    const namespace = await import('../../src/reader/index.js')
    expect(namespace.default).toBeDefined()
    expect(namespace.ReaderService).toBeDefined()
    expect(namespace.ReaderConfigSchema).toBeDefined()
    expect(namespace.resolveReaderConfig).toBeDefined()
    for (const internal of [
      'documentIdentityKey',
      'sameDocument',
      'readingStateStorageKeyOf',
      'normalizeReadingState',
    ]) {
      expect(namespace, internal).not.toHaveProperty(internal)
    }
  })
})
