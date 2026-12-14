/**
 * The item-level parse action, state-aware: one command that submits a parse
 * while no artifact exists and opens the committed artifact once one does. An
 * item carrying several PDFs asks which one first, then reports that
 * attachment's own state. The result opens as a right-sidebar tab, never as a
 * dialog or a row in the attachment list.
 *
 * The probe state and the one command live in {@link useParsePdfAction}; the
 * button and its picker only render that state.
 */
import { useEffect, useState } from 'react'
import {
  Button,
  IconDeliverDocRegular,
  IconSparkleRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import { useProbeRevision, type ParsedArtifactProbe } from '../parsed-documents.ts'
import type { ZoteroAttachmentRowView } from '../../contract.ts'
import { PdfPickerDialog } from '../components/PdfPickerDialog.tsx'

export interface PdfParseFace extends ParsedArtifactProbe {
  readonly onParse: (attachment: ZoteroAttachmentRowView) => void
  readonly onOpenParsed?: (attachment: ZoteroAttachmentRowView) => void
}

interface ParsePdfActionProps extends PdfParseFace {
  readonly t: TranslateNS<'zotero'>
  /** The item's PDF attachments, Zotero's best choice first. */
  readonly attachments: readonly ZoteroAttachmentRowView[]
}

interface ParsePdfActionState {
  readonly primary: ZoteroAttachmentRowView | undefined
  readonly ready: boolean
  readonly only: boolean
  readonly disabled: boolean
  readonly label: string
  readonly ariaLabel: string | undefined
  readonly picking: boolean
  readonly attachments: readonly ZoteroAttachmentRowView[]
  readonly readyRefs: ReadonlySet<string> | undefined
  readonly open: () => void
  readonly closePicker: () => void
  readonly select: (attachment: ZoteroAttachmentRowView) => void
}

/**
 * Track the per-attachment artifact state and expose the one command the
 * action performs, so the button and the picker share one probe result.
 */
function useParsePdfAction({
  t,
  sessionId,
  attachments,
  read,
  revision = 0,
  documents,
  onParse,
  onOpenParsed,
}: ParsePdfActionProps): ParsePdfActionState {
  const [readyRefs, setReadyRefs] = useState<ReadonlySet<string>>()
  const [picking, setPicking] = useState(false)
  const probeRevision = useProbeRevision(documents)
  const attachmentKey = attachments.map((attachment) => attachment.ref).join('\n')
  const primary = attachments[0]

  useEffect(() => {
    if (read === undefined || !attachmentKey) return setReadyRefs(new Set())
    setReadyRefs(undefined)
    const abort = new AbortController()
    void read({ sessionId, op: 'probe', refs: attachmentKey.split('\n') }, abort.signal)
      .then((result) => {
        if (abort.signal.aborted) return
        // A failed batch is absence across the board, never an error banner
        // beside "Read PDF": the action stays available as a submit.
        const states = result.ok && result.value.kind === 'probed' ? result.value.results : []
        setReadyRefs(new Set(states.filter((row) => row.state === 'ready').map((row) => row.ref)))
      })
      .catch(() => {
        if (!abort.signal.aborted) setReadyRefs(new Set())
      })
    return () => abort.abort()
  }, [read, sessionId, attachmentKey, revision, probeRevision])

  const ready = attachments.some((attachment) => readyRefs?.has(attachment.ref))
  const only = attachments.length === 1
  const open = () => {
    // A single PDF acts directly; several ask which one, in the same shape the
    // read action uses, because the state differs per attachment.
    if (primary === undefined) return
    if (!only) return setPicking(true)
    if (ready && onOpenParsed !== undefined) return onOpenParsed(primary)
    onParse(primary)
  }
  const select = (attachment: ZoteroAttachmentRowView) => {
    setPicking(false)
    if (readyRefs?.has(attachment.ref) && onOpenParsed !== undefined) onOpenParsed(attachment)
    else onParse(attachment)
  }

  return {
    primary,
    ready,
    only,
    disabled: readyRefs === undefined,
    label: t(ready ? 'libraryParsedView' : only ? 'libraryParsePdf' : 'libraryParsePdfAny'),
    ariaLabel:
      only && primary !== undefined
        ? t(ready ? 'libraryParsedResultNamed' : 'libraryParsePdfNamed', {
            title: primary.title,
          })
        : undefined,
    picking,
    attachments,
    readyRefs,
    open,
    closePicker: () => setPicking(false),
    select,
  }
}

/** The chooser a multi-PDF command opens, shared by both renderings. */
function ParsePdfPicker({ state, t }: { state: ParsePdfActionState; t: TranslateNS<'zotero'> }) {
  if (state.only || state.primary === undefined) return null
  return (
    <PdfPickerDialog
      open={state.picking}
      onClose={state.closePicker}
      t={t}
      title={t('libraryPickPdf')}
      options={state.attachments.map((attachment) => {
        const parsed = state.readyRefs?.has(attachment.ref)
        return {
          key: attachment.ref,
          title: attachment.title,
          action: t(parsed ? 'libraryParsedView' : 'libraryParsePdfAny'),
          onSelect: () => state.select(attachment),
        }
      })}
    />
  )
}

export function ParsePdfAction(props: ParsePdfActionProps) {
  const { t } = props
  const state = useParsePdfAction(props)
  if (state.primary === undefined) return null
  return (
    <>
      <Button
        variant="primary"
        size="sm"
        icon={state.ready ? <IconDeliverDocRegular size={14} /> : <IconSparkleRegular size={14} />}
        disabled={state.disabled}
        aria-label={state.ariaLabel}
        onClick={state.open}
      >
        {state.label}
      </Button>
      <ParsePdfPicker state={state} t={t} />
    </>
  )
}
