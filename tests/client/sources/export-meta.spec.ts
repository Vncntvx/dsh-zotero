/** The export card projection decoded defensively, including written-file facts. */
import { describe, expect, it } from 'vitest'
import { exportMetaOf } from '../../../src/sources/export-decoder.js'

describe('exportMetaOf', () => {
  it('reads the bounded refs', () => {
    const meta = exportMetaOf({
      format: 'bibtex',
      style: 'apa',
      locale: 'en-US',
      refs: ['zotero://user/0/item/AAAAAAA1'],
      refsOmitted: 2,
    })
    expect(meta.format).toBe('bibtex')
    expect(meta.style).toBe('apa')
    expect(meta.locale).toBe('en-US')
    expect(meta.refs).toEqual(['zotero://user/0/item/AAAAAAA1'])
    expect(meta.refsOmitted).toBe(2)
  })

  it('treats a ref-less record as itemizing none', () => {
    const meta = exportMetaOf({ format: 'bibtex' })
    expect(meta.refs).toEqual([])
    expect(meta.refsOmitted).toBe(0)
  })

  it('nulls every absent fact', () => {
    expect(exportMetaOf({})).toEqual({
      format: null,
      style: null,
      locale: null,
      refs: [],
      refsOmitted: 0,
      outputFile: null,
      outputFileOperation: null,
      outputFileDiff: null,
      items: [],
      detailOmitted: false,
    })
  })

  it('stamps the byte-budget cut when the projection dropped its detail keys', () => {
    expect(exportMetaOf({ detailOmitted: true }).detailOmitted).toBe(true)
  })

  it('decodes the written target, its operation, and a valid line summary', () => {
    const meta = exportMetaOf({
      format: 'ris',
      outputFile: '/workspace/references.ris',
      outputFileOperation: 'update',
      outputFileDiff: { added: 12, removed: 3 },
    })
    expect(meta.outputFile).toBe('/workspace/references.ris')
    expect(meta.outputFileOperation).toBe('update')
    expect(meta.outputFileDiff).toEqual({ added: 12, removed: 3 })
  })

  it('drops malformed written-file facts without rejecting the record', () => {
    const meta = exportMetaOf({
      format: 'ris',
      outputFile: 7,
      outputFileOperation: 'replace',
      outputFileDiff: { added: -1, removed: 2 },
    })
    expect(meta.outputFile).toBeNull()
    expect(meta.outputFileOperation).toBeNull()
    expect(meta.outputFileDiff).toBeNull()
  })

  it('decodes the bounded per-document items and drops malformed rows', () => {
    const meta = exportMetaOf({
      items: [
        {
          ref: 'zotero://user/0/item/AAAAAAA1',
          exportKey: 'a1',
          citationKey: 'native-a1',
          citationKeySource: 'native',
          citationKeyConflict: { native: 'native-a1', extra: 'extra-a1' },
          title: 'Alpha',
          start: 0,
          end: 41,
        },
        { ref: 'zotero://user/0/item/AAAAAAA2', entryIndex: 1 },
        { ref: 'zotero://user/0/item/AAAAAAA4', start: 'x' },
        { key: 'no-ref' },
        'junk',
        {
          ref: 'zotero://user/0/item/AAAAAAA3',
          citationKey: 'extra-a3',
          citationKeySource: 'invalid',
          citationKeyConflict: { native: 'native-a3' },
          key: 7,
        },
      ],
    })
    expect(meta.items).toEqual([
      {
        ref: 'zotero://user/0/item/AAAAAAA1',
        exportKey: 'a1',
        citationKey: 'native-a1',
        citationKeySource: 'native',
        citationKeyConflict: { native: 'native-a1', extra: 'extra-a1' },
        title: 'Alpha',
        start: 0,
        end: 41,
      },
      { ref: 'zotero://user/0/item/AAAAAAA2', entryIndex: 1 },
      { ref: 'zotero://user/0/item/AAAAAAA3', citationKey: 'extra-a3' },
    ])
  })
})
