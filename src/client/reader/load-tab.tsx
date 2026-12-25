import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ReaderTab } from './ReaderTab.tsx'
import type { loadReaderTab } from './load-chunks.ts'
import type { ReaderTurnCitations } from './ReaderTurnCitations.tsx'
import { turnCitations } from './historical-citations.ts'
import { useLazyModule } from '../components/useLazyModule.ts'

/** Restored tabs can mount without going through the attachment opener. */
export function ReaderTabLoader({
  loadUi,
  shellText,
  ...props
}: Parameters<typeof ReaderTab>[0] & {
  loadUi: () => Promise<Awaited<ReturnType<typeof loadReaderTab>>> | undefined
  shellText: TranslateNS<'zoteroReaderShell'>
}) {
  const { module: ui, failed } = useLazyModule(loadUi, 'ReaderTab')
  return ui ? (
    <ui.ReaderTab {...props} />
  ) : (
    <p role={failed ? 'alert' : 'status'}>{shellText(failed ? 'unavailable' : 'loading')}</p>
  )
}

export function ReaderTurnCitationLoader({
  loadUi,
  ...props
}: Parameters<typeof ReaderTurnCitations>[0] & {
  readonly loadUi: () => Promise<Awaited<ReturnType<typeof loadReaderTab>>> | undefined
}) {
  const hasCitations = props.useChat(
    (snapshot) => turnCitations(snapshot, props.turn.turn, props.citationCache).length > 0,
  )
  const { module: ui } = useLazyModule(loadUi, 'ReaderTurnCitations', hasCitations)
  return hasCitations && ui ? <ui.ReaderTurnCitations {...props} /> : null
}
