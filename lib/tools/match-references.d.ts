/** Match BibTeX-like reference metadata against the local Zotero library. */
import type { Context } from '@deepseek-ai/cordis';
import { type ToolWrapper } from '../result-delivery.js';
import type { ZoteroMatchReferenceCandidate } from '../types.js';
import type { ZoteroService } from '../service.js';
export declare const REFERENCE_INPUTS_PARAM: {
    readonly type: 'array';
    readonly description: "Reference fingerprints; provide a unique inputId and DOI or title. Maximum 50.";
    readonly items: {
        readonly type: 'object';
        readonly additionalProperties: false;
        readonly properties: {
            readonly inputId: {
                readonly type: 'string';
                readonly required: true;
            };
            readonly bibKey: {
                readonly type: 'string';
            };
            readonly doi: {
                readonly type: 'string';
            };
            readonly title: {
                readonly type: 'string';
            };
            readonly authors: {
                readonly type: 'array';
                readonly items: {
                    readonly type: 'string';
                };
            };
            readonly year: {
                readonly type: 'integer';
            };
            readonly venue: {
                readonly type: 'string';
            };
        };
    };
};
export declare function describeReferenceCandidate(candidate: ZoteroMatchReferenceCandidate): string;
export declare function registerMatchReferencesTool(ctx: Context, service: ZoteroService, wrap?: ToolWrapper): () => void;
//# sourceMappingURL=match-references.d.ts.map