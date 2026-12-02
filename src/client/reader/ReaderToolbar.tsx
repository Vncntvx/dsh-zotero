import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import clsx from 'clsx'
import {
  Button,
  IconChevronDownOutlineRegular,
  IconChevronLeftOutlineRegular,
  IconChevronRightOutlineRegular,
  IconChevronUpOutlineRegular,
  IconClockOutlineRegular,
  IconCloseOutlineRegular,
  IconFullscreenOutlineRegular,
  IconInfoOutlineRegular,
  IconListPenOutlineRegular,
  IconPanelLeftOutlineRegular,
  IconPaperPlaneOutlineRegular,
  IconEllipsisOutlineMedium,
  IconPlusOutlineRegular,
  IconSearchOutlineRegular,
  Input,
  Menu,
  Tooltip,
  type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { IconButton } from '../components/IconButton.tsx'
import type { PdfFindStatus, PdfView } from './pdf-runtime.ts'
import css from './reader.module.css'

/** The host's own zoom control draws its minus glyph inline; there is no minus icon. */
const MINUS = (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M2 8h12" fill="none" stroke="currentColor" strokeWidth="1.5" />
  </svg>
)

type Translate = PropsLocale<'zoteroReader'>['t']

export interface ReaderToolbarProps {
  readonly t: Translate
  readonly view: PdfView
  readonly pageInput: string
  readonly onPageInput: (value: string) => void
  readonly onGoTo: (page: number) => void
  readonly outlineOpen: boolean
  readonly onToggleOutline: (event: MouseEvent<HTMLButtonElement>) => void
  readonly annotations?: {
    readonly open: boolean
    readonly toggle: (event: MouseEvent<HTMLButtonElement>) => void
  }
  readonly details?: {
    readonly open: boolean
    readonly toggle: (event: MouseEvent<HTMLButtonElement>) => void
  }
  readonly recent?: {
    readonly open: boolean
    readonly toggle: (event: MouseEvent<HTMLButtonElement>) => void
  }
  readonly capture?: {
    readonly open: boolean
    readonly toggle: (event: MouseEvent<HTMLButtonElement>) => void
  }
  readonly quote?: {
    readonly open: boolean
    readonly toggle: (event: MouseEvent<HTMLButtonElement>) => void
  }
  /** Hide the bars from focus and pointer input while a modal overlay owns the page. */
  readonly inert?: boolean
}

function ToolbarAction({
  label,
  short = label,
  icon,
  open,
  toggle,
  emphasis = false,
}: {
  label: string
  short?: string
  icon: ReactNode
  open: boolean
  toggle: (event: MouseEvent<HTMLButtonElement>) => void
  emphasis?: boolean
}) {
  return (
    <Tooltip portal side="bottom" label={label}>
      <Button
        size="sm"
        variant={emphasis ? 'outline' : 'ghost'}
        icon={icon}
        className={clsx(css.toolbarAction, emphasis && css.toolbarEmphasis)}
        aria-label={label}
        aria-expanded={open}
        onClick={toggle}
      >
        <span>{short}</span>
      </Button>
    </Tooltip>
  )
}

export function ReaderToolbar({
  t,
  view,
  pageInput,
  onPageInput,
  onGoTo,
  outlineOpen,
  onToggleOutline,
  annotations,
  details,
  recent,
  capture,
  quote,
  inert = false,
}: ReaderToolbarProps): ReactNode {
  const printedLabel = view.label !== String(view.page) ? view.label : undefined
  const position = t('pagePosition', { page: view.page, count: view.count })
  const pageHint = [
    position,
    printedLabel && t('pageLabel', { label: printedLabel }),
    view.sectionTitle && t('currentSection', { title: view.sectionTitle }),
  ]
    .filter(Boolean)
    .join(' · ')
  const submitPage = () => {
    const page = Number(pageInput)
    if (Number.isInteger(page) && page >= 1 && page <= view.count) onGoTo(page)
    else onPageInput(String(view.page))
  }
  return (
    <div className={css.toolbar} role="toolbar" aria-label={t('documentNavigation')} inert={inert}>
      <div className={css.toolbarStart}>
        <ToolbarAction
          label={t('outline')}
          icon={<IconPanelLeftOutlineRegular size={14} />}
          open={outlineOpen}
          toggle={onToggleOutline}
        />
        <div className={css.group}>
          <IconButton
            icon={<IconChevronLeftOutlineRegular size={14} />}
            aria-label={t('previous')}
            disabled={view.page <= 1}
            onClick={() => onGoTo(view.page - 1)}
          />
          <form
            className={css.pageForm}
            aria-label={position}
            onSubmit={(event) => {
              event.preventDefault()
              submitPage()
            }}
          >
            <Tooltip portal side="bottom" label={pageHint}>
              <input
                className={css.pageSeat}
                type="text"
                inputMode="numeric"
                aria-label={t('page')}
                value={pageInput}
                onChange={(event) => onPageInput(event.target.value)}
                onBlur={submitPage}
              />
            </Tooltip>
            <span className={css.meta}>{t('pageCount', { count: view.count })}</span>
          </form>
          <IconButton
            icon={<IconChevronRightOutlineRegular size={14} />}
            aria-label={t('next')}
            disabled={view.page >= view.count}
            onClick={() => onGoTo(view.page + 1)}
          />
        </div>
        {printedLabel && (
          <span className={css.printedLabel} title={pageHint}>
            p.{printedLabel}
          </span>
        )}
      </div>
      <div className={css.toolbarEnd}>
        {capture && (
          <ToolbarAction
            label={t('capture')}
            short={t('captureShort')}
            icon={<IconFullscreenOutlineRegular size={14} />}
            emphasis
            {...capture}
          />
        )}
        {quote && (
          <ToolbarAction
            label={t('quoteDocument')}
            icon={<IconPaperPlaneOutlineRegular size={14} />}
            emphasis
            {...quote}
          />
        )}
        {(annotations || details || recent) && <span className={css.divider} aria-hidden="true" />}
        {annotations && (
          <ToolbarAction
            label={t('annotations')}
            icon={<IconListPenOutlineRegular size={14} />}
            {...annotations}
          />
        )}
        {details && (
          <ToolbarAction
            label={t('details')}
            icon={<IconInfoOutlineRegular size={14} />}
            {...details}
          />
        )}
        {recent && (
          <ToolbarAction
            label={t('recentReading')}
            icon={<IconClockOutlineRegular size={14} />}
            {...recent}
          />
        )}
      </div>
    </div>
  )
}

export interface ReaderFloatBarProps {
  readonly t: Translate
  readonly zoom: number
  readonly fitMode: 'width' | 'page' | 'free'
  readonly query: string
  readonly findStatus?: PdfFindStatus
  readonly onQuery: (value: string) => void
  readonly onFind: (backwards: boolean) => void
  readonly onCloseSearch?: () => void
  readonly obscured?: boolean
  readonly onZoom: (factor: number) => void
  readonly onFit: (mode: 'page-width' | 'page-fit') => void
  readonly onRotate: (step: 1 | -1) => void
  readonly onOpenZotero?: () => void
  readonly inert?: boolean
}

/** How long the bar stays up after the last pointer activity, as the host's zoom panel does. */
const IDLE_MS = 2500

/**
 * The floating reading bar over the page, with the host's own zoom-panel
 * geometry and visibility: scale, find, and the document actions that are not
 * worth a top-bar seat (fit modes, rotation, opening the page in Zotero). It
 * fades out while reading and returns on pointer movement or focus.
 */
export function ReaderFloatBar({
  t,
  zoom,
  fitMode,
  query,
  findStatus,
  onQuery,
  onFind,
  onCloseSearch,
  obscured = false,
  onZoom,
  onFit,
  onRotate,
  onOpenZotero,
  inert = false,
}: ReaderFloatBarProps): ReactNode {
  const [menuOpen, setMenuOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(Boolean(query))
  const searchInput = useRef<HTMLInputElement>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const restoringSearchFocus = useRef(false)
  useEffect(() => {
    if (searchOpen) searchInput.current?.focus()
    else if (restoringSearchFocus.current) {
      restoringSearchFocus.current = false
      searchButton.current?.focus()
    }
  }, [searchOpen])
  const closeSearch = () => {
    restoringSearchFocus.current = true
    setSearchOpen(false)
    onCloseSearch?.()
  }
  const [idle, setIdle] = useState(false)
  const [hovered, setHovered] = useState(false)
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // The page area is the bar's parent: pointer activity there means reading.
    const area = bar.current?.parentElement
    if (!area) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const wake = () => {
      setIdle(false)
      clearTimeout(timer)
      timer = setTimeout(() => setIdle(true), IDLE_MS)
    }
    const leave = () => {
      clearTimeout(timer)
      timer = setTimeout(() => setIdle(true), IDLE_MS)
    }
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || area.closest('[inert]')) return
      wake()
    }
    area.addEventListener('pointerenter', wake)
    area.addEventListener('keydown', keydown)
    area.addEventListener('pointermove', wake)
    area.addEventListener('pointerdown', wake)
    area.addEventListener('pointerleave', leave)
    leave()
    return () => {
      clearTimeout(timer)
      area.removeEventListener('pointerenter', wake)
      area.removeEventListener('keydown', keydown)
      area.removeEventListener('pointermove', wake)
      area.removeEventListener('pointerdown', wake)
      area.removeEventListener('pointerleave', leave)
    }
  }, [])
  useEffect(() => {
    const area = bar.current?.closest('section')
    if (inert || !area) return
    const onShortcut = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.shiftKey ||
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== 'f' ||
        (event.target instanceof Element &&
          event.target.closest('[role="dialog"], [role="menu"], [inert]'))
      )
        return
      event.preventDefault()
      setMenuOpen(false)
      setSearchOpen(true)
      searchInput.current?.focus()
    }
    area.addEventListener('keydown', onShortcut)
    return () => area.removeEventListener('keydown', onShortcut)
  }, [inert])

  const items: readonly MenuEntry[] = [
    { id: 'fit-width', label: t('fitWidth') },
    { id: 'fit-page', label: t('fitPage') },
    { type: 'separator', id: 'fit-separator' },
    { id: 'rotate-cw', label: t('rotate') },
    { id: 'rotate-ccw', label: t('rotateCounterclockwise') },
    ...(onOpenZotero
      ? ([
          { type: 'separator', id: 'zotero-separator' },
          { id: 'zotero', label: t('zotero') },
        ] as const)
      : []),
  ]
  const selectedFit =
    fitMode === 'width' ? 'fit-width' : fitMode === 'page' ? 'fit-page' : undefined
  return (
    <div
      ref={bar}
      className={clsx(
        css.floatBar,
        (!idle || hovered || menuOpen || searchOpen) && css.floatVisible,
        searchOpen && css.floatSearching,
      )}
      role="toolbar"
      aria-label={t('readingControls')}
      inert={inert || (obscured && !searchOpen)}
      hidden={obscured && !searchOpen}
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') setHovered(true)
      }}
      onPointerLeave={() => setHovered(false)}
      onKeyDown={(event) => {
        if (
          searchOpen &&
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault()
          event.stopPropagation()
          closeSearch()
        }
      }}
    >
      <div className={css.viewportControls}>
        <div className={css.group}>
          <Tooltip portal label={t('zoomOut')}>
            <IconButton icon={MINUS} aria-label={t('zoomOut')} onClick={() => onZoom(1 / 1.2)} />
          </Tooltip>
          <span className={css.percent}>{Math.round(zoom * 100)}%</span>
          <Tooltip portal label={t('zoomIn')}>
            <IconButton
              icon={<IconPlusOutlineRegular size={14} />}
              aria-label={t('zoomIn')}
              onClick={() => onZoom(1.2)}
            />
          </Tooltip>
        </div>
        <span className={css.divider} aria-hidden="true" />
        {!searchOpen && (
          <Tooltip portal label={t('find')}>
            <IconButton
              ref={searchButton}
              icon={<IconSearchOutlineRegular size={14} />}
              aria-label={t('find')}
              aria-expanded={searchOpen}
              onClick={() => setSearchOpen(true)}
            />
          </Tooltip>
        )}
        <Menu
          open={menuOpen}
          anchor={
            <Tooltip portal label={t('toolbarMore')}>
              <IconButton
                icon={<IconEllipsisOutlineMedium size={14} />}
                aria-label={t('toolbarMore')}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(!menuOpen)}
              />
            </Tooltip>
          }
          items={items}
          selectedId={selectedFit}
          align="end"
          side="top"
          portal
          autoFocus
          onSelect={(id) => {
            setMenuOpen(false)
            if (id === 'fit-width') onFit('page-width')
            else if (id === 'fit-page') onFit('page-fit')
            else if (id === 'rotate-cw') onRotate(1)
            else if (id === 'rotate-ccw') onRotate(-1)
            else if (id === 'zotero') onOpenZotero?.()
          }}
          onClose={() => setMenuOpen(false)}
        />
      </div>
      {searchOpen && (
        <form
          className={css.findForm}
          onSubmit={(event) => {
            event.preventDefault()
            if (query.trim()) onFind(false)
          }}
        >
          <Input
            ref={searchInput}
            className={css.findSeat}
            type="search"
            aria-label={t('find')}
            placeholder={t('find')}
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && query.trim() && !event.nativeEvent.isComposing) {
                event.preventDefault()
                onFind(event.shiftKey)
              }
            }}
          />
          <span className={css.findStatus} role="status" aria-live="polite">
            {findStatus?.state === 'pending'
              ? t('findSearching')
              : t('findResults', {
                  current: findStatus?.current ?? 0,
                  total: findStatus?.total ?? 0,
                })}
          </span>
          {query.trim() && (
            <>
              <Tooltip portal label={t('findPrevious')}>
                <IconButton
                  size="sm"
                  icon={<IconChevronUpOutlineRegular size={14} />}
                  aria-label={t('findPrevious')}
                  onClick={() => onFind(true)}
                />
              </Tooltip>
              <Tooltip portal label={t('findNext')}>
                <IconButton
                  size="sm"
                  icon={<IconChevronDownOutlineRegular size={14} />}
                  aria-label={t('findNext')}
                  onClick={() => onFind(false)}
                />
              </Tooltip>
            </>
          )}
          <Tooltip portal label={t('closeSearch')}>
            <IconButton
              size="sm"
              icon={<IconCloseOutlineRegular size={14} />}
              aria-label={t('closeSearch')}
              onClick={closeSearch}
            />
          </Tooltip>
        </form>
      )}
    </div>
  )
}
