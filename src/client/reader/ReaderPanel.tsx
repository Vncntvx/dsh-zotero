import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
} from 'react'
import {
  IconDragHandleOutlineRegular,
  IconCloseOutlineRegular,
  IconPinFillRegular,
  IconPinOutlineRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ReaderPanelLayout } from '../../reader/reading-state.ts'
import { IconButton } from '../components/IconButton.tsx'
import css from './reader.module.css'
import {
  READER_PANEL_DEFAULT_WIDTH,
  READER_PANEL_MAX_WIDTH,
  READER_PANEL_MIN_WIDTH,
} from './layout.ts'

interface Props extends PropsLocale<'zoteroReader'> {
  readonly side: 'left' | 'right'
  readonly label: string
  readonly layout?: ReaderPanelLayout
  readonly save: (layout: ReaderPanelLayout) => void
  /** Panel-owned actions shown before the window controls. */
  readonly action?: ReactNode
  /** Hide the panel from focus and pointer input while a modal overlay owns the page. */
  readonly inert?: boolean
  readonly children: ReactNode
  readonly drawer?: boolean
  readonly onClose?: () => void
  /** The scrolling content element, for panels that virtualize their children. */
  readonly contentRef?: Ref<HTMLDivElement>
}

function fraction(distance: number, available: number) {
  return available > 0 ? Math.max(0, Math.min(1, distance / available)) : 0
}

const keyOffsets: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-16, 0],
  ArrowRight: [16, 0],
  ArrowUp: [0, -16],
  ArrowDown: [0, 16],
}

export function ReaderPanel({
  t,
  side,
  label,
  layout = {},
  save,
  action,
  inert = false,
  drawer = false,
  onClose,
  contentRef,
  children,
}: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const gesture = useRef<{
    id: number
    mode: 'move' | 'size'
    x: number
    y: number
    box: DOMRect
    bounds: DOMRect
    layout: ReaderPanelLayout
  } | null>(null)
  const [preview, setPreview] = useState<ReaderPanelLayout>()
  useEffect(() => {
    if (drawer) panel.current?.querySelector<HTMLElement>('[data-drawer-close]')?.focus()
  }, [drawer, label])
  const current = preview ?? layout
  const floating = current.pinned === false
  const style = {
    '--reader-panel-size': current.width === undefined ? undefined : `${current.width}px`,
    '--reader-panel-x': current.x ?? (side === 'left' ? 0 : 1),
    '--reader-panel-y': current.y ?? 0,
  } as CSSProperties

  const bounds = () => {
    const element = panel.current
    if (!element?.parentElement) return
    return {
      box: element.getBoundingClientRect(),
      bounds: element.parentElement.getBoundingClientRect(),
    }
  }
  const adjusted = (
    base: { box: DOMRect; bounds: DOMRect; layout: ReaderPanelLayout },
    mode: 'move' | 'size',
    dx: number,
    dy: number,
  ): ReaderPanelLayout => {
    const { box, bounds } = base
    if (mode === 'size') {
      const edge = side === 'left' || floating ? 1 : -1
      return {
        ...base.layout,
        width: Math.max(
          READER_PANEL_MIN_WIDTH,
          Math.min(READER_PANEL_MAX_WIDTH, Math.round(box.width + dx * edge)),
        ),
      }
    }
    return {
      ...base.layout,
      x: fraction(box.left + dx - bounds.left, bounds.width - box.width),
      y: fraction(box.top + dy - bounds.top, bounds.height - box.height),
    }
  }
  const handle = (mode: 'move' | 'size'): HTMLAttributes<HTMLElement> => ({
    onPointerDown(event) {
      if (event.button !== 0 || !event.isPrimary || gesture.current) return
      const geometry = bounds()
      if (!geometry) return
      event.currentTarget.setPointerCapture(event.pointerId)
      gesture.current = {
        ...geometry,
        id: event.pointerId,
        mode,
        x: event.clientX,
        y: event.clientY,
        layout,
      }
    },
    onPointerMove(event) {
      const start = gesture.current
      if (start?.id !== event.pointerId) return
      setPreview(adjusted(start, start.mode, event.clientX - start.x, event.clientY - start.y))
    },
    onPointerUp(event) {
      const start = gesture.current
      if (start?.id !== event.pointerId) return
      gesture.current = null
      setPreview(undefined)
      if (event.clientX !== start.x || event.clientY !== start.y)
        save(adjusted(start, start.mode, event.clientX - start.x, event.clientY - start.y))
    },
    onLostPointerCapture() {
      gesture.current = null
      setPreview(undefined)
    },
    onKeyDown(event) {
      const offset = keyOffsets[event.key]
      if (!offset || (mode === 'size' && offset[0] === 0)) return
      const geometry = bounds()
      if (!geometry) return
      event.preventDefault()
      save(adjusted({ ...geometry, layout }, mode, ...offset))
    },
  })
  return (
    <div
      ref={panel}
      className={css.readerPanel}
      data-side={side}
      data-floating={floating}
      data-drawer={drawer}
      style={style}
      {...(inert ? { inert: true } : {})}
    >
      <div ref={contentRef} className={css.readerPanelContent}>
        <div className={css.panelHeader}>
          <span className={css.panelTitle}>{label}</span>
          <div className={css.panelActions}>
            {action}
            {!drawer && (
              <Tooltip portal label={t(floating ? 'panelPin' : 'panelFloat', { panel: label })}>
                <IconButton
                  shape="square"
                  icon={
                    floating ? (
                      <IconPinFillRegular size={14} />
                    ) : (
                      <IconPinOutlineRegular size={14} />
                    )
                  }
                  aria-label={t(floating ? 'panelPin' : 'panelFloat', { panel: label })}
                  onClick={() => save({ ...layout, pinned: floating })}
                />
              </Tooltip>
            )}
            {floating && !drawer ? (
              <Tooltip portal label={t('panelMove', { panel: label })}>
                <IconButton
                  shape="square"
                  icon={<IconDragHandleOutlineRegular size={14} />}
                  aria-label={t('panelMove', { panel: label })}
                  className={css.panelMove}
                  {...handle('move')}
                />
              </Tooltip>
            ) : null}
            {onClose && (
              <Tooltip portal label={t('closePanel', { panel: label })}>
                <IconButton
                  icon={<IconCloseOutlineRegular size={14} />}
                  aria-label={t('closePanel', { panel: label })}
                  data-drawer-close
                  onClick={onClose}
                />
              </Tooltip>
            )}
          </div>
        </div>
        {children}
      </div>
      {!drawer && (
        <div
          role="separator"
          aria-label={t('panelResize', { panel: label })}
          aria-orientation="vertical"
          aria-valuemin={READER_PANEL_MIN_WIDTH}
          aria-valuemax={READER_PANEL_MAX_WIDTH}
          aria-valuenow={current.width ?? READER_PANEL_DEFAULT_WIDTH}
          className={css.panelResize}
          tabIndex={0}
          {...handle('size')}
        />
      )}
    </div>
  )
}
