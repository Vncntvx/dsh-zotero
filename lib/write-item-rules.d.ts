/**
 * The item-shape rules both ends of an item create or update enforce: the
 * tool end before the plan card, the domain end for any caller that reaches
 * the domain without that tool. One implementation per rule and one wording
 * per refusal, so the two ends never drift.
 */
import { ZOTERO_UPDATABLE_ANNOTATION_FIELDS } from './constants.js';
import type { ZoteroCreatableItemType, ZoteroCreator, ZoteroUpdatableItemField, ZoteroScalarEdit, ZoteroBatchItemsRequest } from './types.js';
type UpdateField = ZoteroUpdatableItemField | (typeof ZOTERO_UPDATABLE_ANNOTATION_FIELDS)[number];
/** Reject repeated targets within one batch operation. */
export declare function requireUniqueBatchItemKey(seen: Set<string>, key: string, operation: 'delete' | 'update'): void;
/** Refuse an update that carries no mutation before approval or source I/O. */
export declare function requireUpdateField(fields: Readonly<Record<string, unknown>>): void;
export declare function requireWriteSelection(name: string, values: readonly unknown[]): void;
/** Refuse an item type outside the closed creation whitelist. */
export declare function requireCreatableItemType(value: string): ZoteroCreatableItemType;
/** Refuse an item create that carries neither a title nor a URL. */
export declare function requireTitleOrUrl(title: string, url: string): void;
/**
 * Validate one creator entry and shape its wire form: a blank `creatorType`
 * and an entry that names no usable name field are refusals; a non-empty
 * `name` wins over the `firstName`/`lastName` pair, and empty parts are
 * dropped instead of sent as blank strings.
 */
export declare function normalizeCreator(creator: ZoteroCreator, index: number): ZoteroCreator;
/** Refuse an ordinary item update field outside the closed updatable set. */
export declare function requireUpdatableField(field: string): asserts field is ZoteroUpdatableItemField;
export declare function hasScalarEdit(input: Partial<ZoteroScalarEdit>): boolean;
export declare function isMetadataBatch(input: ZoteroBatchItemsRequest): boolean;
export declare function scalarEdit(input: {
    set?: Record<string, unknown>;
    clear?: readonly string[];
    expectedVersion?: number;
}): ZoteroScalarEdit;
export declare function validateItemUpdateFields(set: Record<string, unknown> | undefined, annotation: boolean, expectedVersion: number | undefined, hasTagChanges?: boolean): [UpdateField, string][];
/** Zotero's wire name for one updatable field (`doi` rides as `DOI`). */
export declare function wireFieldOf(field: UpdateField): string;
export {};
//# sourceMappingURL=write-item-rules.d.ts.map