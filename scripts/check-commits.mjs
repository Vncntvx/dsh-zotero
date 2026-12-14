import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/**
 * The other language of a paired document, or undefined for an unpaired path.
 * @param {string} path @returns {string | undefined}
 */
function pairedPathOf(path) {
  if (path === 'README.md') return 'README.en.md'
  if (path === 'README.en.md') return 'README.md'
  if (!/^docs\/[^/]+\.md$/.test(path) || path === 'docs/AGENTS.md') return undefined
  return path.endsWith('.en.md') ? path.slice(0, -6) + '.md' : path.slice(0, -3) + '.en.md'
}

/** @param {string} message @param {string[]} paths */
export function commitIssues(message, paths) {
  const [subject = '', separator, ...body] = message.trimEnd().split('\n')
  const issues = []
  if (!/^[a-z]+\([^)\s]+\): \p{Extended_Pictographic}\S* \S/u.test(subject))
    issues.push('expected type(scope): emoji subject')
  if (separator || body.some((line) => !/^- \S/.test(line)))
    issues.push('separate the subject with a blank line and use only - bullets')
  const changes = new Set(paths)
  for (const path of changes) {
    if (/^dev(?:-lib)?\.cordis\.yml$/.test(path)) issues.push(`edit ${path}.example instead`)
    const pair = pairedPathOf(path)
    if (pair !== undefined && !changes.has(pair)) issues.push(`missing translation change: ${pair}`)
  }
  return issues
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  /** @param {...string} args */
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
  const range = process.argv[2] ?? 'HEAD^..HEAD'
  for (const sha of git('rev-list', '--no-merges', range).split('\n').filter(Boolean)) {
    const message = git('show', '-s', '--format=%B', sha)
    const paths = git(
      'diff-tree',
      '--root',
      '--no-commit-id',
      '--name-only',
      '--no-renames',
      '-r',
      '-z',
      sha,
    ).split('\0')
    for (const issue of commitIssues(message, paths)) {
      console.error(`${sha}: ${issue}`)
      process.exitCode = 1
    }
  }
}
