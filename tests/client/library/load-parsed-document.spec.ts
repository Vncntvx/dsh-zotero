import { afterEach, expect, it, vi } from 'vitest'
import { loadParsedDocument } from '../../../src/client/components/library/load-parsed-document.ts'

afterEach(() => vi.unstubAllGlobals())

it('reports no chunk outside a CommonJS host', () => {
  vi.stubGlobal('require', undefined)
  expect(loadParsedDocument()).toBeUndefined()
})
