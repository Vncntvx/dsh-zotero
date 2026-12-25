/**
 * Open one evidence target in the reader, with the same resolution and URL-PDF
 * fallback the literature trail uses.
 *
 * The chat answer-to-source action and the trail share this helper so a
 * passage always opens through one path: resolve the attachment, open the
 * session reader with the evidence target, or download an authorized URL PDF
 * and hand its lease to the reader tab. The helper is read-only; it never
 * writes the library.
 */

import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import { fileAddressFor } from '@deepseek-ai/dsh-util-workspace-path'
import type { ZoteroAttachmentLocationView, ZoteroUrlPdfView } from '../../contract.ts'
import type { LibraryPreferences } from '../../library-preferences.ts'
import type { PdfEvidenceTarget } from '../../contract.ts'
import type { ReaderOpener } from '../reader/register.ts'
import { ClientFailure } from '../error-text.ts'
import type { ZoteroLocaleKey } from '../locales.ts'

/** The subset of a surface face the evidence opener needs. */
export interface EvidenceOpenPorts {
  readonly openResource?: (url: string) => void
  readonly resolveAttachment?: (
    ref: string,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroAttachmentLocationView>>
  readonly openReader?: ReaderOpener
  readonly readUrlPdf?: (
    request: { ref: string },
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroUrlPdfView>>
  readonly releaseUrlPdf?: (lease: string) => Promise<void>
  readonly trackPdf?: (
    address: string,
    lease: string,
    ref: string,
    location?: ZoteroAttachmentLocationView,
  ) => void
  readonly forgetPdf?: (address: string) => void
  readonly discardPdf?: (address: string, lease: string) => Promise<void>
  readonly libraryPreferences?: () => LibraryPreferences | undefined
  readonly canReadUrlPdf: boolean
  readonly requireReader?: boolean
  readonly labels: {
    readonly fileNotFound: ZoteroLocaleKey
    readonly urlDisabled: ZoteroLocaleKey
    readonly readerUnavailable: ZoteroLocaleKey
  }
}

/**
 * Open one evidence target for the session's current attachment.
 * @param ports - the surface's remote and reader ports.
 * @param sessionId - the session that owns the reader tab.
 * @param cwd - the session workspace root used in file addresses.
 * @param ref - the attachment or item ref to resolve.
 * @param evidence - optional quote, page region, or artifact region to locate.
 * @param signal - caller cancellation.
 * @returns resolves after the reader tab or file view is opened.
 */
export async function openEvidenceTarget(
  ports: EvidenceOpenPorts,
  sessionId: SessionId,
  cwd: string | undefined,
  ref: string,
  evidence: PdfEvidenceTarget | undefined,
  signal: AbortSignal = new AbortController().signal,
): Promise<void> {
  const { openResource, resolveAttachment, openReader, labels } = ports
  if (openResource === undefined || resolveAttachment === undefined)
    throw new ClientFailure(labels.readerUnavailable)
  signal.throwIfAborted()
  const location = await resolveAttachment(ref, signal)
  signal.throwIfAborted()
  if (!location.ok) throw location.error
  if (location.value.kind === 'file') {
    if (!location.value.path) throw new ClientFailure(labels.fileNotFound)
    if (
      openReader !== undefined &&
      (await openReader(sessionId, location.value, 'sidebar', signal, { evidence }))
    )
      return
    signal.throwIfAborted()
    if (ports.requireReader) throw new ClientFailure(labels.readerUnavailable)
    openResource(fileAddressFor(sessionId, cwd, location.value.path))
    return
  }
  const preferences = ports.libraryPreferences?.()
  if (!preferences?.allowUrlPdfRead) throw new ClientFailure(labels.urlDisabled)
  const trackPdf = ports.trackPdf
  if (
    !ports.canReadUrlPdf ||
    ports.readUrlPdf === undefined ||
    trackPdf === undefined ||
    ports.releaseUrlPdf === undefined ||
    (ports.requireReader && openReader === undefined)
  )
    throw new ClientFailure(labels.readerUnavailable)
  const pdf = await ports.readUrlPdf({ ref }, signal)
  if (!pdf.ok) throw pdf.error
  let address: string | undefined
  let retained = false
  try {
    signal.throwIfAborted()
    if (ports.requireReader && openReader !== undefined) {
      const downloaded: ZoteroAttachmentLocationView = {
        ...location.value,
        ref: pdf.value.ref,
        contentType: 'application/pdf',
        kind: 'file',
        path: pdf.value.path,
      }
      retained = await openReader(sessionId, downloaded, 'sidebar', signal, {
        evidence,
        bindDownloadedPdf: (target) => {
          trackPdf(target, pdf.value.lease, pdf.value.ref, downloaded)
          address = target
        },
      })
      if (!retained) throw new ClientFailure(labels.readerUnavailable)
    } else {
      const target = fileAddressFor(sessionId, cwd, pdf.value.path)
      trackPdf(target, pdf.value.lease, pdf.value.ref)
      address = target
      openResource(target)
      retained = true
    }
  } finally {
    if (!retained) {
      if (address !== undefined && ports.discardPdf !== undefined) {
        await ports.discardPdf(address, pdf.value.lease)
      } else {
        if (address !== undefined) ports.forgetPdf?.(address)
        await ports.releaseUrlPdf(pdf.value.lease)
      }
    }
  }
}
