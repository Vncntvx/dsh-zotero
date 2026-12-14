/** Invoked only by the double-gated live write suite on a disposable profile. */
import { expect } from 'vitest'
import type { WriteDomainDeps } from '../../src/local/write-deps.js'
import { batchItems } from '../../src/local/write-batch.js'
import { updateItem } from '../../src/local/write-domain.js'
import { parseSupportedRef } from '../../src/refs.js'

export async function probeMetadata(deps: WriteDomainDeps, serverId: string, collection: string) {
  const create = ['single', 'batch'].map((name) => ({
    itemType: 'journalArticle' as const,
    title: `[dsh-zotero-probe] ${name}`,
    date: '2024',
    doi: `10.1234/probe-${name}`,
    publicationTitle: 'Probe journal',
    abstractNote: 'Probe abstract',
    url: `https://example.org/${name}`,
    collections: [collection],
    tags: ['keep'],
  }))
  const created = await batchItems(deps, { create })
  expect(created.kind, JSON.stringify(created)).toBe('applied')
  expect(created.created).toHaveLength(2)
  const refs = created.created.map(({ ref }) => parseSupportedRef(ref, ['item']))
  const read = async (index: number) =>
    (
      await deps.client.getJson<{ version: number; data: Record<string, unknown> }>(
        `users/0/items/${refs[index]!.key}`,
        undefined,
        { serverId },
      )
    ).json
  const first = refs[0]!
  const seeded = await updateItem(deps, {
    item: first,
    expectedVersion: created.created[0]!.version,
    set: { extra: 'Probe text' },
  })
  if (seeded.kind !== 'applied') throw new Error(`Reconcile probe: ${JSON.stringify(seeded)}`)
  const clear = ['abstractNote', 'date', 'doi', 'extra', 'publicationTitle', 'url'] as const
  const single = await updateItem(deps, { item: first, expectedVersion: seeded.version, clear })
  if (single.kind !== 'applied') throw new Error(`Reconcile probe: ${JSON.stringify(single)}`)
  expect(single.cleared).toEqual(clear)
  const saved = await read(0)
  expect(saved.version).toBe(single.version)
  for (const field of ['abstractNote', 'date', 'DOI', 'extra', 'publicationTitle', 'url'])
    expect(saved.data[field] ?? '').toBe('')
  const second = created.created[1]!
  const update = [
    { ref: first, expectedVersion: single.version, clear },
    {
      ref: refs[1]!,
      expectedVersion: second.version,
      clear: ['url'] as const,
      addTags: ['checked'],
    },
  ]
  await expect(
    batchItems(deps, { update: [update[1]!, { ...update[0]!, expectedVersion: seeded.version }] }),
  ).rejects.toMatchObject({ code: 'ZOTERO_WRITE_CONFLICT' })
  expect((await read(1)).version).toBe(second.version)
  const batch = await batchItems(deps, { update })
  expect(batch, JSON.stringify(batch)).toMatchObject({
    kind: 'applied',
    updated: [
      { index: 0, unchanged: true, version: single.version },
      { index: 1, cleared: ['url'], addedTags: ['checked'] },
    ],
  })
  const after = await read(1)
  expect(after.version).toBe(batch.updated[1]!.version)
  expect(after.data.url ?? '').toBe('')
  expect(after.data.tags).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ tag: 'keep' }),
      expect.objectContaining({ tag: 'checked' }),
    ]),
  )
  expect(after.data.title).toBe(create[1]!.title)
  // Do not issue cleanup writes after any uncertain outcome.
  const trash = await batchItems(deps, { delete: refs })
  expect(trash.kind, JSON.stringify(trash)).toBe('applied')
  expect(trash.deleted.map((row) => row.key).sort()).toEqual(refs.map((ref) => ref.key).sort())
}
