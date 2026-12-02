/** Staged form controller for the optional Reader settings namespace. */
import {
  SettingsFormModel,
  settingsTextField,
  type SettingsFieldSpec,
  type SettingsFieldState,
  type SettingsFormActions,
  type SettingsFormShell,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import { asFormScope } from './helpers/form-scope.ts'
import { booleanFieldSpec } from './helpers/settings-fields.ts'
import { ZOTERO_READER_TRANSLATION_LANGUAGES } from '../constants.ts'
import type { ReaderTranslationEngine, ReaderTranslationTarget } from '../reader/config.ts'

const HISTORY_LIMIT = 'historyLimit'
const HISTORY_DEFAULT = 50
const TRANSLATION_CONCURRENCY = 'translationConcurrency'
const TRANSLATION_CONCURRENCY_DEFAULT = 4
const TRANSLATION_CONCURRENCY_MAX = 8
const TRANSLATION_ENGINES: readonly ReaderTranslationEngine[] = ['browser', 'model']

/** One selectable provider/model route from the live model catalog. */
export interface ReaderModelCandidate {
  /** Opaque lookup key; callers never parse it. */
  readonly key: string
  /** Display label (`model · provider`). */
  readonly label: string
  /** Registered provider route. */
  readonly provider: string
  /** Provider-owned model id. */
  readonly model: string
  /** Whether the current adapter catalog advertises this exact route. */
  readonly available: boolean
}

/** The catalog facts the picker needs, detached from the Remote carrier. */
export interface ReaderModelCatalog {
  readonly groups: readonly {
    readonly id: string
    readonly name: string
    readonly models: readonly { readonly id: string; readonly name: string }[]
  }[]
  /** Number of providers whose catalog lookup failed. */
  readonly failures: number
}

function routeKey(provider: string, model: string): string {
  return `${provider}\0${model}`
}

function fieldSpecs(): SettingsFieldSpec[] {
  return [
    {
      field: HISTORY_LIMIT,
      format: (value) => String(value ?? HISTORY_DEFAULT),
      parse: (text) => {
        if (text.trim() === '') return { kind: 'clear' }
        const value = Number(text)
        return Number.isSafeInteger(value) && value >= 1 && value <= 500
          ? { kind: 'set', value }
          : undefined
      },
    },
    booleanFieldSpec('persistReadingState'),
    booleanFieldSpec('captureWatermark'),
    {
      field: 'defaultTranslationTarget',
      format: (value) => String(value ?? 'auto'),
      parse: (text) =>
        text === 'auto' || ZOTERO_READER_TRANSLATION_LANGUAGES.some((language) => language === text)
          ? { kind: 'set', value: text as ReaderTranslationTarget }
          : undefined,
    },
    {
      field: 'translationEngine',
      format: (value) => (value === 'model' ? 'model' : 'browser'),
      parse: (text) =>
        TRANSLATION_ENGINES.some((engine) => engine === text)
          ? { kind: 'set', value: text as ReaderTranslationEngine }
          : undefined,
    },
    settingsTextField('translationProvider'),
    settingsTextField('translationModel'),
    {
      field: TRANSLATION_CONCURRENCY,
      format: (value) => String(value ?? TRANSLATION_CONCURRENCY_DEFAULT),
      parse: (text) => {
        if (text.trim() === '') return { kind: 'clear' }
        const value = Number(text)
        return Number.isSafeInteger(value) && value >= 1 && value <= TRANSLATION_CONCURRENCY_MAX
          ? { kind: 'set', value }
          : undefined
      },
    },
  ]
}

export interface ReaderCardState extends SettingsFormShell {
  readonly historyLimit: SettingsFieldState
  readonly persistReadingState: SettingsFieldState
  readonly captureWatermark: SettingsFieldState
  readonly defaultTranslationTarget: SettingsFieldState
  readonly translationEngine: SettingsFieldState
  readonly translationConcurrency: SettingsFieldState
  readonly translationRoute: {
    /** Opaque candidate key of the stored route, or the empty string to follow the Session model. */
    readonly value: string
    readonly overridden: boolean
    readonly invalid: boolean
  }
  readonly translationModels: readonly ReaderModelCandidate[]
  readonly translationModelsStatus: 'idle' | 'loading' | 'ready' | 'error'
  /** Whether at least one provider catalog lookup failed. */
  readonly translationModelsPartial: boolean
}

export interface ReaderCardFace extends SettingsFormActions {
  readonly hooks: { readonly readerCard: SnapshotStore<ReaderCardState> }
  /** Stage one exact route, or the empty key to follow the Session model. */
  selectTranslationModel: (key: string) => void
  /** Read the latest model catalog, deduplicating an in-flight read. */
  refreshTranslationModels: () => void
}

export class ReaderSettingsController {
  private readonly model: SettingsFormModel<Record<string, unknown>>
  private readonly store: SnapshotStore<ReaderCardState>
  private readonly loadModels?: () => Promise<ReaderModelCatalog>
  private catalog: readonly ReaderModelCandidate[] = []
  private catalogStatus: ReaderCardState['translationModelsStatus'] = 'idle'
  private catalogPartial = false
  private catalogGeneration = 0

  /**
   * @param form - the bound `reader` configuration form.
   * @param loadModels - the live provider catalog reader; omitted where settings do not offer one.
   */
  constructor(
    form: ConfigForm<Record<string, unknown>>,
    loadModels?: () => Promise<ReaderModelCatalog>,
  ) {
    this.model = new SettingsFormModel(asFormScope(form), fieldSpecs())
    this.loadModels = loadModels
    this.store = this.model.bind(() => this.projection())
  }

  inject(): ReaderCardFace {
    return {
      ...this.model.actions(),
      hooks: { readerCard: this.store },
      selectTranslationModel: (key) => {
        this.selectTranslationModel(key)
      },
      refreshTranslationModels: this.refreshTranslationModels,
    }
  }

  dispose(): void {
    this.catalogGeneration += 1
    this.model.dispose()
  }

  private publish(): void {
    this.store.set(this.projection())
  }

  private projection(): ReaderCardState {
    const provider = this.model.field('translationProvider')
    const model = this.model.field('translationModel')
    return {
      ...this.model.shell(),
      historyLimit: this.model.field(HISTORY_LIMIT),
      persistReadingState: this.model.field('persistReadingState'),
      captureWatermark: this.model.field('captureWatermark'),
      defaultTranslationTarget: this.model.field('defaultTranslationTarget'),
      translationEngine: this.model.field('translationEngine'),
      translationConcurrency: this.model.field(TRANSLATION_CONCURRENCY),
      translationRoute: {
        value: provider.text !== '' && model.text !== '' ? routeKey(provider.text, model.text) : '',
        overridden: provider.overridden || model.overridden,
        invalid: (provider.text.trim() === '') !== (model.text.trim() === ''),
      },
      translationModels: this.candidates(),
      translationModelsStatus: this.catalogStatus,
      translationModelsPartial: this.catalogPartial,
    }
  }

  private candidates(): ReaderModelCandidate[] {
    const provider = this.model.field('translationProvider').text
    const model = this.model.field('translationModel').text
    const key = provider !== '' && model !== '' ? routeKey(provider, model) : undefined
    const candidates = [...this.catalog]
    if (key !== undefined && !candidates.some((candidate) => candidate.key === key)) {
      candidates.push({
        key,
        label: `${model} · ${provider}`,
        provider,
        model,
        available: false,
      })
    }
    return candidates
  }

  private selectTranslationModel(key: string): void {
    const shell = this.model.shell()
    if (!shell.available || !shell.writable || shell.saving) return
    if (key === '') {
      this.model.actions().resetField('translationProvider')
      this.model.actions().resetField('translationModel')
      return
    }
    const candidate = this.candidates().find((entry) => entry.key === key)
    if (candidate === undefined) return
    this.model.actions().edit('translationProvider', candidate.provider)
    this.model.actions().edit('translationModel', candidate.model)
  }

  private readonly refreshTranslationModels = (): void => {
    if (this.model.shell().available) void this.loadCatalog()
  }

  private async loadCatalog(): Promise<void> {
    const load = this.loadModels
    if (load === undefined || this.catalogStatus === 'loading') return
    const generation = ++this.catalogGeneration
    this.catalogPartial = false
    this.catalogStatus = 'loading'
    this.publish()
    try {
      const catalog = await load()
      if (generation !== this.catalogGeneration) return
      this.catalog = catalog.groups.flatMap((group) =>
        group.models.map((model) => ({
          key: routeKey(group.id, model.id),
          label: `${model.name} · ${group.name}`,
          provider: group.id,
          model: model.id,
          available: true,
        })),
      )
      this.catalogPartial = catalog.failures > 0
      this.catalogStatus = 'ready'
    } catch {
      if (generation !== this.catalogGeneration) return
      this.catalog = []
      this.catalogStatus = 'error'
    }
    this.publish()
  }
}
