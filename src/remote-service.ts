/** Bind the domain services to the host's explicit Typert implementation members. */
import type { Context } from '@deepseek-ai/cordis'
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { ZOTERO_SETTINGS_NAMESPACE } from './contract.js'
import { zoteroRemoteError } from './errors.js'
import { ZOTERO_COMMON_INVOCATIONS } from './wire-schemas.js'

export const remoteImplementationOf = (method: string): string => `wire_${method}`

export abstract class ZoteroRemoteService extends TypertRemoteService {
  protected constructor(ctx: Context, service: string) {
    super(ctx, service, { namespace: ZOTERO_SETTINGS_NAMESPACE })
    for (const { method, mode } of ZOTERO_COMMON_INVOCATIONS.filter(
      (entry) => entry.service === service,
    )) {
      const implementation =
        mode === 'stream'
          ? async function* (this: ZoteroRemoteService, ...args: unknown[]) {
              try {
                yield* Reflect.apply(
                  Reflect.get(this, method),
                  this,
                  args,
                ) as AsyncIterable<unknown>
              } catch (error) {
                throw zoteroRemoteError(error) ?? error
              }
            }
          : async function (this: ZoteroRemoteService, ...args: unknown[]) {
              try {
                return await Reflect.apply(Reflect.get(this, method), this, args)
              } catch (error) {
                throw zoteroRemoteError(error) ?? error
              }
            }
      Object.defineProperty(this, remoteImplementationOf(method), {
        configurable: true,
        value: implementation,
      })
    }
  }
}
