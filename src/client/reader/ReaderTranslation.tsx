import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  ZOTERO_READER_TRANSLATION_LANGUAGES as LANGUAGE_CODES,
  ZOTERO_READER_TRANSLATION_RESULT_CHARS,
  ZOTERO_READER_TRANSLATION_SOURCE_CHARS,
} from '../../constants.ts'
import { browserTranslationProvider } from './browser-translation.ts'
import { useReturnFocus } from './return-focus.ts'
import css from './reader.module.css'
import { ReaderTranslationPreferencesContext } from './translation-preferences.ts'
import { useCopyFeedback } from '../components/useCopyFeedback.ts'

type TargetLanguage = (typeof LANGUAGE_CODES)[number]

export interface ReaderTranslationResult {
  readonly text: string
  readonly target: TargetLanguage
  readonly engine: 'browser' | 'model'
}

interface ReaderTranslationProps extends PropsLocale<'zoteroReader'> {
  readonly text: string
  readonly tabSignal: AbortSignal
  readonly cache: Map<string, string>
  readonly onClose: () => void
  readonly onQuote?: (translated: ReaderTranslationResult) => boolean
  readonly onModelRequest?: (language: string) => boolean
  readonly modelTranslation?: (
    text: string,
    target: TargetLanguage,
    signal: AbortSignal,
  ) => Promise<string>
}

export function ReaderTranslation({
  t,
  text,
  tabSignal,
  cache,
  onClose,
  onQuote,
  onModelRequest,
  modelTranslation: requestModelTranslation,
}: ReaderTranslationProps) {
  useReturnFocus()
  const preferences = useContext(ReaderTranslationPreferencesContext)
  const modelTranslation = preferences.invalidRoute ? undefined : requestModelTranslation
  const preferredTarget = preferences.target
  const [source, setSource] = useState('auto')
  const [target, setTarget] = useState<TargetLanguage>(() =>
    preferredTarget === 'auto'
      ? navigator.language.toLowerCase().startsWith('zh')
        ? 'zh'
        : 'en'
      : (LANGUAGE_CODES.find((language) => language === preferredTarget) ?? 'en'),
  )
  const [result, setResult] = useState<ReaderTranslationResult>()
  const [pending, setPending] = useState(false)
  const [downloadProgress, setDownloadProgress] = useState<number>()
  const [notice, setNotice] = useState<
    'translationFailed' | 'translationCopied' | 'translationCopyFailed' | 'quoteFailed'
  >()
  const copyFeedback = useCopyFeedback(result?.text)
  useEffect(() => {
    if (copyFeedback.phase === 'done') setNotice('translationCopied')
    if (copyFeedback.phase === 'rejected' || copyFeedback.phase === 'error')
      setNotice('translationCopyFailed')
  }, [copyFeedback.phase])
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const language = navigator.language
  const languages = useMemo(
    () => new Intl.DisplayNames([language], { type: 'language' }),
    [language],
  )
  const provider = browserTranslationProvider()
  // The configured engine leads when it is available; the other one stays
  // reachable as a secondary action.
  const preferredEngine =
    preferences.engine === 'model'
      ? modelTranslation !== undefined
        ? 'model'
        : provider
          ? 'browser'
          : undefined
      : provider
        ? 'browser'
        : modelTranslation !== undefined
          ? 'model'
          : undefined
  const modelLabel =
    preferences.route === undefined ? t('translationModel') : t('translationModelPinned')

  const translate = async (engine: 'browser' | 'model') => {
    if (request.current || tabSignal.aborted) return
    const run:
      | ((
          signal: AbortSignal,
          onProgress: (percent: number | undefined) => void,
        ) => Promise<string>)
      | undefined =
      engine === 'browser' && provider
        ? (signal: AbortSignal, onProgress: (percent: number | undefined) => void) =>
            provider.translate(text, source, target, signal, onProgress)
        : engine === 'model' &&
            modelTranslation &&
            text.length <= ZOTERO_READER_TRANSLATION_SOURCE_CHARS
          ? (signal: AbortSignal) => modelTranslation(text, target, signal)
          : undefined
    if (!run) return
    const key = engine === 'browser' ? JSON.stringify([source, target, text]) : undefined
    setNotice(undefined)
    const existing = key === undefined ? undefined : cache.get(key)
    if (existing !== undefined) {
      setResult({ text: existing, target, engine })
      return
    }
    const controller = new AbortController()
    request.current = controller
    const scope = AbortSignal.any([tabSignal, controller.signal])
    const timeout = engine === 'browser' ? 5 * 60_000 : 30_000
    const signal = AbortSignal.any([scope, AbortSignal.timeout(timeout)])
    setPending(true)
    setDownloadProgress(undefined)
    setResult(undefined)
    try {
      const translated = await run(signal, setDownloadProgress)
      signal.throwIfAborted()
      if (!translated.trim() || translated.length > ZOTERO_READER_TRANSLATION_RESULT_CHARS)
        throw new Error('Invalid translation.')
      if (key !== undefined) {
        if (cache.size >= 12) {
          const oldest = cache.keys().next().value
          if (oldest !== undefined) cache.delete(oldest)
        }
        cache.set(key, translated)
      }
      setResult({ text: translated, target, engine })
    } catch {
      if (!scope.aborted) setNotice('translationFailed')
    } finally {
      request.current = null
      setDownloadProgress(undefined)
      if (!scope.aborted) setPending(false)
    }
  }

  return (
    <section className={css.translation} aria-label={t('translation')}>
      <div className={css.translationHeader}>
        <div className={css.translationHeading}>
          <h3 className={css.translationTitle}>{t('translation')}</h3>
          {provider && preferredEngine === 'browser' && (
            <p className={css.translationHint}>{t('translationLocal')}</p>
          )}
        </div>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          {t('cancel')}
        </Button>
      </div>
      <div className={css.translationControls}>
        {provider && (
          <label className={css.translationLanguage}>
            {t('translationSource')}
            <select
              className={css.translationSelect}
              value={source}
              disabled={pending}
              onChange={(event) => {
                setSource(event.target.value)
                setResult(undefined)
                setNotice(undefined)
              }}
            >
              <option value="auto">{t('translationAuto')}</option>
              {LANGUAGE_CODES.map((code) => (
                <option key={code} value={code}>
                  {languages.of(code)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={css.translationLanguage}>
          {t('translationTarget')}
          <select
            className={css.translationSelect}
            value={target}
            disabled={pending}
            onChange={(event) => {
              const language = LANGUAGE_CODES.find((code) => code === event.target.value)
              if (!language) return
              setTarget(language)
              setResult(undefined)
              setNotice(undefined)
            }}
          >
            {LANGUAGE_CODES.map((code) => (
              <option key={code} value={code}>
                {languages.of(code)}
              </option>
            ))}
          </select>
        </label>
        <div className={css.translationActions}>
          {provider && (
            <Button
              size="sm"
              variant={preferredEngine === 'browser' ? 'primary' : 'outline'}
              disabled={pending}
              onClick={() => void translate('browser')}
            >
              {t('translate')}
            </Button>
          )}
          {modelTranslation && (
            <Button
              size="sm"
              variant={preferredEngine === 'model' ? 'primary' : 'outline'}
              disabled={pending || text.length > ZOTERO_READER_TRANSLATION_SOURCE_CHARS}
              onClick={() => void translate('model')}
            >
              {modelLabel}
            </Button>
          )}
          {onModelRequest && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                if (onModelRequest(languages.of(target) ?? target)) onClose()
                else setNotice('quoteFailed')
              }}
            >
              {t('translateInChat')}
            </Button>
          )}
        </div>
      </div>
      {pending && downloadProgress === undefined && (
        <p className={css.translationStatus} role="status">
          {t('translationPending')}
        </p>
      )}
      {downloadProgress !== undefined && (
        <div
          className={css.translationProgress}
          role="status"
          aria-label={t('translationDownloadProgress', { percent: downloadProgress })}
        >
          <span>{t('translationDownloadProgress', { percent: downloadProgress })}</span>
          <progress max={100} value={downloadProgress} />
        </div>
      )}
      {modelTranslation && text.length > ZOTERO_READER_TRANSLATION_SOURCE_CHARS && (
        <p className={css.translationStatus} role="status">
          {t('translationModelLimit', { count: ZOTERO_READER_TRANSLATION_SOURCE_CHARS })}
        </p>
      )}
      {preferences.invalidRoute && (
        <p className={css.translationStatus} role="alert">
          {t('translationRouteIncomplete')}
        </p>
      )}
      {notice && (
        <p
          className={css.translationStatus}
          data-tone={notice === 'translationCopied' ? undefined : 'error'}
          role={notice === 'translationCopied' ? 'status' : 'alert'}
        >
          {t(notice)}
        </p>
      )}
      {result !== undefined && (
        <>
          <div className={css.translationText}>
            <div className={css.translationColumn}>
              <h4 className={css.translationLabel}>{t('translationOriginal')}</h4>
              <p>{text}</p>
            </div>
            <div className={css.translationColumn}>
              <h4 className={css.translationLabel}>{t('translationResult')}</h4>
              <p>{result.text}</p>
            </div>
          </div>
          <div className={css.translationResultActions}>
            <Button size="sm" variant="outline" onClick={() => copyFeedback.copyText(result.text)}>
              {t('translationCopy')}
            </Button>
            {onQuote && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  if (onQuote(result)) onClose()
                  else setNotice('quoteFailed')
                }}
              >
                {t('translationQuote')}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
