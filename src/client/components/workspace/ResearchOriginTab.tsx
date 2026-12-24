import { useEffect, useRef, useState } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { Button, FailureNotice, useRetryNotice } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SessionReference, ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type {
  ConversationViewsProps,
  WorkspaceSelectedHandler,
} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {
  InjectFace,
  PropsLocale,
  PropsRenderFactories,
  PropsRenderSlots,
  PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SidebarRightTabParamsMap } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { ZoteroResearchOriginRequest, ZoteroResearchOriginResult } from '../../../contract.ts'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import notice from '../notice.module.css'
import css from './workspace.module.css'

const KIND = 'zotero-research-origin'
type ResearchOriginParams = SidebarRightTabParamsMap['zotero-research-origin']
const TAB_ID = 'dsh-zotero#research-origin'
const CONVERSATION = 'zotero.research.origin.conversation'

interface Selection {
  readonly request: ZoteroResearchOriginRequest
  readonly returnId: string
  readonly originId?: string | undefined
}

declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightTabParamsMap {
    'zotero-research-origin': Selection
  }
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    'zotero.research.origin.conversation': { kind: 'single'; scope: 'session' }
  }
}

function researchOriginParams(tab: {
  readonly kind: string
  readonly navigation: { readonly params: unknown }
}): ResearchOriginParams | undefined {
  return tab.kind === KIND ? (tab.navigation.params as ResearchOriginParams | undefined) : undefined
}

interface Face {
  inspect: (
    request: ZoteroResearchOriginRequest,
    signal: AbortSignal,
  ) => Promise<RemoteResult<ZoteroResearchOriginResult>>
  sessions: ISessions
  language: () => string
}

function ChatOnly({ renderSlot }: ConversationViewsProps) {
  return <>{renderSlot('conversation.session', { view: 'chat' })}</>
}

function OriginConversation({
  renderFactorySlot,
  useSession,
  onWorkspaceSelected,
  t,
}: PropsRuntime<typeof CONVERSATION> &
  PropsRenderFactories &
  PropsLocale<'zotero'> &
  InjectFace<{ onWorkspaceSelected: WorkspaceSelectedHandler }>) {
  const state = useSession(({ openState }) => openState)
  if (state === 'error')
    return (
      <p role="alert" className={notice.error}>
        {t('researchOriginReadFailed')}
      </p>
    )
  if (state !== 'open') return <p role="status">{t('researchOriginLoading')}</p>
  return renderFactorySlot(
    'conversation.content',
    {
      variant: 'embedded',
      phase: 'active',
      hero: false,
      onWorkspaceSelected,
    },
    { slots: { views: ChatOnly } },
  )
}

type TabProps = PropsRuntime<'sidebar.right.pane.tab'> &
  PropsRenderSlots<typeof CONVERSATION> &
  PropsLocale<'zotero'> &
  InjectFace<Face>

function ResearchOriginTab(props: TabProps) {
  const { tab } = props.useTabInfo()
  const params = researchOriginParams(tab)
  const { t } = props
  if (params === undefined || params.request.sessionId !== props.sessionId || !tab.visible)
    return null
  return (
    <section className={css.researchReview} aria-label={t('researchReviewTitle')}>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          tab.actions.close()
          requestAnimationFrame(() => {
            const trigger = document.getElementById(params.returnId)
            const anchor =
              trigger ?? document.querySelector<HTMLElement>('[data-zotero-research-summary]')
            anchor?.focus({ preventScroll: trigger !== null })
          })
        }}
      >
        {t('researchReturn')}
      </Button>
      <OriginBody key={tab.navigation.revision} {...props} {...params} signal={tab.signal} />
    </section>
  )
}

type Call = Extract<ZoteroResearchOriginResult, { kind: 'call' }>

function OriginBody({
  request,
  originId,
  signal,
  inspect,
  sessions,
  language,
  useSessions,
  useSessionAccess,
  SessionProvider,
  renderSlot,
  t,
}: TabProps & Selection & { signal: AbortSignal }) {
  const [kind, setKind] = useState(request.kind)
  const [offset, setOffset] = useState<number>()
  const [retry, setRetry] = useState(0)
  const [value, setValue] = useState<ZoteroResearchOriginResult>()
  const [record, setRecord] = useState<Call>()
  const [reference, setReference] = useState<SessionReference>()
  const [failed, setFailed] = useState(false)
  const [pending, setPending] = useState(false)
  const callHeading = useRef<HTMLHeadingElement>(null)
  const currentAllowed = useSessionAccess(request.sessionId as SessionId, 'zotero/researchOrigin')
  const target = (
    value?.kind === 'session' || value?.kind === 'call'
      ? value.sessionId
      : (originId ?? request.sessionId)
  ) as SessionId
  const targetAllowed = useSessionAccess(target, 'zotero/researchOrigin')
  const follow = useSessionAccess(target, 'session/follow')
  const page = useSessionAccess(target, 'session/events')
  const canList = useSessionAccess(target, 'session/list')
  const listed = useSessions(({ byId }) => byId[target] !== undefined)
  const allowed =
    currentAllowed && targetAllowed && (kind !== 'session' || (follow && page && canList))
  useEffect(() => {
    if (!allowed) {
      setValue(undefined)
      setRecord(undefined)
      return
    }
    const controller = new AbortController()
    const lifetime = AbortSignal.any([signal, controller.signal])
    setFailed(false)
    setPending(true)
    void inspect({ ...request, kind, offset }, lifetime).then(
      (result) => {
        if (lifetime.aborted) return
        setPending(false)
        if (!result.ok) {
          setFailed(true)
          return
        }
        const next = result.value
        setValue(next)
        if (next.kind === 'call')
          setRecord((old) =>
            offset !== undefined &&
            old?.seq === next.seq &&
            old.callId === next.callId &&
            old.sessionId === next.sessionId
              ? { ...next, text: old.text + next.text }
              : next,
          )
        else setRecord(undefined)
      },
      () => {
        if (!lifetime.aborted) {
          setPending(false)
          setFailed(true)
        }
      },
    )
    return () => controller.abort()
  }, [allowed, inspect, kind, offset, request, retry, signal])
  const resolved = value?.kind === 'session' ? (value.sessionId as SessionId) : undefined
  useEffect(() => {
    if (!allowed || !listed || kind !== 'session' || resolved === undefined) return
    try {
      const owned = sessions.retain(sessions.subagentAddress(resolved) ?? resolved, {
        source: 'zoteroResearchOrigin',
        facets: { conversation: true },
        signal,
      })
      let active = true
      void owned.ready.catch(() => {
        if (active && !signal.aborted) setFailed(true)
      })
      setReference(owned)
      return () => {
        active = false
        owned.release()
        setReference(undefined)
      }
    } catch {
      setFailed(true)
    }
  }, [allowed, kind, listed, resolved, retry, sessions, signal])
  const shownCall = value?.kind === 'call' ? value.callId : undefined
  useEffect(() => {
    if (shownCall !== undefined) callHeading.current?.focus()
  }, [shownCall])
  const retryNotice = useRetryNotice(
    failed ? t('researchOriginReadFailed') : undefined,
    pending,
    () => setRetry(retry + 1),
  )
  if (!allowed) return <p role="status">{t('researchOriginDenied')}</p>
  if (retryNotice.message !== undefined)
    return (
      <FailureNotice
        message={retryNotice.message}
        retryLabel={t('sourcePageRetry')}
        retryBusy={retryNotice.retryBusy}
        retryFailed={retryNotice.retryFailed}
        onRetry={retryNotice.onRetry}
      />
    )
  if (value === undefined) return <p role="status">{t('researchOriginLoading')}</p>
  if (value.kind === 'session')
    return !listed ? (
      <p role="status">{t('researchOriginUnavailable')}</p>
    ) : reference ? (
      <SessionProvider session={reference}>{renderSlot(CONVERSATION, {})}</SessionProvider>
    ) : (
      <p role="status">{t('researchOriginLoading')}</p>
    )
  if (value.kind !== 'call' || record === undefined)
    return (
      <p role="status">
        {t(
          value.kind === 'ambiguous'
            ? 'researchOriginAmbiguous'
            : value.kind === 'budget'
              ? 'researchOriginBudget'
              : value.kind === 'denied'
                ? 'researchOriginDenied'
                : value.kind === 'unrecorded'
                  ? 'researchOriginUnrecorded'
                  : 'researchOriginUnavailable',
        )}
      </p>
    )
  return (
    <>
      <h3 ref={callHeading} tabIndex={-1}>
        {record.tool}
      </h3>
      <p>
        {new Date(record.time).toLocaleString(language())} · <code>{record.callId}</code>
      </p>
      <pre>{record.text}</pre>
      {record.nextOffset !== undefined && record.nextOffset !== offset && (
        <Button size="sm" disabled={pending} onClick={() => setOffset(record.nextOffset)}>
          {t('sourcePageMore')}
        </Button>
      )}
      {request.sourceId && kind === 'settlement' && record.tool === 'job_output' && (
        <Button
          size="sm"
          onClick={() => {
            setValue(undefined)
            setRecord(undefined)
            setOffset(undefined)
            setKind('producer')
          }}
        >
          {t('researchOpenProducer')}
        </Button>
      )}
    </>
  )
}

declare module '@deepseek-ai/dsh-api-session-controller/client' {
  interface SessionReferenceSourceMap {
    zoteroResearchOrigin: unknown
  }
}

export function registerResearchOriginTab(ctx: Context, t: PropsLocale<'zotero'>['t']) {
  const disposeType = ctx.sidebarRightTabs.register({
    id: TAB_ID,
    kind: KIND,
    title: () => t('researchReviewTitle'),
  })
  const disposeTab = ctx.slots.inject('sidebar.right.pane.tab', () =>
    ctx.slots.register(
      {
        name: 'sidebar.right.pane.tab',
        key: TAB_ID,
        locale: 'zotero',
        children: { [CONVERSATION]: { kind: 'single', scope: 'session' } },
        inject: (): Face => ({
          inspect: (request, signal) => ctx.remote.zotero.researchOrigin(request, signal),
          sessions: ctx.sessions,
          language: () => ctx.locale.getSnapshot().active,
        }),
      },
      ResearchOriginTab,
    ),
  )
  const disposeConversation = ctx.slots.inject(CONVERSATION, () =>
    ctx.slots.register(
      {
        name: CONVERSATION,
        locale: 'zotero',
        inject: () => ({
          onWorkspaceSelected: ((id, adopt) =>
            ctx.uiWorkspace.openWorkspace(id, adopt)) satisfies WorkspaceSelectedHandler,
        }),
      },
      OriginConversation,
    ),
  )
  return () => {
    disposeConversation()
    disposeTab()
    disposeType()
  }
}

export function openResearchOrigin(
  ctx: Context,
  request: ZoteroResearchOriginRequest,
  returnId: string,
  originId?: string,
) {
  if (ctx.sidebarRight.mounted.getSnapshot() !== request.sessionId) return
  ctx.sidebarRight.openContent(KIND, { request, returnId, originId }, { key: 'research-origin' })
}

export function closeResearchOrigin(ctx: Context, sessionId: string): void {
  if (ctx.sidebarRight.mounted.getSnapshot() !== sessionId) return
  const tab = ctx.sidebarRight.openTabs
    .getSnapshot()
    .find((tab) => tab.sessionId === sessionId && tab.kind === KIND)
  if (tab !== undefined) ctx.sidebarRight.close(tab.tabId)
}
