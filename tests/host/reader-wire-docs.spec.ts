import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { ZOTERO_INVOCATION_BY_METHOD } from '../../src/wire-schemas.js'

it.each(['architecture.md', 'architecture.en.md'])(
  'lists all Reader wire methods in %s',
  (path) => {
    const document = readFileSync(new URL(`../../docs/${path}`, import.meta.url), 'utf8')
    const methodList = document.match(/`ReaderService`[^`]*((?:`reader\w+`[^`]+)+)/u)?.[1]
    const documented = Array.from(methodList?.matchAll(/`(reader\w+)`/gu) ?? [], ([, name]) => name)
    const registered = Object.keys(ZOTERO_INVOCATION_BY_METHOD).filter((name) =>
      name.startsWith('reader'),
    )
    expect(documented.sort()).toEqual(registered.sort())
  },
)
