/** Preflight checks use the full candidate before any mkdir. */
import { describe, expect, it } from 'vitest'
import {
  resolveSafeDirectory,
  type SafeDirectoryDeps,
} from '../../src/enrichment/safe-directory.ts'
import { ZOTERO_ENRICHMENT_MODEL_DOWNLOAD_FAILED } from '../../src/errors.ts'

function filesystem() {
  const home = '/Users/wp4-synthetic-user'
  const directories = new Set(['/', '/Users', home])
  const created: string[] = []
  const absent = (path: string) => Object.assign(new Error(`missing: ${path}`), { code: 'ENOENT' })
  const deps: SafeDirectoryDeps = {
    home: () => home,
    temp: () => '/tmp/wp4-synthetic-temp',
    realpath: async (path) => {
      if (!directories.has(path)) throw absent(path)
      return path
    },
    stat: async (path) => {
      if (!directories.has(path)) throw absent(path)
      return { isDirectory: () => true, mode: 0o700, uid: 1000 }
    },
    access: async (path) => {
      if (!directories.has(path)) throw absent(path)
    },
    mkdir: async (path) => {
      created.push(path)
      let current = ''
      for (const part of path.split('/').filter(Boolean)) {
        current += `/${part}`
        directories.add(current)
      }
    },
  }
  return { home, created, deps }
}

const directoryOptions = {
  errorCode: ZOTERO_ENRICHMENT_MODEL_DOWNLOAD_FAILED,
  label: 'semantic model directory',
} as const

describe('semantic model directory preflight', () => {
  it('allows a new models child whose existing ancestor is the home directory', async () => {
    const fs = filesystem()
    const candidate = `${fs.home}/models`
    await expect(
      resolveSafeDirectory({
        ...directoryOptions,
        configured: candidate,
        defaultRoot: `${fs.home}/.dsh/models`,
        create: true,
        deps: fs.deps,
      }),
    ).resolves.toBe(candidate)
    expect(fs.created).toEqual([candidate])
  })

  it('rejects a sensitive default path before mkdir can touch it', async () => {
    const fs = filesystem()
    const outcome = await resolveSafeDirectory({
      ...directoryOptions,
      configured: '',
      defaultRoot: `${fs.home}/.ssh/models`,
      create: true,
      deps: fs.deps,
    }).then(
      (value) => value,
      (error: unknown) => error,
    )

    expect(outcome).toMatchObject({ code: ZOTERO_ENRICHMENT_MODEL_DOWNLOAD_FAILED })
    expect(fs.created).toEqual([])
  })

  it('honors read-only resolution for a missing default root', async () => {
    const fs = filesystem()
    await resolveSafeDirectory({
      ...directoryOptions,
      configured: '',
      defaultRoot: `${fs.home}/.dsh/models`,
      create: false,
      deps: fs.deps,
    }).catch(() => undefined)

    expect(fs.created).toEqual([])
  })
})

it('caches only the sensitive roots per validator and validates every candidate', async () => {
  const calls = new Map<string, number>()
  const home = '/Users/wp4-synthetic-user'
  const directories = new Set(['/', '/Users', home, `${home}/safe`])
  const absent = (path: string) => Object.assign(new Error(`missing: ${path}`), { code: 'ENOENT' })
  const count = (kind: string, path: string) =>
    calls.set(`${kind}:${path}`, (calls.get(`${kind}:${path}`) ?? 0) + 1)
  const { createSafeDirectoryValidator } =
    await import('../../src/enrichment/safe-directory-path.ts')
  const validator = createSafeDirectoryValidator({
    currentUid: () => 1000,
    home: () => home,
    temp: () => '/tmp/wp4-synthetic-temp',
    realpath: async (path) => {
      count('realpath', path)
      if (!directories.has(path)) throw absent(path)
      return path
    },
    stat: async (path) => {
      count('stat', path)
      if (!directories.has(path)) throw absent(path)
      return { isDirectory: () => true, mode: 0o700, uid: 1000 }
    },
    access: async (path) => {
      count('access', path)
      if (!directories.has(path)) throw absent(path)
    },
    mkdir: async () => undefined,
  })
  const resolve = () =>
    validator.resolve({
      configured: `${home}/safe`,
      defaultRoot: `${home}/safe`,
      create: false,
      readOnly: true,
      allowMissing: true,
      privateOwner: true,
      refuse: (reason) => {
        throw new Error(reason)
      },
    })
  await resolve()
  const rootCalls = calls.get(`realpath:${home}/.ssh`)
  expect(rootCalls).toBeGreaterThan(0)
  const candidateStats = calls.get(`stat:${home}/safe`)
  await resolve()
  expect(calls.get(`realpath:${home}/.ssh`)).toBe(rootCalls)
  expect(calls.get(`stat:${home}/safe`)).toBeGreaterThan(candidateStats ?? 0)
  validator.invalidate()
  await resolve()
  expect(calls.get(`realpath:${home}/.ssh`)).toBeGreaterThan(rootCalls ?? 0)
})
