import { ZOTERO_READER_NOTE_HTML_CHARS, ZOTERO_READER_NOTE_TEXT_CHARS } from '../../constants.ts'
import { refFieldsOf } from '../../ref-grammar.ts'

const MAX_MEMORY_DRAFTS = 16

export interface NoteDraft {
  readonly version?: number
  readonly submitted?: boolean
  readonly fields: Readonly<Record<string, string>>
}

export type NoteDraftRetention = 'stored' | 'memory' | 'unavailable'

/**
 * The outcome of looking up a stored draft. Only `missing` allows a caller to
 * prefill; `corrupt` and `unavailable` keep the stored value for recovery.
 */
export type NoteDraftRead =
  | { readonly kind: 'missing' }
  | {
      readonly kind: 'loaded'
      readonly retention: 'stored' | 'memory'
      readonly draft: NoteDraft
    }
  | { readonly kind: 'corrupt' }
  | { readonly kind: 'unavailable' }

/** Memory fallback drafts owned by one reader scope; a cleared draft shadows inaccessible storage. */
export interface NoteDraftRepository {
  read(key: string | undefined): NoteDraftRead
  write(key: string | undefined, draft?: NoteDraft): NoteDraftRetention
  dispose(): void
}

export function noteDraftKey(
  sessionId: string,
  ref: string,
  operation: 'create' | 'edit' | 'delete',
  origin?: string,
) {
  if (operation === 'delete' || !refFieldsOf(ref)?.serverId) return undefined
  return `dsh-zotero:reader:note-draft:v1:${JSON.stringify(origin === undefined ? [sessionId, ref, operation] : [sessionId, ref, operation, origin])}`
}

export function createNoteDraftRepository(): NoteDraftRepository {
  const memoryDrafts = new Map<string, string | null>()

  const read = (key: string | undefined): NoteDraftRead => {
    if (!key) return { kind: 'missing' }
    const memory = memoryDrafts.has(key)
    let raw: string | null
    try {
      raw = memory ? (memoryDrafts.get(key) ?? null) : sessionStorage.getItem(key)
    } catch {
      // The browser may deny session storage.
      return { kind: 'unavailable' }
    }
    if (raw === null) return { kind: 'missing' }
    if (raw.length > ZOTERO_READER_NOTE_HTML_CHARS) return { kind: 'corrupt' }
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return { kind: 'corrupt' }
    }
    const draft = parsed as Partial<NoteDraft> | null
    if (!draft?.fields || typeof draft.fields !== 'object' || Array.isArray(draft.fields))
      return { kind: 'corrupt' }
    const entries = Object.entries(draft.fields)
    if (
      !entries.every(
        ([name, text]) =>
          /^(?:markdown|(?:format-)?\d{1,6})$/.test(name) &&
          typeof text === 'string' &&
          text.length <= ZOTERO_READER_NOTE_TEXT_CHARS,
      )
    )
      return { kind: 'corrupt' }
    return {
      kind: 'loaded',
      retention: memory ? 'memory' : 'stored',
      draft: {
        version: draft.version,
        submitted: draft.submitted === true,
        fields: Object.fromEntries(entries),
      },
    }
  }

  const write = (key: string | undefined, draft?: NoteDraft): NoteDraftRetention => {
    if (!key) return 'unavailable'
    // Reserve room for the submitted marker before relying on the draft for reconciliation.
    const raw = draft ? JSON.stringify({ ...draft, submitted: draft.submitted === true }) : null
    const oversized = (raw?.length ?? 0) > ZOTERO_READER_NOTE_HTML_CHARS
    const value = oversized ? null : raw
    try {
      if (value === null) sessionStorage.removeItem(key)
      else sessionStorage.setItem(key, value)
      memoryDrafts.delete(key)
      return oversized ? 'unavailable' : 'stored'
    } catch {
      if (!memoryDrafts.has(key) && memoryDrafts.size >= MAX_MEMORY_DRAFTS) return 'unavailable'
      memoryDrafts.set(key, value)
      return oversized ? 'unavailable' : 'memory'
    }
  }

  return {
    read,
    write,
    dispose: () => memoryDrafts.clear(),
  }
}
