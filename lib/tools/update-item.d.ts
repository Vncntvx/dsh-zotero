/**
 * The `zotero_update_item` tool updates scalar metadata or native PDF
 * annotation fields under a version precondition.
 */
import type { Context } from '@deepseek-ai/cordis';
import type { ContentBlock } from '@deepseek-ai/dsh-llm';
import { type InferArgs, type InferValue } from '@deepseek-ai/dsh-tools';
import { ZOTERO_UPDATABLE_ITEM_FIELDS } from '../constants.js';
import type { ZoteroService } from '../service.js';
export declare const ITEM_SET_FIELDS: Record<(typeof ZOTERO_UPDATABLE_ITEM_FIELDS)[number], {
    type: 'string';
}>;
export declare const CLEAR_FIELDS: {
    readonly type: 'array';
    readonly items: {
        readonly type: 'string';
        readonly enum: readonly ["date", "url", "doi", "abstractNote", "publicationTitle", "extra"];
    };
    readonly description: 'Explicitly clear distinct item fields. Never clear title or the only URL of an untitled item. Do not also set these fields.';
};
declare const UPDATE_ITEM_PARAMETERS: {
    readonly ref: {
        readonly type: 'string';
        readonly required: true;
        readonly description: "A zotero://user/0/item/<KEY> ref whose metadata changes.";
    };
    readonly expectedVersion: {
        readonly type: 'integer';
        readonly required: true;
        readonly description: 'Item version from the last read, not the library version.';
    };
    readonly clear: {
        readonly type: 'array';
        readonly items: {
            readonly type: 'string';
            readonly enum: readonly ["date", "url", "doi", "abstractNote", "publicationTitle", "extra"];
        };
        readonly description: 'Explicitly clear distinct item fields. Never clear title or the only URL of an untitled item. Do not also set these fields.';
    };
    readonly tagChanges: {
        readonly type: 'object';
        readonly additionalProperties: false;
        readonly properties: {
            readonly add: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
            };
            readonly remove: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
            };
        };
        readonly description: 'Annotation tag names to add or remove.';
    };
    readonly set: {
        readonly type: 'object';
        readonly additionalProperties: false;
        readonly properties: {
            readonly annotationComment: {
                readonly type: 'string';
            };
            readonly annotationColor: {
                readonly type: 'string';
            };
            readonly annotationPageLabel: {
                readonly type: 'string';
            };
            readonly annotationType: {
                readonly type: 'string';
                readonly enum: readonly ['highlight', 'underline'];
            };
            readonly abstractNote: {
                type: 'string';
            };
            readonly date: {
                type: 'string';
            };
            readonly doi: {
                type: 'string';
            };
            readonly extra: {
                type: 'string';
            };
            readonly publicationTitle: {
                type: 'string';
            };
            readonly title: {
                type: 'string';
            };
            readonly url: {
                type: 'string';
            };
        };
        readonly description: 'Provide nonblank item values or use clear. For annotations set is required: color is #rrggbb; empty comment or page label clears it.';
    };
};
type UpdateItemArgs = InferArgs<typeof UPDATE_ITEM_PARAMETERS>;
declare const UPDATE_ITEM_OUTPUT_SCHEMA: {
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
            readonly changed: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
                readonly required: true;
            };
            readonly cleared: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
            };
            readonly unchanged: {
                readonly type: 'boolean';
            };
        };
    }];
};
type UpdateItemOutput = InferValue<typeof UPDATE_ITEM_OUTPUT_SCHEMA>;
export declare function updateItemPlan(args: UpdateItemArgs): string;
export declare function renderUpdateItem(_args: UpdateItemArgs, value: UpdateItemOutput): ContentBlock[];
export declare function registerUpdateItemTool(ctx: Context, service: ZoteroService): () => void;
export {};
//# sourceMappingURL=update-item.d.ts.map