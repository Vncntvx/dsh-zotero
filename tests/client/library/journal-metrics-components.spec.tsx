// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import {
  DEFAULT_JOURNAL_METRIC_LIST,
  type JournalMetricDetailField,
} from '../../../src/journal-metrics.ts'
import { en } from '../../../src/client/locales.ts'
import {
  JournalMetricBadges,
  JournalMetricsSummary,
  journalMetricDetailRows,
  journalMetricIssueRow,
} from '../../../src/client/components/library/JournalMetrics.tsx'
import { makeTranslate } from '../helpers/mock-translate.ts'

const t = makeTranslate(en)
const IssueRow = journalMetricIssueRow
const DetailRows = journalMetricDetailRows
const ready = {
  status: 'ready' as const,
  fetchedAt: 1,
  official: [
    { field: 'sci', value: 'Q1' },
    { field: 'sciif', value: '5.2' },
    { field: 'ajg', value: '4' },
    { field: 'cssci', value: 'yes' },
    { field: 'pku', value: 'core' },
  ],
  custom: [{ id: 'c1', label: 'Custom', value: '9' }],
}
const Row = ({
  label,
  value,
  actions,
}: {
  label: string
  value: React.ReactNode
  actions?: React.ReactNode
}) => (
  <div data-row>
    <span>{label}</span>
    <span>{value}</span>
    {actions}
  </div>
)

afterEach(cleanup)

it('renders the summary values and hides a non-ready or empty summary', () => {
  const { rerender } = render(
    <JournalMetricsSummary
      t={t}
      result={ready}
      order={DEFAULT_JOURNAL_METRIC_LIST}
      compact={false}
    />,
  )
  expect(screen.getByText(/Q1/)).toBeTruthy()
  expect(screen.getByText(/5.2/)).toBeTruthy()
  rerender(
    <JournalMetricsSummary
      t={t}
      result={{ status: 'credential' }}
      order={DEFAULT_JOURNAL_METRIC_LIST}
      compact={false}
    />,
  )
  expect(screen.queryByText(/Q1/)).toBeNull()
})

it('renders every selected badge as a neutral host tag and names an abbreviated metric in its text', () => {
  const { rerender } = render(
    <JournalMetricBadges t={t} result={ready} fields={['sci', 'sciif', 'ajg']} />,
  )
  expect(screen.queryByRole('button')).toBeNull()
  rerender(
    <JournalMetricBadges t={t} result={ready} fields={['sci', 'sciif', 'ajg', 'cssci', 'pku']} />,
  )
  const group = screen.getByRole('group', { name: en.journalMetrics })
  const badges = [...group.querySelectorAll('[data-tone]')]
  expect(badges.map((badge) => badge.getAttribute('data-tone'))).toEqual(Array(5).fill('neutral'))
  expect(badges.map((badge) => badge.textContent)).toEqual([
    'JCR quartile JCR Q1',
    'JCR impact factor IF 5.2',
    'ABS Academic Journal Guide ABS 4',
    'CSSCI yes',
    'PKU Core Journals core',
  ])
  for (const badge of badges) {
    // The seat is the focusable tooltip anchor and carries no description attribute.
    expect(badge.parentElement?.tabIndex).toBe(0)
    expect(badge.parentElement?.hasAttribute('aria-description')).toBe(false)
  }
  expect(screen.queryByRole('button')).toBeNull()
  rerender(<JournalMetricBadges t={t} result={undefined} fields={['sci']} />)
  expect(screen.queryByRole('group', { name: en.journalMetrics })).toBeNull()
})

it('renders the issue row for every non-disabled status with the right retry arm', () => {
  const retry = () => {}
  const { rerender } = render(
    <IssueRow t={t} result={{ status: 'credential' }} retry={retry} retrying={false} Row={Row} />,
  )
  expect(screen.getByRole('alert').textContent).not.toBe('')
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.queryByRole('button', { name: en.journalMetricsRetry })).toBeNull()
  rerender(
    <IssueRow
      t={t}
      result={{
        status: 'ready',
        fetchedAt: 1,
        refreshFailure: 'rateLimited',
        official: [],
        custom: [],
      }}
      retry={retry}
      retrying={false}
      Row={Row}
    />,
  )
  expect(screen.getByRole('button', { name: en.journalMetricsRetry })).toBeTruthy()
  rerender(
    <IssueRow
      t={t}
      result={{
        status: 'ready',
        fetchedAt: 1,
        refreshFailure: 'requestRejected',
        official: [],
        custom: [],
      }}
      retry={retry}
      retrying={true}
      Row={Row}
    />,
  )
  expect(screen.queryByRole('button', { name: en.journalMetricsRetry })).toBeNull()
  rerender(
    <IssueRow t={t} result={{ status: 'disabled' }} retry={retry} retrying={false} Row={Row} />,
  )
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByRole('status')).toBeNull()
})

it('renders official and custom detail rows, and skips fields without values', () => {
  const fields: JournalMetricDetailField[] = ['sci', 'ajg', 'custom', 'sciif']
  const { rerender } = render(
    <DetailRows t={t} result={ready} retry={() => {}} retrying={false} Row={Row} fields={fields} />,
  )
  expect(screen.getByText('Custom')).toBeTruthy()
  expect(screen.getByText('Q1')).toBeTruthy()
  expect(screen.getByText('4')).toBeTruthy()
  rerender(
    <DetailRows
      t={t}
      result={ready}
      retry={() => {}}
      retrying={false}
      Row={Row}
      fields={['sciif']}
    />,
  )
  expect(screen.getByText('5.2')).toBeTruthy()
  rerender(
    <DetailRows t={t} result={undefined} retry={() => {}} retrying={false} Row={Row} fields={[]} />,
  )
  expect(screen.queryAllByText(/./)).toHaveLength(0)
})
