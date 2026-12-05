/** Incrementally hash one PDF with the host's pinned Node runtime. */
import { createHash } from 'node:crypto';
import { parentPort, workerData } from 'node:worker_threads';
const port = parentPort;
if (port === null)
    throw new Error('PDF digest requires an owned worker');
const window = workerData;
const hash = createHash('sha256');
port.on('message', (length) => {
    if (length === 0) {
        port.postMessage(`sha256:${hash.digest('hex')}`);
        port.close();
    }
    else {
        hash.update(window.subarray(0, length));
        port.postMessage(null);
    }
});
//# sourceMappingURL=pdf-digest-worker.js.map