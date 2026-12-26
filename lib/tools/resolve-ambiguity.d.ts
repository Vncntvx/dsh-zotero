import type { Context } from '@deepseek-ai/cordis';
import type { ToolWrapper } from '../result-delivery.js';
import type { ZoteroService } from '../service.js';
export declare const RESOLVE_AMBIGUITY = "zotero_resolve_ambiguity";
export declare function registerResolveAmbiguityTool(ctx: Context, service: ZoteroService, wrap: ToolWrapper): () => void;
//# sourceMappingURL=resolve-ambiguity.d.ts.map