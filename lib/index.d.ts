/**
 * dsh-zotero plugin entry: a Cordis Service plugin providing `ctx.zotero`.
 * The loader mounts the default export with the row's validated config; the
 * constructor registers the local provider, the model-facing tools,
 * and the policy prompt section. The error
 * vocabulary (codes, `ZoteroError`, message constants) is part of the public
 * surface so consumers can route on typed failures.
 */
export { default, ZoteroService } from './service.js';
export { apply } from './cordis.js';
export type * from './types.js';
export * from './errors.js';
export { ZOTERO_TOOL_NAMES, ZOTERO_READ_TOOL_NAMES, ZOTERO_WRITE_TOOL_NAMES } from './constants.js';
//# sourceMappingURL=index.d.ts.map