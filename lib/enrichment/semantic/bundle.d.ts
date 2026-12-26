/** Runtime loading uses the same bundle inspection as status and installation. */
import { type SemanticModelEntry } from '../../enrichment-model-catalog.js';
import type { ModelBundleInspectorPort } from '../model-installation.js';
import { type Embedder } from './session.js';
interface SemanticBundleVerifier {
    verify(dir: string, spec: SemanticModelEntry): Promise<void>;
}
/** Verify through the caller-owned inspector so repeated loads share its bounded cache. */
export declare function createBundleVerifier(inspector?: Pick<ModelBundleInspectorPort, 'inspect'>): SemanticBundleVerifier;
/** The verified bytes are the bytes the runtime receives, including after a path replacement. */
export declare function readPinnedBundleFile(spec: SemanticModelEntry, dir: string, path: string): Promise<Buffer>;
export declare function readJsonFile(spec: SemanticModelEntry, dir: string, path: string): Promise<unknown>;
/** Verify the complete bundle before creating a session. */
export declare function openSemanticEmbedder(spec: SemanticModelEntry, dir: string, verifier?: SemanticBundleVerifier): Promise<Embedder>;
export {};
//# sourceMappingURL=bundle.d.ts.map