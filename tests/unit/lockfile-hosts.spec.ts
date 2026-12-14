import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import {
  lockfileOffenders,
  nonCanonicalResolvedHosts,
  REPOSITORY_LOCKFILES,
} from '../../scripts/shared/lockfile.mjs'

it('accepts a lockfile whose registry tarballs all resolve from npmjs', () => {
  const lock = {
    packages: {
      '': { name: 'example', version: '1.0.0', dependencies: {} },
      'node_modules/alpha': {
        version: '1.0.0',
        resolved: 'https://registry.npmjs.org/alpha/-/alpha-1.0.0.tgz',
      },
      'node_modules/@scope/beta': {
        version: '2.0.0',
        resolved: 'https://registry.npmjs.org/@scope/beta/-/beta-2.0.0.tgz',
      },
    },
  }
  expect(nonCanonicalResolvedHosts(lock)).toEqual([])
})

it('reports mirror, plain-HTTP, and foreign-host resolutions with their paths', () => {
  const lock = {
    packages: {
      'node_modules/mirrored': {
        version: '1.0.0',
        resolved: 'https://registry.npmmirror.com/mirrored/-/mirrored-1.0.0.tgz',
      },
      'node_modules/insecure': {
        version: '1.0.0',
        resolved: 'http://registry.npmjs.org/insecure/-/insecure-1.0.0.tgz',
      },
      'node_modules/foreign': {
        version: '1.0.0',
        resolved: 'https://packages.example.com/foreign/-/foreign-1.0.0.tgz',
      },
      'node_modules/git-dep': { version: '1.0.0', resolved: 'git+https://example.com/repo.git' },
      'node_modules/local-dep': { version: '1.0.0', resolved: 'file:../local-dep' },
    },
  }
  expect(nonCanonicalResolvedHosts(lock)).toEqual([
    {
      path: 'node_modules/mirrored',
      resolved: 'https://registry.npmmirror.com/mirrored/-/mirrored-1.0.0.tgz',
    },
    {
      path: 'node_modules/insecure',
      resolved: 'http://registry.npmjs.org/insecure/-/insecure-1.0.0.tgz',
    },
    {
      path: 'node_modules/foreign',
      resolved: 'https://packages.example.com/foreign/-/foreign-1.0.0.tgz',
    },
  ])
})

it('tags offenders with the lockfile that carries them', () => {
  const consumer = 'tests/fixtures/dsh-cli-consumer/package-lock.json'
  const mirror = 'https://registry.npmmirror.com/mirrored/-/mirrored-1.0.0.tgz'
  expect(
    lockfileOffenders([
      { file: 'package-lock.json', lock: { packages: {} } },
      {
        file: consumer,
        lock: { packages: { 'node_modules/mirrored': { version: '1.0.0', resolved: mirror } } },
      },
    ]),
  ).toEqual([{ file: consumer, path: 'node_modules/mirrored', resolved: mirror }])
})

for (const file of REPOSITORY_LOCKFILES) {
  it(`keeps ${file} canonical`, () => {
    const lock = JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')) as {
      packages?: Record<string, { resolved?: string }>
    }
    expect(nonCanonicalResolvedHosts(lock)).toEqual([])
  })
}
