/**
 * Dedicated settings page for the `dsh-zotero#reader` row in the Plugins
 * manager, rendered in the plugins.row.config slot.
 *
 * `view === 'summary'` returns the row's one-line description. `view === 'page'`
 * renders the full Reader form inside the SettingsForm chrome.
 * @module dsh-zotero/client/ReaderSettingsSection
 */

import { useMemo, type ReactNode } from 'react'
import { SettingsForm } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { ReaderSettingsForm } from './ReaderSettingsForm.tsx'
import type { ReaderCardFace } from './reader-settings-controller.ts'
import { formLabels } from './ZoteroSettingsSection.tsx'
import css from './ZoteroSettingsSection.module.css'

export type ReaderSettingsSectionProps = PropsRuntime<'plugins.row.config'> &
  PropsLocale<'zotero'> &
  InjectFace<ReaderCardFace>

export function ReaderSettingsSection(props: ReaderSettingsSectionProps): ReactNode {
  const { t, view } = props
  const state = props.useReaderCard((snapshot) => snapshot)
  const labels = useMemo(() => formLabels(t), [t])

  if (view === 'summary') return t('tabReaderDesc')

  return (
    <div className={css.page} data-reader-config-page>
      <SettingsForm labels={labels} state={state} onSave={props.save} onDiscard={props.discard}>
        <ReaderSettingsForm t={t} state={state} actions={props} />
      </SettingsForm>
    </div>
  )
}
