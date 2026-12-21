import type { ResourceProvider, Resources } from '@deepseek-ai/dsh-client-resources/client'
import { RemoteError, remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import type {
  ZoteroItemDetailView,
  ZoteroLibraryChangeView,
  ZoteroRemoteContract,
} from '../contract.ts'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import { refFieldsOf } from '../ref-grammar.ts'
import { raceWithSignal } from '../race-signal.ts'
import type { SubscribeLibraryChanges } from './components/library/library-changes.ts'

const prefix = 'dsh-resource://zotero-item/v1/'

export function itemAffected(ref: string, frame: ZoteroLibraryChangeView): boolean {
  const target = refFieldsOf(ref)
  if (!target) return false
  if (!('library' in frame)) return true
  if (frame.library.type !== target.libraryType || frame.library.id !== Number(target.libraryId))
    return false
  if (target.serverId && frame.serverId && target.serverId !== frame.serverId) return false
  return (
    frame.refs === undefined ||
    frame.refs.some((candidate) => {
      const fields = refFieldsOf(candidate)
      return (
        fields?.key === target.key &&
        fields.kind === target.kind &&
        fields.libraryType === target.libraryType &&
        Number(fields.libraryId) === Number(target.libraryId) &&
        (!target.serverId || !fields.serverId || target.serverId === fields.serverId)
      )
    })
  )
}

export function latestItemRevision(
  changes: readonly { readonly revision: number; readonly frame: ZoteroLibraryChangeView }[],
  ref: string,
): number {
  for (let index = changes.length - 1; index >= 0; index -= 1) {
    if (itemAffected(ref, changes[index]!.frame)) return changes[index]!.revision
  }
  return 0
}

export async function itemResult(
  resources: Resources,
  address: string,
  signal: AbortSignal,
  minimumRevision = 0,
): Promise<RemoteResult<ZoteroItemDetailView>> {
  try {
    return { ok: true, value: await readItemResource(resources, address, signal, minimumRevision) }
  } catch (error) {
    signal.throwIfAborted()
    return {
      ok: false,
      error:
        remoteErrorOf(error) ??
        new RemoteError('zotero/item-read', 'Could not read the Zotero item.', {}),
    }
  }
}

export function itemAddress(scope: string, ref: string | undefined, serverId?: string): string {
  const fields = ref === undefined ? undefined : refFieldsOf(ref)
  if (
    fields === undefined ||
    (fields.kind !== 'item' && fields.kind !== 'attachment') ||
    (fields.libraryType === 'user'
      ? Number(fields.libraryId) !== 0
      : Number(fields.libraryId) <= 0) ||
    !Number.isSafeInteger(Number(fields.libraryId)) ||
    (serverId !== undefined && fields.serverId !== undefined && fields.serverId !== serverId)
  )
    return ''
  const server = fields.serverId ?? serverId
  const canonical = `zotero://${fields.libraryType}/${Number(fields.libraryId)}/${fields.kind}/${fields.key}${server ? `?server=${server}` : ''}`
  return `${prefix}${encodeURIComponent(scope)}/${encodeURIComponent(canonical)}`
}

function parseAddress(address: string): { scope: string; ref: string } | undefined {
  if (!address.startsWith(prefix)) return
  const parts = address.slice(prefix.length).split('/')
  if (parts.length !== 2) return
  try {
    const scope = decodeURIComponent(parts[0]!)
    const ref = decodeURIComponent(parts[1]!)
    if (scope.length > 0 && address === itemAddress(scope, ref)) return { scope, ref }
  } catch {
    return undefined
  }
}

type ItemState =
  | { readonly phase: 'loading' | 'denied' }
  | { readonly phase: 'ready'; readonly item: ZoteroItemDetailView; readonly revision: number }

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface ResourceProtocolMap {
    'zotero-item': ItemState
  }
}

interface Access {
  getSnapshot(): boolean
  subscribe(listener: () => void): () => void
}

export function itemResources(
  read: ZoteroRemoteContract['item'],
  accessFor: (scope: string) => Access,
  changes: SubscribeLibraryChanges,
  revisionOf: (ref: string) => number = () => 0,
): ResourceProvider<'zotero-item'> {
  return {
    protocol: 'zotero-item',
    async *open(address, { signal }) {
      const target = parseAddress(address)
      if (!target) {
        yield {
          ok: false,
          error: new RemoteError('zotero/item-address', 'Invalid Zotero item address.', {}),
        }
        return
      }
      const access = accessFor(target.scope)
      let generation = 0
      let readController: AbortController | undefined
      let wake: (() => void) | undefined
      const update = () => {
        generation += 1
        readController?.abort()
        wake?.()
      }
      const offAccess = access.subscribe(update)
      const offChanges = changes((frame) => {
        if (!itemAffected(target.ref, frame)) return
        update()
      })
      signal.addEventListener('abort', update, { once: true })
      try {
        let observed = -1
        while (!signal.aborted) {
          if (observed === generation) {
            await new Promise<void>((resolve) => {
              wake = resolve
            })
            wake = undefined
            continue
          }
          observed = generation
          if (!access.getSnapshot()) {
            yield { ok: true, value: { phase: 'denied' } }
            continue
          }
          yield { ok: true, value: { phase: 'loading' } }
          if (observed !== generation || signal.aborted) continue
          const owned = (readController = new AbortController())
          const revision = revisionOf(target.ref)
          try {
            const result = await raceWithSignal(
              read({ ref: target.ref, include: [], sessionId: target.scope }, owned.signal),
              owned.signal,
            )
            if (owned.signal.aborted || !access.getSnapshot()) continue
            yield result.ok
              ? { ok: true, value: { phase: 'ready', item: result.value, revision } }
              : result
          } catch (error) {
            if (owned.signal.aborted) continue
            yield {
              ok: false,
              error:
                remoteErrorOf(error) ??
                new RemoteError('zotero/item-read', 'Could not read the Zotero item.', {}),
            }
          }
        }
      } finally {
        offChanges()
        offAccess()
        signal.removeEventListener('abort', update)
        readController?.abort()
      }
    },
  }
}

export function readItemResource(
  resources: Resources,
  address: string,
  signal: AbortSignal,
  minimumRevision = 0,
): Promise<ZoteroItemDetailView> {
  if (!address) return Promise.reject(new Error('Invalid Zotero item address.'))
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    const source = resources.source(address)
    let unsubscribe: (() => void) | undefined
    const cleanup = () => {
      unsubscribe?.()
      signal.removeEventListener('abort', abort)
    }
    const abort = () => {
      cleanup()
      reject(signal.reason)
    }
    const check = () => {
      const frame = source.getSnapshot()
      const value = frame.value as ItemState | undefined
      if (frame.status === 'loading' || (value?.phase === 'loading' && frame.status !== 'failed'))
        return
      if (frame.status === 'live' && value?.phase === 'ready' && value.revision < minimumRevision)
        return
      cleanup()
      if (frame.status === 'live' && value?.phase === 'ready') resolve(value.item)
      else reject(frame.failure ?? new Error('Zotero item access is unavailable.'))
    }
    signal.addEventListener('abort', abort, { once: true })
    unsubscribe = source.subscribe(check)
    check()
  })
}
