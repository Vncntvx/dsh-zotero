// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ExportToolView } from '../../../src/client/toolviews/ExportToolView.tsx'
import { mockT } from '../helpers/mock-translate.ts'
import { createToolViewProps, mockUseDisclosure } from '../helpers/mock-disclosure.ts'
import { settled } from '../helpers/blocks.ts'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function renderView(props: Parameters<typeof createToolViewProps<'zotero_export'>>[0]) {
  return render(<ExportToolView {...createToolViewProps(props)} />)
}

describe('ExportToolView written file card', () => {
  it('shows the written target, overwrite state, and line summary beside the export body', () => {
    const block = settled({
      call: {
        name: 'zotero_export',
        argsRaw: JSON.stringify({
          format: 'ris',
          refs: ['zotero://user/0/item/ABCD1234'],
          outputFile: 'references.ris',
        }),
      },
      meta: {
        format: 'ris',
        requested: 1,
        refs: ['zotero://user/0/item/ABCD1234'],
        refsOmitted: 0,
        outputFile: '/workspace/references.ris',
        outputFileOperation: 'update',
        outputFileDiff: { added: 4, removed: 2 },
      },
      content: [
        { type: 'text', text: 'TY  - JOUR' },
        { type: 'text', text: '(Export written to /workspace/references.ris.)' },
      ],
    })

    const { container } = renderView({
      callId: 'c1',
      toolName: 'zotero_export',
      phase: 'result',
      block,
      useDisclosure: mockUseDisclosure(true),
      t: mockT,
    })

    expect(
      screen.getByText(mockT('exportWrittenTo', { path: '/workspace/references.ris' })),
    ).toBeTruthy()
    expect(screen.getByText(mockT('exportFileOverwritten'))).toBeTruthy()
    expect(screen.getByText(mockT('exportFileDiff', { added: 4, removed: 2 }))).toBeTruthy()
    // The written-file notice stays outside the copy/downloadable artifact.
    expect(container.querySelector('pre')?.textContent).toBe('TY  - JOUR')
  })

  it('marks a newly created export file and its added lines', () => {
    const block = settled({
      call: {
        name: 'zotero_export',
        argsRaw: JSON.stringify({
          format: 'bibtex',
          refs: ['zotero://user/0/item/ABCD1234'],
          outputFile: 'references.bib',
        }),
      },
      meta: {
        format: 'bibtex',
        requested: 1,
        refs: ['zotero://user/0/item/ABCD1234'],
        refsOmitted: 0,
        outputFile: '/workspace/references.bib',
        outputFileOperation: 'create',
        outputFileDiff: { added: 3, removed: 0 },
      },
      content: [{ type: 'text', text: '@article{doe2026}' }],
    })

    renderView({
      callId: 'c1',
      toolName: 'zotero_export',
      phase: 'result',
      block,
      useDisclosure: mockUseDisclosure(true),
      t: mockT,
    })

    expect(
      screen.getByText(mockT('exportWrittenTo', { path: '/workspace/references.bib' })),
    ).toBeTruthy()
    expect(screen.getByText(mockT('exportFileCreated'))).toBeTruthy()
    expect(screen.getByText(mockT('exportFileDiff', { added: 3, removed: 0 }))).toBeTruthy()
  })
})
