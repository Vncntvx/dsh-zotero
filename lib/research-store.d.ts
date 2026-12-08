import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';
import type { ResearchCommit } from './sources/research-model.js';
import { ResearchIndex } from './sources/research-index.js';
export type DurableResearchScope = 'workspace' | 'profile';
export type ResearchScope = 'session' | DurableResearchScope;
export type ResearchLocation = {
    readonly scope: ResearchScope;
    readonly id: string;
};
export declare class ResearchStore {
    private readonly ctx;
    private writes;
    private facility?;
    private opening?;
    private readonly domains;
    private closed;
    constructor(ctx: Context);
    close(): Promise<void>;
    private domain;
    load(scope: DurableResearchScope, scopeId: string): Promise<ResearchIndex>;
    save(scope: DurableResearchScope, scopeId: string, sessionId: string, commit: ResearchCommit, index: ResearchIndex): Promise<void>;
    private saveUnlocked;
    copyArtifact(destinationScope: DurableResearchScope, destinationId: string, sessionId: string, artifactId: string, revision: string | undefined, sourceIndex: ResearchIndex): Promise<ResearchCommit>;
    private copyArtifactUnlocked;
}
export declare function resolveResearchLocation(ctx: Context, session: Session, scope: ResearchScope): Promise<ResearchLocation>;
//# sourceMappingURL=research-store.d.ts.map