/**
 * Fails when TypeScript reports a deprecated API in a production project.
 * Uses the compiler's own suggestion diagnostics so JSDoc `@deprecated`
 * contracts are enforced without a second parser.
 * @module scripts/check-deprecated
 */
import { API } from 'typescript/unstable/sync'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const projects = ['tsconfig.json', 'tsconfig.client.json']
const api = new API({ cwd: root })
const findings = []
try {
  for (const project of projects) {
    const snapshot = api.updateSnapshot({ openProjects: [project] })
    try {
      for (const loaded of snapshot.getProjects()) {
        for (const diagnostic of loaded.program.getSuggestionDiagnostics()) {
          if (diagnostic.reportsDeprecated !== true || diagnostic.fileName === undefined) continue
          const source = readFileSync(diagnostic.fileName, 'utf8')
          const before = source.slice(0, diagnostic.pos)
          const line = before.split('\n').length
          const column = diagnostic.pos - before.lastIndexOf('\n')
          findings.push(`${diagnostic.fileName}:${line}:${column} ${diagnostic.text}`)
        }
      }
    } finally {
      snapshot.dispose()
    }
  }
} finally {
  api.close()
}
if (findings.length > 0) {
  console.error(`deprecated API usage: ${findings.length}`)
  for (const finding of findings) console.error(finding)
  process.exitCode = 1
}
