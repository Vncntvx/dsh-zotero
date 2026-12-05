/** Compare Host event-loop delay for the same valid 128 MiB figure archive. */
import { performance } from 'node:perf_hooks'
import { mkdir, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { zipSync } from 'fflate'
import { ArchiveProcessor } from '../lib/enrichment/archive-worker.js'
import { extractParsedFiles } from '../lib/enrichment/zip.js'

const scratch = resolve(process.env.TMPDIR ?? '')
if (
  scratch === resolve('.') ||
  (await realpath(scratch)) !== scratch ||
  !(await stat(scratch)).isDirectory()
)
  throw new Error(
    'Set TMPDIR to a canonical external scratch directory before running the benchmark.',
  )
const args = process.argv.slice(2)
if (args.length !== 0 && (args.length !== 2 || args[0] !== '--output' || !args[1]))
  throw new Error('Usage: node scripts/measure-parsed-archive.mjs [--output <path>]')
let outputPath = args[1]
if (outputPath === undefined) {
  for (const directory of [process.env.TMPDIR, process.env.TMP, process.env.TEMP]) {
    if (!directory) continue
    const candidate = resolve(directory)
    if (candidate !== scratch && !candidate.startsWith(scratch + '/')) continue
    if ((await realpath(candidate).catch(() => undefined)) !== candidate) continue
    if (!(await stat(candidate).catch(() => undefined))?.isDirectory()) continue
    outputPath = join(candidate, 'dsh-zotero-archive-performance.json')
    break
  }
}
if (outputPath === undefined) throw new Error('Set TMPDIR or pass --output <path>.')
const output = resolve(outputPath)
const relativeOutput = relative(scratch, output)
if (
  isAbsolute(relativeOutput) ||
  relativeOutput === '..' ||
  relativeOutput.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`)
)
  throw new Error('Pass --output with a path under TMPDIR.')
let ancestor = dirname(output)
for (;;) {
  const actual = await realpath(ancestor).catch((error) => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  if (actual !== undefined) {
    if (actual !== ancestor) throw new Error('Archive output directories cannot be symlinks.')
    break
  }
  ancestor = dirname(ancestor)
}

const figureCount = 16
const figureBytes = 8 * 1024 * 1024
const markdown =
  '# Archive measurement\n\n' +
  Array.from({ length: figureCount }, (_, i) => `![Figure ${i}](images/figure${i}.png)`).join(
    '\n\n',
  )
/** @type {Record<string, Uint8Array>} */
const entries = { 'full.md': new TextEncoder().encode(markdown) }
for (let i = 0; i < figureCount; i++) {
  const bytes = new Uint8Array(figureBytes)
  bytes.fill(i)
  entries[`images/figure${i}.png`] = bytes
}
const archive = zipSync(entries)
const processor = new ArchiveProcessor()
const signal = new AbortController().signal

/** @typedef {{ elapsedMs: number, maxDelayMs: number }} Sample */

/**
 * @param {'synchronous' | 'worker'} mode
 * @returns {Promise<Sample>} one observation of elapsed time and event-loop delay.
 */
async function measure(mode) {
  let previous = performance.now()
  let maxDelayMs = 0
  const heartbeat = setInterval(() => {
    const now = performance.now()
    maxDelayMs = Math.max(maxDelayMs, now - previous - 1)
    previous = now
  }, 1)
  const started = performance.now()
  try {
    const result =
      mode === 'worker'
        ? await processor.run(signal, () => processor.extract(archive, signal))
        : extractParsedFiles(archive)
    const elapsedMs = performance.now() - started
    // Let the timer delayed by extraction run before ending the observation.
    await new Promise((resolve) => setTimeout(resolve, 0))
    if (
      result.markdown !== markdown ||
      result.images.length !== figureCount ||
      result.images.reduce((sum, image) => sum + image.data.byteLength, 0) !==
        figureCount * figureBytes
    )
      throw new Error('Archive measurement lost document data')
    return { elapsedMs, maxDelayMs }
  } finally {
    clearInterval(heartbeat)
  }
}

// Discard the first import/JIT and Worker startup observation for each arm.
await measure('synchronous')
await measure('worker')
/** @type {{ synchronous: Sample[], worker: Sample[] }} */
const samples = { synchronous: [], worker: [] }
for (let i = 0; i < 3; i++) {
  samples.synchronous.push(await measure('synchronous'))
  samples.worker.push(await measure('worker'))
}
/** @param {Sample[]} rows @param {keyof Sample} field @returns {number} the middle sample's value. */
const median = (rows, field) => rows.map((row) => row[field]).sort((a, b) => a - b)[1]
const report = {
  kind: 'synthetic archive measurement; emitted production JS; no network',
  node: process.version,
  archiveBytes: archive.byteLength,
  figureBytes: figureCount * figureBytes,
  figureCount,
  samples,
  medianMaxDelayMs: {
    synchronous: median(samples.synchronous, 'maxDelayMs'),
    worker: median(samples.worker, 'maxDelayMs'),
  },
}
await mkdir(dirname(output), { recursive: true, mode: 0o700 })
await writeFileAtomic(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
console.log(JSON.stringify({ output, ...report }, null, 2))
