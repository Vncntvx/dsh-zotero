import { useState } from 'react'
import { Button, IconRefreshOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type {
  ZoteroLibraryRestoreRequestView,
  ZoteroLibraryWriteResultView,
} from '../../../contract.ts'
import noticeCss from '../notice.module.css'

function writeResultDetails(
  t: TranslateNS<'zotero'>,
  result: ZoteroLibraryWriteResultView,
  targetRef?: string,
): string {
  if (result.kind === 'applied') return result.message
  const identity = t('libraryWriteReceiptSummary', {
    operation: result.operation ?? 'unknown',
    target: targetRef ?? result.ref ?? '—',
    ref: result.ref ?? '—',
    key: result.key ?? '—',
    serverId: result.serverId ?? '—',
  })
  const items = (result.items ?? []).map(
    (item) => `${item.status}: ${item.ref}${item.message ? ` (${item.message})` : ''}`,
  )
  return [result.message, identity, ...items].join('\n')
}

export function LibraryRestoreAction({
  t,
  ref,
  restore,
  refresh,
  awaitingReadback,
  report,
}: {
  readonly t: TranslateNS<'zotero'>
  readonly ref: string
  readonly restore: (
    request: ZoteroLibraryRestoreRequestView,
  ) => Promise<RemoteResult<ZoteroLibraryWriteResultView>>
  readonly refresh: () => void
  readonly awaitingReadback?: boolean
  readonly report: (notice: { kind: 'status' | 'alert'; text: string }) => void
}) {
  const [saving, setSaving] = useState(false)
  const [receipt, setReceipt] = useState<string>()
  const submit = async () => {
    if (saving || awaitingReadback || receipt !== undefined) return
    setSaving(true)
    try {
      const result = await restore({ ref })
      if (!result.ok) report({ kind: 'alert', text: result.error.message })
      else {
        if (result.value.kind === 'committed-unverified' || result.value.kind === 'partial')
          setReceipt(writeResultDetails(t, result.value, ref))
        report({
          kind:
            result.value.kind === 'failed' || result.value.kind === 'committed-unverified'
              ? 'alert'
              : 'status',
          text: result.value.message,
        })
        if (['restored', 'committed-unverified', 'partial'].includes(result.value.kind)) refresh()
      }
    } catch (error) {
      report({ kind: 'alert', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        icon={<IconRefreshOutlineRegular size={14} />}
        disabled={saving || awaitingReadback || receipt !== undefined}
        onClick={() => void submit()}
      >
        {t('libraryRestoreItem')}
      </Button>
      {receipt && (
        <div className={`${noticeCss.notice} ${noticeCss.noticeError}`} role="alert">
          <p>{receipt}</p>
          <Button variant="outline" size="sm" onClick={() => setReceipt(undefined)}>
            {t('libraryWriteManuallyResolved')}
          </Button>
        </div>
      )}
    </>
  )
}
