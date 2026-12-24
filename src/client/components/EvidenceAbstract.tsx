import { Fragment, type ReactNode } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {
  SidebarRightNavigationParams,
  SidebarRightResourceParamsMap,
} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { refFieldsOf } from '../../ref-grammar.ts'
import { itemAddress } from '../item-resources.ts'
import notice from './notice.module.css'

export const ABSTRACT_KIND = 'zotero-abstract'
const prefix = 'dsh-resource://zotero-abstract/'
export const ABSTRACT_PATTERN = `${prefix}**`

declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightResourceParamsMap {
    'zotero-abstract': { readonly title?: string; readonly quote: string }
  }
}

export function abstractAddress(sessionId: string, ref: string) {
  return `${prefix}${encodeURIComponent(sessionId)}/${encodeURIComponent(ref)}`
}

function refAt(address: string, sessionId: string) {
  const ownPrefix = `${prefix}${encodeURIComponent(sessionId)}/`
  if (!address.startsWith(ownPrefix)) return undefined
  try {
    const ref = decodeURIComponent(address.slice(ownPrefix.length))
    if (refFieldsOf(ref)?.kind === 'item' && abstractAddress(sessionId, ref) === address) return ref
  } catch {
    return undefined
  }
}

/**
 * Return this plugin's abstract parameters when `address` is a canonical
 * abstract address for `sessionId`.
 */
export function abstractNavigationParams(
  sessionId: string,
  address: string,
  params: SidebarRightNavigationParams | undefined,
): SidebarRightResourceParamsMap['zotero-abstract'] | undefined {
  return refAt(address, sessionId) === undefined
    ? undefined
    : (params as SidebarRightResourceParamsMap['zotero-abstract'] | undefined)
}

type Props = PropsRuntime<'sidebar.right.pane.tab'> & PropsLocale<'zotero'>

export function EvidenceAbstract({
  useResource,
  sessionId,
  useTabInfo,
  useRemoteAccess,
  t,
}: Props) {
  const { tab } = useTabInfo()
  const ref = refAt(tab.navigation.address, sessionId)
  const allowed = useRemoteAccess('zotero/item')
  const address = itemAddress(sessionId, allowed ? ref : undefined)
  const resource = useResource<'zotero-item'>(address)
  const quote = abstractNavigationParams(
    sessionId,
    tab.navigation.address,
    tab.navigation.params,
  )?.quote
  if (
    !address ||
    resource.status === 'failed' ||
    resource.status === 'none' ||
    resource.value?.phase === 'denied'
  )
    return (
      <p role="alert" className={notice.noticeError}>
        {t('chatEvidenceLookupFailed')}
      </p>
    )
  if (resource.value?.phase !== 'ready')
    return (
      <p role="status" className={notice.noticeStatus}>
        {t('sessionPanelChecking')}
      </p>
    )
  const { title, abstract, abstractTruncated } = resource.value.item
  const parts = abstract && quote ? abstract.split(quote) : undefined
  const found = parts !== undefined && parts.length > 1
  return (
    <section>
      <h2>{title}</h2>
      <h3>{t('libraryMetaAbstract')}</h3>
      {!found && quote && (
        <p role="status" className={notice.noticeStatus}>
          {t('chatEvidenceNoMatch')}
        </p>
      )}
      {abstractTruncated && (
        <p role="status" className={notice.noticeStatus}>
          {t('libraryAbstractTruncated')}
        </p>
      )}
      {found ? (
        <p>
          {parts[0]}
          {
            parts.slice(1).reduce<{ offset: number; fragments: ReactNode[] }>(
              (result, text) => {
                const offset = result.offset
                result.fragments.push(
                  <Fragment key={offset}>
                    <mark>{quote}</mark>
                    {text}
                  </Fragment>,
                )
                result.offset += (quote?.length ?? 0) + text.length
                return result
              },
              { offset: parts[0]?.length ?? 0, fragments: [] },
            ).fragments
          }
        </p>
      ) : (
        <p>{abstract}</p>
      )}
    </section>
  )
}
