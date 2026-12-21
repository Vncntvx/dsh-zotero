import type { Context } from '@deepseek-ai/cordis'
import { IconListPenOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SessionPanelActivityItem } from '@deepseek-ai/dsh-client-ui-session-panel/client'
import { batchDone } from './batch-done.ts'
import type { BatchParseSource } from './batch-parse-source.ts'

const ID = 'zotero-batch-parse'

export function registerBatchParseActivity(
  ctx: Context,
  batches: BatchParseSource,
  open: (sessionId: string, batch: { readonly operationId: string }) => void,
): void {
  const t = ctx.locale.bind('zotero')
  ctx.inject(['sessionPanelActivities'], (scope) => {
    scope.effect(
      () =>
        scope.sessionPanelActivities.register({
          id: ID,
          title: () => t('batchTitle'),
          observe: (sessionId) => {
            const observation = batches.observe(sessionId)
            const cancel = scope.remoteAccess.source(
              'session',
              sessionId,
              'zotero/cancelBatchParse',
            )
            const details = scope.remoteAccess.source(
              'session',
              sessionId,
              'zotero/batchParseStatus',
            )
            return {
              subscribe(listener) {
                const releases = [
                  observation.subscribe(listener),
                  cancel.subscribe(listener),
                  details.subscribe(listener),
                  scope.locale.subscribe(listener),
                ]
                return () => {
                  for (const release of releases) release()
                }
              },
              getSnapshot(): readonly SessionPanelActivityItem[] {
                const { batch, phase } = observation.getSnapshot()
                if (!batch) return []
                const running = batch.state === 'running' || batch.state === 'stopping'
                const text = t('batchProgressCount', { done: batchDone(batch), total: batch.total })
                const current = () => {
                  const snapshot = observation.getSnapshot()
                  return (
                    snapshot.phase === 'ready' && snapshot.batch?.operationId === batch.operationId
                  )
                }
                return [
                  {
                    id: batch.operationId,
                    status: running
                      ? 'running'
                      : batch.state === 'completed'
                        ? 'done'
                        : batch.state === 'cancelled'
                          ? 'canceled'
                          : 'failed',
                    text:
                      running && phase !== 'ready' ? `${text} · ${t('batchProgressPaused')}` : text,
                    time: batch.finishedAt ?? batch.startedAt,
                    details: {
                      statusText: batch.state === 'stopping' ? t('parseStopping') : undefined,
                      description: [
                        t('batchSummary', { ...batch, done: batchDone(batch) }),
                        ...(batch.current
                          ? [t('batchCurrent', { title: batch.current.title })]
                          : []),
                        ...(batch.error ? [batch.error] : []),
                      ],
                    },
                    onStop:
                      phase === 'ready' && batch.state === 'running' && cancel.getSnapshot()
                        ? async () =>
                            current() &&
                            cancel.getSnapshot() &&
                            observation.getSnapshot().batch?.state === 'running' &&
                            (
                              await scope.remote.zotero.cancelBatchParse({
                                sessionId,
                                operationId: batch.operationId,
                              })
                            ).ok
                        : undefined,
                    action: details.getSnapshot()
                      ? {
                          kind: 'goto',
                          onClick: () => {
                            if (!details.getSnapshot()) return
                            open(sessionId, batch)
                          },
                        }
                      : undefined,
                  },
                ]
              },
            }
          },
        }),
      'dsh-zotero: batch parse activity',
    )
  })
  ctx.slots.inject('conversation.session.panel.activity.icon', () =>
    ctx.slots.register(
      {
        name: 'conversation.session.panel.activity.icon',
        key: ID,
      },
      IconListPenOutlineRegular,
    ),
  )
}
