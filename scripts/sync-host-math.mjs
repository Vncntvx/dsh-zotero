/**
 * Keep the checked-in host math grammar byte-for-byte tied to the pinned
 * `@deepseek-ai/dsh-client-ui-primitives` source.
 *
 * The host does not export `parseGfmWithMath` or `texParses` from `/client`,
 * so the plugin vendors the two files that define its settled math grammar.
 * `--check` fails when the pin changes, the source changes, or a generated file
 * is edited; `--write` regenerates both files and the lock.
 *
 * Usage: node scripts/sync-host-math.mjs --check|--write
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const hostPackage = '@deepseek-ai/dsh-client-ui-primitives'
const hostRoot = join(root, 'node_modules', hostPackage)
const hostMarkdown = join(hostRoot, 'src/client/markdown')
const vendorRoot = join(root, 'src/sources/vendor')
const mathPath = join(vendorRoot, 'host-math.ts')
const texPath = join(vendorRoot, 'host-tex-parses.ts')
const lockPath = join(vendorRoot, 'host-math.lock.json')
const header = `/**\n * Generated from ${hostPackage}@%VERSION%. Do not edit.\n * Regenerate with \`node scripts/sync-host-math.mjs --write\`.\n */\n`

/** @param {string} message */
function fail(message) {
  console.error(`sync-host-math: ${message}`)
  process.exitCode = 1
}

/** @param {string} path @returns {string | undefined} */
function read(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    fail(`missing ${path}; install the pinned host source or run npm install`)
    return undefined
  }
}

/** @param {string} value @returns {string} */
function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

/** @param {string} source @param {number} open @returns {number} */
function matchingBrace(source, open) {
  let depth = 0
  for (let index = open; index < source.length; index++) {
    if (source[index] === '{') depth++
    else if (source[index] === '}' && --depth === 0) return index
  }
  throw new Error(`unbalanced braces at ${open}`)
}

/** @param {string} katexSource @param {string} version @returns {string} */
function generatedParses(katexSource, version) {
  const interfaceStart = katexSource.indexOf("/** KaTeX's parse-only entry")
  const interfaceOpen = katexSource.indexOf('{', interfaceStart)
  const interfaceEnd = matchingBrace(katexSource, interfaceOpen)
  const functionStart = katexSource.indexOf('export function texParses(')
  const functionOpen = katexSource.indexOf('{', functionStart)
  const functionEnd = matchingBrace(katexSource, functionOpen)
  const cast = /const parsingKatex = .*$/mu.exec(katexSource)?.[0]
  if (interfaceStart === -1 || functionStart === -1 || cast === undefined)
    throw new Error('the pinned katex.tsx no longer has the expected texParses shape')
  return `${header.replace('%VERSION%', version)}import katex from 'katex'
import type { KatexOptions } from 'katex'

${katexSource.slice(interfaceStart, interfaceEnd + 1)}

/** The KaTeX module including that entry. */
${cast}

${katexSource.slice(functionStart, functionEnd + 1)}
`
}

/** @param {string} mathSource @param {string} version @returns {string} */
function generatedMath(mathSource, version) {
  const changed = mathSource.replace(
    "import { texParses } from './katex.tsx'",
    "import { texParses } from './host-tex-parses.js'",
  )
  if (changed === mathSource)
    throw new Error('the pinned math.ts no longer imports texParses from katex.tsx')
  return `${header.replace('%VERSION%', version)}${changed}`
}

/** @returns {string} */
function currentVersion() {
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const version = manifest.devDependencies?.[hostPackage]
  // The vendored grammar is tied to one exact host release, so the pin must be
  // an exact version — a range would let the installed source drift from the
  // recorded hashes. Any upstream prerelease shape is accepted (`-alpha.N`,
  // `-rc.N`, or a final release); only range syntax is refused.
  if (
    typeof version !== 'string' ||
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/u.test(version)
  )
    throw new Error(`package.json has no exact ${hostPackage} pin`)
  return version
}

/** @returns {string | undefined} */
function hostVersion() {
  const manifest = JSON.parse(read(join(hostRoot, 'package.json')) ?? '{}')
  return manifest.version
}

/**
 * @typedef {{ math: string, tex: string }} Generated
 * @param {string} version
 * @returns {Generated | undefined}
 */
function expected(version) {
  const math = read(join(hostMarkdown, 'math.ts'))
  const katex = read(join(hostMarkdown, 'katex.tsx'))
  if (math === undefined || katex === undefined) return undefined
  return {
    math: generatedMath(math, version),
    tex: generatedParses(katex, version),
  }
}

/**
 * @param {string} version
 * @param {string} mathSource
 * @param {string} katexSource
 * @param {Generated} files
 * @returns {string}
 */
function lockFor(version, mathSource, katexSource, files) {
  return `${JSON.stringify(
    {
      package: hostPackage,
      version,
      sources: {
        'katex.tsx': sha256(katexSource),
        'math.ts': sha256(mathSource),
      },
      generated: {
        'host-math.ts': sha256(files.math),
        'host-tex-parses.ts': sha256(files.tex),
      },
    },
    null,
    2,
  )}\n`
}

function main() {
  const mode = process.argv[2]
  if (mode !== '--check' && mode !== '--write') {
    fail('usage: node scripts/sync-host-math.mjs --check|--write')
    return
  }
  const version = currentVersion()
  const installed = hostVersion()
  if (installed !== version) {
    fail(`installed ${hostPackage} is ${installed ?? 'missing'}, expected ${version}`)
    return
  }
  const mathSource = read(join(hostMarkdown, 'math.ts'))
  const katexSource = read(join(hostMarkdown, 'katex.tsx'))
  if (mathSource === undefined || katexSource === undefined) return
  const files = expected(version)
  if (files === undefined) return
  const lock = lockFor(version, mathSource, katexSource, files)

  if (mode === '--write') {
    writeFileSync(mathPath, files.math)
    writeFileSync(texPath, files.tex)
    writeFileSync(lockPath, lock)
    console.log(`sync-host-math: wrote ${version} vendored grammar`)
    return
  }

  const currentLock = read(lockPath)
  if (currentLock === undefined) return
  let parsed
  try {
    parsed = JSON.parse(currentLock)
  } catch {
    fail(`${lockPath} is not valid JSON`)
    return
  }
  if (parsed.version !== version) fail(`lock version ${parsed.version} != pin ${version}`)
  if (parsed.sources?.['math.ts'] !== sha256(mathSource)) fail('host math.ts changed; run --write')
  if (parsed.sources?.['katex.tsx'] !== sha256(katexSource))
    fail('host katex.tsx changed; run --write')
  if (read(mathPath) !== files.math)
    fail('src/sources/vendor/host-math.ts is out of date; run --write')
  if (read(texPath) !== files.tex)
    fail('src/sources/vendor/host-tex-parses.ts is out of date; run --write')
  if (currentLock !== lock) fail('host-math.lock.json is out of date; run --write')
  if (process.exitCode !== 1) console.log(`sync-host-math: ok (${version})`)
}

main()
