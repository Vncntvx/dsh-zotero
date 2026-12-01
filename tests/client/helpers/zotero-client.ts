/**
 * Shared browser-face stubs for client component specs: the complete
 * ZoteroClientFace and the session composer actions the library panel injects.
 * @module tests/client/helpers/zotero-client
 */

import { vi } from 'vitest'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ZoteroAttachmentLocationView } from '../../../src/contract.ts'
import type {
  ZoteroClientFace,
  ZoteroProtocolNotice,
  ZoteroSurfaceNotice,
} from '../../../src/client/actions/client-face.ts'

/**
 * A successful Host-backed client face; individual specs override members they
 * drive, and `initialNotice` seeds the protocol notice so a spec can assert
 * the dismisser clears it.
 */
export function zoteroClientStub(
  overrides: Partial<ZoteroClientFace> = {},
  initialNotice: ZoteroProtocolNotice | null = null,
): ZoteroClientFace {
  const notice = createSnapshotStore<ZoteroProtocolNotice | null>(initialNotice)
  /** The notice in use: an override may replace the store's observable. */
  const shown = overrides.protocolNotice ?? notice
  const dismiss = (): void => {
    // A spec that overrode the observable may still hand back a snapshot
    // store; clearing it is the only correct dismissal. A bare observable has
    // no clear path, so the dismisser is a no-op there.
    const store = shown as unknown as { set?: (next: null) => void }
    if (typeof store.set === 'function') store.set(null)
  }
  const resolveAttachment = async (
    ref: string,
  ): Promise<RemoteResult<ZoteroAttachmentLocationView>> => ({
    ok: true,
    value: {
      ref,
      kind: 'file',
      title: 'paper.pdf',
      contentType: 'application/pdf',
      path: '/tmp/paper.pdf',
    },
  })
  // The panel-notice channel behaves the same way: one snapshot store a spec
  // can seed, and a dismisser that clears it.
  const surface = createSnapshotStore<ZoteroSurfaceNotice | null>(null)
  return {
    reportClientError: overrides.reportClientError ?? vi.fn(async () => {}),
    openProtocol: overrides.openProtocol ?? vi.fn(async () => true),
    resolveAttachment: overrides.resolveAttachment ?? vi.fn(resolveAttachment),
    protocolNotice: shown,
    dismissProtocolNotice: overrides.dismissProtocolNotice ?? dismiss,
    surfaceNotice: overrides.surfaceNotice ?? surface,
    notifySurface:
      overrides.notifySurface ??
      ((text, tone) => {
        surface.set({ seq: 1, text, ...(tone === undefined ? {} : { tone }) })
      }),
    dismissSurfaceNotice: overrides.dismissSurfaceNotice ?? (() => surface.set(null)),
  }
}

/** The session composer face the library panel reads for quote/insert actions. */
export function inputActionsStub() {
  return {
    setDraft: vi.fn(),
    persistDraft: vi.fn(),
    captureInsertion: vi.fn(() => ({ start: 0, end: 0, draftRev: 0 })),
    insertText: vi.fn(() => true),
    insertQuote: vi.fn(() => true),
    addAttachments: vi.fn(() => true),
    removeAttachment: vi.fn(),
    pruneAttachments: vi.fn(),
    submit: vi.fn(),
  }
}
