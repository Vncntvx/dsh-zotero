import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import clsx from 'clsx'
import {
  Button,
  DisclosureRow,
  FileTypeIcon,
  IconClockOutlineRegular,
  IconFolderCloseMedium,
  IconListPenOutlineRegular,
  Tag,
  Tooltip,
  classifyFileType,
  fileExtension,
  relativeTime,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  ZoteroAttachmentRowView,
  ZoteroItemDetailView,
  ZoteroNoteRowView,
} from '../../contract.ts'
import { isPdfContentType } from '../../media-types.ts'
import type { PdfPageRegion } from '../../reader/evidence.ts'
import { itemTypeLabelOf } from '../components/inspector/item-type-labels.ts'
import { ClampedProse } from '../components/inspector/ClampedProse.tsx'
import { CopyableMetaRow, MetaRow } from '../components/inspector/MetaRow.tsx'
import { messageOf } from '../error-text.ts'
import type { ReaderTabFace } from './ReaderTab.tsx'
import { ReaderCitationCopy, type ReaderCitationOptions } from './ReaderCitationCopy.tsx'
import { ReaderNote, ReaderNoteMutation } from './ReaderNote.tsx'
import { ReaderBatchQuote } from './ReaderBatchQuote.tsx'
import { ReaderSiblingAnnotations } from './ReaderSiblingAnnotations.tsx'
import { emptyVisits, sameReadingLibrary, type ReadingVisits } from './reading-history.ts'
import inspector from '../components/inspector/inspector.module.css'
import css from './reader.module.css'

interface ReaderDetailsProps extends PropsLocale<'zoteroReader'> {
  readonly sessionId: string
  readonly documentRef: string
  readonly tabSignal: AbortSignal
  readonly details: ReaderTabFace['details']
  readonly readAnnotations?: ReaderTabFace['annotations']
  readonly readNote?: ReaderTabFace['readNote']
  readonly readNoteImage?: ReaderTabFace['readNoteImage']
  readonly visits?: ReadingVisits
  readonly writeNote?: ReaderTabFace['writeNote']
  readonly translate?: ReaderTabFace['translate']
  readonly citationCopy?: ReaderCitationOptions
  readonly canExport?: boolean
  readonly inputActions?: Pick<InputActions, 'insertQuote' | 'persistDraft'>
  readonly contextMenus?: ReaderTabFace['contextMenus']
  readonly resolve: ReaderTabFace['resolve']
  readonly switchingDisabled: boolean
  readonly onSwitch: (
    attachment: Pick<ZoteroAttachmentRowView, 'ref' | 'title'>,
    position?: PdfPageRegion,
  ) => void
}

function mergePage<T extends { readonly ref: string }>(
  previous: readonly T[] | undefined,
  page: readonly T[],
  offset: number,
): readonly T[] {
  if (!previous || offset === 0) return page
  return [...new Map([...previous, ...page].map((row) => [row.ref, row])).values()]
}

const AGO_LABELS = {
  minutes: 'agoMinutes',
  hours: 'agoHours',
  days: 'agoDays',
  months: 'agoMonths',
  years: 'agoYears',
} as const

export function ReaderDetails({
  t,
  sessionId,
  documentRef,
  tabSignal,
  details,
  readAnnotations,
  readNote,
  readNoteImage,
  visits = emptyVisits,
  writeNote,
  translate,
  citationCopy,
  canExport,
  inputActions,
  contextMenus,
  resolve,
  switchingDisabled,
  onSwitch,
}: ReaderDetailsProps) {
  const notePreviewId = useId()
  const [result, setResult] = useState<{
    item: ZoteroItemDetailView
    attachments: readonly ZoteroAttachmentRowView[]
    notes: readonly ZoteroNoteRowView[]
  }>()
  const [requestedOffset, setRequestedOffset] = useState(0)
  const [notesOffset, setNotesOffset] = useState<number>()
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState<string>()
  const [pending, setPending] = useState(true)
  const [switchError, setSwitchError] = useState<string>()
  const [switching, setSwitching] = useState(false)
  const [annotationAttachment, setAnnotationAttachment] = useState<string>()
  const [selectedNote, setSelectedNote] = useState<string>()
  const [creatingNote, setCreatingNote] = useState(false)
  const [noteStatus, setNoteStatus] = useState<string>()
  const [abstractStatus, setAbstractStatus] = useState<'abstractQuoteAdded' | 'quoteInsertFailed'>()
  const [recentOpen, setRecentOpen] = useState(false)
  const switchScope = useRef<AbortController | null>(null)
  useEffect(() => () => switchScope.current?.abort(), [])

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([tabSignal, controller.signal])
    setPending(true)
    setFailed(undefined)
    const request = {
      sessionId,
      ref: documentRef,
      offset: requestedOffset,
      ...(notesOffset === undefined ? {} : { notesOffset }),
    }
    void details(request, signal).then(
      (next) => {
        if (signal.aborted) return
        setResult((previous) => {
          const sameItem = previous?.item.ref === next.ref ? previous : undefined
          return {
            item: next,
            attachments: mergePage(
              sameItem?.attachments,
              next.attachments?.items ?? [],
              requestedOffset,
            ),
            notes: mergePage(sameItem?.notes, next.notes?.items ?? [], notesOffset ?? 0),
          }
        })
        setPending(false)
      },
      (cause: unknown) => {
        if (signal.aborted) return
        setFailed(messageOf(cause))
        setPending(false)
      },
    )
    return () => controller.abort()
  }, [attempt, details, documentRef, notesOffset, requestedOffset, sessionId, tabSignal])

  const recent = useSyncExternalStore(visits.subscribe, visits.getSnapshot).filter(
    (entry) =>
      entry.attachmentRef !== documentRef && sameReadingLibrary(entry.attachmentRef, documentRef),
  )
  const switchTo = async (
    attachment: Pick<ZoteroAttachmentRowView, 'ref' | 'title'>,
    position?: PdfPageRegion,
  ) => {
    if (switchingDisabled || switchScope.current || tabSignal.aborted) return
    const controller = new AbortController()
    switchScope.current = controller
    const signal = AbortSignal.any([tabSignal, controller.signal])
    setSwitching(true)
    setSwitchError(undefined)
    try {
      const file = await resolve(attachment.ref, signal)
      if (file.ref !== attachment.ref) throw new Error('Attachment identity changed')
      if (!signal.aborted) {
        if (position) onSwitch(attachment, position)
        else onSwitch(attachment)
      }
    } catch {
      if (!signal.aborted) setSwitchError(attachment.title)
    } finally {
      switchScope.current = null
      if (!signal.aborted) setSwitching(false)
    }
  }

  const item = result?.item
  const origin = [item?.venue || item?.publicationTitle, item?.date].filter(Boolean).join(' · ')
  // The inspector's eyebrow uses the item-type vocabulary the citation face
  // already carries; absent that face the head simply starts at the title.
  const typeLabel =
    item && citationCopy !== undefined
      ? itemTypeLabelOf(item.itemType, undefined, citationCopy.translate)
      : undefined
  const copyLabels = {
    copy: t('detailsCopy'),
    copied: t('detailsCopied'),
    open: t('detailsOpenLink'),
  }
  const creators = item?.creators
    .map(({ name, firstName, lastName }) => name || [firstName, lastName].filter(Boolean).join(' '))
    .filter(Boolean)
    .join(', ')
  const nextOffset = item?.attachments?.nextOffset
  const nextNotesOffset = item?.notes?.nextOffset
  const noteWriter = item?.noteWriteEnabled ? writeNote : undefined
  const quoteAbstract = () => {
    if (!item?.abstract || !inputActions || tabSignal.aborted) return
    const notice = item.abstractTruncated ? t('abstractQuoteTruncated') : undefined
    const body = [item.abstract, notice].filter(Boolean).join('\n\n')
    const draft = [t('abstractQuoteSource', { ref: item.ref }), body].join('\n\n')
    if (
      !inputActions.insertQuote(draft, { label: t('detailsAbstract'), title: item.title, body })
    ) {
      setAbstractStatus('quoteInsertFailed')
      return
    }
    inputActions.persistDraft()
    setAbstractStatus('abstractQuoteAdded')
  }
  const refreshNotes = () => {
    setRequestedOffset(0)
    setNotesOffset(undefined)
    setAttempt((current) => current + 1)
  }
  const closeCreate = (message?: string) => {
    if (message !== undefined) setNoteStatus(message)
    setCreatingNote(false)
    if (message !== undefined) refreshNotes()
    requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>('[data-note-create]')?.focus()
    })
  }
  const closeNote = (message?: string) => {
    const closed = selectedNote
    if (message !== undefined) setNoteStatus(message)
    setSelectedNote(undefined)
    if (message !== undefined) refreshNotes()
    requestAnimationFrame(() => {
      for (const button of document.querySelectorAll<HTMLButtonElement>('[data-note-open]')) {
        if (button.dataset.noteOpen === closed) {
          button.focus()
          return
        }
      }
      document.querySelector<HTMLButtonElement>('[data-note-create]')?.focus()
    })
  }
  if (selectedNote !== undefined && readNote) {
    return (
      <aside aria-label={t('detailsNotes')}>
        <ReaderNote
          key={selectedNote}
          t={t}
          refString={selectedNote}
          sessionId={sessionId}
          tabSignal={tabSignal}
          read={readNote}
          readImage={readNoteImage}
          write={noteWriter}
          translate={translate}
          onBack={() => closeNote()}
          onDeleted={(message) => closeNote(message)}
          onEdited={refreshNotes}
          inputActions={inputActions}
          contextMenus={contextMenus}
        />
      </aside>
    )
  }
  if (creatingNote && item && noteWriter) {
    return (
      <aside aria-label={t('detailsNotes')}>
        <ReaderNoteMutation
          t={t}
          action={{ operation: 'create', ref: item.ref, sessionId }}
          signal={tabSignal}
          write={noteWriter}
          onCancel={() => closeCreate()}
          onApplied={(message) => {
            closeCreate(message)
          }}
        />
      </aside>
    )
  }
  return (
    <aside aria-label={t('details')}>
      {pending && (
        <p className={css.status} role="status">
          {t('detailsLoading')}
        </p>
      )}
      {failed !== undefined && (
        <div>
          <p role="alert">{t('detailsFailed', { message: failed })}</p>
          <Button size="sm" onClick={() => setAttempt((current) => current + 1)}>
            {t('retry')}
          </Button>
        </div>
      )}
      {recent.length > 0 && (
        <DisclosureRow
          icon={<IconClockOutlineRegular size={14} />}
          title={t('recentReading')}
          open={recentOpen}
          expandable
          expandOnRowClick
          onToggle={() => setRecentOpen(!recentOpen)}
        >
          <ul className={css.annotationList}>
            {recent.map(({ attachmentRef, title, pageIndex, lastVisitedAt }) => {
              const age = relativeTime(lastVisitedAt, Date.now())
              return (
                <li key={attachmentRef} className={css.recentRow}>
                  <Button
                    size="sm"
                    disabled={switchingDisabled || switching}
                    onClick={() =>
                      void switchTo({ ref: attachmentRef, title: title || attachmentRef })
                    }
                  >
                    {title || attachmentRef}
                  </Button>
                  <span>
                    {t('recentPage', { page: pageIndex + 1 })} ·{' '}
                    <time
                      className={css.meta}
                      dateTime={new Date(lastVisitedAt).toISOString()}
                      title={new Date(lastVisitedAt).toLocaleString()}
                    >
                      {t(age.unit === 'now' ? 'agoNow' : AGO_LABELS[age.unit], { count: age.n })}
                    </time>
                  </span>
                </li>
              )
            })}
          </ul>
        </DisclosureRow>
      )}
      {switchError !== undefined && (
        <p role="alert">{t('attachmentSwitchFailed', { title: switchError })}</p>
      )}
      {item && (
        <>
          <header className={inspector.inspectorHead}>
            {typeLabel && (
              <p className={clsx(inspector.caption, inspector.inspectorEyebrow)}>{typeLabel}</p>
            )}
            <h3 className={inspector.inspectorTitle}>{item.title}</h3>
            {creators && <p className={inspector.inspectorCreators}>{creators}</p>}
            {origin && <p className={inspector.inspectorOrigin}>{origin}</p>}
            {(citationCopy || (inputActions && item.abstract)) && (
              <div className={inspector.inspectorActions}>
                {citationCopy && (
                  <ReaderCitationCopy
                    options={citationCopy}
                    item={item}
                    enabled={canExport}
                    tabSignal={tabSignal}
                  />
                )}
                {inputActions && item.abstract && (
                  <Button size="sm" variant="outline" onClick={quoteAbstract}>
                    {t('quoteAbstract')}
                  </Button>
                )}
              </div>
            )}
            {abstractStatus && (
              <p className={css.abstractStatus} role="status">
                {t(abstractStatus)}
              </p>
            )}
          </header>
          {item.abstract && (
            <section className={inspector.section} aria-label={t('detailsAbstract')}>
              <h4 className={inspector.sectionTitle}>{t('detailsAbstract')}</h4>
              <ClampedProse
                text={`${item.abstract}${item.abstractTruncated ? '…' : ''}`}
                labels={{
                  expand: t('detailsExpand'),
                  collapse: t('detailsCollapse'),
                  showMore: t('detailsShowMore'),
                  showLess: t('detailsShowLess'),
                }}
              />
            </section>
          )}
          {item.attachments && (
            <section
              className={inspector.section}
              aria-label={t('detailsAttachments', { count: item.attachments.total })}
            >
              <h4 className={inspector.sectionTitle}>
                {t('detailsAttachments', { count: item.attachments.total })}
              </h4>
              <ul className={inspector.childList}>
                {result.attachments.map((attachment) => {
                  const current = attachment.ref === documentRef
                  const pdf = isPdfContentType(attachment.contentType)
                  const extension = fileExtension(attachment.title).toUpperCase()
                  return (
                    <li key={attachment.ref}>
                      <div className={inspector.childRow}>
                        {pdf && !current ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className={css.attachmentTitle}
                            disabled={switchingDisabled || switching}
                            onClick={() => void switchTo(attachment)}
                          >
                            <FileTypeIcon
                              kind={pdf ? 'pdf' : classifyFileType(attachment.title)}
                              size={18}
                              className={inspector.childFileIcon}
                            />
                            <span
                              className={inspector.childTitle}
                              aria-current={current || undefined}
                            >
                              {attachment.title}
                            </span>
                          </Button>
                        ) : (
                          <div className={inspector.childInfo}>
                            <FileTypeIcon
                              kind={pdf ? 'pdf' : classifyFileType(attachment.title)}
                              size={18}
                              className={inspector.childFileIcon}
                            />
                            <span
                              className={inspector.childTitle}
                              aria-current={current || undefined}
                            >
                              {attachment.title}
                            </span>
                          </div>
                        )}
                        <span className={inspector.cardActions}>
                          {readAnnotations && pdf && (
                            <Tooltip portal side="bottom" label={t('annotations')}>
                              <Button
                                variant="ghost"
                                size="sm"
                                className={inspector.actionSeat}
                                icon={<IconListPenOutlineRegular size={12} />}
                                aria-label={t('siblingAnnotations', { title: attachment.title })}
                                aria-expanded={annotationAttachment === attachment.ref}
                                onClick={() =>
                                  setAnnotationAttachment((open) =>
                                    open === attachment.ref ? undefined : attachment.ref,
                                  )
                                }
                              />
                            </Tooltip>
                          )}
                          {current ? (
                            <Tag tone="neutral">{t('detailsCurrent')}</Tag>
                          ) : extension ? (
                            <span className={inspector.childKind}>{extension}</span>
                          ) : null}
                        </span>
                      </div>
                      {readAnnotations && annotationAttachment === attachment.ref && (
                        <ReaderSiblingAnnotations
                          t={t}
                          sessionId={sessionId}
                          attachmentRef={attachment.ref}
                          tabSignal={tabSignal}
                          read={readAnnotations}
                          disabled={switchingDisabled || switching}
                          onLocate={(position) => void switchTo(attachment, position)}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
              {nextOffset !== undefined && !failed && (
                <Button
                  size="sm"
                  variant="outline"
                  className={css.sectionAction}
                  disabled={pending}
                  onClick={() => setRequestedOffset(nextOffset)}
                >
                  {t('more')}
                </Button>
              )}
            </section>
          )}
          {(item.venue || item.date || item.doi || item.url || item.extra) && (
            <section className={inspector.section} aria-label={t('detailsInfo')}>
              <h4 className={inspector.sectionTitle}>{t('detailsInfo')}</h4>
              {(item.venue || item.date || item.doi || item.url || item.extra) && (
                <dl className={inspector.metaTable}>
                  {item.venue && <MetaRow label={t('detailsVenue')} value={item.venue} />}
                  {item.date && <MetaRow label={t('detailsDate')} value={item.date} />}
                  {item.doi && (
                    <CopyableMetaRow
                      label="DOI"
                      value={item.doi}
                      openUrl={
                        item.doi.startsWith('http://') || item.doi.startsWith('https://')
                          ? item.doi
                          : `https://doi.org/${encodeURI(item.doi.trim())}`
                      }
                      labels={copyLabels}
                    />
                  )}
                  {item.url && (
                    <CopyableMetaRow
                      label={t('detailsUrl')}
                      value={item.url}
                      openUrl={item.url}
                      labels={copyLabels}
                    />
                  )}
                  {item.extra && <MetaRow label={t('detailsExtra')} value={item.extra} />}
                </dl>
              )}
            </section>
          )}
          {item.collections.length > 0 && (
            <section className={inspector.section}>
              <h4 className={inspector.sectionTitle}>{t('detailsCollections')}</h4>
              <div className={inspector.chipRow}>
                {item.collections.map(({ name, ref }) => (
                  <Tag key={ref} tone="outline" className={inspector.chip}>
                    <IconFolderCloseMedium size={11} className={inspector.chipIcon} />
                    <span>{name ?? ref}</span>
                  </Tag>
                ))}
              </div>
            </section>
          )}
          {item.tags.length > 0 && (
            <section className={inspector.section}>
              <h4 className={inspector.sectionTitle}>{t('detailsTags')}</h4>
              <div className={inspector.chipRow}>
                {item.tags.map((tag) => (
                  <Tag key={tag} tone="outline" className={inspector.chip}>
                    <span>{tag}</span>
                  </Tag>
                ))}
              </div>
            </section>
          )}
          {(noteWriter || result.notes.length > 0 || nextNotesOffset !== undefined) && (
            <section className={inspector.section} aria-label={t('detailsNotes')}>
              <h4 className={inspector.sectionTitle}>{t('detailsNotes')}</h4>
              {noteStatus && <p role="status">{noteStatus}</p>}
              {noteWriter && (
                <Button
                  size="sm"
                  variant="outline"
                  className={css.sectionAction}
                  data-note-create
                  disabled={pending}
                  onClick={() => setCreatingNote(true)}
                >
                  {t('noteCreate')}
                </Button>
              )}
              {inputActions && result.notes.length > 0 && (
                <ReaderBatchQuote
                  t={t}
                  kind="note"
                  entries={result.notes}
                  itemRef={item.ref}
                  title={item.title}
                  tabSignal={tabSignal}
                  inputActions={inputActions}
                />
              )}
              <ul className={inspector.childList}>
                {result.notes.map((note) => {
                  const clamped = note.truncated || note.text.length > 180
                  const previewId = `${notePreviewId}-${note.ref}`
                  return (
                    <li key={note.ref} className={inspector.noteCard}>
                      <p
                        id={previewId}
                        className={clsx(inspector.noteText, clamped && inspector.cardClamped)}
                        title={note.text}
                      >
                        {note.text || t('noteEmpty')}
                      </p>
                      {readNote ? (
                        <div className={inspector.cardActions}>
                          <Button
                            size="sm"
                            className={inspector.actionSeat}
                            aria-describedby={previewId}
                            data-note-open={note.ref}
                            onClick={() => setSelectedNote(note.ref)}
                          >
                            {t('noteOpen')}
                          </Button>
                        </div>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
              {nextNotesOffset !== undefined && !failed && (
                <Button
                  size="sm"
                  variant="outline"
                  className={css.sectionAction}
                  disabled={pending}
                  onClick={() => setNotesOffset(nextNotesOffset)}
                >
                  {t('moreNotes')}
                </Button>
              )}
            </section>
          )}
        </>
      )}
    </aside>
  )
}
