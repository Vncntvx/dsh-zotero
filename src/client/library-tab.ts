/**
 * The page kind and context-menu icon key the library panel owns. One spelling
 * shared by the tab registration, every opener, and the menu contributions.
 */

/** The right-sidebar page kind the library panel registers. */
export const LIBRARY_TAB_KIND = 'zotero-library'

/** The context-menu icon key shared by the file and item contributions. */
export const LIBRARY_ICON_KEY = 'zotero.library'

import { refFieldsOf } from '../ref-grammar.ts'
import type { SupportedLocalLibrary } from '../contract.ts'

const libraryPrefix = 'dsh-resource://zotero-library/v1/'
export const LIBRARY_TAB_PATTERN = `${libraryPrefix}**`

export function libraryAddressForRef(ref: string, serverId?: string): string | undefined {
  const fields = refFieldsOf(ref)
  if (!fields || !Number.isSafeInteger(Number(fields.libraryId))) return undefined
  if (fields.libraryType === 'user' ? Number(fields.libraryId) !== 0 : Number(fields.libraryId) < 1)
    return undefined
  const instance = fields.serverId ?? serverId
  if (!instance || !/^[A-Za-z0-9_-]{1,64}$/u.test(instance)) return undefined
  return `${libraryPrefix}${instance}/${fields.libraryType}/${Number(fields.libraryId)}/${fields.kind}/${fields.key}`
}

export function libraryTargetOf(address: string | undefined):
  | {
      ref: string
      serverId: string
      kind: NonNullable<ReturnType<typeof refFieldsOf>>['kind']
      library: SupportedLocalLibrary
    }
  | undefined {
  if (!address?.startsWith(libraryPrefix)) return undefined
  const parts = address.slice(libraryPrefix.length).split('/')
  if (parts.length !== 5) return undefined
  const [serverId, type, id, kind, key] = parts as [string, string, string, string, string]
  const ref = `zotero://${type}/${id}/${kind}/${key}?server=${serverId}`
  const fields = refFieldsOf(ref)
  if (!fields || libraryAddressForRef(ref) !== address) return undefined
  return {
    ref,
    serverId,
    kind: fields.kind,
    library: type === 'user' ? { type: 'user', id: 0 } : { type: 'group', id: Number(id) },
  }
}
