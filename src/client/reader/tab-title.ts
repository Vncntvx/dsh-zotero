/**
 * Keeps the title for each open Reader tab address.
 *
 * The sidebar calls `title(address)` once, when it creates the tab record, so
 * the address/title pair is remembered before `openResourceIn`. Title seats
 * and reading bodies read it before the host's persisted `tab.title`, which
 * restores the name after a reload.
 */

const MAX_READER_TAB_TITLES = 64
const MAX_READER_TAB_TITLE_CHARS = 500

/** Tab titles owned by one reader registration scope. */
export interface ReaderTabTitles {
  remember(address: string, title: string): void
  get(address: string): string | undefined
  dispose(): void
}

export function createReaderTabTitles(): ReaderTabTitles {
  const titles = new Map<string, string>()
  return {
    remember(address, title) {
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
    },
    get: (address) => titles.get(address),
    dispose: () => titles.clear(),
  }
}
