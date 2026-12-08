import { expect, it } from 'vitest'
import {
  DEFAULT_JOURNAL_METRIC_LIST,
  isJournalMetricListRules,
  journalMetricListValues,
} from '../../src/journal-metrics.js'

const defaults = DEFAULT_JOURNAL_METRIC_LIST
const metrics = (...fields: string[]) => fields.map((field) => ({ field, value: 'value' }))

it('uses the matching preset and fills the JCR candidate from SSCI when needed', () => {
  const international = metrics('sciif', 'sciUp', 'ssci', 'ccf')
  expect(journalMetricListValues(international, defaults, false).map(({ field }) => field)).toEqual(
    ['ssci', 'sciif', 'sciUp'],
  )
  expect(journalMetricListValues(metrics('cscd', 'pku', 'cufe'), defaults, false)).toEqual(
    metrics('cscd', 'pku'),
  )
})

it('chooses one preset for dual coverage and respects both display limits', () => {
  const dual = metrics('sci', 'sciif', 'sciUp', 'cssci', 'pku', 'zhongguokejihexin')
  expect(journalMetricListValues(dual, defaults, true)).toEqual(metrics('sci', 'sciif'))
  expect(
    journalMetricListValues(dual, { ...defaults, dualPriority: 'chineseCore', limit: 1 }, false),
  ).toEqual(metrics('cssci'))
  expect(journalMetricListValues(dual, { ...defaults, international: ['sciif'] }, false)).toEqual(
    metrics('sciif'),
  )
})

it('applies only configured candidates for journals outside either set and deduplicates fallbacks', () => {
  const rules = { ...defaults, international: ['jcr', 'ssci', 'ccf'] } as const
  expect(journalMetricListValues(metrics('ccf', 'unknown'), rules, false)).toEqual(metrics('ccf'))
  expect(journalMetricListValues(metrics('unknown'), rules, false)).toEqual([])
  expect(journalMetricListValues(metrics('ssci', 'ccf'), rules, false)).toEqual(
    metrics('ssci', 'ccf'),
  )
})

it('accepts only the object metric-list rules and rejects the legacy array', () => {
  expect(isJournalMetricListRules(defaults)).toBe(true)
  expect(
    isJournalMetricListRules({
      international: ['sciif', 'ccf'],
      chineseCore: ['ccf', 'pku'],
      dualPriority: 'international',
      limit: 3,
    }),
  ).toBe(true)
  expect(isJournalMetricListRules(['sci', 'sciif', 'sciUp'])).toBe(false)
  expect(isJournalMetricListRules(['pku'])).toBe(false)
  expect(isJournalMetricListRules({ ...defaults, limit: 4 })).toBe(false)
})
