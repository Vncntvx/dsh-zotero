import type { SupportedLocalLibrary, ZoteroLibraryChangeView } from './contract.js'
import { refFieldsOf } from './ref-grammar.js'
import type {
  ZoteroBatchItemsResult,
  ZoteroCreateAnnotationsResult,
  ZoteroCreateNoteResult,
  ZoteroRestoreItemsResult,
  ZoteroWriteCommittedUnverified,
  ZoteroWriteDeclined,
} from './types.js'

const MAX_REFS = 256
const MAX_PENDING = 64
type Source = Extract<ZoteroLibraryChangeView, { source: string }>['source']
type WithoutSequence<T> = T extends { sequence: number } ? Omit<T, 'sequence'> : never
type Change = WithoutSequence<Exclude<ZoteroLibraryChangeView, { kind: 'baseline' | 'resync' }>>

type WriteEffect =
  | ZoteroWriteDeclined
  | ZoteroBatchItemsResult
  | ZoteroRestoreItemsResult
  | ZoteroCreateAnnotationsResult
  | ZoteroCreateNoteResult
  | ZoteroWriteCommittedUnverified
  | {
      readonly kind: 'applied' | 'deleted'
      readonly ref?: string
      readonly serverId?: string
      readonly unchanged?: boolean
      readonly parentItem?: string
      readonly parentRef?: string
      readonly previousParentRef?: string
    }

/** Parent objects a result names, so a child write also invalidates its parent. */
function parentRefsOf(result: object): (string | undefined)[] {
  const value = result as {
    parentItem?: string
    parentRef?: string
    previousParentRef?: string
  }
  return [value.parentItem, value.parentRef, value.previousParentRef]
}

/** Read effects from typed receipts. Unknown descendant relationships invalidate the library. */
export function writeEffects(result: WriteEffect, source: Source, relatedRef?: string): Change[] {
  if ('kind' in result && result.kind === 'declined') return []
  if ('created' in result || 'restored' in result) {
    const committed =
      'restored' in result
        ? result.restored
            .filter((item) => item.restored)
            .flatMap((item) => [item.ref, ...(item.children ?? []).map(({ ref }) => ref)])
        : [
            ...result.created.map(({ ref }) => ref),
            ...('updated' in result
              ? result.updated.filter((item) => !item.unchanged).map(({ ref }) => ref)
              : []),
            ...('deleted' in result
              ? result.deleted.flatMap(({ ref, children }) => [ref, ...children])
              : []),
          ]
    committed.push(...result.failed.flatMap(({ completedRefs }) => completedRefs ?? []))
    const changes: Change[] = []
    if (committed.length)
      changes.push(effect('committed', source, result.serverId, [...committed, relatedRef]))
    if (result.unverified.length)
      changes.push(
        effect(
          'uncertain',
          source,
          result.serverId,
          result.unverified.some(({ ref }) => ref === undefined)
            ? undefined
            : [
                ...result.unverified.flatMap((item) => [item.ref, ...parentRefsOf(item)]),
                relatedRef,
              ],
        ),
      )
    return changes
  }
  if ('unchanged' in result && result.unchanged) return []
  if (result.kind === 'committed-unverified') {
    return [
      effect(
        'uncertain',
        source,
        result.serverId,
        result.ref === undefined &&
          result.parentRef === undefined &&
          result.completedRefs === undefined
          ? undefined
          : [result.ref, ...parentRefsOf(result), relatedRef, ...(result.completedRefs ?? [])],
      ),
    ]
  }
  const candidates = [result.ref, ...parentRefsOf(result), relatedRef]
  return [
    effect(
      'committed',
      source,
      result.serverId,
      candidates.every((candidate) => candidate === undefined) ? undefined : candidates,
    ),
  ]
}

function effect(
  kind: Change['kind'],
  source: Source,
  serverId?: string,
  candidates?: readonly (string | undefined)[],
): Change {
  const unique = [...new Set(candidates?.filter((ref): ref is string => ref !== undefined))]
  const parsed = unique.map((ref) => ({ ref, fields: refFieldsOf(ref) }))
  const library = libraryOf(parsed)
  const enumerable =
    unique.length > 0 &&
    unique.length <= MAX_REFS &&
    parsed.every(({ fields }) => fields !== undefined && sameLibrary(fields, library))
  return {
    kind,
    source,
    library,
    ...(serverId ? { serverId } : {}),
    ...(enumerable ? { refs: unique } : {}),
  }
}

/** Every write targets one library; the first parseable ref names it. */
function libraryOf(
  refs: readonly { readonly fields?: ReturnType<typeof refFieldsOf> }[],
): SupportedLocalLibrary {
  for (const { fields } of refs) {
    if (fields === undefined) continue
    if (fields.libraryType === 'group') return { type: 'group', id: Number(fields.libraryId) }
    return { type: 'user', id: 0 }
  }
  return { type: 'user', id: 0 }
}

function sameLibrary(
  fields: NonNullable<ReturnType<typeof refFieldsOf>>,
  library: SupportedLocalLibrary,
): boolean {
  return fields.libraryType === library.type && Number(fields.libraryId) === library.id
}

export function uncertainWrite(source: Source, refs: readonly string[]): Change {
  const instance = refs[0] === undefined ? undefined : refFieldsOf(refs[0])?.serverId
  return effect('uncertain', source, instance, refs)
}

export class LibraryChanges {
  private sequence = 0
  get revision(): number {
    return this.sequence
  }
  private readonly changes: ZoteroLibraryChangeView[] = []
  private readonly subscribers = new Set<(frame: ZoteroLibraryChangeView) => void>()
  private readonly lifetime = new AbortController()

  publish(change: Change): void {
    const frame = { ...change, sequence: ++this.sequence }
    this.remember(frame)
    for (const send of this.subscribers) send(frame)
  }

  resync(): void {
    const frame = { kind: 'resync' as const, sequence: ++this.sequence }
    this.remember(frame)
    for (const send of this.subscribers) send(frame)
  }

  private remember(frame: ZoteroLibraryChangeView): void {
    this.changes.push(frame)
    if (this.changes.length > MAX_PENDING) this.changes.shift()
  }

  /** An unrelated write does not invalidate a previously verified parent. */
  changedSince(ref: string, revision: number): boolean {
    if (revision === this.sequence) return false
    const first = this.changes[0]
    const target = refFieldsOf(ref)
    if (!first || revision < first.sequence - 1 || !target) return true
    return this.changes.some(
      (frame) =>
        frame.sequence > revision &&
        (!('library' in frame) ||
          (frame.library.type === target.libraryType &&
            frame.library.id === Number(target.libraryId) &&
            (frame.serverId === undefined ||
              target.serverId === undefined ||
              frame.serverId === target.serverId) &&
            (frame.refs === undefined ||
              frame.refs.some((candidate) => {
                const fields = refFieldsOf(candidate)
                return fields?.kind === target.kind && fields.key === target.key
              })))),
    )
  }

  close(): void {
    this.lifetime.abort()
    this.subscribers.clear()
  }

  async *follow(signal: AbortSignal): AsyncGenerator<ZoteroLibraryChangeView> {
    signal = AbortSignal.any([signal, this.lifetime.signal])
    signal.throwIfAborted()
    const queue: ZoteroLibraryChangeView[] = []
    let wake: (() => void) | undefined
    const notify = () => wake?.()
    const offer = (frame: ZoteroLibraryChangeView) => {
      if (queue.length >= MAX_PENDING || frame.kind === 'resync') {
        queue.length = 0
        queue.push({ kind: 'resync', sequence: frame.sequence })
      } else queue.push(frame)
      notify()
    }
    this.subscribers.add(offer)
    signal.addEventListener('abort', notify, { once: true })
    try {
      yield { kind: 'baseline', sequence: this.sequence }
      while (!signal.aborted) {
        const next = queue.shift()
        if (next !== undefined) yield next
        else
          await new Promise<void>((resolve) => {
            wake = resolve
          })
      }
    } finally {
      signal.removeEventListener('abort', notify)
      this.subscribers.delete(offer)
    }
  }
}
