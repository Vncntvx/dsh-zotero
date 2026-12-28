/** Keep host execution declarations and Host Cordis Context merges out of browser TypeScript programs. */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { computeLineStarts, createScanner, SyntaxKind } from 'typescript/ast'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const hostEntries = [
  /\/@deepseek-ai\/dsh-(?:jobs|tools|agent)\/lib\/types\/index\.d\.ts$/,
  /\/src\/(?:service|job-kinds|write-call|http-client|result-delivery)\.ts$/,
]
const sourceFile = /\.[cm]?tsx?$/
const cordisModule = '@deepseek-ai/cordis'
const sharedContextPackage = 'dsh-typert-protocol'

/** @param {readonly string[]} files @returns {string[]} offending compiler inputs */
export function clientDeclarationProblems(files) {
  return files.filter((file) =>
    hostEntries.some((pattern) => pattern.test(file.replaceAll('\\', '/'))),
  )
}

/** @param {string} file @returns {boolean} whether the file belongs to a browser face */
function isClientFace(file) {
  const path = file.replaceAll('\\', '/')
  const marker = '/node_modules/@deepseek-ai/'
  const index = path.lastIndexOf(marker)
  if (index !== -1) {
    const packagePath = path.slice(index + marker.length)
    if (packagePath.startsWith(`${sharedContextPackage}/`)) return true
    // dsh-client-modules/client imports Loader from this Cordis runtime package.
    if (packagePath.startsWith('cordis-plugin-loader/')) return true
    return /^[^/]+\/(?:lib\/types|src)\/client\//.test(packagePath)
  }
  const prefix = `${root.replaceAll('\\', '/')}/`
  if (!path.startsWith(prefix)) return false
  const local = path.slice(prefix.length)
  return local.startsWith('src/client/') || local.startsWith('tests/client/')
}

/**
 * Find a top-level `interface Context` merged into `declare module '@deepseek-ai/cordis'`.
 * @param {string} text - source text to scan.
 * @param {boolean} jsx - whether to parse JSX/TSX syntax.
 * @returns {number | undefined} zero-based character offset of the interface token.
 */
function contextMergeOffset(text, jsx) {
  const scanner = createScanner(true, jsx ? 1 : 0, text)
  const tokens = []
  for (;;) {
    const kind = scanner.scan()
    if (kind === SyntaxKind.EndOfFile) break
    tokens.push({ kind, value: scanner.getTokenValue(), pos: scanner.getTokenStart() })
  }
  for (let i = 0; i + 3 < tokens.length; i += 1) {
    if (tokens[i].kind !== SyntaxKind.DeclareKeyword) continue
    if (tokens[i + 1].kind !== SyntaxKind.ModuleKeyword) continue
    if (tokens[i + 2].kind !== SyntaxKind.StringLiteral) continue
    if (tokens[i + 2].value !== cordisModule) continue
    if (tokens[i + 3].kind !== SyntaxKind.OpenBraceToken) continue
    let depth = 1
    for (let j = i + 4; j < tokens.length; j += 1) {
      const token = tokens[j]
      if (
        depth === 1 &&
        token.kind === SyntaxKind.InterfaceKeyword &&
        tokens[j + 1]?.kind === SyntaxKind.Identifier &&
        tokens[j + 1]?.value === 'Context'
      )
        return token.pos
      if (token.kind === SyntaxKind.OpenBraceToken) depth += 1
      else if (token.kind === SyntaxKind.CloseBraceToken) {
        depth -= 1
        if (depth === 0) break
      }
    }
  }
  return undefined
}

/**
 * Find Cordis Context augmentations reachable from a browser program outside allowed client faces.
 * @param {readonly string[]} files - compiler inputs from a browser program.
 * @returns {string[]} `file:line` findings relative to the repository root.
 */
export function clientContextProblems(files) {
  const problems = []
  for (const file of files) {
    if (!sourceFile.test(file) || isClientFace(file)) continue
    const text = readFileSync(file, 'utf8')
    if (!text.includes(cordisModule) || !text.includes('Context')) continue
    const offset = contextMergeOffset(text, /\.[cm]?tsx$/.test(file))
    if (offset === undefined) continue
    const starts = computeLineStarts(text)
    let line = 0
    while (line + 1 < starts.length && starts[line + 1] <= offset) line += 1
    problems.push(`${relative(root, file).replaceAll('\\', '/')}:${line + 1}`)
  }
  return problems
}

/** @param {string} [project] @returns {string[]} actual compiler-resolved files */
export function clientProgramFiles(project = resolve(root, 'tsconfig.client.json')) {
  const output = execFileSync(
    process.execPath,
    [resolve(root, 'node_modules/typescript/bin/tsc'), '-p', project, '--listFilesOnly'],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    },
  )
  return output.trim().split(/\r?\n/).filter(Boolean)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const projects = ['tsconfig.client.json', 'tsconfig.client-test.json']
  let failed = false
  for (const name of projects) {
    const files = clientProgramFiles(resolve(root, name))
    for (const file of clientDeclarationProblems(files)) {
      console.error(`Browser declaration program includes host execution: ${relative(root, file)}`)
      failed = true
    }
    for (const finding of clientContextProblems(files)) {
      console.error(`Browser declaration program loads a Host Context merge: ${finding}`)
      failed = true
    }
  }
  if (failed) process.exitCode = 1
  else
    console.log(
      'client declaration boundary ok: browser programs contain no host execution entries or Host Cordis Context merges',
    )
}
