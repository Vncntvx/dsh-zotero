// @vitest-environment jsdom
/**
 * The one progress bar: it announces a name, a range, and a clamped value, and
 * draws the value's share of the range.
 * @module tests/client/components/ProgressBar.spec
 */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ProgressBar } from '../../../src/client/components/ProgressBar.tsx'

afterEach(cleanup)

it('announces its name, range, and value, and fills the value share', () => {
  render(<ProgressBar value={2} max={5} label="Batch parsing progress" />)
  const bar = screen.getByRole('progressbar', { name: 'Batch parsing progress' })
  expect([
    bar.getAttribute('aria-valuemin'),
    bar.getAttribute('aria-valuemax'),
    bar.getAttribute('aria-valuenow'),
  ]).toEqual(['0', '5', '2'])
  expect(bar.firstElementChild?.getAttribute('style')).toMatch(/width:\s*40%/)
})

it('clamps a value outside its range and offsets a non-zero minimum', () => {
  const view = render(<ProgressBar value={9} max={5} label="Download" />)
  const bar = screen.getByRole('progressbar', { name: 'Download' })
  expect(bar.getAttribute('aria-valuenow')).toBe('5')
  expect(bar.firstElementChild?.getAttribute('style')).toMatch(/width:\s*100%/)
  view.rerender(<ProgressBar value={3} min={2} max={6} label="Download" />)
  expect(bar.getAttribute('aria-valuemin')).toBe('2')
  expect(bar.getAttribute('aria-valuenow')).toBe('3')
  expect(bar.firstElementChild?.getAttribute('style')).toMatch(/width:\s*25%/)
})

it('renders an empty bar when the range is zero', () => {
  render(<ProgressBar value={0} max={0} label="Batch parsing progress" />)
  const bar = screen.getByRole('progressbar', { name: 'Batch parsing progress' })
  expect(bar.getAttribute('aria-valuemax')).toBe('0')
  expect(bar.getAttribute('aria-valuenow')).toBe('0')
  expect(bar.firstElementChild?.getAttribute('style')).toMatch(/width:\s*0%/)
})

it('takes a layout class beside its track', () => {
  render(<ProgressBar value={1} max={2} label="Download" className="wide" />)
  expect(screen.getByRole('progressbar', { name: 'Download' }).className).toContain('wide')
})
