/**
 * The Session panel's Literature section: which Zotero instance the session
 * reads, whether writes are available, and what the session has proved.
 *
 * The section is a native `conversation.session.panel.section` registration.
 * It reads the shared status probe and the `zoteroSources` projection; it
 * opens the Literature Panel tab but cannot switch conversation views (the
 * section owner props expose no `selectView`).
 * @module dsh-zotero/client/components/SessionZoteroSection
 */

import { useSyncExternalStore, type ReactNode } from 'react'
import type { PropsLocale, PropsRuntime, InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import { Button, StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ZoteroStatusView } from '../../contract.ts'
import type { SourceWorkspace } from '../../sources/model.js'
import { useZoteroProbe } from './useZoteroProbe.ts'
import { writeStatusLabel } from './write-label.ts'
import css from './SessionZoteroSection.module.css'

export interface SessionZoteroFace {
  /** The shared single-flight status probe. */
  probe: () => Promise<RemoteResult<ZoteroStatusView>>
  /** Whether the library tab is currently mounted by its own switch. */
  libraryEnabled: () => boolean
  subscribeLibrary: (listener: () => void) => () => void
  /** Open the Literature Panel tab. */
  openLibrary: () => void
}

type Props = PropsRuntime<'conversation.session.panel.section'> &
  PropsLocale<'zotero'> &
  InjectFace<SessionZoteroFace>

/** Render the Literature section. */
export function SessionZoteroSection({
  probe,
  libraryEnabled,
  subscribeLibrary,
  openLibrary,
  presentation,
  useRemoteAccess,
  useProjection,
  t,
}: Props): ReactNode {
  const canStatus = useRemoteAccess('zotero/status')
  const canBrowse = useRemoteAccess('zotero/browse')
  const canWriteDirectly = useRemoteAccess('zotero/createItem')
  const { state } = useZoteroProbe(probe, { initialAutoRun: true, enabled: canStatus })
  const workspace = useProjection('zoteroSources') as SourceWorkspace | undefined
  const data = state.data
  const connected = data?.connected === true
  const checking = state.loading
  const library = useSyncExternalStore(subscribeLibrary, libraryEnabled)
  const healthy = connected && data?.writeSurface?.state !== 'degraded'

  if (!canStatus) return null
  return (
    <div className={css.section} data-presentation={presentation}>
      <div className={css.row} role="status">
        <StateDot state={checking ? 'ongoing' : connected ? 'done' : 'error'} />
        <span>
          {checking
            ? t('sessionPanelChecking')
            : connected
              ? t('sessionPanelConnected')
              : t('sessionPanelOffline')}
        </span>
      </div>
      {connected && data?.serverId !== undefined && (
        <div className={css.meta}>{t('sessionPanelInstance', { serverId: data.serverId })}</div>
      )}
      {data !== undefined && !checking && (
        <div className={css.meta}>
          {t('sessionPanelWriteAgent', {
            status: healthy ? writeStatusLabel(data.write, t) : t('sessionPanelWriteUnavailable'),
          })}
          {' · '}
          {t('sessionPanelWriteUser', {
            status:
              data.userWriteEnabled && healthy && library && canWriteDirectly
                ? t('writeAuthorizedLabel')
                : t('sessionPanelWriteUnavailable'),
          })}
        </div>
      )}
      {workspace !== undefined && (
        <div className={css.meta}>
          {t('sessionPanelCounts', {
            sources: workspace.sourceTotal,
            passages: workspace.evidencePassageTotal,
          })}
        </div>
      )}
      {canBrowse && (
        <Button
          variant="ghost"
          size="sm"
          disabled={!library}
          title={library ? undefined : t('sessionPanelLibraryUnavailable')}
          onClick={openLibrary}
        >
          {t('sessionPanelOpenLibrary')}
        </Button>
      )}
    </div>
  )
}
