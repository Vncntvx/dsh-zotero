import { expect, it, vi } from 'vitest'

vi.mock('../../../src/client/components/library/parsed-translation-storage.ts', () => ({
  saveParsedTranslation: vi.fn(async () => {
    throw new Error('storage exploded')
  }),
}))

import {
  clearParsedTranslationJobs,
  findParsedTranslationJob,
  startParsedTranslationJob,
} from '../../../src/client/components/library/parsed-translation-jobs.ts'

it('marks the result unavailable when the save itself rejects', async () => {
  clearParsedTranslationJobs()
  const settled = vi.fn()
  startParsedTranslationJob({
    sessionId: 'session',
    artifactId: 'paper',
    fingerprint: 'version',
    target: 'en',
    engine: 'model',
    title: 'Paper',
    onSettled: settled,
    run: async () => ({ text: 'Translated', segments: [] }),
  })
  await expect
    .poll(() => findParsedTranslationJob('paper', 'version')?.persisted)
    .toBe('unavailable')
  expect(settled).toHaveBeenCalledExactlyOnceWith('completed')
  expect(findParsedTranslationJob('paper', 'version')?.status).toBe('completed')
})
