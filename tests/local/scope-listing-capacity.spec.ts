import { expect, it, vi } from 'vitest'
import type { ZoteroHttpClient } from '../../src/http-client.js'
import { ScopeDirectory } from '../../src/local/scope-directory.js'

const headers = new Headers({ 'Last-Modified-Version': '7' })

it('evicts old group listings after the bounded listing cache fills', async () => {
  const getJson = vi.fn(async () => ({ json: [], headers }))
  const directory = new ScopeDirectory(
    { getJson } as unknown as ZoteroHttpClient,
    () => 60_000,
    () => 4,
  )

  const readGroup = (id: number) =>
    directory.scopeListingOf('collections', { library: { type: 'group', id } }, undefined)

  for (let id = 1; id <= 128; id += 1) await readGroup(id)
  await readGroup(129)
  await readGroup(1)

  expect(getJson).toHaveBeenCalledTimes(130)
  const generations = Reflect.get(directory, 'latestListingGeneration') as Map<string, number>
  expect(generations.size).toBe(0)
})

it('releases listing generations after distinct failed group requests settle', async () => {
  const getJson = vi.fn(async () => {
    throw new Error('offline')
  })
  const directory = new ScopeDirectory(
    { getJson } as unknown as ZoteroHttpClient,
    () => 60_000,
    () => 4,
  )

  for (let id = 1; id <= 100; id += 1) {
    await expect(
      directory.scopeListingOf('collections', { library: { type: 'group', id } }, undefined),
    ).rejects.toThrow('offline')
  }

  const generations = Reflect.get(directory, 'latestListingGeneration') as Map<string, number>
  expect(getJson).toHaveBeenCalledTimes(100)
  expect(generations.size).toBe(0)
})
