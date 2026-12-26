/**
 * Function-plugin entry (`dsh-zotero/cordis`) for an explicit Loader row or a
 * third-party Cordis composition. The shipped bundle uses the package-root
 * service class instead, because the web client graph resolves only the bare
 * package name.
 *
 * `name` is part of the published entry identity and stays `'dsh-zotero'`
 * even if the class name changes. `inject` and `Config` are owned by
 * {@link ZoteroService}, not by this wrapper.
 */
import type { Context } from '@deepseek-ai/cordis';
import type { Config as ZoteroConfig, Options } from './config.js';
export declare const name = "dsh-zotero";
export declare const inject: string[];
export declare const Config: import("@deepseek-ai/schemastery").default<Schemastery.ObjectS<NoInfer<{
    maxInlineResultTokens: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxInlineResultBytes: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    baseUrl: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
    provider: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
    timeoutMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxInFlightRequests: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxSearchResults: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxNoteScanRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    searchConcurrency: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxEvidenceChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxEvidencePassages: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxNoteChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxNoteRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxAnnotationRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxAttachmentRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    fulltextChunkWords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxFulltextChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    fulltextWindowChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    retrieveAttachmentCap: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    graphConcurrency: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxResponseBytes: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxExportChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxExportRefs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxBrowseResults: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxChangesResults: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    scopeListingTtlMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    defaultStyle: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
    defaultLocale: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
    writeEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    userWriteEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    writePersistKey: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    writeNoteMaxChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    writeFieldMaxChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    writeListMaxItems: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    writeAuthorizeDeadlineMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    webEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    researchEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    researchSkills: import("@deepseek-ai/schemastery").default<NoInfer<string[]>, NoInfer<string[]>, "volatile-defined">;
    enableRunInBackground: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    promoteOnTimeout: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    foregroundWaitMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    debug: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    maxInlineResultTokens: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxInlineResultBytes: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    baseUrl: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
    provider: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
    timeoutMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxInFlightRequests: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxSearchResults: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxNoteScanRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    searchConcurrency: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxEvidenceChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxEvidencePassages: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxNoteChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxNoteRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxAnnotationRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxAttachmentRecords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    fulltextChunkWords: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxFulltextChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    fulltextWindowChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    retrieveAttachmentCap: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    graphConcurrency: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxResponseBytes: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxExportChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxExportRefs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxBrowseResults: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    maxChangesResults: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    scopeListingTtlMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    defaultStyle: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
    defaultLocale: import("@deepseek-ai/schemastery").default<string, string, "volatile-defined">;
    writeEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    userWriteEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    writePersistKey: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    writeNoteMaxChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    writeFieldMaxChars: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    writeListMaxItems: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    writeAuthorizeDeadlineMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    webEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    researchEnabled: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    researchSkills: import("@deepseek-ai/schemastery").default<NoInfer<string[]>, NoInfer<string[]>, "volatile-defined">;
    enableRunInBackground: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    promoteOnTimeout: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
    foregroundWaitMs: import("@deepseek-ai/schemastery").default<number, number, "volatile-defined">;
    debug: import("@deepseek-ai/schemastery").default<boolean, boolean, "volatile-defined">;
}>>, "plain">;
/** Construct the Zotero service inside the Loader-owned plugin fiber. */
export declare function apply(ctx: Context, config?: ZoteroConfig | Options): void;
//# sourceMappingURL=cordis.d.ts.map