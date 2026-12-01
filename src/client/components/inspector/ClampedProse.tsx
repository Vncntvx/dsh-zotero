/** Long prose in a detail section: a measured window with its own disclosure. */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { Button, IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './inspector.module.css'

/** Localized labels for the clamped-prose disclosure. */
export interface ClampedProseLabels {
  /** Visible label while the prose is clamped. */
  readonly expand: string
  /** Visible label while the prose is expanded. */
  readonly collapse: string
  /** Accessible name of the expand control. */
  readonly showMore: string
  /** Accessible name of the collapse control. */
  readonly showLess: string
}

/**
 * Render prose that collapses to a measured window with its own disclosure.
 * The window is measured: a paragraph that fits keeps no control, and the
 * control has its own accessible name alongside a section's expand/collapse pair.
 * @param props.text - the prose.
 * @param props.truncatedHint - the data-layer truncation note, rendered under the prose.
 * @param props.labels - localized control labels.
 * @returns the prose and, when it overflows, its disclosure control.
 */
export function ClampedProse({
  text,
  truncatedHint,
  labels,
}: {
  readonly text: string
  readonly truncatedHint?: string | undefined
  readonly labels: ClampedProseLabels
}) {
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const ref = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const element = ref.current
    if (element === null || expanded) return
    const measure = (): void => setOverflowing(element.scrollHeight > element.clientHeight + 1)
    measure()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [expanded, text])
  return (
    <>
      <p ref={ref} className={clsx(css.abstract, !expanded && css.abstractClamped)}>
        {text}
      </p>
      {overflowing && (
        <Button
          variant="ghost"
          size="sm"
          className={css.abstractToggle}
          aria-expanded={expanded}
          aria-label={expanded ? labels.showLess : labels.showMore}
          onClick={() => setExpanded((value) => !value)}
        >
          <span>{expanded ? labels.collapse : labels.expand}</span>
          <IconChevronDownOutlineRegular
            size={12}
            className={clsx(css.toggleChevron, expanded && css.toggleChevronOpen)}
          />
        </Button>
      )}
      {truncatedHint !== undefined && <p className={css.listNote}>{truncatedHint}</p>}
    </>
  )
}
