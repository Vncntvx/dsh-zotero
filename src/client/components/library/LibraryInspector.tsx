import { useLibraryPreferences, useLibraryScroll } from '../../library-preferences.tsx'
import type { LibrarySection } from '../../../library-preferences.ts'
/**
 * The library panel's inspector for the selected row: an eyebrow, title,
 * creators, origin, and journal metrics above the action row (read, copy,
 * ask, add-to-chat), followed by the abstract, attachments, info table,
 * collection/tag chips, notes, and annotations. Chat actions ride the
 * session-scope input face. With `userWriteEnabled`, the inspector updates
 * collection membership, removes tags, and restores trashed items through
 * owner-authorized endpoints.
 */

import { memo, useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { answerLanguageOf, type AnswerLanguageSource } from '../../answer-language.ts'
import { attachmentTextFormat } from '../../attachment-format.ts'
import type { ReactNode } from 'react'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  Button,
  FailureNotice,
  useRetryNotice,
  FileTypeIcon,
  IconChevronDownOutlineRegular,
  IconCloseOutlineRegular,
  IconCopyOutlineRegular,
  IconFolderCloseMedium,
  IconInspectOutlineMedium,
  IconLinkOutlineRegular,
  IconListPenOutlineRegular,
  IconNewChatOutlineRegular,
  IconPlusOutlineRegular,
  Tag,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type {
  ZoteroAnnotationRowView,
  ZoteroAttachmentLocationView,
  ZoteroAttachmentRowView,
  ZoteroChildListingKind,
  ZoteroLibraryWriteResultView,
  ZoteroNoteRowView,
  ZoteroLibraryWriteItemTagsRequestView,
  ZoteroLibraryWriteItemCollectionsRequestView,
} from '../../../contract.ts'
import { artifactIdOf } from '../../../contract.ts'
import { parseRefIdentity, pdfUrlOf, selectUrlOf } from '../../actions/open-zotero.ts'
import { webUrlOf } from '../../actions/web-url.ts'
import type { ParsedArtifactProbe } from '../../parsed-documents.ts'
import { formatCreatorsList } from '../../../creators.ts'
import { joinNonEmpty } from '../../../sources/presenters.ts'
import { isLongNotePreview } from '../inspector/note-preview.ts'
import { isPdfContentType } from '../../../media-types.ts'
import { isObjectKey } from '../../../json.ts'
import { IconButton } from '../IconButton.tsx'
import { CopyButton } from '../CopyButton.tsx'
import { ResponsiveActionButton } from '../ResponsiveActionButton.tsx'
import { CommentIcon } from '../CommentIcon.tsx'
import { CitationActions, itemInfoTextOf } from '../inspector/CitationActions.tsx'
import { attachmentKindOf, fileTypeKindFor } from '../inspector/attachment-kind.ts'
import { ClampedProse } from '../inspector/ClampedProse.tsx'
import { CopyableMetaRow, MetaRow, type CopyableMetaRowLabels } from '../inspector/MetaRow.tsx'
import { ListingPager } from './ListingPager.tsx'
import { PdfActions } from './PdfActions.tsx'
import { PdfPickerDialog } from '../PdfPickerDialog.tsx'
import { pdfAttachmentsOf, type LibraryItemState } from './library-model.ts'
import { itemTypeLabelOf, type ItemTypeLocalizedNames } from '../inspector/item-type-labels.ts'
import type { ChildKind, ChildLoadState, LibraryExportItem } from './library-feed-types.ts'
import noticeCss from '../notice.module.css'
import actionCss from '../IconButton.module.css'
import tipCss from '../tip.module.css'
import css from './library.module.css'
import inspector from '../inspector/inspector.module.css'
import { laneTextOf } from './library-errors.ts'
import { JournalMetricBadges, journalMetricIssueRow } from './JournalMetrics.tsx'
import type { useJournalMetrics } from './useJournalMetrics.ts'
import { LibraryRestoreActionLoader } from './LibraryWriteUiLoader.tsx'

interface ParsedArtifactFace extends ParsedArtifactProbe {
  /** Opens a committed artifact as its own right-sidebar tab, named by the item. */
  readonly open: (attachment: ZoteroAttachmentRowView, title: string, itemRef: string) => void
}

type OpenNote = (ref: string, title: string, signal: AbortSignal) => Promise<boolean>
type WriteReceiptIdentity = Pick<
  ZoteroLibraryWriteResultView,
  'operation' | 'ref' | 'key' | 'serverId'
>

function writeReceiptSummary(
  t: TranslateNS<'zotero'>,
  targetRef: string,
  receipt: WriteReceiptIdentity,
  operation: string,
): string {
  return t('libraryWriteReceiptSummary', {
    operation: receipt.operation ?? operation,
    target: targetRef,
    ref: receipt.ref ?? '—',
    key: receipt.key ?? '—',
    serverId: receipt.serverId ?? '—',
  })
}

interface LibraryInspectorProps {
  readonly t: TranslateNS<'zotero'>
  readonly sessionId?: string
  readonly inspector: LibraryItemState | undefined
  readonly retry: () => void
  readonly refreshWrittenItem?: (ref: string) => void
  readonly awaitingReadback?: boolean
  readonly pageChild: (kind: ZoteroChildListingKind, offset: number) => void
  readonly childStates: Partial<Record<ChildKind, ChildLoadState>>
  readonly retryChild: (kind: ChildKind) => void
  /** The session's input face; present on this session-scope placement. */
  readonly inputActions: InputActions | undefined
  /** The client locale service; the ask prompt names the active language from it. */
  readonly locale: AnswerLanguageSource
  /** Opens a local file in the right sidebar reader; undefined when no session can anchor it. */
  readonly openFile: ((path: string) => void) | undefined
  readonly openAttachment?: (location: ZoteroAttachmentLocationView) => Promise<void>
  readonly resolveAttachment:
    ((ref: string) => Promise<RemoteResult<ZoteroAttachmentLocationView>>) | undefined
  /** Host-backed protocol launcher from the shared client face. */
  readonly openProtocol?: (url: string) => Promise<boolean>
  /** The panel's export face; the citation-copy controls stay wire-disabled without it. */
  readonly readPdf?: (ref: string) => Promise<void>
  readonly openNote?: OpenNote
  readonly restoreItem?: (
    request: import('../../../contract.ts').ZoteroLibraryRestoreRequestView,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  readonly writeItemTags?: (
    request: ZoteroLibraryWriteItemTagsRequestView,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  readonly writeItemCollections?: (
    request: ZoteroLibraryWriteItemCollectionsRequestView,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  readonly collectionTarget?: { ref: string; name: string }
  readonly allowWrites?: boolean
  readonly trashSelection?: boolean
  readonly userWriteEnabled?: boolean
  readonly parsePdf?: (attachment: ZoteroAttachmentRowView) => void
  /** Read-only access to a PDF's parsed result; absent when enrichment is off. */
  readonly parsedArtifact?: ParsedArtifactFace
  readonly exportItem?: LibraryExportItem
  /** Zotero's own localized item-type names, for types the plugin table lacks. */
  readonly localizedItemTypes?: ItemTypeLocalizedNames
  readonly journalMetrics?: ReturnType<typeof useJournalMetrics>
}

const DSH_SUPPORTED_MIMES = [
  'application/pdf',
  'text/',
  'image/',
  'application/json',
  'application/xml',
]

const DSH_SUPPORTED_EXTS = new Set([
  'pdf',
  'json',
  'xml',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'svg',
  'webp',
])

function isDshSupportedAttachment(contentType: string, title: string): boolean {
  if (attachmentTextFormat(contentType, title)) return true
  if (DSH_SUPPORTED_MIMES.some((mime) => contentType.startsWith(mime))) return true
  const ext = title.split('.').pop()?.toLowerCase()
  return ext !== undefined && DSH_SUPPORTED_EXTS.has(ext)
}

function AttachmentItem({
  t,
  attachment,
  openFile,
  openAttachment,
  resolveAttachment,
  openProtocol,
  readPdf,
}: {
  readonly t: TranslateNS<'zotero'>
  readonly attachment: ZoteroAttachmentRowView
  readonly openFile: ((path: string) => void) | undefined
  readonly openAttachment?: (location: ZoteroAttachmentLocationView) => Promise<void>
  readonly resolveAttachment:
    ((ref: string) => Promise<RemoteResult<ZoteroAttachmentLocationView>>) | undefined
  readonly openProtocol?: (url: string) => Promise<boolean>
  readonly readPdf?: (ref: string) => Promise<void>
}) {
  const [resolving, setResolving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const supported = isDshSupportedAttachment(attachment.contentType, attachment.title)
  const canOpen = supported && resolveAttachment !== undefined

  const handleOpen = async () => {
    if (!canOpen || resolving) return
    setError(null)
    setResolving(true)
    try {
      if (isPdfContentType(attachment.contentType) && readPdf) {
        await readPdf(attachment.ref)
        return
      }
      const resolver = resolveAttachment
      if (!resolver) return
      const res = await resolver(attachment.ref)
      if (res.ok) {
        if (res.value.kind === 'file' && res.value.path) {
          if (openAttachment) await openAttachment(res.value)
          else if (openFile) openFile(res.value.path)
        } else if (res.value.kind === 'url' && res.value.url) {
          const webUrl = webUrlOf(res.value.url)
          if (webUrl === undefined) throw new Error(t('readErrorUrlBlocked'))
          window.open(webUrl, '_blank', 'noopener,noreferrer')
        }
      } else {
        setError(res.error.message)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setResolving(false)
    }
  }

  const content = (
    <>
      <div className={inspector.childInfo}>
        <FileTypeIcon
          kind={fileTypeKindFor(attachment.contentType, attachment.title)}
          size={18}
          className={inspector.childFileIcon}
        />
        <span className={inspector.childTitle}>
          {resolving ? `${attachment.title} (${t('libraryLoading')})` : attachment.title}
        </span>
      </div>
      {/* A failed resolution replaces the kind label in the same trailing slot,
          so the row keeps its height and the reason stays visible without hover. */}
      <span
        className={clsx(inspector.childKind, error !== null && css.childKindError)}
        role={error !== null ? 'status' : undefined}
      >
        {error ?? attachmentKindOf(attachment.contentType, attachment.title)}
      </span>
    </>
  )

  return (
    <li className={canOpen ? inspector.childFrame : undefined}>
      {canOpen ? (
        <Tooltip
          label={error ?? (supported ? t('readPdfInSidebar') : attachment.title)}
          side="bottom"
          delayMs={500}
          portal
        >
          <span className={inspector.childRowSeat}>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleOpen}
              disabled={resolving}
              aria-label={attachment.title}
            >
              {content}
            </Button>
          </span>
        </Tooltip>
      ) : (
        <div className={inspector.childRow}>{content}</div>
      )}
    </li>
  )
}

function OpenNoteButton({
  t,
  noteRef,
  title,
  open,
}: {
  readonly t: TranslateNS<'zotero'>
  readonly noteRef: string
  readonly title: string
  readonly open: OpenNote
}) {
  const request = useRef<AbortController | null>(null)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => () => request.current?.abort(), [noteRef])
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className={inspector.actionSeat}
        icon={<IconListPenOutlineRegular size={12} />}
        aria-label={t('libraryOpenNoteReader')}
        disabled={pending}
        onClick={async () => {
          if (request.current) return
          const controller = new AbortController()
          request.current = controller
          setPending(true)
          setFailed(false)
          try {
            const opened = await open(noteRef, title, controller.signal)
            if (!controller.signal.aborted) setFailed(!opened)
          } catch {
            if (!controller.signal.aborted) setFailed(true)
          } finally {
            if (request.current === controller) request.current = null
            if (!controller.signal.aborted) setPending(false)
          }
        }}
      >
        {t('libraryOpenNoteShort')}
      </Button>
      {failed && <span role="alert">{t('libraryOpenNoteReaderFailed')}</span>}
    </>
  )
}

function NoteItem({
  t,
  note,
  index,
  openNote,
  inputActions,
}: {
  readonly t: TranslateNS<'zotero'>
  readonly note: ZoteroNoteRowView
  /** 1-based position across the whole note list, not just this page. */
  readonly index: number
  readonly openNote?: OpenNote
  readonly inputActions: InputActions | undefined
}) {
  const [expanded, setExpanded] = useState(false)
  const isLong = isLongNotePreview(note)

  const handleInsert = () => {
    if (!inputActions) return
    inputActions.insertQuote(note.text.replace(/\r\n?/gu, '\n'))
  }

  return (
    <li className={inspector.noteCard}>
      <span className={inspector.noteIndex}>#{index}</span>
      <div className={clsx(inspector.noteText, isLong && !expanded && inspector.cardClamped)}>
        {note.text}
      </div>
      {note.truncated && !expanded && (
        <span className={css.truncatedHint}>{t('libraryAbstractTruncated')}</span>
      )}
      <div className={inspector.noteActions}>
        {isLong && (
          <Button
            variant="ghost"
            size="sm"
            className={css.toggleSeat}
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            <span>{expanded ? t('libraryCollapse') : t('libraryExpand')}</span>
            <IconChevronDownOutlineRegular
              size={12}
              className={clsx(inspector.toggleChevron, expanded && inspector.toggleChevronOpen)}
            />
          </Button>
        )}
        {openNote && (
          <OpenNoteButton t={t} noteRef={note.ref} title={t('libraryMetaNote')} open={openNote} />
        )}
        <CopyButton
          value={note.text}
          label={t('copy')}
          copiedLabel={t('copied')}
          className={inspector.actionSeat}
          icon={<IconCopyOutlineRegular size={11} />}
          title={t('libraryCopyNote')}
        />
        {inputActions !== undefined && (
          <Button
            variant="outline"
            size="sm"
            className={inspector.actionSeat}
            icon={<IconNewChatOutlineRegular size={11} />}
            onClick={handleInsert}
            aria-label={t('libraryInsertNote')}
          >
            {t('libraryAddToChat')}
          </Button>
        )}
      </div>
    </li>
  )
}

function AnnotationItem({
  t,
  annotation,
  inputActions,
  targetAttachmentRef,
  openProtocol,
}: {
  readonly t: TranslateNS<'zotero'>
  readonly annotation: ZoteroAnnotationRowView
  readonly inputActions: InputActions | undefined
  readonly targetAttachmentRef?: string
  readonly openProtocol?: (url: string) => Promise<boolean>
}) {
  const [expanded, setExpanded] = useState(false)
  const isLong = annotation.text.length > 180 || annotation.text.split('\n').length > 4

  const handleInsert = () => {
    if (!inputActions) return
    const pageInfo = annotation.pageLabel
      ? t('annotationPageSuffix', { page: annotation.pageLabel })
      : ''
    const quote = `"${annotation.text}"${pageInfo}`
    inputActions.insertQuote(quote)
  }

  const identity = parseRefIdentity(annotation.ref)
  const annotationKey =
    identity &&
    (identity.kind === 'annotation' || identity.kind === 'item') &&
    isObjectKey(identity.key)
      ? identity.key
      : undefined
  const annotationUrl =
    targetAttachmentRef && annotationKey
      ? pdfUrlOf(targetAttachmentRef, { annotation: annotationKey })
      : null

  return (
    <li className={clsx(css.annotationCard, actionCss.annotationActionContainer)}>
      <div className={css.annotationHeader}>
        {annotation.pageLabel !== undefined && (
          <Tag tone="neutral">
            {t('libraryAnnotationPageBadge', { page: annotation.pageLabel })}
          </Tag>
        )}
        <div className={css.annotationActions}>
          {annotationUrl !== null && (
            <ResponsiveActionButton
              variant="outline"
              size="sm"
              icon={<IconLinkOutlineRegular size={11} />}
              label={t('openInZotero')}
              onClick={() => {
                if (openProtocol !== undefined) void openProtocol(annotationUrl)
              }}
            />
          )}
          <CopyButton
            value={annotation.text}
            label={t('copy')}
            copiedLabel={t('copied')}
            icon={<IconCopyOutlineRegular size={11} />}
            title={t('libraryCopyQuote')}
            responsive
          />
          {inputActions !== undefined && (
            <ResponsiveActionButton
              variant="outline"
              size="sm"
              icon={<IconNewChatOutlineRegular size={11} />}
              label={t('libraryInsertQuote')}
              onClick={handleInsert}
            />
          )}
        </div>
      </div>

      {annotation.text !== '' && (
        <blockquote
          className={clsx(css.annotationQuote, isLong && !expanded && inspector.cardClamped)}
        >
          {annotation.text}
        </blockquote>
      )}

      {isLong && (
        <Button
          variant="ghost"
          size="sm"
          className={css.toggleSeat}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <span>{expanded ? t('libraryCollapse') : t('libraryExpand')}</span>
          <IconChevronDownOutlineRegular
            size={12}
            className={clsx(inspector.toggleChevron, expanded && inspector.toggleChevronOpen)}
          />
        </Button>
      )}

      {annotation.comment !== undefined && annotation.comment !== '' && (
        <div className={css.annotationComment}>
          <CommentIcon size={14} className={css.commentIcon} />
          <p className={css.commentText}>{annotation.comment}</p>
        </div>
      )}
    </li>
  )
}

export const LibraryInspector = memo(LibraryInspectorBody)

function LibraryInspectorBody({
  t,
  sessionId,
  inspector: selection,
  inputActions,
  locale,
  openFile,
  openAttachment,
  resolveAttachment,
  openProtocol,
  retry,
  pageChild,
  childStates,
  retryChild,
  exportItem,
  readPdf,
  openNote,
  restoreItem,
  refreshWrittenItem,
  awaitingReadback,
  writeItemTags,
  writeItemCollections,
  collectionTarget,
  allowWrites,
  trashSelection,
  userWriteEnabled,
  parsePdf,
  parsedArtifact,
  localizedItemTypes,
  journalMetrics,
}: LibraryInspectorProps) {
  // The abstract's expand state resets with the selection: the section
  // remounts through the inspector's key when another row is picked.
  const scroll = useLibraryScroll(
    `inspector:${selection?.phase === 'ready' ? selection.detail.ref : ''}`,
    selection?.phase === 'ready',
  )
  const preferences = useLibraryPreferences()
  // Use the shared list-density preference for detail spacing.
  const compact = preferences.preferences?.listDensity === 'compact'
  const [insertError, setInsertError] = useState<string>()
  const [askPicking, setAskPicking] = useState(false)
  const [askBusy, setAskBusy] = useState(false)
  const [askError, setAskError] = useState<string>()
  const [writeNotice, setWriteNotice] = useState<{ kind: 'status' | 'alert'; text: string }>()
  const [tagSaving, setTagSaving] = useState(false)
  const [listCommitUnknown, setListCommitUnknown] = useState<
    | {
        kind: 'tags' | 'collections'
        targetRef: string
        version: number
        add: string[]
        remove: string[]
        receipt: WriteReceiptIdentity
      }
    | undefined
  >()
  const askAbort = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      askAbort.current?.abort()
    },
    [],
  )
  useEffect(() => {
    if (
      selection?.phase !== 'ready' ||
      listCommitUnknown?.targetRef !== selection.detail.ref ||
      selection.detail.version === undefined ||
      selection.detail.version <= listCommitUnknown.version
    )
      return
    const current = new Set(
      listCommitUnknown.kind === 'tags'
        ? selection.detail.tags
        : selection.detail.collections.map(({ ref }) => ref),
    )
    if (
      listCommitUnknown.add.every((value) => current.has(value)) &&
      listCommitUnknown.remove.every((value) => !current.has(value))
    ) {
      setListCommitUnknown(undefined)
      setWriteNotice({ kind: 'status', text: t('libraryWriteVerified') })
    } else {
      setWriteNotice({ kind: 'alert', text: t('libraryWriteNeedsReview') })
    }
  }, [selection, listCommitUnknown, t])
  const retryNotice = useRetryNotice(
    selection?.phase === 'error' ? laneTextOf(selection.message, t) : undefined,
    selection?.phase === 'loading',
    retry,
  )
  if (selection === undefined) {
    return (
      <aside className={css.inspector} aria-label={t('libraryInspector')} {...scroll}>
        <div className={css.inspectorEmpty}>
          <div className={css.emptyStateWrapper}>
            <IconInspectOutlineMedium className={css.emptyStateIcon} />
            <p className={css.emptyStateTitle}>{t('libraryNoSelection')}</p>
          </div>
        </div>
      </aside>
    )
  }
  if (selection.phase !== 'ready') {
    return (
      <aside className={css.inspector} aria-label={t('libraryInspector')} {...scroll}>
        {retryNotice.message !== undefined ? (
          <FailureNotice
            message={retryNotice.message}
            retryLabel={t('libraryRetry')}
            retryAriaLabel={`${t('libraryInspector')}: ${t('libraryRetry')}`}
            retryBusy={retryNotice.retryBusy}
            retryFailed={retryNotice.retryFailed}
            onRetry={retryNotice.onRetry}
          />
        ) : (
          <p className={inspector.listNote} role="status">
            {t('libraryLoading')}
          </p>
        )}
      </aside>
    )
  }
  const detail = selection.detail
  const refreshAfterWrite = () => {
    if (refreshWrittenItem) refreshWrittenItem(detail.ref)
    else retry()
  }
  const listCommitUnverified = listCommitUnknown?.targetRef === detail.ref
  const identity = parseRefIdentity(detail.ref)
  const canRestore = userWriteEnabled === true && trashSelection === true && !!restoreItem
  const canEditTags =
    writeItemTags !== undefined &&
    !trashSelection &&
    allowWrites !== false &&
    userWriteEnabled === true &&
    detail.version !== undefined &&
    detail.itemType !== 'note' &&
    identity?.libraryType === 'user' &&
    identity.libraryId === '0'
  const canEditCollections =
    writeItemCollections !== undefined &&
    !trashSelection &&
    allowWrites !== false &&
    userWriteEnabled === true &&
    detail.version !== undefined &&
    detail.itemType !== 'note' &&
    identity?.libraryType === 'user' &&
    identity.libraryId === '0'
  const removeTag = async (tag: string) => {
    if (!canEditTags || tagSaving || awaitingReadback || listCommitUnverified) return
    setTagSaving(true)
    setWriteNotice(undefined)
    try {
      const result = await writeItemTags!({
        ref: detail.ref,
        expectedVersion: detail.version!,
        remove: [tag],
      })
      if (!result.ok) setWriteNotice({ kind: 'alert', text: result.error.message })
      else if (result.value.kind === 'applied') {
        setWriteNotice({ kind: 'status', text: result.value.message })
        refreshAfterWrite()
      } else {
        if (result.value.kind === 'committed-unverified')
          setListCommitUnknown({
            kind: 'tags',
            targetRef: detail.ref,
            version: detail.version ?? -1,
            add: [],
            remove: [tag],
            receipt: result.value,
          })
        setWriteNotice({
          kind: result.value.kind === 'committed-unverified' ? 'alert' : 'status',
          text: result.value.message,
        })
        if (result.value.kind === 'committed-unverified' || result.value.kind === 'partial')
          refreshAfterWrite()
      }
    } catch (error) {
      setWriteNotice({
        kind: 'alert',
        text: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setTagSaving(false)
    }
  }
  const saveCollectionChange = async (change: { add?: string[]; remove?: string[] }) => {
    if (!canEditCollections || tagSaving || awaitingReadback || listCommitUnverified) return
    setTagSaving(true)
    setWriteNotice(undefined)
    try {
      const result = await writeItemCollections!({
        ref: detail.ref,
        expectedVersion: detail.version!,
        ...change,
      })
      if (!result.ok) setWriteNotice({ kind: 'alert', text: result.error.message })
      else if (result.value.kind === 'applied') {
        setWriteNotice({ kind: 'status', text: result.value.message })
        refreshAfterWrite()
      } else {
        if (result.value.kind === 'committed-unverified')
          setListCommitUnknown({
            kind: 'collections',
            targetRef: detail.ref,
            version: detail.version ?? -1,
            add: change.add ?? [],
            remove: change.remove ?? [],
            receipt: result.value,
          })
        setWriteNotice({
          kind: result.value.kind === 'committed-unverified' ? 'alert' : 'status',
          text: result.value.message,
        })
        if (result.value.kind === 'committed-unverified' || result.value.kind === 'partial')
          refreshAfterWrite()
      }
    } catch (error) {
      setWriteNotice({
        kind: 'alert',
        text: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setTagSaving(false)
    }
  }
  const metricFields = preferences.preferences?.journalMetricDetailFields
  const journalResult =
    journalMetrics &&
    detail.itemType === 'journalArticle' &&
    detail.publicationTitle &&
    metricFields?.length
      ? journalMetrics.forJournal(detail.publicationTitle)
      : undefined
  const journalIssue =
    journalResult && journalMetrics
      ? journalMetricIssueRow({
          t,
          result: journalResult,
          retry: journalMetrics.retry,
          retrying: journalMetrics.retrying,
          Row: MetaRow,
        })
      : null
  const creators = formatCreatorsList(detail.creators)
  const origin = joinNonEmpty(detail.venue || detail.publicationTitle, detail.date)
  const copyLabels: CopyableMetaRowLabels = {
    copy: t('copy'),
    copied: t('copied'),
    open: t('openInZotero'),
  }
  const pdfs = pdfAttachmentsOf(detail)
  const openUrl = selectUrlOf(detail.ref)
  const parseFace =
    parsePdf === undefined
      ? undefined
      : {
          sessionId: parsedArtifact?.sessionId ?? '',
          ...(parsedArtifact?.read !== undefined ? { read: parsedArtifact.read } : {}),
          ...(parsedArtifact?.revision !== undefined ? { revision: parsedArtifact.revision } : {}),
          ...(parsedArtifact?.documents !== undefined
            ? { documents: parsedArtifact.documents }
            : {}),
          onParse: parsePdf,
          ...(parsedArtifact !== undefined
            ? {
                onOpenParsed: (attachment: ZoteroAttachmentRowView) =>
                  parsedArtifact.open(attachment, detail.title, detail.ref),
              }
            : {}),
        }
  const askPrompt = t('libraryAskPrompt', { title: detail.title, ref: detail.ref })
  const refSourceOf = (attachment: ZoteroAttachmentRowView) =>
    JSON.stringify({ kind: 'ref', ref: attachment.ref })
  /**
   * Resolves the committed artifact id for an attachment when available,
   * falling back to the attachment ref on misses or errors.
   */
  const askSourceOf = async (
    attachment: ZoteroAttachmentRowView,
    signal: AbortSignal,
  ): Promise<string> => {
    const face = parsedArtifact
    if (face?.read === undefined || face.sessionId === '') return refSourceOf(attachment)
    try {
      const result = await face.read(
        {
          sessionId: face.sessionId,
          op: 'meta',
          target: { kind: 'attachment', ref: attachment.ref },
        },
        signal,
      )
      if (!result.ok || result.value.kind !== 'meta') return refSourceOf(attachment)
      const artifactId = artifactIdOf(result.value.artifactId)
      return artifactId === undefined
        ? refSourceOf(attachment)
        : JSON.stringify({ kind: 'artifactId', artifactId })
    } catch {
      return refSourceOf(attachment)
    }
  }
  const insertAsk = (attachment: ZoteroAttachmentRowView | undefined, source: string): boolean => {
    if (inputActions === undefined) return false
    // A PDF attachment turns the ask into a read request; a record without a
    // PDF keeps the metadata-only ask, addressed by the item ref. The
    // instruction opens the card, the facts follow, and the ref the model reads
    // through sits last.
    const instruction =
      attachment === undefined
        ? askPrompt
        : t('libraryAskFulltextPrompt', {
            title: detail.title,
            source,
            language: answerLanguageOf(locale.getSnapshot().active),
          })
    const information = [instruction, itemInfoTextOf(detail), attachment?.ref ?? detail.ref]
    if (preferences.preferences?.chatInsertContent === 'referenceAndAbstract') {
      information.push(
        detail.abstract === undefined
          ? t('libraryAbstractMissing')
          : `${detail.abstractTruncated ? t('libraryInsertedAbstractTruncated') : t('libraryMetaAbstract')}\n${detail.abstract}`,
      )
    }
    if (inputActions.insertQuote(information.join('\n\n'))) {
      inputActions.persistDraft()
      setInsertError(undefined)
      return true
    }
    setInsertError(t('libraryInsertFailed'))
    return false
  }
  const askWithPdf = async (attachment: ZoteroAttachmentRowView) => {
    askAbort.current?.abort()
    const abort = new AbortController()
    askAbort.current = abort
    setAskBusy(true)
    setAskError(undefined)
    try {
      const source = await askSourceOf(attachment, abort.signal)
      if (abort.signal.aborted) return
      if (insertAsk(attachment, source)) setAskPicking(false)
    } catch (cause) {
      if (!abort.signal.aborted) setAskError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      if (askAbort.current === abort) askAbort.current = null
      if (!abort.signal.aborted) setAskBusy(false)
    }
  }
  const askInChat = () => {
    if (inputActions === undefined) return
    if (pdfs.length === 0) {
      insertAsk(undefined, askPrompt)
      return
    }
    if (pdfs.length === 1) {
      const only = pdfs[0]!
      // Inserts the attachment ref synchronously when enrichment reads are unavailable.
      if (parsedArtifact?.read === undefined || parsedArtifact.sessionId === '')
        insertAsk(only, refSourceOf(only))
      else void askWithPdf(only)
      return
    }
    setAskError(undefined)
    setAskPicking(true)
  }
  return (
    <aside
      className={clsx(css.inspector, compact && inspector.inspectorCompact)}
      aria-label={t('libraryInspector')}
      {...scroll}
    >
      {insertError && (
        <p role="alert" className={`${noticeCss.notice} ${noticeCss.noticeError}`}>
          {insertError}
        </p>
      )}
      <header className={inspector.inspectorHead}>
        <p className={clsx(inspector.caption, inspector.inspectorEyebrow)}>
          {itemTypeLabelOf(detail.itemType, localizedItemTypes, t)}
        </p>
        <h3 className={inspector.inspectorTitle}>{detail.title}</h3>
        {creators !== '' && <p className={inspector.inspectorCreators}>{creators}</p>}
        {origin !== '' && <p className={inspector.inspectorOrigin}>{origin}</p>}
        {journalResult?.status === 'ready' && metricFields && (
          <JournalMetricBadges
            key={detail.ref}
            t={t}
            result={journalResult}
            fields={metricFields}
          />
        )}
        <div className={inspector.inspectorActions}>
          {canRestore && (
            <LibraryRestoreActionLoader
              t={t}
              ref={detail.ref}
              restore={restoreItem!}
              refresh={refreshAfterWrite}
              awaitingReadback={awaitingReadback}
              report={setWriteNotice}
            />
          )}
          {!trashSelection && (
            <>
              {detail.itemType === 'note' && openNote && (
                <OpenNoteButton t={t} noteRef={detail.ref} title={detail.title} open={openNote} />
              )}
              {pdfs.length > 0 && (
                <PdfActions
                  t={t}
                  attachments={pdfs}
                  readPdf={readPdf}
                  openFile={openFile}
                  resolveAttachment={resolveAttachment}
                  requireSessionForResolvedFile={openFile === undefined}
                  {...(parseFace !== undefined ? { parse: parseFace } : {})}
                />
              )}
              {inputActions !== undefined && (
                <Button
                  variant="outline"
                  size="sm"
                  icon={<IconPlusOutlineRegular size={14} />}
                  disabled={askBusy}
                  onClick={askInChat}
                >
                  {t('libraryAskInChat')}
                </Button>
              )}
              <CitationActions detail={detail} exportItem={exportItem} t={t} />
            </>
          )}
          {openUrl !== null && (
            <Tooltip label={t('openInZoteroTooltip')} side="bottom" delayMs={500} portal>
              <span className={tipCss.seat}>
                <Button
                  variant="outline"
                  size="sm"
                  icon={<IconLinkOutlineRegular size={14} />}
                  onClick={() => {
                    if (openUrl !== null && openProtocol !== undefined) void openProtocol(openUrl)
                  }}
                >
                  {t('openInZotero')}
                </Button>
              </span>
            </Tooltip>
          )}
        </div>
      </header>

      {writeNotice && (
        <p
          className={`${noticeCss.notice} ${writeNotice.kind === 'alert' ? noticeCss.noticeError : ''}`}
          role={writeNotice.kind}
        >
          {writeNotice.text}
        </p>
      )}
      {detail.abstract !== undefined && (
        <DetailDisclosure
          section="abstract"
          itemRef={detail.ref}
          title={t('libraryMetaAbstract')}
          t={t}
        >
          <ClampedProse
            text={detail.abstract}
            truncatedHint={detail.abstractTruncated ? t('libraryAbstractTruncated') : undefined}
            labels={{
              expand: t('libraryExpand'),
              collapse: t('libraryCollapse'),
              showMore: t('libraryAbstractShowMore'),
              showLess: t('libraryAbstractShowLess'),
            }}
          />
        </DetailDisclosure>
      )}
      {detail.noteBody !== undefined && (
        <DetailDisclosure section="notes" itemRef={detail.ref} title={t('libraryMetaNote')} t={t}>
          <p className={inspector.abstract}>{detail.noteBody.text}</p>
          {detail.noteBody.truncated && (
            <p className={inspector.listNote}>{t('libraryAbstractTruncated')}</p>
          )}
        </DetailDisclosure>
      )}

      {detail.attachments !== undefined && detail.attachments.total > 0 && (
        <ChildSection
          t={t}
          title={t('libraryAttachmentsTitle', { count: detail.attachments.total })}
          section="attachments"
          itemRef={detail.ref}
          page={detail.attachments}
          state={childStates.attachments}
          retry={() => retryChild('attachments')}
          pageTo={(offset) => pageChild('attachments', offset)}
        >
          {detail.attachments.items.map((attachment) => (
            <AttachmentItem
              key={attachment.ref}
              t={t}
              attachment={attachment}
              readPdf={readPdf}
              openFile={openFile}
              openAttachment={openAttachment}
              resolveAttachment={resolveAttachment}
              openProtocol={openProtocol}
            />
          ))}
        </ChildSection>
      )}

      {(detail.venue !== undefined ||
        detail.date !== undefined ||
        detail.doi !== undefined ||
        detail.url !== undefined ||
        detail.extra !== undefined ||
        journalIssue) && (
        <section className={inspector.section} aria-label={t('libraryInfoTitle')}>
          <h4 className={inspector.sectionTitle}>{t('libraryInfoTitle')}</h4>
          <dl className={clsx(inspector.metaTable, journalIssue && inspector.metaTableWithMetrics)}>
            {detail.venue !== undefined && (
              <MetaRow label={t('libraryMetaVenue')} value={detail.venue} />
            )}
            {detail.date !== undefined && (
              <MetaRow label={t('libraryMetaDate')} value={detail.date} />
            )}
            {detail.doi !== undefined && (
              <CopyableMetaRow
                label={t('libraryMetaDoi')}
                value={detail.doi}
                openUrl={
                  detail.doi.startsWith('http://') || detail.doi.startsWith('https://')
                    ? detail.doi
                    : `https://doi.org/${encodeURI(detail.doi.trim())}`
                }
                labels={copyLabels}
              />
            )}
            {detail.url !== undefined && (
              <CopyableMetaRow
                label={t('libraryMetaUrl')}
                value={detail.url}
                openUrl={detail.url}
                labels={copyLabels}
              />
            )}
            {detail.extra !== undefined && (
              <MetaRow label={t('libraryMetaExtra')} value={detail.extra} />
            )}
            {journalIssue}
          </dl>
        </section>
      )}

      {(detail.collections.length > 0 || canEditCollections) && (
        <section className={inspector.section}>
          <h4 className={inspector.sectionTitle}>{t('libraryMetaCollections')}</h4>
          <div className={inspector.chipRow}>
            {detail.collections.map((collection) => (
              <span key={collection.ref} className={inspector.chip}>
                <Tag tone="outline" className={css.detailChip}>
                  <IconFolderCloseMedium size={11} className={inspector.chipIcon} />
                  <span className={css.detailChipLabel}>{collection.name ?? collection.ref}</span>
                </Tag>
                {canEditCollections && (
                  <IconButton
                    size="sm"
                    icon={<IconCloseOutlineRegular size={11} />}
                    disabled={tagSaving || awaitingReadback || listCommitUnverified}
                    aria-label={t('libraryFilterRemove', {
                      label: collection.name ?? collection.ref,
                    })}
                    onClick={() => void saveCollectionChange({ remove: [collection.ref] })}
                  />
                )}
              </span>
            ))}
          </div>
          {canEditCollections &&
            collectionTarget !== undefined &&
            !detail.collections.some(({ ref }) => ref === collectionTarget.ref) && (
              <Button
                variant="outline"
                size="sm"
                disabled={tagSaving || awaitingReadback || listCommitUnverified}
                onClick={() => void saveCollectionChange({ add: [collectionTarget.ref] })}
              >
                {t('libraryAddToCollection', { name: collectionTarget.name })}
              </Button>
            )}
          {listCommitUnverified && listCommitUnknown?.kind === 'collections' && (
            <div className={inspector.writeReceiptActions}>
              <div className={`${noticeCss.notice} ${noticeCss.noticeError}`} role="alert">
                <p>{t('libraryRefreshItem')}</p>
                <p>
                  {writeReceiptSummary(
                    t,
                    listCommitUnknown.targetRef,
                    listCommitUnknown.receipt,
                    'update',
                  )}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={retry}>
                {t('libraryRefreshItem')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setListCommitUnknown(undefined)
                  setWriteNotice({ kind: 'status', text: t('libraryWriteManuallyResolved') })
                }}
              >
                {t('libraryWriteManuallyResolved')}
              </Button>
            </div>
          )}
        </section>
      )}

      {(detail.tags.length > 0 || (listCommitUnverified && listCommitUnknown?.kind === 'tags')) && (
        <section className={inspector.section}>
          <h4 className={inspector.sectionTitle}>{t('libraryMetaTags')}</h4>
          <div className={inspector.chipRow}>
            {detail.tags.map((tag) => (
              <span key={tag} className={inspector.chip}>
                <Tag tone="outline" className={css.detailChip}>
                  <span className={css.detailChipLabel}>{tag}</span>
                </Tag>
                {canEditTags && (
                  <IconButton
                    size="sm"
                    icon={<IconCloseOutlineRegular size={11} />}
                    disabled={tagSaving || awaitingReadback || listCommitUnverified}
                    aria-label={t('libraryFilterRemove', { label: tag })}
                    onClick={() => void removeTag(tag)}
                  />
                )}
              </span>
            ))}
          </div>
          {listCommitUnverified && listCommitUnknown?.kind === 'tags' && (
            <div className={inspector.writeReceiptActions}>
              <div className={`${noticeCss.notice} ${noticeCss.noticeError}`} role="alert">
                <p>{t('libraryRefreshItem')}</p>
                <p>
                  {writeReceiptSummary(
                    t,
                    listCommitUnknown.targetRef,
                    listCommitUnknown.receipt,
                    'update',
                  )}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={retry}>
                {t('libraryRefreshItem')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setListCommitUnknown(undefined)
                  setWriteNotice({ kind: 'status', text: t('libraryWriteManuallyResolved') })
                }}
              >
                {t('libraryWriteManuallyResolved')}
              </Button>
            </div>
          )}
        </section>
      )}

      {detail.notes !== undefined && detail.notes.total > 0 && (
        <ChildSection
          t={t}
          title={t('libraryNotesTitle', { count: detail.notes.total })}
          section="notes"
          itemRef={detail.ref}
          page={detail.notes}
          state={childStates.notes}
          retry={() => retryChild('notes')}
          pageTo={(offset) => pageChild('notes', offset)}
        >
          {detail.notes.items.map((note, position) => (
            <NoteItem
              key={note.ref}
              t={t}
              note={note}
              index={(detail.notes?.offset ?? 0) + position + 1}
              inputActions={inputActions}
              openNote={openNote}
            />
          ))}
        </ChildSection>
      )}

      {detail.annotations !== undefined && detail.annotations.total > 0 && (
        <ChildSection
          t={t}
          title={t('libraryAnnotationsTitle', { count: detail.annotations.total })}
          section="annotations"
          itemRef={detail.ref}
          page={detail.annotations}
          state={childStates.annotations}
          retry={() => retryChild('annotations')}
          pageTo={(offset) => pageChild('annotations', offset)}
        >
          {detail.annotations.items.map((annotation) => {
            const targetAttachmentRef =
              annotation.parentRef ??
              detail.attachments?.items.find((att) => isPdfContentType(att.contentType))?.ref ??
              detail.attachments?.items[0]?.ref
            return (
              <AnnotationItem
                key={annotation.ref}
                t={t}
                annotation={annotation}
                inputActions={inputActions}
                targetAttachmentRef={targetAttachmentRef}
                openProtocol={openProtocol}
              />
            )
          })}
        </ChildSection>
      )}
      {pdfs.length > 1 && (
        <PdfPickerDialog
          open={askPicking}
          onClose={() => {
            if (!askBusy) setAskPicking(false)
          }}
          t={t}
          title={t('libraryPickPdfAsk')}
          busy={askBusy}
          {...(askError === undefined ? {} : { error: askError })}
          options={pdfs.map((attachment) => ({
            key: attachment.ref,
            title: attachment.title,
            action: t('libraryAskInChat'),
            onSelect: () => void askWithPdf(attachment),
          }))}
        />
      )}
    </aside>
  )
}

/** One child listing: its title, its rows, and the page control underneath. */
function ChildSection({
  t,
  title,
  page,
  state,
  retry,
  pageTo,
  children,
  defaultOpen,
  section,
  itemRef,
}: {
  readonly t: TranslateNS<'zotero'>
  readonly title: string
  readonly page: {
    readonly total: number
    readonly returned: number
    readonly offset: number
    readonly limit: number
    readonly nextOffset?: number
  }
  readonly state: ChildLoadState | undefined
  readonly retry: () => void
  readonly pageTo: (offset: number) => void
  readonly children: ReactNode
  readonly defaultOpen?: boolean
  readonly section: LibrarySection
  readonly itemRef: string
}) {
  const [open, setOpen] = useDisclosure(section, itemRef, defaultOpen)
  return (
    <section className={inspector.section}>
      <h4 className={css.sectionHeading}>
        <Button
          variant="ghost"
          size="sm"
          className={inspector.sectionHeaderSeat}
          aria-expanded={open}
          aria-label={
            open ? t('librarySectionCollapse', { title }) : t('librarySectionExpand', { title })
          }
          onClick={() => setOpen((prev) => !prev)}
        >
          <span className={inspector.sectionTitle}>{title}</span>
          <IconChevronDownOutlineRegular
            size={12}
            className={clsx(inspector.toggleChevron, open && inspector.toggleChevronOpen)}
          />
        </Button>
      </h4>
      {open && (
        <>
          <ul className={inspector.childList}>{children}</ul>
          <ChildPager
            t={t}
            label={title}
            offset={page.offset}
            limit={page.limit}
            total={page.total}
            returned={page.returned}
            nextOffset={page.nextOffset}
            setOffset={pageTo}
            state={state}
            retry={retry}
          />
        </>
      )}
    </section>
  )
}

function ChildPager({
  t,
  label,
  offset,
  limit,
  total,
  returned,
  nextOffset,
  setOffset,
  state,
  retry,
}: {
  readonly state: ChildLoadState | undefined
  readonly retry: () => void
  readonly t: TranslateNS<'zotero'>
  readonly label: string
  readonly offset: number
  readonly limit: number
  readonly total: number
  readonly returned: number
  readonly nextOffset: number | undefined
  readonly setOffset: (offset: number) => void
}) {
  if (offset === 0 && nextOffset === undefined && state === undefined) return null
  return (
    <div className={css.childPager}>
      <ListingPager
        t={t}
        status={state}
        retry={retry}
        pager={{ page: { label, offset, limit, total, returned, nextOffset }, onPage: setOffset }}
      />
    </div>
  )
}

/** Per-item manual choices survive view remounts; accepted defaults affect untouched sections. */
function useDisclosure(
  section: LibrarySection,
  itemRef: string,
  initial?: boolean,
): [boolean, (update: (value: boolean) => boolean) => void] {
  const { preferences, memory } = useLibraryPreferences()
  const [manual, setManual] = useState<{ ref: string; value: boolean }>()
  const override =
    manual?.ref === itemRef
      ? manual.value
      : memory?.disclosure?.ref === itemRef
        ? memory.disclosure.overrides[section]
        : undefined
  const open = override ?? initial ?? preferences?.detailExpandedSections.includes(section) ?? false
  return [
    open,
    (update) => {
      const value = update(open)
      setManual({ ref: itemRef, value })
      if (memory) {
        if (memory.disclosure?.ref !== itemRef) memory.disclosure = { ref: itemRef, overrides: {} }
        memory.disclosure.overrides[section] = value
      }
    },
  ]
}
/**
 * Long prose: collapses to a readable window with its own disclosure. The
 * section disclosure still owns whether the block renders; this one decides
 * how much text shows. The window is measured, not guessed — a paragraph that
 * fits never gets a dead control — and the control keeps its own accessible
 * name so it never collides with the section's own expand/collapse pair.
 */
function DetailDisclosure({
  section,
  itemRef,
  title,
  t,
  children,
}: {
  section: LibrarySection
  itemRef: string
  title: string
  t: TranslateNS<'zotero'>
  children: ReactNode
}) {
  const [open, setOpen] = useDisclosure(section, itemRef)
  return (
    <section className={inspector.section}>
      <h4 className={css.sectionHeading}>
        <Button
          variant="ghost"
          size="sm"
          className={inspector.sectionHeaderSeat}
          aria-expanded={open}
          aria-label={
            open ? t('librarySectionCollapse', { title }) : t('librarySectionExpand', { title })
          }
          onClick={() => setOpen((v) => !v)}
        >
          <span className={inspector.sectionTitle}>{title}</span>
        </Button>
      </h4>
      {open && children}
    </section>
  )
}
