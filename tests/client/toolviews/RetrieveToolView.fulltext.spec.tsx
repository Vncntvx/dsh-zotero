// @vitest-environment jsdom
/**
 * RetrieveToolView fulltext arm: the decoupled read window summary.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RetrieveToolView } from '../../../src/client/toolviews/RetrieveToolView.tsx'
import { mockT } from '../helpers/mock-translate.ts'
import { createToolViewProps, mockUseDisclosure } from '../helpers/mock-disclosure.ts'
import { settled } from '../helpers/blocks.ts'

function renderView(props: Parameters<typeof createToolViewProps<'zotero_retrieve'>>[0]) {
  return render(<RetrieveToolView {...createToolViewProps(props)} />)
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('RetrieveToolView fulltext', () => {
  it('summarises a fulltext window from the decoupled arm', () => {
    const block = settled({
      call: {
        name: 'zotero_retrieve',
        argsRaw: JSON.stringify({
          mode: 'fulltext',
          source: { kind: 'ref', ref: 'zotero://user/0/attachment/EFGH5678' },
          start: 0,
        }),
      },
      meta: {
        mode: 'fulltext',
        fulltextRead: {
          sourceKind: 'attachment',
          sourceLabel: 'zotero://user/0/attachment/EFGH5678',
          textFormat: 'markdown',
          totalChars: 40_000,
          inputTruncated: false,
          start: 0,
          end: 12_000,
          isTruncated: true,
          spillAvailable: false,
          attachmentRef: 'zotero://user/0/attachment/EFGH5678',
        },
      },
    })

    renderView({
      callId: 'c1',
      toolName: 'zotero_retrieve',
      phase: 'result',
      block,
      useDisclosure: mockUseDisclosure(true),
      t: mockT,
    })

    expect(document.body.textContent).toContain('读取第 0–12000 字符，共 40000 字符')
  })
})
