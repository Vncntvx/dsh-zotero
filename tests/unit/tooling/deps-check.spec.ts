/** A range update and a new stable major are separate upgrade signals. */
import { expect, it } from 'vitest'
import { registryVersionsOf, upgradeConstraint } from '../../../scripts/deps-check.mjs'

it('reports a stable release outside the declared range alongside the wanted version', () => {
  expect(
    registryVersionsOf(
      { versions: { '2.0.0': {}, '2.1.0': {}, '3.0.0': {} }, 'dist-tags': { latest: '3.0.0' } },
      '^2.0.0',
    ),
  ).toEqual({ wanted: '2.1.0', latest: '3.0.0', eligible: '3.0.0', outsideRange: true })
})

it('finds updates on the runtime major without selecting the newer major', () => {
  const versions = { '24.19.2': {}, '24.19.3': {}, '26.6.6': {} }
  const tags = { latest: '26.6.6' }
  expect(registryVersionsOf({ versions, 'dist-tags': tags }, '^24.19.2', '24.x')).toMatchObject({
    latest: '26.6.6',
    eligible: '24.19.3',
  })
  delete (versions as Partial<typeof versions>)['24.19.3']
  expect(registryVersionsOf({ versions, 'dist-tags': tags }, '^24.19.2', '24.x').eligible).toBe(
    '24.19.2',
  )
})

it('reports newer releases while selecting the exact host dependency', () => {
  const packument = {
    versions: { '8.11.2': {}, '8.12.4': {} },
    'dist-tags': { latest: '8.12.4' },
  }
  expect(registryVersionsOf(packument, '8.11.2', '8.11.2')).toMatchObject({
    latest: '8.12.4',
    eligible: '8.11.2',
  })
  expect(() => registryVersionsOf(packument, '8.11.2', '9.0.0')).toThrow('constraint')
})

it('caps jsdom at the exact svg/XML idl utils version vitest 5.1.2 reads', () => {
  const constraint = upgradeConstraint('jsdom')
  expect(constraint).toMatchObject({ range: '31.0.1' })
  expect(constraint?.reason).toContain('vitest 5.1.2')
  const packument = {
    versions: { '31.0.1': {}, '31.3.0': {} },
    'dist-tags': { latest: '31.3.0' },
  }
  expect(registryVersionsOf(packument, '31.0.1', constraint?.range)).toMatchObject({
    wanted: '31.0.1',
    latest: '31.3.0',
    eligible: '31.0.1',
  })
})

it('refuses incomplete registry metadata rather than reporting dependencies as current', () => {
  expect(() => registryVersionsOf({ versions: { '2.0.0': {} } }, '^2.0.0')).toThrow('latest tag')
  expect(() =>
    registryVersionsOf({ versions: { '2.0.0': {} }, 'dist-tags': { latest: '3.0.0' } }, '^2.0.0'),
  ).toThrow('latest tag')
})
