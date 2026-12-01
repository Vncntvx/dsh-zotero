import {
  IconRefreshOutlineRegular,
  Tag,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ComponentType, ReactNode } from 'react'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ZoteroJournalMetricsView } from '../../../contract.ts'
import {
  journalMetricListValues,
  type JournalMetricDetailField,
  type JournalMetricListRules,
} from '../../../journal-metrics.ts'
import {
  journalMetricFailureLabels,
  journalMetricLabel,
  journalMetricSummaryLabel,
} from '../../journal-metric-labels.ts'
import { IconButton } from '../IconButton.tsx'
import css from './library.module.css'
import inspector from '../inspector/inspector.module.css'

type T = TranslateNS<'zotero'>

const METRIC_PALETTES = ['blue', 'green', 'amber', 'violet', 'red', 'deepseek'] as const
const METRIC_PALETTE_CLASSES = [
  css.journalBadgeBlue,
  css.journalBadgeGreen,
  css.journalBadgeAmber,
  css.journalBadgeViolet,
  css.journalBadgeRed,
  css.journalBadgeDeepseek,
]

export function JournalMetricsSummary({
  t,
  result,
  order,
  compact,
}: {
  t: T
  result?: ZoteroJournalMetricsView
  order: JournalMetricListRules
  compact: boolean
}) {
  if (result?.status !== 'ready') return null
  const summary = journalMetricListValues(result.official, order, compact)
  if (!summary.length) return null
  return (
    <span className={css.journalSummary}>
      {summary.map(({ field, value }) => {
        const text = `${journalMetricSummaryLabel(field, t)} ${value}`
        return (
          <span key={field} className={css.journalSummaryValue} title={text}>
            {text}
          </span>
        )
      })}
    </span>
  )
}

type MetricResultProps = {
  t: T
  result?: ZoteroJournalMetricsView
  retry: () => void
  retrying: boolean
  Row: ComponentType<{ label: string; value: ReactNode; actions?: ReactNode }>
}

function journalMetricValues(
  result: ZoteroJournalMetricsView | undefined,
  fields: readonly JournalMetricDetailField[],
) {
  const ready = result?.status === 'ready' ? result : undefined
  const byField = new Map(ready?.official.map(({ field, value }) => [field, value]))
  const official = fields.flatMap((field) => {
    if (field === 'custom') return []
    const value = byField.get(field)
    return value === undefined ? [] : [{ field, value }]
  })
  const custom = fields.includes('custom') ? (ready?.custom ?? []) : []
  return { official, custom }
}

export function JournalMetricBadges({
  t,
  result,
  fields,
}: Pick<MetricResultProps, 't' | 'result'> & { fields: readonly JournalMetricDetailField[] }) {
  const { official, custom } = journalMetricValues(result, fields)
  const badges = [
    ...official.map(({ field, value }) => ({
      key: field,
      label: journalMetricLabel(field, t),
      short: field === 'ajg' ? 'ABS' : journalMetricSummaryLabel(field, t),
      value,
    })),
    ...custom.map(({ id, label, value }) => ({
      key: `custom:${id}`,
      label,
      short: label,
      value,
    })),
  ].map(({ key, label, short, value }, index) => (
    <Tooltip
      key={key}
      label={label === value ? value : `${label} · ${value}`}
      side="top"
      delayMs={500}
      portal
    >
      <span className={css.journalBadgeSeat} tabIndex={0} aria-description={label}>
        <Tag
          tone="neutral"
          className={`${css.journalBadge} ${METRIC_PALETTE_CLASSES[index % METRIC_PALETTES.length]}`}
        >
          <span className={css.journalBadgeText}>
            {short === value ? short : `${short} ${value}`}
          </span>
        </Tag>
      </span>
    </Tooltip>
  ))
  if (!badges.length) return null
  return (
    <div className={inspector.journalBadges} role="group" aria-label={t('journalMetrics')}>
      <div className={css.journalBadgeFlow}>{badges}</div>
    </div>
  )
}

export function journalMetricIssueRow({ t, result, retry, retrying, Row }: MetricResultProps) {
  const issue = result?.status === 'ready' ? result.refreshFailure : result?.status
  if (!issue || issue === 'disabled') return null
  const canRetry = issue !== 'credential' && issue !== 'requestRejected'
  return (
    <Row
      label={t('journalMetrics')}
      value={<span role="status">{t(journalMetricFailureLabels[issue])}</span>}
      actions={
        canRetry ? (
          <Tooltip label={t('journalMetricsRetry')} side="bottom" delayMs={500} portal>
            <IconButton
              size="sm"
              icon={<IconRefreshOutlineRegular size={12} />}
              aria-label={t('journalMetricsRetry')}
              disabled={retrying}
              onClick={retry}
            />
          </Tooltip>
        ) : undefined
      }
    />
  )
}

export function journalMetricDetailRows({
  fields,
  ...props
}: MetricResultProps & { fields: readonly JournalMetricDetailField[] }) {
  const { t, result, Row } = props
  const { official, custom } = journalMetricValues(result, fields)
  const issue = journalMetricIssueRow(props)
  if (!official.length && !custom.length && !issue) return null
  return (
    <>
      {official.map(({ field, value }) => (
        <Row key={field} label={journalMetricLabel(field, t)} value={value} />
      ))}
      {custom.map(({ id, label, value }) => (
        <Row key={`custom:${id}`} label={label} value={value} />
      ))}
      {issue}
    </>
  )
}
