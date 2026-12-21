import type { Context } from '@deepseek-ai/cordis'
import { IconGlobeOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SessionPanelActivityItem } from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type { ParsedTranslationJobs } from '../components/library/parsed-translation-jobs.ts'

const ID = 'zotero-translations'

export function registerTranslationActivity(
  ctx: Context,
  translations: ParsedTranslationJobs,
  open: (sessionId: string, job: ReturnType<ParsedTranslationJobs['getSnapshot']>[number]) => void,
): void {
  const t = ctx.locale.bind('zotero')
  ctx.inject(['sessionPanelActivities'], (scope) => {
    scope.effect(
      () =>
        scope.sessionPanelActivities.register({
          id: ID,
          title: () => t('parsedTranslationBackground'),
          observe: (sessionId) => {
            const access = scope.remoteAccess.source(
              'session',
              sessionId,
              'zotero/documentArtifact',
            )
            return {
              subscribe(listener) {
                const releases = [
                  translations.subscribe(listener),
                  access.subscribe(listener),
                  scope.locale.subscribe(listener),
                ]
                return () => {
                  for (const release of releases) release()
                }
              },
              getSnapshot(): readonly SessionPanelActivityItem[] {
                if (!access.getSnapshot()) return []
                return translations
                  .getSnapshot()
                  .filter((job) => job.sessionId === sessionId)
                  .map((job) => {
                    const progress =
                      job.download !== undefined
                        ? t('parsedTranslationDownload', { percent: job.download })
                        : job.total > 0
                          ? t('parsedTranslationProgress', { done: job.done, total: job.total })
                          : t('parsedTranslationPreparing')
                    const storage =
                      job.persisted === 'too-large'
                        ? t('parsedTranslationTooLarge')
                        : job.persisted === 'quota'
                          ? t('parsedTranslationStorageFull')
                          : job.persisted === 'unavailable'
                            ? t('parsedTranslationStorageUnavailable')
                            : job.persisted === 'saved'
                              ? t('parsedTranslationSaved')
                              : undefined
                    const running = job.status === 'running'
                    return {
                      id: job.id,
                      status:
                        job.status === 'completed'
                          ? 'done'
                          : job.status === 'cancelled'
                            ? 'canceled'
                            : job.status,
                      text: running ? `${progress} · ${job.title}` : job.title,
                      time: job.finishedAt ?? job.startedAt,
                      details: { title: job.title, statusText: running ? progress : storage },
                      onStop: running
                        ? () => access.getSnapshot() && translations.cancel(sessionId, job.id)
                        : undefined,
                      action: {
                        kind: 'goto',
                        onClick: () => {
                          if (!access.getSnapshot()) return
                          open(sessionId, job)
                        },
                      },
                    }
                  })
              },
            }
          },
        }),
      'dsh-zotero: translation activity',
    )
  })
  ctx.slots.inject('conversation.session.panel.activity.icon', () =>
    ctx.slots.register(
      {
        name: 'conversation.session.panel.activity.icon',
        key: ID,
      },
      IconGlobeOutlineRegular,
    ),
  )
}
