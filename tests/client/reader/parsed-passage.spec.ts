// @vitest-environment jsdom
import { expect, it } from 'vitest'
import {
  findParsedPassage,
  findParsedRegion,
  parsedMarkdownRange,
} from '../../../src/client/reader/parsed-passage.ts'
import { noteRenderedRanges } from '../../../src/client/reader/rendered-range.ts'
import type {
  ZoteroArtifactLocationView,
  ZoteroArtifactMetadataView,
} from '../../../src/contract.ts'

const location = (pageIndex: number, box?: readonly number[]): ZoteroArtifactLocationView =>
  ({ pageIndex, ...(box && { box }) }) as ZoteroArtifactLocationView

const metadata = {
  fingerprint: 'fingerprint',
  sourceRef: 'zotero://user/0/attachment/ABCD1234',
} as ZoteroArtifactMetadataView

it('uses the Markdown span to select the second rendered occurrence across inline formatting', () => {
  const markdown = 'Same **formatted** passage\n\nSame **formatted** passage'
  const start = markdown.lastIndexOf('Same')
  const body = document.createElement('div')
  body.innerHTML =
    '<p>Same <strong>formatted</strong> passage</p><p>Same <strong>formatted</strong> passage</p>'
  const located = parsedMarkdownRange(body, markdown, { start, end: markdown.length })
  expect(located?.toString()).toBe('Same formatted passage')
  expect(located?.startContainer.parentElement).toBe(body.lastElementChild)
  expect(parsedMarkdownRange(body, markdown, { start, end: markdown.length + 1 })).toBeUndefined()
})

it('maps note coordinates to the second quotation across rendered block boundaries', () => {
  const source = 'Repeated title\nSecond paragraph\nRepeated title\nSecond paragraph'
  const quote = 'Repeated title\nSecond paragraph'
  const start = source.lastIndexOf(quote)
  const body = document.createElement('div')
  body.innerHTML =
    '<h2>Repeated title</h2><p>Second paragraph</p><h2>Repeated title</h2><p>Second paragraph</p>'
  const [located] = noteRenderedRanges(body, source, quote, { start, end: source.length })
  expect(located?.startContainer.parentElement).toBe(body.children[2])
  expect(located?.endContainer.parentElement).toBe(body.children[3])
  expect(noteRenderedRanges(body, source, quote, { start: start + 1, end: source.length })).toEqual(
    [],
  )
})

it('marks each verified note passage when the evidence has no recorded offset', () => {
  const quote = 'A recorded result'
  const body = document.createElement('div')
  body.innerHTML = '<p>A recorded result</p><p>Another A recorded result</p>'
  const ranges = noteRenderedRanges(body, 'A recorded result\nAnother A recorded result', quote)
  expect(ranges.map((range) => range.toString())).toEqual([quote, quote])
  expect(ranges[1]?.startContainer.parentElement).toBe(body.lastElementChild)
  expect(noteRenderedRanges(body, body.textContent!, 'Unknown')).toEqual([])
})

it('matches only a unique region that agrees with the artifact identity', () => {
  expect(findParsedRegion([location(1, [10, 20, 30, 40])], { pageIndex: 1 })).toBeUndefined()
  expect(
    findParsedRegion([location(1, [30, 40, 10, 20])], { pageIndex: 1, box: [0, 0, 10, 10] }),
  ).toBeUndefined()
  expect(
    findParsedRegion([location(1, [10, 20, 30, 40])], { pageIndex: 2, box: [0, 0, 10, 10] }),
  ).toBeUndefined()
  expect(
    findParsedRegion([location(1, [0, 0, 10, 10]), location(1, [20, 30, 40, 50])], {
      pageIndex: 1,
      box: [10, 20, 30, 40],
    }),
  ).toBeUndefined()
  expect(
    findParsedRegion([location(1, [10, 20, 30, 40])], { pageIndex: 1, box: [10, 20, 30, 40] }),
  ).toBe(0)
  expect(
    findParsedRegion([location(1, [10, 20, 30, 40])], { pageIndex: 1, box: [11, 21, 31, 41] }),
  ).toBe(0)
})

it('reports identity and quote failures before searching the body', () => {
  const body = document.createElement('div')
  body.innerHTML = '<p>Methods and results</p>'
  expect(
    findParsedPassage(body, metadata, {
      quote: 'Methods',
      fingerprint: metadata.fingerprint,
      attachmentRef: metadata.sourceRef,
    }),
  ).toMatchObject({ status: 'parsedPassageFound' })
  expect(
    findParsedPassage(body, metadata, {
      quote: 'Methods',
      fingerprint: 'different',
      attachmentRef: metadata.sourceRef,
    }),
  ).toEqual({ status: 'parsedPassageChanged' })
  expect(
    findParsedPassage(body, metadata, {
      quote: 'x'.repeat(2_001),
      fingerprint: metadata.fingerprint,
      attachmentRef: metadata.sourceRef,
    }),
  ).toEqual({ status: 'parsedPassageMissing' })
})

it('finds one leaf block, rejects nested candidates, and reports duplicates as ambiguous', () => {
  const body = document.createElement('div')
  body.innerHTML =
    '<article><p><span>Methods and results</span></p><p>Methods and results</p><p>Only one match</p></article>'
  expect(
    findParsedPassage(body, metadata, {
      quote: 'Only one match',
      fingerprint: metadata.fingerprint,
      attachmentRef: metadata.sourceRef,
    }),
  ).toMatchObject({
    status: 'parsedPassageFound',
  })
  expect(
    findParsedPassage(body, metadata, {
      quote: 'Methods and results',
      fingerprint: metadata.fingerprint,
      attachmentRef: metadata.sourceRef,
    }),
  ).toEqual({
    status: 'parsedPassageAmbiguous',
  })
  expect(
    findParsedPassage(body, metadata, {
      quote: '',
      fingerprint: metadata.fingerprint,
      attachmentRef: metadata.sourceRef,
    }),
  ).toEqual({
    status: 'parsedPassageMissing',
  })
})
