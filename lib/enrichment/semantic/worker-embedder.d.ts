import type { SemanticModelEntry } from '../../enrichment-model-catalog.js';
import type { Embedder } from './session.js';
export declare const SEMANTIC_OPEN_DEADLINE_MS = 180000;
export declare const SEMANTIC_RUN_DEADLINE_MS = 120000;
interface SemanticWorker {
    postMessage(message: object): void;
    terminate(): Promise<unknown>;
    on(event: 'message', listener: (message: unknown) => void): unknown;
    on(event: 'error', listener: (error: unknown) => void): unknown;
    on(event: 'exit', listener: (code: number | null) => void): unknown;
    removeAllListeners(event?: string): unknown;
}
export type SemanticWorkerFactory = (spec: SemanticModelEntry, dir: string) => SemanticWorker;
export declare function openWorkerEmbedder(spec: SemanticModelEntry, dir: string, factory?: SemanticWorkerFactory, signal?: AbortSignal): Promise<Embedder>;
export {};
//# sourceMappingURL=worker-embedder.d.ts.map