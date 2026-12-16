/** Bind the domain services to the host's explicit Typert implementation members. */
import type { Context } from '@deepseek-ai/cordis';
import { TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
export declare const remoteImplementationOf: (method: string) => string;
export declare abstract class ZoteroRemoteService extends TypertRemoteService {
    protected constructor(ctx: Context, service: string);
}
//# sourceMappingURL=remote-service.d.ts.map