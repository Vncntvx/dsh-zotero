/** Evidence opening refuses missing ports and cleans up URL PDF leases on failed opens. */
import { describe, expect, it, vi } from 'vitest'
import { ClientFailure } from '../../../src/client/error-text.ts'
import {
  openEvidenceTarget,
  type EvidenceOpenPorts,
} from '../../../src/client/actions/open-evidence.ts'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

const labels = {
  fileNotFound: 'pdfFileNotFound',
  urlDisabled: 'libraryUrlPdfDisabled',
  readerUnavailable: 'libraryPdfReaderUnavailable',
} as const
const signal = new AbortController().signal
const session = 's1' as SessionId

describe('openEvidenceTarget', () => {
  it('refuses a missing resource or resolver port with the reader label', async () => {
    await expect(
      openEvidenceTarget(
        {
          canReadUrlPdf: false,
          requireReader: true,
          labels,
        },
        session,
        undefined,
        'ref',
        undefined,
        signal,
      ),
    ).rejects.toMatchObject({ key: 'libraryPdfReaderUnavailable' })
    await expect(
      openEvidenceTarget(
        {
          openResource: vi.fn(),
          canReadUrlPdf: false,
          requireReader: true,
          labels,
        },
        session,
        undefined,
        'ref',
        undefined,
        signal,
      ),
    ).rejects.toMatchObject({ key: 'libraryPdfReaderUnavailable' })
  })

  it('tracks and retains a downloaded URL PDF only when the reader accepts it', async () => {
    const trackPdf = vi.fn()
    const releaseUrlPdf = vi.fn(async () => {})
    const discardPdf = vi.fn(async () => {})
    const openReader = vi.fn(async (_sessionId, _location, _destination, _signal, options) => {
      options?.bindDownloadedPdf?.('zotero-file://target.pdf')
      return true
    })
    const ports: EvidenceOpenPorts = {
      openResource: vi.fn(),
      resolveAttachment: async (ref) => ({
        ok: true,
        value: {
          ref,
          kind: 'url',
          title: 'paper.pdf',
          contentType: 'application/pdf',
          url: 'https://example.org/paper.pdf',
        },
      }),
      openReader,
      readUrlPdf: async () => ({
        ok: true,
        value: {
          ref: 'asset-ref',
          lease: 'lease-1',
          path: '/tmp/paper.pdf',
          title: 'paper.pdf',
          contentType: 'application/pdf',
        },
      }),
      releaseUrlPdf,
      discardPdf,
      trackPdf,
      libraryPreferences: () => ({ allowUrlPdfRead: true }) as never,
      canReadUrlPdf: true,
      requireReader: true,
      labels,
    }
    await openEvidenceTarget(ports, session, '/work', 'ref', undefined, signal)
    expect(trackPdf).toHaveBeenCalledExactlyOnceWith(
      'zotero-file://target.pdf',
      'lease-1',
      'asset-ref',
      expect.objectContaining({ path: '/tmp/paper.pdf' }),
    )
    expect(discardPdf).not.toHaveBeenCalled()
    expect(releaseUrlPdf).not.toHaveBeenCalled()
  })

  it('discards a bound URL PDF when the reader refuses it', async () => {
    const discardPdf = vi.fn(async () => {})
    const releaseUrlPdf = vi.fn(async () => {})
    const trackPdf = vi.fn()
    const openReader = vi.fn(async (_sessionId, _location, _destination, _signal, options) => {
      options?.bindDownloadedPdf?.('zotero-file://target.pdf')
      return false
    })
    const ports: EvidenceOpenPorts = {
      openResource: vi.fn(),
      resolveAttachment: async (ref) => ({
        ok: true,
        value: {
          ref,
          kind: 'url',
          title: 'paper.pdf',
          contentType: 'application/pdf',
          url: 'https://example.org/paper.pdf',
        },
      }),
      openReader,
      readUrlPdf: async () => ({
        ok: true,
        value: {
          ref: 'asset-ref',
          lease: 'lease-2',
          path: '/tmp/paper.pdf',
          title: 'paper.pdf',
          contentType: 'application/pdf',
        },
      }),
      releaseUrlPdf,
      discardPdf,
      trackPdf,
      libraryPreferences: () => ({ allowUrlPdfRead: true }) as never,
      canReadUrlPdf: true,
      requireReader: true,
      labels,
    }
    const failure = openEvidenceTarget(ports, session, '/work', 'ref', undefined, signal)
    await expect(failure).rejects.toBeInstanceOf(ClientFailure)
    await expect(failure).rejects.toMatchObject({ key: 'libraryPdfReaderUnavailable' })
    expect(discardPdf).toHaveBeenCalledExactlyOnceWith('zotero-file://target.pdf', 'lease-2')
    expect(releaseUrlPdf).not.toHaveBeenCalled()
  })
})
