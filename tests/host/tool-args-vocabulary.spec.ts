/**
 * The tool boundary keeps the harness's argument vocabulary.
 *
 * Parameter schemas cannot express every refusal, so tool bodies hand-check
 * some arguments. Those refusals must be `ToolArgsError` / `INVALID_ARGS`;
 * `ZOTERO_INVALID_ARGUMENT` belongs to the domain and shared builders that
 * serve both the tool and the wire. The guard strips comments and literals
 * before looking for the identifier, so tool descriptions that mention the
 * old code and documentation comments do not count as usage.
 * @module tests/host/tool-args-vocabulary
 */

import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../src/', import.meta.url))
const toolRoots = ['tools', 'scholarly/tools']

/** Every `.ts` file under one tool root. */
async function toolFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true })
  return entries
    .filter((entry) => entry.endsWith('.ts'))
    .map((entry) => join(dir, entry))
    .sort()
}

/** Remove comments and string/template literals, preserving line numbers. */
function codeOnly(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//gu, (comment) => comment.replace(/[^\n]/gu, ' '))
    .replace(/\/\/.*$/gmu, '')
    .replace(/`(?:\\[\s\S]|[^`\\])*`/gu, (literal) => literal.replace(/[^\n]/gu, ' '))
    .replace(/'(?:\\[\s\S]|[^'\\\n])*'/gu, "''")
    .replace(/"(?:\\[\s\S]|[^"\\\n])*"/gu, '""')
}

/** Identifier uses of `ZOTERO_INVALID_ARGUMENT`, excluding strings and comments. */
function domainCodeUses(path: string, source: string): string[] {
  return codeOnly(source)
    .split('\n')
    .flatMap((line, index) =>
      /\bZOTERO_INVALID_ARGUMENT\b/u.test(line)
        ? [`src/${relative(root, path)}:${index + 1}`]
        : [],
    )
}

describe('tool argument vocabulary', () => {
  it('keeps ZOTERO_INVALID_ARGUMENT out of tool bodies', async () => {
    const files = (await Promise.all(toolRoots.map((dir) => toolFiles(join(root, dir))))).flat()
    expect(files.length).toBeGreaterThan(0)
    const hits: string[] = []
    for (const path of files) {
      hits.push(...domainCodeUses(path, await readFile(path, 'utf8')))
    }
    expect(hits, `move these tool refusals to invalidArgs():\n${hits.join('\n')}`).toEqual([])
  })
})
