import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import clsx from 'clsx'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import {
  Button,
  Input,
  IconCloseOutlineRegular,
  MenuSurface,
  Tag,
  Tooltip,
  formatQuoteText,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {
  EvidencePrecision,
  EvidenceSourceType,
  PdfQuoteSource,
  ZoteroAnnotationRowView,
} from '../../contract.ts'
import {
  excerptPrefix,
  MAX_EXCERPT_PAGES,
  MAX_EXCERPT_RECTS,
  MAX_EXCERPT_TEXT,
  type PdfExcerpt,
} from './pdf-excerpt.ts'
import type { PdfOutline, PdfView } from './pdf-runtime.ts'
import { isCharacterBoundary } from './text-boundary.ts'
import { useReturnFocus } from './return-focus.ts'
import { IconButton } from '../components/IconButton.tsx'
import css from './reader.module.css'
import { composeQuote, insertReaderQuote } from './compose-quote.ts'

interface Section {
  readonly id: string
  readonly path: readonly string[]
  readonly start: number
}

function sectionsOf(
  outline: readonly PdfOutline[],
  count: number,
  path: readonly string[] = [],
): Section[] {
  return outline.flatMap((item) => {
    const sectionPath = [...path, excerptPrefix(item.title, 200)]
    const start = item.pageIndex === undefined ? 0 : item.pageIndex + 1
    const children = sectionsOf(item.children, count, sectionPath)
    return start >= 1 && start <= count
      ? [{ id: item.id, path: sectionPath, start }, ...children]
      : children
  })
}

type QuoteScope = 'document' | 'full' | 'pages' | 'sections' | 'characters'

export interface ReaderReviewSource {
  readonly provenance: PdfQuoteSource
  readonly label: string
  readonly excerpt: string
}

export type ReaderReviews = SnapshotStore<ReadonlyMap<SessionId, readonly ReaderReviewSource[]>>
const REVIEW_ENTRIES = 8
export const READER_REVIEW_SESSIONS = 16
const REVIEW_CHARS = MAX_EXCERPT_TEXT * 2
const REVIEW_PROVENANCE_CHARS = MAX_EXCERPT_TEXT
export const EMPTY_REVIEW_SOURCES: readonly ReaderReviewSource[] = []

/** Apply one review-store change with the session cap and stable empty default. */
export function updateReviewMap(
  current: ReadonlyMap<SessionId, readonly ReaderReviewSource[]>,
  sessionId: SessionId,
  change: (entries: readonly ReaderReviewSource[]) => readonly ReaderReviewSource[],
): ReadonlyMap<SessionId, readonly ReaderReviewSource[]> {
  const next = change(current.get(sessionId) ?? EMPTY_REVIEW_SOURCES)
  const updated = new Map(current)
  updated.delete(sessionId)
  if (next.length > 0) updated.set(sessionId, next)
  if (updated.size > READER_REVIEW_SESSIONS) {
    const oldest = updated.keys().next()
    if (!oldest.done) updated.delete(oldest.value)
  }
  return updated
}

interface ReaderQuoteProps extends PropsLocale<'zoteroReader'> {
  readonly sessionId: SessionId
  readonly source: PdfQuoteSource
  readonly anchor?: HTMLButtonElement
  readonly boundary?: RefObject<HTMLElement | null>
  readonly view: PdfView
  readonly outline: readonly PdfOutline[]
  readonly annotation?: ZoteroAnnotationRowView
  readonly tabSignal: AbortSignal
  readonly inputActions: Pick<InputActions, 'insertQuote' | 'persistDraft'>
  /** The review sources selected for this session, read at the slot root. */
  readonly reviews?: readonly ReaderReviewSource[]
  readonly addReview?: (
    sessionId: SessionId,
    change: (entries: readonly ReaderReviewSource[]) => readonly ReaderReviewSource[],
  ) => void
  readonly read: (start: number, end: number, signal: AbortSignal) => Promise<PdfExcerpt>
  readonly pageLabel: (pageIndex: number) => string
  readonly onClose: () => void
}

export function ReaderQuote({
  t,
  sessionId,
  source,
  anchor,
  boundary,
  view,
  outline,
  annotation,
  tabSignal,
  inputActions,
  reviews,
  addReview,
  read,
  pageLabel,
  onClose,
}: ReaderQuoteProps) {
  const popover = useRef<HTMLDivElement>(null)
  const formId = useId()
  const close = useRef(onClose)
  close.current = onClose
  useReturnFocus(anchor)
  useLayoutEffect(() => {
    // Read live geometry and place the panel before its first paint.
    const panel = popover.current
    const reader = boundary?.current
    if (!anchor || !reader || !panel) return
    const document = reader.ownerDocument
    let panelWidth = panel.offsetWidth
    let frame: number | undefined
    const place = () => {
      if (!anchor.isConnected) {
        close.current()
        return
      }
      const bounds = reader.getBoundingClientRect()
      if (!bounds.width || !bounds.height) return
      // The toolbar reserves the top band; the popover uses the space below it.
      const chrome = reader.querySelector('[role="toolbar"]')
      const floor = chrome ? Math.max(0, chrome.getBoundingClientRect().bottom - bounds.top + 4) : 0
      const trigger = anchor.getBoundingClientRect()
      const x = Math.max(
        8,
        Math.min(bounds.width - panelWidth - 8, trigger.right - bounds.left - panelWidth),
      )
      const below = bounds.height - (trigger.bottom - bounds.top) - 4 - 8
      const above = trigger.top - bounds.top - 4 - floor
      const useAbove = below < 200 && above > below
      // Anchor to the trigger-facing edge and cap the form to the available reader band.
      const y = Math.max(floor, trigger.bottom - bounds.top + 4)
      panel.dataset.side = useAbove ? 'above' : 'below'
      panel.style.setProperty(
        '--reader-popover-height',
        `${Math.max(0, useAbove ? above : bounds.height - y - 8)}px`,
      )
      panel.style.setProperty(
        '--reader-popover-end',
        `${Math.max(0, bounds.height - (trigger.top - bounds.top - 4))}px`,
      )
      panel.style.setProperty('--reader-popover-x', `${x}px`)
      panel.style.setProperty('--reader-popover-y', `${y}px`)
    }
    const outside = (event: PointerEvent) => {
      if (!event.composedPath().includes(anchor) && !event.composedPath().includes(panel))
        close.current()
    }
    const keydown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.key !== 'Escape' ||
        (!panel.contains(document.activeElement) && document.activeElement !== anchor)
      )
        return
      event.preventDefault()
      close.current()
    }
    place()
    panel.focus({ preventScroll: true })
    const schedule = () => {
      frame ??= requestAnimationFrame(() => {
        frame = undefined
        place()
      })
    }
    const resize =
      typeof ResizeObserver === 'function'
        ? new ResizeObserver(() => {
            panelWidth = panel.offsetWidth
            schedule()
          })
        : undefined
    resize?.observe(reader)
    resize?.observe(panel)
    resize?.observe(anchor)
    reader.addEventListener('scroll', schedule, true)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', keydown)
    return () => {
      resize?.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
      reader.removeEventListener('scroll', schedule, true)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', keydown)
    }
  }, [anchor, boundary])
  const sections = useMemo(() => sectionsOf(outline, view.count), [outline, view.count])
  const [scope, setScope] = useState<QuoteScope>('document')
  const [startPage, setStartPage] = useState(String(view.page))
  const [endPage, setEndPage] = useState(String(view.page))
  const [firstCharacter, setFirstCharacter] = useState('1')
  const [lastCharacter, setLastCharacter] = useState('')
  const [startSectionId, setStartSectionId] = useState(view.sectionId ?? '')
  const [endSectionId, setEndSectionId] = useState(view.sectionId ?? '')
  const [preview, setPreview] = useState<PdfExcerpt>()
  const [previewRange, setPreviewRange] = useState<{ start: number; end: number }>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const request = useRef<AbortController | null>(null)
  const selected = reviews ?? EMPTY_REVIEW_SOURCES
  useEffect(() => () => request.current?.abort(), [])

  const startSection = sections.find(({ id }) => id === startSectionId) ?? sections[0]
  const endSection = sections.find(({ id }) => id === endSectionId) ?? startSection
  const endIndex = sections.indexOf(endSection)
  const nextSection = sections
    .slice(endIndex + 1)
    .find(
      ({ id, start }) =>
        endSection && start >= endSection.start && !id.startsWith(`${endSection.id}.`),
    )
  const pageScope = scope === 'pages' || scope === 'characters'
  const start = pageScope ? Number(startPage) : scope === 'sections' ? startSection?.start : 1
  const end = pageScope
    ? Number(endPage)
    : scope === 'sections' && nextSection && endSection
      ? Math.max(endSection.start, nextSection.start - 1)
      : view.count
  const validPages =
    start !== undefined &&
    Number.isInteger(start) &&
    start >= 1 &&
    Number.isInteger(end) &&
    end >= start &&
    end <= view.count
  const valid =
    validPages &&
    (scope !== 'sections' ||
      (sections.indexOf(startSection) <= endIndex && endSection.start >= start))
  const pagesInvalid = pageScope && !validPages

  const reset = () => {
    setPreview(undefined)
    setPreviewRange(undefined)
    setError(undefined)
  }
  // Page and character scopes share a read; other scopes use their own fields.
  const changeScope = (next: QuoteScope) => {
    const sameRead =
      (next === 'pages' || next === 'characters') &&
      pageScope &&
      preview !== undefined &&
      previewRange?.start === start &&
      previewRange?.end === end
    setScope(next)
    setError(undefined)
    if (!sameRead) {
      setPreview(undefined)
      setPreviewRange(undefined)
    }
  }
  const load = async () => {
    if (!valid || tabSignal.aborted || request.current) return
    const controller = new AbortController()
    request.current = controller
    const lifetime = AbortSignal.any([controller.signal, tabSignal])
    const signal = AbortSignal.any([lifetime, AbortSignal.timeout(20_000)])
    setPending(true)
    reset()
    try {
      const excerpt = await read(start, end, signal)
      signal.throwIfAborted()
      setPreview(excerpt)
      setPreviewRange({ start, end })
      setFirstCharacter('1')
      setLastCharacter(String(excerpt.text.length))
    } catch {
      if (!lifetime.aborted) setError(t('quoteReadFailed'))
    } finally {
      request.current = null
      if (!lifetime.aborted) setPending(false)
    }
  }

  const position = annotation?.position
  const annotationPage =
    position && position.pageIndex >= 0 && position.pageIndex < view.count ? position : undefined
  const annotationBody =
    annotation &&
    [
      annotation.text,
      annotation.comment && t('quoteAnnotationComment', { comment: annotation.comment }),
    ]
      .filter(Boolean)
      .join('\n\n')
  const offset = Number(firstCharacter) - 1
  const endOffset = Number(lastCharacter)
  const textRange =
    scope === 'characters' &&
    preview &&
    Number.isInteger(offset) &&
    Number.isInteger(endOffset) &&
    offset >= 0 &&
    endOffset > offset &&
    endOffset <= preview.text.length &&
    isCharacterBoundary(preview.text, offset) &&
    isCharacterBoundary(preview.text, endOffset)
      ? { start: offset, end: endOffset }
      : undefined
  const text =
    annotationBody === undefined
      ? scope === 'characters'
        ? textRange && preview
          ? preview.text.slice(textRange.start, textRange.end)
          : ''
        : (preview?.text ?? '')
      : excerptPrefix(annotationBody, MAX_EXCERPT_TEXT)
  const annotationRects =
    annotationPage?.rects.length && annotationPage.rects.length <= MAX_EXCERPT_RECTS
      ? annotationPage.rects
      : undefined
  const pages = annotationPage
    ? [
        {
          pageIndex: annotationPage.pageIndex,
          pageLabel: pageLabel(annotationPage.pageIndex),
          rects: annotationRects,
        },
      ]
    : (preview?.pages ?? [])
        .filter(
          ({ textRange: pageRange }) =>
            scope !== 'characters' ||
            (pageRange &&
              textRange &&
              pageRange.start < textRange.end &&
              pageRange.end > textRange.start),
        )
        .map(({ pageIndex, pageLabel }) => ({ pageIndex, pageLabel }))
  const documentOnly = !annotation && scope === 'document'
  const limitReached = Boolean(
    preview?.truncated || (annotationBody && text.length < annotationBody.length),
  )
  const pageList = pages.map(({ pageIndex }) => pageIndex + 1).join(', ')
  const citation = pageList
    ? t('quoteSource', { ref: source.attachmentRef, pages: pageList })
    : t('quoteDocumentSource', { ref: source.attachmentRef })
  const provenance = {
    ...source,
    sourceType: (annotation
      ? 'annotation'
      : documentOnly
        ? 'document'
        : 'page') satisfies EvidenceSourceType,
    precision: (annotationRects
      ? 'region'
      : textRange
        ? 'text'
        : pages.length
          ? 'page'
          : 'document') satisfies EvidencePrecision,
    ...(textRange && { textRange }),
    ...(annotation && { annotationRef: annotation.ref, annotationPageLabel: annotation.pageLabel }),
    ...(preview &&
      valid && { requestedPages: { firstPageIndex: start - 1, lastPageIndex: end - 1 } }),
    ...(preview &&
      scope === 'sections' && { sectionPath: startSection.path, endSectionPath: endSection.path }),
    ...(limitReached && { excerptTruncated: true }),
    ...(preview?.emptyPages ? { pagesWithoutText: preview.emptyPages } : {}),
    pages,
  }
  const truncatedNotice = limitReached ? t('quoteExcerptTruncated') : undefined
  const emptyNotice = preview?.emptyPages
    ? t('quotePagesWithoutText', { count: preview.emptyPages })
    : undefined
  const draft = composeQuote([citation, text, truncatedNotice, emptyNotice], provenance)
  const canInsert = documentOnly || ((pages.length > 0 || !!annotation) && Boolean(text.trim()))
  const insert = () => {
    if (tabSignal.aborted || !canInsert) return
    if (
      !insertReaderQuote(inputActions, draft, {
        title: source.title,
        label: t(annotation ? 'quoteAnnotation' : 'quoteDocument'),
        ...(pageList && { detail: t('selectionPages', { pages: pageList }) }),
        body: text || citation,
      })
    ) {
      setError(t('quoteInsertFailed'))
      return
    }
    onClose()
  }

  const reviewText = selected.map(({ excerpt }) => excerpt).join('\n\n')
  const reviewDraft = composeQuote(
    [t('quoteReviewPrompt'), reviewText],
    selected.map(({ provenance }) => provenance),
  )
  const setReview = (
    change: (entries: readonly ReaderReviewSource[]) => readonly ReaderReviewSource[],
  ) => {
    if (!addReview || tabSignal.aborted) return
    addReview(sessionId, change)
  }
  const addToReview = () => {
    if (!canInsert || !addReview || tabSignal.aborted) return
    const entry = {
      provenance,
      label: pageList
        ? `${source.title} · ${t('selectionPages', { pages: pageList })}`
        : source.title,
      excerpt: [source.title, citation, text, truncatedNotice, emptyNotice]
        .filter(Boolean)
        .join('\n\n'),
    }
    const next = [
      ...selected.filter(
        ({ provenance: previous }) => previous.attachmentRef !== source.attachmentRef,
      ),
      entry,
    ]
    if (
      next.length > REVIEW_ENTRIES ||
      next.reduce((total, source) => total + source.excerpt.length, 0) > REVIEW_CHARS ||
      JSON.stringify(next.map(({ provenance }) => provenance)).length > REVIEW_PROVENANCE_CHARS
    ) {
      setError(t('quoteReviewLimit', { count: REVIEW_ENTRIES, characters: REVIEW_CHARS }))
      return
    }
    setError(undefined)
    setReview(() => next)
  }

  return (
    <MenuSurface
      ref={popover}
      role="dialog"
      tabIndex={-1}
      className={css.quotePopover}
      aria-label={t(annotation ? 'quoteAnnotation' : 'quoteDocument')}
    >
      <header className={css.quoteSourceHeader}>
        <span className={css.quoteSourceTitle} title={source.title}>
          {source.title}
        </span>
        <Tag tone="outline">{t('quoteAttachmentBadge')}</Tag>
      </header>
      {!annotation && (
        <form
          id={formId}
          className={css.quoteForm}
          onSubmit={(event) => {
            event.preventDefault()
            void load()
          }}
        >
          <fieldset className={css.fieldset} disabled={pending}>
            <div className={css.quoteFields}>
              <label className={`${css.fieldLabel} ${css.quoteScopeField}`}>
                {t('quoteScope')}
                <select
                  className={css.field}
                  value={scope}
                  onChange={(event) => {
                    changeScope(event.target.value as QuoteScope)
                  }}
                >
                  <option value="document">{t('quoteReferenceOnly')}</option>
                  <option value="full">{t('quoteFullPdf')}</option>
                  <option value="pages">{t('quotePageRange')}</option>
                  <option value="characters">{t('quoteCharacterRange')}</option>
                  {!!sections.length && <option value="sections">{t('quoteSectionRange')}</option>}
                </select>
              </label>
              {pageScope && (
                <>
                  <label className={css.fieldLabel}>
                    {scope === 'characters' ? t('quoteReadFirstPage') : t('quoteFirstPage')}
                    <input
                      className={css.field}
                      type="number"
                      min={1}
                      max={view.count}
                      required
                      aria-invalid={pagesInvalid || undefined}
                      aria-describedby={pagesInvalid ? 'reader-quote-page-error' : undefined}
                      value={startPage}
                      onChange={(event) => {
                        reset()
                        setStartPage(event.target.value)
                      }}
                    />
                  </label>
                  <label className={css.fieldLabel}>
                    {scope === 'characters' ? t('quoteReadLastPage') : t('quoteLastPage')}
                    <input
                      className={css.field}
                      type="number"
                      min={1}
                      max={view.count}
                      required
                      aria-invalid={pagesInvalid || undefined}
                      aria-describedby={pagesInvalid ? 'reader-quote-page-error' : undefined}
                      value={endPage}
                      onChange={(event) => {
                        reset()
                        setEndPage(event.target.value)
                      }}
                    />
                  </label>
                </>
              )}
              {scope === 'sections' && (
                <>
                  <label className={css.fieldLabel}>
                    {t('quoteFirstSection')}
                    <select
                      className={css.field}
                      value={startSection?.id}
                      onChange={(event) => {
                        reset()
                        setStartSectionId(event.target.value)
                        setEndSectionId(event.target.value)
                      }}
                    >
                      {sections.map(({ id, path, start }) => (
                        <option key={id} value={id}>{`${path.join(' › ')} (${start})`}</option>
                      ))}
                    </select>
                  </label>
                  <label className={css.fieldLabel}>
                    {t('quoteLastSection')}
                    <select
                      className={css.field}
                      value={endSection?.id}
                      onChange={(event) => {
                        reset()
                        setEndSectionId(event.target.value)
                      }}
                    >
                      {sections.slice(sections.indexOf(startSection)).map(({ id, path, start }) => (
                        <option key={id} value={id}>{`${path.join(' › ')} (${start})`}</option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </div>
            {pagesInvalid && (
              <p id="reader-quote-page-error" className={css.fieldError}>
                {t('quoteInvalidPages', { count: view.count })}
              </p>
            )}
            {scope === 'pages' && <p className={css.quoteHint}>{t('quotePageRangeHint')}</p>}
            {scope === 'characters' && (
              <p className={css.quoteHint}>{t('quoteCharacterRangeHint')}</p>
            )}
          </fieldset>
          {scope === 'sections' && valid && (
            <p className={css.quoteStatus}>{t('quoteOutlinePages', { start, end })}</p>
          )}
          {!documentOnly && (
            <p className={css.quoteHint}>
              {t('quoteBudget', { pages: MAX_EXCERPT_PAGES, characters: MAX_EXCERPT_TEXT })}
            </p>
          )}
        </form>
      )}
      {pending && (
        <p className={css.quoteStatus} role="status">
          {t('quoteReading')}
        </p>
      )}
      {error && (
        <p className={css.quoteError} role="alert">
          {error}
        </p>
      )}
      {preview && !preview.text && (
        <p className={css.quoteStatus} role="status">
          {t('quoteNoText')}
        </p>
      )}
      {scope === 'characters' && !!preview?.text && (
        <section className={css.quoteCharacterSection} aria-label={t('quoteCharacterRange')}>
          <p className={css.quoteGroupLabel}>{t('quoteCharacterRange')}</p>
          <textarea
            className={clsx(css.field, css.quoteCharacterText)}
            aria-label={t('quoteExtractedText')}
            value={preview.text}
            readOnly
            rows={4}
            onSelect={(event) => {
              const { selectionStart, selectionEnd } = event.currentTarget
              if (selectionEnd > selectionStart) {
                setFirstCharacter(String(selectionStart + 1))
                setLastCharacter(String(selectionEnd))
              }
            }}
          />
          <div className={css.quoteFields}>
            <label className={css.fieldLabel}>
              {t('quoteFirstCharacter')}
              <Input
                className={css.quoteRangeInput}
                type="number"
                min={1}
                max={preview.text.length}
                value={firstCharacter}
                onChange={(event) => setFirstCharacter(event.target.value)}
              />
            </label>
            <label className={css.fieldLabel}>
              {t('quoteLastCharacter')}
              <Input
                className={css.quoteRangeInput}
                type="number"
                min={1}
                max={preview.text.length}
                value={lastCharacter}
                onChange={(event) => setLastCharacter(event.target.value)}
              />
            </label>
          </div>
          <p className={css.quoteHint}>{t('quoteCharacterHint')}</p>
          {!canInsert && (
            <p className={css.quoteStatus} role="status">
              {t('quoteInvalidCharacters')}
            </p>
          )}
        </section>
      )}
      {canInsert && (
        <>
          <p className={css.quoteStatus} role="status">
            {t('quoteEstimatedTokens', { count: 4 + Math.ceil(formatQuoteText(draft).length / 4) })}
          </p>
          {truncatedNotice && (
            <p className={css.quoteStatus} role="status">
              {truncatedNotice}
            </p>
          )}
          {emptyNotice && (
            <p className={css.quoteStatus} role="status">
              {emptyNotice}
            </p>
          )}
          <blockquote className={css.quoteText}>
            {text || (annotation ? t('quoteAttachmentBadge') : source.title)}
          </blockquote>
        </>
      )}
      {!!selected.length && (
        <section className={css.quoteReview} aria-label={t('quoteReviewScope')}>
          <ul className={css.quoteReviewList}>
            {selected.map(({ provenance, label }) => (
              <li key={provenance.attachmentRef} className={css.quoteReviewRow}>
                <span className={css.quoteReviewTitle} title={label}>
                  {label}
                </span>
                <Tooltip
                  label={t('quoteReviewRemove', { title: label })}
                  side="bottom"
                  delayMs={500}
                  portal
                >
                  <IconButton
                    size="sm"
                    icon={<IconCloseOutlineRegular size={14} />}
                    aria-label={t('quoteReviewRemove', { title: label })}
                    onClick={() =>
                      setReview((items) =>
                        items.filter(
                          (item) => item.provenance.attachmentRef !== provenance.attachmentRef,
                        ),
                      )
                    }
                  />
                </Tooltip>
              </li>
            ))}
          </ul>
          {selected.length >= 2 && (
            <p className={css.quoteStatus}>
              {t('quoteEstimatedTokens', {
                count: 4 + Math.ceil(formatQuoteText(reviewDraft).length / 4),
              })}
            </p>
          )}
        </section>
      )}
      <div className={css.quoteActions}>
        <Button type="button" size="sm" variant="outline" onClick={onClose}>
          {t('cancel')}
        </Button>
        {addReview && canInsert && (
          <Button type="button" size="sm" variant="outline" onClick={addToReview}>
            {t('quoteReviewSelect')}
          </Button>
        )}
        {!documentOnly && !canInsert && (
          <Button
            type="submit"
            form={formId}
            size="sm"
            variant="primary"
            disabled={!valid || pending}
          >
            {t('quotePrepare')}
          </Button>
        )}
        {selected.length >= 2 && (
          <Button
            type="button"
            size="sm"
            onClick={() => {
              if (tabSignal.aborted) return
              if (
                !insertReaderQuote(inputActions, reviewDraft, {
                  label: t('quoteReviewScope'),
                  title: t('quoteReviewSources', { count: selected.length }),
                  body: selected.map(({ label }) => label).join('\n'),
                })
              ) {
                setError(t('quoteInsertFailed'))
                return
              }
              setReview(() => EMPTY_REVIEW_SOURCES)
              onClose()
            }}
          >
            {t('quoteReviewDraft')}
          </Button>
        )}
        {canInsert && (
          <Button type="button" size="sm" variant="primary" onClick={insert}>
            {t('quoteAddDraft')}
          </Button>
        )}
      </div>
    </MenuSurface>
  )
}
