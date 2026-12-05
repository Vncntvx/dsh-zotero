/** Reader settings for history, view, annotation, and translation defaults. */
import { useEffect, type ReactNode } from 'react'
import { Button, SettingsValueField } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ZoteroLocaleKey } from './locales.ts'
import { BooleanField, ChoiceField } from './fields.tsx'
import {
  READER_FIELD_GROUPS,
  type ReaderCardFace,
  type ReaderCardState,
  type ReaderSimpleFieldKey,
} from './reader-settings-controller.ts'
import {
  ZOTERO_READER_ANNOTATION_COLOR_DEFAULT,
  ZOTERO_READER_FIT_MODE_DEFAULT,
  ZOTERO_READER_PANEL_DEFAULT,
  ZOTERO_READER_TRANSLATION_LANGUAGES,
} from '../constants.ts'
import { ANNOTATION_PRESET_COLORS } from './reader/annotation-color.ts'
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

/** Choice option labels, keyed by their configuration values. */
const FIT_MODE_LABEL_KEYS = {
  width: 'readerFitModeWidth',
  page: 'readerFitModePage',
} as const satisfies Record<string, ZoteroLocaleKey>

const PANEL_LABEL_KEYS = {
  none: 'readerPanelNone',
  outline: 'readerPanelOutline',
  annotations: 'readerPanelAnnotations',
} as const satisfies Record<string, ZoteroLocaleKey>

const COLOR_LABEL_KEYS = {
  '#ffd400': 'readerAnnotationColorYellow',
  '#ff6666': 'readerAnnotationColorRed',
  '#5fb236': 'readerAnnotationColorGreen',
  '#2ea8e5': 'readerAnnotationColorBlue',
  '#a28ae5': 'readerAnnotationColorPurple',
  '#e56eee': 'readerAnnotationColorMagenta',
  '#f19837': 'readerAnnotationColorOrange',
  '#aaaaaa': 'readerAnnotationColorGray',
} as const satisfies Record<(typeof ANNOTATION_PRESET_COLORS)[number]['value'], ZoteroLocaleKey>

/** Copy keys for each rendered field, keyed to match the card state. */
const FIELD_LABEL_KEYS = {
  historyLimit: 'readerHistoryLimit',
  persistReadingState: 'readerPersistReadingState',
  defaultFitMode: 'readerDefaultFitMode',
  defaultPanel: 'readerDefaultPanel',
  annotationColor: 'readerAnnotationColor',
  captureWatermark: 'readerCaptureWatermark',
  captureScale: 'readerCaptureScale',
  defaultTranslationTarget: 'readerTranslationTarget',
  translationEngine: 'readerTranslationEngine',
  translationConcurrency: 'readerTranslationConcurrency',
} as const satisfies Record<ReaderSimpleFieldKey, ZoteroLocaleKey>

const FIELD_HINT_KEYS = {
  historyLimit: 'readerHistoryLimitHint',
  persistReadingState: 'readerPersistReadingStateHint',
  defaultFitMode: 'readerDefaultFitModeHint',
  defaultPanel: 'readerDefaultPanelHint',
  annotationColor: 'readerAnnotationColorHint',
  captureWatermark: 'readerCaptureWatermarkHint',
  captureScale: 'readerCaptureScaleHint',
  defaultTranslationTarget: 'readerTranslationTargetHint',
  translationEngine: 'readerTranslationEngineHint',
  translationConcurrency: 'readerTranslationConcurrencyHint',
} as const satisfies Record<ReaderSimpleFieldKey, ZoteroLocaleKey>

/** Fields rendered through `BooleanField`; the choice and numeric fields follow. */
const BOOLEAN_FIELD_KEYS: ReadonlySet<ReaderSimpleFieldKey> = new Set([
  'persistReadingState',
  'captureWatermark',
])
/** Closed-choice fields rendered through `ChoiceField`; the rest are numeric. */
const CHOICE_FIELD_KEYS: ReadonlySet<ReaderSimpleFieldKey> = new Set([
  'defaultFitMode',
  'defaultPanel',
  'annotationColor',
  'defaultTranslationTarget',
  'translationEngine',
])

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
  const options = {
    translationOptions,
    engineOptions,
    fitModeOptions: (['width', 'page'] as const).map((mode) => ({
      value: mode,
      label: t(FIT_MODE_LABEL_KEYS[mode]),
    })),
    panelOptions: (['none', 'outline', 'annotations'] as const).map((mode) => ({
      value: mode,
      label: t(PANEL_LABEL_KEYS[mode]),
    })),
    colorOptions: ANNOTATION_PRESET_COLORS.map(({ value }) => ({
      value,
      label: t(COLOR_LABEL_KEYS[value]),
    })),
  }
  return (
    <>
      {READER_FIELD_GROUPS.map(({ key, fields }) => (
        <section key={key} className={css.group} aria-label={t(key)}>
          <div className={css.groupHeader}>
            <h3 className={css.groupHeading}>{t(key)}</h3>
            <p className={css.groupNote}>{t(`${key}Desc`)}</p>
          </div>
          <div className={css.fields}>
            {fields.map((field) => renderField(t, state, actions, disabled, field, options))}
            {key === 'groupReaderTranslation' && (
              <>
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
              </>
            )}
          </div>
        </section>
      ))}
    </>
  )
}

interface ReaderFieldOptions {
  readonly translationOptions: readonly { readonly value: string; readonly label: string }[]
  readonly engineOptions: readonly { readonly value: string; readonly label: string }[]
  readonly fitModeOptions: readonly { readonly value: string; readonly label: string }[]
  readonly panelOptions: readonly { readonly value: string; readonly label: string }[]
  readonly colorOptions: readonly { readonly value: string; readonly label: string }[]
}

function renderField(
  t: (key: ZoteroLocaleKey) => string,
  state: ReaderCardState,
  actions: Pick<ReaderCardFace, 'edit' | 'resetField'>,
  disabled: boolean,
  key: ReaderSimpleFieldKey,
  options: ReaderFieldOptions,
): ReactNode {
  const field = state[key]
  const label = t(FIELD_LABEL_KEYS[key])
  const hint = t(FIELD_HINT_KEYS[key])
  const overridden = {
    overridden: field.overridden,
    overriddenLabel: t('overridden'),
    resetLabel: t('reset'),
    disabled,
  }
  if (BOOLEAN_FIELD_KEYS.has(key)) {
    return (
      <BooleanField
        key={key}
        label={label}
        hint={hint}
        text={field.text}
        onEdit={(text) => actions.edit(key, text)}
        onReset={() => actions.resetField(key)}
        {...overridden}
      />
    )
  }
  if (CHOICE_FIELD_KEYS.has(key)) {
    const optionSet =
      key === 'defaultFitMode'
        ? options.fitModeOptions
        : key === 'defaultPanel'
          ? options.panelOptions
          : key === 'annotationColor'
            ? options.colorOptions
            : key === 'defaultTranslationTarget'
              ? options.translationOptions
              : options.engineOptions
    const fallback =
      key === 'defaultFitMode'
        ? ZOTERO_READER_FIT_MODE_DEFAULT
        : key === 'defaultPanel'
          ? ZOTERO_READER_PANEL_DEFAULT
          : key === 'annotationColor'
            ? ZOTERO_READER_ANNOTATION_COLOR_DEFAULT
            : key === 'defaultTranslationTarget'
              ? 'auto'
              : 'browser'
    return (
      <ChoiceField
        key={key}
        id={`reader-settings-${key}`}
        label={label}
        hint={hint}
        value={field.text || fallback}
        options={optionSet}
        invalid={field.invalid}
        onSelect={(value) => actions.edit(key, value)}
        onReset={() => actions.resetField(key)}
        {...overridden}
      />
    )
  }
  return (
    <SettingsValueField
      key={key}
      id={`reader-settings-${key}`}
      label={label}
      hint={hint}
      text={field.text}
      invalid={field.invalid}
      invalidLabel={t('invalidNumber')}
      numeric
      onEdit={(text) => actions.edit(key, text)}
      onReset={() => actions.resetField(key)}
      {...overridden}
    />
  )
}
