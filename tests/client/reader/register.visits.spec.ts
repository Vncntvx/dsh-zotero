// @vitest-environment jsdom
/**
 * The reader's exposed visits store before the settings service serves: it is
 * readable, subscribable, and inert (backfill and reset touch nothing).
 */

import { expect, it } from 'vitest'
import { register } from './support/register.ts'

it('exposes an inert visits store until the reader settings are served', () => {
  const reader = register()
  try {
    expect(reader.visits.getSnapshot()).toEqual([])
    const unsubscribe = reader.visits.subscribe(() => {})
    expect(() =>
      reader.visits.rememberTitles?.(new Map([['zotero://user/0/attachment/ABCD1234', 'Paper']])),
    ).not.toThrow()
    expect(() => reader.visits.reset?.()).not.toThrow()
    expect(reader.visits.getSnapshot()).toEqual([])
    unsubscribe()
  } finally {
    reader.dispose()
  }
})
