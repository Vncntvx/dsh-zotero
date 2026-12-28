import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { ZOTERO_SETTINGS_NAMESPACE } from './contract.js';
import { zoteroRemoteError } from './errors.js';
import { remoteImplementationOf, ZOTERO_COMMON_INVOCATIONS } from './wire-schemas.js';
export class ZoteroRemoteService extends TypertRemoteService {
    constructor(ctx, service) {
        super(ctx, service, { namespace: ZOTERO_SETTINGS_NAMESPACE });
        for (const { method, mode } of ZOTERO_COMMON_INVOCATIONS.filter((entry) => entry.service === service)) {
            const implementation = mode === 'stream'
                ? async function* (...args) {
                    try {
                        yield* Reflect.apply(Reflect.get(this, method), this, args);
                    }
                    catch (error) {
                        throw zoteroRemoteError(error) ?? error;
                    }
                }
                : async function (...args) {
                    try {
                        return await Reflect.apply(Reflect.get(this, method), this, args);
                    }
                    catch (error) {
                        throw zoteroRemoteError(error) ?? error;
                    }
                };
            Object.defineProperty(this, remoteImplementationOf(method), {
                configurable: true,
                value: implementation,
            });
        }
    }
}
//# sourceMappingURL=remote-service.js.map