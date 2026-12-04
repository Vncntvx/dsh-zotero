import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import type { ContextMenus, MenuAction } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { ZOTERO_READER_TRANSLATION_SOURCE_CHARS } from '../../constants.ts'
import { browserTranslationProvider } from './browser-translation.ts'
import { excerptPrefix } from './pdf-excerpt.ts'
import { excerptRegion } from './excerpt-region.ts'
import { renderedOffset } from './rendered-range.ts'
import { documentSelectionRange } from './selection-range.ts'
import { useCopyFeedback } from '../components/useCopyFeedback.ts'
import { ReaderExcerptCapture } from './ReaderExcerptCapture.tsx'
import { ReaderTranslation, type ReaderTranslationResult } from './ReaderTranslation.tsx'

export interface ReaderTextSelection {
  readonly text: string
  readonly start: number
  readonly truncated: boolean
}

interface Props extends PropsLocale<'zoteroReader'> {
  readonly body: RefObject<HTMLDivElement | null>
  readonly shadowRoot?: ShadowRoot
  readonly title: string
  readonly tabSignal: AbortSignal
  readonly translate?: Parameters<typeof ReaderTranslation>[0]['modelTranslation']
  readonly onQuote?: (
    selection: ReaderTextSelection,
    result?: ReaderTranslationResult,
    screenshot?: boolean,
  ) => boolean
  readonly contextMenus?: ContextMenus
  /** Transient host notice for settled operations. */
  readonly notify?: (text: string, tone?: 'success') => void
}

export function ReaderExcerptActions({
  t,
  body,
  shadowRoot,
  title,
  tabSignal,
  translate,
  onQuote,
  contextMenus,
  notify,
}: Props) {
  const [translating, setTranslating] = useState<ReaderTextSelection>()
  const [capturing, setCapturing] = useState<{
    selection: ReaderTextSelection
    region?: ReturnType<typeof excerptRegion>
  }>()
  const copyFeedback = useCopyFeedback()
  const cache = useRef(new Map<string, string>())
  const selectionMenuOwner = useId()
  const selections = useRef(new WeakMap<object, { selected: ReaderTextSelection; range: Range }>())
  const selectionMenu = useRef<(target: object) => readonly MenuAction[]>(() => [])

  const quote: Props['onQuote'] =
    onQuote &&
    ((selection, result, screenshot) => {
      const added = onQuote(selection, result, screenshot)
      if (!tabSignal.aborted)
        notify?.(t(added ? 'quoteBatchAdded' : 'quoteInsertFailed'), added ? 'success' : undefined)
      return added
    })

  useEffect(() => {
    if (tabSignal.aborted) return
    if (copyFeedback.phase === 'done') notify?.(t('copied'), 'success')
    if (copyFeedback.phase === 'rejected' || copyFeedback.phase === 'error')
      notify?.(t('copyFailed'))
  }, [copyFeedback.phase, notify, tabSignal, t])
  const captureExcerpt = (selection: ReaderTextSelection, range: Range) => {
    const region =
      body.current && !selection.truncated ? excerptRegion(body.current, range) : undefined
    setCapturing({ selection, region })
  }
  const canTranslate = Boolean(translate || browserTranslationProvider())
  selectionMenu.current = (target) => {
    const snapshot = selections.current.get(target)
    if (!snapshot || tabSignal.aborted) return []
    const { selected, range } = snapshot
    return [
      ...(selected.truncated
        ? [{ id: 'truncated', label: t('quoteBatchTruncated'), disabled: true }]
        : []),
      {
        id: 'copy',
        label: t('copy'),
        icon: { key: 'zotero.selection.copy' },
        run: () => copyFeedback.copyText(selected.text),
      },
      ...(quote
        ? [
            {
              id: 'quote',
              label: t('quote'),
              icon: { key: 'zotero.item.addToChat' },
              run: () => void quote(selected),
            },
          ]
        : []),
      {
        id: 'capture',
        label: t('documentCapture'),
        icon: { key: 'zotero.selection.capture' },
        run: () => captureExcerpt(selected, range),
      },
      ...(canTranslate
        ? [
            {
              id: 'translate',
              label: t('translation'),
              icon: { key: 'zotero.selection.translate' },
              separatorBefore: true,
              run: () => setTranslating(selected),
            },
          ]
        : []),
    ]
  }
  useEffect(() => {
    if (!contextMenus) return
    return contextMenus.register({
      target: 'zoteroSelection',
      id: `zotero.reader.text.${selectionMenuOwner}`,
      order: 80,
      resolve: (target) =>
        target.owner === selectionMenuOwner ? selectionMenu.current(target) : [],
    })
  }, [contextMenus, selectionMenuOwner])
  useEffect(() => {
    if (!contextMenus) return
    const owner = body.current?.ownerDocument ?? document
    const open = (event: MouseEvent | KeyboardEvent) => {
      const root = body.current
      if (
        !root ||
        event.defaultPrevented ||
        tabSignal.aborted ||
        root.closest('[hidden]') ||
        shadowRoot?.host.closest('[hidden]')
      )
        return
      const pointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0)
      if (
        pointer &&
        !(event.target instanceof Node && root.contains(event.target)) &&
        !event.composedPath().includes(root)
      )
        return
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
        const focused = shadowRoot?.activeElement ?? owner.activeElement
        if (!focused || (!root.contains(focused) && focused !== shadowRoot?.host)) return
      }
      const range = documentSelectionRange(root, shadowRoot)
      if (!range) return
      const raw = range.toString()
      if (!raw.trim()) return
      const text = excerptPrefix(raw, ZOTERO_READER_TRANSLATION_SOURCE_CHARS)
      const start = renderedOffset(root, range.startContainer, range.startOffset)
      if (start === undefined) return
      const value = { owner: selectionMenuOwner, text }
      selections.current.set(value, {
        selected: { text, start, truncated: raw.length > text.length },
        range: range.cloneRange(),
      })
      const anchor = range.getBoundingClientRect?.() ?? root.getBoundingClientRect()
      event.preventDefault()
      contextMenus.open(
        { kind: 'zoteroSelection', value },
        pointer ? { x: event.clientX, y: event.clientY } : { x: anchor.right, y: anchor.bottom },
      )
    }
    owner.addEventListener('contextmenu', open)
    owner.addEventListener('keydown', open)
    return () => {
      owner.removeEventListener('contextmenu', open)
      owner.removeEventListener('keydown', open)
    }
  }, [body, contextMenus, selectionMenuOwner, shadowRoot, tabSignal])

  return (
    <>
      {capturing && (
        <ReaderExcerptCapture
          t={t}
          title={title}
          text={
            capturing.selection.truncated
              ? `${capturing.selection.text}\n\n${t('quoteBatchTruncated')}`
              : capturing.selection.text
          }
          region={capturing.region}
          tabSignal={tabSignal}
          notify={notify}
          onQuote={quote && (() => quote(capturing.selection, undefined, true))}
          onClose={() => setCapturing(undefined)}
        />
      )}
      {translating && (
        <ReaderTranslation
          t={t}
          text={translating.text}
          tabSignal={tabSignal}
          cache={cache.current}
          notify={notify}
          modelTranslation={translate}
          onQuote={quote && ((result) => quote(translating, result))}
          onClose={() => setTranslating(undefined)}
        />
      )}
    </>
  )
}
