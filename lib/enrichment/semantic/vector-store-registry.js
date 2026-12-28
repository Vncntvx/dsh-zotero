import { resolve } from 'node:path';
/** Owns stores for the active output root and drains retired roots after readers finish. */
export class PersistentVectorStoreRegistry {
    create;
    entries = new Map();
    retiredEntries = new Set();
    currentRoot;
    closed = false;
    constructor(create) {
        this.create = create;
    }
    async acquire(root) {
        if (this.closed)
            throw new Error('The persistent vector store registry is closed');
        const resolvedRoot = resolve(root);
        this.selectRoot(resolvedRoot);
        let entry;
        while (true) {
            entry = await this.entryFor(resolvedRoot);
            if (this.closed)
                throw new Error('The persistent vector store registry is closed');
            if (entry.closing)
                continue;
            entry.active++;
            if (this.currentRoot === resolvedRoot) {
                entry.retired = false;
                this.retiredEntries.delete(entry);
            }
            else {
                this.retire(entry);
            }
            break;
        }
        let released = false;
        return {
            store: entry.store,
            release: () => {
                if (released)
                    return;
                released = true;
                entry.active--;
                this.closeWhenIdle(entry);
            },
        };
    }
    selectRoot(root) {
        if (this.currentRoot === root)
            return;
        const previousRoot = this.currentRoot;
        this.currentRoot = root;
        const previous = previousRoot === undefined ? undefined : this.entries.get(previousRoot);
        if (previous !== undefined)
            this.retire(previous);
    }
    retire(entry) {
        entry.retired = true;
        this.retiredEntries.add(entry);
        this.closeWhenIdle(entry);
    }
    async entryFor(root) {
        while (true) {
            if (this.closed)
                throw new Error('The persistent vector store registry is closed');
            const current = this.entries.get(root);
            if (current !== undefined) {
                if (!current.closing)
                    return current;
                await current.closed;
                continue;
            }
            let resolveClosed;
            let rejectClosed;
            const closed = new Promise((resolve, reject) => {
                resolveClosed = resolve;
                rejectClosed = reject;
            });
            void closed.catch(() => { });
            const entry = {
                root,
                store: this.create(root),
                closed,
                resolveClosed,
                rejectClosed,
                active: 0,
                retired: false,
                closing: false,
            };
            this.entries.set(root, entry);
            return entry;
        }
    }
    async closeAll() {
        this.closed = true;
        this.currentRoot = undefined;
        const entries = [...new Set([...this.entries.values(), ...this.retiredEntries])];
        for (const entry of entries) {
            entry.retired = true;
            this.closeWhenIdle(entry);
        }
        const outcomes = await Promise.allSettled(entries.map(({ closed }) => closed));
        this.entries.clear();
        const failed = outcomes.find((outcome) => outcome.status === 'rejected');
        if (failed?.status === 'rejected')
            throw failed.reason;
    }
    closeWhenIdle(entry) {
        if (!entry.retired || entry.active > 0 || entry.closing)
            return;
        entry.closing = true;
        void Promise.resolve()
            .then(async () => await entry.store.close())
            .then(() => {
            entry.resolveClosed();
            this.retiredEntries.delete(entry);
            if (this.entries.get(entry.root) === entry)
                this.entries.delete(entry.root);
        }, entry.rejectClosed);
    }
}
//# sourceMappingURL=vector-store-registry.js.map