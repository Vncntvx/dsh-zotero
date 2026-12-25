import { createNoteDraftRepository } from './note-draft.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  FailureNotice,
  IconChevronLeftOutlineRegular,
  Modal,
  Toast,
  useRetryNotice,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import type { ZoteroReaderNoteView, ZoteroReaderWriteNoteRequest } from '../../contract.ts'
import { ZOTERO_READER_NOTE_TEXT_CHARS } from '../../constants.ts'
import { asRecord } from '../../json.ts'
import { REF_KEY_SOURCE, refFieldsOf } from '../../ref-grammar.ts'
import type { TextRange } from '../../contract.ts'
import { messageOf, userFacingErrorText } from '../error-text.ts'
import { composeQuote, insertReaderQuote } from './compose-quote.ts'
import type { ReaderTabFace } from './reader-face.ts'
import {
  noteDraftKey,
  type NoteDraft,
  type NoteDraftRead,
  type NoteDraftRepository,
  type NoteDraftRetention,
} from './note-draft.ts'
import { inertDocumentHtml } from './inert-document-html.tsx'
import { ReaderExcerptActions, type ReaderTextSelection } from './ReaderExcerptActions.tsx'
import { ReaderIssues, type ReaderIssue } from './ReaderIssues.tsx'
import type { ReaderTranslationResult } from './ReaderTranslation.tsx'
import { noteRenderedRanges, scrollToRenderedRange } from './rendered-range.ts'
import css from './reader.module.css'

const IMAGE_KEY = new RegExp(`^${REF_KEY_SOURCE}$`)
const IMAGE_COUNT = 8

interface ReaderNoteProps extends PropsLocale<'zoteroReader'> {
  readonly drafts: NoteDraftRepository
  readonly refString: string
  readonly sessionId: SessionId
  readonly tabSignal: AbortSignal
  readonly read: ReaderTabFace['readNote']
  readonly readImage?: ReaderTabFace['readNoteImage']
  readonly expectedVersion?: number
  readonly locatedQuote?: string
  readonly locatedRange?: TextRange
  readonly write?: ReaderTabFace['writeNote']
  readonly translate?: ReaderTabFace['translate']
  readonly onBack?: () => void
  readonly onDeleted: (message: string) => void
  readonly onEdited?: () => void
  /** Open directly in the editor. */
  readonly editOnOpen?: boolean
  readonly inputActions?: Pick<InputActions, 'insertQuote' | 'persistDraft'>
  readonly contextMenus?: ReaderTabFace['contextMenus']
  /** Transient host notice for a confirmed write. */
  readonly notify?: (text: string, tone?: 'success') => void
  /** Register the tab refresh command; returns its disposer. */
  readonly bindRefresh?: (refresh: () => void) => (() => void) | undefined
}

export function ReaderNote({
  drafts,
  t,
  refString,
  sessionId,
  tabSignal,
  read,
  readImage,
  expectedVersion,
  locatedQuote,
  locatedRange,
  write,
  translate,
  onBack,
  onDeleted,
  onEdited,
  editOnOpen,
  inputActions,
  contextMenus,
  notify,
  bindRefresh,
}: ReaderNoteProps) {
  const [note, setNote] = useState<ZoteroReaderNoteView>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const showNotice = (kind: 'noteQuoteAdded' | 'noteQuoteFailed') => {
    notify?.(t(kind), kind === 'noteQuoteAdded' ? 'success' : undefined)
  }
  const [saved, setSaved] = useState<string>()
  const [mutation, setMutation] = useState<'edit' | 'delete' | undefined>(
    editOnOpen ? 'edit' : undefined,
  )
  useEffect(
    () =>
      bindRefresh?.(() => {
        setMutation(undefined)
        setNote(undefined)
        setAttempt((previous) => previous + 1)
      }),
    [bindRefresh],
  )
  const noteRoot = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const body = bodyRef.current
    if (
      !body ||
      !locatedQuote ||
      !note ||
      (expectedVersion !== undefined && note.version !== expectedVersion)
    )
      return
    const ranges = noteRenderedRanges(body, note.text, locatedQuote, locatedRange)
    const first = ranges[0]
    if (!first) {
      notify?.(t('notePassageMissing'))
      return
    }
    scrollToRenderedRange(first, noteRoot.current)
    if (!globalThis.CSS?.highlights || typeof Highlight !== 'function') return
    const name = 'zotero-reader-cited-text'
    const marks = CSS.highlights.get(name) ?? new Highlight()
    for (const range of ranges) marks.add(range)
    CSS.highlights.set(name, marks)
    return () => {
      for (const range of ranges) marks.delete(range)
      if (marks.size === 0 && CSS.highlights.get(name) === marks) CSS.highlights.delete(name)
    }
  }, [expectedVersion, note, locatedQuote, locatedRange, notify, t])
  const imageLabel = t('noteImage')
  const content = useMemo(() => {
    if (note?.html === undefined) return undefined
    const fields = refFieldsOf(note.ref)
    let imageCount = 0
    return inertDocumentHtml(note.html, imageLabel, (key, alt) => {
      if (!readImage || !fields || !IMAGE_KEY.test(key) || imageCount >= IMAGE_COUNT)
        return undefined
      imageCount += 1
      const ref = note.ref.replace(`/item/${fields.key}`, `/attachment/${key}`)
      return (
        <ReaderNoteImage
          key={ref}
          t={t}
          alt={alt}
          tabSignal={tabSignal}
          read={(signal) => readImage(sessionId, note.ref, ref, signal)}
        />
      )
    })
  }, [note, imageLabel, readImage, sessionId, t, tabSignal])

  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, tabSignal])
    if (signal.aborted) return
    setFailed(false)
    void read({ sessionId, ref: refString }, signal).then(
      (next) => {
        if (!signal.aborted) setNote(next)
      },
      () => {
        if (!signal.aborted) setFailed(true)
      },
    )
    return () => controller.abort()
  }, [attempt, read, refString, sessionId, tabSignal])

  const back = onBack && (
    <Button
      size="sm"
      variant="outline"
      icon={<IconChevronLeftOutlineRegular size={12} />}
      onClick={onBack}
    >
      {t('noteBack')}
    </Button>
  )
  // Declared before the loading/error returns so the hook order stays stable.
  const issues = useMemo<readonly ReaderIssue[]>(() => {
    const next: ReaderIssue[] = []
    if (note !== undefined && expectedVersion !== undefined && note.version !== expectedVersion)
      next.push({ text: t('noteCitationChanged'), tone: 'warning' })
    if (content?.truncated || content === undefined)
      next.push({ text: t('notePartial'), tone: 'warning' })
    return next
  }, [content, expectedVersion, note, t])
  const retryNotice = useRetryNotice(
    failed ? t('noteFailed') : undefined,
    note === undefined && !failed,
    () => setAttempt((previous) => previous + 1),
  )
  if (retryNotice.message !== undefined)
    return (
      <div>
        {back}
        <FailureNotice
          message={retryNotice.message}
          retryLabel={t('retry')}
          retryBusy={retryNotice.retryBusy}
          retryFailed={retryNotice.retryFailed}
          onRetry={retryNotice.onRetry}
        />
      </div>
    )
  if (!note)
    return (
      <>
        {back}
        <p role="status">{t('noteLoading')}</p>
      </>
    )
  const refresh = () => {
    setMutation(undefined)
    setNote(undefined)
    setAttempt((previous) => previous + 1)
  }
  const closeMutation = () => {
    const operation = mutation
    setMutation(undefined)
    requestAnimationFrame(() => {
      const root = noteRoot.current
      if (!root || tabSignal.aborted || root.closest('[hidden], [inert]')) return
      root
        .querySelector<HTMLButtonElement>(
          operation === 'delete' ? '[data-note-delete]' : '[data-note-edit]',
        )
        ?.focus()
    })
  }
  if (
    write &&
    mutation === 'edit' &&
    note.version !== undefined &&
    !note.truncated &&
    (note.editableRuns?.length ?? 0) > 0
  ) {
    return (
      <ReaderNoteMutation
        drafts={drafts}
        t={t}
        action={{ operation: 'edit', ref: note.ref, sessionId, expectedVersion: note.version }}
        initialRuns={note.editableRuns ?? []}
        signal={tabSignal}
        write={write}
        onCancel={() => closeMutation()}
        onReload={refresh}
        onApplied={(message) => {
          if (notify) notify(message, 'success')
          else setSaved(message)
          onEdited?.()
          refresh()
        }}
      />
    )
  }

  const quote = (
    selection?: ReaderTextSelection,
    translation?: ReaderTranslationResult,
    screenshot = false,
  ) => {
    if (!inputActions || tabSignal.aborted) return false
    const original = selection?.text ?? (note.truncated ? `${note.text}\n…` : note.text)
    const body = [
      original,
      selection?.truncated && t('quoteBatchTruncated'),
      translation && `${t('translationResult')}\n${translation.text}`,
    ]
      .filter(Boolean)
      .join('\n\n')
    const draft = composeQuote([t('noteSource', { ref: note.ref }), body], {
      noteRef: note.ref,
      sourceType: 'note',
      title: note.title,
      noteVersion: note.version,
      ...(screenshot && { excerptKind: 'screenshot' }),
      ...(translation && {
        translation: { target: translation.target, engine: translation.engine },
      }),
    })
    const label = t(
      translation ? 'translationQuote' : screenshot ? 'documentCapture' : 'detailsNotes',
    )
    return insertReaderQuote(inputActions, draft, { label, title: note.title, body })
  }

  return (
    <article ref={noteRoot} aria-label={note.title} className={css.noteBody}>
      {!onBack && note.title.trim() !== '' && !note.text.trim().startsWith(note.title.trim()) && (
        <h2 className={css.detailsTitle}>{note.title}</h2>
      )}
      <div className={css.controls}>
        {back}
        <ReaderIssues t={t} issues={issues} />
        {write && note.version !== undefined && (
          <>
            {!note.truncated && (note.editableRuns?.length ?? 0) > 0 && (
              <Button
                size="sm"
                variant="outline"
                data-note-edit
                onClick={() => setMutation('edit')}
              >
                {t('noteEdit')}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              data-note-delete
              onClick={() => setMutation('delete')}
            >
              {t('annotationDeleteConfirm')}
            </Button>
          </>
        )}
        {inputActions && note.text.trim() && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (tabSignal.aborted) return
              showNotice(quote() ? 'noteQuoteAdded' : 'noteQuoteFailed')
            }}
          >
            {t('quote')}
          </Button>
        )}
      </div>
      <ReaderExcerptActions
        t={t}
        body={bodyRef}
        title={note.title}
        tabSignal={tabSignal}
        onQuote={inputActions && quote}
        contextMenus={contextMenus}
        notify={notify}
        translate={
          translate && ((text, target, signal) => translate({ sessionId, text, target }, signal))
        }
      />
      <div ref={bodyRef} tabIndex={0} className={css.documentText}>
        {content === undefined ? (
          <p>
            {note.text}
            {note.truncated ? '…' : ''}
          </p>
        ) : (
          content.nodes
        )}
      </div>
      {saved && (
        <Toast
          key={`note-saved-${saved}`}
          text={saved}
          tone="success"
          onDone={() => setSaved(undefined)}
        />
      )}
      {write && mutation === 'delete' && note.version !== undefined && (
        <ReaderNoteMutation
          drafts={drafts}
          t={t}
          action={{ operation: 'delete', ref: note.ref, sessionId, expectedVersion: note.version }}
          signal={tabSignal}
          write={write}
          onCancel={() => closeMutation()}
          onReload={refresh}
          onApplied={(message) => onDeleted(message)}
        />
      )}
    </article>
  )
}

function ReaderNoteImage({
  t,
  alt,
  tabSignal,
  read,
}: PropsLocale<'zoteroReader'> & {
  alt?: string
  tabSignal: AbortSignal
  read: (signal: AbortSignal) => Promise<Blob>
}) {
  const [status, setStatus] = useState<'pending' | 'failed'>()
  const [url, setUrl] = useState<string>()
  const request = useRef<AbortController | null>(null)
  const objectUrl = useRef<string | null>(null)
  useEffect(() => {
    const dispose = () => {
      request.current?.abort()
      if (objectUrl.current) {
        URL.revokeObjectURL(objectUrl.current)
        objectUrl.current = null
      }
    }
    tabSignal.addEventListener('abort', dispose, { once: true })
    return () => {
      tabSignal.removeEventListener('abort', dispose)
      dispose()
    }
  }, [tabSignal])
  if (url)
    return (
      <img
        className={css.noteInlineImage}
        src={url}
        alt={alt || t('noteLoadImage')}
        onError={() => {
          URL.revokeObjectURL(url)
          objectUrl.current = null
          setUrl(undefined)
          setStatus('failed')
        }}
      />
    )
  return (
    <span>
      <Button
        size="sm"
        disabled={status === 'pending'}
        onClick={async () => {
          if (tabSignal.aborted || request.current) return
          const controller = new AbortController()
          request.current = controller
          setStatus('pending')
          try {
            const blob = await read(controller.signal)
            if (controller.signal.aborted) return
            objectUrl.current = URL.createObjectURL(blob)
            setUrl(objectUrl.current)
            setStatus(undefined)
          } catch {
            if (!controller.signal.aborted) setStatus('failed')
          } finally {
            request.current = null
          }
        }}
      >
        {alt ? `${t('noteLoadImage')} · ${alt}` : t('noteLoadImage')}
      </Button>
      {status === 'failed' && <span role="alert">{t('noteImage')}</span>}
    </span>
  )
}

interface LocalDraftState {
  readonly draft?: NoteDraft
  readonly retention?: NoteDraftRetention
  /** How the stored draft was read when this editor mounted. */
  readonly readState: NoteDraftRead['kind']
}

type NoteAction =
  | Omit<Extract<ZoteroReaderWriteNoteRequest, { operation: 'create' }>, 'markdown'>
  | (Omit<
      Extract<ZoteroReaderWriteNoteRequest, { operation: 'replace' }>,
      'markdown' | 'operation'
    > & {
      operation: 'edit' | 'delete'
    })

export function ReaderNoteMutation({
  drafts = createNoteDraftRepository(),
  t,
  action,
  signal,
  write,
  onApplied,
  onCancel,
  onReload,
  initialMarkdown,
  initialRuns = [],
  origin,
}: PropsLocale<'zoteroReader'> & {
  drafts: NoteDraftRepository
  action: NoteAction
  signal: AbortSignal
  write: ReaderTabFace['writeNote']
  onApplied: (message: string) => void
  onCancel: () => void
  onReload?: () => void
  /** Prefills the Markdown field and serves as the baseline for detecting unchanged edits. */
  initialMarkdown?: string
  initialRuns?: readonly { readonly offset: number; readonly text: string }[]
  origin?: string
}) {
  const active = useRef<AbortController | null>(null)
  const [pending, setPending] = useState(false)
  const [locked, setLocked] = useState(false)
  const [error, setError] = useState<string>()
  const [markdownInvalid, setMarkdownInvalid] = useState(false)
  useEffect(() => () => active.current?.abort(), [])
  const { operation } = action
  const version = action.operation === 'create' ? undefined : action.expectedVersion
  const key = noteDraftKey(action.sessionId, action.ref, operation, origin)
  const checkpoint = useRef<{ timer: ReturnType<typeof setTimeout>; draft?: NoteDraft }>(null)
  const [{ draft, retention, readState }, setLocalDraft] = useState<LocalDraftState>(() => {
    const read = drafts.read(key)
    if (read.kind === 'loaded')
      return { draft: read.draft, retention: read.retention, readState: 'loaded' }
    // Prefill only when no stored record exists. Persist it in the initializer
    // so a mount effect can never overwrite an edit made before it flushes.
    if (read.kind === 'missing' && operation === 'create' && initialMarkdown) {
      const prefill = { fields: { markdown: initialMarkdown } }
      const retention = drafts.write(key, prefill)
      return { draft: prefill, retention, readState: 'loaded' }
    }
    return { readState: read.kind }
  })
  useEffect(() => {
    const flush = () => {
      const next = checkpoint.current
      if (!next) return
      checkpoint.current = null
      clearTimeout(next.timer)
      drafts.write(key, next.draft)
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [key])
  const blocked = draft?.submitted
    ? 'noteDraftUnverified'
    : draft && draft.version !== version
      ? 'noteDraftStale'
      : undefined
  const updateDraft = (next: NoteDraft | undefined) => {
    if (checkpoint.current) clearTimeout(checkpoint.current.timer)
    if (next === undefined) {
      checkpoint.current = null
      setLocalDraft({ draft: undefined, retention: drafts.write(key), readState: 'loaded' })
      return
    }
    setLocalDraft({ draft: next, readState: 'loaded' })
    checkpoint.current = {
      draft: next,
      timer: setTimeout(() => {
        checkpoint.current = null
        setLocalDraft({ draft: next, retention: drafts.write(key, next), readState: 'loaded' })
      }, 300),
    }
  }
  const changeMarkdown = (value: string) => {
    if (value === (initialMarkdown ?? '')) updateDraft(undefined)
    else updateDraft({ version, fields: { markdown: value } })
  }
  const label = t(operation === 'create' ? 'noteCreate' : 'noteEdit')
  const submit = async () => {
    if (active.current || locked || blocked || signal.aborted) return
    let request: ZoteroReaderWriteNoteRequest
    if (action.operation === 'create') {
      const markdown = (draft?.fields.markdown ?? initialMarkdown)?.trim()
      if (!markdown) return
      request = { ...action, markdown }
    } else if (action.operation === 'edit') {
      const edits = initialRuns.flatMap((run) => {
        const text = draft?.fields[`format-${run.offset}`] ?? run.text
        return text === run.text ? [] : [{ offset: run.offset, text }]
      })
      if (edits.length === 0) {
        onCancel()
        return
      }
      request = {
        operation: 'edit',
        sessionId: action.sessionId,
        ref: action.ref,
        expectedVersion: action.expectedVersion,
        edits,
      }
    } else request = { ...action, operation: 'delete' }
    const controller = new AbortController()
    const writeSignal = AbortSignal.any([signal, controller.signal])
    active.current = controller
    setPending(true)
    setError(undefined)
    if (checkpoint.current) clearTimeout(checkpoint.current.timer)
    checkpoint.current = null
    if (draft) drafts.write(key, { ...draft, submitted: true })
    const finishDraft = (next?: NoteDraft) => {
      const latest = drafts.read(key)
      if (!draft || latest.kind !== 'loaded' || !latest.draft.submitted) return
      if (latest.draft.version !== draft.version) return
      const fields = Object.entries(draft.fields)
      if (
        fields.length === Object.keys(latest.draft.fields).length &&
        fields.every(([field, value]) => latest.draft.fields[field] === value)
      )
        drafts.write(key, next)
    }
    try {
      const result = await write(request, writeSignal)
      if (writeSignal.aborted) return
      if (result.kind === 'applied') {
        if (operation === 'delete') drafts.write(noteDraftKey(action.sessionId, action.ref, 'edit'))
        else finishDraft()
        onApplied(result.message)
      } else {
        if (result.kind !== 'committed-unverified') finishDraft(draft)
        setError(userFacingErrorText(result, t))
        setLocked(result.kind === 'committed-unverified' || result.kind === 'failed')
      }
    } catch (cause) {
      if (writeSignal.aborted) return
      const approvalUnavailable =
        asRecord(remoteErrorOf(cause)?.details)?.code === 'ZOTERO_WRITE_APPROVAL_UNAVAILABLE'
      setError(approvalUnavailable ? t('writeApprovalUnavailable') : userFacingErrorText(cause, t))
      if (approvalUnavailable) finishDraft(draft)
      else setLocked(true)
    } finally {
      active.current = null
      if (!writeSignal.aborted) setPending(false)
    }
  }
  // Deletion uses a host modal, leaving the note readable behind its mask.
  if (operation === 'delete') {
    return (
      <Modal
        open
        onClose={onCancel}
        title={t('noteDelete')}
        closeLabel={t('cancel')}
        tone="warning"
        footer={
          <>
            <Button size="sm" type="button" onClick={onCancel}>
              {t('cancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={pending || locked}
              onClick={() => void submit()}
            >
              {pending ? t('annotationSaving') : t('annotationDeleteConfirm')}
            </Button>
          </>
        }
      >
        {error && <p role="alert">{error}</p>}
      </Modal>
    )
  }
  return (
    <form
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      {(readState === 'corrupt' || readState === 'unavailable') && (
        <p role="status">{t('noteDraftUnavailable')}</p>
      )}
      <fieldset disabled={pending} className={`${css.fieldset} ${css.annotationEditor}`}>
        {blocked && (
          <>
            <p role="alert">{t(blocked)}</p>
            {Object.entries(draft?.fields ?? {}).map(([name, text]) => (
              <label className={css.fieldLabel} key={name}>
                {name === 'markdown' ? 'Markdown' : t('noteEdit')}
                <textarea className={css.field} readOnly value={text} />
              </label>
            ))}
          </>
        )}
        {!blocked &&
          operation === 'edit' &&
          initialRuns.length > 0 &&
          initialRuns.map((run) => (
            <label className={css.fieldLabel} key={run.offset}>
              {t('noteEdit')}
              <textarea
                className={css.field}
                rows={Math.max(2, Math.min(8, Math.ceil(run.text.length / 72)))}
                value={draft?.fields[`format-${run.offset}`] ?? run.text}
                readOnly={locked}
                onChange={(event) => {
                  const fields = { ...(draft?.fields ?? {}) }
                  if (event.currentTarget.value === run.text) delete fields[`format-${run.offset}`]
                  else fields[`format-${run.offset}`] = event.currentTarget.value
                  updateDraft(Object.keys(fields).length ? { version, fields } : undefined)
                }}
              />
            </label>
          ))}
        {!blocked && operation !== 'edit' && (
          <label className={css.fieldLabel}>
            Markdown
            <textarea
              className={css.field}
              name="markdown"
              required
              rows={operation === 'create' ? 6 : 12}
              value={draft?.fields.markdown ?? initialMarkdown ?? ''}
              readOnly={locked}
              maxLength={ZOTERO_READER_NOTE_TEXT_CHARS}
              aria-invalid={markdownInvalid || undefined}
              aria-describedby={markdownInvalid ? 'reader-note-markdown-error' : undefined}
              onInvalid={() => setMarkdownInvalid(true)}
              onChange={(event) => {
                setMarkdownInvalid(false)
                changeMarkdown(event.target.value)
              }}
            />
            {markdownInvalid && (
              <span id="reader-note-markdown-error" className={css.fieldError}>
                {t('noteMarkdownRequired')}
              </span>
            )}
          </label>
        )}
        {!blocked && !pending && !locked && draft && retention && (
          <p role="status">
            {t(
              retention === 'stored'
                ? 'noteDraftKept'
                : retention === 'memory'
                  ? 'noteDraftMemory'
                  : 'noteDraftUnavailable',
            )}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <div className={css.controls}>
          <Button size="sm" type="button" onClick={onCancel}>
            {t('cancel')}
          </Button>
          {(draft || readState === 'corrupt') && (
            <Button size="sm" type="button" onClick={() => updateDraft(undefined)}>
              {t('noteDiscardDraft')}
            </Button>
          )}
          {locked && onReload && (
            <Button size="sm" type="button" onClick={onReload}>
              {t('refresh')}
            </Button>
          )}
          <Button
            size="sm"
            variant="primary"
            type="submit"
            disabled={locked || pending || blocked !== undefined}
          >
            {pending ? t('annotationSaving') : t('noteSave')}
          </Button>
        </div>
      </fieldset>
    </form>
  )
}
