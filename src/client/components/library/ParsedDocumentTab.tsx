import type { ContextMenus } from '@deepseek-ai/dsh-client-ui-context-menu/client'
/** One complete parsed-document resource, with host-owned controls and selection menus. */
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import {
  Button,
  IconCheckOutlineRegular,
  IconCloseOutlineRegular,
  IconCopyOutlineRegular,
  IconGlobeOutlineRegular,
  IconSparkleRegular,
  IconDownloadOutlineRegular,
  IconRefreshOutlineRegular,
  MarkdownText,
  Modal,
  SegmentedControl,
  StateDot,
  TextShimmer,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-resources/client'
import {
  DEFAULT_READER_TRANSLATION_PREFERENCES,
  readerTranslationPreferences,
  type PdfEvidenceTarget,
  type ReaderTranslationPreferences,
  type ResolvedReaderConfig,
  type ZoteroItemDetailView,
  type ZoteroLibraryItemRequestView,
} from '../../../contract.ts'
import { formatCreatorsList } from '../../../creators.ts'
import { downloadBlob } from '../../download.ts'
import { ContentButton } from '../ContentButton.tsx'
import { answerLanguageOf, type AnswerLanguageSource } from '../../answer-language.ts'
import { artifactImageName } from '../../../artifact-images.ts'
import { extractMarkdownTitleOf, isGenericParsedTitle } from '../../../parsed-title.ts'
import {
  parseParsedTabAddress,
  type ParsedTabTarget,
  type ParsedTextLane,
  type ParsedTranslationDestination,
} from '../../parsed-tab.ts'
import {
  findParsedPassage,
  findParsedRegion,
  parsedMarkdownRange,
} from '../../reader/parsed-passage.ts'
import { refFieldsOf } from '../../../ref-grammar.ts'
import {
  ZOTERO_READER_TRANSLATION_LANGUAGES,
  ZOTERO_READER_TRANSLATION_SOURCE_CHARS,
} from '../../../constants.ts'
import type { PreparedParsedDocument } from '../../parsed-documents.ts'
import { parsedDisplayMarkdown } from '../../parsed-markdown.ts'
import {
  PARSED_TRANSLATION_BROWSER_TARGET_CHARS,
  PARSED_TRANSLATION_CHUNK_CHARS,
  PARSED_TRANSLATION_TARGET_CHARS,
  markdownTranslationContextText,
  translateMarkdownDocumentSegments,
  type MarkdownTranslationContext,
} from '../../parsed-translation.ts'
import { canUseSessionActions } from '../../session-actions.ts'
import { ReaderTranslationPreferencesContext } from '../../reader/translation-preferences.ts'
import {
  browserTranslationProvider,
  browserTranslationSession,
  guessBrowserTranslationSource,
} from '../../reader/browser-translation.ts'
import { excerptRegion } from '../../reader/excerpt-region.ts'
import { excerptPrefix } from '../../reader/pdf-excerpt.ts'
import {
  canonicalTextRange,
  renderedOffset,
  renderedRange,
  scrollToRenderedRange,
} from '../../reader/rendered-range.ts'
import { loadLatestParsedTranslation, loadParsedTranslation } from './parsed-translation-storage.ts'
import { createIndexedDbPersistence } from './parsed-translation-indexeddb.ts'
import type { ParsedTranslationPersistenceResult } from './parsed-translation-storage.ts'
import type { ParsedTranslationPersistence } from './parsed-translation-indexeddb.ts'
import type { ParsedTranslationJobs, ParsedTranslationJobView } from './parsed-translation-jobs.ts'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { ParsedDocumentExcerpt, type ParsedExcerpt } from './ParsedDocumentExcerpt.tsx'
import {
  useDocumentParseSurface,
  type DocumentParseSurfacePort,
} from '../../enrichment/parse-surface.tsx'
import { itemInfoTextOf } from '../inspector/CitationActions.tsx'
import { IconButton } from '../IconButton.tsx'
import { useCopyFeedback } from '../useCopyFeedback.ts'
import css from './parsed-document.module.css'
import tipCss from '../tip.module.css'
import { useLabelVisible } from '../useLabelVisible.ts'

type TargetLanguage = (typeof ZOTERO_READER_TRANSLATION_LANGUAGES)[number]
type ParsedViewMode = 'original' | 'translation' | 'split' | 'stacked'
type TranslationEngine = 'browser' | 'model'

const PARSED_VIEW_MODES: readonly ParsedViewMode[] = ['original', 'translation', 'split', 'stacked']

interface DocumentTranslation {
  readonly text: string
  readonly target: TargetLanguage
  readonly engine: 'browser' | 'model'
  readonly revision?: string
  readonly segments?: readonly { readonly source: string; readonly translated: string }[]
}

function translationTargetOf(preferences: ReaderTranslationPreferences): TargetLanguage {
  if (preferences.target === 'auto')
    return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  return ZOTERO_READER_TRANSLATION_LANGUAGES.find((code) => code === preferences.target) ?? 'en'
}

/**
 * A running translation's text. The toolbar action shows the bare count, as
 * the host's Refresh button does during an update check; assistive technology
 * reads the full phrase.
 */
function translationStatusText(
  t: ParsedDocumentTabProps['t'],
  progress: { readonly done: number; readonly total: number },
  download: number | undefined,
): { readonly spoken: string; readonly shown: string } {
  if (download !== undefined)
    return {
      spoken: t('parsedTranslationDownload', { percent: download }),
      shown: t('parsedTranslationDownloadPercent', { percent: download }),
    }
  if (progress.total > 0)
    return {
      spoken: t('parsedTranslationProgress', { done: progress.done, total: progress.total }),
      shown: t('parsedTranslationCount', { done: progress.done, total: progress.total }),
    }
  return { spoken: t('parsedTranslationPreparing'), shown: t('parsedTranslationPreparing') }
}

export type { ParsedArtifactRead } from '../../parsed-documents.ts'
export interface ParsedDocumentTabFace {
  readonly translations: ParsedTranslationJobs
  readonly translationDestination?: SnapshotStore<
    | {
        readonly sessionId: string
        readonly artifactId: string
        readonly fingerprint?: string
        readonly destination?: ParsedTranslationDestination
      }
    | undefined
  >
  readonly contextMenus: Pick<ContextMenus, 'register' | 'open' | 'close' | 'active'>
  readonly refresh: (address: string) => void
  /**
   * The client locale service. The explain prompt is assembled here, so the
   * component reads the active language from it as the draft is built.
   */
  readonly locale: AnswerLanguageSource
  readonly item?: (
    request: ZoteroLibraryItemRequestView,
    signal?: AbortSignal,
  ) => Promise<RemoteResult<ZoteroItemDetailView>>
  readonly parse?: DocumentParseSurfacePort
  readonly readerConfig?: Pick<ConfigForm<unknown>, 'getSnapshot' | 'subscribe'>
  readonly translate?: Parameters<typeof ParsedDocumentExcerpt>[0]['translate']
  readonly locatePdf?: (
    sessionId: SessionId,
    ref: string,
    evidence: PdfEvidenceTarget,
    signal: AbortSignal,
  ) => Promise<boolean>
  /**
   * Raise one transient notice in the shell overlay. It lives there, not in
   * this tab, so closing the tab does not take the report with it.
   */
  readonly notify?: (text: string, tone?: 'success') => void
}
export type ParsedDocumentTabProps = PropsRuntime<'sidebar.right.pane.tab'> &
  InjectFace<ParsedDocumentTabFace> &
  PropsLocale<'zotero'>

export function extractMarkdownTitle(markdown: string): string | undefined {
  return extractMarkdownTitleOf(markdown)
}

export function ParsedDocumentTab(props: ParsedDocumentTabProps) {
  const translationPersistence = useMemo(() => createIndexedDbPersistence(), [])

  const tab = props.useTabInfo().tab
  const address = tab.navigation.address
  const target = useMemo(
    () => parseParsedTabAddress(address, tab.navigation.params),
    [address, tab.navigation.params],
  )
  if (target === undefined)
    return (
      <section className={css.surface}>
        <p className={css.status}>{props.t('parsedUnavailable')}</p>
      </section>
    )
  return (
    <ParsedDocumentView
      {...props}
      key={address}
      target={target}
      address={address}
      translationPersistence={translationPersistence}
    />
  )
}

type FigureNames = ReadonlyMap<string, string>

export function serializeTableToMarkdown(table: Element, figures?: FigureNames): string {
  const rows = Array.from(table.querySelectorAll('tr'))
  if (rows.length === 0) return ''
  const matrix = rows.map((tr) =>
    Array.from(tr.children).map((cell) =>
      Array.from(cell.childNodes, (node) => serializeNodeToMarkdown(node, figures))
        .join('')
        .trim()
        .replace(/\s*\n\s*/gu, ' ')
        .replaceAll('|', '\\|'),
    ),
  )
  if (matrix.length === 0 || !matrix[0]) return ''
  const colCount = Math.max(...matrix.map((r) => r.length))
  let md = '\n\n'
  matrix.forEach((row, idx) => {
    while (row.length < colCount) row.push('')
    md += `| ${row.join(' | ')} |\n`
    if (idx === 0) {
      md += `| ${new Array(colCount).fill('---').join(' | ')} |\n`
    }
  })
  return md + '\n'
}

class UnknownSelectionImage extends Error {}

export function serializeNodeToMarkdown(node: Node, figures?: FigureNames): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.nodeValue ?? ''
  }
  if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) {
    return ''
  }

  const el = node as Element

  // 1. KaTeX math formulas (inline or display)
  if (el.classList && (el.classList.contains('katex') || el.classList.contains('katex-display'))) {
    const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim()
    if (tex !== undefined) {
      const isDisplay =
        el.classList.contains('katex-display') ||
        (typeof el.closest === 'function' && el.closest('.katex-display') !== null)
      return isDisplay ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`
    }
  }

  // 2. Preformatted code block
  if (el.tagName === 'PRE') {
    const codeEl = el.querySelector('code')
    const code = codeEl?.textContent ?? el.textContent ?? ''
    return `\n\n\`\`\`\n${code.replace(/\n$/, '')}\n\`\`\`\n\n`
  }

  let childrenText = ''
  for (let i = 0; i < node.childNodes.length; i++) {
    childrenText += serializeNodeToMarkdown(node.childNodes[i]!, figures)
  }

  const tag = el.tagName ? el.tagName.toUpperCase() : ''
  switch (tag) {
    case 'H1':
      return `\n\n# ${childrenText.trim()}\n\n`
    case 'H2':
      return `\n\n## ${childrenText.trim()}\n\n`
    case 'H3':
      return `\n\n### ${childrenText.trim()}\n\n`
    case 'H4':
      return `\n\n#### ${childrenText.trim()}\n\n`
    case 'H5':
      return `\n\n##### ${childrenText.trim()}\n\n`
    case 'H6':
      return `\n\n###### ${childrenText.trim()}\n\n`
    case 'P':
      return `\n\n${childrenText.trim()}\n\n`
    case 'STRONG':
    case 'B': {
      const trimmed = childrenText.trim()
      return trimmed ? `**${trimmed}**` : ''
    }
    case 'EM':
    case 'I': {
      const trimmed = childrenText.trim()
      return trimmed ? `*${trimmed}*` : ''
    }
    case 'DEL':
    case 'S': {
      const trimmed = childrenText.trim()
      return trimmed ? `~~${trimmed}~~` : ''
    }
    case 'CODE':
      return `\`${el.textContent ?? ''}\``
    case 'A': {
      const href = el.getAttribute('href')
      const text = childrenText.trim()
      return href && /^(?:https?:|mailto:|#)/iu.test(href) ? `[${text}](${href})` : text
    }
    case 'IMG': {
      const alt = el.getAttribute('alt') ?? ''
      const src = el.getAttribute('src') ?? ''
      const name = figures?.get(src) ?? artifactImageName(src)
      if (src.startsWith('blob:') && name === undefined) throw new UnknownSelectionImage()
      return name !== undefined ? `![${alt.replace(/[\\[\]]/gu, '\\$&')}](${name})` : alt
    }
    case 'BLOCKQUOTE': {
      const text = childrenText.trim()
      return `\n\n> ${text.replace(/\n/g, '\n> ')}\n\n`
    }
    case 'LI':
      return `- ${childrenText.trim()}\n`
    case 'UL':
    case 'OL':
      return `\n\n${childrenText.trim()}\n\n`
    case 'BR':
      return '\n'
    case 'HR':
      return '\n\n---\n\n'
    case 'TABLE':
      return serializeTableToMarkdown(el, figures)
    default:
      return childrenText
  }
}

export function extractSelectionMarkdown(range: Range, figures?: FigureNames): string | undefined {
  try {
    const fragment = range.cloneContents()
    const md = serializeNodeToMarkdown(fragment, figures)
      .replace(/\n{3,}/g, '\n\n')
      .trim()
    if (md !== '') return md
  } catch (error) {
    if (error instanceof UnknownSelectionImage) return undefined
  }
  return range.toString().trim()
}

/** A ghost action that collapses to icon-only in a narrow pane. */
function ParsedActionButton({
  label,
  icon,
  onClick,
  disabled = false,
  count,
}: {
  readonly label: string
  readonly icon: ReactNode
  readonly onClick: () => void
  readonly disabled?: boolean
  /**
   * Shown in place of the label while the action runs; `label` then names the
   * run. A running action reports progress, so it keeps full contrast instead
   * of dimming like an unavailable control, and it ignores activation.
   */
  readonly count?: string | undefined
}) {
  const labelRef = useRef<HTMLSpanElement>(null)
  const labelVisible = useLabelVisible(labelRef)
  const running = count !== undefined
  const unavailable = disabled && !running
  const control = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      icon={icon}
      aria-label={label}
      aria-busy={running || undefined}
      aria-disabled={running || undefined}
      disabled={unavailable}
      onClick={running ? undefined : onClick}
    >
      <span
        ref={labelRef}
        className={count === undefined ? css.actionLabel : `${css.actionLabel} ${css.actionCount}`}
      >
        {count ?? label}
      </span>
    </Button>
  )
  return (
    <Tooltip label={label} side="bottom" delayMs={500} portal disabled={labelVisible && !running}>
      {unavailable ? <span className={tipCss.seat}>{control}</span> : control}
    </Tooltip>
  )
}

function ParsedDocumentView(
  props: ParsedDocumentTabProps & {
    readonly target: ParsedTabTarget
    readonly address: string
    readonly translationPersistence: ParsedTranslationPersistence
  },
) {
  const {
    t,
    item,
    parse,
    target,
    address,
    refresh,
    inputActions,
    readerConfig,
    translationPersistence,
  } = props
  const artifactAllowed = props.useAccess('zotero/documentArtifact')
  const resolveAllowed = props.useAccess('zotero/resolveAttachment')
  const bytesAllowed = props.useAccess('workspaceFiles/readBytes')
  const receiptAllowed = props.useAccess('zotero/documentParseReceipt')
  const listAllowed = props.useAccess('job/list')
  const followAllowed = props.useAccess('job/follow')
  const startAllowed = props.useAccess('zotero/startDocumentParse')
  const cancelAllowed = props.useAccess('job/kill')
  const sessionAllowed = !props.useSession((snapshot) => snapshot.removed)
  const modelSessionAllowed = props.useSession(canUseSessionActions)
  const modelAccess = props.useRemoteAccess?.('zotero/readerTranslate')
  const readerSnapshot = useSyncExternalStore(
    useCallback((notify) => readerConfig?.subscribe(notify) ?? (() => {}), [readerConfig]),
    () => readerConfig?.getSnapshot(),
  )
  const readerStatus = readerSnapshot?.status
  const translationPreferences: ReaderTranslationPreferences =
    readerStatus === 'ready' && readerSnapshot?.value !== undefined
      ? readerTranslationPreferences(readerSnapshot.value as ResolvedReaderConfig)
      : DEFAULT_READER_TRANSLATION_PREFERENCES
  const translationConcurrency =
    readerStatus === 'ready' && readerSnapshot?.value !== undefined
      ? ((readerSnapshot.value as ResolvedReaderConfig).translationConcurrency ?? 4)
      : 4
  const translate =
    readerStatus === 'ready' &&
    !translationPreferences.invalidRoute &&
    (modelSessionAllowed || translationPreferences.route !== undefined) &&
    modelAccess
      ? props.translate
      : undefined
  const browserTranslator = browserTranslationProvider()
  // Whole-document translation defaults to the model: a browser language pack
  // is often only "downloadable", and a download can stall before the first
  // chunk. Browser translation stays available as an explicit local choice.
  const preferredDocumentEngine: TranslationEngine | undefined = translate
    ? 'model'
    : browserTranslator
      ? 'browser'
      : undefined
  const documentTranslationAvailable = Boolean(browserTranslator || translate)
  const documentTranslationTarget = translationTargetOf(translationPreferences)
  const resource = props.useResource<'zotero-parsed'>(address)
  const document =
    artifactAllowed && sessionAllowed && resource.value?.phase !== 'denied'
      ? resource.value?.document
      : undefined
  const documentArtifactId = document?.metadata.artifactId
  const documentFingerprint = document?.metadata.fingerprint
  const figures = useMemo(
    () => new Map(Object.entries(document?.images ?? {}).map(([name, url]) => [url, name])),
    [document],
  )
  const parseSurface = useDocumentParseSurface(
    parse,
    {
      sessionId: props.sessionId,
      sessionAllowed,
      startAllowed,
      cancelAllowed,
      readAllowed: artifactAllowed && receiptAllowed && listAllowed && followAllowed,
    },
    t,
  )
  const selectionOwner = useId()
  const { contextMenus } = props
  const [insertError, setInsertError] = useState<string>()
  const [locateError, setLocateError] = useState(false)
  const [excerpt, setExcerpt] = useState<ParsedExcerpt>()
  const [documentTranslation, setDocumentTranslation] = useState<DocumentTranslation>()
  const [documentTranslationRestoreFailed, setDocumentTranslationRestoreFailed] = useState(false)
  const [documentView, setDocumentView] = useState<ParsedViewMode>('original')
  const [documentTranslationProgress, setDocumentTranslationProgress] = useState<{
    done: number
    total: number
  }>()
  const [documentTranslationDownload, setDocumentTranslationDownload] = useState<number>()
  const [documentTranslationPersisted, setDocumentTranslationPersisted] =
    useState<ParsedTranslationPersistenceResult>()
  const [documentTranslationPickerOpen, setDocumentTranslationPickerOpen] = useState(false)
  const [documentTranslationDialogTarget, setDocumentTranslationDialogTarget] =
    useState<TargetLanguage>()
  const documentTranslationRunTarget =
    documentTranslationDialogTarget ?? documentTranslation?.target ?? documentTranslationTarget
  const viewScroll = useRef(new Map<ParsedViewMode, readonly [number, number, number]>())
  const appliedTranslationJob = useRef<string | undefined>(undefined)
  const documentTranslationCache = useRef(new Map<string, Map<string, string>>())
  const stackedSourceScroll = useRef<HTMLDivElement>(null)
  const stackedTranslationScroll = useRef<HTMLDivElement>(null)
  const stackedScrolling = useRef(false)
  const translationViewMounted = useRef(true)
  useEffect(() => {
    translationViewMounted.current = true
    return () => {
      translationViewMounted.current = false
    }
  }, [])
  const syncStackedScroll = (from: HTMLDivElement, to: HTMLDivElement | null) => {
    if (to === null || stackedScrolling.current) return
    stackedScrolling.current = true
    const fromMax = from.scrollHeight - from.clientHeight
    const toMax = to.scrollHeight - to.clientHeight
    to.scrollTop = fromMax > 0 && toMax > 0 ? (from.scrollTop / fromMax) * toMax : 0
    requestAnimationFrame(() => {
      stackedScrolling.current = false
    })
  }
  const viewModeId = useId()
  const selections = useRef(new WeakMap<object, Range>())
  const documentRef = useRef<HTMLDivElement>(null)
  const markdownRef = useRef<HTMLDivElement>(null)
  const canonicalSource = useRef<{ artifactId: string; text: string }>(undefined)
  const translationRef = useRef<HTMLDivElement>(null)
  const documentTranslationRef = useRef(documentTranslation)
  documentTranslationRef.current = documentTranslation
  const rangeLane = useCallback((range: Range) => {
    const selected = range.commonAncestorContainer
    const element = selected instanceof Element ? selected : selected.parentElement
    const pane = element?.closest<HTMLElement>('[data-parsed-text-lane]')
    if (pane && documentRef.current?.contains(pane)) {
      const segment =
        pane.dataset.parsedSegment === undefined ? undefined : Number(pane.dataset.parsedSegment)
      const translation = documentTranslationRef.current
      let textLane: ParsedTextLane | undefined
      if (pane.dataset.parsedTextLane === 'translation' && translation)
        textLane = {
          kind: 'translation',
          segment,
          target: translation.target,
          engine: translation.engine,
          revision: translation.revision,
        }
      return { body: pane, textLane, sourceSegment: pane.dataset.parsedTextLane === 'source' }
    }
    const source = markdownRef.current
    if (source?.contains(selected))
      return { body: source, textLane: undefined, sourceSegment: false }
  }, [])
  const changeDocumentView = (mode: ParsedViewMode) => {
    if (mode === documentView) return
    viewScroll.current.set(documentView, [
      documentRef.current?.scrollTop ?? 0,
      stackedSourceScroll.current?.scrollTop ?? 0,
      stackedTranslationScroll.current?.scrollTop ?? 0,
    ])
    setDocumentView(mode)
  }
  const escape = useRef(new AbortController())
  const pdfJump = useRef<AbortController | null>(null)
  const pdfAccessAllowed = resolveAllowed && bytesAllowed
  const titleId = useId()
  const copy = useCopyFeedback(address)
  const copyDocument = useCopyFeedback(document?.metadata.artifactId, document?.text)
  const notify = props.notify
  const copyLabel = t('libraryParsedCopied')
  const previousCopy = useRef(false)
  const previousDocumentCopy = useRef(false)
  useEffect(() => {
    const copied = copy.phase === 'done'
    if (copied && !previousCopy.current) notify?.(copyLabel, 'success')
    previousCopy.current = copied
  }, [copy.phase, copyLabel, notify])
  useEffect(() => {
    const copied = copyDocument.phase === 'done'
    if (copied && !previousDocumentCopy.current) notify?.(copyLabel, 'success')
    previousDocumentCopy.current = copied
  }, [copyDocument.phase, copyLabel, notify])
  const labels = useMemo(
    () => ({
      code: { copyLabel: t('libraryParsedCopyCode'), copiedLabel: t('libraryParsedCopiedCode') },
      footnotes: t('libraryParsedFootnotes'),
    }),
    [t],
  )
  const reload = useCallback(() => refresh(address), [refresh, address])
  const tabInfo = props.useTabInfo()
  const navigation = tabInfo.tab.navigation.params
  const passage = navigation && 'parsedPassage' in navigation ? navigation.parsedPassage : undefined
  const hasPassage = passage !== undefined
  const requestedLane = passage?.textLane
  const navigationTranslation =
    navigation && 'translation' in navigation ? navigation.translation : undefined
  const navigationTarget = navigationTranslation?.target
  const navigationEngine = navigationTranslation?.engine
  const navigationRevision = navigationTranslation?.revision
  const navigationFingerprint = navigationTranslation?.fingerprint
  const [requestedTranslation, setRequestedTranslation] = useState<
    ParsedTranslationDestination | undefined
  >(navigationTranslation)
  const destination = requestedTranslation
  useEffect(() => {
    setRequestedTranslation(
      navigationTarget === undefined ||
        navigationEngine === undefined ||
        navigationRevision === undefined
        ? undefined
        : {
            target: navigationTarget,
            engine: navigationEngine,
            revision: navigationRevision,
            ...(navigationFingerprint === undefined ? {} : { fingerprint: navigationFingerprint }),
          },
    )
  }, [navigationTarget, navigationEngine, navigationRevision, navigationFingerprint])
  useEffect(() => {
    const source = props.translationDestination
    if (!source || documentArtifactId === undefined) return
    const receive = () => {
      const command = source.getSnapshot()
      if (
        command === undefined ||
        command.sessionId !== props.sessionId ||
        command.artifactId !== documentArtifactId ||
        (command.fingerprint ?? '') !== (documentFingerprint ?? '')
      )
        return
      source.set(undefined)
      setRequestedTranslation(
        command.destination === undefined
          ? undefined
          : {
              ...command.destination,
              ...(command.destination.fingerprint === undefined && command.fingerprint !== undefined
                ? { fingerprint: command.fingerprint }
                : {}),
            },
      )
    }
    receive()
    return source.subscribe(receive)
  }, [props.translationDestination, props.sessionId, documentArtifactId, documentFingerprint])
  const citedTarget =
    requestedLane?.kind === 'translation' ? requestedLane.target : destination?.target
  const citedEngine =
    requestedLane?.kind === 'translation' ? requestedLane.engine : destination?.engine
  const citedRevision = requestedLane?.revision ?? destination?.revision
  const destinationMismatch =
    destination !== undefined && destination.fingerprint !== documentFingerprint
  useEffect(
    () => tabInfo?.tab.actions?.bindCommands({ refresh: reload }),
    [tabInfo?.tab.actions, reload],
  )
  useEffect(() => {
    const abort = new AbortController()
    escape.current = abort
    return () => abort.abort()
  }, [address, documentArtifactId])
  useEffect(() => {
    documentTranslationCache.current.clear()
    viewScroll.current.clear()
    appliedTranslationJob.current = undefined
    setDocumentTranslationPickerOpen(false)
    setDocumentTranslationDialogTarget(undefined)
    setDocumentTranslation(undefined)
    setDocumentTranslationRestoreFailed(false)
    setDocumentView('original')
    setDocumentTranslationProgress(undefined)
    setDocumentTranslationDownload(undefined)
    setDocumentTranslationPersisted(undefined)
  }, [documentArtifactId, documentFingerprint])
  useLayoutEffect(() => {
    // Restore all three scroll offsets before paint to avoid a visible jump.
    const [page, source, translation] = viewScroll.current.get(documentView) ?? [0, 0, 0]
    if (documentRef.current) documentRef.current.scrollTop = page
    if (stackedSourceScroll.current) stackedSourceScroll.current.scrollTop = source
    if (stackedTranslationScroll.current) stackedTranslationScroll.current.scrollTop = translation
  }, [documentView])
  useLayoutEffect(() => {
    // Capture rendered text in the same commit that renders the artifact.
    if (documentArtifactId && markdownRef.current)
      canonicalSource.current = {
        artifactId: documentArtifactId,
        text: markdownRef.current.textContent ?? '',
      }
  }, [documentArtifactId, document, documentView])
  useEffect(() => {
    if (documentArtifactId === undefined) return
    if (destination !== undefined) {
      setDocumentTranslation((current) =>
        current?.revision === destination.revision ? current : undefined,
      )
      appliedTranslationJob.current = undefined
    }
    if (destinationMismatch) {
      setDocumentTranslation(undefined)
      setDocumentView('original')
      setDocumentTranslationRestoreFailed(true)
      return
    }
    let cancelled = false
    const identity = {
      artifactId: documentArtifactId,
      ...(documentFingerprint === undefined ? {} : { fingerprint: documentFingerprint }),
    }
    const load = citedTarget
      ? loadParsedTranslation(
          { ...identity, target: citedTarget, revision: citedRevision },
          translationPersistence,
        )
      : loadLatestParsedTranslation(identity, translationPersistence)
    void load.then((result) => {
      if (cancelled) return
      const liveResult = props.translations.find(
        props.sessionId,
        documentArtifactId,
        documentFingerprint,
        citedRevision,
      )
      if (
        liveResult?.result !== undefined &&
        (citedTarget === undefined ||
          (citedTarget === liveResult.target && citedEngine === liveResult.engine))
      )
        return
      if (result.kind === 'invalid' || result.kind === 'unavailable') {
        // Report the stored record as a restore failure and keep its bytes.
        setDocumentTranslationRestoreFailed(true)
        if (destination) setDocumentView('original')
        return
      }
      if (result.kind === 'missing') {
        if (destination) {
          setDocumentTranslation(undefined)
          setDocumentView('original')
          setDocumentTranslationRestoreFailed(true)
        }
        return
      }
      const saved = result.translation
      if (citedEngine && saved.engine !== citedEngine) {
        if (destination) setDocumentTranslationRestoreFailed(true)
        return
      }
      const target = ZOTERO_READER_TRANSLATION_LANGUAGES.find((code) => code === saved.target)
      if (target === undefined) return
      setDocumentTranslation({
        text: saved.text,
        target,
        engine: saved.engine,
        revision: saved.revision,
        ...(saved.segments === undefined ? {} : { segments: saved.segments }),
      })
      setDocumentTranslationRestoreFailed(false)
      setDocumentTranslationPersisted('saved')
      if (!hasPassage) setDocumentView('split')
    })
    return () => {
      cancelled = true
    }
  }, [
    documentArtifactId,
    documentFingerprint,
    citedTarget,
    citedEngine,
    citedRevision,
    hasPassage,
    destination,
    destinationMismatch,
    props.sessionId,
    props.translations,
    translationPersistence,
  ])
  useEffect(() => {
    if (documentArtifactId === undefined || destinationMismatch) return
    const apply = (job: ParsedTranslationJobView | undefined) => {
      if (job === undefined) {
        setDocumentTranslationProgress(undefined)
        setDocumentTranslationDownload(undefined)
        return
      }
      if (job.status === 'running') {
        setDocumentTranslationProgress({ done: job.done, total: job.total })
        setDocumentTranslationDownload(job.download)
        setDocumentTranslationPersisted(undefined)
        return
      }
      setDocumentTranslationProgress(undefined)
      setDocumentTranslationDownload(undefined)
      if (job.status === 'completed') setDocumentTranslationPersisted(job.persisted)
      if (
        job.status === 'completed' &&
        job.result !== undefined &&
        appliedTranslationJob.current !== job.id
      ) {
        const target = ZOTERO_READER_TRANSLATION_LANGUAGES.find((code) => code === job.target)
        if (target !== undefined) {
          if (
            citedTarget &&
            (citedTarget !== target ||
              citedEngine !== job.engine ||
              (citedRevision && citedRevision !== job.revision))
          )
            return
          appliedTranslationJob.current = job.id
          setDocumentTranslation({
            text: job.result.text,
            target,
            engine: job.engine,
            revision: job.revision,
            segments: job.result.segments,
          })
          setDocumentTranslationRestoreFailed(false)
          if (!hasPassage) setDocumentView('split')
        }
      }
    }
    const read = () =>
      apply(
        props.translations.find(
          props.sessionId,
          documentArtifactId,
          documentFingerprint,
          citedRevision,
        ),
      )
    read()
    return props.translations.subscribe(read)
  }, [
    documentArtifactId,
    documentFingerprint,
    citedTarget,
    citedEngine,
    citedRevision,
    hasPassage,
    destinationMismatch,
    props.sessionId,
    props.translations,
  ])
  useEffect(() => {
    setLocateError(false)
    return () => pdfJump.current?.abort()
  }, [pdfAccessAllowed, document?.metadata.artifactId])
  const excerptForRange = useCallback(
    (range: Range, kind: ParsedExcerpt['kind']): ParsedExcerpt | undefined => {
      if (!document) return undefined
      const lane = rangeLane(range)
      if (!lane) return undefined
      const { body, textLane, sourceSegment } = lane
      const raw = range.toString()
      const text = excerptPrefix(raw, ZOTERO_READER_TRANSLATION_SOURCE_CHARS)
      if (!text.trim()) return undefined
      const start = renderedOffset(body, range.startContainer, range.startOffset)
      if (start === undefined) return undefined
      const localRange = { start, end: start + text.length }
      const canonical = canonicalSource.current
      const textRange = sourceSegment
        ? canonical?.artifactId === document.metadata.artifactId
          ? canonicalTextRange(canonical.text, body.textContent ?? '', localRange)
          : undefined
        : localRange
      return {
        kind,
        signal: escape.current.signal,
        text,
        textRange,
        textLane,
        artifactId: document.metadata.artifactId,
        truncated: text.length < raw.length,
        readCitation:
          kind === 'capture' && target.item && item
            ? async (signal) => {
                const result = await item({ ref: target.item!, include: [] }, signal)
                if (!result.ok) return undefined
                return {
                  title: result.value.title,
                  authors: formatCreatorsList(
                    result.value.creators.filter(({ creatorType }) => creatorType === 'author'),
                  ),
                }
              }
            : undefined,
        region:
          kind === 'capture' && text.length === raw.length ? excerptRegion(body, range) : undefined,
      }
    },
    [document, target.item, item, rangeLane],
  )
  useEffect(() => {
    if (!document || excerpt?.kind !== 'translate') return
    const update = () => {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return
      const range = selection.getRangeAt(0)
      if (!rangeLane(range)) return
      const raw = range.toString().trim()
      if (raw === '') return
      const next = excerptForRange(range, 'translate')
      if (
        next &&
        (next.text !== excerpt.text ||
          next.textRange?.start !== excerpt.textRange?.start ||
          next.textRange?.end !== excerpt.textRange?.end ||
          next.textLane?.revision !== excerpt.textLane?.revision ||
          next.textLane?.segment !== excerpt.textLane?.segment)
      )
        setExcerpt(next)
    }
    const pointerUp = (event: PointerEvent) => {
      if (event.button === 0) update()
    }
    const keyUp = () => update()
    window.document.addEventListener('pointerup', pointerUp, true)
    window.document.addEventListener('keyup', keyUp, true)
    return () => {
      window.document.removeEventListener('pointerup', pointerUp, true)
      window.document.removeEventListener('keyup', keyUp, true)
    }
  }, [document, excerpt, excerptForRange, rangeLane])
  // Registration effects run after render has installed the current actions below.
  const selectionActions = useRef<{
    explain(text: string): void
    copy(text: string): void
    enabled: boolean
    locate?: (quote: string) => void
    excerpt?: (selection: object, kind: ParsedExcerpt['kind']) => void
    canTranslate?: boolean
  } | null>(null)
  useEffect(
    () =>
      contextMenus.register({
        target: 'zoteroSelection',
        id: `zotero.selection.${selectionOwner}`,
        order: 80,
        resolve: (selection) =>
          selection.owner !== selectionOwner
            ? []
            : [
                {
                  id: 'explain',
                  label: t('parsedExplain'),
                  icon: { key: 'zotero.selection.explain' },
                  disabled: !selectionActions.current!.enabled,
                  run: () => selectionActions.current!.explain(selection.text),
                },
                {
                  id: 'copy',
                  label: t('parsedCopySelection'),
                  icon: { key: 'zotero.selection.copy' },
                  run: () => selectionActions.current!.copy(selection.text),
                },
                ...(selection.quote && selectionActions.current!.locate
                  ? [
                      {
                        id: 'locate-pdf',
                        label: t('parsedLocatePdf'),
                        icon: { key: 'zotero.selection.locate' },
                        run: () => selectionActions.current?.locate?.(selection.quote!),
                      },
                    ]
                  : []),
                ...(selections.current.has(selection) && selectionActions.current?.excerpt
                  ? [
                      {
                        id: 'capture-excerpt',
                        label: t('parsedCaptureExcerpt'),
                        icon: { key: 'zotero.selection.capture' },
                        run: () => selectionActions.current?.excerpt?.(selection, 'capture'),
                      },
                      ...(selectionActions.current.canTranslate
                        ? [
                            {
                              id: 'translate-excerpt',
                              label: t('parsedTranslateExcerpt'),
                              icon: { key: 'zotero.selection.translate' },
                              run: () =>
                                selectionActions.current?.excerpt?.(selection, 'translate'),
                            },
                          ]
                        : []),
                    ]
                  : []),
              ],
      }),
    [contextMenus, selectionOwner, t, inputActions],
  )
  useEffect(() => {
    const closeOwned = () => {
      const active = contextMenus.active.getSnapshot()
      if (active?.kind === 'zoteroSelection' && active.value.owner === selectionOwner)
        contextMenus.close()
    }
    const documentRange = () => {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return undefined
      const range = selection.getRangeAt(0)
      return documentRef.current?.contains(range.commonAncestorContainer) ? range : undefined
    }
    // Selection alone does not open the menu: the menu belongs to a context
    // click (or the keyboard menu key), so a reader can select and copy text
    // without a surface appearing under the pointer.
    const openMenu = (point?: { x: number; y: number }) => {
      const range = documentRange()
      if (!range) return
      const selection = window.getSelection()
      const text = extractSelectionMarkdown(range, figures)
      if (!text) {
        closeOwned()
        if (text === undefined) notify?.(t('parsedSelectionImageUnavailable'))
        return
      }
      const rects = Array.from(range.getClientRects()).filter(
        (rect) => rect.width > 0 && rect.height > 0,
      )
      const backwards =
        selection?.focusNode === range.startContainer &&
        selection?.focusOffset === range.startOffset
      const rect = (backwards ? rects[0] : rects.at(-1)) ?? range.getBoundingClientRect()
      const raw = range.toString().trim()
      const lane = rangeLane(range)
      const value = {
        owner: selectionOwner,
        text,
        ...(lane &&
          lane.textLane?.kind !== 'translation' &&
          raw &&
          raw.length <= 2_000 && { quote: raw }),
      }
      if (raw && lane) selections.current.set(value, range.cloneRange())
      contextMenus.open(
        { kind: 'zoteroSelection', value },
        point ?? { x: backwards ? rect.left : rect.right, y: rect.bottom },
      )
    }
    const contextMenu = (event: MouseEvent) => {
      if (!documentRange()) return
      const target = event.target
      const inside = target instanceof Node && documentRef.current?.contains(target)
      // Keyboard context menus report (0, 0) and may target the document;
      // accept them when the selection is in the body.
      const keyboard = event.clientX === 0 && event.clientY === 0
      if (!inside && !keyboard) return
      event.preventDefault()
      openMenu(inside && !keyboard ? { x: event.clientX, y: event.clientY } : undefined)
    }
    const pointerDown = (event: PointerEvent) => {
      if (
        event.button !== 0 ||
        !(event.target instanceof Node) ||
        !documentRef.current?.contains(event.target)
      )
        return
      closeOwned()
    }
    // A layout change invalidates the captured document range; close only this reader's target.
    window.addEventListener('scroll', closeOwned, true)
    window.addEventListener('resize', closeOwned)
    window.document.addEventListener('contextmenu', contextMenu, true)
    window.document.addEventListener('pointerdown', pointerDown, true)
    return () => {
      window.removeEventListener('scroll', closeOwned, true)
      window.removeEventListener('resize', closeOwned)
      window.document.removeEventListener('contextmenu', contextMenu, true)
      window.document.removeEventListener('pointerdown', pointerDown, true)
      closeOwned()
    }
  }, [contextMenus, selectionOwner, figures, notify, t, rangeLane])

  const passageRoute = useMemo(
    () => ({ passage, documentArtifactId, revision: tabInfo.tab.navigation.revision }),
    [passage, documentArtifactId, tabInfo.tab.navigation.revision],
  )
  const routedPassage = useRef<typeof passageRoute>(undefined)
  useEffect(() => {
    if (!passageRoute.documentArtifactId || !passageRoute.passage) {
      routedPassage.current = undefined
      return
    }
    if (routedPassage.current === passageRoute) return
    const lane = passageRoute.passage.textLane
    if (
      lane &&
      (!documentTranslation ||
        lane.target !== documentTranslation.target ||
        lane.engine !== documentTranslation.engine ||
        (lane.revision !== undefined && lane.revision !== documentTranslation.revision))
    )
      return
    routedPassage.current = passageRoute
    setDocumentView(lane ? (lane.segment === undefined ? 'translation' : 'split') : 'original')
  }, [passageRoute, documentTranslation])
  const locationMatch =
    passage?.region &&
    document?.locations &&
    passage.attachmentRef === document.metadata.sourceRef &&
    passage.fingerprint === document.metadata.fingerprint
      ? findParsedRegion(document.locations, passage.region)
      : undefined
  const [passageStatus, setPassageStatus] = useState<
    ReturnType<typeof findParsedPassage>['status'] | 'parsedRegionFound' | 'parsedRegionMissing'
  >()
  useEffect(() => {
    if (!passage || !document) {
      setPassageStatus(undefined)
      return
    }
    if (passage.textRange || passage.markdownRange) {
      if (
        passage.fingerprint !== document.metadata.fingerprint ||
        (passage.sourceId !== undefined && passage.sourceId !== document.metadata.sourceId) ||
        (passage.generation !== undefined && passage.generation !== document.metadata.generation) ||
        (passage.attachmentRef !== undefined &&
          passage.attachmentRef !== document.metadata.sourceRef)
      ) {
        setPassageStatus('parsedPassageChanged')
        return
      }
      const lane = passage.textLane
      const body = !lane
        ? markdownRef.current
        : lane.target !== documentTranslation?.target ||
            lane.engine !== documentTranslation?.engine ||
            (lane.revision !== undefined && lane.revision !== documentTranslation?.revision)
          ? null
          : lane.segment === undefined
            ? translationRef.current
            : documentRef.current?.querySelector<HTMLElement>(
                `[data-parsed-text-lane="translation"][data-parsed-segment="${lane.segment}"]`,
              )
      if (!body) {
        setPassageStatus('parsedPassageMissing')
        return
      }
      const range = passage.markdownRange
        ? parsedMarkdownRange(body, document.text, passage.markdownRange)
        : passage.textRange && renderedRange(body, passage.textRange)
      if (!range || (passage.textPrefix && !range.toString().startsWith(passage.textPrefix))) {
        setPassageStatus('parsedPassageMissing')
        return
      }
      setPassageStatus('parsedPassageFound')
      scrollToRenderedRange(range, documentRef.current)
      if (!globalThis.CSS?.highlights || typeof Highlight !== 'function') return
      const name = 'zotero-parsed-cited-text'
      const marks = CSS.highlights.get(name) ?? new Highlight()
      marks.add(range)
      CSS.highlights.set(name, marks)
      return () => {
        marks.delete(range)
        if (!marks.size && CSS.highlights.get(name) === marks) CSS.highlights.delete(name)
      }
    }
    const body = markdownRef.current
    if (locationMatch !== undefined) {
      setPassageStatus('parsedRegionFound')
      // Use the matched entry's caption when available; fall back to the cited text.
      const label = document.locations?.[locationMatch]?.label
      const byLabel =
        label && body
          ? findParsedPassage(body, document.metadata, { ...passage, quote: label })
          : undefined
      const match =
        byLabel?.status === 'parsedPassageFound'
          ? byLabel
          : body && passage.quote
            ? findParsedPassage(body, document.metadata, passage)
            : byLabel
      const block = match?.status === 'parsedPassageFound' ? match.block : undefined
      if (!block) return
      block.setAttribute('data-parsed-passage', '')
      block.scrollIntoView?.({ block: 'center' })
      return () => block.removeAttribute('data-parsed-passage')
    }
    if (!body) {
      setPassageStatus(passage.region ? 'parsedRegionMissing' : 'parsedPassageMissing')
      return
    }
    const match = findParsedPassage(body, document.metadata, passage)
    setPassageStatus(
      passage.region && !passage.quote && match.status === 'parsedPassageMissing'
        ? 'parsedRegionMissing'
        : match.status,
    )
    const { block } = match
    if (!block) return
    block.setAttribute('data-parsed-passage', '')
    block.scrollIntoView?.({ block: 'center' })
    return () => block.removeAttribute('data-parsed-passage')
  }, [
    document,
    documentTranslation,
    documentView,
    locationMatch,
    passage,
    tabInfo.tab.navigation.revision,
  ])
  // A successful match is a transient receipt; only a miss stays in the tab
  // as a status line, because it asks the reader to adjust the selection.
  const notifiedPassage = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (passageStatus !== 'parsedPassageFound' && passageStatus !== 'parsedRegionFound') {
      notifiedPassage.current = undefined
      return
    }
    if (notifiedPassage.current === passageStatus) return
    notifiedPassage.current = passageStatus
    notify?.(t(passageStatus), 'success')
  }, [passageStatus, notify, t])

  const extractedTitle = useMemo(
    () =>
      document !== undefined
        ? (document.metadata.title ?? extractMarkdownTitleOf(document.text))
        : undefined,
    [document],
  )
  const hasGenericTarget = isGenericParsedTitle(target.title)
  const hasGenericLabel = isGenericParsedTitle(document?.metadata.targetLabel)
  // The item title names the paper. A parsed PDF's first H1 can be the journal
  // running header, so the Markdown title only names attachments that carry no
  // paper identity of their own.
  const itemTitle = hasGenericTarget ? undefined : target.title
  const displayTitle =
    itemTitle ||
    extractedTitle ||
    (!hasGenericLabel ? document?.metadata.targetLabel : undefined) ||
    target.title ||
    t('tabParsedFallback')
  const excerptTitle = !hasGenericTarget ? target.title : displayTitle
  const explain = async (selection: { text: string }) => {
    if (inputActions === undefined) return
    const signal = escape.current.signal
    try {
      const result =
        target.item !== undefined && item !== undefined
          ? await item({ ref: target.item, include: [] }, signal)
          : undefined
      if (signal.aborted) return
      if (result !== undefined && !result.ok) {
        setInsertError(result.error.message)
        return
      }
      // Address the exact parsed document the tab shows. A Zotero attachment
      // ref or an opaque artifact id both resolve through the same retrieve
      // mode; URL-sourced documents have no ref and use artifactId.
      if (document === undefined) return
      const source = { kind: 'artifactId', artifactId: document.metadata.artifactId }
      const draft = [
        t('parsedExplainPrompt', {
          source: JSON.stringify(source),
          language: answerLanguageOf(props.locale.getSnapshot().active),
        }),
        result?.ok ? itemInfoTextOf(result.value) : displayTitle,
        target.item ?? '',
        // Keep the excerpt at the end, after the instruction and metadata.
        selection.text,
      ]
        .filter(Boolean)
        .join('\n\n')
      // Keep the request in the Host's single removable quote card.
      if (
        !inputActions.insertQuote(draft, {
          label: t('parsedExplain'),
          title: displayTitle,
          detail: document?.metadata.targetLabel,
          body: selection.text,
        })
      ) {
        setInsertError(t('libraryInsertFailed'))
        return
      }
      inputActions.persistDraft()
      setInsertError(undefined)
    } catch (error) {
      if (!signal.aborted) setInsertError(error instanceof Error ? error.message : String(error))
    }
  }
  const failure =
    !artifactAllowed || !sessionAllowed
      ? t('parsedReadDenied')
      : (resource.failure?.message ?? resource.value?.message)
  const preparing =
    resource.status === 'loading' ||
    (resource.value?.phase === 'preparing' && resource.status !== 'failed')
  const progress = resource.value?.progress
  const fingerprint = document?.metadata.fingerprint
  const sourceRef = document?.metadata.sourceRef ?? target.ref
  const locateInPdf =
    props.locatePdf &&
    pdfAccessAllowed &&
    refFieldsOf(sourceRef)?.kind === 'attachment' &&
    fingerprint !== undefined &&
    /^[a-f0-9]{64}$/u.test(fingerprint)
      ? props.locatePdf
      : undefined
  const openSourcePdf = (evidence: PdfEvidenceTarget) => {
    if (!locateInPdf) return
    pdfJump.current?.abort()
    const jump = new AbortController()
    pdfJump.current = jump
    const { signal } = jump
    setLocateError(false)
    void locateInPdf(props.sessionId, sourceRef, evidence, signal).then(
      (opened) => {
        if (!opened && !signal.aborted) setLocateError(true)
      },
      () => {
        if (!signal.aborted) setLocateError(true)
      },
    )
  }
  selectionActions.current = {
    explain: (text) => void explain({ text }),
    copy: (text) => copy.copyText(text),
    enabled: inputActions !== undefined,
    canTranslate: Boolean(
      translate || browserTranslator || (modelAccess && translationPreferences.invalidRoute),
    ),
    excerpt: document
      ? (selection, kind) => {
          const range = selections.current.get(selection)
          if (!range) return
          const next = excerptForRange(range, kind)
          if (next) setExcerpt(next)
        }
      : undefined,
    ...(locateInPdf && fingerprint
      ? {
          locate: (quote: string) => {
            openSourcePdf({
              quote,
              sourceType: 'mineru',
              contentFingerprint: `sha256:${fingerprint}`,
            })
          },
        }
      : {}),
  }
  const documentTranslationPending = documentTranslationProgress !== undefined
  const documentTranslationStatus = documentTranslationProgress
    ? translationStatusText(t, documentTranslationProgress, documentTranslationDownload)
    : undefined
  const cancelDocumentTranslation = () => {
    if (documentArtifactId !== undefined) {
      const viewed = props.translations.find(
        props.sessionId,
        documentArtifactId,
        documentFingerprint,
        citedRevision,
      )
      if (viewed) props.translations.cancel(props.sessionId, viewed.id)
    }
    setDocumentTranslationProgress(undefined)
    setDocumentTranslationDownload(undefined)
  }
  const translateDocument = (engine: TranslationEngine, target: TargetLanguage) => {
    if (!document) return
    const model = engine === 'model' ? translate : undefined
    const browser = engine === 'browser' ? browserTranslator : undefined
    if ((engine === 'model' && !model) || (engine === 'browser' && !browser)) return
    setRequestedTranslation(undefined)
    setDocumentTranslationPickerOpen(false)
    setDocumentTranslationProgress({ done: 0, total: 0 })
    setDocumentTranslationDownload(undefined)
    const cacheKey = `${target}:${engine}`
    const cache = documentTranslationCache.current.get(cacheKey) ?? new Map<string, string>()
    documentTranslationCache.current.set(cacheKey, cache)
    props.translations.start({
      sessionId: props.sessionId,
      artifactId: document.metadata.artifactId,
      ...(document.metadata.fingerprint === undefined
        ? {}
        : { fingerprint: document.metadata.fingerprint }),
      target,
      engine,
      title: displayTitle,
      onSettled: (status) => {
        // Report failures through the shell notice even when the translation panel is open.
        if (status === 'failed') {
          props.notify?.(t('parsedTranslationFailed'))
          return
        }
        if (translationViewMounted.current) return
        props.notify?.(t('parsedTranslationDone'), 'success')
      },
      run: (signal, update) => {
        // Start synchronously from the click to preserve user activation for
        // browser models that still need to download.
        const browserSession =
          engine === 'browser'
            ? browserTranslationSession({
                source: guessBrowserTranslationSource(document.text),
                target,
                signal,
                onDownloadProgress: update.download,
              })
            : undefined
        const translateChunk = (
          chunk: string,
          chunkSignal: AbortSignal,
          context: MarkdownTranslationContext,
        ): Promise<string> => {
          if (engine === 'model' && model) {
            const reference = markdownTranslationContextText(context)
            return model(
              {
                sessionId: props.sessionId,
                text: chunk,
                target,
                format: 'markdown',
                ...(reference === undefined ? {} : { context: reference }),
              },
              chunkSignal,
            )
          }
          if (browserSession)
            return browserSession.translate(
              chunk,
              AbortSignal.any([chunkSignal, AbortSignal.timeout(5 * 60_000)]),
            )
          return Promise.reject(new Error('The selected translation engine is unavailable.'))
        }
        return translateMarkdownDocumentSegments(document.text, translateChunk, {
          signal,
          limit: PARSED_TRANSLATION_CHUNK_CHARS,
          target:
            engine === 'model'
              ? PARSED_TRANSLATION_TARGET_CHARS
              : PARSED_TRANSLATION_BROWSER_TARGET_CHARS,
          title: displayTitle,
          concurrency: engine === 'model' ? translationConcurrency : 1,
          retries: engine === 'model' ? 1 : 0,
          retryDelayMs: engine === 'model' ? 500 : 0,
          cache,
          onProgress: update.progress,
        }).finally(() => browserSession?.close())
      },
    })
  }
  return (
    <section className={css.surface} aria-labelledby={titleId}>
      <header className={css.toolbar}>
        <div className={css.heading}>
          <h2 id={titleId} className={css.title} title={displayTitle}>
            {displayTitle}
          </h2>
        </div>
        <div className={css.tools}>
          <Tooltip label={t('libraryParsedCopy')} side="bottom" delayMs={500} portal>
            <span className={tipCss.seat}>
              <IconButton
                icon={
                  copyDocument.phase === 'done' ? (
                    <IconCheckOutlineRegular size={14} />
                  ) : (
                    <IconCopyOutlineRegular size={14} />
                  )
                }
                aria-label={t(
                  copyDocument.phase === 'done' ? 'libraryParsedCopied' : 'libraryParsedCopy',
                )}
                disabled={!document}
                onClick={() => document && copyDocument.copyText(document.text)}
              />
            </span>
          </Tooltip>
          <Tooltip label={t('libraryParsedDownload')} side="bottom" delayMs={500} portal>
            <span className={tipCss.seat}>
              <IconButton
                icon={<IconDownloadOutlineRegular size={14} />}
                aria-label={t('libraryParsedDownload')}
                disabled={!document}
                onClick={() =>
                  document &&
                  downloadBlob(
                    document.text,
                    `${displayTitle.replace(/[^\p{L}\p{N}_.-]+/gu, '_')}.md`,
                    'text/markdown;charset=utf-8',
                  )
                }
              />
            </span>
          </Tooltip>
          {documentTranslationAvailable && document && (
            <ParsedActionButton
              label={
                documentTranslationStatus?.spoken ??
                t(documentTranslation ? 'parsedTranslateDocumentAgain' : 'parsedTranslateDocument')
              }
              count={documentTranslationStatus?.shown}
              icon={
                documentTranslationPending ? (
                  <StateDot state="ongoing" />
                ) : (
                  <IconGlobeOutlineRegular size={14} />
                )
              }
              disabled={documentTranslationPending}
              onClick={() => {
                setDocumentTranslationDialogTarget(
                  documentTranslation?.target ?? documentTranslationTarget,
                )
                setDocumentTranslationPickerOpen(true)
              }}
            />
          )}
          {documentTranslationStatus && (
            <span role="status" className={css.srOnly}>
              {documentTranslationStatus.spoken}
            </span>
          )}
          {documentTranslationPending && (
            <Tooltip label={t('parsedTranslationCancel')} side="bottom" delayMs={500} portal>
              <IconButton
                icon={<IconCloseOutlineRegular size={14} />}
                aria-label={t('parsedTranslationCancel')}
                onClick={cancelDocumentTranslation}
              />
            </Tooltip>
          )}
          {parseSurface.openAttachment &&
            (target.artifactId === undefined || parseSurface.openArtifact) && (
              <ParsedActionButton
                label={t('libraryParsedReparse')}
                icon={<IconSparkleRegular size={14} />}
                onClick={() => {
                  const label = document?.metadata.targetLabel || displayTitle
                  if (target.artifactId !== undefined)
                    parseSurface.openArtifact?.(target.artifactId, label)
                  else
                    parseSurface.openAttachment?.({
                      ref: target.ref,
                      title: label,
                      contentType: 'application/pdf',
                    })
                }}
              />
            )}
          <Tooltip label={t('parsedReload')} side="bottom" delayMs={500} portal>
            <span className={tipCss.seat}>
              <IconButton
                icon={<IconRefreshOutlineRegular size={14} />}
                aria-label={t('parsedReload')}
                disabled={!artifactAllowed || !sessionAllowed}
                onClick={reload}
              />
            </span>
          </Tooltip>
        </div>
      </header>
      {failure && (
        <p role="alert" className={css.banner}>
          {failure}
        </p>
      )}
      {document?.figureErrors && (
        <div role="alert" className={css.banner}>
          <ul>
            {Object.entries(document.figureErrors).map(([name, error]) => (
              <li key={name}>
                {name} · {error}
              </li>
            ))}
          </ul>
          <Button size="sm" onClick={reload}>
            {t('parsedReload')}
          </Button>
        </div>
      )}
      {insertError && (
        <p role="alert" className={css.banner}>
          {insertError}
        </p>
      )}
      {locateError && (
        <p role="alert" className={css.banner}>
          {t('parsedLocatePdfFailed')}
        </p>
      )}
      {document && documentTranslationRestoreFailed && !documentTranslation && (
        <p role="alert" className={css.banner}>
          {t('parsedTranslationRestoreFailed')}
        </p>
      )}
      {passageStatus !== undefined &&
        passageStatus !== 'parsedPassageFound' &&
        passageStatus !== 'parsedRegionFound' && (
          <p role="status" className={css.passageStatus}>
            <StateDot state="warning" />
            {t(passageStatus)}
          </p>
        )}
      {document && modelAccess && translationPreferences.invalidRoute && (
        <p role="status" className={`${css.banner} ${css.bannerWarning}`}>
          {t('readerTranslationRoutePair')}
        </p>
      )}
      {document &&
        documentTranslation &&
        documentTranslationPersisted !== undefined &&
        documentTranslationPersisted !== 'saved' && (
          <p role="status" className={css.progress}>
            {t(
              documentTranslationPersisted === 'too-large'
                ? 'parsedTranslationTooLarge'
                : documentTranslationPersisted === 'quota'
                  ? 'parsedTranslationStorageFull'
                  : 'parsedTranslationStorageUnavailable',
            )}
          </p>
        )}
      {document &&
        excerpt &&
        !excerpt.signal.aborted &&
        excerpt.artifactId === document.metadata.artifactId && (
          <ReaderTranslationPreferencesContext.Provider value={translationPreferences}>
            <ParsedDocumentExcerpt
              key={`${excerpt.kind}:${translate ? 'model' : 'browser'}:${excerpt.textRange?.start}:${excerpt.textRange?.end}:${excerpt.text.length}`}
              excerpt={excerpt}
              title={excerpt.kind === 'capture' ? excerptTitle : displayTitle}
              sessionId={props.sessionId}
              fingerprint={document.metadata.fingerprint}
              attachmentRef={document.metadata.sourceRef}
              language={props.locale.getSnapshot().active}
              inputActions={inputActions}
              translate={translate}
              notify={notify}
              onClose={() => setExcerpt(undefined)}
            />
          </ReaderTranslationPreferencesContext.Provider>
        )}
      {preparing && (
        <p role="status" className={css.progress}>
          <TextShimmer active>
            {progress
              ? t('parsedPreparing', {
                  pages: progress.pages,
                  totalPages: progress.totalPages,
                  images: progress.images,
                  totalImages: progress.totalImages,
                })
              : t('libraryParsedLoading')}
          </TextShimmer>
        </p>
      )}
      {document && documentTranslation && (
        <div className={css.viewBar}>
          <SegmentedControl
            id={viewModeId}
            value={documentView}
            label={t('parsedTranslationView')}
            options={PARSED_VIEW_MODES.map((mode) => ({
              value: mode,
              label: t(
                mode === 'original'
                  ? 'parsedViewOriginal'
                  : mode === 'translation'
                    ? 'parsedViewTranslation'
                    : mode === 'split'
                      ? 'parsedViewSplit'
                      : 'parsedViewStacked',
              ),
            }))}
            onChange={changeDocumentView}
            className={css.viewModes}
          />
        </div>
      )}
      <div className={css.body} ref={documentRef}>
        {document && documentTranslation ? (
          PARSED_VIEW_MODES.map((mode) => (
            <div
              key={mode}
              id={`${viewModeId}-${mode}-panel`}
              role="tabpanel"
              aria-labelledby={`${viewModeId}-${mode}`}
              hidden={mode !== documentView}
            >
              {mode === documentView &&
                (mode === 'original' ? (
                  <div
                    className={css.documentPane}
                    ref={documentView === 'original' ? markdownRef : undefined}
                  >
                    <ParsedMarkdown document={document} labels={labels} />
                  </div>
                ) : mode === 'translation' ? (
                  <div
                    className={css.documentPane}
                    ref={translationRef}
                    data-parsed-text-lane="translation"
                  >
                    <ParsedMarkdown
                      document={document}
                      text={documentTranslation.text}
                      labels={labels}
                    />
                  </div>
                ) : mode === 'stacked' ? (
                  <div className={css.stackedCompare}>
                    <section className={css.stackedPane} data-stacked-pane="source">
                      <p className={css.compareLabel}>{t('parsedViewOriginal')}</p>
                      <div
                        data-stacked-scroll="source"
                        className={css.stackedScroll}
                        ref={stackedSourceScroll}
                        onScroll={(event) =>
                          syncStackedScroll(event.currentTarget, stackedTranslationScroll.current)
                        }
                      >
                        <div
                          className={css.documentPane}
                          ref={documentView === 'stacked' ? markdownRef : undefined}
                        >
                          <ParsedMarkdown document={document} labels={labels} />
                        </div>
                      </div>
                    </section>
                    <section className={css.stackedPane} data-stacked-pane="translation">
                      <p className={css.compareLabel}>{t('parsedViewTranslation')}</p>
                      <div
                        data-stacked-scroll="translation"
                        className={css.stackedScroll}
                        ref={stackedTranslationScroll}
                        onScroll={(event) =>
                          syncStackedScroll(event.currentTarget, stackedSourceScroll.current)
                        }
                      >
                        <div className={css.documentPane} data-parsed-text-lane="translation">
                          <ParsedMarkdown
                            document={document}
                            text={documentTranslation.text}
                            labels={labels}
                          />
                        </div>
                      </div>
                    </section>
                  </div>
                ) : documentTranslation.segments !== undefined &&
                  documentTranslation.segments.length > 0 ? (
                  <div className={css.compareRows} data-layout={mode}>
                    {mode === 'split' && (
                      <div className={css.compareHeader}>
                        <span>{t('parsedViewOriginal')}</span>
                        <span>{t('parsedViewTranslation')}</span>
                      </div>
                    )}
                    {documentTranslation.segments.map((segment, index) => {
                      const segmentKey = JSON.stringify([segment.source, segment.translated])
                      return (
                        <div
                          className={css.compareRow}
                          data-layout={mode}
                          data-parsed-compare-row="true"
                          data-parsed-segment-key={segmentKey}
                          key={segmentKey}
                        >
                          <div className={css.comparePane}>
                            <div
                              className={css.documentPane}
                              data-parsed-text-lane="source"
                              data-parsed-segment={index}
                            >
                              <ParsedMarkdown
                                document={document}
                                text={segment.source}
                                labels={labels}
                              />
                            </div>
                          </div>
                          <div className={css.comparePane}>
                            <div
                              className={css.documentPane}
                              data-parsed-text-lane="translation"
                              data-parsed-segment={index}
                            >
                              <ParsedMarkdown
                                document={document}
                                text={segment.translated}
                                labels={labels}
                              />
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <div className={css.compareGrid} data-layout={mode}>
                    <div className={css.comparePane}>
                      <p className={css.compareLabel}>{t('parsedViewOriginal')}</p>
                      <div
                        className={css.documentPane}
                        ref={documentView === 'split' ? markdownRef : undefined}
                      >
                        <ParsedMarkdown document={document} labels={labels} />
                      </div>
                    </div>
                    <div className={css.comparePane}>
                      <p className={css.compareLabel}>{t('parsedViewTranslation')}</p>
                      <div className={css.documentPane} data-parsed-text-lane="translation">
                        <ParsedMarkdown
                          document={document}
                          text={documentTranslation.text}
                          labels={labels}
                        />
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          ))
        ) : document ? (
          <div className={css.documentPane} ref={markdownRef}>
            <ParsedMarkdown document={document} labels={labels} />
          </div>
        ) : null}
        {!document && resource.status === 'none' && (
          <p className={css.status}>{t('parsedUnavailable')}</p>
        )}
      </div>
      {document && (
        <footer className={css.footer}>
          <div className={css.footerActions} />
          <span className={css.footerMeta}>
            {t('libraryParsedChars', {
              loaded: document.text.length,
              total: document.text.length,
            })}
          </span>
        </footer>
      )}
      <Modal
        open={documentTranslationPickerOpen}
        onClose={() => setDocumentTranslationPickerOpen(false)}
        title={t(documentTranslation ? 'parsedTranslateDocumentAgain' : 'parsedTranslateDocument')}
        closeLabel={t('cancel')}
        className={css.translationPicker}
        contentClassName={css.translationPickerContent}
      >
        <p className={css.translationPickerIntro}>{t('parsedTranslationChoose')}</p>
        <div className={css.translationTargetRow}>
          <label className={css.translationTargetField}>
            <span>{t('parsedTranslationTargetLabel')}</span>
            <select
              className={css.translationTargetSelect}
              value={documentTranslationRunTarget}
              onChange={(event) => {
                const target = ZOTERO_READER_TRANSLATION_LANGUAGES.find(
                  (code) => code === event.target.value,
                )
                if (target !== undefined) setDocumentTranslationDialogTarget(target)
              }}
            >
              {ZOTERO_READER_TRANSLATION_LANGUAGES.map((code) => (
                <option key={code} value={code}>
                  {new Intl.DisplayNames([navigator.language], { type: 'language' }).of(code) ??
                    code}
                </option>
              ))}
            </select>
          </label>
          <span className={css.translationInputHint}>{t('parsedTranslationInput')}</span>
        </div>
        <ul className={css.translationOptions}>
          {(preferredDocumentEngine === 'model'
            ? (['model', 'browser'] as const)
            : (['browser', 'model'] as const)
          ).map((engine) => {
            const available = engine === 'model' ? Boolean(translate) : Boolean(browserTranslator)
            if (!available) return null
            const title = t(
              engine === 'model' ? 'parsedTranslationModel' : 'parsedTranslationBrowser',
            )
            const description = t(
              engine === 'model'
                ? 'parsedTranslationModelDescription'
                : 'parsedTranslationBrowserDescription',
            )
            const descriptionId = `${selectionOwner}-translation-${engine}`
            return (
              <li key={engine} className={css.translationOptionRow}>
                <ContentButton
                  variant="outline"
                  className={css.translationOption}
                  aria-describedby={descriptionId}
                  onClick={() => translateDocument(engine, documentTranslationRunTarget)}
                >
                  <span className={css.translationOptionIcon}>
                    {engine === 'model' ? (
                      <IconSparkleRegular size={16} />
                    ) : (
                      <IconGlobeOutlineRegular size={16} />
                    )}
                  </span>
                  <span className={css.translationOptionBody}>
                    <span className={css.translationOptionTitle}>{title}</span>
                    <span id={descriptionId} className={css.translationOptionDescription}>
                      {description}
                    </span>
                  </span>
                </ContentButton>
              </li>
            )
          })}
        </ul>
      </Modal>
      {parseSurface.dialog}
    </section>
  )
}

const ParsedMarkdown = memo(function ParsedMarkdown({
  document,
  text = document.text,
  labels,
}: {
  document: PreparedParsedDocument
  text?: string
  labels: import('@deepseek-ai/dsh-client-ui-primitives/client').MarkdownLabels
}) {
  const display = useMemo(() => parsedDisplayMarkdown(text), [text])
  const pathImages = useMemo(
    () => ({
      resolve: (value: string) => {
        const name = artifactImageName(value)
        return name === undefined ? undefined : document.images[name]
      },
    }),
    [document],
  )
  return <MarkdownText text={display} labels={labels} pathImages={pathImages} />
})
