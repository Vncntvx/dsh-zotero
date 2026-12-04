import { useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ResearchSummary } from '../../../sources/research-model.ts'
import { serverIdOf } from '../../../sources/evidence-match.js'
import type { PdfEvidenceTarget } from '../../../reader/evidence.ts'
import { SourcePageControls } from './SourcePageControls.tsx'
import { useSourcePage, type SourcePageCall } from './useSourcePage.ts'
import css from './workspace.module.css'

interface Props {
  readonly artifacts: readonly ResearchSummary[]
  readonly total?: number | undefined
  readonly currentServerId?: string | undefined
  readonly sessionId?: string
  readonly sourcePage?: SourcePageCall
  readonly workspaceRevision?: number | undefined
  readonly openPdf?: (ref: string, evidence?: PdfEvidenceTarget) => Promise<void>
  readonly t: TranslateNS<'zotero'>
}

export function ResearchArtifacts({
  artifacts,
  total = artifacts.length,
  currentServerId,
  sessionId,
  sourcePage,
  workspaceRevision,
  openPdf,
  t,
}: Props) {
  const [selected, select] = useState<{ id: string; revision: string }>()
  const [historyId, showHistory] = useState<string>()
  const [openError, setOpenError] = useState(false)
  const [researchScope, setResearchScope] = useState<'session' | 'workspace' | 'profile'>('session')
  const sessionScope = researchScope === 'session'
  const list = useSourcePage(sourcePage, {
    sessionId,
    target: { kind: 'research-list' },
    researchScope,
    revision: workspaceRevision,
    offset: sessionScope ? artifacts.length : 0,
    total: sessionScope ? total : 1,
    eager: !sessionScope,
  })
  const entries = [
    ...(sessionScope ? artifacts : []),
    ...list.pages.flatMap(({ workspace }) => workspace.research ?? []),
  ]
  const history = useSourcePage(sourcePage, {
    sessionId,
    target: { kind: 'research-history', id: historyId ?? '' },
    researchScope,
    revision: workspaceRevision,
    offset: 0,
    total: 1,
    enabled: historyId !== undefined,
    eager: true,
  })
  const artifact = entries.find(({ id }) => id === selected?.id)
  const pager = useSourcePage(sourcePage, {
    sessionId,
    target: { kind: 'research', id: selected?.id ?? '', revision: selected?.revision ?? '' },
    researchScope,
    revision: workspaceRevision,
    offset: 0,
    total: artifact === undefined ? 0 : Math.max(1, artifact.rowCount),
    enabled: selected !== undefined && artifact !== undefined,
    eager: true,
  })
  if (entries.length === 0 && sourcePage === undefined) return null
  const header = pager.pages[0]?.workspace.researchHeader
  const shownTotal = list.pages.at(-1)?.total ?? (sessionScope ? total : 0)
  return (
    <details>
      <summary>
        {t('researchArtifacts')} ({shownTotal})
      </summary>
      <div className={css.actionRow} aria-label={t('researchScope')}>
        {(['session', 'workspace', 'profile'] as const).map((scope) => (
          <Button
            key={scope}
            size="sm"
            variant="outline"
            aria-pressed={researchScope === scope}
            onClick={() => {
              setResearchScope(scope)
              select(undefined)
              showHistory(undefined)
            }}
          >
            {t(
              scope === 'session'
                ? 'researchScopeSession'
                : scope === 'workspace'
                  ? 'researchScopeWorkspace'
                  : 'researchScopeProfile',
            )}
          </Button>
        ))}
      </div>
      {sourcePage === undefined && <p>{t('researchLimitedHistory')}</p>}
      {entries.length === 0 && sourcePage !== undefined && <p>{t('researchNoArtifacts')}</p>}
      <ul>
        {entries.map((entry) => (
          <li key={entry.id}>
            {entry.id} · {entry.kind} · {entry.status}
            {entry.originSessionId && (
              <>
                {' '}
                · {t('researchOrigin')} {entry.originSessionId}
              </>
            )}
            {sourcePage !== undefined && (
              <>
                {entry.heads.map((revision) => (
                  <Button
                    key={revision}
                    size="sm"
                    variant="outline"
                    aria-pressed={selected?.id === entry.id && selected.revision === revision}
                    onClick={() => select({ id: entry.id, revision })}
                  >
                    {revision.slice(0, 8)}
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="outline"
                  aria-expanded={historyId === entry.id}
                  onClick={() => showHistory(historyId === entry.id ? undefined : entry.id)}
                >
                  {t('researchHistory')}
                </Button>
                {historyId === entry.id && (
                  <>
                    <ul>
                      {history.pages
                        .flatMap(({ workspace }) => workspace.researchHistory ?? [])
                        .map((item) => (
                          <li key={item.revision}>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => select({ id: entry.id, revision: item.revision })}
                            >
                              {item.revision.slice(0, 8)} · {item.status}
                            </Button>
                          </li>
                        ))}
                    </ul>
                    <SourcePageControls pager={history} label={t('researchHistory')} t={t} />
                  </>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      <SourcePageControls pager={list} label={t('researchArtifacts')} t={t} />
      {artifact && (
        <div className={css.actionRow}>
          {header && (
            <div>
              <p>
                {header.stage} · {header.status}
              </p>
              {header.gaps.length > 0 && (
                <>
                  <strong>{t('researchGaps')}</strong>
                  <ul>
                    {header.gaps.map((gap) => (
                      <li key={gap}>{gap}</li>
                    ))}
                  </ul>
                </>
              )}
              {header.inputs.length > 0 && (
                <>
                  <strong>{t('researchInputs')}</strong>
                  <ul>
                    {header.inputs.map((input) => (
                      <li key={input.artifactId}>
                        {input.artifactId} · {input.revision.slice(0, 8)} {input.rowIds?.join(', ')}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
          <ul>
            {pager.pages
              .flatMap(({ workspace }) => workspace.researchRows ?? [])
              .map((row) => (
                <li key={row.rowId}>
                  <strong>{row.rowId}</strong> {row.origin}
                  {row.text && <p>{row.text}</p>}
                  <dl>
                    {Object.entries(row.fields).map(([field, value]) => (
                      <div key={field}>
                        <dt>{field}</dt>
                        <dd>{String(value ?? '—')}</dd>
                      </div>
                    ))}
                  </dl>
                  {row.observations.map((source) => {
                    const link = row.sources?.find(({ sourceId }) => sourceId === source.id)
                    const attachmentServer =
                      source.attachmentRef && serverIdOf(source.attachmentRef)
                    const sourceServer = source.serverId ?? attachmentServer
                    const matchedServer = sourceServer && currentServerId === sourceServer
                    const documentText = source.kind === 'fulltext' || source.kind === 'annotation'
                    const hasPassage =
                      source.text && !['metadata', 'check', 'citation'].includes(source.kind)
                    return (
                      <details key={source.id}>
                        <summary>
                          {source.ref} · {source.kind} {link?.relation} {source.identityStatus}{' '}
                          {source.pageLabel ||
                            source.locator ||
                            (source.start === undefined
                              ? ''
                              : `${source.start}–${source.previewEnd ?? source.end ?? ''}`)}
                        </summary>
                        {source.originSessionId && (
                          <p>
                            {t('researchOrigin')} {source.originSessionId}
                          </p>
                        )}
                        {(sourceServer || source.attachmentRef) && (
                          <p>
                            {t(
                              sourceServer && matchedServer
                                ? 'researchInstanceMatched'
                                : 'researchLocationUnverified',
                            )}
                          </p>
                        )}
                        <p>
                          {t(
                            link?.quote
                              ? 'researchObservedQuote'
                              : hasPassage
                                ? 'researchObservedPassage'
                                : 'researchMetadata',
                          )}
                        </p>
                        {source.text && <blockquote>{link?.quote ?? source.text}</blockquote>}
                        {source.attachmentRef && openPdf && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!matchedServer}
                            title={matchedServer ? undefined : t('researchLocationUnverified')}
                            onClick={() => {
                              setOpenError(false)
                              const target =
                                source.position ??
                                (source.text && documentText
                                  ? {
                                      sourceType: 'search' as const,
                                      quote: link?.quote ?? source.text,
                                      ...(source.fingerprint && {
                                        contentFingerprint:
                                          'sha256:' + source.fingerprint.replace(/^sha256:/, ''),
                                      }),
                                    }
                                  : undefined)
                              void openPdf(source.attachmentRef!, target).catch(() =>
                                setOpenError(true),
                              )
                            }}
                          >
                            {t('researchOpenSource')}
                          </Button>
                        )}
                      </details>
                    )
                  })}
                </li>
              ))}
          </ul>
          <SourcePageControls pager={pager} label={t('researchArtifacts')} t={t} />
          {openError && <p role="alert">{t('libraryPdfReaderUnavailable')}</p>}
        </div>
      )}
    </details>
  )
}
