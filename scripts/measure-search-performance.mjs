/** Synthetic search and persistence benchmarks against the built plugin JavaScript. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { cp, mkdir, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { performance } from 'node:perf_hooks'
import { once } from 'node:events'
import { Worker } from 'node:worker_threads'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { openParsedIndex } from '../lib/enrichment/parsed-index-worker.js'
import { ParsedArtifactStore } from '../lib/enrichment/artifact-store.js'
import { ParsedIndex } from '../lib/enrichment/parsed-index.js'
import { discardParsedDocument } from '../lib/enrichment/artifact-management.js'
import { runSearch } from '../lib/local/search-domain.js'
import { createSearchIndexCaches } from '../lib/local/search-index.js'
import { ScopeDirectory } from '../lib/local/scope-directory.js'
import { createPersistentVectorStore } from '../lib/enrichment/semantic/persistent-vector-store.js'
import { createVectorCache } from '../lib/enrichment/semantic/vector-cache.js'
import { cosineSimilarity } from '../lib/enrichment/semantic/tensor.js'
import { JournalMetricsCache } from '../lib/library/journal-metrics-cache.js'
import { mapWithConcurrency } from '../lib/concurrency.js'

/** @type {string} */
let temp = ''
/** @type {string | undefined} */
let baseline

/** @param {string} value */
const digest = (value) => createHash('sha256').update(value).digest('hex')

/** @param {number[]} values */
function statistics(values) {
  const ordered = values.slice().sort((a, b) => a - b)
  /** @param {number} p */
  const percentile = (p) => Number(ordered[Math.ceil(p * ordered.length) - 1]?.toFixed(3))
  return { samples: values.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) }
}

/** @param {number} count @param {(index: number) => unknown} run */
async function measure(count, run) {
  const values = []
  for (let i = 0; i < count; ++i) {
    const start = performance.now()
    await run(i)
    values.push(performance.now() - start)
  }
  return statistics(values)
}

async function parsed() {
  const partition = digest('benchmark').repeat(2)
  const generation = randomUUID()
  const documents = Array.from({ length: 5_000 }, (_, i) => {
    const markdown = `# Reservoir ${i}\n\nFlood marker ${i % 7} with hydraulic calibration and turbulence.`
    const id = digest(String(i))
    return {
      document: { artifactId: id, sourceId: id, generation, digest: digest(markdown) },
      markdown,
    }
  })
  const selected = documents.filter((_, i) => i % 3 !== 0).map(({ document }) => document)
  const allowed = documents.map(({ document }) => document)
  /** @type {Extract<import('../lib/enrichment/parsed-index-worker.js').IndexOperation, {kind: 'match'}>} */
  const match = {
    kind: 'match',
    partition,
    allowed,
    variants: [['flood', 'turbulence']],
    limit: 20,
    isolate: false,
  }
  const scope = { ...match, allowed: selected, isolate: true, scopeKey: digest('scope').repeat(2) }
  using current = openParsedIndex(join(temp, 'parsed.db'))
  const indexCold = await measure(1, () =>
    current.execute({ kind: 'putMany', partition, documents }),
  )
  const fullResult = current.execute(match)
  const full = await measure(20, () => assert.deepEqual(current.execute(match), fullResult))
  /** @type {unknown} */
  let scopedResult
  const scopeCold = await measure(1, () => {
    scopedResult = current.execute(scope)
  })
  const scopeWarm = await measure(20, () => assert.deepEqual(current.execute(scope), scopedResult))
  const changed = { ...documents[1].document, generation: randomUUID() }
  const drift = await measure(1, () => {
    current.execute({
      kind: 'put',
      partition,
      document: changed,
      markdown: 'Different research subject',
    })
    const revised = scope.allowed.map((doc) =>
      doc.artifactId === changed.artifactId ? changed : doc,
    )
    const hits =
      /** @type {import('../lib/enrichment/parsed-index-worker.js').IndexedPassage[]} */ (
        current.execute({ ...scope, allowed: revised, scopeKey: digest('changed').repeat(2) })
      )
    assert(hits.every(({ artifactId }) => artifactId !== changed.artifactId))
  })
  const cancelled = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT))
  Atomics.store(cancelled, 0, 1)
  const cancel = await measure(10, () =>
    assert.throws(() => current.execute({ ...scope, cancelled }), /cancelled/),
  )
  const result = {
    documents: documents.length,
    indexCold,
    full,
    scopeCold,
    scopeWarm,
    drift,
    cancel,
  }
  if (baseline !== undefined) {
    const { openParsedIndex: openBaseline } = await import(
      pathToFileURL(join(resolve(baseline), 'enrichment/parsed-index-worker.js')).href
    )
    using original = openBaseline(join(temp, 'original.db'))
    const baselineIndex = await measure(1, () => {
      for (const row of documents) original.execute({ kind: 'put', partition, ...row })
    })
    assert.deepEqual(original.execute(match), fullResult)
    assert.deepEqual(original.execute(scope), scopedResult)
    const baselineFull = await measure(20, () =>
      assert.deepEqual(original.execute(match), fullResult),
    )
    const baselineScope = await measure(20, () =>
      assert.deepEqual(original.execute(scope), scopedResult),
    )
    return { ...result, baselineIndex, baselineFull, baselineScope }
  }
  return result
}

async function artifactOperations() {
  const ids = Array.from({ length: 1_000 }, (_, index) => digest(`artifact-${index}`))
  const directory = join(temp, 'artifacts')
  const fixture = new ParsedArtifactStore(directory)
  await mapWithConcurrency([...ids.entries()], 8, async ([index, id]) => {
    await fixture.put(id, {
      markdown: `# Reservoir ${index}\n\nFlood marker with hydraulic calibration ${index}.`,
      meta: {
        version: 2,
        parser: 'mineru',
        format: 'markdown',
        sourceId: id,
        generation: randomUUID(),
        identity: 'https://example.org/…',
        sourceUrl: 'https://example.org/source.pdf',
        mode: 'pro',
        contentFingerprint: digest('file'),
        taskId: 'synthetic',
        files: ['full.md'],
      },
    })
  })
  /** @type {import('../lib/enrichment/parsed-index.js').ParsedScope} */
  const scope = { kind: 'artifacts', artifactIds: ids }
  const request = { scope, query: 'calibration', limit: 20 }
  const signal = AbortSignal.any([])
  const deps = {
    provider: () => {
      throw new Error('An explicit scope needs no Zotero requests')
    },
    probe: async () => false,
  }
  /** @param {string} name @param {typeof ParsedIndex} Index @param {typeof ParsedArtifactStore} Store */
  async function search(name, Index, Store) {
    const root = join(temp, name)
    await cp(directory, root, { recursive: true, preserveTimestamps: true })
    const store = new Store(root)
    const index = new Index(async ({ defaultRoot }) => defaultRoot)
    const counts = { metadataReads: 0, markdownReads: 0 }
    const metaFor = store.metaFor.bind(store)
    const readMarkdown = store.readMarkdown.bind(store)
    store.metaFor = (...args) => {
      counts.metadataReads++
      return metaFor(...args)
    }
    store.readMarkdown = (...args) => {
      counts.markdownReads++
      return readMarkdown(...args)
    }
    try {
      const start = performance.now()
      const result = await index.search({ store, ...deps }, request, signal)
      const cold = { ms: performance.now() - start, ...counts }
      assert.equal(result.coverage.searchable, ids.length)
      const warm = await measure(10, async () =>
        assert.deepEqual(await index.search({ store, ...deps }, request, signal), result),
      )
      return { result, cold, warm }
    } finally {
      await index.close()
    }
  }
  const current = await search('artifact-reconcile', ParsedIndex, ParsedArtifactStore)
  const reconciliation = { documents: ids.length, cold: current.cold, warm: current.warm }
  let original
  if (baseline !== undefined) {
    const baselineRoot = baseline
    const [{ ParsedIndex: OriginalIndex }, { ParsedArtifactStore: OriginalStore }] =
      await Promise.all(
        ['enrichment/parsed-index.js', 'enrichment/artifact-store.js'].map(
          (file) => import(pathToFileURL(join(resolve(baselineRoot), file)).href),
        ),
      )
    original = await search('artifact-reconcile-baseline', OriginalIndex, OriginalStore)
    assert.deepEqual(original.result, current.result)
  }
  const selected = ids.slice(0, 64)
  /** @param {number} concurrency */
  async function deletion(concurrency) {
    const root = join(temp, `artifact-delete-${concurrency}`)
    await mkdir(root, { mode: 0o700 })
    await mapWithConcurrency(selected, 8, (id) =>
      cp(join(directory, id), join(root, id), { recursive: true }),
    )
    const store = new ParsedArtifactStore(root)
    const deps =
      /** @type {import('../lib/enrichment/artifact-management.js').ArtifactManagementDeps} */ (
        /** @type {unknown} */ ({
          config: () => ({}),
          store: async () => store,
          persistence: { deleteByGeneration: async () => 0 },
          jobs: {
            retireArtifact: () => undefined,
            discardGeneration: async (
              /** @type {string} */ _generation,
              /** @type {() => Promise<unknown>} */ discard,
            ) => await discard(),
          },
        })
      )
    const start = performance.now()
    const replies = await mapWithConcurrency(selected, concurrency, (id) =>
      discardParsedDocument(deps, id, signal),
    )
    assert(replies.every(({ kind }) => kind === 'discarded'))
    return performance.now() - start
  }
  const inventoryStore = new ParsedArtifactStore(directory)
  const inventoryCold = await measure(5, async () => {
    const entries = await inventoryStore.inventory(undefined, undefined, true)
    assert.equal(entries.length, ids.length)
  })
  const inventoryWarm = await measure(20, async () => {
    const entries = await inventoryStore.inventory()
    assert.equal(entries.length, ids.length)
  })
  return {
    reconciliation:
      original === undefined
        ? reconciliation
        : {
            ...reconciliation,
            baselineCold: original.cold,
            baselineWarm: original.warm,
          },
    deletion: {
      documents: selected.length,
      serialMs: await deletion(1),
      concurrentMs: await deletion(4),
    },
    inventoryCold,
    inventoryWarm,
  }
}

/** @type {import('../lib/types.js').SupportedLocalLibrary} */
const library = { type: 'user', id: 0 }
const limits = /** @type {import('../lib/local/limits.js').LocalApiLimits} */ ({
  searchConcurrency: 8,
  maxNoteScanRecords: 200,
})
/** @param {number} size @param {typeof runSearch} search */
function localFixture(size, search = runSearch) {
  let version = 100
  let listingReads = 0
  let batchReads = 0
  let wireBytes = 0
  let fixtureMs = 0
  /** @type {Record<string, number>} */
  let endpoints = {}
  const rows = Array.from({ length: size }, (_, i) => {
    const key = i.toString(36).toUpperCase().padStart(8, '0')
    const date = i % 3 === 0 ? '2023' : '2020'
    return {
      key,
      version: 1,
      data: { key, itemType: 'journalArticle', title: `Article ${i}`, date },
      meta: { parsedDate: date },
    }
  })
  const byKey = new Map(rows.map((row) => [row.key, row]))
  const keys = rows.map(({ key }) => key)
  const rowBytes = new Map(rows.map((row) => [row.key, Buffer.byteLength(JSON.stringify(row))]))
  /** @param {string} path @param {string} format @param {number} bytes @param {number} started */
  const record = (path, format, bytes, started) => {
    const endpoint = `${path}:${format}`
    endpoints[endpoint] = (endpoints[endpoint] ?? 0) + 1
    wireBytes += bytes
    fixtureMs += performance.now() - started
  }
  const headersOf = () =>
    new Headers({
      'Total-Results': String(size),
      'Last-Modified-Version': String(version),
      'Zotero-Server-ID': 'S1',
    })
  const transport = {
    /** @param {string} path @param {URLSearchParams} [params] @param {{signal?: AbortSignal}} [options] */
    async getJson(path, params, { signal } = {}) {
      const started = performance.now()
      signal?.throwIfAborted()
      const itemKeys = params?.get('itemKey')
      const start = Number(params?.get('start') ?? 0)
      const limit = Number(params?.get('limit') ?? 100)
      if (itemKeys) batchReads++
      else listingReads++
      const json = itemKeys
        ? itemKeys.split(',').map((key) => byKey.get(key))
        : rows.slice(start, start + limit)
      const headers = headersOf()
      record(
        path,
        itemKeys ? 'itemKey' : 'listing',
        json.reduce(
          (n, row) => n + (rowBytes.get(row?.key ?? '') ?? 4),
          2 + Math.max(0, json.length - 1),
        ),
        started,
      )
      return { json, headers }
    },
    /** @param {string} path @param {URLSearchParams} params @param {{signal?: AbortSignal}} [options] */
    async get(path, params, { signal } = {}) {
      const started = performance.now()
      signal?.throwIfAborted()
      assert.equal(params.get('format'), 'keys')
      listingReads++
      const start = Number(params.get('start') ?? 0)
      const limit = Number(params.get('limit') ?? keys.length)
      const body = keys.slice(start, start + limit).join('\n')
      const headers = headersOf()
      record(path, 'keys', Buffer.byteLength(body), started)
      return { body, headers }
    },
  }
  const client = /** @type {import('../lib/http-client.js').ZoteroHttpClient} */ (
    /** @type {unknown} */ (transport)
  )
  const directory = new ScopeDirectory(
    client,
    () => 1000,
    () => 4,
  )
  /** @type {import('../lib/types.js').ZoteroSearchRequest} */
  const request = {
    scope: { kind: 'library' },
    library,
    limit: 20,
    offset: 0,
    yearFrom: 2023,
    mode: 'metadata',
    sort: 'dateModified',
    direction: 'desc',
  }
  /**
   * @param {import('../lib/local/search-index.js').SearchIndexCaches} searchCaches
   * @param {AbortSignal} [signal]
   * @param {Partial<import('../lib/types.js').ZoteroSearchRequest>} [window]
   * @param {number} [cacheGeneration]
   */
  const run = (searchCaches, signal, window, cacheGeneration) =>
    search({ client, limits, searchCaches }, directory, { ...request, ...window }, signal, {
      includeSupplemental: false,
      cacheGeneration,
    })
  return {
    run,
    keys,
    bumpVersion: () => ++version,
    takeCounts: () => {
      const counts = { listings: listingReads, batches: batchReads }
      listingReads = batchReads = 0
      return counts
    },
    takeWire: () => {
      const measurements = { wireBytes, fixtureMs, endpoints }
      wireBytes = fixtureMs = 0
      endpoints = {}
      return measurements
    },
  }
}

/** Walk every filtered page and prove full ordered coverage. @param {number} size */
async function localWalk(size) {
  const fixture = localFixture(size)
  const root = join(temp, String(size))
  const first = { offset: 0, limit: 50, yearFrom: 2020 }
  const sizes = await measure(20, async (n) => {
    const cache = createSearchIndexCaches(join(root, String(n)))
    const initial = await fixture.run(cache, undefined, first)
    assert.equal(initial.total, size)
  })
  const cold = fixture.takeWire()
  const cache = createSearchIndexCaches(join(root, '0'))
  const start = performance.now()
  const seen = []
  for (let offset = 0; offset < size; offset += 50) {
    const page = await fixture.run(cache, undefined, { ...first, offset })
    assert.equal(page.total, size)
    assert.equal(page.nextOffset, offset + 50 < size ? offset + 50 : undefined)
    seen.push(...page.items.map(({ ref }) => new URL(ref).pathname.split('/').at(-1)))
  }
  assert.deepEqual(seen, fixture.keys)
  const pages = {
    count: Math.ceil(size / 50),
    ms: performance.now() - start,
    ...fixture.takeWire(),
  }
  assert.equal(pages.endpoints['users/0/items/top:listing'] ?? 0, 0)
  const refresh = await measure(20, async (generation) => {
    const page = await fixture.run(cache, undefined, first, generation + 1)
    assert.equal(page.total, size)
    assert.equal(page.items.length, 50)
  })
  const refreshWire = fixture.takeWire()
  assert.equal(refreshWire.endpoints['users/0/items/top:listing'] ?? 0, 0)
  const drift = await measure(20, async () => {
    fixture.bumpVersion()
    const page = await fixture.run(cache, undefined, first)
    assert.equal(page.total, size)
  })
  const driftWire = fixture.takeWire()
  const cancel = await measure(20, async () => {
    await assert.rejects(fixture.run(cache, AbortSignal.abort(), first))
  })
  return {
    size,
    cold: sizes,
    coldWire: cold,
    pages,
    refresh,
    refreshWire,
    drift,
    driftWire,
    cancel,
  }
}

/** @param {number} size */
async function local(size) {
  const { run, bumpVersion, takeCounts } = localFixture(size)
  const root = join(temp, String(size))
  /** @type {import('../lib/types.js').ZoteroSearchResult | undefined} */
  let expected
  const cold = await measure(3, async (i) => {
    const result = await run(createSearchIndexCaches(join(root, String(i))))
    expected ??= result
    assert.deepEqual(result, expected)
  })
  const coldListings = takeCounts().listings / 3
  const reopened = await measure(12, async () =>
    assert.deepEqual(await run(createSearchIndexCaches(join(root, '0'))), expected),
  )
  const reopenCounts = takeCounts()
  const reopenedRequests = {
    listings: reopenCounts.listings / 12,
    batches: reopenCounts.batches / 12,
  }
  const execute = promisify(execFile)
  /** @type {number[]} */
  const restartQueries = []
  const processRestart = await measure(5, async () => {
    const { stdout } = await execute(process.execPath, [
      fileURLToPath(import.meta.url),
      '--reopen-local',
      join(root, '0'),
      String(size),
    ])
    const { result, requests, queryMs } = JSON.parse(stdout)
    assert.deepEqual(result, expected)
    assert.deepEqual(requests, { listings: 1, batches: 1 })
    restartQueries.push(queryMs)
  })
  const cache = createSearchIndexCaches(join(root, '0'))
  await run(cache)
  const memory = await measure(12, async () => assert.deepEqual(await run(cache), expected))
  bumpVersion()
  const drift = await measure(3, async () => {
    bumpVersion()
    assert.deepEqual(await run(cache), expected)
  })
  const cancel = await measure(10, () => assert.rejects(run(cache, AbortSignal.abort())))
  let baselineTimings
  if (baseline !== undefined) {
    const { runSearch: originalSearch } = await import(
      pathToFileURL(join(resolve(baseline), 'local/search-domain.js')).href
    )
    const original = localFixture(size, originalSearch)
    const baselineCold = await measure(3, async () =>
      assert.deepEqual(await original.run(createSearchIndexCaches()), expected),
    )
    const baselineListings = original.takeCounts().listings / 3
    const baselineCache = createSearchIndexCaches()
    await original.run(baselineCache)
    const baselineMemory = await measure(12, async () =>
      assert.deepEqual(await original.run(baselineCache), expected),
    )
    baselineTimings = { baselineCold, baselineListings, baselineMemory }
  }
  return {
    size,
    cold,
    coldListings,
    reopened,
    reopenedRequests,
    processRestart,
    processRestartQuery: statistics(restartQueries),
    memory,
    drift,
    cancel,
    ...baselineTimings,
  }
}

async function dynamicListing() {
  const size = 10_000
  const fixture = localFixture(size)
  const cache = createSearchIndexCaches(join(temp, 'dynamic-listing'))
  const window = {
    mode: /** @type {const} */ ('everything'),
    query: 'calibration',
    limit: 20,
    offset: 0,
  }
  /** @type {import('../lib/types.js').ZoteroSearchResult | undefined} */
  let page
  const cold = await measure(1, async () => {
    page = await fixture.run(cache, undefined, window)
  })
  const coldWire = fixture.takeWire()
  const warm = await measure(10, async () => {
    const result = await fixture.run(cache, undefined, window)
    assert.equal(result.total, page?.total)
  })
  const warmWire = fixture.takeWire()
  /** @param {{ endpoints: Record<string, number> }} wire */
  const keysRequests = (wire) =>
    Object.entries(wire.endpoints)
      .filter(([endpoint]) => endpoint.endsWith(':keys'))
      .reduce((total, [, count]) => total + count, 0)
  assert.ok(keysRequests(coldWire) > 0, 'cold dynamic listing must read ordered keys')
  assert.ok(keysRequests(warmWire) > 0, 'warm dynamic listing must revalidate ordered keys')
  return {
    size,
    query: window.query,
    total: page?.total ?? 0,
    cold,
    warm,
    coldWire,
    warmWire,
  }
}

async function semantic() {
  const identity = {
    key: 'synthetic',
    physicalKey: 'synthetic',
    revision: 'r1',
    fileDigests: {},
    dimension: 384,
    maxTokens: 512,
    pooling: 'mean',
    normalize: true,
    queryPrefix: '',
    documentPrefix: '',
    scoringVersion: 'v1',
  }
  const texts = Array.from({ length: 300 }, (_, i) => `Reservoir calibration ${i}`)
  const artifactId = digest('artifact')
  let generation = randomUUID()
  let calls = 0
  /** @param {readonly string[]} missing */
  const embed = async (missing) => {
    calls += missing.length
    return missing.map((text) =>
      Float32Array.from({ length: identity.dimension }, (_, i) => ((i + text.length) % 17) / 17),
    )
  }
  /** @param {import('../lib/enrichment/semantic/vector-cache.js').VectorCache} cache @param {AbortSignal} [signal] */
  const vectors = async (cache, signal) => {
    const store = createPersistentVectorStore(temp)
    try {
      return await cache.embed(texts, 'document', embed, signal, undefined, {
        store,
        artifacts: texts.map((_, chunkIndex) => [{ artifactId, generation, chunkIndex }]),
      })
    } finally {
      await store.close()
    }
  }
  /** @type {readonly Float32Array[] | undefined} */
  let expected
  /** @param {AbortSignal} [signal] */
  async function reopen(signal) {
    const cache = createVectorCache(identity)
    try {
      return await vectors(cache, signal)
    } finally {
      cache.dispose()
    }
  }
  const cold = await measure(3, async () => {
    generation = randomUUID()
    expected = await reopen()
  })
  assert.equal(calls, 3 * texts.length)
  calls = 0
  const reopened = await measure(15, async () => assert.deepEqual(await reopen(), expected))
  assert.equal(calls, 0)
  const memoryCache = createVectorCache(identity)
  await vectors(memoryCache)
  const memory = await measure(15, async () =>
    assert.deepEqual(await vectors(memoryCache), expected),
  )
  memoryCache.dispose()
  const docs = expected
  assert(docs)
  const query = docs[0]
  assert(query)
  const expectedScores = Float64Array.from(docs, (vector) => cosineSimilarity(query, vector))
  const runtime = new URL('../lib/enrichment/semantic/worker-runtime.js', import.meta.url).href
  const source = `
    import { parentPort } from 'node:worker_threads'
    import { serveModelWorker } from ${JSON.stringify(runtime)}
    await serveModelWorker(parentPort, {}, async () => ({
      dimension: 384, embed() { throw new Error('Scoring must not run inference') }, async dispose() {},
    }))
  `
  const worker = new Worker(new URL(`data:text/javascript,${encodeURIComponent(source)}`))
  let cosine
  try {
    await once(worker, 'message')
    const cancelled = new Int32Array(new SharedArrayBuffer(4))
    cosine = await measure(30, async (id) => {
      const reply = once(worker, 'message')
      worker.postMessage({ op: 'score', queries: [query], documents: docs, cancelled, id })
      const [result] = await reply
      assert.deepEqual(result, { type: 'scores', id, rows: [expectedScores] })
    })
  } finally {
    await worker.terminate()
  }
  const cancel = await measure(10, () => assert.rejects(reopen(AbortSignal.abort())))
  return {
    vectors: texts.length,
    cold,
    reopened,
    memory,
    cosine,
    cancel,
    reopenedEmbeddings: calls,
  }
}

async function journals() {
  const directory = join(temp, 'journals')
  await mkdir(directory)
  const cache = new JournalMetricsCache(directory)
  const names = Array.from({ length: 512 }, (_, i) => `Journal ${i}`)
  const digest = 'credential-digest'
  const record = { status: 'ready', official: [], custom: [], fetchedAt: Date.now() }
  await mapWithConcurrency(names, 8, async (publicationName) =>
    writeFile(
      join(
        directory,
        createHash('sha256').update(digest).update(publicationName).digest('hex') + '.json',
      ),
      JSON.stringify({ publicationName, result: record }),
    ),
  )
  const expected = await cache.journals(digest, AbortSignal.any([]))
  assert.deepEqual(expected.slice().sort(), names.slice().sort())
  const recover = await measure(15, async () =>
    assert.deepEqual(await cache.journals(digest, AbortSignal.any([])), expected),
  )
  const result = { entries: names.length, recover }
  if (baseline !== undefined) {
    const { JournalMetricsCache: OriginalCache } = await import(
      pathToFileURL(join(resolve(baseline), 'library/journal-metrics-cache.js')).href
    )
    const original = new OriginalCache(directory)
    const serial = await measure(15, async () =>
      assert.deepEqual(await original.journals(digest, AbortSignal.any([])), expected),
    )
    return { ...result, serial }
  }
  return result
}

/**
 * Run only the workloads selected by the invocation mode.
 *
 * Filtered-walk mode runs the four walk sizes and reports this process's peak
 * RSS. The full report runs all workloads and adds `steadyHeapMiB`, a heapUsed
 * snapshot taken after the Local searches and two forced GC passes (when
 * `--expose-gc` is present) and before later workloads. `rssMiB` is this
 * process's maxRSS; it excludes child processes and is separate from
 * `steadyHeapMiB`.
 *
 * @param {boolean} walkOnly
 * @param {{
 *   parsed: () => Promise<unknown>,
 *   artifactOperations: () => Promise<unknown>,
 *   local: (size: number) => Promise<unknown>,
 *   localWalk: (size: number) => Promise<unknown>,
 *   semantic: () => Promise<unknown>,
 *   journals: () => Promise<unknown>,
 *   dynamicListing: () => Promise<unknown>,
 * }} workloads
 */
export async function measureReport(walkOnly, workloads) {
  if (walkOnly)
    return {
      node: process.version,
      local: [
        await workloads.localWalk(1000),
        await workloads.localWalk(5000),
        await workloads.localWalk(10000),
        await workloads.localWalk(20000),
      ],
      rssMiB: process.resourceUsage().maxRSS / 1024,
    }
  const localReports = [await workloads.local(10_000), await workloads.local(100_000)]
  /** @type {number | undefined} */
  let steadyHeapMiB
  if (typeof global.gc === 'function') {
    global.gc()
    global.gc()
    steadyHeapMiB = Number((process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1))
  } else
    process.stderr.write(
      'measure-search-performance: --expose-gc not provided; steadyHeapMiB skipped\n',
    )
  return {
    node: process.version,
    parsed: await workloads.parsed(),
    artifacts: await workloads.artifactOperations(),
    local: localReports,
    ...(steadyHeapMiB === undefined ? {} : { steadyHeapMiB }),
    semantic: await workloads.semantic(),
    journals: await workloads.journals(),
    dynamicListing: await workloads.dynamicListing(),
  }
}

async function main() {
  const scratch = resolve(process.env.TMPDIR ?? '')
  assert(scratch !== resolve('.'), 'Set TMPDIR to a dedicated external scratch directory')
  assert(
    (await realpath(scratch)) === scratch,
    'TMPDIR must be a canonical directory, not a symlink',
  )
  assert((await stat(scratch)).isDirectory(), 'TMPDIR must be a directory')
  const [, , ...args] = process.argv
  const reopenedProcess = args[0] === '--reopen-local'
  const walkOnly = args[0] === '--filtered-walk'
  const [outputName, baselineArg, ...extra] = reopenedProcess || walkOnly ? args.slice(1) : args
  baseline = baselineArg
  assert(
    outputName && extra.length === 0,
    'Pass an output path and optionally a baseline lib directory',
  )
  const output = resolve(outputName)
  const relativeOutput = relative(scratch, output)
  assert(
    !isAbsolute(relativeOutput) &&
      relativeOutput !== '..' &&
      !relativeOutput.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`),
    'Choose an output path under TMPDIR',
  )
  assert(
    (await realpath(dirname(output))) === dirname(output),
    'Output directory must be canonical and must already exist',
  )
  if (reopenedProcess) {
    temp = dirname(output)
    const size = Number(baseline)
    assert(size === 10_000 || size === 100_000, 'Invalid Local fixture size')
    const { run, takeCounts } = localFixture(size)
    const start = performance.now()
    const result = await run(createSearchIndexCaches(output))
    const queryMs = performance.now() - start
    console.log(JSON.stringify({ result, requests: takeCounts(), queryMs }))
    return
  }
  temp = await mkdtemp(join(scratch, 'zotero-search-benchmark-'))
  try {
    const report = await measureReport(walkOnly, {
      parsed,
      artifactOperations,
      local,
      localWalk,
      semantic,
      journals,
      dynamicListing,
    })
    await writeFileAtomic(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
    console.log(JSON.stringify(report, null, 2))
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]

if (isMain) await main()
