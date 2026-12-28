import { ZoteroRemoteService } from '../remote-service.js';
import type { ZoteroUrlPdfView } from '../contract.js';
/**
 * Cordis Service plugin providing `ctx.zoteroLibrary` and its Typert remote
 * endpoints: browse, collection path, search, item detail, citation/BibTeX
 * export, approved writes, and URL PDF read/release.
 */
import type { ZoteroCollectionPathRequestView, ZoteroCollectionPathResultView } from '../contract.js';
import type { Context } from '@deepseek-ai/cordis';
import { type ZoteroChildPageView, type ZoteroItemDetailView, type ZoteroJournalMetricsRefreshView, type ZoteroJournalMetricsRequestView, type ZoteroJournalMetricsView, type ZoteroLibraryBrowseRequestView, type ZoteroLibraryBrowseResultView, type ZoteroLibraryChangeView, type ZoteroLibraryChildPageRequestView, type ZoteroLibraryExportRequestView, type ZoteroLibraryExportResultView, type ZoteroLibraryWriteItemRequestView, type ZoteroLibraryWriteItemTagsRequestView, type ZoteroLibraryWriteItemCollectionsRequestView, type ZoteroLibraryWriteNoteRequestView, type ZoteroLibraryRestoreRequestView, type ZoteroLibraryCreateCollectionRequestView, type ZoteroLibraryRenameCollectionRequestView, type ZoteroLibraryCollectionDeletePreviewRequestView, type ZoteroLibraryCollectionDeletePreviewView, type ZoteroLibraryDeleteCollectionRequestView, type ZoteroLibraryItemTrashPreviewRequestView, type ZoteroLibraryItemTrashPreviewView, type ZoteroLibraryTrashItemRequestView, type ZoteroLibraryCreateItemRequestView, type ZoteroLibraryManageSavedSearchRequestView, type ZoteroLibraryWriteResultView, type ZoteroLibraryItemRequestView, type ZoteroLibrarySearchRequestView, type ZoteroSearchResultView } from '../contract.js';
import { type LibraryConfig } from './config.js';
declare module '@deepseek-ai/cordis' {
    interface Context {
        zoteroLibrary: ZoteroLibraryService;
    }
}
/** The library panel's host service: browse, search, item detail, child page, export, and journal metrics. */
export declare class ZoteroLibraryService extends ZoteroRemoteService {
    config: LibraryConfig;
    private readonly parentProofs;
    private readonly urlPdf;
    private readonly metrics;
    private readonly pdfFiles;
    private readonly reading;
    static readonly Config: import("@deepseek-ai/schemastery").default<Schemastery.ObjectS<NoInfer<{
        rightSidebarEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        listDensity: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
        titleLines: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
        detailExpandedSections: import("@deepseek-ai/schemastery").default<NoInfer<(string | number)[]>, NoInfer<(string | number)[]>, "volatile-defined">;
        localPdfOpenTarget: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
        urlPdfOpenTarget: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
        allowUrlPdfRead: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        journalMetricsEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        easyScholarSecretKeyRef: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        journalMetricListOrder: import("@deepseek-ai/schemastery").default<NoInfer<Schemastery.ObjectS<NoInfer<{
            international: import("@deepseek-ai/schemastery").default<(string | number)[], (string | number)[], "defined">;
            chineseCore: import("@deepseek-ai/schemastery").default<(string | number)[], (string | number)[], "defined">;
            dualPriority: import("@deepseek-ai/schemastery").default<string | number, string | number, "defined">;
            limit: import("@deepseek-ai/schemastery").default<string | number, string | number, "defined">;
        }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
            international: import("@deepseek-ai/schemastery").default<(string | number)[], (string | number)[], "defined">;
            chineseCore: import("@deepseek-ai/schemastery").default<(string | number)[], (string | number)[], "defined">;
            dualPriority: import("@deepseek-ai/schemastery").default<string | number, string | number, "defined">;
            limit: import("@deepseek-ai/schemastery").default<string | number, string | number, "defined">;
        }>>>, "volatile-defined">;
        journalMetricDetailFields: import("@deepseek-ai/schemastery").default<NoInfer<(string | number)[]>, NoInfer<(string | number)[]>, "volatile-defined">;
        reopenBehavior: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
        scopeChangeBehavior: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
        chatInsertContent: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
    }>>, Schemastery.ObjectT<NoInfer<{
        rightSidebarEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        listDensity: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
        titleLines: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
        detailExpandedSections: import("@deepseek-ai/schemastery").default<NoInfer<(string | number)[]>, NoInfer<(string | number)[]>, "volatile-defined">;
        localPdfOpenTarget: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
        urlPdfOpenTarget: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
        allowUrlPdfRead: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        journalMetricsEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
        easyScholarSecretKeyRef: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
        journalMetricListOrder: import("@deepseek-ai/schemastery").default<NoInfer<Schemastery.ObjectS<NoInfer<{
            international: import("@deepseek-ai/schemastery").default<(string | number)[], (string | number)[], "defined">;
            chineseCore: import("@deepseek-ai/schemastery").default<(string | number)[], (string | number)[], "defined">;
            dualPriority: import("@deepseek-ai/schemastery").default<string | number, string | number, "defined">;
            limit: import("@deepseek-ai/schemastery").default<string | number, string | number, "defined">;
        }>>>, NoInfer<Schemastery.ObjectT<NoInfer<{
            international: import("@deepseek-ai/schemastery").default<(string | number)[], (string | number)[], "defined">;
            chineseCore: import("@deepseek-ai/schemastery").default<(string | number)[], (string | number)[], "defined">;
            dualPriority: import("@deepseek-ai/schemastery").default<string | number, string | number, "defined">;
            limit: import("@deepseek-ai/schemastery").default<string | number, string | number, "defined">;
        }>>>, "volatile-defined">;
        journalMetricDetailFields: import("@deepseek-ai/schemastery").default<NoInfer<(string | number)[]>, NoInfer<(string | number)[]>, "volatile-defined">;
        reopenBehavior: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
        scopeChangeBehavior: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
        chatInsertContent: import("@deepseek-ai/schemastery").default<string | number, string | number, "volatile-defined">;
    }>>, "plain">;
    static readonly inject: string[];
    constructor(ctx: Context, config?: LibraryConfig);
    journalMetrics(request: ZoteroJournalMetricsRequestView, signal: AbortSignal): Promise<ZoteroJournalMetricsView>;
    refreshJournalMetrics(_request: Record<string, never>, signal: AbortSignal): Promise<ZoteroJournalMetricsRefreshView>;
    /** Read one existing URL attachment after independent user-reading authorization. */
    readUrlPdf(request: {
        ref: string;
    }, signal: AbortSignal): Promise<ZoteroUrlPdfView>;
    private readResolvedUrlPdf;
    releaseUrlPdf(request: {
        lease: string;
    }, signal: AbortSignal): Promise<{
        released: true;
    }>;
    /** Apply an explicit, version-bound scalar edit submitted by the panel owner. */
    writeItem(request: ZoteroLibraryWriteItemRequestView, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
    /** Apply explicit tag additions or removals from the owner-facing panel. */
    writeItemTags(request: ZoteroLibraryWriteItemTagsRequestView, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
    /** Apply owner-submitted membership changes using exact collection refs. */
    writeItemCollections(request: ZoteroLibraryWriteItemCollectionsRequestView, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
    /** Create a linked note from an explicit owner action in the Literature panel. */
    writeNote(request: ZoteroLibraryWriteNoteRequestView, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
    /** Restore a Trashed item and its child graph. */
    restoreItem(request: ZoteroLibraryRestoreRequestView, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
    /** Capture an item's child graph and versions before the owner confirms Trash. */
    previewItemTrash(request: ZoteroLibraryItemTrashPreviewRequestView, signal: AbortSignal): Promise<ZoteroLibraryItemTrashPreviewView>;
    /** Move only the item graph shown in the owner's confirmed Trash preview. */
    trashItem(request: ZoteroLibraryTrashItemRequestView, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
    /**
     * The exact parent chain of one collection, read fresh under the caller's
     * library version. Read-only and gated on the browse capability, because it
     * walks the same collection endpoints the browse listings do.
     * @param request - the library, the collection ref, and the version to prove.
     * @param signal - caller cancellation.
     * @returns the rows from root to target and the version they were read at.
     */
    collectionPath(request: ZoteroCollectionPathRequestView, signal: AbortSignal): Promise<ZoteroCollectionPathResultView>;
    /**
     * The panel's page size is the request's, clamped to the core read bounds:
     * the panel consumes the same provider limits the tools honor, so a lowered
     * `maxBrowseResults`/`maxSearchResults` narrows its pages. The view echoes
     * the effective size for the client's pager.
     */
    browse(request: ZoteroLibraryBrowseRequestView, signal: AbortSignal): Promise<ZoteroLibraryBrowseResultView>;
    search(request: ZoteroLibrarySearchRequestView, signal: AbortSignal): Promise<ZoteroSearchResultView>;
    libraryChanges(_request: Record<string, never>, signal: AbortSignal): AsyncGenerator<ZoteroLibraryChangeView>;
    item(request: ZoteroLibraryItemRequestView, signal: AbortSignal): Promise<ZoteroItemDetailView>;
    childPage(request: ZoteroLibraryChildPageRequestView, signal: AbortSignal): Promise<ZoteroChildPageView>;
    /**
     * Export the requested refs as citations, a bibliography, or a translator
     * format. The panel renders the rendered text only: it takes the provider's
     * text arm through `service.exportText`, so no per-document itemization
     * runs. The live `maxExportRefs` cap refuses an over-long list with the
     * same message the tool uses, and style/locale are forwarded only when the
     * panel supplied them so the export domain's configured defaults apply.
     * The cap check rides the Remote boundary so the panel receives the same
     * stable `ZOTERO_INVALID_ARGUMENT` the tool reports, not a generic gateway
     * error.
     */
    export(request: ZoteroLibraryExportRequestView, signal: AbortSignal): Promise<ZoteroLibraryExportResultView>;
    /** Create a collection in the Literature panel. */
    createCollection(request: ZoteroLibraryCreateCollectionRequestView, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
    /** Rename the collection selected in the Literature panel. */
    renameCollection(request: ZoteroLibraryRenameCollectionRequestView, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
    /** Capture the exact collection subtree before the owner confirms deletion. */
    previewCollectionDelete(request: ZoteroLibraryCollectionDeletePreviewRequestView, signal: AbortSignal): Promise<ZoteroLibraryCollectionDeletePreviewView>;
    /** Delete only the collection subtree shown in the owner's confirmed preview. */
    deleteCollection(request: ZoteroLibraryDeleteCollectionRequestView, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
    /** Create a bibliographic item in the Literature panel. */
    createItem(request: ZoteroLibraryCreateItemRequestView, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
    /** Create, rename, or remove a saved search in the Literature panel. */
    manageSavedSearch(request: ZoteroLibraryManageSavedSearchRequestView, signal: AbortSignal): Promise<ZoteroLibraryWriteResultView>;
}
export default ZoteroLibraryService;
//# sourceMappingURL=service.d.ts.map