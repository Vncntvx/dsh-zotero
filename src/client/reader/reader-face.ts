import type { ContextMenus } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {
  ZoteroArtifactRegionTextView,
  ZoteroArtifactTextRegion,
  ZoteroItemDetailView,
  ZoteroLibraryWriteResultView,
  ZoteroReaderAnnotationsRequest,
  ZoteroReaderAnnotationsView,
  ZoteroReaderCreateAnnotationsRequest,
  ZoteroReaderCreateAnnotationsView,
  ZoteroReaderDeleteAnnotationRequest,
  ZoteroReaderDetailsRequest,
  ZoteroReaderNoteRequest,
  ZoteroReaderNoteView,
  ZoteroReaderTranslateRequest,
  ZoteroReaderWriteNoteRequest,
  ZoteroReaderUpdateAnnotationRequest,
} from '../../contract.ts'
import type { PdfQuoteSource } from '../../reader/evidence.ts'
import type { ParsedPassage } from '../parsed-tab.ts'
import type { ReaderCitationOptions } from './ReaderCitationCopy.tsx'
import type { ReaderReviews } from './ReaderQuote.tsx'
import type { mountPdf } from './pdf-runtime.ts'
import type { createReadingHistory } from './reading-history.ts'
import type { ReaderTranslationPreferences } from '../../contract.ts'

export interface ReaderTabFace {
  defaultCaptureWatermark?: () => boolean
  /** New-annotation color, initial fit mode, initial panels, and capture scale. */
  readerDefaults?: () => {
    readonly annotationColor: string
    readonly fitMode: 'width' | 'page'
    readonly panel: 'none' | 'outline' | 'annotations'
    readonly captureScale: number
  }
  contextMenus?: ContextMenus
  notify?: (text: string, tone?: 'success') => void
  translationPreferences?: {
    readonly getSnapshot: () => ReaderTranslationPreferences
    readonly subscribe: (listener: () => void) => () => void
  }
  resolve: (
    ref: string,
    signal: AbortSignal,
    sessionId?: SessionId,
  ) => Promise<{ path: string; ref: string; parentRef?: string; contentType: string }>
  read: (
    sessionId: SessionId,
    path: string,
    signal: AbortSignal,
  ) => Promise<Parameters<typeof mountPdf>[1]>
  readTextAttachment: (
    sessionId: SessionId,
    ref: string,
    signal: AbortSignal,
  ) => Promise<{
    readonly format: 'html' | 'markdown' | 'text'
    readonly data: Uint8Array<ArrayBuffer>
    readonly eof: boolean
    readonly parentRef?: string
  }>
  load: () => Promise<{ mountPdf: typeof mountPdf }> | undefined
  openProtocol: (url: string) => Promise<boolean>
  history: ReturnType<typeof createReadingHistory>
  reviews?: ReaderReviews
  openParsedPassage?: (
    sessionId: SessionId,
    source: PdfQuoteSource,
    selection: Pick<ParsedPassage, 'quote' | 'region'>,
    signal: AbortSignal,
  ) => Promise<boolean>
  readParsedText?: (
    sessionId: SessionId,
    source: PdfQuoteSource,
    regions: readonly ZoteroArtifactTextRegion[],
    signal: AbortSignal,
  ) => Promise<ZoteroArtifactRegionTextView | undefined>
  details: (
    request: ZoteroReaderDetailsRequest,
    signal: AbortSignal,
  ) => Promise<ZoteroItemDetailView>
  readTitle?: (
    request: import('../../contract.ts').ZoteroReaderTitleRequest,
    signal: AbortSignal,
  ) => Promise<string>
  readNote: (request: ZoteroReaderNoteRequest, signal: AbortSignal) => Promise<ZoteroReaderNoteView>
  readNoteImage?: (
    sessionId: SessionId,
    noteRef: string,
    imageRef: string,
    signal: AbortSignal,
  ) => Promise<Blob>
  translate: (request: ZoteroReaderTranslateRequest, signal: AbortSignal) => Promise<string>
  writeNote: (
    request: ZoteroReaderWriteNoteRequest,
    signal: AbortSignal,
  ) => Promise<ZoteroLibraryWriteResultView>
  citationCopy?: ReaderCitationOptions
  annotations: (
    request: ZoteroReaderAnnotationsRequest,
    signal: AbortSignal,
  ) => Promise<ZoteroReaderAnnotationsView>
  updateAnnotation: (
    request: ZoteroReaderUpdateAnnotationRequest,
    signal: AbortSignal,
  ) => Promise<ZoteroLibraryWriteResultView>
  createAnnotations: (
    request: ZoteroReaderCreateAnnotationsRequest,
    signal: AbortSignal,
  ) => Promise<ZoteroReaderCreateAnnotationsView>
  deleteAnnotation: (
    request: ZoteroReaderDeleteAnnotationRequest,
    signal: AbortSignal,
  ) => Promise<ZoteroLibraryWriteResultView>
}
