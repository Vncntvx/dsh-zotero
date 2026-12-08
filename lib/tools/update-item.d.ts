/**
 * The `zotero_update_item` tool updates scalar metadata or native PDF
 * annotation fields under a version precondition.
 * @module dsh-zotero/tools/update-item
 */
import type { Context } from '@deepseek-ai/cordis';
import type { ContentBlock } from '@deepseek-ai/dsh-llm';
import { type InferArgs, type InferValue } from '@deepseek-ai/dsh-tools';
import type { ZoteroService } from '../service.js';
export declare const UPDATE_ITEM_PARAMETERS: {
    readonly ref: {
        readonly type: 'string';
        readonly required: true;
        readonly description: "A zotero://user/0/item/<KEY> ref whose metadata changes.";
    };
    readonly expectedVersion: {
        readonly type: 'integer';
        readonly description: 'Required for annotations.';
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
        readonly required: true;
        readonly additionalProperties: false;
        readonly properties: {
            readonly title: {
                readonly type: 'string';
            };
            readonly date: {
                readonly type: 'string';
            };
            readonly url: {
                readonly type: 'string';
            };
            readonly doi: {
                readonly type: 'string';
            };
            readonly abstractNote: {
                readonly type: 'string';
            };
            readonly publicationTitle: {
                readonly type: 'string';
            };
            readonly extra: {
                readonly type: 'string';
            };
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
        };
        readonly description: 'Fields for the target kind. Color is #rrggbb. Empty comment or page label clears it.';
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
            readonly unchanged: {
                readonly type: 'boolean';
            };
        };
    }];
};
type UpdateItemOutput = InferValue<typeof UPDATE_ITEM_OUTPUT_SCHEMA>;
/** The deterministic plan markdown the approval card renders. */
export declare function updateItemPlan(args: UpdateItemArgs): string;
export declare function renderUpdateItem(_args: UpdateItemArgs, value: UpdateItemOutput): ContentBlock[];
export declare function registerUpdateItemTool(ctx: Context, service: ZoteroService): () => void;
export {};
//# sourceMappingURL=update-item.d.ts.map