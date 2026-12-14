import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import type { Nodes } from 'mdast'
import { describe, expect, it } from 'vitest'
import {
  math as hostMath,
  mathFromMarkdown as hostMathFromMarkdown,
} from '../../src/sources/vendor/host-math.ts'

const root = new URL('../../', import.meta.url)
const hostRoot = new URL(
  'node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/markdown/',
  root,
)

function sha256(path: URL): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex')
}

function mathTypes(text: string): string[] {
  const root = fromMarkdown(text, {
    extensions: [gfm({ singleTilde: false }), hostMath(text)],
    mdastExtensions: [gfmFromMarkdown(), hostMathFromMarkdown()],
  })
  const types: string[] = []
  const visit = (node: Nodes): void => {
    if (node.type === 'math' || node.type === 'inlineMath' || node.type === 'image')
      types.push(node.type)
    if ('children' in node) for (const child of node.children) visit(child)
  }
  visit(root)
  return types
}

describe('vendored host math', () => {
  it('matches the pinned host source and generated lock', () => {
    const lock = JSON.parse(
      readFileSync(new URL('src/sources/vendor/host-math.lock.json', root), 'utf8'),
    ) as {
      package: string
      version: string
      sources: Record<string, string>
      generated: Record<string, string>
    }
    expect(lock.package).toBe('@deepseek-ai/dsh-client-ui-primitives')
    // The lock names the pin it was generated from; the pin script rewrites it.
    expect(lock.version).toBe(
      JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).devDependencies[
        '@deepseek-ai/dsh-client-ui-primitives'
      ],
    )
    expect(lock.sources['math.ts']).toBe(sha256(new URL('math.ts', hostRoot)))
    expect(lock.sources['katex.tsx']).toBe(sha256(new URL('katex.tsx', hostRoot)))
    expect(lock.generated['host-math.ts']).toBe(
      sha256(new URL('src/sources/vendor/host-math.ts', root)),
    )
    expect(lock.generated['host-tex-parses.ts']).toBe(
      sha256(new URL('src/sources/vendor/host-tex-parses.ts', root)),
    )
  })

  it('classifies the host delimiter forms and KaTeX fallback exactly', () => {
    expect(mathTypes('$a+b$')).toEqual(['inlineMath'])
    expect(mathTypes('$$a+b$$')).toEqual(['math'])
    expect(mathTypes('\\(a+b\\)')).toEqual(['inlineMath'])
    expect(mathTypes('\\[a+b\\]')).toEqual(['math'])
    expect(mathTypes('$a<b>c$')).toEqual(['inlineMath'])
    expect(mathTypes('$5 and $6')).toEqual([])
    expect(mathTypes('`$a+b$`')).toEqual([])
    expect(mathTypes('```md\n$a+b$\n```')).toEqual([])
  })

  it('falls back from invalid TeX the same way the host does', () => {
    expect(mathTypes('$![x](https://example.com/a?x=1&y=2)$')).toEqual(['image'])
    expect(mathTypes('$$\n![x](https://example.com/a?x=1&y=2)\n$$')).toContain('image')
    expect(mathTypes('\\(![x](https://example.com/a?x=1&y=2)\\)')).toEqual(['image'])
    expect(mathTypes('\\[![x](https://example.com/a?x=1&y=2)\\]')).toContain('image')
  })
})
