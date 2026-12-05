/** Visible settings for Reader history and attachment-scoped reading state. */
import { useEffect, type ReactNode } from 'react'
import { Button, SettingsValueField } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ZoteroLocaleKey } from './locales.ts'
import { BooleanField } from './fields.tsx'
import type { ReaderCardFace, ReaderCardState } from './reader-settings-controller.ts'
import { ZOTERO_READER_TRANSLATION_LANGUAGES } from '../constants.ts'
import { ChoiceField } from './fields.tsx'
import css from './ZoteroSettingsForm.module.css'

interface ReaderSettingsFormProps {
  readonly t: (key: ZoteroLocaleKey) => string
  readonly state: ReaderCardState
  readonly active?: boolean
  readonly actions: Pick<
    ReaderCardFace,
    'edit' | 'resetField' | 'selectTranslationModel' | 'refreshTranslationModels'
  >
}

export function ReaderSettingsForm({
  t,
  state,
  actions,
  active = true,
}: ReaderSettingsFormProps): ReactNode {
  const { refreshTranslationModels } = actions
  useEffect(() => {
    if (active && state.available) refreshTranslationModels()
  }, [active, state.available, refreshTranslationModels])
  const disabled = !state.writable || state.saving
  const languages = new Intl.DisplayNames([navigator.language], { type: 'language' })
  const translationOptions = [
    { value: 'auto', label: t('readerTranslationTargetAuto') },
    ...ZOTERO_READER_TRANSLATION_LANGUAGES.map((value) => ({
      value,
      label: languages.of(value) ?? value,
    })),
  ]
  const engineOptions = [
    { value: 'browser', label: t('readerTranslationEngineBrowser') },
    { value: 'model', label: t('readerTranslationEngineModel') },
  ]
  const modelOptions = [
    { value: '', label: t('readerTranslationModelFollowSession') },
    ...state.translationModels.map((candidate) => ({
      value: candidate.key,
      label: candidate.available
        ? candidate.label
        : `${candidate.label} (${t('readerTranslationModelUnavailable')})`,
    })),
  ]
  const modelHint =
    state.translationModelsStatus === 'loading'
      ? t('readerTranslationModelLoading')
      : state.translationModelsStatus === 'error'
        ? t('readerTranslationModelLoadFailed')
        : t('readerTranslationModelHint')
  return (
    <section className={css.group} aria-label={t('groupReaderPreferences')}>
      <div className={css.groupHeader}>
        <h3 className={css.groupHeading}>{t('groupReaderPreferences')}</h3>
        <p className={css.groupNote}>{t('groupReaderPreferencesDesc')}</p>
      </div>
      <div className={css.fields}>
        <SettingsValueField
          id="reader-settings-history-limit"
          label={t('readerHistoryLimit')}
          hint={t('readerHistoryLimitHint')}
          text={state.historyLimit.text}
          overridden={state.historyLimit.overridden}
          invalid={state.historyLimit.invalid}
          overriddenLabel={t('overridden')}
          resetLabel={t('reset')}
          invalidLabel={t('invalidNumber')}
          numeric
          disabled={disabled}
          onEdit={(text) => actions.edit('historyLimit', text)}
          onReset={() => actions.resetField('historyLimit')}
        />
        <BooleanField
          label={t('readerPersistReadingState')}
          hint={t('readerPersistReadingStateHint')}
          text={state.persistReadingState.text}
          overridden={state.persistReadingState.overridden}
          overriddenLabel={t('overridden')}
          resetLabel={t('reset')}
          disabled={disabled}
          onEdit={(text) => actions.edit('persistReadingState', text)}
          onReset={() => actions.resetField('persistReadingState')}
        />
        <BooleanField
          label={t('readerCaptureWatermark')}
          hint={t('readerCaptureWatermarkHint')}
          text={state.captureWatermark.text}
          overridden={state.captureWatermark.overridden}
          overriddenLabel={t('overridden')}
          resetLabel={t('reset')}
          disabled={disabled}
          onEdit={(text) => actions.edit('captureWatermark', text)}
          onReset={() => actions.resetField('captureWatermark')}
        />
        <ChoiceField
          id="reader-settings-translation-target"
          label={t('readerTranslationTarget')}
          hint={t('readerTranslationTargetHint')}
          value={state.defaultTranslationTarget.text}
          options={translationOptions}
          overridden={state.defaultTranslationTarget.overridden}
          invalid={state.defaultTranslationTarget.invalid}
          disabled={disabled}
          overriddenLabel={t('overridden')}
          resetLabel={t('reset')}
          onSelect={(value) => actions.edit('defaultTranslationTarget', value)}
          onReset={() => actions.resetField('defaultTranslationTarget')}
        />
        <ChoiceField
          id="reader-settings-translation-engine"
          label={t('readerTranslationEngine')}
          hint={t('readerTranslationEngineHint')}
          value={state.translationEngine.text}
          options={engineOptions}
          overridden={state.translationEngine.overridden}
          invalid={state.translationEngine.invalid}
          disabled={disabled}
          overriddenLabel={t('overridden')}
          resetLabel={t('reset')}
          onSelect={(value) => actions.edit('translationEngine', value)}
          onReset={() => actions.resetField('translationEngine')}
        />
        <ChoiceField
          id="reader-settings-translation-model"
          label={t('readerTranslationModel')}
          hint={modelHint}
          value={state.translationRoute.value}
          options={modelOptions}
          overridden={state.translationRoute.overridden}
          invalid={state.translationRoute.invalid}
          disabled={disabled}
          overriddenLabel={t('overridden')}
          resetLabel={t('reset')}
          onSelect={(value) => actions.selectTranslationModel(value)}
          onReset={() => actions.selectTranslationModel('')}
        />
        <SettingsValueField
          id="reader-settings-translation-concurrency"
          label={t('readerTranslationConcurrency')}
          hint={t('readerTranslationConcurrencyHint')}
          text={state.translationConcurrency.text}
          overridden={state.translationConcurrency.overridden}
          invalid={state.translationConcurrency.invalid}
          overriddenLabel={t('overridden')}
          resetLabel={t('reset')}
          invalidLabel={t('invalidNumber')}
          numeric
          disabled={disabled}
          onEdit={(text) => actions.edit('translationConcurrency', text)}
          onReset={() => actions.resetField('translationConcurrency')}
        />
        {state.translationRoute.invalid && (
          <p role="alert" className={css.groupError}>
            {t('readerTranslationRoutePair')}
          </p>
        )}
        {(state.translationModelsStatus === 'ready' ||
          state.translationModelsStatus === 'error') && (
          <Button size="sm" variant="ghost" onClick={refreshTranslationModels}>
            {t(
              state.translationModelsStatus === 'error'
                ? 'readerTranslationModelRetry'
                : 'readerTranslationModelRefresh',
            )}
          </Button>
        )}
        {state.translationModelsPartial && (
          <p className={css.groupNote}>{t('readerTranslationModelPartial')}</p>
        )}
      </div>
    </section>
  )
}
