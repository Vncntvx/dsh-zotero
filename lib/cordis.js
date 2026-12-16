/** Named Cordis function-plugin entry used by the bundle declaration. */
import ZoteroService from './service.js';
export const name = ZoteroService.name;
export const inject = ZoteroService.inject;
export const Config = ZoteroService.Config;
/** Construct the Zotero service inside the Loader-owned plugin fiber. */
export function apply(ctx, config = {}) {
    return new ZoteroService(ctx, config);
}
//# sourceMappingURL=cordis.js.map