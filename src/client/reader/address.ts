import { refFieldsOf } from '../../ref-grammar.ts'
import { isPdfContentType } from '../../media-types.ts'
import type {
  PdfArtifactEvidence,
  PdfEvidenceQuote,
  PdfPageRegion,
  TextRange,
} from '../../contract.ts'
import type { HistoricalTextCitation } from './historical-citations.ts'
import type {
  SidebarRightNavigationParams,
  SidebarRightResourceParamsMap,
} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'

export const READER_TAB_KIND = 'zotero-reader'
const PREFIX = 'dsh-resource://zotero-reader/'
export const READER_TAB_PATTERN = `${PREFIX}**`
type ReaderTargetKind = 'attachment' | 'note' | 'text'

declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightResourceParamsMap {
    'zotero-reader': {
      readonly title?: string
      readonly position?: PdfPageRegion
      readonly evidenceQuote?: PdfEvidenceQuote
      readonly artifactEvidence?: PdfArtifactEvidence
      readonly expectedFingerprint?: string
      readonly noteVersion?: number
      readonly noteQuote?: string
      readonly noteRange?: TextRange
      readonly textCitation?: Pick<
        HistoricalTextCitation,
        'documentType' | 'textRange' | 'fingerprint' | 'textPrefix'
      >
    }
  }
}

export function readerAddress(
  sessionId: string,
  ref: string,
  kind: ReaderTargetKind = 'attachment',
): string {
  return `${PREFIX}${encodeURIComponent(sessionId)}/${kind === 'attachment' ? '' : `${kind}/`}${encodeURIComponent(ref)}`
}

/**
 * Returns the reader tab address for an attachment. PDFs use the bare
 * attachment kind; HTML, Markdown, and plain text use the `text` kind.
 */
export function readerAttachmentAddress(
  sessionId: string,
  ref: string,
  contentType: string,
): string {
  return readerAddress(sessionId, ref, isPdfContentType(contentType) ? 'attachment' : 'text')
}

export function readerTarget(
  address: string,
): { sessionId: string; ref: string; kind: ReaderTargetKind } | undefined {
  if (!address.startsWith(PREFIX)) return undefined
  const segments = address.slice(PREFIX.length).split('/')
  const kind =
    segments.length === 3 && (segments[1] === 'note' || segments[1] === 'text')
      ? segments[1]
      : 'attachment'
  const encodedRef = segments.at(-1)
  if (!segments[0] || !encodedRef) return undefined
  try {
    const sessionId = decodeURIComponent(segments[0])
    const ref = decodeURIComponent(encodedRef)
    if (
      refFieldsOf(ref)?.kind !== (kind === 'note' ? 'item' : 'attachment') ||
      readerAddress(sessionId, ref, kind) !== address
    )
      return undefined
    return { sessionId, ref, kind }
  } catch {
    return undefined
  }
}

/** Reader tab navigation parameters. */
export type ReaderNavigationParams = SidebarRightResourceParamsMap['zotero-reader']

/**
 * Return this plugin's reader parameters when `address` belongs to a reader
 * tab, matching the sidebar contract.
 * @param address - navigation address the params were opened with.
 * @param params - untyped navigation parameter union from the host tab.
 * @returns the typed reader parameters, or undefined for another resource.
 */
export function readerNavigationParams(
  address: string,
  params: SidebarRightNavigationParams | undefined,
): ReaderNavigationParams | undefined {
  return readerTarget(address) === undefined
    ? undefined
    : (params as ReaderNavigationParams | undefined)
}
