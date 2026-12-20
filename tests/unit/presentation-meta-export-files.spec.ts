/** The export card projection carries the written-file summary facts. */
import { describe, expect, it } from 'vitest'
import { projectExportMeta } from '../../src/presentation-meta.js'

const REFS = [
  'zotero://user/0/item/AAAAAAA1',
  'zotero://user/0/item/AAAAAAA2',
  'zotero://user/0/item/AAAAAAA3',
]

describe('projectExportMeta written-file facts', () => {
  it('carries the written target, operation, and line summary as summary facts', () => {
    const meta = projectExportMeta(
      {
        format: 'bibliography',
        text: 'x',
        outputFile: '/workspace/references.bib',
        outputFileOperation: 'update',
        outputFileDiff: { added: 4, removed: 2 },
      },
      REFS,
    )
    expect(meta).toMatchObject({
      format: 'bibliography',
      requested: 3,
      refs: REFS,
      refsOmitted: 0,
      outputFile: '/workspace/references.bib',
      outputFileOperation: 'update',
      outputFileDiff: { added: 4, removed: 2 },
    })
  })
})
