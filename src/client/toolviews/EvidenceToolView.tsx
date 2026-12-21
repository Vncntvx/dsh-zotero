import { useEffect, useMemo, useState } from 'react'
import { Button, IconSearchOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { asRecord, asString, numberField } from '../../json.js'
import { errorSummaryOf, metaOf, resultTextOf, textArg } from '../../sources/presenters.js'
import {
  cardResultOf,
  isEvidenceCardTool,
  type EvidenceCardTool,
} from '../../sources/tool-card-result.js'
import { readCompleteResult } from '../result-reader.ts'
import { downloadBlob } from '../download.ts'
import { useScholarlyJob } from './useScholarlyJob.ts'
import { RawTextFallback, ZoteroToolRow } from './ZoteroToolRow.tsx'
import {
  coverageSummary,
  directionLabel,
  EvidenceResultBody,
  type CardTranslate,
} from './EvidenceResultBody.tsx'
import notice from '../components/notice.module.css'

type Props = PropsRuntime<'tool.call.toolview'> & PropsLocale<'zotero'>

const TITLE = {
  zotero_search_parsed: 'cardParsed',
  scholarly_search: 'cardSearch',
  scholarly_get: 'cardGet',
  scholarly_citations: 'cardCitations',
  scholarly_read: 'cardRead',
  scholarly_verify: 'cardVerify',
  scholarly_cite: 'cardCite',
} as const

function summaryOf(
  tool: EvidenceCardTool,
  facts: Record<string, unknown>,
  t: CardTranslate,
): string {
  const returned = numberField(facts, 'returned')
  const pieces = [returned === undefined ? '' : t('cardReturned', { count: returned })]
  const attempted = numberField(facts, 'attempted')
  const answered = numberField(facts, 'answered')
  if (attempted !== undefined && answered !== undefined)
    pieces.push(t('cardAnswered', { answered, attempted }))
  if (tool === 'zotero_search_parsed') {
    if (typeof facts.total === 'number')
      pieces.push(t('toolSummaryEvidence', { count: facts.total }))
    const coverage = asRecord(facts.coverage)
    if (coverage) pieces.push(coverageSummary(coverage, t))
  }
  if (tool === 'scholarly_citations') {
    pieces.push(directionLabel(facts.direction, t))
    if (typeof facts.total === 'number') pieces.push(t('cardTotal', { count: facts.total }))
    if (facts.anchorStatus === 'unrecognized') pieces.push(t('cardAnchorUnknown'))
    if (facts.anchorStatus === 'failed') pieces.push(t('cardUnavailable'))
  }
  if (tool === 'scholarly_get' && returned !== 0) {
    if (facts.match === 'exact-title') pieces.push(t('cardExactTitle'))
    if (facts.match === 'closest-title') pieces.push(t('cardClosestTitle'))
  }
  if (
    tool === 'scholarly_read' &&
    typeof facts.start === 'number' &&
    typeof facts.end === 'number' &&
    typeof facts.totalChars === 'number'
  )
    pieces.push(
      t('toolSummaryFulltextWindow', {
        start: facts.start,
        end: facts.end,
        total: facts.totalChars,
      }),
    )
  if (tool === 'scholarly_verify' && typeof facts.checked === 'number') {
    pieces.push(
      t('cardVerdicts', {
        verified: String(facts.verified),
        check: String(facts.check),
        notFound: String(facts.not_found),
        unverified: String(facts.unverified),
      }),
    )
  }
  if (
    tool === 'scholarly_cite' &&
    typeof facts.resolved === 'number' &&
    typeof facts.requested === 'number'
  )
    pieces.push(
      t('cardResolved', {
        resolved: facts.resolved,
        requested: facts.requested,
        format: String(facts.format),
      }),
    )
  return pieces.filter(Boolean).join(' · ')
}

function LoadResult({
  sessionId,
  seq,
  children,
  t,
}: {
  sessionId: string
  seq: number
  children: (data: Record<string, unknown>) => React.ReactNode
  t: CardTranslate
}) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ data?: Record<string, unknown>; failed?: true }>({})
  useEffect(() => {
    const controller = new AbortController()
    void readCompleteResult(sessionId, { seq, index: 0 }, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ data })
      },
      () => {
        if (!controller.signal.aborted) setState({ failed: true })
      },
    )
    return () => controller.abort()
  }, [sessionId, seq, attempt])
  if (state.data) {
    const data = state.data
    return (
      <>
        {children(data)}
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            downloadBlob(JSON.stringify(data, null, 2), 'zotero-result.json', 'application/json')
          }
        >
          {t('cardDownloadResult')}
        </Button>
      </>
    )
  }
  if (!state.failed)
    return (
      <p role="status" className={notice.notice}>
        {t('cardLoading')}
      </p>
    )
  return (
    <div className={notice.noticeRow}>
      <p role="alert" className={`${notice.notice} ${notice.noticeError}`}>
        {t('resultReadFailed')}
      </p>
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setState({})
          setAttempt(attempt + 1)
        }}
      >
        {t('readCompleteResult')}
      </Button>
    </div>
  )
}

export function EvidenceToolView(props: Props) {
  const { toolName } = props
  if (!isEvidenceCardTool(toolName)) return null
  return <EvidenceRow {...props} tool={toolName} />
}

function EvidenceRow({ tool, ...props }: Props & { tool: EvidenceCardTool }) {
  const { block, t, useDisclosure, inspect, useSession, useAccess } = props
  const sessionId = useSession((session) => session.sessionId)
  const mayObserve = useAccess('job/list')
  const mayOpenArtifact = useAccess('zotero/documentArtifact')
  const mayOpenZotero = useAccess('zotero/openProtocol')
  const client = props.useZoteroClient()
  const meta = metaOf(block)
  const isJob = meta?.kind === 'background' || meta?.kind === 'promoted'
  const jobId = isJob ? asString(meta.jobId) : undefined
  const seq = 'seq' in block ? block.seq : undefined
  const job = useScholarlyJob(
    client.jobs,
    sessionId,
    seq,
    jobId,
    asString(meta?.resultSessionId),
    mayObserve,
  )
  const icon = useMemo(() => <IconSearchOutlineRegular size={14} />, [])
  const { facts, raw, label, summary } = useMemo(() => {
    const facts = {
      ...(tool === 'zotero_search_parsed' ? { total: meta?.total, coverage: meta?.coverage } : {}),
      ...cardResultOf(meta?.card),
      ...cardResultOf(job.result?.card),
    }
    const query = textArg(block.args, 'query')
    const id = textArg(block.args, 'id')
    const canRead =
      job.result?.hasResult || meta?.delivery === 'file' || meta?.cardFile !== undefined
    const headline =
      jobId === undefined
        ? ''
        : job.status === 'completed'
          ? t('cardJobCompleted')
          : job.status === 'failed'
            ? t('toolFailed')
            : job.status === 'killed'
              ? t('toolStopped')
              : job.status === 'running' || job.status === 'stopping'
                ? t('toolRunning')
                : job.error
                  ? t('resultReadFailed')
                  : job.result
                    ? t('cardJobUnknown')
                    : meta?.kind === 'promoted'
                      ? t('cardJobPromoted')
                      : t('cardJobStarted')
    return {
      facts,
      raw: resultTextOf(block) ?? '',
      label: [query, id].filter(Boolean).join(' · '),
      summary: [headline, summaryOf(tool, facts, t), canRead ? '' : job?.detail]
        .filter(Boolean)
        .join(' · '),
    }
  }, [block, job.detail, job.error, job.result, job.status, jobId, meta, t, tool])
  const inline = asRecord(meta?.cardData)
  const legacyPapers =
    (tool === 'scholarly_search' || tool === 'scholarly_get' || tool === 'scholarly_citations') &&
    meta?.card === undefined &&
    Array.isArray(meta?.researchSources)
      ? meta.researchSources.flatMap((entry) => {
          const source = asRecord(entry)
          if (source?.kind !== 'metadata' || typeof source.text !== 'string') return []
          return [{ title: source.text, recordedId: source.ref }]
        })
      : undefined
  const legacyParsed =
    tool === 'zotero_search_parsed' && meta?.card === undefined && Array.isArray(meta?.items)
      ? {
          coverage: meta.coverage,
          passages: meta.items.flatMap((entry) => {
            const item = asRecord(entry)
            if (item === undefined) return []
            return [
              {
                ...asRecord(item.artifact),
                attachmentRef: item.attachmentRef,
                start: item.start,
                end: item.end,
                text: item.preview,
                previewTruncated: item.previewTruncated,
                previewOnly: true,
              },
            ]
          }),
        }
      : undefined
  const load =
    seq !== undefined &&
    (meta?.delivery === 'file' ||
      meta?.cardFile !== undefined ||
      (job.status === 'completed' && job.result?.hasResult))
  const body = (data: Record<string, unknown>) => (
    <EvidenceResultBody
      tool={tool}
      data={data}
      facts={{ ...facts, ...asRecord(data.cardFacts) }}
      args={block.args}
      t={t}
      openParsed={
        mayOpenArtifact && client.openParsedPassage
          ? (artifactId, title, passage) =>
              client.openParsedPassage?.(sessionId, artifactId, title, passage)
          : undefined
      }
      openZotero={mayOpenZotero ? client.openProtocol : undefined}
    />
  )

  return (
    <ZoteroToolRow
      toolName={tool}
      block={block}
      t={t}
      useDisclosure={useDisclosure}
      inspect={inspect}
      icon={icon}
      title={t(TITLE[tool])}
      summary={[summary || ('phase' in block ? t('toolRunning') : ''), label]
        .filter(Boolean)
        .join(' · ')}
      errorSummary={errorSummaryOf(block, raw)}
    >
      {({ isRunning, state }) => (
        <>
          {isRunning && (
            <p role="status" className={notice.notice}>
              {t('toolRunning')}
            </p>
          )}
          {jobId && (
            <p role={job.status === 'failed' ? 'alert' : 'status'} className={notice.notice}>
              {jobId}
              {job.detail ? ` · ${job.detail}` : ''}
            </p>
          )}
          {inline ? (
            body(inline)
          ) : load && seq !== undefined ? (
            <LoadResult key={`${sessionId}:${seq}`} sessionId={sessionId} seq={seq} t={t}>
              {body}
            </LoadResult>
          ) : legacyParsed ? (
            body(legacyParsed)
          ) : legacyPapers?.length ? (
            <>
              <p role="status" className={notice.notice}>
                {t('cardNotRecorded')}
              </p>
              {body({ papers: legacyPapers })}
            </>
          ) : !isRunning && state === 'ok' ? (
            job.loading ? (
              <p role="status" className={notice.notice}>
                {t('cardLoading')}
              </p>
            ) : meta?.cardFileFailed || job.error ? (
              <p role="alert" className={notice.notice}>
                {t('resultReadFailed')}
              </p>
            ) : job.result?.status === 'unknown' ? (
              <p role="status" className={notice.notice}>
                {t('cardJobUnknown')}
              </p>
            ) : job.result?.status === 'completed' && !job.result.hasResult ? (
              <p role="status" className={notice.notice}>
                {t('cardJobNoResult')}
              </p>
            ) : !jobId && cardResultOf(meta?.card) ? (
              <p role="alert" className={notice.notice}>
                {t('cardInvalidData')}
              </p>
            ) : !jobId ? (
              <p role="status" className={notice.notice}>
                {t('cardNotRecorded')}
              </p>
            ) : null
          ) : null}
          {state === 'error' && raw && (
            <p role="alert" className={`${notice.notice} ${notice.noticeError}`}>
              {errorSummaryOf(block, raw)}
            </p>
          )}
          {raw && (
            <details>
              <summary>{t('cardRecordedOutput')}</summary>
              <RawTextFallback text={raw} copyLabel={t('copy')} copiedLabel={t('copied')} />
            </details>
          )}
        </>
      )}
    </ZoteroToolRow>
  )
}
