/**
 * The README tool inventory is a user-facing contract. The registries own the
 * names; this guard keeps the three tables and the counted sentence in step
 * with them.
 * @module tests/host/doc-tool-list
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  PARSED_SEARCH_TOOL,
  ZOTERO_READ_TOOL_NAMES,
  ZOTERO_TOOL_NAMES,
  ZOTERO_WRITE_TOOL_NAMES,
} from '../../src/constants.js'
import { SCHOLARLY_TOOL_NAMES } from '../../src/scholarly/types.js'

const read = (name: string) =>
  readFile(fileURLToPath(new URL(`../../${name}`, import.meta.url)), 'utf8')
const names = (text: string) =>
  [...new Set(text.match(/(?:zotero|scholarly)_[a-z_]+/gu) ?? [])].sort()
const section = (text: string, heading: RegExp) => {
  const lines = text.split('\n')
  const start = lines.findIndex((line) => heading.test(line))
  expect(start).toBeGreaterThanOrEqual(0)
  const body: string[] = []
  for (const line of lines.slice(start)) {
    if (body.length > 0 && line.startsWith('### ')) break
    body.push(line)
  }
  return body.join('\n')
}

const registered = new Set<string>([
  ...ZOTERO_TOOL_NAMES,
  ...SCHOLARLY_TOOL_NAMES,
  PARSED_SEARCH_TOOL,
])

describe('README tool inventory', () => {
  it.each(['README.md', 'README.en.md'])('%s lists the optional tool tables', async (file) => {
    const text = await read(file)
    expect(names(section(text, /### (?:本地读取工具|Local read tools)/u))).toEqual(
      [...ZOTERO_READ_TOOL_NAMES].sort(),
    )
    expect(names(section(text, /### (?:学术检索工具|Scholarly retrieval tools)/u))).toEqual(
      [...SCHOLARLY_TOOL_NAMES].sort(),
    )
    expect(names(section(text, /### (?:解析检索工具|Parsed-search tool)/u))).toEqual([
      PARSED_SEARCH_TOOL,
    ])
    expect(names(text).filter((name) => !registered.has(name))).toEqual([])
  })

  it.each([
    [
      'README.md',
      /24 个本地工具（9 个读工具 \+ 15 个写工具）/u,
      /启用 `dsh-zotero\/enrichment` 时另有 1 个解析检索工具/u,
    ],
    [
      'README.en.md',
      /24 local tools \(9 read \+ 15 write\)/u,
      /enabling `dsh-zotero\/enrichment` adds 1 parsed-search tool/u,
    ],
  ])('%s counts the registries', async (file, local, parsed) => {
    const text = await read(file)
    expect(local.test(text)).toBe(true)
    expect(parsed.test(text)).toBe(true)
    expect(ZOTERO_TOOL_NAMES).toHaveLength(24)
    expect(ZOTERO_READ_TOOL_NAMES).toHaveLength(9)
    expect(ZOTERO_WRITE_TOOL_NAMES).toHaveLength(15)
    expect(SCHOLARLY_TOOL_NAMES).toHaveLength(7)
  })
})
