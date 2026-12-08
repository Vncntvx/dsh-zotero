import { describe, expect, it } from 'vitest'
import type { SourceWorkspace } from '../../src/sources/model.ts'
import {
  locateProjectionEvidence,
  notePassageRange,
  passageExcerpt,
} from '../../src/sources/evidence-locate.ts'

const base = 'zotero://user/0/item/PAPER001'
const attachment = 'zotero://user/0/attachment/PDF00001'

function workspace(
  evidence: Array<{
    text: string
    attachmentRef?: string
    pageLabel?: string
    position?: {
      pageIndex: number
      rects: Array<{ x: number; y: number; width: number; height: number }>
    }
  }>,
): SourceWorkspace {
  return {
    sources: [
      {
        key: 'paper001',
        ref: base,
        serverIds: [],
        evidenceMatch: 'unknown',
        facts: { reportedEvidenceCount: evidence.length },
        operations: { running: 0, failed: 0, stopped: 0 },
        searches: [],
        searchesTotal: 0,
        evidence: evidence.map((item) => ({
          source: item.position ? 'annotation' : 'fulltext',
          sourceRef: base,
          text: item.text,
          previewTruncated: false,
          ...(item.attachmentRef === undefined ? {} : { attachmentRef: item.attachmentRef }),
          ...(item.pageLabel === undefined ? {} : { pageLabel: item.pageLabel }),
          ...(item.position === undefined ? {} : { position: item.position }),
          callIds: [],
        })),
        evidenceTotal: evidence.length,
        fulltextReads: [],
        fulltextReadsTotal: 0,
        exports: [],
        exportsTotal: 0,
        firstSeenAt: 1,
        lastTouchedAt: 1,
      },
    ],
    sourceTotal: 1,
    exports: [],
    exportTotal: 0,
    exportOperations: { running: 0, failed: 0, stopped: 0 },
    searchOperations: { running: 0, failed: 0, stopped: 0 },
    omittedRows: 0,
    filterCounts: { all: 1, pdf: 1, retrieved: 1, evidence: 1, exported: 0, issues: 0 },
    evidencePassageTotal: evidence.length,
    exportedRefCount: 0,
  }
}

describe('locateProjectionEvidence', () => {
  it('returns the passage, attachment, page and geometry when the selection is contained', () => {
    const located = locateProjectionEvidence(
      workspace([
        {
          text: 'Attention is all you need to model long sequences with a single mechanism.',
          attachmentRef: attachment,
          pageLabel: '3',
          position: { pageIndex: 2, rects: [{ x: 1, y: 2, width: 3, height: 4 }] },
        },
      ]),
      'attention is all you need',
    )
    expect(located).toEqual([
      {
        ref: base,
        source: 'annotation',
        sourceRef: base,
        matchedField: 'text',
        previewTruncated: false,
        attachmentRef: attachment,
        text: 'Attention is all you need to model long sequences with a single mechanism.',
        pageLabel: '3',
        position: { pageIndex: 2, rects: [{ x: 1, y: 2, width: 3, height: 4 }] },
      },
    ])
  })

  it('normalizes whitespace and case in both directions', () => {
    const source = workspace([{ text: 'A learned   positional  encoding\nkeeps order.' }])
    expect(locateProjectionEvidence(source, 'LEARNED POSITIONAL ENCODING KEEPS')).toHaveLength(1)
    expect(locateProjectionEvidence(source, 'keeps order.')).toHaveLength(1)
  })

  it('ignores selections and passages shorter than the minimum', () => {
    expect(locateProjectionEvidence(workspace([{ text: 'short' }]), 'short')).toEqual([])
    expect(
      locateProjectionEvidence(workspace([{ text: 'a long enough passage here' }]), 'short'),
    ).toEqual([])
  })

  it('deduplicates identical passages and caps the candidate list', () => {
    const text = 'A sufficiently long evidence passage for the locator.'
    const source = workspace(Array.from({ length: 8 }, () => ({ text })))
    expect(locateProjectionEvidence(source, 'sufficiently long evidence')).toHaveLength(1)
  })
})

it('retains the actual excerpt offset and clips without splitting a surrogate pair', () => {
  const query = 'the selected passage'
  const repeated = `${'a'.repeat(160)}${query}`
  const source = `${'a'.repeat(2400)}${repeated}${'b'.repeat(4000)}`
  const excerpt = passageExcerpt(source, query)
  expect(excerpt.preview.text).toContain(query)
  expect(notePassageRange(17, excerpt)).toEqual({ start: 2417, end: 4417 })
  expect(passageExcerpt(`${'a'.repeat(1999)}𠮷remaining`, 'not present').preview).toEqual({
    text: 'a'.repeat(1999),
    previewTruncated: true,
  })
})
