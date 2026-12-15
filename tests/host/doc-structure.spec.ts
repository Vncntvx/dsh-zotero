import { readdirSync, readFileSync } from 'node:fs'
import { fromMarkdown } from 'mdast-util-from-markdown'
import type { Nodes } from 'mdast'
import { expect, it } from 'vitest'

const docs = new URL('../../docs/', import.meta.url)
const read = (name: string) => readFileSync(new URL(name, docs), 'utf8')
const files = readdirSync(docs).filter((name) => name.endsWith('.md') && name !== 'AGENTS.md')
const stems = new Set(files.map((name) => name.replace(/(?:\.en)?\.md$/, '')))

it('pairs unique workaround IDs and requires a review and removal plan for each', () => {
  const entries = (suffix: string, fields: string[]) => {
    const sections = read(`development-notes${suffix}.md`)
      .split(/^## /m)
      .slice(1)
      .filter((section) => /^DN-\d+(?=[:\uFF1A])/.test(section))
    const ids = sections.map((section) => {
      const id = /^DN-\d+(?=[:\uFF1A])/.exec(section)?.[0]
      expect(id, section.split('\n')[0]).toBeDefined()
      const labels = [...section.matchAll(/^- \*\*(.+?)\*\*[:\uFF1A]\s*\S/gm)]
      expect(
        labels.map((match) => match[1]),
        id,
      ).toEqual(fields)
      return id
    })
    expect(new Set(ids).size).toBe(ids.length)
    return ids
  }
  const english = entries('.en', [
    'Upstream',
    'Upstream feature',
    'Upstream defect',
    'Local patch',
    'Why this is a compromise',
    'Upstream expectation',
    'Review trigger',
    'Verification',
    'Follow-up',
  ])
  expect(
    entries('', [
      '上游',
      '上游特性',
      '上游缺陷',
      '本地补丁',
      '为什么是妥协',
      '上游期望',
      '复核触发',
      '验证',
      '后续处理',
    ]),
  ).toEqual(english)
})

it.each([...stems, '../README'])(
  'pairs both languages of %s, including list and heading structure',
  (stem) => {
    const outline = (name: string) =>
      fromMarkdown(read(name)).children.flatMap((node) => {
        if (node.type === 'heading') return [`h${node.depth}`]
        if (node.type === 'list') return [`list:${node.children.length}`]
        return []
      })
    expect(outline(`${stem}.en.md`)).toEqual(outline(`${stem}.md`))
  },
)

it.each(['', '.en'])('indexes every reader page in its own language (%s)', (language) => {
  const index = fromMarkdown(read(`index${language}.md`))
  const links: string[] = []
  function visit(node: Nodes) {
    if (node.type === 'link' && !node.url.startsWith('../') && node.url !== 'AGENTS.md')
      links.push(node.url)
    if ('children' in node) node.children.forEach(visit)
  }
  visit(index)
  const expected = [...stems].filter((stem) => !['index', 'plugin-detail'].includes(stem))
  expect(links.sort()).toEqual(expected.map((stem) => `${stem}${language}.md`).sort())
})

it.each([
  ['', 'zh'],
  ['.en', 'en'],
])('resolves the marketplace image relative to plugin-detail%s.md', (suffix, language) => {
  const image = `images/readme/project-overview.${language}.svg`
  expect(fromMarkdown(read(`plugin-detail${suffix}.md`)).children).toMatchObject([
    { type: 'paragraph', children: [{ type: 'image', url: image }] },
  ])
  expect(read(image)).toContain('<svg')
})
