/** One model and its WASM runtime belong entirely to this terminable worker. */
import { parentPort, workerData } from 'node:worker_threads';
const { bootstrap } = workerData;
await import(bootstrap);
const { serveModelWorker } = await import('./worker-runtime.js');
if (parentPort === null)
    throw new Error('Semantic worker requires an owned parent port');
await serveModelWorker(parentPort, workerData);
//# sourceMappingURL=model-worker.js.map