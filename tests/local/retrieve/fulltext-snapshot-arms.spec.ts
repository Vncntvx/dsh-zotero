/**
 * Snapshot-consistency failure arms: a request that cannot be bound to a live
 * snapshot must fail before a second source read is served under the wrong
 * authority.
 * @module tests/local/retrieve/fulltext-snapshot-arms
 */
import { expect, it, vi } from 'vitest'
import type { FulltextSnapshotAccess } from '../../../src/local/fulltext-snapshots.js'
import { attachmentRef } from '../../helpers/server/keys.js'
import { RETRIEVE_ATTACHMENT } from '../../helpers/retrieve-fixtures.js'
import { WINDOW_CHARS, boot, enhancerOf, hit, providerOf } from './support/fulltext.js'

const source = { kind: 'ref' as const, ref: attachmentRef(RETRIEVE_ATTACHMENT.key) }
const request = {
  mode: 'fulltext',
  consistency: 'snapshot',
  source,
  start: 0,
  maxChars: WINDOW_CHARS,
} as const

function snapshot(current = true): FulltextSnapshotAccess {
  return {
    sessionId: 'reader-session',
    current: () => current,
    registry: {
      read: vi.fn(),
      open: vi.fn(() => 'token'),
    } as unknown as FulltextSnapshotAccess['registry'],
  }
}

it('refuses snapshot consistency when the provider serves no snapshot registry', async () => {
  const server = await boot()
  await expect(providerOf(server).retrieve(request)).rejects.toMatchObject({
    code: 'ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED',
  })
  expect(server.requests).toHaveLength(0)
})

it('refuses a continuation attached to the first window of a snapshot', async () => {
  const server = await boot()
  await expect(
    providerOf(server).retrieve(
      { ...request, continuation: 'first-window-token' },
      undefined,
      undefined,
      snapshot(),
    ),
  ).rejects.toMatchObject({ code: 'ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED' })
  expect(server.requests).toHaveLength(0)
})

it('expires a first window when the session snapshot was dropped after the read', async () => {
  const server = await boot()
  await expect(
    providerOf(server, enhancerOf(hit('ABCDEFGHIJKLMNOP'))).retrieve(
      request,
      undefined,
      undefined,
      snapshot(false),
    ),
  ).rejects.toMatchObject({ code: 'ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED' })
})

it('does not keep a published spill when the source is withdrawn after the write', async () => {
  const server = await boot()
  const enhancer = {
    lookup: async (
      _input: unknown,
      _signal: unknown,
      observe?: (check: () => Promise<boolean>) => void,
    ) => {
      let checks = 0
      observe?.(async () => {
        checks += 1
        return checks === 1
      })
      return hit('ABCDEFGHIJKLMNOP')
    },
  }
  const spill = vi.fn(async () => undefined)
  await expect(
    providerOf(server, enhancer as never).retrieve(request, undefined, spill, snapshot()),
  ).rejects.toMatchObject({ code: 'ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED' })
  expect(spill).toHaveBeenCalledExactlyOnceWith('ABCDEFGHIJKLMNOP')
})
