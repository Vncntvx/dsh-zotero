import { useLibraryPreferences, useLibraryScroll } from '../../library-preferences.tsx'
/**
 * The library panel's navigation column: the fixed scopes (all items, My
 * Publications, trash), the lazily expanding collection tree, and the saved
 * searches. Rows are buttons; the collection expander is a separate button so
 * keyboard users can walk the tree without selecting.
 * @module dsh-zotero/client/components/library/LibraryTree
 */

import clsx from 'clsx'
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  observeElementRect,
  useVirtualizer,
  type Rect,
  type Virtualizer,
} from '@tanstack/react-virtual'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  IconChevronRightOutlineMedium,
  IconClockOutlineMedium,
  IconDeliverDocMedium,
  IconFolderCloseMedium,
  IconFolderOpenMedium,
  IconFolderOpenOutlineMedium,
  IconTrashOutlineMedium,
  IconUserOutlineMedium,
  Tag,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { FlatCollectionRow, LibraryLaneState, LibrarySelection } from './library-model.ts'
import { lanePageOf } from './library-model.ts'
import { IconButton } from '../IconButton.tsx'
import { ContentButton } from '../ContentButton.tsx'
import css from './library.module.css'
import inspector from '../inspector/inspector.module.css'
import { LibraryLaneControls } from './LibraryLaneControls.tsx'

/** The fixed scope rows, in display order; the label keys live in locales. */
type FixedScopeLabelKey =
  'libraryRecentRead' | 'libraryAllItems' | 'libraryPublications' | 'libraryTrash'
const FIXED_SCOPES: readonly {
  selection: LibrarySelection
  labelKey: FixedScopeLabelKey
  icon: (props?: unknown) => ReactNode
}[] = [
  {
    selection: { kind: 'recent' },
    labelKey: 'libraryRecentRead',
    icon: () => <IconClockOutlineMedium className={css.treeRowIcon} />,
  },
  {
    selection: { kind: 'library' },
    labelKey: 'libraryAllItems',
    icon: () => <IconDeliverDocMedium className={css.treeRowIcon} />,
  },
  {
    selection: { kind: 'publications' },
    labelKey: 'libraryPublications',
    icon: () => <IconUserOutlineMedium className={css.treeRowIcon} />,
  },
  {
    selection: { kind: 'trash' },
    labelKey: 'libraryTrash',
    icon: () => <IconTrashOutlineMedium className={css.treeRowIcon} />,
  },
]

/**
 * The fallback rect the virtualizers use before a real measurement lands.
 * The height mirrors the `.virtualViewport` max-height in
 * `library.module.css` — keep the two in step, since a CSS change that
 * shrinks the visible scroll box leaves this as the first-paint estimate.
 * The width is a deliberate 1px: rows size to the container, never to this
 * fallback, so a degenerate width only keeps the first estimate honest
 * about not knowing.
 */
const VIRTUAL_VIEWPORT = { width: 1, height: 360 }

function observeLibraryViewportRect(
  instance: Virtualizer<HTMLDivElement, any>,
  callback: (rect: Rect) => void,
) {
  return observeElementRect(instance, (rect) =>
    callback({
      width: rect.width || VIRTUAL_VIEWPORT.width,
      height: rect.height || VIRTUAL_VIEWPORT.height,
    }),
  )
}

interface LibraryTreeProps {
  readonly locatedRef?: string
  readonly t: TranslateNS<'zotero'>
  readonly flatTree: readonly FlatCollectionRow[]
  readonly expanded: ReadonlySet<string>
  /** The object identity of one ref under the panel's confirmed instance. */
  readonly identityOf: (ref: string) => string
  readonly toggleCollection: (ref: string) => void
  readonly selection: LibrarySelection
  readonly selectScope: (selection: LibrarySelection) => void
  readonly rootLane: LibraryLaneState<FlatCollectionRow['row']> | undefined
  readonly treeLane: (
    ref: string | undefined,
  ) => LibraryLaneState<FlatCollectionRow['row']> | undefined
  readonly loadMoreTree: (ref: string | undefined) => void
  readonly retryTree: (ref: string | undefined) => void
  readonly savedSearches?: unknown
  readonly loadMoreSavedSearches?: () => void
  readonly retrySavedSearches?: () => void
}

/** Whether a selection names one of the fixed scopes; those rows carry no ref. */
function sameFixedScope(selection: LibrarySelection, fixed: LibrarySelection): boolean {
  return selection.kind === fixed.kind
}

/**
 * The expanded ancestors whose visible subtree closes at each row, innermost
 * first, keyed by the row they close under. One depth-first walk: the next
 * row's depth decides which open branches ended here. `flattenTree` emits
 * unique refs in depth-first order, so a depth stack is sufficient.
 */
function closingBranchesOf(
  flatTree: readonly FlatCollectionRow[],
  expanded: ReadonlySet<string>,
): ReadonlyMap<string, readonly FlatCollectionRow[]> {
  const closing = new Map<string, FlatCollectionRow[]>()
  const open: FlatCollectionRow[] = []
  flatTree.forEach((entry, index) => {
    if (expanded.has(entry.row.ref)) open.push(entry)
    const nextDepth = flatTree[index + 1]?.depth ?? -1
    const closed: FlatCollectionRow[] = []
    while (open.length > 0 && open.at(-1)!.depth >= nextDepth) closed.push(open.pop()!)
    if (closed.length > 0) closing.set(entry.row.ref, closed)
  })
  return closing
}

export const LibraryTree = memo(LibraryTreeBody)

function LibraryTreeBody({
  t,
  locatedRef,
  flatTree,
  expanded,
  identityOf,
  toggleCollection,
  selection,
  selectScope,
  rootLane,
  treeLane,
  loadMoreTree,
  retryTree,
}: LibraryTreeProps) {
  const { memory, preferences } = useLibraryPreferences()
  const compact = preferences?.listDensity === 'compact'
  const scroll = useLibraryScroll('tree', flatTree.length > 0, flatTree.length)
  const collectionViewport = scroll.ref
  const treeVirtualizer = useVirtualizer({
    count: flatTree.length,
    getScrollElement: () => collectionViewport.current,
    initialOffset: memory?.scroll.tree ?? 0,
    // Mirrors `--tree-row-h` + `--tree-row-gap` in `library.module.css`
    // (30+4 comfortable, 24+1 compact).
    estimateSize: () => (compact ? 25 : 34),
    overscan: 8,
    initialRect: VIRTUAL_VIEWPORT,
    observeElementRect: observeLibraryViewportRect,
    getItemKey: (index) => flatTree[index]?.row.ref ?? index,
  })
  // Reset cached row heights when the density scale changes.
  const measuredScale = useRef(compact)
  useEffect(() => {
    if (measuredScale.current === compact) return
    measuredScale.current = compact
    treeVirtualizer.measure()
  }, [compact, treeVirtualizer])
  // Restore the saved scroll offset when the pane regains layout.
  useEffect(() => {
    const element = collectionViewport.current
    if (element === null || typeof ResizeObserver === 'undefined') return
    let visible = element.getBoundingClientRect().height > 0
    const observer = new ResizeObserver(() => {
      const next = element.getBoundingClientRect().height > 0
      if (!visible && next) {
        treeVirtualizer.measure()
        treeVirtualizer.scrollToOffset(memory?.scroll.tree ?? 0)
      }
      visible = next
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [collectionViewport, memory, treeVirtualizer])
  const measureTreeRow = useCallback(
    (element: HTMLLIElement | null) => {
      // Measure only rows with layout so a zero-height rect cannot collapse
      // the virtual range.
      if (element !== null && element.getBoundingClientRect().height > 0) {
        treeVirtualizer.measureElement(element)
      }
    },
    [treeVirtualizer],
  )
  const selectionKey = 'ref' in selection ? identityOf(selection.ref) : undefined
  const [focused, setFocused] = useState<string>()
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const pendingFocus = useRef<string | null>(null)
  const treeItems = treeVirtualizer.getVirtualItems()
  const focus = useCallback(
    (ref: string | undefined) => {
      if (ref === undefined) return
      setFocused(ref)
      pendingFocus.current = ref
      const index = flatTree.findIndex((entry) => entry.row.ref === ref)
      if (index >= 0) treeVirtualizer.scrollToIndex(index, { align: 'auto' })
      // Focus immediately when the row is mounted; the effect below is the
      // catch-up for a row the scroll or a later expansion has not mounted yet.
      const button = buttons.current.get(ref)
      if (button !== undefined) {
        pendingFocus.current = null
        button.focus()
      }
    },
    [flatTree, treeVirtualizer],
  )
  const focusRef = flatTree.some(({ row }) => row.ref === focused) ? focused : flatTree[0]?.row.ref
  useEffect(() => {
    if (focused !== undefined && focusRef !== focused) setFocused(focusRef)
  }, [focusRef, focused])

  useEffect(() => {
    const ref = pendingFocus.current
    if (ref === null) return
    if (!flatTree.some(({ row }) => row.ref === ref)) {
      // The target left the tree (collapsed, removed): nothing left to catch.
      pendingFocus.current = null
      return
    }
    const button = buttons.current.get(ref)
    if (button === undefined) return
    pendingFocus.current = null
    button.focus()
    // `treeItems` is the render-scope virtual items, so this effect re-runs
    // exactly when the mounted range changes.
  }, [treeItems, flatTree])

  useEffect(() => {
    if (locatedRef === undefined) return
    const button = buttons.current.get(locatedRef)
    button?.scrollIntoView?.({ block: 'nearest' })
    focus(locatedRef)
  }, [locatedRef, focus])
  /** A served child listing outranks Zotero's count; an unreported count keeps the expander. */
  const hasNoChildren = (
    row: FlatCollectionRow['row'],
    lane: LibraryLaneState<FlatCollectionRow['row']> | undefined,
  ) => {
    const page = lanePageOf(lane)
    return page !== undefined ? page.total === 0 : row.childCount === 0
  }

  /**
   * The expanded ancestors whose visible subtree closes at each row, keyed by
   * the row they close under and innermost first.
   */
  const closingBranches = useMemo(() => closingBranchesOf(flatTree, expanded), [flatTree, expanded])

  const keyDown = (event: React.KeyboardEvent, index: number) => {
    // The handler is installed by the row map, so its index belongs to this render.
    const { row, depth } = flatTree[index]!
    switch (event.key) {
      case 'ArrowDown':
        focus(flatTree[index + 1]?.row.ref)
        break
      case 'ArrowUp':
        focus(flatTree[index - 1]?.row.ref)
        break
      case 'Home':
        focus(flatTree[0]?.row.ref)
        break
      case 'End':
        focus(flatTree.at(-1)?.row.ref)
        break
      case 'ArrowRight':
        if (hasNoChildren(row, treeLane(row.ref))) break
        if (!expanded.has(row.ref)) toggleCollection(row.ref)
        else if (flatTree[index + 1]?.depth === depth + 1) focus(flatTree[index + 1]?.row.ref)
        break
      case 'ArrowLeft':
        if (expanded.has(row.ref)) toggleCollection(row.ref)
        else
          focus(
            flatTree
              .slice(0, index)
              .reverse()
              .find((entry) => entry.depth < depth)?.row.ref,
          )
        break
      case 'Enter':
        selectScope({ kind: 'collection', ref: row.ref, name: row.name })
        break
      default:
        return
    }
    event.preventDefault()
  }

  return (
    <nav className={clsx(css.tree, compact && css.treeCompact)} aria-label={t('libraryPanel')}>
      {/* Fixed System Scopes */}
      <ul className={css.treeList}>
        {FIXED_SCOPES.map(({ selection: fixed, labelKey, icon: Icon }) => (
          <li key={fixed.kind}>
            <div
              className={clsx(
                css.treeRowWrap,
                sameFixedScope(selection, fixed) && css.treeRowWrapActive,
              )}
            >
              <ContentButton
                type="button"
                size="sm"
                variant="ghost"
                className={css.treeRow}
                aria-current={sameFixedScope(selection, fixed) ? 'page' : undefined}
                onClick={() => selectScope(fixed)}
              >
                <span className={css.treeMarker} aria-hidden="true">
                  <Icon />
                </span>
                <span className={css.treeRowLabel}>{t(labelKey)}</span>
              </ContentButton>
            </div>
          </li>
        ))}
      </ul>

      {/* Collections Section */}
      <div className={css.treeSectionHeader}>
        <p className={clsx(inspector.caption, css.treeSection)}>{t('libraryCollections')}</p>
      </div>
      {rootLane?.phase === 'ready' && flatTree.length === 0 && (
        <p className={clsx(inspector.caption, css.treeNote)}>{t('libraryNoCollections')}</p>
      )}

      <div {...scroll} className={css.virtualViewport}>
        <ul
          className={clsx(css.treeList, css.virtualList)}
          role="tree"
          style={{ height: treeVirtualizer.getTotalSize() }}
          aria-label={t('libraryCollections')}
          onKeyDownCapture={(event) => {
            if (
              event.target instanceof HTMLElement &&
              event.target.closest('[role=treeitem]') === null &&
              flatTree.length > 0
            ) {
              if (event.key === 'ArrowDown' || event.key === 'Home') {
                focus(flatTree[0]?.row.ref)
                event.preventDefault()
              } else if (event.key === 'End') {
                focus(flatTree.at(-1)?.row.ref)
                event.preventDefault()
              }
            }
          }}
        >
          {treeItems.map((virtualRow) => {
            const index = virtualRow.index
            const { row, depth, setSize, posInSet } = flatTree[index]!
            const lane = treeLane(row.ref)
            const childless = hasNoChildren(row, lane)
            const isExpanded = !childless && expanded.has(row.ref)
            const isSelected =
              selection.kind === 'collection' && identityOf(row.ref) === selectionKey

            return (
              <li
                key={row.ref}
                role="none"
                data-index={virtualRow.index}
                ref={measureTreeRow}
                className={css.virtualRow}
                style={{ transform: `translateY(${virtualRow.start}px)` }}
              >
                <div
                  className={clsx(css.treeRowWrap, isSelected && css.treeRowWrapActive)}
                  style={{ '--tree-depth': depth } as React.CSSProperties}
                >
                  {!childless && (
                    <IconButton
                      size="sm"
                      shape="square"
                      tabIndex={-1}
                      aria-expanded={isExpanded}
                      aria-label={row.name}
                      className={css.treeExpander}
                      icon={
                        <>
                          {isExpanded ? (
                            <IconFolderOpenMedium
                              className={clsx(css.treeRowIcon, css.markerFolder)}
                            />
                          ) : (
                            <IconFolderOpenOutlineMedium
                              className={clsx(css.treeRowIcon, css.markerFolder)}
                            />
                          )}
                          <IconChevronRightOutlineMedium
                            className={clsx(css.markerChevron, isExpanded && css.markerChevronOpen)}
                          />
                        </>
                      }
                      onClick={() => {
                        buttons.current.get(row.ref)?.focus()
                        toggleCollection(row.ref)
                      }}
                    />
                  )}
                  <Tooltip
                    label={row.path.length > 0 ? row.path.join(' / ') : row.name}
                    side="bottom"
                    delayMs={500}
                    onlyWhenClipped
                    portal
                  >
                    <ContentButton
                      type="button"
                      size="sm"
                      variant="ghost"
                      role="treeitem"
                      ref={(element) => {
                        if (element) buttons.current.set(row.ref, element)
                        else buttons.current.delete(row.ref)
                      }}
                      tabIndex={focusRef === row.ref ? 0 : -1}
                      aria-level={depth + 1}
                      aria-expanded={childless ? undefined : isExpanded}
                      aria-busy={lane?.phase === 'loading' || undefined}
                      aria-selected={isSelected}
                      aria-setsize={setSize}
                      aria-posinset={posInSet}
                      onFocus={() => setFocused(row.ref)}
                      onKeyDown={(event) => keyDown(event, index)}
                      className={css.treeRow}
                      onClick={() =>
                        selectScope({ kind: 'collection', ref: row.ref, name: row.name })
                      }
                    >
                      <span className={css.treeMarker} aria-hidden="true">
                        {childless && <IconFolderCloseMedium className={css.treeRowIcon} />}
                      </span>
                      <span className={css.treeRowLabel}>{row.name}</span>
                      {/* Show the direct item count reported by Zotero. */}
                      {row.itemCount !== undefined && row.itemCount > 0 && (
                        <span
                          className={css.treeCount}
                          title={t('libraryItemCountBadge', { count: row.itemCount })}
                        >
                          <Tag tone="quiet">{row.itemCount}</Tag>
                        </span>
                      )}
                    </ContentButton>
                  </Tooltip>
                </div>
                {closingBranches.get(row.ref)?.map((entry) => (
                  <LibraryLaneControls
                    key={entry.row.ref}
                    t={t}
                    label={entry.row.name}
                    lane={treeLane(entry.row.ref)}
                    page={() => loadMoreTree(entry.row.ref)}
                    retry={() => retryTree(entry.row.ref)}
                  />
                ))}
              </li>
            )
          })}
        </ul>
      </div>

      <LibraryLaneControls
        t={t}
        label={t('libraryCollections')}
        lane={rootLane}
        page={() => loadMoreTree(undefined)}
        retry={() => retryTree(undefined)}
      />
    </nav>
  )
}
