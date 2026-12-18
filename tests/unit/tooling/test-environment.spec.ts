/** Browser setup must leave the Node lanes' native missing APIs observable. */
import { expect, it } from 'vitest'
import vitestConfig from '../../../vitest.config.ts'

it('keeps DOM and browser-only shims out of the Node environment', () => {
  expect('window' in globalThis).toBe(false)
  expect('ResizeObserver' in globalThis).toBe(false)
  expect('clipboard' in navigator).toBe(false)
})

it('excludes dependency trees and fixtures from test discovery explicitly', () => {
  expect(vitestConfig.test?.exclude).toEqual([
    '**/node_modules/**',
    '**/dist/**',
    'tests/fixtures/**',
  ])
})
