import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import { writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ContextMenus, MenuAction } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { ZOTERO_READER_TRANSLATION_SOURCE_CHARS } from '../../constants.ts'
import { browserTranslationProvider } from './browser-translation.ts'
import { excerptPrefix } from './pdf-excerpt.ts'
import { excerptRegion } from './excerpt-region.ts'
import { ReaderExcerptCapture } from './ReaderExcerptCapture.tsx'
import { ReaderTranslation, type ReaderTranslationResult } from './ReaderTranslation.tsx'

export interface ReaderTextSelection {
  readonly text: string
  readonly start: number
  readonly truncated: boolean
}

interface Props extends PropsLocale<'zoteroReader'> {
  readonly body: RefObject<HTMLDivElement | null>
  readonly title: string
  readonly tabSignal: AbortSignal
  readonly translate?: Parameters<typeof ReaderTranslation>[0]['modelTranslation']
  readonly onQuote?: (
    selection: ReaderTextSelection,
    result?: ReaderTranslationResult,
    screenshot?: boolean,
  ) => boolean
  readonly contextMenus?: ContextMenus
}

export function ReaderExcerptActions({
  t,
  body,
  title,
  tabSignal,
  translate,
  onQuote,
  contextMenus,
}: Props) {
  const [translating, setTranslating] = useState<ReaderTextSelection>()
  const [capturing, setCapturing] = useState<{
    selection: ReaderTextSelection
    region?: ReturnType<typeof excerptRegion>
  }>()
  const [notice, setNotice] = useState<
    'copied' | 'copyFailed' | 'quoteInsertFailed' | 'quoteBatchAdded'
  >()
  const cache = useRef(new Map<string, string>())
  const selectionMenuOwner = useId()
  const selections = useRef(new WeakMap<object, { selected: ReaderTextSelection; range: Range }>())
  const selectionMenu = useRef<(target: object) => readonly MenuAction[]>(() => [])

  const quote: Props['onQuote'] =
    onQuote &&
    ((selection, result, screenshot) => {
      const added = onQuote(selection, result, screenshot)
      if (!tabSignal.aborted) setNotice(added ? 'quoteBatchAdded' : 'quoteInsertFailed')
      return added
    })

  const copy = async (selection: ReaderTextSelection) => {
    try {
      const copied = await writeClipboard(selection.text)
      if (!tabSignal.aborted) setNotice(copied ? 'copied' : 'copyFailed')
    } catch {
      if (!tabSignal.aborted) setNotice('copyFailed')
    }
  }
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
        run: () => void copy(selected),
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
    const root = body.current
    if (!contextMenus || !root) return
    const owner = root.ownerDocument
    const open = (event: MouseEvent | KeyboardEvent) => {
      if (event.defaultPrevented || tabSignal.aborted || root.closest('[hidden]')) return
      const pointer = event instanceof MouseEvent && (event.clientX !== 0 || event.clientY !== 0)
      if (pointer && !event.composedPath().includes(root)) return
      if (
        event instanceof KeyboardEvent &&
        event.key !== 'ContextMenu' &&
        !(event.shiftKey && event.key === 'F10')
      )
        return
      const selection = owner.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed) return
      const range = selection.getRangeAt(0)
      if (!root.contains(range.commonAncestorContainer)) return
      const raw = range.toString()
      if (!raw.trim()) return
      const text = excerptPrefix(raw, ZOTERO_READER_TRANSLATION_SOURCE_CHARS)
      const prefix = range.cloneRange()
      prefix.selectNodeContents(root)
      prefix.setEnd(range.startContainer, range.startOffset)
      const value = { owner: selectionMenuOwner, text }
      selections.current.set(value, {
        selected: { text, start: prefix.toString().length, truncated: raw.length > text.length },
        range: range.cloneRange(),
      })
      const anchor = range.getBoundingClientRect?.() ?? root.getBoundingClientRect()
      event.preventDefault()
      setNotice(undefined)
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
  }, [body, contextMenus, selectionMenuOwner, tabSignal])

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
          modelTranslation={translate}
          onQuote={quote && ((result) => quote(translating, result))}
          onClose={() => setTranslating(undefined)}
        />
      )}
      {notice && <p role="status">{t(notice)}</p>}
    </>
  )
}
