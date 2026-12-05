/**
 * The plugin's single determinate progress bar: a named `progressbar` track
 * whose fill spans the value's clamped share of its range. Batch parsing,
 * model download, and index coverage all use it; the host has no shared
 * primitive.
 * @module dsh-zotero/client/components/ProgressBar
 */

import clsx from 'clsx'
import css from './ProgressBar.module.css'

interface ProgressBarProps {
  /** The completed amount. */
  readonly value: number
  /** The amount that fills the bar. A range of zero renders an empty bar. */
  readonly max: number
  /** The value the bar starts from at zero. */
  readonly min?: number
  /** The accessible name: what is progressing, as a localized phrase. */
  readonly label: string
  /** Extra class for layout placement. */
  readonly className?: string | undefined
}

export function ProgressBar({ value, max, min = 0, label, className }: ProgressBarProps) {
  // Clamp once: the same `now` feeds both aria-valuenow and the drawn fill.
  const now = max > min ? Math.min(max, Math.max(min, value)) : min
  const share = max > min ? (now - min) / (max - min) : 0
  return (
    <div
      className={clsx(css.track, className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={now}
    >
      <div className={css.fill} style={{ width: `${share * 100}%` }} />
    </div>
  )
}
