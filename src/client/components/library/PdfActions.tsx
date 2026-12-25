/**
 * The item's PDF actions: "Read PDF" and the parse action side by side in the
 * inspector head. An item with several PDFs asks which one first — the same
 * chooser serves both actions — while a single-PDF item keeps the direct
 * action and no dialog.
 */

import { userFacingErrorText } from '../../error-text.ts'
import { useState } from 'react'
import {
  Button,
  IconDeliverDocRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { ZoteroAttachmentLocationView, ZoteroAttachmentRowView } from '../../../contract.ts'
import { ParsePdfAction, type PdfParseFace } from '../../enrichment/ParsePdfAction.tsx'
import { PdfPickerDialog } from '../PdfPickerDialog.tsx'
import { PdfReadButton } from '../open/PdfReadButton.tsx'
import tipCss from '../tip.module.css'

interface PdfActionsProps {
  readonly t: TranslateNS<'zotero'>
  /** The item's PDF attachments, Zotero's best choice first. */
  readonly attachments: readonly ZoteroAttachmentRowView[]
  readonly readPdf?: (ref: string) => Promise<void>
  readonly openFile?: (path: string) => void
  readonly resolveAttachment?: (ref: string) => Promise<RemoteResult<ZoteroAttachmentLocationView>>
  readonly requireSessionForResolvedFile?: boolean
  readonly parse?: PdfParseFace
}

export function PdfActions({
  t,
  attachments,
  readPdf,
  openFile,
  resolveAttachment,
  requireSessionForResolvedFile = false,
  parse,
}: PdfActionsProps) {
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const primary = attachments[0]
  if (primary === undefined) return null

  const choose = async (ref: string) => {
    if (readPdf === undefined) return
    setBusy(true)
    setError(undefined)
    try {
      await readPdf(ref)
      setPicking(false)
    } catch (cause) {
      setError(userFacingErrorText(cause, t))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {attachments.length === 1 ? (
        <PdfReadButton
          onReadAttachment={readPdf}
          attachmentRef={primary.ref}
          onOpenFile={openFile}
          resolveAttachment={resolveAttachment}
          requireSessionForResolvedFile={requireSessionForResolvedFile}
          emphasis="primary"
          t={t}
        />
      ) : (
        <Tooltip
          label={readPdf === undefined ? t('libraryNoSessionForOpen') : t('readPdfInSidebar')}
          side="bottom"
          delayMs={500}
          portal
        >
          <span className={tipCss.seat}>
            <Button
              variant="primary"
              size="sm"
              icon={<IconDeliverDocRegular size={14} />}
              disabled={readPdf === undefined}
              onClick={() => {
                setError(undefined)
                setPicking(true)
              }}
            >
              {t('readPdf')}
            </Button>
          </span>
        </Tooltip>
      )}
      {parse !== undefined && <ParsePdfAction {...parse} t={t} attachments={attachments} />}
      {attachments.length > 1 && (
        <PdfPickerDialog
          open={picking}
          onClose={() => setPicking(false)}
          t={t}
          title={t('libraryPickPdfRead')}
          busy={busy}
          {...(error !== undefined ? { error } : {})}
          options={attachments.map((attachment) => ({
            key: attachment.ref,
            title: attachment.title,
            action: t('readPdf'),
            onSelect: () => void choose(attachment.ref),
          }))}
        />
      )}
    </>
  )
}
