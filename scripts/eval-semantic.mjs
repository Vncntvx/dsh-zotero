/**
 * Opt-in live acceptance for the semantic embedding runtime.
 *
 * It opens one installed model release through the production WASM worker,
 * runs the production tokenizer batch, encodes three texts, asserts finite
 * same-dimension vectors, and checks that the related pair scores above the
 * unrelated pair. The model must already be installed under the model root
 * (default ~/.dsh/models); the script performs no network access.
 *
 * Usage:
 *   npm run eval:semantic -- [--model=<key>] [--dir=<model-root>]
 *                           [--corpus=<path>] [--json] [--help]
 *
 * The default corpus treats lines 1 and 2 as related and line 3 as unrelated.
 * Exit code 2 means the model is not installed or the arguments are invalid.
 */

import { readFile } from 'node:fs/promises'
import { cpus, totalmem } from 'node:os'
import { fileURLToPath } from 'node:url'
import { DEFAULT_SEMANTIC_MODEL, semanticModelOf } from '../lib/enrichment-model-catalog.js'
import { activeModelReleaseOf, releaseDirOf } from '../lib/enrichment/model-active.js'
import { readJsonFile } from '../lib/enrichment/semantic/bundle.js'
import {
  resolveSemanticModelPhysicalDirSafe,
  resolveSemanticModelRoot,
} from '../lib/enrichment/model-dir.js'
import { createEmbeddingTokenizer } from '../lib/enrichment/semantic/tokenizer.js'
import { openWorkerEmbedder } from '../lib/enrichment/semantic/worker-embedder.js'

/** Default three-text corpus: first two share meaning, third is unrelated. */
export const DEFAULT_CORPUS = Object.freeze([
  'Graph neural networks predict molecular properties from atom and bond graphs.',
  'Deep learning models infer molecule properties from graph representations.',
  'The history of maritime trade in the nineteenth century.',
])

class CliError extends Error {
  /** @param {string} message @param {number} exitCode */
  constructor(message, exitCode) {
    super(message)
    this.exitCode = exitCode
  }
}

/**
 * Parse the command line without filesystem access or model loading.
 * @param {readonly string[]} argv
 * @returns {{ help: boolean, model: string, spec?: import('../lib/enrichment-model-catalog.js').SemanticModelEntry, dir?: string, corpusPath?: string, json: boolean }}
 */
export function optionsOf(argv) {
  /** @type {string} */
  let modelKey = DEFAULT_SEMANTIC_MODEL
  /** @type {string | undefined} */
  let dir
  /** @type {string | undefined} */
  let corpusPath
  let json = false
  for (const arg of argv) {
    if (arg === '--json') json = true
    else if (arg === '--help' || arg === '-h') return { help: true, model: modelKey, json }
    else if (arg.startsWith('--model=')) modelKey = arg.slice('--model='.length)
    else if (arg.startsWith('--dir=')) dir = arg.slice('--dir='.length)
    else if (arg.startsWith('--corpus=')) corpusPath = arg.slice('--corpus='.length)
    else
      throw new CliError(
        `unknown argument ${arg}; pass --model=<key>, --dir=<root>, --corpus=<path>, --json, or --help`,
        2,
      )
  }
  if (modelKey === '') throw new CliError('--model requires a key', 2)
  if (dir !== undefined && dir.trim() === '') throw new CliError('--dir requires a path', 2)
  if (corpusPath !== undefined && corpusPath.trim() === '')
    throw new CliError('--corpus requires a path', 2)
  const spec = semanticModelOf(modelKey)
  return {
    help: false,
    model: spec.key,
    spec,
    ...(dir === undefined ? {} : { dir }),
    ...(corpusPath === undefined ? {} : { corpusPath }),
    json,
  }
}

/** @returns {string} */
function helpText() {
  return [
    'Usage: npm run eval:semantic -- [--model=<key>] [--dir=<model-root>] [--corpus=<path>] [--json]',
    '',
    `Default model: ${DEFAULT_SEMANTIC_MODEL}; default root: ~/.dsh/models (DSH_HOME overrides ~/.dsh).`,
    'Requires an installed model: npm run assets:semantic -- --model=<key> --dir=<model-root>',
    'The default corpus has three lines; lines 1 and 2 are related and line 3 is unrelated.',
    'Opt-in live check; it performs no network access and runs outside release:check.',
  ].join('\n')
}

/** @param {string | undefined} corpusPath */
async function loadCorpus(corpusPath) {
  if (corpusPath === undefined) return [...DEFAULT_CORPUS]
  const text = await readFile(corpusPath, 'utf8')
  const lines = text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== '')
  if (lines.length < 3)
    throw new CliError('--corpus must contain at least three non-empty lines', 2)
  return lines.slice(0, 3)
}

/**
 * Resolve the installed canonical release directory for a semantic model.
 * @param {import('../lib/enrichment-model-catalog.js').SemanticModelEntry} spec
 * @param {string | undefined} configuredDir
 */
async function installedRelease(spec, configuredDir) {
  const root = resolveSemanticModelRoot(configuredDir)
  let physicalDir
  try {
    physicalDir = await resolveSemanticModelPhysicalDirSafe(spec.physicalKey, configuredDir)
  } catch (error) {
    throw new CliError(
      `cannot use semantic model root ${root}: ${error instanceof Error ? error.message : String(error)}`,
      2,
    )
  }
  const release = await activeModelReleaseOf(physicalDir)
  if (release === undefined)
    throw new CliError(
      `semantic model "${spec.key}" (${spec.physicalKey}) is not installed under ${root}. Run: npm run assets:semantic -- --model=${spec.key} --dir=${root}`,
      2,
    )
  return { root, release, dir: releaseDirOf(physicalDir, release) }
}

/** @param {Float32Array} a @param {Float32Array} b */
function cosine(a, b) {
  let dot = 0
  let na = 0
  let nb = 0
  for (let index = 0; index < a.length; index++) {
    const x = a[index] ?? 0
    const y = b[index] ?? 0
    dot += x * y
    na += x * x
    nb += y * y
  }
  if (na === 0 || nb === 0) throw new Error('cosine received a zero vector')
  return dot / Math.sqrt(na * nb)
}

/**
 * Read both pinned tokenizer JSON files and construct the embedding tokenizer.
 * Exported so fixture tests can inject the tokenizer factory and prove a
 * rejected file never reaches tokenizer construction.
 * @param {import('../lib/enrichment-model-catalog.js').SemanticModelEntry} spec
 * @param {string} dir
 * @param {AbortSignal | undefined} signal
 * @param {typeof createEmbeddingTokenizer} [createTokenizer]
 */
export async function loadPinnedTokenizer(
  spec,
  dir,
  signal,
  createTokenizer = createEmbeddingTokenizer,
) {
  signal?.throwIfAborted()
  const [tokenizerJson, tokenizerConfig] = await Promise.all([
    readJsonFile(spec, dir, 'tokenizer.json'),
    readJsonFile(spec, dir, 'tokenizer_config.json'),
  ])
  signal?.throwIfAborted()
  return await createTokenizer(tokenizerJson, tokenizerConfig, spec)
}

/** @param {readonly string[]} argv */
export async function main(argv = process.argv.slice(2)) {
  const options = optionsOf(argv)
  if (options.help) {
    process.stdout.write(`${helpText()}\n`)
    return
  }
  const spec = options.spec ?? semanticModelOf(options.model)
  const installed = await installedRelease(spec, options.dir)
  const corpus = await loadCorpus(options.corpusPath)
  const machine = {
    cpu: cpus()[0]?.model ?? 'unknown',
    cores: cpus().length,
    memoryGiB: Number((totalmem() / 1024 ** 3).toFixed(1)),
  }
  const controller = new AbortController()
  const onSignal = () => controller.abort(new CliError('cancelled', 130))
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  let embedder
  try {
    const tokenizer = await loadPinnedTokenizer(spec, installed.dir, controller.signal)
    const batch = tokenizer.batch(corpus, 'document')
    if (
      batch.batchSize !== corpus.length ||
      batch.sequenceLength <= 0 ||
      batch.inputIds.length !== batch.batchSize * batch.sequenceLength ||
      batch.attentionMask.length !== batch.inputIds.length ||
      !batch.attentionMask.some((mask) => mask === 1n)
    )
      throw new Error('tokenizer batch shape check failed')

    embedder = await openWorkerEmbedder(spec, installed.dir, undefined, controller.signal)
    const vectors = await embedder.embed(corpus, 'document', controller.signal)
    if (vectors.length !== corpus.length)
      throw new Error(`expected ${corpus.length} vectors, received ${vectors.length}`)
    for (const vector of vectors) {
      if (vector.length !== spec.dimension)
        throw new Error(`expected dimension ${spec.dimension}, received ${vector.length}`)
      if (!vector.every(Number.isFinite)) throw new Error('embedding contains a non-finite value')
    }
    const similar = cosine(vectors[0], vectors[1])
    const dissimilar = cosine(vectors[0], vectors[2])
    if (!(similar > dissimilar))
      throw new Error(
        `related pair cosine ${similar.toFixed(6)} is not greater than unrelated pair ${dissimilar.toFixed(6)}`,
      )
    const timings = []
    for (let run = 0; run < 5; run++) {
      const started = performance.now()
      await embedder.embed([corpus[0]], 'document', controller.signal)
      timings.push(performance.now() - started)
    }
    timings.sort((a, b) => a - b)
    const report = {
      model: spec.key,
      physicalModel: spec.physicalKey,
      dimension: spec.dimension,
      root: installed.root,
      release: installed.release,
      device: 'cpu-wasm',
      machine,
      node: process.version,
      corpusTexts: corpus.length,
      pairs: {
        similar: Number(similar.toFixed(6)),
        dissimilar: Number(dissimilar.toFixed(6)),
      },
      p50Ms: Number(timings[Math.floor(timings.length / 2)].toFixed(2)),
    }
    if (options.json) process.stdout.write(`${JSON.stringify(report)}\n`)
    else
      process.stdout.write(
        [
          `semantic model ok: ${report.model} (${report.physicalModel}), dimension ${report.dimension}`,
          `pairs: related=${report.pairs.similar} unrelated=${report.pairs.dissimilar}`,
          `p50: ${report.p50Ms} ms (${report.machine.cpu}, ${report.machine.cores} cores, ${report.machine.memoryGiB} GiB, Node ${report.node})`,
        ].join('\n') + '\n',
      )
  } finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
    await embedder?.dispose()
  }
}

const isMain = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]

if (isMain) {
  main().catch((error) => {
    process.stderr.write(
      `eval-semantic: ${error instanceof Error ? error.message : String(error)}\n`,
    )
    process.exitCode = error instanceof CliError ? error.exitCode : 1
  })
}
