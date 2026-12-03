// @vitest-environment jsdom
/**
 * The wide layout opens its third column for a selected row.
 * @module tests/client/library/library-panel-columns
 */
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mountPanel } from '../helpers/library-panel-harness.tsx'

beforeEach(() => localStorage.clear())
afterEach(cleanup)

const detailClosed = (container: HTMLElement): boolean =>
  (container.querySelector('[class*="_columns_"]')?.className ?? '').includes(
    'columnsWithoutDetail',
  )

describe('the detail column follows the selection', () => {
  it('keeps the column closed until a row is selected', async () => {
    const { view } = mountPanel()
    await screen.findByText('FlashAttention-2')
    expect(detailClosed(view.container)).toBe(true)
  })

  it('opens the column for the selected row', async () => {
    const { view } = mountPanel()
    fireEvent.click(await screen.findByText('FlashAttention-2'))
    expect(await screen.findByRole('heading', { name: /FlashAttention-2/ })).toBeDefined()
    expect(detailClosed(view.container)).toBe(false)
  })
})
