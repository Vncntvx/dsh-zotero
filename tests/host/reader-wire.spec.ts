import { expect, it } from 'vitest'
import { ReaderService } from '../../src/reader/service.js'
import { ZOTERO_INVOCATION_BY_METHOD } from '../../src/wire-schemas.js'

it('matches registered Reader wire methods to actual service implementations', () => {
  const methods = (object: object) =>
    Object.getOwnPropertyNames(object)
      .filter((name) => name.startsWith('reader'))
      .sort()
  const registered = methods(ZOTERO_INVOCATION_BY_METHOD)
  expect(registered).toContain('readerNote')
  expect(methods(ReaderService.prototype)).toEqual(registered)
})
