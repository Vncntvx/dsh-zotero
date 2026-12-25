/**
 * The write-grant revocation row of the settings page: one action, one
 * explicit acknowledgement, and a live "is a grant stored" fact from the
 * status probe. Revocation deletes the plugin's credential record and clears
 * the in-memory key; Zotero's own copy of an Always-Allow key is untouched,
 * so the copy says the next write asks again rather than claiming a Zotero
 * change.
 */

import { userFacingErrorText } from '../error-text.ts'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import { useState, type ReactNode } from 'react'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import { Button, RiskConfirmation } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ZoteroStatusView, ZoteroWriteGrantRevokeView } from '../../contract.ts'
import { useZoteroProbe } from './useZoteroProbe.ts'
import css from '../fields.module.css'

/** What the row needs: locale copy and the two remote calls. */
interface WriteGrantActionProps {
  readonly t: TranslateNS<'zotero'>
  readonly probe: () => Promise<RemoteResult<ZoteroStatusView>>
  readonly revoke: () => Promise<RemoteResult<ZoteroWriteGrantRevokeView>>
}

/**
 * Render the revoke action while a stored grant exists.
 *
 * A grant outlives the write surface: turning writes off leaves the credential
 * record in place, so the row keys on the grant alone. Keying on `enabled` as
 * well left a stored key with no way to delete it from the plugin.
 * @param props - copy and the probe/revoke calls.
 * @returns the row, or null when no grant is stored.
 */
export function WriteGrantAction({ t, probe, revoke }: WriteGrantActionProps): ReactNode {
  const { state, runProbe } = useZoteroProbe(probe, { initialAutoRun: true })
  const [confirming, setConfirming] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const write = state.data?.write
  if (write?.authorized !== true) return null

  const confirm = async (): Promise<void> => {
    setBusy(true)
    setError(undefined)
    try {
      const result = await revoke()
      if (!result.ok) {
        setError(userFacingErrorText(result.error, t))
        return
      }
      setConfirming(false)
      setAcknowledged(false)
      await runProbe()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={css.field}>
      <div className={css.toggleRow}>
        <Button variant="outline" disabled={busy} onClick={() => setConfirming(true)}>
          {t('writeGrantRevoke')}
        </Button>
      </div>
      <p className={css.hint}>{t('writeGrantRevokeHint')}</p>
      {error !== undefined && <p className={css.hint}>{error}</p>}
      <RiskConfirmation
        open={confirming}
        title={t('writeGrantRevoke')}
        description={t('writeGrantRevokeConfirmHint')}
        acknowledgeLabel={t('writeGrantRevokeAcknowledge')}
        cancelLabel={t('writeRiskCancel')}
        closeLabel={t('writeRiskClose')}
        confirmLabel={t('writeGrantRevokeConfirm')}
        acknowledged={acknowledged}
        disabled={busy}
        onAcknowledgedChange={setAcknowledged}
        onCancel={() => {
          setConfirming(false)
          setAcknowledged(false)
        }}
        onConfirm={() => {
          void confirm()
        }}
      />
    </div>
  )
}
