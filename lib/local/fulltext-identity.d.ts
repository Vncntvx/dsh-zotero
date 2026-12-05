/** Resolve a local document's attachment and parent from actual Zotero metadata. */
import type { ZoteroHttpClient } from '../http-client.js';
import type { SupportedLocalLibrary, ZoteroFulltextItem } from '../types.js';
import type { LocalApiLimits } from './limits.js';
export interface FulltextIdentity {
    readonly serverId: string | undefined;
    readonly attachmentRef: string;
    readonly attachmentContentType?: string;
    readonly item?: ZoteroFulltextItem;
    readonly collectionKeys?: readonly string[];
}
/** Resolve active attachment rows and their bibliographic parents at one library revision. */
export declare function parsedFulltextIdentities(deps: {
    client: ZoteroHttpClient;
    limits: LocalApiLimits;
}, library: SupportedLocalLibrary, refs: readonly string[], serverId: string, signal: AbortSignal): Promise<{
    entries: ReadonlyMap<string, FulltextIdentity>;
    libraryVersion?: number;
}>;
export declare function fulltextIdentityOf(client: ZoteroHttpClient, attachment: string, signal?: AbortSignal, activeOnly?: boolean): Promise<FulltextIdentity>;
//# sourceMappingURL=fulltext-identity.d.ts.map