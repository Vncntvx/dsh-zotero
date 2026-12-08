/** Match BibTeX-like reference metadata against the local Zotero library. */
import type { Context } from '@deepseek-ai/cordis';
import { type ToolWrapper } from '../result-delivery.js';
import type { ZoteroService } from '../service.js';
export declare function registerMatchReferencesTool(ctx: Context, service: ZoteroService, wrap?: ToolWrapper): () => void;
//# sourceMappingURL=match-references.d.ts.map