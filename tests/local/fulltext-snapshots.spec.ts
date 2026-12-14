/**
 * A fulltext snapshot belongs to one read. Once that read moves on — the
 * caller restarted at `start=0`, or the service tore the read down — the
 * token it was given is spent, and the registry refuses to open or read
 * against it instead of serving a document from a superseded read.
 */
import { describe, expect, it } from 'vitest'
import { FulltextSnapshots } from '../../src/local/fulltext-snapshots.js'
import type { FulltextDocument } from '../../src/local/retrieve-fulltext.js'

const source = { kind: 'ref', ref: 'zotero://user/0/attachment/EFGH5678' } as const

const document = {
  text: 'body',
  textFormat: 'text',
  sourceKind: 'attachment',
  sourceLabel: 'EFGH5678',
} as FulltextDocument

describe('fulltext snapshots', () => {
  it('refuses to open a snapshot once the read that captured it moved on', () => {
    const registry = new FulltextSnapshots()
    const access = { registry, sessionId: 'session-1', current: registry.capture() }
    registry.clear()
    expect(() => registry.open(access, source, document, async () => true)).toThrow(
      'This fulltext snapshot has expired.',
    )
  })

  it('opens a snapshot while its read is still current', () => {
    const registry = new FulltextSnapshots()
    const access = { registry, sessionId: 'session-1', current: registry.capture() }
    const token = registry.open(access, source, document, async () => true)
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
  })
})
