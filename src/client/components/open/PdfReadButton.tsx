/**
 * The in-app "Read PDF" button. Opens the PDF in DeepSeek Harness's right
 * sidebar reader via `openFile`, resolving the attachment location through
 * `resolveAttachment` when no local path is known yet.
 * @module dsh-zotero/client/components/open/PdfReadButton
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import {
  Button,
  IconDeliverDocRegular,
  IconWarningOutlineRegular,
  StateDot,
  Toast,
  Tooltip,
  type ButtonVariant,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { ZoteroAttachmentLocationView } from '../../../contract.ts'
import type { PdfCapability } from '../../sources/source-capabilities.ts'
import css from './open.module.css'
import linkCss from '../link.module.css'
import { webUrlOf } from '../../actions/web-url.ts'

interface PdfReadButtonProps {
  /** Optional structured PDF capability; extracts ref, filePath, or webUrl automatically. */
  readonly capability?: PdfCapability | null
  readonly onReadAttachment?: (ref: string) => Promise<void>
  readonly attachmentRef?: string
  readonly filePath?: string
  readonly webUrl?: string
  readonly onOpenFile?: (path: string) => void
  readonly onOpenUrl?: (url: string) => void
  readonly resolveAttachment?: (ref: string) => Promise<RemoteResult<ZoteroAttachmentLocationView>>
  readonly label?: string
  readonly t: TranslateNS<'zotero'>
  readonly className?: string
  readonly title?: string
  /** Explicitly disables the action and explains why it is unavailable. */
  readonly disabledReason?: string
  readonly requireSessionForResolvedFile?: boolean
  readonly variant?: 'button' | 'link'
  /** Button emphasis when variant="button": the inspector's action row asks for `primary`. */
  readonly emphasis?: ButtonVariant
}

export function PdfReadButton({
  capability,
  onReadAttachment,
  attachmentRef,
  filePath,
  webUrl,
  onOpenFile,
  onOpenUrl,
  resolveAttachment,
  label,
  emphasis = 'outline',
  t,
  className,
  title,
  disabledReason,
  requireSessionForResolvedFile = false,
  variant = 'button',
}: PdfReadButtonProps) {
  const [resolving, setResolving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const targetRef = attachmentRef ?? (capability?.kind === 'file' ? capability.ref : undefined)
  const targetPath = filePath ?? (capability?.kind === 'file' ? capability.filePath : undefined)
  const targetWebUrl = webUrl ?? (capability?.kind === 'url' ? capability.url : undefined)

  useEffect(() => {
    setError(null)
  }, [attachmentRef, filePath, webUrl, capability])

  const openExternalUrl = (url: string) => {
    const webUrl = webUrlOf(url)
    if (webUrl === undefined) throw new Error(t('readErrorUrlBlocked'))
    if (onOpenUrl) onOpenUrl(webUrl)
    else window.open(webUrl, '_blank', 'noopener,noreferrer')
  }

  /**
   * Run one open action; a synchronous refusal from the host (the right
   * sidebar's session gate) degrades to the inline error the async resolve
   * path already shows, instead of an unhandled rejection.
   */
  const openWith = (open: () => void) => {
    try {
      open()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (resolving) return
    setError(null)

    if (onReadAttachment && targetRef) {
      setResolving(true)
      try {
        await onReadAttachment(targetRef)
      } catch (error) {
        setError(error instanceof Error ? error.message : String(error))
      } finally {
        setResolving(false)
      }
      return
    }
    // A web PDF opens in a new tab.
    if (targetWebUrl) {
      openWith(() => openExternalUrl(targetWebUrl))
      return
    }

    // A known local path goes straight to the sidebar reader.
    if (targetPath) {
      if (onOpenFile) openWith(() => onOpenFile(targetPath))
      return
    }

    // Otherwise, resolve the location via the Typert remote.
    const resolver = resolveAttachment
    if (targetRef && resolver) {
      setResolving(true)
      try {
        const res = await resolver(targetRef)
        if (res.ok) {
          if (res.value.kind === 'file') {
            const path = res.value.path
            if (path) {
              if (onOpenFile) openWith(() => onOpenFile(path))
              else if (requireSessionForResolvedFile) setError(t('libraryNoSessionForOpen'))
            } else {
              setError(t('pdfFileNotFound'))
            }
          } else if (res.value.kind === 'url' && res.value.url) {
            // Capture the narrowed URL: the closure outlives the narrowing.
            const url = res.value.url
            openWith(() => openExternalUrl(url))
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
  }

  const seatRef = useRef<HTMLSpanElement>(null)
  const displayLabel = t('readPdf')
  const accessibleLabel = label ?? displayLabel
  const tooltip = error ?? title ?? t('readPdfInSidebar')
  const unavailableReason =
    disabledReason ??
    (targetPath && !targetWebUrl && onOpenFile === undefined
      ? t('libraryNoSessionForOpen')
      : targetPath === undefined && targetRef !== undefined && resolveAttachment === undefined
        ? t('libraryNoSessionForOpen')
        : undefined)
  const disabled = resolving || unavailableReason !== undefined
  const toast =
    error === null ? null : (
      <Toast
        key={error}
        text={error}
        icon={<IconWarningOutlineRegular size={14} />}
        anchor={seatRef.current}
        onDone={() => setError(null)}
      />
    )

  if (variant === 'link') {
    return (
      <span ref={seatRef} className={css.seat}>
        <Tooltip label={unavailableReason ?? tooltip} side="bottom" delayMs={500} portal>
          <span className={css.tipSeat}>
            <button
              type="button"
              className={clsx(linkCss.link, className, resolving && css.resolving)}
              onClick={handleClick}
              aria-label={unavailableReason ?? accessibleLabel}
              aria-busy={resolving || undefined}
              disabled={disabled}
            >
              {resolving ? (
                <StateDot state="ongoing" size={14} className={linkCss.linkIcon} />
              ) : (
                <IconDeliverDocRegular className={linkCss.linkIcon} />
              )}
              {displayLabel}
            </button>
          </span>
        </Tooltip>
        {toast}
      </span>
    )
  }

  return (
    <span ref={seatRef} className={css.seat}>
      <Tooltip label={unavailableReason ?? tooltip} side="bottom" delayMs={500} portal>
        <span className={css.tipSeat}>
          <Button
            variant={emphasis}
            size="sm"
            className={clsx(className, resolving && css.resolving)}
            onClick={handleClick}
            aria-label={unavailableReason ?? accessibleLabel}
            aria-busy={resolving || undefined}
            disabled={disabled}
            icon={
              resolving ? (
                <StateDot state="ongoing" size={14} />
              ) : (
                <IconDeliverDocRegular size={14} />
              )
            }
          >
            {displayLabel}
          </Button>
        </span>
      </Tooltip>
      {toast}
    </span>
  )
}
