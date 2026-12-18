/**
 * Function-plugin entry (`dsh-zotero/cordis`) for an explicit Loader row or a
 * third-party Cordis composition. The shipped bundle uses the package-root
 * service class instead, because the web client graph resolves only the bare
 * package name.
 *
 * `name` is part of the published entry identity and stays `'dsh-zotero'`
 * even if the class name changes. `inject` and `Config` are owned by
 * {@link ZoteroService}, not by this wrapper.
 */
import ZoteroService from './service.js';
export const name = 'dsh-zotero';
export const inject = ZoteroService.inject;
export const Config = ZoteroService.Config;
/** Construct the Zotero service inside the Loader-owned plugin fiber. */
export function apply(ctx, config = {}) {
    new ZoteroService(ctx, config);
}
//# sourceMappingURL=cordis.js.map