import { Fragment, useEffect, useState, type ReactNode } from 'react'
import type { PropsLocale, PropsRuntime, InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { ZoteroItemDetailView } from '../../contract.ts'
import { refFieldsOf } from '../../ref-grammar.ts'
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

type Props = PropsRuntime<'sidebar.right.pane.tab'> &
  PropsLocale<'zotero'> &
  InjectFace<{
    item(ref: string, signal: AbortSignal): Promise<RemoteResult<ZoteroItemDetailView>>
  }>

export function EvidenceAbstract({ item, sessionId, useTabInfo, useRemoteAccess, t }: Props) {
  const { tab } = useTabInfo()
  const ref = refAt(tab.navigation.address, sessionId)
  const allowed = useRemoteAccess('zotero/item')
  return (
    <AbstractBody
      key={`${tab.navigation.address}:${tab.navigation.revision}:${allowed}`}
      refString={allowed ? ref : undefined}
      signal={tab.signal}
      quote={(tab.navigation.params as { quote?: string } | undefined)?.quote}
      item={item}
      t={t}
    />
  )
}

function AbstractBody({
  refString,
  signal,
  quote,
  item,
  t,
}: Pick<Props, 'item' | 't'> & {
  refString?: string
  signal: AbortSignal
  quote?: string
}) {
  const [state, setState] = useState<ZoteroItemDetailView | null>()
  useEffect(() => {
    if (!refString) return
    const owned = new AbortController()
    const request = AbortSignal.any([signal, owned.signal])
    void item(refString, request).then(
      (result) => {
        if (!request.aborted) setState(result.ok ? result.value : null)
      },
      () => {
        if (!request.aborted) setState(null)
      },
    )
    return () => owned.abort()
  }, [item, refString, signal])
  if (!refString || state === null)
    return (
      <p role="alert" className={notice.noticeError}>
        {t('chatEvidenceLookupFailed')}
      </p>
    )
  if (!state)
    return (
      <p role="status" className={notice.noticeStatus}>
        {t('sessionPanelChecking')}
      </p>
    )
  const { title, abstract, abstractTruncated } = state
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
