/**
 * The Zotero action in the host conversation text context menu.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PropsLocale, PropsRuntime, InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import { resolveWorkingDirectory } from '@deepseek-ai/dsh-util-workspace-path'
import { Button, Menu, type MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { passageKey } from '../../sources/evidence-locate.js'
import type {
  ZoteroLocatePassageCandidateView as EvidenceCandidate,
  ZoteroLocatePassageRequestView,
  ZoteroLocatePassageResultView,
} from '../../contract.js'
import type { PdfEvidenceTarget } from '../../contract.ts'

export const targetOf = (candidate: EvidenceCandidate): PdfEvidenceTarget | undefined =>
  candidate.position ??
  (candidate.matchedField === 'comment'
    ? undefined
    : { sourceType: 'selection', quote: candidate.text })

export interface ChatEvidenceFace {
  locatePassage(
    request: ZoteroLocatePassageRequestView,
    signal: AbortSignal,
  ): Promise<RemoteResult<ZoteroLocatePassageResultView>>
  openEvidence(
    sessionId: SessionId,
    cwd: string | undefined,
    candidate: EvidenceCandidate,
    signal: AbortSignal,
    canReadUrlPdf: boolean,
  ): Promise<void>
  notify(text: string): void
}

type Props = PropsRuntime<'conversation.chat.text-interaction'> &
  PropsLocale<'zotero'> &
  InjectFace<ChatEvidenceFace>

export function ChatEvidenceActions({
  readText,
  dismiss,
  clearSelection,
  sessionId,
  useAccess,
  useRemoteAccess,
  useProjection,
  useSession,
  locatePassage,
  openEvidence,
  notify,
  t,
}: Props): ReactNode {
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [candidates, setCandidates] = useState<readonly EvidenceCandidate[]>([])
  const request = useRef<AbortController>(null)
  const canLocate = useAccess('zotero/locatePassage')
  const canSearchLibrary = useRemoteAccess('zotero/locatePassage')
  const canResolve = useRemoteAccess('zotero/resolveAttachment')
  const canReadUrlPdf = useRemoteAccess('zotero/readUrlPdf')
  const canReleaseUrlPdf = useRemoteAccess('zotero/releaseUrlPdf')
  const canBrowse = useRemoteAccess('zotero/browse')
  const canReadItem = useRemoteAccess('zotero/item')
  const canReadBytes = useAccess('workspaceFiles/readBytes')
  const canReadNote = useAccess('zotero/readerNote')
  const canReadArtifact = useAccess('zotero/documentArtifact')
  const cwd = resolveWorkingDirectory(
    useProjection('workingDirectory'),
    useSession((snapshot) => snapshot.cwd),
  )
  useEffect(() => {
    setBusy(false)
    setOpen(false)
    setCandidates([])
    return () => request.current?.abort()
  }, [
    sessionId,
    canLocate,
    canSearchLibrary,
    canResolve,
    canReadUrlPdf,
    canReleaseUrlPdf,
    canBrowse,
    canReadItem,
    canReadBytes,
    canReadNote,
    canReadArtifact,
  ])

  if (!canLocate) return null

  const canOpen = (candidate: EvidenceCandidate): boolean => {
    switch (candidate.source) {
      case 'parsed':
        return canReadArtifact
      case 'note':
        return canReadNote
      case 'abstract':
        return canBrowse && canReadItem
      default:
        return candidate.attachmentRef !== undefined && canResolve && canReadBytes
    }
  }

  const run = async (operation: (signal: AbortSignal) => Promise<void>): Promise<void> => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    try {
      await operation(controller.signal)
    } catch {
      if (!controller.signal.aborted) notify(t('chatEvidenceLookupFailed'))
    } finally {
      if (!controller.signal.aborted && request.current === controller) {
        request.current = null
        setBusy(false)
      }
    }
  }

  const locate = (scope: ZoteroLocatePassageRequestView['scope']): Promise<void> =>
    run(async (signal) => {
      setOpen(false)
      setCandidates([])
      const text = readText()?.trim()
      if (text === undefined || text.length < 12 || text.length > 2_000) {
        notify(t('chatEvidenceLength'))
        return
      }
      const result = await locatePassage({ sessionId, scope, text, limit: 5 }, signal)
      signal.throwIfAborted()
      if (!result.ok) throw result.error
      setCandidates(result.value.candidates)
      setOpen(result.value.candidates.length > 0)
      if (result.value.candidates.length === 0) notify(t('chatEvidenceNoMatch'))
    })

  const items: MenuEntry[] = candidates.map((candidate) => ({
    id: passageKey(candidate),
    label: [
      candidate.title || candidate.ref,
      candidate.pageLabel,
      candidate.source === 'parsed' ? t('chatEvidenceArchived') : undefined,
      candidate.matchedField === 'comment' ? t('chatEvidenceComment') : undefined,
      candidate.text,
    ]
      .filter(Boolean)
      .join(' · '),
    disabled: !canOpen(candidate),
  }))

  return (
    <>
      <Menu
        open={open}
        align="start"
        autoFocus
        aria-label={t('chatEvidenceTitle')}
        onClose={() => setOpen(false)}
        onSelect={(id) => {
          if (request.current !== null) return
          const candidate = candidates.find((entry) => passageKey(entry) === id)
          if (candidate === undefined || !canOpen(candidate)) return
          void run(async (signal) => {
            await openEvidence(sessionId, cwd, candidate, signal, canReadUrlPdf && canReleaseUrlPdf)
            signal.throwIfAborted()
            clearSelection()
            dismiss()
          })
        }}
        items={items}
        anchor={
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void locate('session')}>
            {t('chatEvidenceTitle')}
          </Button>
        }
      />
      {canSearchLibrary && (
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void locate('library')}>
          {t('chatEvidenceLibrary')}
        </Button>
      )}
    </>
  )
}
