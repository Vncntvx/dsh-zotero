/**
 * Release-machine wall-clock report for the existing synthetic benchmarks.
 *
 * CI never asserts milliseconds. This runner writes one report and can compare
 * it with a previously captured report on the same machine class; each numeric
 * timing may regress by at most 25%. `npm run perf:check` is intentionally
 * outside `release:check` and runs on the release machine only.
 */
import { execFile } from 'node:child_process'
import { mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { PERFORMANCE_REPORT_KIND, performanceRegressions } from './perf-regressions.mjs'

const run = promisify(execFile)
const root = fileURLToPath(new URL('..', import.meta.url))
const scratch = resolve(process.env.TMPDIR ?? '')
if (scratch === resolve('.') || (await realpath(scratch).catch(() => undefined)) !== scratch)
  throw new Error('Set TMPDIR to a canonical external scratch directory.')
if (!(await stat(scratch).catch(() => undefined))?.isDirectory())
  throw new Error('TMPDIR must be an existing directory.')
const args = process.argv.slice(2)
const baselineAt = args.indexOf('--baseline')
const baseline = baselineAt < 0 ? undefined : resolve(args[baselineAt + 1] ?? '')
if (baselineAt >= 0 && !args[baselineAt + 1]) throw new Error('Pass a baseline report path.')
const output = resolve(
  process.env.PERF_OUTPUT ?? join(scratch, `dsh-zotero-wallclock-${process.pid}.json`),
)
await mkdir(dirname(output), { recursive: true })

const env = { ...process.env, TMPDIR: scratch, TMP: scratch, TEMP: scratch }
const archivePath = join(scratch, `dsh-zotero-archive-${process.pid}.json`)
const searchPath = join(scratch, `dsh-zotero-search-${process.pid}.json`)
const researchStoreDirectory = join(scratch, `dsh-zotero-research-store-${process.pid}`)
try {
  await run(
    process.execPath,
    [join(root, 'scripts/measure-parsed-archive.mjs'), '--output', archivePath],
    {
      cwd: root,
      env,
      maxBuffer: 64 * 1024 * 1024,
    },
  )
  await run(
    process.execPath,
    ['--expose-gc', join(root, 'scripts/measure-search-performance.mjs'), searchPath],
    {
      cwd: root,
      env,
      maxBuffer: 64 * 1024 * 1024,
    },
  )
  await mkdir(researchStoreDirectory, { recursive: true })
  const researchStoreWorkloads = []
  for (const artifactCount of [10, 100, 1000]) {
    for (const revisionsPerArtifact of [1, 8]) {
      const workloadPath = join(
        researchStoreDirectory,
        `${artifactCount}-artifacts-${revisionsPerArtifact}-revisions.json`,
      )
      const storageRoot = join(
        researchStoreDirectory,
        `${artifactCount}-artifacts-${revisionsPerArtifact}-revisions-storage`,
      )
      /** @param {'prepare' | 'measure'} phase */
      const runResearchWorkload = async (phase) =>
        await run(
          process.execPath,
          [
            join(root, 'node_modules/vitest/vitest.mjs'),
            'run',
            'tests/host/research-store-wallclock.spec.ts',
            '--pool=forks',
          ],
          {
            cwd: root,
            env: {
              ...env,
              RESEARCH_PERF_ARTIFACTS: String(artifactCount),
              RESEARCH_PERF_REVISIONS: String(revisionsPerArtifact),
              RESEARCH_PERF_PHASE: phase,
              RESEARCH_PERF_STORAGE: storageRoot,
              ...(phase === 'measure' ? { RESEARCH_PERF_OUTPUT: workloadPath } : {}),
            },
            maxBuffer: 64 * 1024 * 1024,
          },
        )
      await runResearchWorkload('prepare')
      await runResearchWorkload('measure')
      researchStoreWorkloads.push(JSON.parse(await readFile(workloadPath, 'utf8')))
    }
  }
  const report = {
    kind: PERFORMANCE_REPORT_KIND,
    node: process.version,
    generatedAt: new Date().toISOString(),
    archive: JSON.parse(await readFile(archivePath, 'utf8')),
    search: JSON.parse(await readFile(searchPath, 'utf8')),
    researchStore: {
      storage: 'JsonStorage per-record storage-domain backend',
      workloads: researchStoreWorkloads,
    },
  }
  await writeFile(output, JSON.stringify(report, null, 2) + '\n', { mode: 0o600 })
  if (baseline !== undefined) {
    const previous = JSON.parse(await readFile(baseline, 'utf8'))
    const regressions = performanceRegressions(report, previous)
    if (regressions.length > 0)
      throw new Error(`Performance regression beyond 25%:\n${regressions.join('\n')}`)
  }
  console.log(JSON.stringify({ output, baseline: baseline ?? null }, null, 2))
} finally {
  await Promise.all([
    rm(archivePath, { force: true }),
    rm(searchPath, { force: true }),
    rm(researchStoreDirectory, { recursive: true, force: true }),
  ])
}
