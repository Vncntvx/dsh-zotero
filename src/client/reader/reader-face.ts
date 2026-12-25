import type { ContextMenus } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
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
import type { PdfQuoteSource } from '../../contract.ts'
import type { ParsedPassage } from '../parsed-tab.ts'
import type { ReaderCitationOptions } from './ReaderCitationCopy.tsx'
import type { ReaderReviewSource } from './ReaderQuote.tsx'
import type { mountPdf } from './pdf-runtime.ts'
import type { HistoryEntry, ReadingHistoryPersistence } from './reading-history.ts'
import type { NoteDraftRepository } from './note-draft.ts'
import type { ReaderTabTitles } from './tab-title.ts'
import type { CitationHistoryCache } from './historical-citations.ts'
import type { ReaderTranslationPreferences } from '../../contract.ts'

/**
 * The reading-history mutations the reader surface performs. Visits travel
 * through the slot `hooks` compartment; the face exposes mutation methods and
 * the current snapshot only.
 */
export interface ReaderHistoryFace {
  /** Record a visit for the document the reader shows. */
  readonly save: (entry: HistoryEntry) => void
  /** The stored reading position of a document, when one was recorded. */
  readonly restore: (ref: string, fingerprint: string) => HistoryEntry | undefined
  /** Re-read the persisted history. */
  readonly refresh: () => void
  /** Forget the persisted history. */
  readonly reset: () => void
  /** Backfill parent titles onto stored visits. */
  readonly rememberTitles: (titles: ReadonlyMap<string, string>) => void
  /** The visits published right now; the subscription stays in the slot. */
  readonly currentVisits: () => readonly HistoryEntry[]
  /** The persistence state of a published visits snapshot. */
  readonly persistenceOf: (snapshot: readonly HistoryEntry[]) => ReadingHistoryPersistence
}

export interface ReaderTabFace {
  /**
   * Slot-bound sources. The renderer binds every member to a `use<Name>`
   * selector hook, so a component never owns the subscription.
   */
  hooks: {
    /** The published reading-history visits. */
    readonly visits: HostObservable<readonly HistoryEntry[]>
    /** The active translation preferences. */
    readonly translationPreferences: HostObservable<ReaderTranslationPreferences>
  }
  /**
   * Slot-bound keyed sources. The renderer binds every member to a
   * `use<Name>(key, selector?)` selector hook over one session's data.
   */
  keyedHooks: {
    /** The quote review sources of one session. */
    readonly review: (key: string) => HostObservable<readonly ReaderReviewSource[]> | undefined
  }
  /** Reader-scope registries injected into the tab and citation surfaces. */
  drafts: NoteDraftRepository
  titles: ReaderTabTitles
  citations: CitationHistoryCache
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
  history: ReaderHistoryFace
  /** Injected mutation seat for the quote review store. */
  addReview?: (
    sessionId: SessionId,
    change: (entries: readonly ReaderReviewSource[]) => readonly ReaderReviewSource[],
  ) => void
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
