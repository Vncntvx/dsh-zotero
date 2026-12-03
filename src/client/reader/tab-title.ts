/**
 * Remembers the last chip title for each Reader tab address.
 *
 * The Sidebar captures `title(address)` at open time and drops
 * `navigation.params` when a reload restores the layout. The remembered title
 * names the chip and reading body after a reload.
 *
 * @module src/client/reader/tab-title
 */

export const READER_TAB_TITLES_KEY = 'dsh-zotero:reader:tab-titles:v1'
const MAX_READER_TAB_TITLES = 64
const MAX_READER_TAB_TITLE_CHARS = 500

let titles: Map<string, string> | undefined

function readTitles(): Map<string, string> {
  if (titles !== undefined) return titles
  try {
    const raw = globalThis.localStorage?.getItem(READER_TAB_TITLES_KEY)
    const stored: unknown = raw ? JSON.parse(raw) : undefined
    if (stored !== null && typeof stored === 'object' && !Array.isArray(stored)) {
      titles = new Map(
        Object.entries(stored as Record<string, unknown>)
          .filter(
            (entry): entry is [string, string] =>
              typeof entry[1] === 'string' &&
              entry[1].length > 0 &&
              entry[1].length <= MAX_READER_TAB_TITLE_CHARS,
          )
          .slice(0, MAX_READER_TAB_TITLES),
      )
    }
  } catch {
    // Storage can be unavailable; the in-memory map still serves this session.
  }
  return (titles ??= new Map())
}

/** Remember a title for a tab address. */
export function rememberReaderTabTitle(address: string, title: string): void {
  const value = title.trim().slice(0, MAX_READER_TAB_TITLE_CHARS)
  if (!value) return
  const remembered = readTitles()
  // Reinsert so the newest entries are the ones a bounded map keeps.
  remembered.delete(address)
  remembered.set(address, value)
  while (remembered.size > MAX_READER_TAB_TITLES) {
    const oldest = remembered.keys().next().value
    if (oldest === undefined) break
    remembered.delete(oldest)
  }
  try {
    globalThis.localStorage?.setItem(
      READER_TAB_TITLES_KEY,
      JSON.stringify(Object.fromEntries(remembered)),
    )
  } catch {
    // The in-memory map still holds the title for this session.
  }
}

/** Return the remembered chip title for an address. */
export function readerTabTitle(address: string): string | undefined {
  return readTitles().get(address)
}
