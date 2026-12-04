import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type Ref,
} from 'react'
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
import tipCss from '../components/tip.module.css'
import { useLabelVisible } from '../components/useLabelVisible.ts'
import type { PdfFindStatus, PdfView } from './pdf-runtime.ts'
import { ReaderIssues, type ReaderIssue } from './ReaderIssues.tsx'
import css from './reader.module.css'

/** The host's own zoom control draws its minus glyph inline; there is no minus icon. */
const MINUS = (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M2 8h12" fill="none" stroke="currentColor" strokeWidth="1.5" />
  </svg>
)

type Translate = PropsLocale<'zoteroReader'>['t']

interface ReaderToolbarActions {
  readonly t: Translate
  readonly outlineOpen: boolean
  readonly onToggleOutline?: (event: MouseEvent<HTMLButtonElement>) => void
  readonly outlineRef?: Ref<HTMLButtonElement>
  readonly annotations?: {
    readonly open: boolean
    readonly toggle: (event: MouseEvent<HTMLButtonElement>) => void
  }
  readonly details?: {
    readonly open: boolean
    readonly toggle: (event: MouseEvent<HTMLButtonElement>) => void
    readonly buttonRef?: Ref<HTMLButtonElement>
  }
  readonly recent?: {
    readonly open: boolean
    readonly toggle: (event: MouseEvent<HTMLButtonElement>) => void
    readonly buttonRef?: Ref<HTMLButtonElement>
  }
  readonly capture?: {
    readonly open: boolean
    readonly toggle: (event: MouseEvent<HTMLButtonElement>) => void
  }
  readonly quote?: {
    readonly open: boolean
    readonly toggle: (event: MouseEvent<HTMLButtonElement>) => void
  }
  /** Persistent conditions surfaced through the toolbar warning affordance. */
  readonly issues?: readonly ReaderIssue[]
  /** Hide the bars from focus and pointer input while a modal overlay owns the page. */
  readonly inert?: boolean
}

export type ReaderToolbarProps = ReaderToolbarActions &
  (
    | {
        readonly view: PdfView
        readonly pageInput: string
        readonly onPageInput: (value: string) => void
        readonly onGoTo: (page: number) => void
      }
    | { readonly view?: undefined; readonly title: string }
  )

function ToolbarAction({
  label,
  short = label,
  icon,
  open,
  toggle,
  keepLabel = false,
  buttonRef,
}: {
  label: string
  short?: string
  icon: ReactNode
  open: boolean
  toggle: (event: MouseEvent<HTMLButtonElement>) => void
  /** Keep this action's label at intermediate panel widths. */
  keepLabel?: boolean
  /** The seat a panel returns focus to after closing. */
  buttonRef?: Ref<HTMLButtonElement>
}) {
  const labelRef = useRef<HTMLSpanElement>(null)
  const labelVisible = useLabelVisible(labelRef)
  // Suppress the tooltip only when the button shows the full label.
  const tipDisabled = short === label && labelVisible
  return (
    <Tooltip portal side="bottom" label={label} disabled={tipDisabled}>
      <Button
        ref={buttonRef}
        size="sm"
        icon={icon}
        className={clsx(css.toolbarAction, keepLabel && css.toolbarKeepLabel)}
        aria-label={label}
        aria-expanded={open}
        onClick={toggle}
      >
        <span ref={labelRef}>{short}</span>
      </Button>
    </Tooltip>
  )
}

export function ReaderToolbar(props: ReaderToolbarProps): ReactNode {
  const {
    t,
    outlineOpen,
    onToggleOutline,
    outlineRef,
    annotations,
    details,
    recent,
    capture,
    quote,
    inert = false,
  } = props
  return (
    <div className={css.toolbar} role="toolbar" aria-label={t('documentNavigation')} inert={inert}>
      <div className={clsx(css.toolbarStart, !props.view && css.documentLead)}>
        {onToggleOutline && (
          <ToolbarAction
            label={t('outline')}
            icon={<IconPanelLeftOutlineRegular size={14} />}
            open={outlineOpen}
            buttonRef={outlineRef}
            toggle={onToggleOutline}
          />
        )}
        {props.view ? (
          <PdfPageControls
            t={t}
            view={props.view}
            pageInput={props.pageInput}
            onPageInput={props.onPageInput}
            onGoTo={props.onGoTo}
          />
        ) : (
          <h2 className={css.documentTitle} title={props.title}>
            {props.title}
          </h2>
        )}
      </div>
      <div className={css.toolbarEnd}>
        {props.issues && <ReaderIssues t={t} issues={props.issues} />}
        {capture && (
          <ToolbarAction
            label={t('capture')}
            short={t('captureShort')}
            icon={<IconFullscreenOutlineRegular size={14} />}
            keepLabel
            {...capture}
          />
        )}
        {quote && (
          <ToolbarAction
            label={t('quoteDocument')}
            icon={<IconPaperPlaneOutlineRegular size={14} />}
            keepLabel
            {...quote}
          />
        )}
        {(capture || quote) && (annotations || details || recent) && (
          <span className={css.divider} aria-hidden="true" />
        )}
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

function PdfPageControls({
  t,
  view,
  pageInput,
  onPageInput,
  onGoTo,
}: Pick<ReaderToolbarActions, 't'> &
  Pick<
    Extract<ReaderToolbarProps, { view: PdfView }>,
    'view' | 'pageInput' | 'onPageInput' | 'onGoTo'
  >) {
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
    <>
      <div className={css.group}>
        <Tooltip portal side="bottom" label={t('previous')}>
          <span className={tipCss.seat}>
            <IconButton
              icon={<IconChevronLeftOutlineRegular size={14} />}
              aria-label={t('previous')}
              disabled={view.page <= 1}
              onClick={() => onGoTo(view.page - 1)}
            />
          </span>
        </Tooltip>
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
        <Tooltip portal side="bottom" label={t('next')}>
          <span className={tipCss.seat}>
            <IconButton
              icon={<IconChevronRightOutlineRegular size={14} />}
              aria-label={t('next')}
              disabled={view.page >= view.count}
              onClick={() => onGoTo(view.page + 1)}
            />
          </span>
        </Tooltip>
      </div>
      {printedLabel && (
        <span className={css.printedLabel} title={pageHint}>
          p.{printedLabel}
        </span>
      )}
    </>
  )
}

export interface ReaderFloatBarProps {
  readonly t: Translate
  /** Present when this reader has a scale model. */
  readonly zoom?: number
  readonly fitMode?: 'width' | 'page' | 'free'
  readonly query: string
  readonly findStatus?: PdfFindStatus
  readonly onQuery: (value: string) => void
  readonly onFind: (backwards: boolean) => void
  readonly onCloseSearch?: () => void
  /** Accessible name for the find control, which searches the full text document. */
  readonly findLabel?: string
  /** Whether the find form is open; controlled when its toggle lives outside the toolbar. */
  readonly searchOpen?: boolean
  readonly onSearchOpenChange?: (open: boolean) => void
  readonly obscured?: boolean
  readonly onZoom?: (factor: number) => void
  readonly onFit?: (mode: 'page-width' | 'page-fit') => void
  readonly onRotate?: (step: 1 | -1) => void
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
  findLabel = t('find'),
  searchOpen: controlledSearchOpen,
  onSearchOpenChange,
  obscured = false,
  onZoom,
  onFit,
  onRotate,
  onOpenZotero,
  inert = false,
}: ReaderFloatBarProps): ReactNode {
  const [menuOpen, setMenuOpen] = useState(false)
  const [localSearchOpen, setLocalSearchOpen] = useState(Boolean(query))
  const searchOpen = controlledSearchOpen ?? localSearchOpen
  const setSearchOpen = useCallback(
    (open: boolean) => {
      if (controlledSearchOpen === undefined) setLocalSearchOpen(open)
      onSearchOpenChange?.(open)
    },
    [controlledSearchOpen, onSearchOpenChange],
  )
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
    let lastPointerWake = 0
    const wake = () => {
      setIdle(false)
      clearTimeout(timer)
      timer = setTimeout(() => setIdle(true), IDLE_MS)
    }
    const leave = () => {
      clearTimeout(timer)
      timer = setTimeout(() => setIdle(true), IDLE_MS)
    }
    const move = () => {
      const now = performance.now()
      if (now - lastPointerWake < IDLE_MS / 4) return
      lastPointerWake = now
      wake()
    }
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || area.closest('[inert]')) return
      wake()
    }
    area.addEventListener('pointerenter', wake)
    area.addEventListener('keydown', keydown)
    area.addEventListener('pointermove', move)
    area.addEventListener('pointerdown', wake)
    area.addEventListener('pointerleave', leave)
    leave()
    return () => {
      clearTimeout(timer)
      area.removeEventListener('pointerenter', wake)
      area.removeEventListener('keydown', keydown)
      area.removeEventListener('pointermove', move)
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
  }, [inert, setSearchOpen])

  const items: MenuEntry[] = []
  if (onFit) {
    items.push({ id: 'fit-width', label: t('fitWidth') }, { id: 'fit-page', label: t('fitPage') })
  }
  if (onRotate) {
    if (items.length > 0) items.push({ type: 'separator', id: 'rotation-separator' })
    items.push(
      { id: 'rotate-cw', label: t('rotate') },
      { id: 'rotate-ccw', label: t('rotateCounterclockwise') },
    )
  }
  if (onOpenZotero) {
    if (items.length > 0) items.push({ type: 'separator', id: 'zotero-separator' })
    items.push({ id: 'zotero', label: t('zotero') })
  }
  const selectedFit =
    fitMode === 'width' ? 'fit-width' : fitMode === 'page' ? 'fit-page' : undefined
  const scoped = zoom !== undefined && onZoom !== undefined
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
        {scoped && (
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
        )}
        {scoped && <span className={css.divider} aria-hidden="true" />}
        {!searchOpen && (
          <Tooltip portal label={findLabel}>
            <IconButton
              ref={searchButton}
              icon={<IconSearchOutlineRegular size={14} />}
              aria-label={findLabel}
              aria-expanded={searchOpen}
              onClick={() => setSearchOpen(true)}
            />
          </Tooltip>
        )}
        {items.length > 0 && (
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
              if (id === 'fit-width') onFit?.('page-width')
              else if (id === 'fit-page') onFit?.('page-fit')
              else if (id === 'rotate-cw') onRotate?.(1)
              else if (id === 'rotate-ccw') onRotate?.(-1)
              else if (id === 'zotero') onOpenZotero?.()
            }}
            onClose={() => setMenuOpen(false)}
          />
        )}
      </div>
      {searchOpen && (
        <form
          className={css.findForm}
          role="search"
          aria-label={findLabel}
          onSubmit={(event) => {
            event.preventDefault()
            if (query.trim()) onFind(false)
          }}
        >
          <Input
            ref={searchInput}
            className={css.findSeat}
            type="search"
            aria-label={findLabel}
            placeholder={findLabel}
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
