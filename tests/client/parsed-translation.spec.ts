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

describe('translation planning edge shapes', () => {
  it('recognizes setext headings, explicit titles and underline-less headings', () => {
    const units = planMarkdownTranslation('Main\n====\n\nSub\n---\n\nBody', { title: 'Given' })
    expect(units[0]).toMatchObject({ text: 'Main\n====', headingLevel: 1 })
    expect(units[0]!.context).toMatchObject({ title: 'Given' })
    expect(units[1]).toMatchObject({ text: 'Sub\n---', headingLevel: 2 })
    expect(units[1]!.context.section).toBe('Main > Sub')
    const atx = planMarkdownTranslation('# Paper\n\nIntro\n\n## Methods\n\nText', { title: ' ' })
    expect(atx[0]!.context.title).toBe('Paper')
    expect(atx[1]!.context.outline).toContain('## Methods')
  })

  it('recognizes tilde fences, latex brackets and begin environments as preserved', () => {
    const units = planMarkdownTranslation(
      'Before\n\n~~~\ncode\n~~~\n\nAfter\n\n\\[\ny\n\\]\n\n\\begin{align}\nz\n\\end{align}\n',
    )
    expect(units.filter((unit) => unit.kind === 'preserve')).toHaveLength(3)
    expect(units.filter((unit) => unit.kind === 'translate').map((unit) => unit.text)).toEqual([
      'Before',
      'After',
    ])
  })

  it('splits prose at Chinese punctuation, newlines and trailing spaces', () => {
    for (const separator of ['。', '！', '？', ' ', '\n']) {
      const units = planMarkdownTranslation(`${'甲'.repeat(20)}${separator}${'乙'.repeat(20)}`, {
        limit: 24,
      })
      expect(units.length).toBeGreaterThan(1)
    }
    const spaced = planMarkdownTranslation('alpha beta gamma delta', { limit: 12 })
    expect(spaced.every((unit) => unit.text.length <= 12)).toBe(true)
    const noBoundary = planMarkdownTranslation('x'.repeat(50), { limit: 20 })
    expect(noBoundary.map((unit) => unit.text.length)).toEqual([20, 20, 10])
    const surrogate = planMarkdownTranslation(`a${'😀'.repeat(12)}`, { limit: 7 })
    expect(surrogate.map((unit) => unit.text).join('')).toBe(`a${'😀'.repeat(12)}`)
  })

  it('splits an oversized list at items and falls back when one item is too large', () => {
    const list = '- first item\n- second item\n- third item\n- fourth item'
    const split = planMarkdownTranslation(list, { limit: 35 })
    expect(split.length).toBeGreaterThan(1)
    expect(split.every((unit) => unit.shape === 'list')).toBe(true)
    const oversized = planMarkdownTranslation(`- ${'x'.repeat(60)}\n- tail`, { limit: 30 })
    expect(oversized.every((unit) => unit.shape === 'list')).toBe(true)
    expect(oversized.length).toBeGreaterThan(1)
    const numbered = planMarkdownTranslation('1. one\n2. two', { limit: 8 })
    expect(numbered.every((unit) => unit.text.length <= 8)).toBe(true)
  })

  it('falls back to prose splitting when a table header or row cannot fit', () => {
    const wide = planMarkdownTranslation('| A | B |\n| --- | --- |\n| 1 | 2 |', { limit: 10 })
    expect(wide.every((unit) => unit.shape === 'table')).toBe(true)
    const single = planMarkdownTranslation('| A |\n| --- |', { limit: 10 })
    expect(single[0]!.shape).toBe('table')
    const longRow = planMarkdownTranslation(
      '| A | B |\n| --- | --- |\n| 1 | 2 |\n| very long row value | more |',
      { limit: 30 },
    )
    expect(longRow.every((unit) => unit.shape === 'table')).toBe(true)
  })

  it('chains paragraphs until target and starts a new chunk when a block would overflow', () => {
    const text = ['aaaa', 'bbbb', 'cccc', 'dddd'].join('\n\n')
    expect(planMarkdownTranslation(text, { target: 10 }).length).toBeGreaterThan(1)
    const byLimit = planMarkdownTranslation(text, { limit: 10, target: 100 })
    expect(byLimit.every((unit) => unit.text.length <= 10)).toBe(true)
    const tableOnly = planMarkdownTranslation('| A | B |\n| --- | --- |\n| 1 | 2 |')
    expect(tableOnly[0]!.shape).toBe('table')
    expect(tableOnly[0]!.headingLevel).toBeUndefined()
  })

  it('returns no units for empty input and trims an empty context', () => {
    expect(planMarkdownTranslation('   \n\n')).toEqual([])
    expect(markdownTranslationContextText({})).toBeUndefined()
    expect(markdownTranslationContextText({ title: 'T', section: 'S' })).toBe(
      'Document title: T\n\nCurrent section: S',
    )
  })
})

describe('translation normalization and lifecycle edges', () => {
  it('handles empty runs, delay retries, concurrency clamps and abort before start', async () => {
    await expect(
      translateMarkdownDocument('', async () => 'x', { signal: new AbortController().signal }),
    ).resolves.toBe('')
    let calls = 0
    const output = await translateMarkdownDocument(
      'Hello',
      async () => {
        calls++
        if (calls === 1) throw new Error('transient')
        return '你好'
      },
      {
        signal: new AbortController().signal,
        retries: 1,
        retryDelayMs: 1,
        concurrency: 5,
      },
    )
    expect(output).toBe('你好')
    expect(calls).toBe(2)
    const before = new AbortController()
    before.abort(new Error('already'))
    await expect(
      translateMarkdownDocument('Hello', async () => 'x', { signal: before.signal }),
    ).rejects.toThrow('already')
    const single = await translateMarkdownDocument('Hello', async (text) => text, {
      signal: new AbortController().signal,
      concurrency: 0,
    })
    expect(single).toBe('Hello')
  })

  it('does not retry after the external signal aborts during a call', async () => {
    const controller = new AbortController()
    const translate = vi.fn(async () => {
      controller.abort(new Error('stop'))
      throw new Error('stopped')
    })
    await expect(
      translateMarkdownDocument('Hello', translate, {
        signal: controller.signal,
        retries: 2,
        retryDelayMs: 1,
      }),
    ).rejects.toThrow('stopped')
    expect(translate).toHaveBeenCalledOnce()
  })

  it('normalizes emphasis in list lines, inline spans and source headings', async () => {
    const translator = async (text: string) => {
      if (text.startsWith('#')) return '**Translated Heading**'
      if (text.startsWith('- ')) return '- **item**'
      return '**bold** and __second__\n# Model heading'
    }
    const output = await translateMarkdownDocument('# Source\n\n- one\n\nPlain', translator, {
      signal: new AbortController().signal,
    })
    expect(output).toContain('# Translated Heading')
    expect(output).toContain('- item')
    expect(output).toContain('bold and second')
    expect(output).not.toContain('# Model heading')
    const kept = await translateMarkdownDocument('**keep** this', async () => '**强** 这段', {
      signal: new AbortController().signal,
    })
    expect(kept).toContain('**强**')
    const emptyHeading = await translateMarkdownDocument('# Head', async () => ' \n ', {
      signal: new AbortController().signal,
      retries: 0,
    }).catch((error: unknown) => error)
    expect(emptyHeading).toBeInstanceOf(MarkdownTranslationError)
    const tooLong = await translateMarkdownDocument('Hello', async () => 'x'.repeat(40), {
      signal: new AbortController().signal,
      resultChars: 3,
    }).catch((error: unknown) => error)
    expect(tooLong).toBeInstanceOf(MarkdownTranslationError)
  })
})
