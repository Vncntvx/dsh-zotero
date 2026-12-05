// @vitest-environment jsdom
/**
 * The index-coverage bar in the source audit panel: a named progress bar whose
 * value is the indexed share of the document.
 * @module tests/client/workspace/SourceAuditPanel.coverage
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { SourceAuditPanel } from '../../../src/client/components/workspace/SourceAuditPanel.tsx'
import { zh } from '../../../src/client/locales.ts'
import { mockT } from '../helpers/mock-translate.ts'
import { sourceOf } from '../helpers/source-fixtures.ts'

afterEach(cleanup)

const indexed = sourceOf({
  retrievalFacts: {
    coverage: { indexedPages: 3, totalPages: 4, complete: false },
    truncated: false,
    sourceAvailability: {},
  },
})

it('announces the indexed share of the pages as a named progress bar', () => {
  render(<SourceAuditPanel item={indexed} t={mockT} />)
  const bar = screen.getByRole('progressbar', { name: zh.coverageProgressBar })
  expect([
    bar.getAttribute('aria-valuemin'),
    bar.getAttribute('aria-valuemax'),
    bar.getAttribute('aria-valuenow'),
  ]).toEqual(['0', '100', '75'])
})

it('renders no bar for a source without retrieval facts', () => {
  render(<SourceAuditPanel item={sourceOf()} t={mockT} />)
  expect(screen.queryByRole('progressbar')).toBeNull()
})
