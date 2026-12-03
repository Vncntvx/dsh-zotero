// @vitest-environment jsdom
/**
 * Small tooltip-button states introduced by the design pass: a disabled copy
 * button keeps a hover seat, a copy button without guidance mounts no
 * tooltip, and a resolving PDF read button swaps its icon for a progress dot.
 * @module tests/client/components/copy-and-read-states
 */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CopyButton } from '../../../src/client/components/CopyButton.tsx'
import { PdfReadButton } from '../../../src/client/components/open/PdfReadButton.tsx'
import { deferred } from '../../helpers/sync.ts'
import { mockT } from '../helpers/mock-translate.ts'

const t = mockT

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('tooltip-button states', () => {
  it('mounts no tooltip when the copy label already says everything', () => {
    render(<CopyButton value="x" label="Copy ref" copiedLabel="Copied" />)
    const button = screen.getByRole('button', { name: 'Copy ref' })
    expect(button.parentElement?.querySelector('[role="tooltip"]')).toBeNull()
    expect(document.querySelector('[role="tooltip"]')).toBeNull()
  })

  it('keeps a guided copy button hoverable', () => {
    render(<CopyButton value="x" label="Copy ref" copiedLabel="Copied" title="Why" />)
    const button = screen.getByRole('button', { name: 'Copy ref' })
    expect(button.getAttribute('aria-label')).toBe('Copy ref')
    // Guidance lives in the tooltip lane, not in a native title.
    expect(button.getAttribute('title')).toBeNull()
  })

  it('keeps a disabled copy button inside its tooltip seat', () => {
    render(<CopyButton value="x" label="Copy ref" copiedLabel="Copied" title="Why" disabled />)
    const button = screen.getByRole('button', { name: 'Copy ref' })
    expect(button).toHaveProperty('disabled', true)
    expect(button.parentElement?.className).toContain('seat')
  })

  it('shows the progress dot while the attachment location resolves', async () => {
    const pending = deferred<never>()
    const resolveAttachment = vi.fn(async () => await pending.promise)
    render(
      <PdfReadButton
        attachmentRef="zotero://user/0/item/RESOLV0001"
        resolveAttachment={resolveAttachment}
        t={t}
      />,
    )
    const button = screen.getByRole('button', { name: t('readPdf') })
    fireEvent.click(button)
    await act(async () => {})
    expect(button.getAttribute('aria-busy')).toBe('true')
    await act(async () => {
      pending.reject(new Error('offline'))
    })
    expect(button.getAttribute('aria-busy')).toBeNull()
  })
})
