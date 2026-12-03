import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import {
  Button,
  IconCloseOutlineRegular,
  IconEllipsisOutlineMedium,
  Menu,
  Tooltip,
  useModalLayer,
  type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ZoteroArtifactRegionTextView } from '../../contract.ts'
import type { PdfPageRegion, PdfQuoteSource, PdfRect } from '../../reader/evidence.ts'
import { downloadBlob } from '../download.ts'
import type { PdfCapture } from './pdf-capture.ts'
import { IconButton } from '../components/IconButton.tsx'
import css from './reader.module.css'
import { composeQuote, insertReaderQuote } from './compose-quote.ts'
import { canCopyPng, copyPngToClipboard } from './png-clipboard.ts'
import { useCopyFeedback } from '../components/useCopyFeedback.ts'

const FAILURE_NOTICES = [
  'captureFailed',
  'captureInvalidRegion',
  'copyFailed',
  'captureQuoteFailed',
  'parsedMissing',
  'parsedOpenFailed',
  'captureParsedEmpty',
  'captureParsedFailed',
] as const
const FAILURE_NOTICE_SET: ReadonlySet<string> = new Set(FAILURE_NOTICES)
type ReaderCaptureNotice =
  | (typeof FAILURE_NOTICES)[number]
  | 'captureSourceCopied'
  | 'captureTextCopied'
  | 'captureImageCopied'
  | 'captureQuoteAdded'

interface ReaderCaptureProps extends PropsLocale<'zoteroReader'> {
  readonly defaultIncludeSource?: boolean
  readonly tabSignal: AbortSignal
  readonly capture: (
    region: PdfRect,
    signal: AbortSignal,
    sourceTitle?: string,
  ) => Promise<PdfCapture>
  readonly source: PdfQuoteSource
  readonly inputActions?: Pick<InputActions, 'insertQuote' | 'persistDraft'>
  readonly locateInParsed?: (
    pages: readonly PdfPageRegion[],
    quote: string | undefined,
    signal: AbortSignal,
  ) => Promise<boolean>
  readonly readParsedText?: (
    pages: readonly PdfPageRegion[],
    signal: AbortSignal,
  ) => Promise<ZoteroArtifactRegionTextView | undefined>
  readonly onClose: () => void
}

function regionOf(start: { x: number; y: number }, end: { x: number; y: number }): PdfRect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(start.x - end.x),
    height: Math.abs(start.y - end.y),
  }
}

function inside(box: DOMRect, x: number, y: number) {
  return {
    x: Math.min(box.width, Math.max(0, x - box.left)),
    y: Math.min(box.height, Math.max(0, y - box.top)),
  }
}

export function ReaderCapture({
  t,
  defaultIncludeSource = false,
  tabSignal,
  capture,
  source,
  inputActions,
  locateInParsed,
  readParsedText,
  onClose,
}: ReaderCaptureProps) {
  const hintId = useId()
  const surface = useRef<HTMLDivElement>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const drag = useRef<{ pointer: number; x: number; y: number; box: DOMRect } | null>(null)
  const request = useRef<AbortController | null>(null)
  const parsedRequest = useRef<AbortController | null>(null)
  const locateRequest = useRef<AbortController | null>(null)
  const [advanced, setAdvanced] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  useModalLayer(surface, true, onClose)
  const [region, setRegion] = useState<PdfRect>()
  const [preview, setPreview] = useState<PdfCapture>()
  const [previewWidth, setPreviewWidth] = useState(0)
  const [url, setUrl] = useState<string>()
  const [pending, setPending] = useState(false)
  const [parsedPending, setParsedPending] = useState(false)
  const [locating, setLocating] = useState(false)
  const [parsedText, setParsedText] = useState<ZoteroArtifactRegionTextView>()
  const [includeSource, setIncludeSource] = useState(defaultIncludeSource)
  const [percent, setPercent] = useState({ left: '10', top: '10', width: '80', height: '80' })
  const [notice, setNotice] = useState<ReaderCaptureNotice>()
  const copyFeedback = useCopyFeedback()
  const copySuccessNotice = useRef<'captureSourceCopied' | 'captureTextCopied'>('captureTextCopied')

  useEffect(() => {
    if (tabSignal.aborted) return
    if (copyFeedback.phase === 'done') setNotice(copySuccessNotice.current)
    if (copyFeedback.phase === 'rejected' || copyFeedback.phase === 'error') setNotice('copyFailed')
  }, [copyFeedback.phase, tabSignal])

  useEffect(() => {
    return () => request.current?.abort()
  }, [])
  useEffect(() => {
    if (!preview) return
    const previewUrl = URL.createObjectURL(preview.png)
    setUrl(previewUrl)
    surface.current?.focus()
    return () => URL.revokeObjectURL(previewUrl)
  }, [preview])
  const canLocateInParsed = locateInParsed !== undefined
  useEffect(() => {
    setLocating(false)
    return () => {
      locateRequest.current?.abort()
      locateRequest.current = null
    }
  }, [canLocateInParsed, tabSignal])
  const canReadParsedText = readParsedText !== undefined
  useEffect(() => {
    setParsedPending(false)
    setParsedText(undefined)
    return () => {
      parsedRequest.current?.abort()
      parsedRequest.current = null
    }
  }, [canReadParsedText, tabSignal])

  const extractParsedText = async () => {
    if (!preview || !readParsedText || parsedRequest.current || tabSignal.aborted) return
    const controller = new AbortController()
    parsedRequest.current = controller
    const signal = AbortSignal.any([controller.signal, tabSignal])
    setParsedPending(true)
    setNotice(undefined)
    try {
      const text = await readParsedText(preview.regions, signal)
      if (signal.aborted) return
      if (text) setParsedText(text)
      else setNotice('captureParsedEmpty')
    } catch {
      if (!signal.aborted) setNotice('captureParsedFailed')
    } finally {
      if (parsedRequest.current === controller) {
        parsedRequest.current = null
        setParsedPending(false)
      }
    }
  }

  const renderCapture = async (selection: PdfRect) => {
    if (request.current || tabSignal.aborted) return
    const controller = new AbortController()
    request.current = controller
    const scope = AbortSignal.any([controller.signal, tabSignal])
    setPending(true)
    setNotice(undefined)
    try {
      const image = await capture(
        selection,
        AbortSignal.any([scope, AbortSignal.timeout(20_000)]),
        includeSource ? source.title : undefined,
      )
      if (!scope.aborted) {
        setPreviewWidth(selection.width)
        setPreview(image)
      }
    } catch {
      if (!scope.aborted) setNotice('captureFailed')
    } finally {
      request.current = null
      if (!scope.aborted) {
        setPending(false)
        setRegion(undefined)
      }
    }
  }

  const captureFromFields = () => {
    const box = overlay.current?.getBoundingClientRect()
    if (!box) return
    const left = Math.min(100, Math.max(0, Number(percent.left)))
    const top = Math.min(100, Math.max(0, Number(percent.top)))
    const width = Math.min(100 - left, Math.max(0, Number(percent.width)))
    const height = Math.min(100 - top, Math.max(0, Number(percent.height)))
    if (![left, top, width, height].every(Number.isFinite)) {
      setNotice('captureInvalidRegion')
      return
    }
    const selection = {
      x: (box.width * left) / 100,
      y: (box.height * top) / 100,
      width: (box.width * width) / 100,
      height: (box.height * height) / 100,
    }
    if (selection.width < 4 || selection.height < 4) {
      setNotice('captureInvalidRegion')
      return
    }
    setRegion(selection)
    void renderCapture({ ...selection, x: box.left + selection.x, y: box.top + selection.y })
  }

  const copy = (text: string, done: 'captureSourceCopied' | 'captureTextCopied') => {
    copySuccessNotice.current = done
    copyFeedback.copyText(text)
  }
  const pageNumbers = preview?.regions.map(({ pageIndex }) => pageIndex + 1) ?? []
  const pages = pageNumbers.join(', ')
  const extracted = canReadParsedText ? parsedText : undefined
  const sourceRecord = {
    ...source,
    sourceType: 'screenshot',
    pages: preview?.regions,
    ...(extracted && { textSource: 'cached-mineru', textIncomplete: extracted.incomplete }),
  }
  const excerptText = extracted?.text ?? preview?.text
  const incomplete = extracted?.incomplete ?? preview?.textIncomplete
  const quoteCapture = () => {
    if (!preview || !inputActions || tabSignal.aborted) return
    const detail = t('selectionPages', { pages })
    const citation = t('quoteSource', { ref: source.attachmentRef, pages })
    const excerpt = [
      extracted && t('captureParsedText'),
      excerptText,
      incomplete && t('captureTextIncomplete'),
    ]
      .filter(Boolean)
      .join('\n\n')
    const draft = composeQuote([citation, excerpt], sourceRecord)
    if (
      !insertReaderQuote(inputActions, draft, {
        label: t('capture'),
        title: source.title,
        detail,
        body: excerpt || citation,
      })
    ) {
      setNotice('captureQuoteFailed')
      return
    }
    setNotice('captureQuoteAdded')
  }

  const openParsed = async () => {
    if (!locateInParsed || !preview) return

    if (locateRequest.current || tabSignal.aborted) return
    const controller = new AbortController()
    locateRequest.current = controller
    const signal = AbortSignal.any([tabSignal, controller.signal])
    setLocating(true)
    setNotice(undefined)
    try {
      const opened = await locateInParsed(
        preview.regions,
        preview.textIncomplete ? undefined : preview.text,
        signal,
      )
      if (signal.aborted) return
      if (opened) onClose()
      else setNotice('parsedMissing')
    } catch {
      if (!signal.aborted) setNotice('parsedOpenFailed')
    } finally {
      if (locateRequest.current === controller) {
        locateRequest.current = null
        setLocating(false)
      }
    }
  }
  const actions: MenuEntry[] = [
    { id: 'download', label: t('captureSave') },
    { id: 'copy-source', label: t('captureCopySource') },
    ...(locateInParsed && preview?.regions.length === 1
      ? [{ id: 'locate', label: t('locateInParsed'), disabled: locating }]
      : []),
  ]

  return (
    <div
      ref={surface}
      className={css.capture}
      role="dialog"
      aria-modal="true"
      aria-label={t('capture')}
      tabIndex={-1}
      data-preview={Boolean(preview)}
      onKeyDown={(event) => {
        if (advanced && !preview && event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          setAdvanced(false)
          surface.current?.querySelector<HTMLElement>('[data-capture-advanced]')?.focus()
        }
      }}
    >
      {preview && <div className={css.captureBackdrop} aria-hidden="true" onClick={onClose} />}
      {!preview && (
        <div
          ref={overlay}
          className={css.captureSurface}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary || request.current) return
            const { pointerId, clientX: x, clientY: y } = event
            event.currentTarget.setPointerCapture(pointerId)
            const box = event.currentTarget.getBoundingClientRect()
            drag.current = { pointer: pointerId, box, ...inside(box, x, y) }
            setRegion(undefined)
          }}
          onPointerMove={(event) => {
            const start = drag.current
            if (start?.pointer !== event.pointerId) return
            setRegion(regionOf(start, inside(start.box, event.clientX, event.clientY)))
          }}
          onPointerUp={(event) => {
            const start = drag.current
            if (start?.pointer !== event.pointerId) return
            drag.current = null
            const box = event.currentTarget.getBoundingClientRect()
            const selected = regionOf(
              { x: Math.min(start.x, box.width), y: Math.min(start.y, box.height) },
              inside(box, event.clientX, event.clientY),
            )
            if (selected.width >= 4 && selected.height >= 4) {
              setRegion(selected)
              void renderCapture({ ...selected, x: box.left + selected.x, y: box.top + selected.y })
            } else setRegion(undefined)
          }}
          onLostPointerCapture={() => {
            if (!drag.current) return
            drag.current = null
            setRegion(undefined)
          }}
        >
          {region && (
            <span
              aria-hidden="true"
              className={css.captureRegion}
              style={{
                left: region.x,
                top: region.y,
                width: region.width,
                height: region.height,
              }}
            />
          )}
        </div>
      )}
      {preview && url ? (
        <div
          className={css.capturePanel}
          style={
            {
              '--capture-panel-width': `${Math.round(previewWidth) + 48}px`,
            } as CSSProperties
          }
        >
          <header className={css.captureHeader}>
            <h2>{t('capturePreview')}</h2>
            <Tooltip label={t('closeCapture')} side="bottom" delayMs={500} portal>
              <IconButton
                icon={<IconCloseOutlineRegular size={14} />}
                aria-label={t('closeCapture')}
                onClick={onClose}
              />
            </Tooltip>
          </header>
          <div className={css.captureBody} data-has-text={excerptText ? '' : undefined}>
            <figure className={css.captureFigure}>
              <img className={css.capturePreview} src={url} alt={t('capturePreview')} />
              <figcaption className={css.captureSource} title={source.title}>
                {source.title} · {t('selectionPages', { pages })}
              </figcaption>
            </figure>
            {(excerptText || (canReadParsedText && !preview.text)) && (
              <section
                className={css.captureTextBlock}
                aria-label={t(extracted ? 'captureParsedText' : 'captureText')}
              >
                <div className={css.captureTextHeader}>
                  <p className={css.captureLabel}>
                    {t(extracted ? 'captureParsedText' : 'captureText')}
                  </p>
                  {excerptText && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => copy(excerptText, 'captureTextCopied')}
                    >
                      {t('captureCopyText')}
                    </Button>
                  )}
                </div>
                {excerptText ? (
                  <blockquote className={css.captureText}>{excerptText}</blockquote>
                ) : (
                  <p className={css.captureHint}>{t('captureNoText')}</p>
                )}
                {canReadParsedText && !extracted && (preview.textIncomplete || !preview.text) && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={parsedPending}
                    onClick={() => void extractParsedText()}
                  >
                    {t(parsedPending ? 'captureParsedLoading' : 'captureExtractParsed')}
                  </Button>
                )}
              </section>
            )}
            {incomplete && <p className={css.captureHint}>{t('captureTextIncomplete')}</p>}
            {inputActions && (
              <p id={hintId} className={css.captureHint}>
                {t('captureDraftHint')}
              </p>
            )}
            {notice && (
              <p
                className={FAILURE_NOTICE_SET.has(notice) ? css.captureError : css.captureHint}
                role={FAILURE_NOTICE_SET.has(notice) ? 'alert' : 'status'}
              >
                {t(notice)}
              </p>
            )}
          </div>
          <div className={css.captureFooter}>
            <Button size="sm" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            {canCopyPng() && (
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  const copied = await copyPngToClipboard(preview.png)
                  if (tabSignal.aborted) return
                  setNotice(copied ? 'captureImageCopied' : 'copyFailed')
                }}
              >
                {t('captureCopyImage')}
              </Button>
            )}
            <Menu
              open={actionsOpen}
              align="end"
              side="top"
              autoFocus
              portal
              anchor={
                <Tooltip label={t('captureMore')} side="bottom" delayMs={500} portal>
                  <IconButton
                    icon={<IconEllipsisOutlineMedium size={14} />}
                    aria-label={t('captureMore')}
                    aria-expanded={actionsOpen}
                    onClick={() => setActionsOpen(!actionsOpen)}
                  />
                </Tooltip>
              }
              items={actions}
              onClose={() => setActionsOpen(false)}
              onSelect={(id) => {
                setActionsOpen(false)
                if (id === 'download')
                  downloadBlob(
                    preview.png,
                    `zotero-pages-${pageNumbers.join('-')}.png`,
                    'image/png',
                  )
                else if (id === 'copy-source')
                  copy(JSON.stringify(sourceRecord, null, 2), 'captureSourceCopied')
                else if (id === 'locate') void openParsed()
              }}
            />
            {inputActions && (
              <Button size="sm" variant="primary" aria-describedby={hintId} onClick={quoteCapture}>
                {t('captureQuote')}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className={css.captureControls}>
          <div className={css.captureBar}>
            <span className={css.captureTitle} role="status">
              {t(pending ? 'capturePending' : 'captureInstructions')}
            </span>
            <span className={css.captureBarActions}>
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                aria-pressed={includeSource}
                onClick={() => setIncludeSource(!includeSource)}
              >
                {t('captureIncludeSource')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                aria-label={t('captureRegionTitle')}
                aria-expanded={advanced}
                data-capture-advanced
                onClick={() => setAdvanced(!advanced)}
              >
                {t('captureRegion')}
              </Button>
              <Tooltip label={t('closeCapture')} side="bottom" delayMs={500} portal>
                <IconButton
                  icon={<IconCloseOutlineRegular size={14} />}
                  aria-label={t('closeCapture')}
                  onClick={onClose}
                />
              </Tooltip>
            </span>
          </div>
          {advanced && (
            <form
              className={css.captureForm}
              aria-label={t('captureRegionTitle')}
              onSubmit={(event) => {
                event.preventDefault()
                captureFromFields()
              }}
            >
              <div className={css.captureFields}>
                {(['left', 'top', 'width', 'height'] as const).map((field) => (
                  <label className={css.fieldLabel} key={field}>
                    {t(
                      field === 'left'
                        ? 'captureLeft'
                        : field === 'top'
                          ? 'captureTop'
                          : field === 'width'
                            ? 'captureWidth'
                            : 'captureHeight',
                    )}
                    <input
                      className={css.field}
                      type="number"
                      required
                      min={0}
                      max={100}
                      step={1}
                      value={percent[field]}
                      disabled={pending}
                      onChange={(event) =>
                        setPercent((current) => ({ ...current, [field]: event.target.value }))
                      }
                    />
                  </label>
                ))}
              </div>
              <Button size="sm" variant="primary" type="submit" disabled={pending}>
                {t('captureApply')}
              </Button>
            </form>
          )}
          {notice && (
            <p
              className={FAILURE_NOTICE_SET.has(notice) ? css.captureError : css.captureHint}
              role={FAILURE_NOTICE_SET.has(notice) ? 'alert' : 'status'}
            >
              {t(notice)}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
