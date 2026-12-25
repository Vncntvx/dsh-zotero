import { useEffect, useId, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  Button,
  FailureNotice,
  FileTypeIcon,
  IconEditOutlineRegular,
  IconFolderCloseMedium,
  IconListPenOutlineRegular,
  IconNewChatOutlineRegular,
  IconPlusOutlineRegular,
  Tag,
  useRetryNotice,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  ZoteroAttachmentRowView,
  ZoteroItemDetailView,
  ZoteroNoteRowView,
} from '../../contract.ts'
import { isPdfContentType } from '../../media-types.ts'
import { formatCreatorsList } from '../../creators.ts'
import { joinNonEmpty } from '../../sources/presenters.ts'
import { isLongNotePreview } from '../components/inspector/note-preview.ts'
import { mergeReaderPage } from './page-rows.ts'
import { itemTypeLabelOf } from '../components/inspector/item-type-labels.ts'
import { attachmentKindOf, fileTypeKindFor } from '../components/inspector/attachment-kind.ts'
import { attachmentTextFormat } from '../attachment-format.ts'
import { ClampedProse } from '../components/inspector/ClampedProse.tsx'
import { CopyableMetaRow, MetaRow } from '../components/inspector/MetaRow.tsx'
import { messageOf } from '../error-text.ts'
import { composeQuote, insertReaderQuote } from './compose-quote.ts'
import type { ReaderTabFace } from './reader-face.ts'
import { ReaderCitationCopy, type ReaderCitationOptions } from './ReaderCitationCopy.tsx'
import { ReaderNote, ReaderNoteMutation } from './ReaderNote.tsx'
import { useAttachmentSwitch, type AttachmentSwitchOptions } from './use-attachment-switch.ts'
import inspector from '../components/inspector/inspector.module.css'
import css from './reader.module.css'

interface ReaderDetailsProps extends PropsLocale<'zoteroReader'>, AttachmentSwitchOptions {
  readonly sessionId: SessionId
  readonly documentRef: string
  readonly details: ReaderTabFace['details']
  readonly drafts: ReaderTabFace['drafts']
  readonly readNote?: ReaderTabFace['readNote']
  readonly readNoteImage?: ReaderTabFace['readNoteImage']
  readonly rememberTitles?: (titles: ReadonlyMap<string, string>) => void
  readonly writeNote?: ReaderTabFace['writeNote']
  readonly translate?: ReaderTabFace['translate']
  readonly citationCopy?: ReaderCitationOptions
  readonly canExport?: boolean
  readonly inputActions?: Pick<InputActions, 'insertQuote' | 'persistDraft'>
  readonly contextMenus?: ReaderTabFace['contextMenus']
  readonly notify?: (text: string, tone?: 'success') => void
}

export function ReaderDetails({
  t,
  sessionId,
  documentRef,
  tabSignal,
  details,
  drafts,
  readNote,
  readNoteImage,
  rememberTitles,
  writeNote,
  translate,
  citationCopy,
  canExport,
  inputActions,
  contextMenus,
  notify,
  resolve,
  switchingDisabled,
  onSwitch,
}: ReaderDetailsProps) {
  const notePreviewId = useId()
  const detailsRoot = useRef<HTMLElement>(null)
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
  const [selectedNote, setSelectedNote] = useState<string>()
  /** Open the selected note in its editor. */
  const [editNote, setEditNote] = useState(false)
  const [expandedNotes, setExpandedNotes] = useState<ReadonlySet<string>>(() => new Set())
  const [creatingNote, setCreatingNote] = useState(false)

  const { switching, switchError, switchTo } = useAttachmentSwitch({
    tabSignal,
    resolve,
    switchingDisabled,
    onSwitch,
  })

  useEffect(() => {
    if (switchError !== undefined) notify?.(t('attachmentSwitchFailed', { title: switchError }))
  }, [notify, switchError, t])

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
        if (next.title !== '') rememberTitles?.(new Map([[documentRef, next.title]]))
        setResult((previous) => {
          const sameItem = previous?.item.ref === next.ref ? previous : undefined
          return {
            item: next,
            attachments: mergeReaderPage(
              sameItem?.attachments,
              next.attachments?.items ?? [],
              requestedOffset,
            ),
            notes: mergeReaderPage(sameItem?.notes, next.notes?.items ?? [], notesOffset ?? 0),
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
  }, [
    attempt,
    details,
    documentRef,
    notesOffset,
    requestedOffset,
    sessionId,
    tabSignal,
    rememberTitles,
  ])

  const retryNotice = useRetryNotice(
    failed === undefined ? undefined : t('detailsFailed', { message: failed }),
    pending,
    () => setAttempt((current) => current + 1),
  )
  const item = result?.item
  const origin = joinNonEmpty(item?.venue || item?.publicationTitle, item?.date)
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
  const creators = item && formatCreatorsList(item.creators)
  const nextOffset = item?.attachments?.nextOffset
  const nextNotesOffset = item?.notes?.nextOffset
  const noteWriter = item?.noteWriteEnabled ? writeNote : undefined
  const quoteAbstract = () => {
    if (!item?.abstract || !inputActions || tabSignal.aborted) return
    const notice = item.abstractTruncated ? t('abstractQuoteTruncated') : undefined
    const body = [item.abstract, notice].filter(Boolean).join('\n\n')
    const draft = composeQuote([t('abstractQuoteSource', { ref: item.ref }), body])
    if (
      !insertReaderQuote(inputActions, draft, {
        label: t('detailsAbstract'),
        title: item.title,
        body,
      })
    ) {
      notify?.(t('quoteInsertFailed'))
      return
    }
    notify?.(t('abstractQuoteAdded'), 'success')
  }
  const refreshNotes = () => {
    setRequestedOffset(0)
    setNotesOffset(undefined)
    setAttempt((current) => current + 1)
  }
  const closeCreate = (message?: string) => {
    if (message !== undefined) notify?.(message, 'success')
    setCreatingNote(false)
    if (message !== undefined) refreshNotes()
    requestAnimationFrame(() => {
      const root = detailsRoot.current
      if (root && !tabSignal.aborted && !root.closest('[hidden], [inert]'))
        root.querySelector<HTMLButtonElement>('[data-note-create]')?.focus()
    })
  }
  const closeNote = (message?: string) => {
    const closed = selectedNote
    if (message !== undefined) notify?.(message, 'success')
    setSelectedNote(undefined)
    setEditNote(false)
    if (message !== undefined) refreshNotes()
    requestAnimationFrame(() => {
      const root = detailsRoot.current
      if (!root || tabSignal.aborted || root.closest('[hidden], [inert]')) return
      for (const button of root.querySelectorAll<HTMLButtonElement>('[data-note-open]')) {
        if (button.dataset.noteOpen === closed) {
          button.focus()
          return
        }
      }
      root.querySelector<HTMLButtonElement>('[data-note-create]')?.focus()
    })
  }
  if (selectedNote !== undefined && readNote) {
    return (
      <aside ref={detailsRoot} aria-label={t('detailsNotes')}>
        <ReaderNote
          drafts={drafts}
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
          editOnOpen={editNote}
          inputActions={inputActions}
          contextMenus={contextMenus}
          notify={notify}
        />
      </aside>
    )
  }
  if (creatingNote && item && noteWriter) {
    return (
      <aside ref={detailsRoot} aria-label={t('detailsNotes')}>
        <ReaderNoteMutation
          drafts={drafts}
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
    <aside ref={detailsRoot} aria-label={t('details')}>
      {pending && retryNotice.message === undefined && (
        <p className={css.status} role="status">
          {t('detailsLoading')}
        </p>
      )}
      {retryNotice.message !== undefined && (
        <FailureNotice
          message={retryNotice.message}
          retryLabel={t('retry')}
          retryBusy={retryNotice.retryBusy}
          retryFailed={retryNotice.retryFailed}
          onRetry={retryNotice.onRetry}
        />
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
                  // Only PDFs and supported text formats get a reader switch action.
                  const readable =
                    isPdfContentType(attachment.contentType) ||
                    attachmentTextFormat(attachment.contentType, attachment.title) !== undefined
                  const row = (
                    <>
                      <div className={inspector.childInfo}>
                        <FileTypeIcon
                          kind={fileTypeKindFor(attachment.contentType, attachment.title)}
                          size={18}
                          className={inspector.childFileIcon}
                        />
                        <span className={inspector.childTitle} aria-current={current || undefined}>
                          {attachment.title}
                        </span>
                      </div>
                      {current ? (
                        <Tag tone="neutral">{t('detailsCurrent')}</Tag>
                      ) : (
                        <span className={inspector.childKind}>
                          {attachmentKindOf(attachment.contentType, attachment.title)}
                        </span>
                      )}
                    </>
                  )
                  return (
                    <li
                      key={attachment.ref}
                      className={readable && !current ? inspector.childFrame : undefined}
                    >
                      {readable && !current ? (
                        <span className={inspector.childRowSeat}>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={switchingDisabled || switching}
                            aria-label={attachment.title}
                            onClick={() => void switchTo(attachment)}
                          >
                            {row}
                          </Button>
                        </span>
                      ) : (
                        <div className={inspector.childRow}>{row}</div>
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
              <dl className={inspector.metaTable}>
                {item.venue && <MetaRow label={t('detailsVenue')} value={item.venue} />}
                {item.date && <MetaRow label={t('detailsDate')} value={item.date} />}
                {item.doi && (
                  <CopyableMetaRow
                    label={t('detailsDoi')}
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
              {noteWriter && (
                <Button
                  size="sm"
                  variant="outline"
                  className={css.sectionAction}
                  icon={<IconPlusOutlineRegular size={12} />}
                  data-note-create
                  disabled={pending}
                  onClick={() => setCreatingNote(true)}
                >
                  {t('noteCreate')}
                </Button>
              )}
              <ul className={inspector.childList}>
                {result.notes.map((note, position) => {
                  const long = isLongNotePreview(note)
                  const expanded = expandedNotes.has(note.ref)
                  const previewId = `${notePreviewId}-${note.ref}`
                  return (
                    <li key={note.ref} className={inspector.noteCard}>
                      <span className={inspector.noteIndex}>#{position + 1}</span>
                      <p
                        id={previewId}
                        className={clsx(
                          inspector.noteText,
                          long && !expanded && inspector.cardClamped,
                        )}
                        title={note.text}
                      >
                        {note.text || t('noteEmpty')}
                      </p>
                      {(readNote || long || noteWriter !== undefined || inputActions) && (
                        <div className={inspector.noteActions}>
                          {long && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-expanded={expanded}
                              aria-controls={previewId}
                              onClick={() =>
                                setExpandedNotes((current) => {
                                  const next = new Set(current)
                                  if (next.has(note.ref)) next.delete(note.ref)
                                  else next.add(note.ref)
                                  return next
                                })
                              }
                            >
                              {t(expanded ? 'noteCollapse' : 'noteExpand')}
                            </Button>
                          )}
                          {readNote && (
                            <Button
                              size="sm"
                              variant="outline"
                              className={inspector.actionSeat}
                              icon={<IconListPenOutlineRegular size={12} />}
                              aria-describedby={previewId}
                              data-note-open={note.ref}
                              onClick={() => {
                                setEditNote(false)
                                setSelectedNote(note.ref)
                              }}
                            >
                              {t('noteOpen')}
                            </Button>
                          )}
                          {noteWriter !== undefined && !note.truncated && (
                            <Button
                              size="sm"
                              variant="outline"
                              className={inspector.actionSeat}
                              icon={<IconEditOutlineRegular size={12} />}
                              aria-describedby={previewId}
                              onClick={() => {
                                setEditNote(true)
                                setSelectedNote(note.ref)
                              }}
                            >
                              {t('noteEdit')}
                            </Button>
                          )}
                          {inputActions && (
                            <Button
                              size="sm"
                              variant="outline"
                              className={inspector.actionSeat}
                              icon={<IconNewChatOutlineRegular size={12} />}
                              onClick={() =>
                                inputActions.insertQuote(note.text.replace(/\r\n?/gu, '\n'))
                              }
                            >
                              {t('quote')}
                            </Button>
                          )}
                        </div>
                      )}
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
