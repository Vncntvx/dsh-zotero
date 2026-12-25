// @vitest-environment jsdom
/**
 * The panel's failure copy: a client-authored failure is stored as one stable
 * code and translated where it renders, and a message the panel did not author
 * is quoted inside one localized sentence. The reader never meets a bare
 * English paragraph in a Chinese panel, and never a locale key in either.
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  LibraryFailure,
  laneFailureOf,
  laneTextOf,
} from '../../../src/client/components/library/library-errors.ts'
import { ListingPager } from '../../../src/client/components/library/ListingPager.tsx'
import { zh } from '../../../src/client/locales.ts'
import { mockT } from '../helpers/mock-translate.ts'

afterEach(cleanup)

describe('lane failures', () => {
  it('stores an authored failure as its code and collapses a foreign one', () => {
    expect(laneFailureOf(new LibraryFailure('libraryErrorChanging'))).toBe('libraryErrorChanging')
    expect(laneFailureOf(new Error('the host said no'))).toBe('libraryErrorUnknown')
    expect(laneFailureOf('not an error')).toBe('libraryErrorUnknown')
  })

  it('translates a code and localizes a foreign message', () => {
    expect(laneTextOf('libraryErrorChanging', mockT)).toBe(zh.libraryErrorChanging)
    expect(laneTextOf('the host said no', mockT)).toBe(
      zh.libraryErrorDetail.replace('{message}', zh.errorUnknown),
    )
  })

  it('renders a lane code in the reader language, with no ASCII sentence left over', () => {
    render(
      <ListingPager
        t={mockT}
        status={{ phase: 'error', message: 'libraryErrorPagination' }}
        retry={vi.fn()}
        errorVariant="lane"
      />,
    )
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe(zh.libraryErrorPagination)
    expect(screen.getByRole('button', { name: zh.libraryRetry })).toBeDefined()
    // The guard the review asked for: the visible text is Chinese, not the
    // English sentence the code replaced.
    expect(alert.textContent).not.toMatch(/[A-Za-z]{4,}/)
  })

  it('wraps an unknown failure with localized generic text', () => {
    render(
      <ListingPager
        t={mockT}
        status={{ phase: 'error', message: 'connection reset' }}
        retry={vi.fn()}
      />,
    )
    expect(screen.getByRole('alert').textContent).toBe(
      zh.libraryErrorDetail.replace('{message}', zh.errorUnknown),
    )
  })

  it('keeps the failure notice instead of loading copy while a retry is pending', () => {
    const retry = vi.fn()
    const view = (status: { phase: 'error'; message: string } | { phase: 'loading' }) => (
      <ListingPager t={mockT} status={status} retry={retry} errorVariant="lane" />
    )
    const { rerender } = render(view({ phase: 'error', message: 'connection reset' }))
    fireEvent.click(screen.getByRole('button', { name: zh.libraryRetry }))
    expect(retry).toHaveBeenCalledTimes(1)
    rerender(view({ phase: 'loading' }))
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    const busy = screen.getByRole('button', { name: zh.libraryRetry }) as HTMLButtonElement
    expect(busy.disabled).toBe(true)
    expect(busy.getAttribute('aria-busy')).toBe('true')
    expect(screen.queryByText(zh.libraryLoading)).toBeNull()
    rerender(<ListingPager t={mockT} status={undefined} retry={retry} errorVariant="lane" />)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
