/**
 * Browser-lane stubs for the Client Remote surface: the access seam, the
 * Zotero Remote namespace exposed through the `remote:zotero` service key,
 * and a locale reader. They live here to keep the shared apply world within
 * its frozen size budget.
 */

import type { IJobs } from '@deepseek-ai/dsh-api-job-controller/client'

/** Client services used only after the Zotero Remote namespace is mounted. */
export function createParseRuntimeStub() {
  const snapshot = { rows: {}, observed: {} }
  const jobs: IJobs = {
    state: { getSnapshot: () => snapshot, subscribe: () => () => {} },
    watchRows: () => () => {},
    observe: () => () => {},
    kill: async () => ({ ok: true, value: { outcome: 'requested' } }),
  }
  const connection = {
    state: { getSnapshot: () => 'connected' as const, subscribe: () => () => {} },
  }
  return {
    jobs,
    get: (name: string) => {
      if (name === 'jobs') return jobs
      if (name === 'connection') return connection
      throw new Error(`Missing client fixture service: ${name}`)
    },
    connection,
  }
}

/**
 * A Client access seam fake: every action is granted by default (the owner); a
 * spec narrows the set to model a viewer without the grant.
 * @param granted - the action keys this Peer is granted.
 * @returns the `ctx.remoteAccess` surface the browser entry injects on.
 */
export function createRemoteAccessStub(granted: ReadonlySet<string>) {
  const owned = (callback: () => unknown) => {
    const dispose = callback()
    return typeof dispose === 'function' ? (dispose as () => void) : () => undefined
  }
  return {
    whenAccess: (action: string, callback: () => unknown) =>
      granted.has(action) ? owned(callback) : () => undefined,
    source: () => ({ getSnapshot: () => true, subscribe: () => () => undefined }),
    whenResourceAccess: (kind: string, id: string, action: string, callback: () => unknown) =>
      granted.has(`${kind}:${id}:${action}`) ? owned(callback) : () => undefined,
  }
}

/** The browser-lane models namespace used by settings catalog loading. */
export function createModelsRemoteStub() {
  return {
    catalog: async () => ({
      ok: true as const,
      value: {
        default: { provider: 'test', model: 'test' },
        routableProviders: [],
        groups: [],
        failures: [],
      },
    }),
  }
}

/** The slice of the fake world the mounted Zotero Remote namespace (`ctx.remote.zotero`) reads. */
export interface RemoteZoteroWorld {
  status(): unknown
  resolveAttachment(ref: string): unknown
  libraryWire: {
    browse(request: unknown): unknown
    search(request: unknown): unknown
    item(request: unknown): unknown
    childPage(request: unknown): unknown
    collectionPath(request: unknown): unknown
    export(request: unknown): unknown
    write(request: unknown): unknown
  }
  openProtocolCalls: string[]
  /** Scripted protocol-launch result; a spec sets it to model a refusal. */
  openProtocolOutcome?: () => unknown
  /** Scripted lease-release result; a spec sets it to model a refusal. */
  releaseUrlPdfOutcome?: () => unknown
}

/**
 * Switch the mounted namespace's protocol launcher to a refusal. The stub
 * reads the outcome on every call, so a spec can flip it after `applyEntry`
 * without reaching into `ctx` or casting the fake context.
 * @param world - the fake world backing the mounted namespace.
 */
export function failOpenProtocol(world: RemoteZoteroWorld): void {
  world.openProtocolOutcome = () => ({ ok: false as const, error: {} })
}

/**
 * The fake Zotero Remote namespace. A UI callback reads it as
 * `ctx.remote.zotero` on a fiber that declares the `remote:zotero` service
 * key, matching the runtime contract.
 * @param world - the fake world supplying the answers.
 * @returns the namespace the browser entry calls.
 */
export function createRemoteZoteroStub(world: RemoteZoteroWorld) {
  return {
    status: () => world.status(),
    resolveAttachment: (ref: string) => world.resolveAttachment(ref),
    browse: (request: unknown) => world.libraryWire.browse(request),
    search: (request: unknown) => world.libraryWire.search(request),
    item: (request: unknown) => world.libraryWire.item(request),
    childPage: (request: unknown) => world.libraryWire.childPage(request),
    collectionPath: (request: unknown) => world.libraryWire.collectionPath(request),
    export: (request: unknown) => world.libraryWire.export(request),
    write: (request: unknown) => world.libraryWire.write(request),
    readUrlPdf: async (request: { ref: string }) => ({
      ok: true as const,
      value: { ref: request.ref, lease: 'lease-1', url: 'blob:pdf', leaseMs: 60_000 },
    }),
    releaseUrlPdf: async (_lease: string) =>
      world.releaseUrlPdfOutcome?.() ?? { ok: true as const, value: undefined },
    listParsedDocuments: async (request: { sessionId: string; offset: number; limit: number }) => ({
      ok: true as const,
      value: { rows: [], total: 0 },
      request,
    }),
    discardParsedDocument: async (request: { sessionId: string; artifactId: string }) => ({
      ok: true as const,
      value: { kind: 'discarded' as const, removedAliases: 0, removedReceipts: 0 },
      request,
    }),
    discardParsedDocuments: async function* (request: {
      sessionId: string
      artifactIds: readonly string[]
    }) {
      for (const artifactId of request.artifactIds)
        yield { artifactId, result: { kind: 'missing' as const } }
    },
    deleteSemanticModel: async () => ({
      ok: true as const,
      value: {
        success: true,
        model: 'balanced',
        path: '',
        removed: true,
        removedFiles: 0,
        removedBytes: 0,
      },
    }),
    verifySemanticModel: async () => ({
      ok: true as const,
      value: {
        model: 'balanced',
        ready: false,
        downloading: false,
        path: '',
        downloadedBytes: 0,
        totalBytes: 0,
        percent: 0,
      },
    }),
    diagnostics: async () =>
      ({
        ok: true as const,
        value: { entries: [], total: 0, truncated: false, debug: false },
      }) as unknown,
    reportClientError: async (report: { surface: string; message: string }) =>
      ({ ok: true as const, value: { seq: 1, report } }) as unknown,
    openProtocol: async (url: string) => {
      world.openProtocolCalls.push(url)
      return (
        world.openProtocolOutcome?.() ??
        ({ ok: true as const, value: { success: true as const } } as unknown)
      )
    },
    semanticModelStatus: async (request: { model?: string }) => ({
      ok: true as const,
      value: {
        model: request?.model ?? 'balanced',
        ready: false,
        downloading: false,
        path: '',
        downloadedBytes: 0,
        totalBytes: 0,
        percent: 0,
      },
    }),
    downloadSemanticModel: async (request: { model?: string }) => ({
      ok: true as const,
      value: {
        success: true,
        model: request?.model ?? 'balanced',
        status: 'started' as const,
        path: '',
      },
    }),
    cancelSemanticModelDownload: async () => ({
      ok: true as const,
      value: { cancelled: true },
    }),
    locatePassage: async () => ({
      ok: true as const,
      value: { candidates: [] },
    }),
    journalMetrics: async () => ({
      ok: true as const,
      value: { status: 'finished', journals: [] },
    }),
    restoreItem: async () => ({ ok: true as const, value: undefined }),
    writeItemTags: async () => ({ ok: true as const, value: undefined }),
    writeItemCollections: async () => ({ ok: true as const, value: undefined }),
    readerTranslate: async () => ({ ok: true as const, value: { text: 'translated' } }),
    revokeWriteGrant: async () => ({ ok: true as const, value: { revoked: true } }),
    sourcePage: async () => ({
      ok: true as const,
      value: { items: [], total: 0, revision: 0, truncated: false },
    }),
    refreshJournalMetrics: async () => ({
      ok: true as const,
      value: { status: 'finished', results: [] },
    }),
    startDocumentParse: async () => ({
      ok: true as const,
      value: { operationId: 'op-1', generation: 1, jobId: 'job-1' },
    }),
    documentArtifact: async () => ({
      ok: true as const,
      value: { kind: 'meta', sourceId: 'source-1', currentArtifactId: 'a'.repeat(64) },
    }),
    documentParseReceipt: async () => ({
      ok: true as const,
      value: { kind: 'missing' },
    }),
    libraryChanges: async function* () {},
    watchBatchParse: async function* () {},
    cancelBatchParse: async () => ({ ok: true as const, value: { cancelled: true } }),
  }
}
