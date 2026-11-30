import { expect, it } from 'vitest'
import { detectPdfOutline } from '../../../src/client/reader/pdf-outline-detection.ts'

it('recognizes emphasized section headings and preserves numbered hierarchy', () => {
  const outline = detectPdfOutline([
    {
      pageIndex: 0,
      lines: [
        { text: '1 INTRODUCTION', fontSize: 15, fontName: 'Helvetica-Bold' },
        { text: '1.1 Research questions', fontSize: 13, fontName: 'Helvetica-Bold' },
        { text: '2 METHODS', fontSize: 15, fontName: 'Helvetica-Bold' },
      ],
    },
  ])

  expect(outline).toEqual([
    { id: 'detected-0-0', title: 'INTRODUCTION', pageIndex: 0, level: 0, number: '1' },
    {
      id: 'detected-0-1',
      title: 'Research questions',
      pageIndex: 0,
      level: 1,
      number: '1.1',
    },
    { id: 'detected-0-2', title: 'METHODS', pageIndex: 0, level: 0, number: '2' },
  ])
})

it('skips ordinary numbered body text but keeps an explicitly bold heading', () => {
  expect(
    detectPdfOutline([
      {
        pageIndex: 0,
        lines: [
          { text: '1 This sentence starts a paragraph.', fontSize: 12, fontName: 'Helvetica' },
          { text: '1 INTRODUCTION', fontSize: 12, fontName: 'Helvetica-Bold' },
        ],
      },
    ]),
  ).toEqual([{ id: 'detected-0-0', title: 'INTRODUCTION', pageIndex: 0, level: 0, number: '1' }])
})

it('recognizes a conventional unnumbered section title when emphasized', () => {
  expect(
    detectPdfOutline([
      {
        pageIndex: 3,
        lines: [{ text: 'References', fontSize: 14, fontName: 'Times-Bold' }],
      },
    ]),
  ).toEqual([{ id: 'detected-3-0', title: 'References', pageIndex: 3, level: 0 }])
})
