import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  ZoteroAnnotationRowView,
  ZoteroLibraryWriteResultView,
  ZoteroReaderCreateAnnotationsRequest,
  ZoteroReaderCreateAnnotationsView,
  ZoteroReaderUpdateAnnotationRequest,
} from '../../contract.ts'
import { ZOTERO_CHILD_PAGE_ROWS } from '../../constants.ts'
import { asRecord } from '../../json.ts'
import { remoteErrorOf } from '@deepseek-ai/dsh-typert-protocol'
import { ClientFailure, userFacingErrorText } from '../error-text.ts'
import { annotationColorOf, DEFAULT_ANNOTATION_COLOR } from './annotation-color.ts'
import { mergeReaderPage } from './page-rows.ts'
import type { ReaderTabFace } from './reader-face.ts'
import type { PdfSelection, PdfView, mountPdf } from './pdf-runtime.ts'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'

type PdfControls = Awaited<ReturnType<typeof mountPdf>>
type AnnotationDraft = {
  type: ZoteroReaderCreateAnnotationsRequest['type']
  selection: PdfSelection
}

export function useReaderAnnotations({
  annotations,
  updateAnnotation,
  createAnnotations,
  deleteAnnotation,
  sessionId,
  documentRef,
  tabSignal,
  view,
  canReadAnnotations,
  canAnnotateSelection,
  location,
  controls,
  readerNode,
  readingVisible,
  t,
  notify,
  setSelection,
  panelOpen,
}: {
  readonly annotations: ReaderTabFace['annotations']
  readonly updateAnnotation: ReaderTabFace['updateAnnotation']
  readonly createAnnotations: ReaderTabFace['createAnnotations']
  readonly deleteAnnotation: ReaderTabFace['deleteAnnotation']
  readonly sessionId: Parameters<ReaderTabFace['annotations']>[0]['sessionId']
  readonly documentRef: string
  readonly tabSignal: AbortSignal
  readonly view?: PdfView
  readonly canReadAnnotations: boolean
  readonly canAnnotateSelection: boolean
  readonly location?: Awaited<ReturnType<ReaderTabFace['resolve']>>
  readonly controls: { readonly current: PdfControls | null }
  readonly readerNode: { readonly current: HTMLElement | null }
  readonly readingVisible: { readonly current: boolean }
  readonly t: TranslateNS<'zoteroReader'>
  readonly notify?: ReaderTabFace['notify']
  readonly setSelection: (selection: PdfSelection | undefined) => void
  readonly panelOpen: boolean
}) {
  const [rows, setRows] = useState<readonly ZoteroAnnotationRowView[]>([])
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(false)
  const [offset, setOffset] = useState<number>()
  const [requestedOffset, setRequestedOffset] = useState(0)
  const [revision, setRevision] = useState(0)
  const [filter, setFilter] = useState('')
  const [colorFilter, setColorFilter] = useState('')
  const [selected, setSelected] = useState<string>()
  const [choices, setChoices] = useState<readonly string[]>([])
  const [userWriteEnabled, setUserWriteEnabled] = useState(false)
  const [editing, setEditing] = useState<ZoteroAnnotationRowView>()
  const [deleting, setDeleting] = useState<ZoteroAnnotationRowView>()
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<AnnotationDraft>()
  const [creationResult, setCreationResult] = useState<ZoteroReaderCreateAnnotationsView>()
  const selectedRow = useRef<HTMLLIElement>(null)
  const deleteCancel = useRef<HTMLButtonElement>(null)
  const write = useRef<AbortController | null>(null)
  const documentReady = Boolean(view?.fingerprint)
  const canEdit = userWriteEnabled && documentReady

  useEffect(() => {
    if (deleting) deleteCancel.current?.focus()
  }, [deleting])

  useEffect(() => {
    if (!documentReady || !canReadAnnotations || tabSignal.aborted) {
      setRows([])
      setOffset(undefined)
      setUserWriteEnabled(false)
      setLoading(false)
      return
    }
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, tabSignal])
    setError(false)
    setLoading(true)
    setOffset(undefined)
    void annotations(
      { sessionId, ref: documentRef, offset: requestedOffset, limit: ZOTERO_CHILD_PAGE_ROWS },
      signal,
    ).then(
      (page) => {
        if (signal.aborted) return
        setRows((current) =>
          requestedOffset === 0
            ? page.items
            : mergeReaderPage(current, page.items, requestedOffset),
        )
        setOffset(page.nextOffset)
        setUserWriteEnabled(page.userWriteEnabled)
        setLoading(false)
      },
      () => {
        if (signal.aborted) return
        setError(true)
        setUserWriteEnabled(false)
        setLoading(false)
      },
    )
    return () => controller.abort()
  }, [
    annotations,
    canReadAnnotations,
    documentReady,
    documentRef,
    requestedOffset,
    revision,
    sessionId,
    tabSignal,
  ])

  const visible = useMemo(
    () =>
      rows.filter(
        (row) =>
          (!filter || row.type === filter) &&
          (!colorFilter || annotationColorOf(row.color) === colorFilter),
      ),
    [rows, filter, colorFilter],
  )
  const chosen = visible.filter(({ ref }) => choices.includes(ref))

  useEffect(() => {
    if (documentReady) controls.current?.setAnnotations(canReadAnnotations ? visible : [])
  }, [visible, canReadAnnotations, controls, documentReady])
  useEffect(
    () => controls.current?.setSelectedAnnotation(selected),
    [controls, selected, view?.fingerprint],
  )
  useEffect(() => {
    if (panelOpen) selectedRow.current?.scrollIntoView?.({ block: 'nearest' })
  }, [panelOpen, selected])
  useEffect(() => () => write.current?.abort(), [])

  const refresh = () => {
    setRequestedOffset(0)
    setRevision((current) => current + 1)
  }
  const runWrite = async (
    operation: (signal: AbortSignal) => Promise<void>,
    onError: (cause: unknown) => void,
  ) => {
    if (tabSignal.aborted || write.current) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, tabSignal])
    write.current = controller
    setBusy(true)
    try {
      await operation(signal)
    } catch (cause) {
      if (!signal.aborted) onError(cause)
    } finally {
      write.current = null
      if (!signal.aborted) setBusy(false)
    }
  }
  const change = async (
    submit: (signal: AbortSignal) => Promise<ZoteroLibraryWriteResultView>,
    close: () => void,
    failure: 'annotationSaveFailed' | 'annotationDeleteFailed',
  ) => {
    await runWrite(
      async (signal) => {
        const result = await submit(signal)
        if (signal.aborted) return
        const conflict = result.code === 'ZOTERO_WRITE_CONFLICT'
        notify?.(
          conflict ? t('annotationConflict') : result.message,
          !conflict && result.kind === 'applied' ? 'success' : undefined,
        )
        if (
          result.kind === 'applied' ||
          result.kind === 'committed-unverified' ||
          conflict ||
          result.code === 'ZOTERO_NOT_FOUND'
        ) {
          close()
          refresh()
        }
      },
      (cause) => {
        const approvalUnavailable =
          asRecord(remoteErrorOf(cause)?.details)?.code === 'ZOTERO_WRITE_APPROVAL_UNAVAILABLE'
        notify?.(
          approvalUnavailable
            ? t('writeApprovalUnavailable')
            : t(failure, { message: userFacingErrorText(cause, t) }),
        )
        if (approvalUnavailable) return
        close()
        refresh()
      },
    )
  }
  const restoreFocus = (action: 'editRef' | 'deleteRef', ref: string) => {
    const selector = action === 'editRef' ? '[data-edit-ref]' : '[data-delete-ref]'
    requestAnimationFrame(() => {
      if (!readingVisible.current || tabSignal.aborted) return
      const buttons = readerNode.current?.querySelectorAll<HTMLButtonElement>(selector)
      if (!buttons) return
      for (const button of buttons) {
        if (button.dataset[action] !== ref) continue
        button.focus()
        break
      }
    })
  }
  const closeEdit = (ref: string) => {
    setEditing(undefined)
    restoreFocus('editRef', ref)
  }
  const save = async (changes: Pick<ZoteroReaderUpdateAnnotationRequest, 'set' | 'tagChanges'>) => {
    const row = editing
    if (!canEdit || !row || row.version === undefined) return
    await change(
      (signal) =>
        updateAnnotation(
          { sessionId, ref: row.ref, expectedVersion: row.version!, ...changes },
          signal,
        ),
      () => closeEdit(row.ref),
      'annotationSaveFailed',
    )
  }
  const remove = async () => {
    const row = deleting
    if (!canEdit || !row || row.version === undefined) return
    await change(
      (signal) =>
        deleteAnnotation({ sessionId, ref: row.ref, expectedVersion: row.version! }, signal),
      () => setDeleting(undefined),
      'annotationDeleteFailed',
    )
  }
  const saveSelection = async (form: FormData) => {
    if (!canAnnotateSelection || !canEdit || !draft) return
    await runWrite(
      async (signal) => {
        setCreationResult(undefined)
        const sourceIdentity = controls.current?.sourceIdentity
        if (
          !sourceIdentity ||
          !location?.path ||
          !view?.fingerprint ||
          draft.selection.sourceIdentity?.absolutePath !== sourceIdentity.absolutePath ||
          draft.selection.sourceIdentity?.version !== sourceIdentity.version ||
          draft.selection.sourceIdentity?.length !== sourceIdentity.length
        )
          throw new ClientFailure('quoteAttachmentChanged')
        const result = await createAnnotations(
          {
            type: draft.type,
            pages: draft.selection.pages,
            sessionId,
            ref: documentRef,
            file: { ...sourceIdentity, path: location.path, fingerprint: view.fingerprint },
            color: String(form.get('color') ?? DEFAULT_ANNOTATION_COLOR),
            comment: String(form.get('comment') ?? ''),
          },
          signal,
        )
        if (signal.aborted) return
        setDraft(undefined)
        setSelection(undefined)
        setCreationResult(result)
        if (result.kind === 'declined') {
          notify?.(t('annotationsDeclined'))
          return
        }
        for (const entry of result.pages)
          if (entry.status === 'applied')
            notify?.(t('annotationCreated', { page: entry.pageIndex + 1 }), 'success')
        refresh()
      },
      (cause) => {
        const approvalUnavailable =
          asRecord(remoteErrorOf(cause)?.details)?.code === 'ZOTERO_WRITE_APPROVAL_UNAVAILABLE'
        notify?.(
          approvalUnavailable
            ? t('writeApprovalUnavailable')
            : t('annotationSaveFailed', { message: userFacingErrorText(cause, t) }),
        )
        if (approvalUnavailable) return
        setDraft(undefined)
        setSelection(undefined)
        refresh()
      },
    )
  }

  return {
    state: {
      error,
      loading,
      rows,
      visible,
      chosen,
      filter,
      colorFilter,
      selected,
      choices,
      offset,
      editing,
      deleting,
      busy,
      canEdit,
      canDelete: canEdit,
      creationResult,
      userWriteEnabled,
    },
    refs: { selectedRow, deleteCancel },
    draft,
    setDraft,
    setCreationResult,
    setChoices,
    setFilter,
    setColorFilter,
    setSelected,
    setEditing,
    setDeleting,
    setRequestedOffset,
    actions: {
      refresh,
      retry: () => setRevision((current) => current + 1),
      save,
      remove,
      saveSelection,
      closeEdit,
      restoreFocus,
    },
  }
}
