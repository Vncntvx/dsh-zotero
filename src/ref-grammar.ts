/**
 * The `zotero://` ref grammar as regex sources, shared by the host parser
 * (`refs.ts`) and the client's text scanners (the Sources panel extracts refs
 * embedded in call-block args and results). One source so the two halves
 * cannot drift: a client-side copy that lags the host grammar silently drops
 * refs (the group-library forms) the tools legitimately emit. The captures
 * are named, so consumers read them by meaning instead of a positional index
 * that shifts with the grammar.
 */

import type { SupportedLocalLibrary } from './types.js'

/** The object-key source: 8 uppercase alphanumerics. */
export const REF_KEY_SOURCE = '[A-Z0-9]{8}'

/**
 * The `links.attachment.href` key extractor: `/items/<KEY>` with a path
 * boundary, unanchored so query strings and fragments pass through.
 */
export const ATTACHMENT_HREF_PATTERN = new RegExp(`/items/(${REF_KEY_SOURCE})(?:[/?#]|$)`)

/**
 * One canonical Zotero relation path (`/users/<id>/items/<KEY>` or
 * `/groups/<id>/items/<KEY>`), trailing content allowed for the relation
 * forms Zotero serves.
 */
export const ZOTERO_USER_ITEM_PATH_PATTERN = new RegExp(
  `^/users/(\\d+)/items/(${REF_KEY_SOURCE})(?:[/?#].*)?$`,
)

/** The group-library form of {@link ZOTERO_USER_ITEM_PATH_PATTERN}. */
export const ZOTERO_GROUP_ITEM_PATH_PATTERN = new RegExp(
  `^/groups/(\\d+)/items/(${REF_KEY_SOURCE})(?:[/?#].*)?$`,
)

const LIBRARY = '(?<libraryType>user|group)/(?<libraryId>\\d+)'
const KINDS = '(?<kind>item|attachment|annotation|collection|search)'

/** The five object kinds the canonical Zotero ref grammar admits. */
export type RefKind = 'item' | 'attachment' | 'annotation' | 'collection' | 'search'

/** The server-id source: one to 64 URL-safe characters. */
export const SERVER_ID_SOURCE = '[A-Za-z0-9_-]{1,64}'
const SERVER_QUALIFIER = `\\?server=(?<serverId>${SERVER_ID_SOURCE})`

/** Full ref grammar, anchored: the whole string must be exactly one ref. */
export const REF_PATTERN = new RegExp(
  `^zotero://${LIBRARY}/${KINDS}/(?<key>${REF_KEY_SOURCE})(?:${SERVER_QUALIFIER})?$`,
)

/** The identity fields of one canonical ref; `serverId` is absent when unqualified. */
interface RefFields {
  readonly serverId?: string
  readonly libraryType: string
  readonly libraryId: string
  readonly kind: RefKind
  readonly key: string
}

/**
 * Split one canonical ref into its identity fields, or `undefined` when the
 * string is not a ref. Every object-identity comparison shares this parse, so
 * the named groups are read in one place instead of by each caller.
 * @param ref - the string to parse; anything but a whole canonical ref fails.
 * @returns the captured fields, or `undefined` for a non-ref string.
 */
export function refFieldsOf(ref: string): RefFields | undefined {
  const fields = REF_PATTERN.exec(ref)?.groups
  if (fields === undefined) return undefined
  return {
    ...(fields.serverId !== undefined ? { serverId: fields.serverId } : {}),
    libraryType: fields.libraryType,
    libraryId: fields.libraryId,
    kind: fields.kind as RefKind,
    key: fields.key,
  }
}

/**
 * One ref embedded in longer text (tool args, results, prose): the
 * key-bearing prefix, unanchored. Provenance qualifiers are not matched,
 * because key extraction only needs the object identity.
 */
export const REF_IN_TEXT_PATTERN = new RegExp(
  `zotero://${LIBRARY}/${KINDS}/(?<key>${REF_KEY_SOURCE})`,
)

/**
 * Identifier grammar for Zotero item types (e.g. `journalArticle`, `book`, `note`).
 * One initial letter followed by alphanumeric characters.
 */
const ITEM_TYPE_IDENTIFIER_PATTERN = /^[A-Za-z][A-Za-z0-9]*$/

export function isItemTypeIdentifier(value: string): boolean {
  return ITEM_TYPE_IDENTIFIER_PATTERN.test(value)
}

/** Return the supported local library a ref names, or undefined when the ref is outside the local contract. */
export function supportedLibraryOfRef(value: string): SupportedLocalLibrary | undefined {
  const fields = refFieldsOf(value)
  if (fields === undefined) return undefined
  const id = Number(fields.libraryId)
  if (fields.libraryType === 'user') return id === 0 ? { type: 'user', id: 0 } : undefined
  if (!Number.isSafeInteger(id) || id <= 0) return undefined
  return { type: 'group', id }
}
