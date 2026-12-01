import { expect, it, vi } from 'vitest'
import {
  clearParsedTranslation,
  loadLatestParsedTranslation,
  loadParsedTranslation,
  saveParsedTranslation,
} from '../../../src/client/components/library/parsed-translation-storage.ts'

function storage() {
  const values = new Map<string, string>()
  return {
    get length() {
      return values.size
    },
    key(index: number) {
      return Array.from(values.keys())[index] ?? null
    },
    getItem(key: string) {
      return values.get(key) ?? null
    },
    setItem(key: string, value: string) {
      values.set(key, value)
    },
    removeItem(key: string) {
      values.delete(key)
    },
  }
}

it('round-trips a complete translation with its aligned segments', () => {
  const store = storage()
  saveParsedTranslation(
    {
      artifactId: 'paper',
      fingerprint: 'version',
      target: 'zh',
      engine: 'browser',
      text: '# 标题\n\n正文',
      segments: [
        { source: '# Title', translated: '# 标题' },
        { source: 'Body', translated: '正文' },
      ],
    },
    store,
  )
  expect(
    loadParsedTranslation({ artifactId: 'paper', fingerprint: 'version', target: 'zh' }, store),
  ).toMatchObject({
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'zh',
    engine: 'browser',
    text: '# 标题\n\n正文',
    segments: [
      { source: '# Title', translated: '# 标题' },
      { source: 'Body', translated: '正文' },
    ],
  })
  expect(
    loadParsedTranslation({ artifactId: 'paper', fingerprint: 'other', target: 'zh' }, store),
  ).toBeUndefined()
})

it('restores the most recent target for one document version', () => {
  const store = storage()
  vi.spyOn(Date, 'now').mockReturnValueOnce(1).mockReturnValueOnce(2)
  saveParsedTranslation(
    { artifactId: 'paper', fingerprint: 'version', target: 'en', engine: 'model', text: 'English' },
    store,
  )
  saveParsedTranslation(
    { artifactId: 'paper', fingerprint: 'version', target: 'zh', engine: 'browser', text: '中文' },
    store,
  )
  expect(
    loadLatestParsedTranslation({ artifactId: 'paper', fingerprint: 'version' }, store)?.target,
  ).toBe('zh')
})

it('keeps only the newest translations in the small local cache', () => {
  const store = storage()
  let tick = 1
  vi.spyOn(Date, 'now').mockImplementation(() => tick++)
  for (let index = 0; index < 7; index += 1)
    saveParsedTranslation(
      {
        artifactId: `paper-${index}`,
        fingerprint: 'version',
        target: 'en',
        engine: 'model',
        text: `Text ${index}`,
      },
      store,
    )
  expect(store.length).toBe(6)
  expect(
    loadParsedTranslation({ artifactId: 'paper-0', fingerprint: 'version', target: 'en' }, store),
  ).toBeUndefined()
})

it('clears one document version when its artifact changes', () => {
  const store = storage()
  saveParsedTranslation(
    { artifactId: 'paper', fingerprint: 'old', target: 'en', engine: 'model', text: 'Old' },
    store,
  )
  clearParsedTranslation({ artifactId: 'paper', fingerprint: 'old' }, store)
  expect(
    loadLatestParsedTranslation({ artifactId: 'paper', fingerprint: 'old' }, store),
  ).toBeUndefined()
})
