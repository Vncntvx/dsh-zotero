import type { ReactNode } from 'react'
import { fireEvent, screen } from '@testing-library/react'
import type { MenuAction } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { vi } from 'vitest'
import type { ReaderTab, ReaderTabFace } from '../../../../src/client/reader/ReaderTab.tsx'
import { readerAddress } from '../../../../src/client/reader/address.ts'
import { readerZh } from '../../../../src/client/reader/locales.ts'
import { reviewSourcesOf } from '../../../../src/client/reader/register.ts'
import type { HistoryEntry } from '../../../../src/client/reader/reading-history.ts'
import type { ReaderTranslationPreferences } from '../../../../src/contract.ts'
import type {
  mountPdf as mountPdfRuntime,
  PdfSelection,
} from '../../../../src/client/reader/pdf-runtime.ts'
import {
  createFakeContextMenus,
  type FakeContextMenuSink,
} from '../../helpers/fake-context-menus.ts'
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
    resolve: vi.fn<ReaderTabFace['resolve']>(async () => ({
      path: 'papers/paper.pdf',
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
    useTabInfo: () => ({
      tab: {
        id: 'tab-1',
        kind: 'zotero-reader',
        contentId: address,
        title: 'Paper',
        navigation: { address, params: {}, revision: 0 },
        visible: true,
        signal: SIGNAL,
        actions: {},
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
      }) => unknown,
    ) =>
      select({ removed: false, running: false, subagent: null, openState: 'open', blank: false }),
    renderSlot: (_name: string, _opts: unknown, _fallback?: ReactNode) => null,
    useVisits: selectorHook(face.hooks.visits),
    useTranslationPreferences: selectorHook(face.hooks.translationPreferences),
    useReview: keyedSelectorHook(face.keyedHooks.review),
    ...face,
  } as unknown as Parameters<typeof ReaderTab>[0]
}

/** Menu service for reader specs: a recording fake plus an opener spy. */
export function menuService() {
  const sink: FakeContextMenuSink = {
    contextMenuRegistrations: [],
    notifications: [],
    contextMenuDisposes: 0,
  }
  const open = vi.fn<NonNullable<ReaderTabFace['contextMenus']>['open']>()
  const contextMenus = {
    ...createFakeContextMenus(sink),
    open,
  } as unknown as ReaderTabFace['contextMenus']
  return {
    sink,
    open,
    contextMenus,
    actions() {
      const target = open.mock.lastCall?.[0]
      if (target?.kind !== 'zoteroSelection') throw new Error('No selection menu opened')
      return sink.contextMenuRegistrations.flatMap((entry) =>
        entry.target === target.kind
          ? (entry.resolve(
              target.value,
              new AbortController().signal,
            ) as import('@deepseek-ai/dsh-client-ui-context-menu/client').MenuAction[])
          : [],
      )
    },
  }
}

/**
 * Right-click the mounted PDF surface the way a reader does.
 * @param runtime - the stub returned by {@link pdfRuntime}.
 */
export function openSelectionMenu(runtime: ReturnType<typeof pdfRuntime>) {
  const surface = runtime.page()
  if (!surface) throw new Error('The PDF surface is not mounted.')
  fireEvent.contextMenu(surface, { clientX: 40, clientY: 60 })
}

/**
 * Resolve the actions of the selection menu the reader opened last.
 * @param service - the service the reader rendered with.
 * @returns the actions the popup would show, in order.
 */
export function selectionActions(service: ReturnType<typeof menuService>) {
  const registration = service.sink.contextMenuRegistrations.find(
    (entry) => entry.target === 'zoteroSelection',
  )
  const opened = service.open.mock.lastCall
  if (!registration || !opened) throw new Error('The reader opened no selection menu.')
  return registration.resolve(
    opened[0]!.value,
    new AbortController().signal,
  ) as readonly MenuAction[]
}

/**
 * Right-click the mounted PDF surface and run one action of the menu it opens.
 * @param service - the service the reader rendered with.
 * @param runtime - the stub returned by {@link pdfRuntime}.
 * @param id - action id inside that menu.
 */
export function runSelectionAction(
  service: ReturnType<typeof menuService>,
  runtime: ReturnType<typeof pdfRuntime>,
  id: string,
) {
  openSelectionMenu(runtime)
  const action = selectionActions(service).find((entry) => entry.id === id)
  if (!action) throw new Error(`The selection menu has no ${id} action.`)
  return action.run?.()
}
