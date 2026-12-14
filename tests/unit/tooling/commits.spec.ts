import { expect, it } from 'vitest'
import { commitIssues } from '../../../scripts/check-commits.mjs'

const subject = 'chore(docs): \u267b\ufe0f simplify instructions'

it.each([
  'Chore(x): a',
  'chore: missing scope',
  'chore(x): missing icon',
  `${subject}\n- missing separator`,
  `${subject}\n\nsummary`,
])('rejects malformed commit %s', (message) => {
  expect(commitIssues(message, [])).toHaveLength(1)
})

it.each([
  'docs/new.md',
  'docs/new.en.md',
  'README.md',
  'README.en.md',
  'dev.cordis.yml',
  'dev-lib.cordis.yml',
])('rejects standalone %s', (path) => {
  expect(commitIssues(subject, [path])).toHaveLength(1)
})

it('reports only the missing README translation', () => {
  expect(commitIssues(subject, ['README.md', 'docs/new.md', 'docs/new.en.md'])).toEqual([
    'missing translation change: README.en.md',
  ])
})

it('accepts a bilingual change, instructions and template', () => {
  expect(
    commitIssues(`${subject}\n\n- update both languages\n- explain why\n`, [
      'README.md',
      'README.en.md',
      'docs/new.md',
      'docs/new.en.md',
      'docs/AGENTS.md',
      'dev.cordis.yml.example',
    ]),
  ).toEqual([])
})
