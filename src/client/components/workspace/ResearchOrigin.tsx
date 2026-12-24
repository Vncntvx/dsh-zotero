import { useId } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { UseSessions } from '@deepseek-ai/dsh-client-ui-session/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ZoteroResearchOriginRequest } from '../../../contract.ts'
import type { SourcesTabProps } from '../SourcesTab.tsx'
import { researchDate } from './research-labels.ts'

export interface ResearchOriginFace {
  readonly useSessions: UseSessions
  readonly useSessionAccess: SourcesTabProps['useSessionAccess']
  readonly open: (request: ZoteroResearchOriginRequest, returnId: string, originId?: string) => void
  readonly language: string
  readonly cancel: () => void
}

export function ResearchOrigin({
  id,
  face,
  selection,
  now,
  t,
}: {
  readonly id?: string | undefined
  readonly face: ResearchOriginFace
  readonly selection: Omit<ZoteroResearchOriginRequest, 'kind' | 'offset'>
  readonly now: number
  readonly t: TranslateNS<'zotero'>
}) {
  const focusId = useId()
  const titleValue = face.useSessions(({ byId }) =>
    id === undefined ? undefined : byId[id as SessionId]?.displayTitle,
  )
  const updatedAt = face.useSessions(({ byId }) =>
    id === undefined ? undefined : byId[id as SessionId]?.updatedAt,
  )
  const phase = face.useSessions((state) => state.phase)
  const current = id === selection.sessionId
  const inspectHere = face.useSessionAccess(
    selection.sessionId as SessionId,
    'zotero/researchOrigin',
  )
  const inspectThere = face.useSessionAccess(
    (id ?? selection.sessionId) as SessionId,
    'zotero/researchOrigin',
  )
  const canList = face.useSessionAccess((id ?? selection.sessionId) as SessionId, 'session/list')
  const canFollow = face.useSessionAccess(
    (id ?? selection.sessionId) as SessionId,
    'session/follow',
  )
  const canRead = face.useSessionAccess((id ?? selection.sessionId) as SessionId, 'session/events')
  const visible = current || (titleValue !== undefined && canList)
  const title =
    visible && titleValue && titleValue !== id ? titleValue : t('researchUnnamedSession')
  const label = current
    ? t('researchScopeSession')
    : id === undefined
      ? t('researchOriginUnrecorded')
      : visible
        ? title
        : phase === 'pending'
          ? t('researchOriginLoading')
          : t('researchOriginUnavailable')
  const activity = visible ? researchDate(updatedAt, face.language, now) : undefined
  return (
    <span>
      <span>
        {t('researchOrigin')}: {label}
      </span>
      {activity && (
        <span>
          {' '}
          · {t('researchActivity')}:{' '}
          <time title={activity.absolute} dateTime={activity.iso}>
            {activity.relative}
          </time>
        </span>
      )}
      {visible && !current && inspectHere && inspectThere && canFollow && canRead && (
        <Button
          id={focusId}
          variant="ghost"
          size="sm"
          onClick={() => face.open({ ...selection, kind: 'session' }, focusId, id)}
        >
          {t('researchOpenSession')}
        </Button>
      )}
      {(id === undefined || visible) && inspectHere && inspectThere && (
        <Button
          id={`${focusId}-call`}
          variant="ghost"
          size="sm"
          onClick={() => face.open({ ...selection, kind: 'settlement' }, `${focusId}-call`, id)}
        >
          {t(selection.sourceId === undefined ? 'researchOpenSubmission' : 'researchOpenCall')}
        </Button>
      )}
    </span>
  )
}
