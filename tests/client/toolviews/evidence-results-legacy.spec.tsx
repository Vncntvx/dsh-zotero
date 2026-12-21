// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { EvidenceToolView } from '../../../src/client/toolviews/EvidenceToolView.tsx'
import { zh } from '../../../src/client/locales.ts'
import { settled } from '../helpers/blocks.ts'
import { createToolViewProps } from '../helpers/mock-disclosure.ts'

afterEach(cleanup)

describe('legacy evidence result fallbacks', () => {
  it('keeps legacy parsed previews readable with an explicit preview label and no fabricated offsets', () => {
    render(
      <EvidenceToolView
        {...createToolViewProps({
          toolName: 'zotero_search_parsed',
          block: settled({
            name: 'zotero_search_parsed',
            meta: {
              total: 1,
              coverage: { status: 'complete', discovered: 1, searchable: 1, stale: 0, missing: 0 },
              items: [
                {
                  sourceRef: 'zotero://user/0/item/A',
                  preview: 'old excerpt',
                  previewTruncated: true,
                },
              ],
            },
          }),
        })}
      />,
    )
    expect(screen.getByText(/old excerpt/)).toBeTruthy()
    expect(screen.getByRole('button', { name: zh.cardCopyPreview })).toBeTruthy()
    expect(screen.queryByRole('button', { name: zh.cardOpenPassage })).toBeNull()
  })

  it('keeps legacy scholarly paper titles readable and states that details were not recorded', () => {
    render(
      <EvidenceToolView
        {...createToolViewProps({
          toolName: 'scholarly_get',
          block: settled({
            name: 'scholarly_get',
            meta: { researchSources: [{ kind: 'metadata', ref: '10.1/a', text: 'Old paper' }] },
          }),
        })}
      />,
    )
    expect(screen.getByText('Old paper')).toBeTruthy()
    expect(screen.getByText(zh.cardNotRecorded)).toBeTruthy()
  })
})
