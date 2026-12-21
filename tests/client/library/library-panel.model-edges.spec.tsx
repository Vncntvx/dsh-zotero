import { describe, expect, it } from 'vitest'
import {
  LIBRARY_PAGE_SIZE,
  type CollectionRowView,
} from '../../../src/client/components/library/library-model.ts'
import type { ZoteroAttachmentRowView, ZoteroItemDetailView } from '../../../src/contract.ts'

describe('library model edge projections', () => {
  it('sanitizes page offsets and steps back with a bounded limit', async () => {
    const { pageOffsetOf, previousPageOffsetOf, treeRequestOf, librariesRequestOf, sameLibrary } =
      await import('../../../src/client/components/library/library-model.ts')
    expect(pageOffsetOf(Number.NaN)).toBe(0)
    expect(pageOffsetOf(12.9)).toBe(12)
    expect(pageOffsetOf(-3)).toBe(0)
    expect(previousPageOffsetOf(Number.NaN, 10)).toBe(0)
    expect(previousPageOffsetOf(0, 10)).toBe(0)
    expect(previousPageOffsetOf(30, Number.NaN)).toBe(0)
    expect(previousPageOffsetOf(30, 0)).toBe(0)
    expect(previousPageOffsetOf(30, 10)).toBe(20)
    expect(treeRequestOf({ type: 'user', id: 0 }, 'C1').parentRef).toBe('C1')
    expect(treeRequestOf({ type: 'user', id: 0 }, undefined).parentRef).toBeUndefined()
    expect(librariesRequestOf(5)).toEqual({
      kind: 'libraries',
      offset: 5,
      limit: LIBRARY_PAGE_SIZE,
    })
    expect(sameLibrary({ type: 'user', id: 0 }, { type: 'group', id: 0 })).toBe(false)
  })

  it('sorts libraries with personal first, deduplicates PDFs and folds lane states', async () => {
    const {
      libraryOptionsOf,
      pdfAttachmentsOf,
      lanePageOf,
      pageRangeOf,
      listStateOf,
      itemStateOf,
    } = await import('../../../src/client/components/library/library-model.ts')
    const options = libraryOptionsOf([
      { kind: 'library', library: { type: 'group', id: 2 }, name: 'G2' },
      { kind: 'library', library: { type: 'user', id: 99 }, name: 'U99' },
      { kind: 'library', library: { type: 'group', id: 1 }, name: 'G1' },
      { kind: 'library', library: { type: 'user', id: 1 }, name: 'U1' },
      { kind: 'collection', ref: 'C1', name: 'Col', itemCount: 0 },
    ] as never)
    expect(options.map((option) => option.name)).toEqual(['U1', 'U99', 'G1', 'G2'])
    const pdf = { ref: 'A1', contentType: 'application/pdf' } as ZoteroAttachmentRowView
    const nonPdf = { ref: 'A2', contentType: 'text/plain' } as ZoteroAttachmentRowView
    const detail = {
      bestAttachment: pdf,
      attachments: { items: [pdf, nonPdf, { ...pdf, ref: 'A3' }] },
    } as unknown as ZoteroItemDetailView
    expect(pdfAttachmentsOf(detail).map((row) => row.ref)).toEqual(['A1', 'A3'])
    expect(lanePageOf(undefined)).toBeUndefined()
    const page = {
      phase: 'ready',
      rows: [1],
      total: 3,
      offset: 0,
      limit: 1,
      nextOffset: 1,
    } as const
    expect(lanePageOf({ phase: 'loading', previous: page })).toBe(page)
    expect(lanePageOf({ phase: 'error', message: 'x', previous: page })).toBe(page)
    expect(pageRangeOf({ offset: 0, total: 0 }, 0)).toBeUndefined()
    expect(pageRangeOf({ offset: 5, total: 10 }, 3)).toEqual({ start: 6, end: 8, total: 10 })
    expect(listStateOf({ ok: false, error: { message: 'bad' } } as never)).toEqual({
      phase: 'error',
      message: 'bad',
    })
    expect(itemStateOf({ ok: false, error: { message: 'bad' } } as never)).toEqual({
      phase: 'error',
      message: 'bad',
    })
  })

  it('handles duplicate rows, missing lanes and container-only collections', async () => {
    const { flattenTree, isContainerOnly, collectionRowsOf, scopeViewOf } =
      await import('../../../src/client/components/library/library-model.ts')
    const row = (ref: string): CollectionRowView => ({
      kind: 'collection',
      ref,
      name: ref,
      itemCount: 0,
      childCount: 1,
      path: [ref],
      depth: 0,
    })
    const loop = row('A')
    const inner = row('A')
    const expanded = new Set(['A'])
    const flat = flattenTree(
      [row('B'), loop],
      () => ({ rows: [inner], offset: 0, total: 1 }),
      expanded,
    )
    expect(flat.map((entry) => entry.row.ref)).toEqual(['B', 'A'])
    expect(flat[0]!.setSize).toBeUndefined()
    expect(
      flattenTree([row('B')], () => undefined, new Set(), { offset: 10, total: 20 })[0],
    ).toMatchObject({ setSize: 20, posInSet: 11 })
    expect(isContainerOnly(row('C'))).toBe(true)
    expect(isContainerOnly({ ...row('D'), itemCount: 2 })).toBe(false)
    expect(
      collectionRowsOf([row('E'), { kind: 'savedSearch', ref: 'S', name: 'S' } as never]),
    ).toHaveLength(1)
    expect(scopeViewOf({ kind: 'savedSearch', ref: 'S', name: 'S' })).toEqual({
      kind: 'savedSearch',
      refOrName: 'S',
    })
  })
})
