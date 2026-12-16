/** Named Cordis function-plugin entry used by the bundle declaration. */

import type { Context } from '@deepseek-ai/cordis'
import ZoteroService from './service.js'
import type { Config as ZoteroConfig, Options } from './config.js'

export const name = ZoteroService.name
export const inject = ZoteroService.inject
export const Config = ZoteroService.Config

/** Construct the Zotero service inside the Loader-owned plugin fiber. */
export function apply(ctx: Context, config: ZoteroConfig | Options = {}): ZoteroService {
  return new ZoteroService(ctx, config)
}
