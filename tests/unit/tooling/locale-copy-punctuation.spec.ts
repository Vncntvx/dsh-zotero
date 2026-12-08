import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { auditDictionary } from '../../../scripts/zh-copy-audit.mjs'

const dictionary = { file: 'fixture.ts', name: 'readerZh', prose: ['body', 'prompt'] }

describe('Chinese notice punctuation', () => {
  it('audits each shipped Chinese dictionary through the release command', () => {
    const result = execFileSync(process.execPath, ['scripts/zh-copy-audit.mjs'], {
      encoding: 'utf8',
    })
    expect(result).toMatch(/across 6 dictionaries/u)
  })

  it('flags short notifications and preserves prose and prompts', () => {
    const result = auditDictionary(
      `export const readerZh = {
        shortNotice: '密码错误。请重试。',
        longNotice: '已离线。请排查。随后刷新。',
        body: '这里是阅读器的说明。',
        prompt: '解释选中的段落。',
      }`,
      dictionary,
    )
    expect(result).toEqual({
      total: 4,
      failures: ['fixture.ts:shortNotice (2 sentence(s)) ends with 句号'],
    })
  })

  it('fails when the configured dictionary export is absent', () => {
    expect(() => auditDictionary('export const wrongName = {}', dictionary)).toThrow(
      'fixture.ts: expected an exported dictionary object named readerZh',
    )
  })
})
