import { resolve } from 'node:path'
import type { PersistentVectorStore } from './persistent-vector-store.js'

interface Entry {
  readonly root: string
  readonly store: PersistentVectorStore
  readonly closed: Promise<void>
  readonly resolveClosed: () => void
  readonly rejectClosed: (error: unknown) => void
  active: number
  retired: boolean
  closing: boolean
}

export interface PersistentVectorStoreLease {
  readonly store: PersistentVectorStore
  release(): void
}

/** Owns stores for the active output root and drains retired roots after readers finish. */
export class PersistentVectorStoreRegistry {
  private readonly entries = new Map<string, Entry>()
  private readonly retiredEntries = new Set<Entry>()
  private currentRoot: string | undefined
  private closed = false

  constructor(private readonly create: (root: string) => PersistentVectorStore) {}

  async acquire(root: string): Promise<PersistentVectorStoreLease> {
    if (this.closed) throw new Error('The persistent vector store registry is closed')
    const resolvedRoot = resolve(root)
    this.selectRoot(resolvedRoot)
    let entry: Entry
    while (true) {
      entry = await this.entryFor(resolvedRoot)
      if (this.closed) throw new Error('The persistent vector store registry is closed')
      if (entry.closing) continue
      entry.active++
      if (this.currentRoot === resolvedRoot) {
        entry.retired = false
        this.retiredEntries.delete(entry)
      } else {
        this.retire(entry)
      }
      break
    }
    let released = false
    return {
      store: entry.store,
      release: () => {
        if (released) return
        released = true
        entry!.active--
        this.closeWhenIdle(entry!)
      },
    }
  }

  private selectRoot(root: string): void {
    if (this.currentRoot === root) return
    const previousRoot = this.currentRoot
    this.currentRoot = root
    const previous = previousRoot === undefined ? undefined : this.entries.get(previousRoot)
    if (previous !== undefined) this.retire(previous)
  }

  private retire(entry: Entry): void {
    entry.retired = true
    this.retiredEntries.add(entry)
    this.closeWhenIdle(entry)
  }

  private async entryFor(root: string): Promise<Entry> {
    while (true) {
      if (this.closed) throw new Error('The persistent vector store registry is closed')
      const current = this.entries.get(root)
      if (current !== undefined) {
        if (!current.closing) return current
        await current.closed
        continue
      }
      let resolveClosed!: () => void
      let rejectClosed!: (error: unknown) => void
      const closed = new Promise<void>((resolve, reject) => {
        resolveClosed = resolve
        rejectClosed = reject
      })
      void closed.catch(() => {})
      const entry: Entry = {
        root,
        store: this.create(root),
        closed,
        resolveClosed,
        rejectClosed,
        active: 0,
        retired: false,
        closing: false,
      }
      this.entries.set(root, entry)
      return entry
    }
  }

  async closeAll(): Promise<void> {
    this.closed = true
    this.currentRoot = undefined
    const entries = [...new Set([...this.entries.values(), ...this.retiredEntries])]
    for (const entry of entries) {
      entry.retired = true
      this.closeWhenIdle(entry)
    }
    const outcomes = await Promise.allSettled(entries.map(({ closed }) => closed))
    this.entries.clear()
    const failed = outcomes.find((outcome) => outcome.status === 'rejected')
    if (failed?.status === 'rejected') throw failed.reason
  }

  private closeWhenIdle(entry: Entry): void {
    if (!entry.retired || entry.active > 0 || entry.closing) return
    entry.closing = true
    void Promise.resolve()
      .then(async () => await entry.store.close())
      .then(() => {
        entry.resolveClosed()
        this.retiredEntries.delete(entry)
        if (this.entries.get(entry.root) === entry) this.entries.delete(entry.root)
      }, entry.rejectClosed)
  }
}
