import { expect, it } from 'vitest'
import { ownershipIssues } from '../../../scripts/test-lint.mjs'

it.each([
  ['tests/unit/a.spec.ts', `import './b.spec.js'`],
  ['tests/helpers/x.ts', `export * from '../host/support/stub.ts'`],
  ['tests/client/helpers/x.ts', `import('../support/stub.ts')`],
  ['tests/client/a/support/x.ts', `import '../../b/support/stub.ts'`],
  ['tests/host/a.spec.ts', `import '../client/helpers/mount.ts'`],
  ['src/local/a.ts', `import('../enrichment/service.js')`],
  ['tests/unit/a.spec.ts', `expect(result).toMatchInlineSnapshot()`],
  ['tests/unit/a.spec.ts', `expect(run).toThrowErrorMatchingSnapshot()`],
])('rejects %s: %s', (file, source) => {
  expect(ownershipIssues([[file, source]])).toHaveLength(1)
})

it('detects cycles across emitted and TS specifiers', () => {
  expect(
    ownershipIssues([
      ['tests/helpers/a.ts', `import './b.js'`],
      ['tests/helpers/b.tsx', `export * from './a.ts'`],
    ]),
  ).toEqual([expect.stringContaining('cycle')])
})

it('allows module support to use shared fixtures and ignores example strings', () => {
  expect(
    ownershipIssues([
      ['tests/host/a.spec.ts', `import './support/stub.js'; const example = 'a.toMatchSnapshot()'`],
      ['tests/host/support/stub.ts', `import '../../helpers/a.ts'`],
      ['src/enrichment/service.ts', `import './other.js'`],
    ]),
  ).toEqual([])
})
