/**
 * Create, update and delete Zotero note items.
 * @module dsh-zotero/local/write-notes
 */
import type { ZoteroCreateNoteCommittedOutcome, ZoteroCreateNoteRequest, ZoteroModifyNoteRequest, ZoteroUpdateNoteRequest, ZoteroUpdateNoteResult, ZoteroWriteCommittedUnverified } from '../types.js';
import type { WriteDomainDeps } from './write-deps.js';
export declare function createNote(deps: WriteDomainDeps, request: ZoteroCreateNoteRequest, signal?: AbortSignal): Promise<ZoteroCreateNoteCommittedOutcome>;
export declare function updateNote(deps: WriteDomainDeps, request: ZoteroUpdateNoteRequest, signal?: AbortSignal): Promise<ZoteroUpdateNoteResult | ZoteroWriteCommittedUnverified>;
export declare function modifyNote(deps: WriteDomainDeps, request: ZoteroModifyNoteRequest, signal?: AbortSignal): Promise<ZoteroUpdateNoteResult | ZoteroWriteCommittedUnverified>;
//# sourceMappingURL=write-notes.d.ts.map