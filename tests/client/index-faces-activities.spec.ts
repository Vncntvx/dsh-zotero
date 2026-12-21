import { describe, expect, it, vi } from 'vitest'
import { applyEntry, fakeWorld, type FakeApplyWorld } from './helpers/apply-world.ts'

function materialize(world: FakeApplyWorld, name: string) {
  for (const entry of world.injected.filter((item) => item.name === name)) entry.register()
  return world.registered.filter((entry) => entry.name === name)
}

function faceOf<T>(
  world: FakeApplyWorld,
  name: string,
  predicate: (entry: { options: Record<string, unknown> }) => boolean = () => true,
): T {
  const entry = materialize(world, name).find((item) => predicate(item))
  if (entry === undefined) throw new Error(`No ${name} registration matched.`)
  return (entry.options.inject as () => T)()
}

function grantActivities(world: FakeApplyWorld) {
  for (const action of [
    'zotero/documentArtifact',
    'zotero/watchBatchParse',
    'zotero/batchParseStatus',
    'zotero/cancelBatchParse',
  ])
    world.grantedActions.add(action)
}

describe('session panel activities opened from the client entry', () => {
  it('opens running and completed parsed translations with their destination state', async () => {
    const world = fakeWorld()
    grantActivities(world)
    await applyEntry(world)
    const parsed = faceOf<{
      translations: {
        start: (request: Record<string, unknown>) => unknown
        getSnapshot: () => Array<Record<string, unknown>>
      }
    }>(world, 'sidebar.right.pane.tab', (entry) => String(entry.options.key).endsWith('#parsed'))
    parsed.translations.start({
      sessionId: 's1',
      artifactId: 'a'.repeat(64),
      fingerprint: 'f'.repeat(64),
      target: 'zh-CN',
      engine: 'model',
      title: 'Running paper',
      run: () => new Promise(() => {}),
    })
    parsed.translations.start({
      sessionId: 's1',
      artifactId: 'b'.repeat(64),
      target: 'zh-CN',
      engine: 'model',
      title: 'Completed paper',
      run: async () => ({ text: 'done' }),
    })
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    const definition = world.activityDefinitions.find(
      (item) => item.id === 'zotero-translations',
    ) as {
      title: () => string
      observe: (sessionId: string) => {
        subscribe: (listener: () => void) => () => void
        getSnapshot: () => Array<{ status: string; action: { onClick: () => void } }>
      }
    }
    expect(definition.title()).toBeTypeOf('string')
    const observation = definition.observe('s1')
    const unsubscribe = observation.subscribe(() => {})
    const items = observation.getSnapshot()
    expect(items.map((item) => item.status)).toEqual(expect.arrayContaining(['running', 'done']))
    for (const item of items) item.action.onClick()
    expect(
      world.openResourceInCalls.filter((call) => call.address.includes('parsed')),
    ).toHaveLength(2)
    expect(parsed.translations.getSnapshot()).toHaveLength(2)
    unsubscribe()
  })

  it('opens a ready batch operation through the session panel activity', async () => {
    const world = fakeWorld()
    grantActivities(world)
    const remote = (world.ctx as { remote: { zotero: Record<string, unknown> } }).remote.zotero
    const batch = {
      operationId: 'op-1',
      state: 'running',
      total: 2,
      done: 0,
      startedAt: 1,
      current: { title: 'Paper' },
    }
    remote.watchBatchParse = () => ({
      async *[Symbol.asyncIterator]() {
        yield { batch }
        await new Promise(() => {})
      },
      dispose: async () => {},
    })
    await applyEntry(world)
    const definition = world.activityDefinitions.find(
      (item) => item.id === 'zotero-batch-parse',
    ) as {
      title: () => string
      observe: (sessionId: string) => {
        subscribe: (listener: () => void) => () => void
        getSnapshot: () => Array<{
          action: { onClick: () => void }
          onStop?: () => Promise<boolean>
        }>
      }
    }
    expect(definition.title()).toBeTypeOf('string')
    const observation = definition.observe('s1')
    const unsubscribe = observation.subscribe(() => {})
    await new Promise((resolve) => setTimeout(resolve, 0))
    const items = observation.getSnapshot()
    expect(items).toHaveLength(1)
    items[0]!.action.onClick()
    expect(world.openResourceInCalls.at(-1)).toMatchObject({
      sessionId: 's1',
      params: { batchOperationId: 'op-1' },
    })
    await items[0]!.onStop?.()
    unsubscribe()
  })

  it('follows a batch through the explicit none-interactions remote stream', async () => {
    const world = fakeWorld()
    grantActivities(world)
    const connection = (world.ctx as { connection: Record<string, unknown> }).connection
    connection.interactions = 'none'
    const remote = (world.ctx as { remote: { zotero: Record<string, unknown> } }).remote.zotero
    remote.watchBatchParse = () => ({
      async *[Symbol.asyncIterator]() {
        yield {
          batch: {
            operationId: 'op-2',
            state: 'completed',
            total: 1,
            done: 1,
            startedAt: 1,
            finishedAt: 2,
          },
        }
      },
      dispose: vi.fn(async () => {}),
    })
    await applyEntry(world)
    const definition = world.activityDefinitions.find(
      (item) => item.id === 'zotero-batch-parse',
    ) as {
      observe: (sessionId: string) => {
        subscribe: (listener: () => void) => () => void
        getSnapshot: () => Array<{ action?: { onClick: () => void } }>
      }
    }
    const observation = definition.observe('s2')
    const unsubscribe = observation.subscribe(() => {})
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(observation.getSnapshot().length).toBeGreaterThanOrEqual(1)
    unsubscribe()
  })
})
