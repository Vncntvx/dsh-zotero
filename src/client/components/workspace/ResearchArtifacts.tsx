import { useEffect, useId, useState } from 'react'
import { Button, writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ResearchRevisionOrigin, ResearchSummary } from '../../../sources/research-model.ts'
import { serverIdOf } from '../../../sources/evidence-match.js'
import { selectUrlOf } from '../../actions/open-zotero.ts'
import { ResearchOrigin, type ResearchOriginFace } from './ResearchOrigin.tsx'
import {
  artifactLabels,
  identityLabel,
  relationLabels,
  researchDate,
  rowOriginLabels,
  sourceLabels,
  stageLabel,
  statusLabels,
} from './research-labels.ts'
import type { PdfEvidenceTarget } from '../../../contract.ts'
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
  readonly originFace?: ResearchOriginFace | undefined
  readonly openProtocol?: ((url: string) => Promise<boolean>) | undefined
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
  originFace,
  openProtocol,
  t,
}: Props) {
  const [selected, setSelected] = useState<{
    id: string
    revision: string
    rowIds?: readonly string[] | undefined
  }>()
  function select(next: typeof selected) {
    if (
      next?.id !== selected?.id ||
      next?.revision !== selected?.revision ||
      next?.rowIds !== selected?.rowIds
    )
      originFace?.cancel()
    setSelected(next)
  }
  const [historyId, showHistory] = useState<string>()
  const [openError, setOpenError] = useState(false)
  const [researchScope, setResearchScope] = useState<'session' | 'workspace' | 'profile'>('session')
  const [inspectionOpen, setInspectionOpen] = useState(false)
  const [now, setNow] = useState(Date.now)
  const sectionId = useId()
  useEffect(() => {
    if (!inspectionOpen) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [inspectionOpen])
  const sessionScope = researchScope === 'session'
  const list = useSourcePage(sourcePage, {
    sessionId,
    target: { kind: 'research-list' },
    researchScope,
    revision: sessionScope ? workspaceRevision : undefined,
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
    revision: sessionScope ? workspaceRevision : undefined,
    offset: 0,
    total: 1,
    enabled: historyId !== undefined,
    eager: true,
  })
  const pager = useSourcePage(sourcePage, {
    sessionId,
    target: {
      kind: 'research',
      id: selected?.id ?? '',
      revision: selected?.revision ?? '',
      ...(selected?.rowIds?.length ? { rowIds: selected.rowIds } : {}),
    },
    researchScope,
    revision: sessionScope ? workspaceRevision : undefined,
    offset: 0,
    total: selected === undefined ? 0 : 1,
    enabled: selected !== undefined,
    eager: true,
  })
  if (entries.length === 0 && sourcePage === undefined) return null
  const header = pager.pages[0]?.workspace.researchHeader
  const shownTotal = list.pages.at(-1)?.total ?? (sessionScope ? total : 0)
  const language = originFace?.language ?? 'en'
  const displayStage = (stage: string) => {
    const key = stageLabel(stage)
    return key === undefined ? stage : t(key)
  }
  const rows = pager.pages.flatMap(({ workspace }) => workspace.researchRows ?? [])
  const selectionFor = (artifactId: string, revision: string) => ({
    sessionId: sessionId ?? '',
    scope: researchScope,
    artifactId,
    revision,
  })
  const origin = (
    value: ResearchRevisionOrigin | undefined,
    artifactId: string,
    revision: string,
  ) =>
    originFace &&
    sessionId && (
      <ResearchOrigin
        id={value?.legacy ? undefined : value?.sessionId}
        face={originFace}
        now={now}
        selection={selectionFor(artifactId, revision)}
        t={t}
      />
    )
  return (
    <details
      onToggle={(event) => {
        if (event.target === event.currentTarget) setInspectionOpen(event.currentTarget.open)
      }}
    >
      <summary id={sectionId} data-zotero-research-summary tabIndex={0}>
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
              if (researchScope === scope) return
              setResearchScope(scope)
              if (selected === undefined) originFace?.cancel()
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
      {entries.length === 0 && !list.loading && !list.error && sourcePage !== undefined && (
        <p>{t('researchNoArtifacts')}</p>
      )}
      <ul>
        {entries.map((entry) => (
          <li key={entry.id}>
            <strong>
              {t(artifactLabels[entry.kind])} · {displayStage(entry.stage)}
            </strong>{' '}
            · {t(statusLabels[entry.status])}
            {entry.heads.length > 1 && <p>{t('researchMultipleOrigins')}</p>}
            <TechnicalDetails values={[entry.id]} t={t} />
            {sourcePage !== undefined && (
              <>
                {entry.heads.map((revision) => (
                  <div key={revision}>
                    <Button
                      key={revision}
                      size="sm"
                      variant="outline"
                      aria-pressed={selected?.id === entry.id && selected.revision === revision}
                      onClick={() => select({ id: entry.id, revision })}
                    >
                      {revision.slice(0, 8)}
                    </Button>
                    {origin(
                      entry.headOrigins?.find((head) => head.revision === revision)?.origin,
                      entry.id,
                      revision,
                    )}
                  </div>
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
                              {item.revision.slice(0, 8)} · {t(statusLabels[item.status])}
                            </Button>
                            {origin(item.origin, entry.id, item.revision)}
                            <ResearchTime
                              time={item.origin?.event?.settledAt}
                              now={now}
                              language={language}
                              t={t}
                            />
                            <TechnicalDetails values={[item.revision, item.origin?.callId]} t={t} />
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
      {selected && (
        <div className={css.actionRow}>
          {header && (
            <div>
              <p>
                {t(artifactLabels[header.kind])} · {displayStage(header.stage)} ·{' '}
                {t(statusLabels[header.status])}
              </p>
              {origin(header.origin, selected.id, selected.revision)}
              <ResearchTime
                time={header.origin?.event?.settledAt}
                now={now}
                language={language}
                t={t}
              />
              <TechnicalDetails
                values={[header.artifactId, header.revision, header.origin?.callId]}
                t={t}
              />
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
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            select({
                              id: input.artifactId,
                              revision: input.revision,
                              rowIds: input.rowIds,
                            })
                          }
                        >
                          {t('researchOpenRevision')} · {input.revision.slice(0, 8)}
                        </Button>
                        <TechnicalDetails
                          values={[input.artifactId, input.revision, ...(input.rowIds ?? [])]}
                          t={t}
                        />
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
          <ul>
            {rows.map((row) => (
              <li key={row.rowId}>
                <strong>{row.origin && t(rowOriginLabels[row.origin])}</strong>
                <TechnicalDetails values={[row.rowId]} t={t} />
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
                  const attachmentServer = source.attachmentRef && serverIdOf(source.attachmentRef)
                  const sourceServer = source.serverId ?? attachmentServer
                  const matchedServer = sourceServer && currentServerId === sourceServer
                  const documentText = source.kind === 'fulltext' || source.kind === 'annotation'
                  const hasPassage =
                    source.text && !['metadata', 'check', 'citation'].includes(source.kind)
                  const title =
                    source.title ?? (source.kind === 'metadata' ? source.text : undefined)
                  const selectUrl = matchedServer ? selectUrlOf(source.ref) : null
                  return (
                    <details key={source.id}>
                      <summary>
                        {title ?? source.ref} · {t(sourceLabels[source.kind])}{' '}
                        {link?.relation && t(relationLabels[link.relation])}{' '}
                        {source.identityStatus && t(identityLabel(source.identityStatus))}{' '}
                        {source.pageLabel ||
                          source.locator ||
                          (source.start === undefined
                            ? ''
                            : `${source.start}–${source.previewEnd ?? source.end ?? ''}`)}
                      </summary>
                      {originFace && sessionId && (
                        <ResearchOrigin
                          id={source.originSessionId}
                          face={originFace}
                          now={now}
                          selection={{
                            ...selectionFor(selected.id, selected.revision),
                            rowId: row.rowId,
                            sourceId: source.id,
                          }}
                          t={t}
                        />
                      )}
                      <ResearchTime time={source.observedAt} now={now} language={language} t={t} />
                      <TechnicalDetails
                        values={[source.ref, source.callId, source.identityStatus]}
                        t={t}
                      />
                      {selectUrl && openProtocol && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void openProtocol(selectUrl)}
                        >
                          {t('openInZotero')}
                        </Button>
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

function TechnicalDetails({
  values,
  t,
}: {
  values: readonly (string | undefined)[]
  t: Props['t']
}) {
  const [copied, setCopied] = useState<boolean>()
  const text = values.filter(Boolean).join('\n')
  if (text === '') return null
  return (
    <details>
      <summary>{t('researchTechnicalDetails')}</summary>
      <pre>{text}</pre>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => {
          void writeClipboard(text).then(setCopied, () => setCopied(false))
        }}
      >
        {t('copy')}
      </Button>
      {copied !== undefined && (
        <span role={copied ? 'status' : 'alert'}>
          {t(copied ? 'copied' : 'libraryCopyClipboardUnavailable')}
        </span>
      )}
    </details>
  )
}

function ResearchTime({
  time,
  now,
  language,
  t,
}: {
  time: number | undefined
  now: number
  language: string
  t: Props['t']
}) {
  const date = researchDate(time, language, now)
  if (date === undefined) return <p>{t('researchTimeUnrecorded')}</p>
  return (
    <p>
      {t('researchObservedAt')}:{' '}
      <time dateTime={date.iso} title={date.absolute}>
        {date.relative}
      </time>
    </p>
  )
}
