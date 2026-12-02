/**
 * The ONNX inference session for one local embedding model.
 *
 * The runtime is `onnxruntime-web` executing its WASM backend inside Node:
 * portable across platforms and no native addon. Its build artifacts ship
 * inside this package (`./runtime.ts`), so nothing is installed on demand and
 * the plugin's dependency closure stays free of install scripts. The session is
 * created once per model, and `dispose` releases it. Inference metadata
 * (pooling, normalization, dimension) comes from the catalog entry the bundle
 * was verified against.
 *
 * Each batch is tokenized exactly once: one `TokenizedBatch` feeds both the
 * encoder inputs and the pooling masks. A caller `AbortSignal` is checked
 * before tokenizing and before/after every WASM run; an already executing run
 * is allowed to finish (WASM cannot be preempted), but no later batch starts.
 * Output tensors are validated for rank, shape, buffer length, finite values
 * and vector count before any cosine is computed.
 * @module dsh-zotero/enrichment/semantic/session
 */

import { setImmediate } from 'node:timers/promises'
import type { SemanticModelEntry } from '../../enrichment-model-catalog.js'
import { EMBED_BATCH_SIZE, EMBED_BATCH_TOKEN_BUDGET } from './batching.js'
import { loadSemanticRuntime } from './runtime.js'
import type { EmbeddingSide, EmbeddingTokenizer, TokenizedBatch } from './tokenizer.js'
import { createEmbeddingTokenizer } from './tokenizer.js'
import { l2NormalizeInPlace, poolTokenEmbeddings } from './tensor.js'

/** How many texts go through the encoder per run; the cache batches to the same size. */
export { EMBED_BATCH_SIZE }

/** One ONNX tensor as the session logic sees it. */
export interface SessionTensor {
  readonly dims: readonly number[]
  readonly data: Float32Array | BigInt64Array
}

/**
 * An explicit KV-cache input the encoder expects. Decoder-style ONNX exports
 * (Qwen3) need one zero-length `[batch, kvHeads, 0, headDim]` tensor per layer,
 * plus `position_ids`. The values come from the bundle's `config.json`, never
 * from a hardcoded guess.
 */
interface CacheInputSpec {
  readonly kvHeads: number
  readonly headDim: number
  readonly layers: number
}

/** The slice of an ONNX session the embedder needs. */
export interface SessionPort {
  readonly inputNames: readonly string[]
  readonly outputNames: readonly string[]
  /** Present only when the export declares explicit `past_key_values.*` inputs. */
  readonly cacheSpec?: CacheInputSpec
  run(
    feeds: Readonly<Record<string, SessionTensor>>,
    signal?: AbortSignal,
    outputName?: string,
  ): Promise<Record<string, SessionTensor>>
  release(): Promise<void>
}

/** Build an int64 tensor from padded ids/masks. */
export type Int64TensorFactory = (dims: readonly number[], data: BigInt64Array) => SessionTensor

/** The embedder half of one loaded model. */
export interface Embedder {
  readonly dimension: number
  /** A terminated isolated runtime cannot be reused by a later ranking scope. */
  readonly unavailable?: boolean
  /** Retain an independent owned lease for shared work that can outlive its caller. */
  readonly retain?: () => Embedder
  /**
   * Embed texts with the side's instruction prefix, in input order.
   * @param texts - the texts to embed.
   * @param side - which prefix applies.
   * @param signal - caller cancellation; checked between batches.
   */
  embed(
    texts: readonly string[],
    side: EmbeddingSide,
    signal?: AbortSignal,
  ): Promise<Float32Array[]>
  score?(
    queries: readonly Float32Array[],
    documents: readonly Float32Array[],
    signal?: AbortSignal,
  ): Promise<readonly Float64Array[]>
  /** Release the ONNX session; the embedder is unusable afterwards. */
  dispose(): Promise<void>
}

/** Which output tensor an encoder emits, decided once from the output names. */
type OutputShape = 'pooled' | 'hidden'

function outputShapeOf(outputNames: readonly string[]): OutputShape {
  if (outputNames.includes('sentence_embedding') || outputNames.includes('embeddings')) {
    return 'pooled'
  }
  if (outputNames.includes('last_hidden_state')) return 'hidden'
  throw new TypeError(
    `unsupported encoder outputs [${outputNames.join(', ')}]; expected sentence_embedding or last_hidden_state`,
  )
}

/** One tokenization drives both the feeds and the pooling masks. */
function feedsAndMasksOf(
  session: SessionPort,
  batch: TokenizedBatch,
  int64Tensor: Int64TensorFactory,
): {
  readonly feeds: Record<string, SessionTensor>
  readonly masks: BigInt64Array[]
} {
  const dims = [batch.batchSize, batch.sequenceLength]
  const feeds: Record<string, SessionTensor> = {}
  const has = (name: string): boolean => session.inputNames.includes(name)
  if (has('input_ids')) feeds.input_ids = int64Tensor(dims, batch.inputIds)
  if (has('attention_mask')) feeds.attention_mask = int64Tensor(dims, batch.attentionMask)
  if (has('token_type_ids'))
    feeds.token_type_ids = int64Tensor(dims, new BigInt64Array(batch.inputIds.length))
  if (has('position_ids')) {
    // Causal decoder exports need the position of every token. Padding
    // positions keep a valid index so the graph has no out-of-range gather.
    const positions = new BigInt64Array(batch.inputIds.length)
    for (let row = 0; row < batch.batchSize; row += 1) {
      for (let column = 0; column < batch.sequenceLength; column += 1) {
        positions[row * batch.sequenceLength + column] = BigInt(column)
      }
    }
    feeds.position_ids = int64Tensor(dims, positions)
  }
  if (session.cacheSpec !== undefined) {
    const { kvHeads, headDim, layers } = session.cacheSpec
    const empty = new Float32Array(0)
    for (let layer = 0; layer < layers; layer += 1) {
      for (const kind of ['key', 'value']) {
        const name = `past_key_values.${layer}.${kind}`
        if (has(name)) {
          feeds[name] = {
            dims: [batch.batchSize, kvHeads, 0, headDim],
            data: empty,
          }
        }
      }
    }
  }
  const masks: BigInt64Array[] = []
  for (let row = 0; row < batch.batchSize; row += 1) {
    masks.push(
      batch.attentionMask.subarray(row * batch.sequenceLength, (row + 1) * batch.sequenceLength),
    )
  }
  return { feeds, masks }
}

/** Preserve the calibrated batch membership and padded length for dynamic quantization. */
function* boundedBatches(batch: TokenizedBatch): Generator<TokenizedBatch> {
  const { batchSize, sequenceLength, inputIds, attentionMask } = batch
  const rowsPerRun = Math.max(1, Math.floor(EMBED_BATCH_TOKEN_BUDGET / sequenceLength))
  for (let row = 0; row < batchSize; row += rowsPerRun) {
    const size = Math.min(rowsPerRun, batchSize - row)
    const start = row * sequenceLength
    const end = (row + size) * sequenceLength
    yield {
      batchSize: size,
      sequenceLength,
      inputIds: inputIds.subarray(start, end),
      attentionMask: attentionMask.subarray(start, end),
    }
  }
}

function finiteData(output: SessionTensor): Float32Array {
  if (!(output.data instanceof Float32Array)) {
    throw new TypeError('encoder output is not a float32 tensor')
  }
  const data = output.data
  for (let i = 0; i < data.length; i += 1) {
    if (!Number.isFinite(data[i])) throw new RangeError(`non-finite output component at ${i}`)
  }
  return data
}

function rowsOf(
  output: SessionTensor,
  shape: OutputShape,
  spec: SemanticModelEntry,
  batch: TokenizedBatch,
  masks: readonly BigInt64Array[],
  expectedRows: number,
): Float32Array[] {
  const { dims } = output
  if (shape === 'pooled') {
    if (dims.length !== 2 || dims[0] !== expectedRows || dims[1] !== spec.dimension) {
      throw new TypeError(
        `encoder returned dims [${dims.join(', ')}]; expected [${expectedRows}, ${spec.dimension}]`,
      )
    }
    const data = finiteData(output)
    if (data.length < dims[0]! * spec.dimension) {
      throw new TypeError('encoder pooled buffer is shorter than its declared shape')
    }
    const rows: Float32Array[] = []
    for (let row = 0; row < dims[0]!; row += 1) {
      const vector = data.slice(row * spec.dimension, (row + 1) * spec.dimension)
      rows.push(spec.normalize ? l2NormalizeInPlace(vector) : vector)
    }
    return rows
  }
  if (dims.length !== 3) {
    throw new TypeError(`encoder hidden state has rank ${dims.length}; expected 3`)
  }
  const [rows, seq, dim] = dims as [number, number, number]
  if (dim !== spec.dimension) {
    throw new TypeError(
      `encoder hidden width ${dim} does not match catalog dimension ${spec.dimension}`,
    )
  }
  if (seq !== batch.sequenceLength || rows !== expectedRows || rows !== masks.length) {
    throw new TypeError(
      `encoder returned [${rows}, ${seq}] for a batch of ${expectedRows} × ${batch.sequenceLength}`,
    )
  }
  const data = finiteData(output)
  if (data.length < rows * seq * dim) {
    throw new TypeError('encoder hidden buffer is shorter than its declared shape')
  }
  const vectors: Float32Array[] = []
  for (let row = 0; row < rows; row += 1) {
    const base = row * seq * dim
    const slice = data.subarray(base, base + seq * dim)
    const maskRow = [...masks[row]!].map((value) => (value === 0n ? 0 : 1))
    const pooled = poolTokenEmbeddings(spec.pooling, slice, dim, seq, maskRow)
    if (pooled.length !== spec.dimension) {
      throw new TypeError(`pooled vector width ${pooled.length} does not match the catalog`)
    }
    vectors.push(spec.normalize ? l2NormalizeInPlace(pooled) : pooled)
  }
  return vectors
}

/**
 * The embedder over an open session. Batching, pooling, and normalization
 * live here; the session port only runs feeds.
 */
export function embedderOf(
  spec: SemanticModelEntry,
  tokenizer: EmbeddingTokenizer,
  session: SessionPort,
  int64Tensor: Int64TensorFactory,
): Embedder {
  const shape = outputShapeOf(session.outputNames)
  const outputName =
    shape === 'pooled'
      ? (session.outputNames.find((n) => n === 'sentence_embedding') ??
        session.outputNames.find((n) => n === 'embeddings')!)
      : 'last_hidden_state'
  return {
    dimension: spec.dimension,
    async embed(texts, side, signal) {
      signal?.throwIfAborted()
      const vectors: Float32Array[] = []
      for (let start = 0; start < texts.length; start += EMBED_BATCH_SIZE) {
        signal?.throwIfAborted()
        const group = texts.slice(start, start + EMBED_BATCH_SIZE)
        for (const batch of boundedBatches(tokenizer.batch(group, side))) {
          const { feeds, masks } = feedsAndMasksOf(session, batch, int64Tensor)
          signal?.throwIfAborted()
          const outputs = await session.run(feeds, signal, outputName)
          // A WASM run already in flight is allowed to finish; the next batch
          // must not start after cancellation.
          signal?.throwIfAborted()
          const output = outputs[outputName]
          if (output === undefined) {
            throw new TypeError(`encoder produced no ${outputName} output`)
          }
          const rows = rowsOf(output, shape, spec, batch, masks, batch.batchSize)
          if (rows.length !== batch.batchSize) {
            throw new TypeError(
              `encoder produced ${rows.length} vectors for ${batch.batchSize} texts`,
            )
          }
          vectors.push(...rows)
        }
      }
      return vectors
    },
    async dispose() {
      await session.release()
    },
  }
}

/**
 * Derive the KV-cache feed contract from the ONNX input names and the model's
 * `config.json`. Returns `undefined` for plain encoders. A decoder export that
 * declares cache inputs but omits the dimensions is a hard error: guessing
 * would produce a silently wrong tensor shape.
 * @param inputNames - the session's declared input tensor names.
 * @param config - the bundle's parsed `config.json`.
 */
export function cacheSpecOf(
  inputNames: readonly string[],
  config: Readonly<Record<string, unknown>>,
): CacheInputSpec | undefined {
  if (!inputNames.some((name) => name.startsWith('past_key_values.'))) return undefined
  const kvHeads = config.num_key_value_heads
  const hiddenSize = config.hidden_size
  const attentionHeads = config.num_attention_heads
  const headDim = config.head_dim
  const layers = config.num_hidden_layers
  const spec: CacheInputSpec = {
    kvHeads: typeof kvHeads === 'number' ? kvHeads : 0,
    headDim:
      typeof headDim === 'number'
        ? headDim
        : typeof hiddenSize === 'number' && typeof attentionHeads === 'number'
          ? hiddenSize / attentionHeads
          : 0,
    layers: typeof layers === 'number' ? layers : 0,
  }
  if (
    [spec.kvHeads, spec.headDim, spec.layers].some(
      (value) => !Number.isSafeInteger(value) || value <= 0,
    )
  ) {
    throw new TypeError('the encoder declares a KV cache but config.json omits its dimensions')
  }
  return spec
}

/**
 * Open the real WASM session for one verified bundle. Ownership of the ONNX
 * session transfers to this function: any failure after creation releases it
 * exactly once, and a release failure never masks the original error.
 * @param spec - the verified catalog entry.
 * @param dir - the bundle directory (already verified on disk).
 */
export async function openEmbedder(spec: SemanticModelEntry, dir: string): Promise<Embedder> {
  // The loader owns the runtime's environment (single thread, SIMD, log level)
  // and points its wasm loader at the packaged assets.
  const ort = await loadSemanticRuntime()
  const { readPinnedBundleFile, readJsonFile } = await import('./bundle.js')
  const modelBytes = await readPinnedBundleFile(spec, dir, 'onnx/model_quantized.onnx')
  const session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  })
  let released = false
  const release = async (): Promise<void> => {
    if (released) return
    released = true
    await session.release()
  }
  try {
    const readJson = async (path: string): Promise<unknown> => await readJsonFile(spec, dir, path)
    const config = (await readJson('config.json')) as Record<string, unknown>
    const cacheSpec = cacheSpecOf(session.inputNames, config)
    const port: SessionPort = {
      inputNames: session.inputNames,
      outputNames: session.outputNames,
      ...(cacheSpec === undefined ? {} : { cacheSpec }),
      async run(feeds, signal, outputName) {
        // The WASM backend may settle entirely through microtasks. Let the
        // worker receive queued cancellations before starting another run.
        await setImmediate()
        signal?.throwIfAborted()
        const tensorFeeds: Record<string, InstanceType<typeof ort.Tensor>> = {}
        for (const [name, tensor] of Object.entries(feeds)) {
          const isFloat = tensor.data instanceof Float32Array
          tensorFeeds[name] = new ort.Tensor(
            isFloat ? 'float32' : 'int64',
            tensor.data as BigInt64Array & Float32Array,
            [...tensor.dims],
          )
        }
        if (outputName === undefined) throw new TypeError('No semantic output was selected')
        const outputs = await session.run(tensorFeeds, [outputName])
        const result: Record<string, SessionTensor> = {}
        for (const [name, tensor] of Object.entries(outputs)) {
          result[name] = { dims: tensor.dims, data: tensor.data as Float32Array | BigInt64Array }
        }
        return result
      },
      release,
    }
    const int64Tensor: Int64TensorFactory = (dims, data) => ({ dims, data })
    const tokenizer = await createEmbeddingTokenizer(
      await readJson('tokenizer.json'),
      await readJson('tokenizer_config.json'),
      spec,
    )
    return embedderOf(spec, tokenizer, port, int64Tensor)
  } catch (error) {
    // Ownership transfer: the session is ours to release on every failure
    // after creation. A release failure must not replace the original error.
    await release().catch(() => undefined)
    throw error
  }
}
