import { expect, it } from 'vitest'
import { LibraryChanges, writeEffects } from '../../src/library-changes.js'

const ref = 'zotero://user/0/item/PAPER001?server=S1'

it('publishes concrete write effects after the baseline, omitting unchanged outcomes', async () => {
  const source = new LibraryChanges()
  const controller = new AbortController()
  const stream = source.follow(controller.signal)
  expect((await stream.next()).value).toEqual({ kind: 'baseline', sequence: 0 })
  expect(writeEffects({ kind: 'applied', ref, unchanged: true }, 'owner')).toEqual([])
  for (const change of writeEffects({ kind: 'applied', ref, serverId: 'S1' }, 'agent'))
    source.publish(change)
  expect((await stream.next()).value).toMatchObject({
    kind: 'committed',
    refs: [ref],
    sequence: 1,
    source: 'agent',
  })
  controller.abort()
  expect((await stream.next()).done).toBe(true)
})

it('resynchronizes when a slow subscriber falls behind the queue bound', async () => {
  const source = new LibraryChanges()
  const stream = source.follow(new AbortController().signal)
  await stream.next()
  const [change] = writeEffects({ kind: 'applied', ref, serverId: 'S1' }, 'agent')
  for (let index = 0; index < 65; index += 1) source.publish(change!)
  expect((await stream.next()).value).toEqual({ kind: 'resync', sequence: 65 })
  source.close()
  expect((await stream.next()).done).toBe(true)
})

const parent = 'zotero://user/0/item/PARENT01?server=S1'
const group = 'zotero://group/42/item/PAPER001?server=S1'

it('names a child write parent so the parent is invalidated too', () => {
  expect(
    writeEffects({ kind: 'applied', ref, serverId: 'S1', parentItem: parent }, 'agent'),
  ).toEqual([
    {
      kind: 'committed',
      source: 'agent',
      serverId: 'S1',
      library: { type: 'user', id: 0 },
      refs: [ref, parent],
    },
  ])
  expect(
    writeEffects({ kind: 'deleted', ref, serverId: 'S1', parentRef: parent }, 'agent')[0]?.refs,
  ).toEqual([ref, parent])
  expect(
    writeEffects(
      {
        kind: 'applied',
        ref,
        serverId: 'S1',
        parentRef: parent,
        previousParentRef: 'zotero://user/0/item/PREV0001?server=S1',
      },
      'agent',
    )[0]?.refs,
  ).toEqual([ref, parent, 'zotero://user/0/item/PREV0001?server=S1'])
})

it('keeps parent refs on uncertain outcomes and publishes a library frame for unknown refs', () => {
  expect(
    writeEffects(
      {
        kind: 'committed-unverified',
        committed: true,
        retryable: false,
        reason: 'commit-unknown',
        serverId: 'S1',
        parentRef: parent,
        completedRefs: [ref],
      },
      'owner',
    ),
  ).toEqual([
    {
      kind: 'uncertain',
      source: 'owner',
      serverId: 'S1',
      library: { type: 'user', id: 0 },
      refs: [parent, ref],
    },
  ])
  expect(writeEffects({ kind: 'applied', serverId: 'S1' }, 'agent')).toEqual([
    { kind: 'committed', source: 'agent', serverId: 'S1', library: { type: 'user', id: 0 } },
  ])
})

it('publishes no change for a declined write', () => {
  expect(writeEffects({ kind: 'declined', reason: 'write-disabled' } as never, 'agent')).toEqual([])
})

it('drops refs and names the group library when a write mixes libraries', () => {
  const mixed = writeEffects({ kind: 'applied', ref, serverId: 'S1', parentRef: group }, 'agent')
  expect(mixed).toEqual([
    { kind: 'committed', source: 'agent', serverId: 'S1', library: { type: 'user', id: 0 } },
  ])
  const grouped = writeEffects(
    { kind: 'applied', ref: group, serverId: 'S1', parentRef: 'zotero://group/42/item/PARENT01' },
    'agent',
  )
  expect(grouped[0]).toMatchObject({
    library: { type: 'group', id: 42 },
    refs: [group, 'zotero://group/42/item/PARENT01'],
  })
  const unparseable = writeEffects(
    { kind: 'applied', ref, serverId: 'S1', parentRef: 'not-a-ref' },
    'agent',
  )
  expect(unparseable[0]).not.toHaveProperty('refs')
})

it('invalidates a verified parent only when a later frame touches it', () => {
  const source = new LibraryChanges()
  source.publish(writeEffects({ kind: 'applied', ref, serverId: 'S1' }, 'agent')[0]!)
  const revision = source.revision
  source.publish(writeEffects({ kind: 'applied', ref: group, serverId: 'S2' }, 'agent')[0]!)
  expect(source.changedSince(parent, revision)).toBe(false)
  source.publish(
    writeEffects(
      { kind: 'applied', ref: 'zotero://user/0/item/NOTE0001?server=S1', parentItem: parent },
      'agent',
    )[0]!,
  )
  expect(source.changedSince(parent, revision)).toBe(true)
  const after = source.revision
  source.resync()
  expect(source.changedSince(parent, after)).toBe(true)
})

it('treats a library frame or a revision behind the retained history as changed', () => {
  const source = new LibraryChanges()
  source.publish({
    kind: 'committed',
    source: 'agent',
    library: { type: 'user', id: 0 },
    serverId: 'S1',
  })
  expect(source.changedSince(parent, 0)).toBe(true)
  source.close()
  expect(source.changedSince(parent, 0)).toBe(true)
})

it('walks restored children and falls back to the library when the first ref is unparseable', () => {
  const restored = writeEffects(
    {
      kind: 'restored',
      restored: [
        { ref, restored: true, children: [{ ref: 'zotero://user/0/item/CHILD001?server=S1' }] },
        { ref: group, restored: false },
      ],
      failed: [],
      unverified: [],
    } as never,
    'agent',
  )
  expect(restored[0]).toMatchObject({
    refs: [ref, 'zotero://user/0/item/CHILD001?server=S1'],
  })
  const withBadFirst = writeEffects(
    { kind: 'applied', ref: 'not-a-ref', parentRef: ref, serverId: 'S1' },
    'agent',
  )
  expect(withBadFirst[0]).toMatchObject({ library: { type: 'user', id: 0 } })
})

it('marks an unparseable target as changed and wakes a waiting follower on resync', async () => {
  const source = new LibraryChanges()
  source.publish(writeEffects({ kind: 'applied', ref, serverId: 'S1' }, 'agent')[0]!)
  source.publish(writeEffects({ kind: 'applied', ref, serverId: 'S1' }, 'agent')[0]!)
  expect(source.changedSince('not-a-ref', 1)).toBe(true)
  const controller = new AbortController()
  const iterator = source.follow(controller.signal)
  expect((await iterator.next()).value).toMatchObject({ kind: 'baseline' })
  const waiting = iterator.next()
  source.resync()
  expect((await waiting).value).toMatchObject({ kind: 'resync' })
  controller.abort()
  expect((await iterator.next()).done).toBe(true)
  source.close()
})
