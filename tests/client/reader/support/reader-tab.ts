import type { ReactNode } from 'react'
import { brandString } from '@deepseek-ai/dsh-brand'
import type {
  PaneId,
  SidebarRightTabInfo,
  TabId,
} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { fireEvent, screen } from '@testing-library/react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { vi } from 'vitest'
import type { ReaderTab, ReaderTabFace } from '../../../../src/client/reader/ReaderTab.tsx'
import { readerAddress } from '../../../../src/client/reader/address.ts'
import { readerZh } from '../../../../src/client/reader/locales.ts'
import { reviewSourcesOf } from '../../../../src/client/reader/register.ts'
import type { HistoryEntry } from '../../../../src/client/reader/reading-history.ts'
import { createNoteDraftRepository } from '../../../../src/client/reader/note-draft.ts'
import { createReaderTabTitles } from '../../../../src/client/reader/tab-title.ts'
import { createCitationHistoryCache } from '../../../../src/client/reader/historical-citations.ts'
import type { ReaderTranslationPreferences } from '../../../../src/contract.ts'
import type {
  mountPdf as mountPdfRuntime,
  PdfSelection,
} from '../../../../src/client/reader/pdf-runtime.ts'
import { makeTranslate } from '../../helpers/mock-translate.ts'
import { keyedSelectorHook, reviewFixture, selectorHook } from './reader-hooks.ts'

export const SESSION = 'session-1'
export const REF = 'zotero://user/0/attachment/ABCD1234'
export const selection = {
  text: 'The observed effect was reproducible.',
  nearBottom: true,
  canAnnotate: true,
  pages: [
    {
      pageIndex: 0,
      pageLabel: 'iv',
      rects: [{ x: 12, y: 34, width: 56, height: 8 }],
      text: 'The observed effect was reproducible.',
      top: 34,
      textOffset: 10,
    },
  ],
} satisfies PdfSelection
export const writableAnnotations = {
  items: [],
  total: 0,
  returned: 0,
  offset: 0,
  limit: 50,
  userWriteEnabled: true,
}
const SIGNAL = new AbortController().signal
export const t = makeTranslate(readerZh)

/** Open the toolbar issue dialog. */
export async function openReaderIssues(): Promise<HTMLElement> {
  const button = document.querySelector<HTMLElement>('[data-reader-issues]')
  if (button === null) throw new Error('No reader issues button')
  fireEvent.click(button)
  return screen.findByRole('dialog')
}

/** A mount Pdf runtime stub: enough controls for the effect to finish loading. */
export function pdfRuntime(
  selection?: import('../../../../src/client/reader/pdf-runtime.ts').PdfSelection,
  view: Partial<
    Pick<
      import('../../../../src/client/reader/pdf-runtime.ts').PdfView,
      'page' | 'count' | 'label' | 'sectionTitle' | 'fingerprint'
    >
  > = {},
) {
  const controls = {
    dispose: vi.fn(),
    sourceIdentity: { absolutePath: '/library/papers/paper.pdf', version: 'v1', length: 128 },
    getOutline: vi
      .fn<Awaited<ReturnType<typeof mountPdfRuntime>>['getOutline']>()
      .mockResolvedValue([]),
    detectOutline: vi
      .fn<Awaited<ReturnType<typeof mountPdfRuntime>>['detectOutline']>()
      .mockResolvedValue([]),
    setEvidence: vi.fn(),
    locateEvidence: vi.fn<Awaited<ReturnType<typeof mountPdfRuntime>>['locateEvidence']>(),
    artifactPosition: vi.fn<Awaited<ReturnType<typeof mountPdfRuntime>>['artifactPosition']>(),
    artifactSelection: vi.fn<Awaited<ReturnType<typeof mountPdfRuntime>>['artifactSelection']>(),
    setAnnotations: vi.fn(),
    setSelectedAnnotation: vi.fn(),
    revealAnnotation: vi.fn(async () => {}),
    goTo: vi.fn(),
    goToOutline: vi.fn(async () => undefined),
    zoom: vi.fn(),
    fit: vi.fn(),
    rotate: vi.fn(),
    find: vi.fn(),
    closeFind: vi.fn(),
    retryPage: vi.fn(async () => {}),
    capture: vi.fn(),
    readExcerpt: vi.fn<Awaited<ReturnType<typeof mountPdfRuntime>>['readExcerpt']>(),
    pageLabel: vi.fn((pageIndex: number) => String(pageIndex + 1)),
  }
  let surface: HTMLElement | undefined
  const mountPdf = vi.fn<typeof mountPdfRuntime>(async (...args) => {
    surface = args[0]
    args[3]({ page: 1, count: 1, fingerprint: 'fingerprint', ...view })
    args[4]?.restore('fingerprint', false)
    if (selection)
      args[5]?.onSelection?.({
        ...selection,
        sourceIdentity: selection.sourceIdentity ?? controls.sourceIdentity,
      })
    return controls
  })
  /** The element the PDF viewer mounted into: the page surface of the reader. */
  const page = () => surface
  return { mountPdf, controls, page }
}

/**
 * Build the slot props with a faithful TabRecord: the address lives under
 * `tab.navigation`, and there is deliberately no `sessionId` on `tab` — the
 * session identity arrives only as the standard `sessionId` prop.
 */
export function propsOf(
  overrides: Partial<Omit<ReaderTabFace, 'hooks' | 'keyedHooks'>> & {
    hooks?: Partial<ReaderTabFace['hooks']>
    keyedHooks?: Partial<ReaderTabFace['keyedHooks']>
  } = {},
  address = readerAddress(SESSION, REF),
) {
  const visits = createSnapshotStore<readonly HistoryEntry[]>([])
  const translationPreferences = createSnapshotStore<ReaderTranslationPreferences>({
    target: 'auto',
    engine: 'browser',
  })
  const reviews = reviewFixture()
  const face: ReaderTabFace = {
    drafts: createNoteDraftRepository(),
    titles: createReaderTabTitles(),
    citations: createCitationHistoryCache(),
    resolve: vi.fn<ReaderTabFace['resolve']>(async () => ({
      path: '/papers/paper.pdf',
      ref: REF,
      contentType: 'application/pdf',
    })),
    read: vi.fn(async () => new Uint8Array()),
    readTextAttachment: vi.fn(),
    load: () => Promise.resolve(pdfRuntime()),
    openProtocol: vi.fn(async () => true),
    notify: vi.fn<(text: string, tone?: 'success') => void>(),
    history: {
      rememberTitles: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(() => undefined),
      refresh: vi.fn(),
      reset: vi.fn(),
      currentVisits: visits.getSnapshot,
      persistenceOf: () => 'empty',
    },
    details: vi.fn(),
    readNote: vi.fn(),
    translate: vi.fn(),
    writeNote: vi.fn(),
    annotations: vi.fn<ReaderTabFace['annotations']>(async () => ({
      items: [],
      total: 0,
      returned: 0,
      limit: 50,
      offset: 0,
      userWriteEnabled: false,
    })),
    updateAnnotation: vi.fn<ReaderTabFace['updateAnnotation']>(async () => ({
      kind: 'applied',
      message: 'Saved',
    })),
    createAnnotations: vi.fn<ReaderTabFace['createAnnotations']>(async () => ({
      kind: 'declined',
    })),
    deleteAnnotation: vi.fn<ReaderTabFace['deleteAnnotation']>(async () => ({
      kind: 'declined',
      message: 'Declined',
    })),
    ...overrides,
    hooks: { visits, translationPreferences, ...overrides.hooks },
    keyedHooks: { review: reviewSourcesOf(reviews.store), ...overrides.keyedHooks },
  }
  return {
    sessionId: SESSION,
    t,
    useTabInfo: (): SidebarRightTabInfo => ({
      sidebar: { expanded: true, fullscreen: false },
      panel: { id: brandString<PaneId>('pane-1'), isFloating: false },
      tab: {
        id: brandString<TabId>('tab-1'),
        kind: 'zotero-reader',
        contentId: address,
        title: 'Paper',
        navigation: { address, params: {}, revision: 0 },
        visible: true,
        signal: SIGNAL,
        actions: {
          bindCommands: () => () => {},
          openResource: vi.fn(),
          openTab: vi.fn(),
          close: vi.fn(),
        },
      },
    }),
    useRemoteAccess: () => true,
    useAccess: () => true,
    useSessions: (
      select: (snapshot: {
        ids: string[]
        byId: Record<string, { cwd?: string; running?: boolean; removed?: boolean }>
        phase: 'ready'
        projectionsBySession: Record<string, { values: Record<string, unknown> }>
      }) => unknown,
    ) =>
      select({
        ids: [SESSION],
        byId: { [SESSION]: { cwd: '/workspace', running: false, removed: false } },
        phase: 'ready',
        projectionsBySession: {},
      }),
    useSession: (
      select: (session: {
        removed: boolean
        running: boolean
        subagent: null
        openState: 'open'
        blank: boolean
        cwd?: string
      }) => unknown,
    ) =>
      select({
        removed: false,
        running: false,
        subagent: null,
        openState: 'open',
        blank: false,
        cwd: '/workspace',
      }),
    useProjection: () => undefined,
    renderSlot: (_name: string, _opts: unknown, _fallback?: ReactNode) => null,
    useVisits: selectorHook(face.hooks.visits),
    useTranslationPreferences: selectorHook(face.hooks.translationPreferences),
    useReview: keyedSelectorHook(face.keyedHooks.review),
    ...face,
  } as unknown as Parameters<typeof ReaderTab>[0]
}
