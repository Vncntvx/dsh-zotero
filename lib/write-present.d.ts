/**
 * Shared presentation for write tools and write presentation schemas.
 */
import type { ContentBlock } from '@deepseek-ai/dsh-llm';
import type { JsonValue } from '@deepseek-ai/dsh-util-values';
import type { ToolResult, ToolResultView } from '@deepseek-ai/dsh-tools';
import type { ZoteroWriteCommittedUnverified, ZoteroWriteDeclined } from './types.js';
/**
 * The completed-result metadata as a record: undefined for failed calls
 * (which keep the raw error content), for absent metadata on nested code
 * dispatch or malformed replay records, and for non-object shapes. Every
 * `presentResult` funnels through here so the completed card falls back to
 * the generic card the same way on every tool.
 * @param result - the settled tool result.
 * @returns the metadata record, or undefined for the generic fallback.
 */
export declare function metaRecordOf(result: ToolResult): Record<string, unknown> | undefined;
/**
 * The declined-write content names the approval stage when recorded. Older
 * outcomes without a stage use neutral wording rather than guessing what the
 * user saw.
 * @returns the single declined text block.
 */
export declare function renderDeclined(value?: Partial<ZoteroWriteDeclined>): ContentBlock[];
/**
 * The output-schema variant for the non-retryable committed-unverified
 * outcome every non-idempotent create (note, item, collection) can report.
 * One copy: the retry-safety contract the schema expresses must not drift
 * between tools.
 */
export declare const COMMITTED_UNVERIFIED_VARIANT: {
    readonly type: 'object';
    readonly additionalProperties: false;
    readonly properties: {
        readonly kind: {
            readonly type: 'string';
            readonly enum: readonly ['committed-unverified'];
            readonly required: true;
        };
        readonly committed: {
            readonly type: 'boolean';
            readonly enum: readonly [true];
            readonly required: true;
        };
        readonly retryable: {
            readonly type: 'boolean';
            readonly enum: readonly [false];
            readonly required: true;
        };
        readonly reason: {
            readonly type: 'string';
            readonly enum: readonly ['saved-state-unverified', 'commit-unknown', 'receipt-unknown'];
            readonly required: true;
        };
        readonly ref: {
            readonly type: 'string';
        };
        readonly key: {
            readonly type: 'string';
        };
        readonly version: {
            readonly type: 'integer';
        };
        readonly libraryVersion: {
            readonly type: 'integer';
        };
        readonly parentRef: {
            readonly type: 'string';
        };
        readonly completedRefs: {
            readonly type: 'array';
            readonly items: {
                readonly type: 'string';
            };
        };
        readonly serverId: {
            readonly type: 'string';
            readonly required: true;
        };
    };
};
/** The fields the shared committed-unverified render and meta read. */
interface CommittedUnverifiedLike {
    readonly kind: 'committed-unverified';
    readonly reason: 'saved-state-unverified' | 'commit-unknown' | 'receipt-unknown';
    readonly ref?: string;
    readonly key?: string;
    readonly version?: number;
    readonly libraryVersion?: number;
    readonly parentRef?: string;
    readonly completedRefs?: readonly string[];
    readonly serverId?: string;
}
/**
 * Render the committed-unverified receipt: what Zotero may have done (the
 * past verb differs per create), the identity hint when the response carried
 * one, and the reconciliation instruction, never a retry.
 */
export declare function renderCommittedUnverified(value: CommittedUnverifiedLike, objectName: string, pastVerb: 'committed' | 'created' | 'updated' | 'deleted'): ContentBlock[];
/**
 * The result-card titles for one create tool: declined, the two
 * committed-unverified reasons, and the applied receipt with its ref.
 */
export declare function presentCreateResultView(noun: string, pastVerb: 'committed' | 'created', result: ToolResult): ToolResultView | undefined;
/** The presentation meta the create tools project for the Sources panel. */
export declare function createWritePresentationMeta(value: {
    kind: 'applied';
    ref: string;
    key: string;
    version: number;
} | CommittedUnverifiedLike | ZoteroWriteDeclined): JsonValue;
/**
 * The presentation meta the two list-update tools (tags, membership)
 * project: the change counts ride the applied arm so the Sources panel can
 * summarize the diff without re-reading the lists.
 */
export declare function listUpdatePresentationMeta(value: {
    kind: 'applied';
    ref: string;
    version: number;
    added: readonly unknown[];
    removed: readonly unknown[];
} | CommittedUnverifiedLike | ZoteroWriteDeclined): JsonValue;
/** The closing line of every write receipt: the library version and its serving instance. */
export declare function libraryVersionLine(value: {
    libraryVersion: number;
    serverId?: string;
}): string;
export declare const DECLINED_OUTPUT_SCHEMA: {
    readonly type: 'object';
    readonly additionalProperties: false;
    readonly properties: {
        readonly kind: {
            readonly type: 'string';
            readonly enum: readonly ['declined'];
            readonly required: true;
        };
        readonly stage: {
            readonly type: 'string';
            readonly enum: readonly ['session-approval', 'plan-review'];
        };
        readonly feedback: {
            readonly type: 'string';
        };
    };
};
/**
 * The properties every `applied` write receipt carries: the verdict, the
 * written object's ref and post-write version, and the library version the
 * write advanced to with its serving instance. Every write tool's applied
 * variant spreads this list and adds only what its own object reports, so a
 * field added to the envelope arrives in every receipt at once. A tool whose
 * contract requires a field the envelope leaves optional (a creation always
 * advances the library version) re-states just that property after the spread.
 */
export declare const APPLIED_ENVELOPE_PROPERTIES: {
    readonly kind: {
        readonly type: 'string';
        readonly enum: readonly ['applied'];
        readonly required: true;
    };
    readonly ref: {
        readonly type: 'string';
        readonly required: true;
    };
    readonly version: {
        readonly type: 'integer';
        readonly required: true;
    };
    readonly libraryVersion: {
        readonly type: 'integer';
    };
    readonly serverId: {
        readonly type: 'string';
    };
};
/** Shared creation result for local item creation and the Scholarly write bridge. */
export declare const CREATED_ITEM_VARIANT: {
    readonly type: 'object';
    readonly additionalProperties: false;
    readonly properties: {
        readonly kind: {
            readonly type: 'string';
            readonly enum: readonly ['applied'];
            readonly required: true;
        };
        readonly ref: {
            readonly type: 'string';
            readonly required: true;
        };
        readonly version: {
            readonly type: 'integer';
            readonly required: true;
        };
        readonly serverId: {
            readonly type: 'string';
        };
        readonly key: {
            readonly type: 'string';
            readonly required: true;
        };
        readonly itemType: {
            readonly type: 'string';
            readonly required: true;
        };
        readonly title: {
            readonly type: 'string';
        };
        readonly tags: {
            readonly type: 'array';
            readonly items: {
                readonly type: 'string';
            };
        };
        readonly collections: {
            readonly type: 'array';
            readonly items: {
                readonly type: 'string';
            };
        };
        readonly libraryVersion: {
            readonly type: 'integer';
            readonly required: true;
        };
    };
};
export declare const UPDATE_ITEM_TAGS_OUTPUT_SCHEMA: {
    readonly oneOf: readonly [{
        readonly type: 'object';
        readonly additionalProperties: false;
        readonly properties: {
            readonly kind: {
                readonly type: 'string';
                readonly enum: readonly ['declined'];
                readonly required: true;
            };
            readonly stage: {
                readonly type: 'string';
                readonly enum: readonly ['session-approval', 'plan-review'];
            };
            readonly feedback: {
                readonly type: 'string';
            };
        };
    }, {
        readonly type: 'object';
        readonly additionalProperties: false;
        readonly properties: {
            readonly kind: {
                readonly type: 'string';
                readonly enum: readonly ['committed-unverified'];
                readonly required: true;
            };
            readonly committed: {
                readonly type: 'boolean';
                readonly enum: readonly [true];
                readonly required: true;
            };
            readonly retryable: {
                readonly type: 'boolean';
                readonly enum: readonly [false];
                readonly required: true;
            };
            readonly reason: {
                readonly type: 'string';
                readonly enum: readonly ['saved-state-unverified', 'commit-unknown', 'receipt-unknown'];
                readonly required: true;
            };
            readonly ref: {
                readonly type: 'string';
            };
            readonly key: {
                readonly type: 'string';
            };
            readonly version: {
                readonly type: 'integer';
            };
            readonly libraryVersion: {
                readonly type: 'integer';
            };
            readonly parentRef: {
                readonly type: 'string';
            };
            readonly completedRefs: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
            };
            readonly serverId: {
                readonly type: 'string';
                readonly required: true;
            };
        };
    }, {
        readonly type: 'object';
        readonly additionalProperties: false;
        readonly properties: {
            readonly kind: {
                readonly type: 'string';
                readonly enum: readonly ['applied'];
                readonly required: true;
            };
            readonly ref: {
                readonly type: 'string';
                readonly required: true;
            };
            readonly serverId: {
                readonly type: 'string';
            };
            readonly version: {
                readonly type: 'integer';
                readonly required: true;
                readonly description: "The item's version after the update (or the read version when unchanged).";
            };
            readonly added: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
                readonly required: true;
            };
            readonly removed: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
                readonly required: true;
            };
            readonly unchanged: {
                readonly type: 'boolean';
                readonly required: true;
            };
            readonly libraryVersion: {
                readonly type: 'integer';
                readonly description: 'The library version the write advanced to; absent when unchanged.';
            };
            readonly tags: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
                readonly required: true;
            };
        };
    }];
};
export declare const UPDATE_ITEM_COLLECTIONS_OUTPUT_SCHEMA: {
    readonly oneOf: readonly [{
        readonly type: 'object';
        readonly additionalProperties: false;
        readonly properties: {
            readonly kind: {
                readonly type: 'string';
                readonly enum: readonly ['declined'];
                readonly required: true;
            };
            readonly stage: {
                readonly type: 'string';
                readonly enum: readonly ['session-approval', 'plan-review'];
            };
            readonly feedback: {
                readonly type: 'string';
            };
        };
    }, {
        readonly type: 'object';
        readonly additionalProperties: false;
        readonly properties: {
            readonly kind: {
                readonly type: 'string';
                readonly enum: readonly ['committed-unverified'];
                readonly required: true;
            };
            readonly committed: {
                readonly type: 'boolean';
                readonly enum: readonly [true];
                readonly required: true;
            };
            readonly retryable: {
                readonly type: 'boolean';
                readonly enum: readonly [false];
                readonly required: true;
            };
            readonly reason: {
                readonly type: 'string';
                readonly enum: readonly ['saved-state-unverified', 'commit-unknown', 'receipt-unknown'];
                readonly required: true;
            };
            readonly ref: {
                readonly type: 'string';
            };
            readonly key: {
                readonly type: 'string';
            };
            readonly version: {
                readonly type: 'integer';
            };
            readonly libraryVersion: {
                readonly type: 'integer';
            };
            readonly parentRef: {
                readonly type: 'string';
            };
            readonly completedRefs: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
            };
            readonly serverId: {
                readonly type: 'string';
                readonly required: true;
            };
        };
    }, {
        readonly type: 'object';
        readonly additionalProperties: false;
        readonly properties: {
            readonly kind: {
                readonly type: 'string';
                readonly enum: readonly ['applied'];
                readonly required: true;
            };
            readonly ref: {
                readonly type: 'string';
                readonly required: true;
            };
            readonly serverId: {
                readonly type: 'string';
            };
            readonly version: {
                readonly type: 'integer';
                readonly required: true;
                readonly description: "The item's version after the update (or the read version when unchanged).";
            };
            readonly added: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
                readonly required: true;
            };
            readonly removed: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
                readonly required: true;
            };
            readonly unchanged: {
                readonly type: 'boolean';
                readonly required: true;
            };
            readonly libraryVersion: {
                readonly type: 'integer';
                readonly description: 'The library version the write advanced to; absent when unchanged.';
            };
            readonly collections: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
                readonly required: true;
            };
        };
    }];
};
interface UpdateListRenderOptions {
    readonly noun: string;
    readonly unchangedTarget: string;
    readonly currentLabel: string;
}
/** Render the receipt blocks for a tags or collections update tool. */
export declare function renderUpdateList(value: ZoteroWriteDeclined | CommittedUnverifiedLike | {
    kind: 'applied';
    ref: string;
    version: number;
    added: readonly string[];
    removed: readonly string[];
    unchanged: boolean;
    items: readonly string[];
    libraryVersion?: number;
    serverId?: string;
}, options: UpdateListRenderOptions): ContentBlock[];
/**
 * The card meta for a `committed-unverified` outcome.
 *
 * The arm is a distinct verdict — the write may have landed and must not be
 * retried — so every tool projects it through this one function. Projecting it
 * as `declined` told the user nothing was written while the model's own text
 * said the opposite, and the two arms are mutually exclusive in the row.
 * @param value - the outcome the service domain returned.
 * @returns the meta the client decodes as `committed-unverified`.
 */
export declare function unverifiedPresentationMeta(value: ZoteroWriteCommittedUnverified): JsonValue;
/** The declined-arm title every write result card shares. */
export declare function declinedWriteTitle(noun: string, stage?: unknown): string;
/** The result-card titles for item updates (tags, membership, or item fields). */
export declare function presentUpdateResultView(noun: string, result: ToolResult): ToolResultView | undefined;
/**
 * The result-card titles for the delete tools: the shared declined arm, and
 * the deleted receipt with its ref when the outcome carried one (a library
 * tags delete has no single ref, so its receipt is the plain sentence).
 *
 * The two nouns are the two spellings the cards already use: the declined
 * arm names the operation ("collection delete") and the receipt names the
 * object ("collection"). Passing them separately keeps those pinned titles
 * byte-identical instead of normalizing the wording in a "refactor".
 */
export declare function presentDeleteResultView(declinedNoun: string, deletedNoun: string, result: ToolResult): ToolResultView | undefined;
/**
 * The closed shape every failed-write row carries, shared so the batch and
 * restore receipts cannot drift.
 */
export declare const WRITE_FAILURE_ITEM: {
    readonly type: 'object';
    readonly additionalProperties: false;
    readonly properties: {
        readonly op: {
            readonly type: 'string';
            readonly enum: readonly ['create', 'update', 'delete'];
            readonly required: true;
        };
        readonly ref: {
            readonly type: 'string';
        };
        readonly index: {
            readonly type: 'integer';
        };
        readonly code: {
            readonly type: 'string';
            readonly required: true;
        };
        readonly message: {
            readonly type: 'string';
            readonly required: true;
        };
        readonly completedRefs: {
            readonly type: 'array';
            readonly items: {
                readonly type: 'string';
            };
        };
    };
};
export declare const BATCH_ITEMS_OUTPUT_SCHEMA: {
    readonly oneOf: readonly [{
        readonly type: 'object';
        readonly additionalProperties: false;
        readonly properties: {
            readonly kind: {
                readonly type: 'string';
                readonly enum: readonly ['declined'];
                readonly required: true;
            };
            readonly stage: {
                readonly type: 'string';
                readonly enum: readonly ['session-approval', 'plan-review'];
            };
            readonly feedback: {
                readonly type: 'string';
            };
        };
    }, {
        readonly type: 'object';
        readonly additionalProperties: false;
        readonly properties: {
            readonly kind: {
                readonly type: 'string';
                readonly enum: readonly ['applied', 'partial', 'failed'];
                readonly required: true;
            };
            readonly total: {
                readonly type: 'integer';
                readonly required: true;
            };
            readonly created: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'object';
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly index: {
                            readonly type: 'integer';
                            readonly required: true;
                        };
                        readonly ref: {
                            readonly type: 'string';
                            readonly required: true;
                        };
                        readonly key: {
                            readonly type: 'string';
                            readonly required: true;
                        };
                        readonly version: {
                            readonly type: 'integer';
                            readonly required: true;
                        };
                        readonly itemType: {
                            readonly type: 'string';
                            readonly required: true;
                        };
                        readonly title: {
                            readonly type: 'string';
                        };
                        readonly url: {
                            readonly type: 'string';
                        };
                    };
                };
                readonly required: true;
            };
            readonly updated: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'object';
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly ref: {
                            readonly type: 'string';
                            readonly required: true;
                        };
                        readonly version: {
                            readonly type: 'integer';
                            readonly required: true;
                        };
                        readonly index: {
                            readonly type: 'integer';
                        };
                        readonly changed: {
                            readonly type: 'array';
                            readonly items: {
                                readonly type: 'string';
                            };
                        };
                        readonly cleared: {
                            readonly type: 'array';
                            readonly items: {
                                readonly type: 'string';
                            };
                        };
                        readonly addedTags: {
                            readonly type: 'array';
                            readonly items: {
                                readonly type: 'string';
                            };
                            readonly required: true;
                        };
                        readonly removedTags: {
                            readonly type: 'array';
                            readonly items: {
                                readonly type: 'string';
                            };
                            readonly required: true;
                        };
                        readonly addedCollections: {
                            readonly type: 'array';
                            readonly items: {
                                readonly type: 'string';
                            };
                            readonly required: true;
                        };
                        readonly removedCollections: {
                            readonly type: 'array';
                            readonly items: {
                                readonly type: 'string';
                            };
                            readonly required: true;
                        };
                        readonly unchanged: {
                            readonly type: 'boolean';
                            readonly required: true;
                        };
                    };
                };
                readonly required: true;
            };
            readonly deleted: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'object';
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly ref: {
                            readonly type: 'string';
                            readonly required: true;
                        };
                        readonly key: {
                            readonly type: 'string';
                            readonly required: true;
                        };
                        readonly deleted: {
                            readonly type: 'boolean';
                            readonly enum: readonly [true];
                            readonly required: true;
                        };
                        readonly version: {
                            readonly type: 'integer';
                            readonly required: true;
                        };
                        readonly children: {
                            readonly type: 'array';
                            readonly items: {
                                readonly type: 'string';
                            };
                            readonly required: true;
                        };
                    };
                };
                readonly required: true;
            };
            readonly unverified: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'object';
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly op: {
                            readonly type: 'string';
                            readonly enum: readonly ['create', 'update', 'delete'];
                            readonly required: true;
                        };
                        readonly index: {
                            readonly type: 'integer';
                            readonly required: true;
                        };
                        readonly committed: {
                            readonly type: 'boolean';
                            readonly enum: readonly [true];
                            readonly required: true;
                        };
                        readonly retryable: {
                            readonly type: 'boolean';
                            readonly enum: readonly [false];
                            readonly required: true;
                        };
                        readonly reason: {
                            readonly type: 'string';
                            readonly enum: readonly ['saved-state-unverified', 'commit-unknown', 'receipt-unknown'];
                            readonly required: true;
                        };
                        readonly key: {
                            readonly type: 'string';
                        };
                        readonly ref: {
                            readonly type: 'string';
                        };
                        readonly version: {
                            readonly type: 'integer';
                        };
                        readonly libraryVersion: {
                            readonly type: 'integer';
                        };
                        readonly serverId: {
                            readonly type: 'string';
                            readonly required: true;
                        };
                    };
                };
                readonly required: true;
            };
            readonly failed: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'object';
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly op: {
                            readonly type: 'string';
                            readonly enum: readonly ['create', 'update', 'delete'];
                            readonly required: true;
                        };
                        readonly ref: {
                            readonly type: 'string';
                        };
                        readonly index: {
                            readonly type: 'integer';
                        };
                        readonly code: {
                            readonly type: 'string';
                            readonly required: true;
                        };
                        readonly message: {
                            readonly type: 'string';
                            readonly required: true;
                        };
                        readonly completedRefs: {
                            readonly type: 'array';
                            readonly items: {
                                readonly type: 'string';
                            };
                        };
                    };
                };
                readonly required: true;
            };
            readonly libraryVersion: {
                readonly type: 'integer';
            };
            readonly serverId: {
                readonly type: 'string';
            };
        };
    }];
};
export declare function presentBatchItemsResultView(result: ToolResult): ToolResultView | undefined;
export {};
//# sourceMappingURL=write-present.d.ts.map