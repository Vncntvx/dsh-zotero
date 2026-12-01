import { describe, expect, it, vi } from 'vitest'
import {
  MarkdownTranslationError,
  markdownTranslationContextText,
  planMarkdownTranslation,
  splitMarkdownForTranslation,
  translateMarkdownDocument,
  translateMarkdownDocumentSegments,
} from '../../src/client/parsed-translation.ts'

describe('splitMarkdownForTranslation', () => {
  it('keeps paragraph boundaries and every chunk below the limit', () => {
    const chunks = splitMarkdownForTranslation('# Title\n\nParagraph one.\n\nParagraph two.', 20)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.every((chunk) => chunk.length <= 20)).toBe(true)
    expect(chunks.join('\n\n')).toContain('Paragraph two.')
  })

  it('does not split a fenced block on its blank line', () => {
    const chunks = splitMarkdownForTranslation('Intro\n\n```\na\n\nb\n```\n\nOutro', 12)
    expect(chunks).toContain('```\na\n\nb\n```')
  })

  it('hard-splits a block that cannot fit at a sentence boundary', () => {
    const chunks = splitMarkdownForTranslation('a'.repeat(40), 12)
    expect(chunks.every((chunk) => chunk.length <= 12)).toBe(true)
    expect(chunks.join('')).toBe('a'.repeat(40))
  })

  it('starts a new chunk at a section and carries its heading path', () => {
    const units = planMarkdownTranslation(
      '# Paper\n\nOpening.\n\n## Method\n\nMethod body.\n\n### Detail\n\nDetail body.',
      { limit: 40, target: 18 },
    )
    const sections = units.map((unit) => unit.context.section)
    expect(sections).toContain('Paper > Method')
    expect(sections).toContain('Paper > Method > Detail')
    expect(units.some((unit) => unit.text.startsWith('## Method'))).toBe(true)
    expect(units.some((unit) => unit.text.startsWith('### Detail'))).toBe(true)
  })

  it('keeps code and display math out of translation units', () => {
    const units = planMarkdownTranslation(
      '# Paper\n\n```python\nprint("x")\n```\n\n$$\nx + y\n$$',
      { limit: 40 },
    )
    expect(units.find((unit) => unit.text.startsWith('```'))?.kind).toBe('preserve')
    expect(units.find((unit) => unit.text.startsWith('$$'))?.kind).toBe('preserve')
  })

  it('repeats a table header when a long table has to be split', () => {
    const table = [
      '| A | B |',
      '| --- | --- |',
      ...Array.from({ length: 10 }, (_, index) => `| value-${index} | row-${index} |`),
    ].join('\n')
    const chunks = splitMarkdownForTranslation(table, 60)
    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) {
      expect(chunk.startsWith('| A | B |\n| --- | --- |')).toBe(true)
      expect(chunk.length).toBeLessThanOrEqual(60)
    }
  })

  it('builds a bounded reference block for the model', () => {
    const context = markdownTranslationContextText({
      title: 'Paper',
      outline: '# Paper\n## Results',
      section: 'Paper > Results',
    })
    expect(context).toContain('Document title: Paper')
    expect(context).toContain('Current section: Paper > Results')
    expect(context!.length).toBeLessThanOrEqual(2_000)
  })
})

describe('translateMarkdownDocument', () => {
  it('keeps chunk order, skips code, and reports progress', async () => {
    const translate = vi.fn(async (text: string, _signal: AbortSignal) => `T(${text})`)
    const progress: Array<[number, number]> = []
    const result = await translateMarkdownDocument('One\n\nTwo\n\n```\ncode\n```', translate, {
      signal: new AbortController().signal,
      limit: 20,
      onProgress: (done, total) => progress.push([done, total]),
    })
    expect(translate).toHaveBeenCalledOnce()
    expect(translate.mock.calls[0]?.[0]).toBe('One\n\nTwo')
    expect(translate.mock.calls[0]?.[1]).toBeInstanceOf(AbortSignal)
    expect(result).toBe('T(One\n\nTwo)\n\n```\ncode\n```')
    expect(progress.at(-1)).toEqual([2, 2])
  })

  it('retries one failed chunk and then keeps the result', async () => {
    const translate = vi
      .fn()
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValueOnce('Translated')
    await expect(
      translateMarkdownDocument('One', translate, {
        signal: new AbortController().signal,
        retries: 1,
      }),
    ).resolves.toBe('Translated')
    expect(translate).toHaveBeenCalledTimes(2)
  })

  it('aborts the remaining chunks and names the failed position', async () => {
    const translate = vi.fn(async (text: string) => (text === 'One' ? 'First' : ''))
    const error = await translateMarkdownDocument('One\n\nTwo', translate, {
      signal: new AbortController().signal,
      limit: 4,
      concurrency: 1,
    }).catch((reason: unknown) => reason)
    expect(error).toBeInstanceOf(MarkdownTranslationError)
    expect((error as MarkdownTranslationError).chunk).toBe(2)
    expect((error as MarkdownTranslationError).total).toBe(2)
    expect(String((error as MarkdownTranslationError).cause)).toContain('empty or too long')
  })

  it('reuses successful chunks from the cache after a failed run', async () => {
    const cache = new Map<string, string>()
    const translate = vi
      .fn()
      .mockResolvedValueOnce('First')
      .mockRejectedValueOnce(new Error('nope'))
      .mockResolvedValueOnce('Second')
    const options = {
      signal: new AbortController().signal,
      limit: 4,
      concurrency: 1,
      cache,
    }
    await expect(
      translateMarkdownDocument('One\n\nTwo', translate, options),
    ).rejects.toBeInstanceOf(MarkdownTranslationError)
    expect(cache.size).toBe(1)
    await expect(translateMarkdownDocument('One\n\nTwo', translate, options)).resolves.toBe(
      'First\n\nSecond',
    )
    expect(translate).toHaveBeenCalledTimes(3)
  })

  it('normalizes model emphasis without changing markdown headings', async () => {
    const translate = vi.fn(async (text: string) =>
      text.startsWith('#') ? `**${text.replace(/^# /, '')}**` : `**${text}**`,
    )
    await expect(
      translateMarkdownDocument('# Paper\n\nBody text.', translate, {
        signal: new AbortController().signal,
        limit: 100,
      }),
    ).resolves.toBe('# Paper\n\nBody text.')
  })

  it('returns aligned source and translated segments for comparison', async () => {
    const translate = vi.fn(async (text: string) => (text.startsWith('##') ? '结果' : `T(${text})`))
    const result = await translateMarkdownDocumentSegments(
      '## Results\n\nOne.\n\n```\ncode\n```',
      translate,
      { signal: new AbortController().signal, limit: 100 },
    )
    expect(result.text).toBe('## 结果\n\nT(One.)\n\n```\ncode\n```')
    expect(result.segments).toEqual([
      { source: '## Results', translated: '## 结果' },
      { source: 'One.', translated: 'T(One.)' },
      { source: '```\ncode\n```', translated: '```\ncode\n```' },
    ])
  })
})
