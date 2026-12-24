import type { RefObject } from 'react'
import type { InputActions } from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  Button,
  FailureNotice,
  Pill,
  Tag,
  useRetryNotice,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {
  ZoteroAnnotationRowView,
  ZoteroReaderUpdateAnnotationRequest,
} from '../../contract.ts'
import { refFieldsOf } from '../../ref-grammar.ts'
import { annotationColorOf } from './annotation-color.ts'
import { AnnotationEditor } from './AnnotationEditor.tsx'
import { ReaderBatchQuote } from './ReaderBatchQuote.tsx'
import type { PdfQuoteSource } from '../../contract.ts'
import type { PdfView } from './pdf-runtime.ts'
import type { ReaderTabFace } from './reader-face.ts'
import css from './reader.module.css'

interface AnnotationPanelState {
  readonly error: boolean
  readonly loading: boolean
  readonly rows: readonly ZoteroAnnotationRowView[]
  readonly visible: readonly ZoteroAnnotationRowView[]
  readonly chosen: readonly ZoteroAnnotationRowView[]
  readonly filter: string
  readonly colorFilter: string
  readonly selected?: string
  readonly offset?: number
  readonly editing?: ZoteroAnnotationRowView
  readonly deleting?: ZoteroAnnotationRowView
  readonly busy: boolean
  readonly canEdit: boolean
  readonly canDelete: boolean
}

interface AnnotationPanelActions {
  readonly retry: () => void
  readonly filter: (value: string) => void
  readonly colorFilter: (value: string) => void
  readonly select: (ref: string) => void
  readonly clearChoices: () => void
  readonly quote: (row: ZoteroAnnotationRowView, anchor: HTMLButtonElement) => void
  readonly edit: (row: ZoteroAnnotationRowView | undefined) => void
  readonly delete: (row: ZoteroAnnotationRowView | undefined) => void
  readonly save: (
    changes: Pick<ZoteroReaderUpdateAnnotationRequest, 'set' | 'tagChanges'>,
  ) => Promise<void>
  readonly closeEdit: (ref: string) => void
  readonly cancelDelete: (ref: string) => void
  readonly remove: () => void
  readonly more: (offset: number) => void
}

export function ReaderAnnotationsPanel({
  t,
  state,
  actions,
  view,
  source,
  inputActions,
  tabSignal,
  selectedRow,
  deleteCancel,
  controls,
  notify,
}: {
  readonly t: TranslateNS<'zoteroReader'>
  readonly state: AnnotationPanelState
  readonly actions: AnnotationPanelActions
  readonly view: PdfView
  readonly source?: PdfQuoteSource
  readonly inputActions?: InputActions
  readonly tabSignal: AbortSignal
  readonly selectedRow: RefObject<HTMLLIElement | null>
  readonly deleteCancel: RefObject<HTMLButtonElement | null>
  readonly controls: {
    readonly current: Awaited<ReturnType<typeof import('./pdf-runtime.ts').mountPdf>> | null
  }
  readonly notify?: ReaderTabFace['notify']
}) {
  const {
    error: annotationError,
    loading: annotationLoading,
    rows: annotationRows,
    visible: visibleAnnotations,
    chosen: chosenAnnotations,
    filter: annotationFilter,
    colorFilter: annotationColorFilter,
    selected: selectedAnnotation,
    offset: annotationOffset,
    editing: annotationEdit,
    deleting: annotationDelete,
    busy: annotationBusy,
    canEdit: canEditAnnotations,
    canDelete: canRemoveAnnotations,
  } = state
  const {
    retry: onRetry,
    filter: setAnnotationFilter,
    colorFilter: setAnnotationColorFilter,
    select: setSelectedAnnotation,
    clearChoices: setAnnotationChoices,
    quote: setQuoteTarget,
    edit: setAnnotationEdit,
    delete: setAnnotationDelete,
    save: saveAnnotation,
    closeEdit: closeAnnotationEdit,
    cancelDelete: restoreAnnotationFocus,
    remove: removeAnnotation,
    more: setRequestedOffset,
  } = actions
  const retryNotice = useRetryNotice(
    annotationError ? t('annotationFailed') : undefined,
    annotationLoading,
    onRetry,
  )
  const pdfSource = source
  const annotationLabel = (type: string) => {
    switch (type) {
      case 'highlight':
        return 'highlight'
      case 'underline':
        return 'underline'
      case 'note':
        return 'annotationNoteType'
      case 'image':
        return 'annotationImageType'
      case 'ink':
        return 'annotationInkType'
      case 'text':
        return 'annotationTextType'
      default:
        return 'annotationOtherType'
    }
  }
  return (
    <aside className={css.annotationPanel} aria-label={t('annotations')}>
      {retryNotice.message !== undefined && (
        <div className={css.annotationError}>
          <FailureNotice
            message={retryNotice.message}
            retryLabel={t('retry')}
            retryBusy={retryNotice.retryBusy}
            retryFailed={retryNotice.retryFailed}
            onRetry={retryNotice.onRetry}
          />
        </div>
      )}
      <div className={css.annotationFilterPanel}>
        <div className={css.annotationFilters} role="group" aria-label={t('filter')}>
          <span className={css.annotationFilterLabel}>{t('filterType')}</span>
          <div className={css.annotationFilterChoices}>
            <Pill
              active={!annotationFilter}
              aria-pressed={!annotationFilter}
              onClick={() => setAnnotationFilter('')}
            >
              {t('allTypes')}
            </Pill>
            {[...new Set(annotationRows.map((row) => row.type).filter(Boolean))].map((type) => (
              <Pill
                key={type}
                active={annotationFilter === type}
                aria-pressed={annotationFilter === type}
                onClick={() => setAnnotationFilter(type)}
              >
                {t(annotationLabel(type))}
              </Pill>
            ))}
          </div>
        </div>
        <div className={css.annotationFilters} role="group" aria-label={t('filterColor')}>
          <span className={css.annotationFilterLabel}>{t('annotationColorLabel')}</span>
          <div className={css.annotationFilterChoices}>
            <Pill
              active={!annotationColorFilter}
              aria-pressed={!annotationColorFilter}
              onClick={() => setAnnotationColorFilter('')}
            >
              {t('allColors')}
            </Pill>
            {[...new Set(annotationRows.map((row) => annotationColorOf(row.color)))].map(
              (color) => (
                <Pill
                  key={color}
                  active={annotationColorFilter === color}
                  aria-pressed={annotationColorFilter === color}
                  aria-label={t('filterColorValue', { color })}
                  title={color}
                  onClick={() => setAnnotationColorFilter(color)}
                >
                  <span
                    className={css.annotationColorSwatch}
                    style={{ backgroundColor: color }}
                    aria-hidden="true"
                  />
                </Pill>
              ),
            )}
          </div>
        </div>
      </div>
      {chosenAnnotations.length > 1 && (
        <div className={css.controls} role="group" aria-label={t('annotationOverlap')}>
          {chosenAnnotations.map((row) => (
            <Button
              key={row.ref}
              size="sm"
              onClick={() => {
                setSelectedAnnotation(row.ref)
                setAnnotationChoices()
              }}
            >
              {row.text ? row.text.slice(0, 80) : t(annotationLabel(row.type))}
            </Button>
          ))}
        </div>
      )}
      {annotationRows.length > 0 && (
        <div className={css.annotationToolbar}>
          <span className={css.annotationCount} role="status">
            {t('annotationCount', { count: visibleAnnotations.length })}
          </span>
          {inputActions && pdfSource && (
            <ReaderBatchQuote
              t={t}
              kind="annotation"
              entries={annotationRows}
              source={pdfSource}
              pageCount={view.count}
              tabSignal={tabSignal}
              inputActions={inputActions}
              notify={notify}
            />
          )}
        </div>
      )}
      {annotationRows.length === 0 && !annotationError && !annotationLoading && (
        <p className={css.empty}>{t('annotationEmpty')}</p>
      )}
      {annotationRows.length > 0 && visibleAnnotations.length === 0 && (
        <p className={css.empty}>{t('annotationNoMatches')}</p>
      )}
      <ul className={css.annotationList}>
        {visibleAnnotations.map((row) => {
          const ref = refFieldsOf(row.ref)
          const versionedTextAnnotation =
            row.version !== undefined &&
            (row.type === 'highlight' || row.type === 'underline') &&
            ref?.kind === 'annotation' &&
            ref.libraryType === 'user' &&
            Number(ref.libraryId) === 0
          const canQuoteAnnotation = Boolean(inputActions && (row.text || row.comment))
          const showEditAction =
            versionedTextAnnotation && canEditAnnotations && annotationEdit?.ref !== row.ref
          const showDeleteAction =
            versionedTextAnnotation && canRemoveAnnotations && annotationDelete?.ref !== row.ref
          const location = row.position
          const canLocate =
            location !== undefined && location.pageIndex >= 0 && location.pageIndex < view.count
          const reveal = () => {
            setAnnotationChoices()
            setSelectedAnnotation(row.ref)
            void controls.current?.revealAnnotation(row.ref)
          }
          return (
            <li
              key={row.ref}
              className={css.annotationRow}
              data-selected={selectedAnnotation === row.ref || undefined}
              data-locatable={canLocate || undefined}
              ref={selectedAnnotation === row.ref ? selectedRow : undefined}
              onClick={(event) => {
                const { currentTarget, target } = event
                if (
                  !canLocate ||
                  !(target instanceof Element) ||
                  !currentTarget.contains(target) ||
                  target.closest('button, a, input, select, textarea, label')
                )
                  return
                const selection = currentTarget.ownerDocument.getSelection()
                if (selection?.toString() && currentTarget.contains(selection.anchorNode)) return
                reveal()
              }}
            >
              <div className={css.annotationHeader}>
                {canLocate ? (
                  <Button size="sm" aria-pressed={selectedAnnotation === row.ref} onClick={reveal}>
                    {row.pageLabel
                      ? t('annotationPage', {
                          label: row.pageLabel,
                          page: location.pageIndex + 1,
                        })
                      : String(location.pageIndex + 1)}
                  </Button>
                ) : (
                  <span className={css.annotationUnlocated}>{t('annotationUnlocated')}</span>
                )}
                <span className={css.annotationMeta}>
                  <span
                    className={css.annotationColorSwatch}
                    style={{ backgroundColor: annotationColorOf(row.color) }}
                    aria-hidden="true"
                  />
                  {t(annotationLabel(row.type))}
                </span>
              </div>
              {row.text && <blockquote className={css.annotationOriginal}>{row.text}</blockquote>}
              {row.comment && (
                <div className={css.annotationComment}>
                  <span className={css.annotationCommentLabel}>{t('annotationCommentLabel')}</span>
                  <p>{row.comment}</p>
                </div>
              )}
              {row.tags?.length ? (
                <div className={css.annotationTagRow}>
                  <span className={css.annotationTagLabel}>{t('detailsTags')}</span>
                  {row.tags.map((tag) => (
                    <Tag key={tag} tone="outline">
                      {tag}
                    </Tag>
                  ))}
                </div>
              ) : null}
              {versionedTextAnnotation && canEditAnnotations && annotationEdit?.ref === row.ref && (
                <AnnotationEditor
                  row={annotationEdit}
                  t={t}
                  busy={annotationBusy}
                  onSave={saveAnnotation}
                  onClose={() => closeAnnotationEdit(annotationEdit.ref)}
                />
              )}
              {versionedTextAnnotation &&
                canRemoveAnnotations &&
                annotationDelete?.ref === row.ref && (
                  // The inline prompt confirms the deletion; the owner
                  // write itself needs no further approval.
                  <div
                    className={css.annotationDeletePrompt}
                    role="group"
                    aria-label={t('annotationDelete')}
                  >
                    <p>{t('annotationDeletePrompt')}</p>
                    <div className={css.controls}>
                      <Button
                        ref={deleteCancel}
                        size="sm"
                        variant="outline"
                        disabled={annotationBusy}
                        onClick={() => {
                          setAnnotationDelete(undefined)
                          restoreAnnotationFocus(annotationDelete.ref)
                        }}
                      >
                        {t('cancel')}
                      </Button>
                      <Button
                        size="sm"
                        disabled={annotationBusy}
                        onClick={() => void removeAnnotation()}
                      >
                        {annotationBusy ? t('annotationDeleting') : t('annotationDeleteConfirm')}
                      </Button>
                    </div>
                  </div>
                )}
              {(canQuoteAnnotation || showEditAction || showDeleteAction) && (
                <div className={css.annotationCardActions}>
                  {canQuoteAnnotation && inputActions && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(event) => setQuoteTarget(row, event.currentTarget)}
                    >
                      {t('quoteAnnotation')}
                    </Button>
                  )}
                  {showEditAction && (
                    <Button
                      size="sm"
                      data-edit-ref={row.ref}
                      disabled={annotationBusy}
                      onClick={() => {
                        setAnnotationDelete(undefined)
                        setAnnotationEdit(row)
                      }}
                    >
                      {t('annotationEdit')}
                    </Button>
                  )}
                  {showDeleteAction && (
                    <Button
                      size="sm"
                      data-delete-ref={row.ref}
                      disabled={annotationBusy}
                      onClick={() => {
                        setAnnotationEdit(undefined)
                        setAnnotationDelete(row)
                      }}
                    >
                      {t('annotationDelete')}
                    </Button>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {annotationOffset !== undefined && (
        <Button size="sm" onClick={() => setRequestedOffset(annotationOffset)}>
          {t('more')}
        </Button>
      )}
    </aside>
  )
}
