/** Persistent vector stores close only after their root's active rankings release leases. */
import { describe, expect, it, vi } from 'vitest'
import type { PersistentVectorStore } from '../../src/enrichment/semantic/persistent-vector-store.ts'
import { PersistentVectorStoreRegistry } from '../../src/enrichment/semantic/vector-store-registry.ts'
import { deferred } from '../helpers/sync.ts'

function store(close: () => Promise<void>): PersistentVectorStore {
  return {
    read: async () => [],
    write: async () => {},
    close,
  }
}

describe('persistent vector store root lifecycle', () => {
  it('retires a switched root after its last active ranking releases', async () => {
    const closeA = vi.fn(async () => {})
    const closeB = vi.fn(async () => {})
    const registry = new PersistentVectorStoreRegistry((root) =>
      root === '/a' ? store(closeA) : store(closeB),
    )
    const firstA = await registry.acquire('/a')
    const leaseB = await registry.acquire('/b')

    expect(closeA).not.toHaveBeenCalled()
    await firstA.release()
    expect(closeA).toHaveBeenCalledTimes(1)

    const secondA = await registry.acquire('/a')
    expect(secondA.store).not.toBe(firstA.store)
    await secondA.release()
    const closing = registry.closeAll()
    expect(closeB).not.toHaveBeenCalled()
    await leaseB.release()
    await closing
    expect(closeA).toHaveBeenCalledTimes(2)
    expect(closeB).toHaveBeenCalledTimes(1)
  })

  it('reuses a switched root while its earlier ranking still holds a lease', async () => {
    const closeA = vi.fn(async () => {})
    const closeB = vi.fn(async () => {})
    const registry = new PersistentVectorStoreRegistry((root) =>
      root === '/a' ? store(closeA) : store(closeB),
    )
    const firstA = await registry.acquire('/a')
    const leaseB = await registry.acquire('/b')
    const secondA = await registry.acquire('/a')

    expect(secondA.store).toBe(firstA.store)
    expect(closeA).not.toHaveBeenCalled()
    await firstA.release()
    await secondA.release()
    const closing = registry.closeAll()
    await leaseB.release()
    await closing
    expect(closeA).toHaveBeenCalledOnce()
    expect(closeB).toHaveBeenCalledOnce()
  })

  it('does not lease a root that begins closing during a concurrent acquisition', async () => {
    const closeA = vi.fn(async () => {})
    const closeB = vi.fn(async () => {})
    const storesA: PersistentVectorStore[] = []
    const registry = new PersistentVectorStoreRegistry((root) => {
      const created = store(root === '/a' ? closeA : closeB)
      if (root === '/a') storesA.push(created)
      return created
    })

    const pendingA = registry.acquire('/a')
    const pendingB = registry.acquire('/b')
    const [leaseA, leaseB] = await Promise.all([pendingA, pendingB])

    expect(storesA).toHaveLength(2)
    expect(leaseA.store).toBe(storesA[1])
    expect(closeA).toHaveBeenCalledOnce()
    await leaseA.release()
    const closing = registry.closeAll()
    await leaseB.release()
    await closing
    expect(closeA).toHaveBeenCalledTimes(2)
    expect(closeB).toHaveBeenCalledOnce()
  })

  it('waits for a closing root before opening a replacement for that directory', async () => {
    const closeAComplete = deferred()
    const closeA = vi.fn(async () => await closeAComplete.promise)
    const closeB = vi.fn(async () => {})
    const registry = new PersistentVectorStoreRegistry((root) =>
      root === '/a' ? store(closeA) : store(closeB),
    )
    const firstA = await registry.acquire('/a')
    const leaseB = await registry.acquire('/b')
    firstA.release()
    await Promise.resolve()
    expect(closeA).toHaveBeenCalledOnce()

    let acquired = false
    const secondAResult = registry.acquire('/a').then((lease) => {
      acquired = true
      return lease
    })
    await Promise.resolve()
    expect(acquired).toBe(false)
    closeAComplete.resolve()
    const secondA = await secondAResult
    expect(secondA.store).not.toBe(firstA.store)
    await secondA.release()
    const closing = registry.closeAll()
    await leaseB.release()
    await closing
    expect(closeA).toHaveBeenCalledTimes(2)
  })

  it('rejects a pending root acquisition when teardown starts', async () => {
    const closeAComplete = deferred()
    const closeA = vi.fn(async () => await closeAComplete.promise)
    const closeB = vi.fn(async () => {})
    const registry = new PersistentVectorStoreRegistry((root) =>
      root === '/a' ? store(closeA) : store(closeB),
    )
    const firstA = await registry.acquire('/a')
    const leaseB = await registry.acquire('/b')
    firstA.release()
    await Promise.resolve()

    const pendingA = registry.acquire('/a')
    const closing = registry.closeAll()
    closeAComplete.resolve()
    await expect(pendingA).rejects.toThrow('The persistent vector store registry is closed')
    await leaseB.release()
    await closing
    expect(closeA).toHaveBeenCalledOnce()
    expect(closeB).toHaveBeenCalledOnce()
  })

  it('waits for active leases during teardown and closes each root once', async () => {
    const releaseCloseA = deferred()
    const releaseCloseB = deferred()
    const closeA = vi.fn(async () => await releaseCloseA.promise)
    const closeB = vi.fn(async () => await releaseCloseB.promise)
    const registry = new PersistentVectorStoreRegistry((root) =>
      root === '/a' ? store(closeA) : store(closeB),
    )
    const leaseA = await registry.acquire('/a')
    const leaseB = await registry.acquire('/b')
    let finished = false
    const closing = registry.closeAll().then(() => {
      finished = true
    })

    await Promise.resolve()
    expect(finished).toBe(false)
    expect(closeA).not.toHaveBeenCalled()
    expect(closeB).not.toHaveBeenCalled()
    await Promise.all([leaseA.release(), leaseB.release()])
    expect(closeA).toHaveBeenCalledTimes(1)
    expect(closeB).toHaveBeenCalledTimes(1)
    expect(finished).toBe(false)
    releaseCloseA.resolve()
    releaseCloseB.resolve()
    await closing
    expect(finished).toBe(true)
  })
})
