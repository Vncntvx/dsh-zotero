/**
 * Keeps the title for each open Reader tab address.
 *
 * The sidebar calls `title(address)` once, when it creates the tab record, so
 * the address/title pair is remembered before `openResourceIn`. Title seats
 * and reading bodies read it before the host's persisted `tab.title`, which
 * restores the name after a reload.
 *
 * @module src/client/reader/tab-title
 */

const MAX_READER_TAB_TITLES = 64
const MAX_READER_TAB_TITLE_CHARS = 500

const titles = new Map<string, string>()

/** Remember a title for a tab address. */
export function rememberReaderTabTitle(address: string, title: string): void {
  const value = title.trim().slice(0, MAX_READER_TAB_TITLE_CHARS)
  if (!value) return
  // Reinsert so the newest entries are the ones a bounded map keeps.
  titles.delete(address)
  titles.set(address, value)
  while (titles.size > MAX_READER_TAB_TITLES) {
    const oldest = titles.keys().next().value
    if (oldest === undefined) break
    titles.delete(oldest)
  }
}

/** Return the remembered chip title for an address. */
export function readerTabTitle(address: string): string | undefined {
  return titles.get(address)
}
