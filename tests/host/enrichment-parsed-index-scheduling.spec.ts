import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { DiagnosticsRecorder } from '../../src/diagnostics.ts'
import { ParsedArtifactStore } from '../../src/enrichment/artifact-store.ts'
import { ZOTERO_PROVIDER_UNAVAILABLE } from '../../src/errors.ts'
import { withTempDir } from '../helpers/temp-dir.ts'
import { deferred } from '../helpers/sync.ts'
import { ARTIFACT, CACHE_KEY, parsedIndexOf as indexOf } from './support/enrichment-artifacts.ts'

it('releases a blocked SQLite worker at the cancellation deadline and reopens its committed index', async () => {
  await withTempDir(async (root) => {
    const index = indexOf()
    const store = new ParsedArtifactStore(root)
    await store.put(CACHE_KEY, { ...ARTIFACT, markdown: 'Aquifer recharge' })
    const deps = {
      store,
      probe: async () => false,
      provider: () => {
        throw new Error('explicit searches do not require a provider')
      },
    }
    const request = {
      query: 'aquifer',
      scope: { kind: 'artifacts' as const, artifactIds: [CACHE_KEY] },
      limit: 1,
    }
    try {
      const initial = await index.search(deps, request, AbortSignal.any([]))
      expect(initial.passages).toMatchObject([{ text: 'Aquifer recharge' }])
      const authorized = deferred<void>()
      const cancel = new AbortController()
      const reason = new Error('Cancel blocked rebuild')
      // The rebuild's last authorization runs immediately before it sends
      // BEGIN IMMEDIATE to its already-open SQLite worker.
      using lock = new DatabaseSync(join(root, 'index.db'))
      const rebuilding = index.rebuild(store, cancel.signal, () => {
        lock.exec('BEGIN IMMEDIATE')
        authorized.resolve()
      })
      const outcome = rebuilding.then(
        () => undefined,
        (error: unknown) => error,
      )
      await Promise.race([authorized.promise, rebuilding])
      cancel.abort(reason)
      const started = performance.now()
      try {
        expect(await outcome).toBe(reason)
        expect(performance.now() - started).toBeLessThan(2_000)
      } finally {
        lock.exec('ROLLBACK')
      }
      expect(await index.search(deps, request, AbortSignal.any([]))).toEqual(initial)
      await index.rebuild(store, AbortSignal.any([]), vi.fn())
      expect(await index.search(deps, request, AbortSignal.any([]))).toEqual(initial)
    } finally {
      await index.close()
    }
  })
})

it('shares one match across identical callers and gives reordered cold scopes separate flights', async () => {
  await withTempDir(async (root) => {
    const index = indexOf()
    const store = new ParsedArtifactStore(root)
    const otherId = 'b'.repeat(64)
    await store.put(CACHE_KEY, { ...ARTIFACT, markdown: 'Reservoir calibration' })
    await store.put(otherId, { ...ARTIFACT, markdown: 'Reservoir turbulence' })
    const diagnostics = new DiagnosticsRecorder()
    diagnostics.setThreshold('debug')
    const entered = deferred()
    const release = deferred()
    const readMeta = store.metaFor.bind(store)
    const meta = vi.spyOn(store, 'metaFor').mockImplementationOnce(async (id) => {
      entered.resolve()
      await release.promise
      return await readMeta(id)
    })
    const deps = {
      store,
      sink: diagnostics.sink,
      probe: async () => false,
      provider: () => {
        throw new Error('explicit searches do not require a provider')
      },
    }
    const search = (artifactIds: string[]) =>
      index.search(
        deps,
        {
          query: 'reservoir',
          scope: { kind: 'artifacts', artifactIds },
          limit: 2,
        },
        AbortSignal.any([]),
      )
    try {
      const first = search([CACHE_KEY, otherId])
      await entered.promise
      const shared = search([CACHE_KEY, otherId, CACHE_KEY])
      const reordered = search([otherId, CACHE_KEY])
      release.resolve()
      const [result, duplicate, independent] = await Promise.all([first, shared, reordered])
      expect(result.passages.map(({ artifactId }) => artifactId)).toEqual([CACHE_KEY, otherId])
      expect(duplicate).toBe(result)
      expect(independent).toEqual(result)
      expect(meta).toHaveBeenCalledTimes(4)
      expect(
        diagnostics.snapshot().entries.filter(({ event }) => event === 'parsed.search.match'),
      ).toHaveLength(2)
    } finally {
      release.resolve()
      await index.close()
    }
  })
})

it('queues distinct searches, removes cancelled waiters and refuses overflow or teardown', async () => {
  await withTempDir(async (root) => {
    const index = indexOf()
    const store = new ParsedArtifactStore(root)
    const entered = deferred<void>()
    const release = deferred<void>()
    const deps = {
      store,
      probe: async () => false,
      provider: () => ({
        parsedSearchAuthority: async () => {
          entered.resolve()
          await release.promise
          return 'S1'
        },
        parsedSearchAttachment: async (ref: string) => ({ serverId: 'S1', attachmentRef: ref }),
      }),
    }
    const signal = AbortSignal.any([])
    const request = (query: string) => ({
      query,
      scope: { kind: 'artifacts' as const, artifactIds: [CACHE_KEY] },
      limit: 1,
    })
    try {
      const active = index.search(
        deps,
        {
          ...request('active'),
          scope: { kind: 'library', library: { type: 'user', id: 0 } },
        },
        signal,
      )
      const closed = expect(active).rejects.toMatchObject({ code: ZOTERO_PROVIDER_UNAVAILABLE })
      await entered.promise
      const cancel = new AbortController()
      const removed = expect(
        index.search(deps, request('obsolete'), cancel.signal),
      ).rejects.toMatchObject({ code: 'ABORTED' })
      const waiting = ['first', 'second', 'third'].map((query) =>
        expect(index.search(deps, request(query), signal)).rejects.toMatchObject({
          code: ZOTERO_PROVIDER_UNAVAILABLE,
        }),
      )
      await expect(index.search(deps, request('full'), signal)).rejects.toMatchObject({
        code: ZOTERO_PROVIDER_UNAVAILABLE,
      })
      cancel.abort()
      await removed
      waiting.push(
        expect(index.search(deps, request('replacement'), signal)).rejects.toMatchObject({
          code: ZOTERO_PROVIDER_UNAVAILABLE,
        }),
      )
      const shutdown = index.close()
      release.resolve()
      await Promise.all([closed, ...waiting, shutdown])
    } finally {
      release.resolve()
      await index.close()
    }
  })
})
