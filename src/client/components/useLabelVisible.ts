/**
 * Reports whether a button's label span has a layout box.
 *
 * CSS sets the width breakpoints; callers suppress a tooltip when the label
 * is visible.
 * @module dsh-zotero/client/components/useLabelVisible
 */

import { useEffect, useState, type RefObject } from 'react'

function labelVisible(element: HTMLElement | null): boolean {
  return element === null || element.getClientRects().length > 0
}

/** Track label visibility through layout changes. ResizeObserver support is optional. */
export function useLabelVisible(ref: RefObject<HTMLElement | null>): boolean {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const element = ref.current
    if (element === null) return
    const measure = () => setVisible(labelVisible(element))
    measure()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(measure)
    // Observe the button: the hidden label has no box to report its return.
    observer.observe(element.parentElement ?? element)
    return () => observer.disconnect()
  }, [ref])
  return visible
}
