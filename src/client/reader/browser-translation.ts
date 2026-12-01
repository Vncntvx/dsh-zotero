interface DisposableModel {
  destroy(): void
}

interface LanguageDetector extends DisposableModel {
  detect(
    text: string,
    options: { signal: AbortSignal },
  ): Promise<
    readonly {
      detectedLanguage: string
      confidence: number
    }[]
  >
}

interface Translator extends DisposableModel {
  translate(text: string, options: { signal: AbortSignal }): Promise<string>
}

interface BrowserTranslationApis {
  readonly LanguageDetector?: {
    create(options: {
      signal: AbortSignal
      monitor?: (monitor: DownloadMonitor) => void
    }): Promise<LanguageDetector>
  }
  readonly Translator?: {
    create(options: {
      sourceLanguage: string
      targetLanguage: string
      signal: AbortSignal
      monitor?: (monitor: DownloadMonitor) => void
    }): Promise<Translator>
  }
}

interface DownloadProgressEvent extends Event {
  readonly loaded: number
}

interface DownloadMonitor {
  addEventListener(type: 'downloadprogress', listener: (event: DownloadProgressEvent) => void): void
}

export interface ReaderTranslationProvider {
  translate(
    text: string,
    source: string,
    target: string,
    signal: AbortSignal,
    onDownloadProgress?: (percent: number | undefined) => void,
  ): Promise<string>
}

function progressMonitor(
  onProgress?: (percent: number | undefined) => void,
): ((monitor: DownloadMonitor) => void) | undefined {
  if (onProgress === undefined) return undefined
  return (download) => {
    download.addEventListener('downloadprogress', (event) => {
      onProgress(Math.max(0, Math.min(100, Math.floor(event.loaded * 100))))
    })
  }
}

export function browserTranslationProvider(
  apis: BrowserTranslationApis = globalThis as typeof globalThis & BrowserTranslationApis,
): ReaderTranslationProvider | undefined {
  const { LanguageDetector, Translator } = apis
  if (!Translator) return undefined
  return {
    async translate(text, source, target, signal, onDownloadProgress) {
      signal.throwIfAborted()
      let language = source
      if (source === 'auto') {
        if (!LanguageDetector) throw new Error('Language detection is unavailable.')
        const monitor = progressMonitor(onDownloadProgress)
        const detector = await LanguageDetector.create({
          signal,
          ...(monitor === undefined ? {} : { monitor }),
        })
        onDownloadProgress?.(undefined)
        try {
          const [best] = await detector.detect(text, { signal })
          if (!best || best.confidence < 0.5 || best.detectedLanguage === 'und')
            throw new Error('The source language could not be identified.')
          language = best.detectedLanguage
        } finally {
          detector.destroy()
        }
      }
      signal.throwIfAborted()
      if (language === target) return text
      const monitor = progressMonitor(onDownloadProgress)
      const translator = await Translator.create({
        sourceLanguage: language,
        targetLanguage: target,
        signal,
        ...(monitor === undefined ? {} : { monitor }),
      })
      onDownloadProgress?.(undefined)
      try {
        return await translator.translate(text, { signal })
      } finally {
        translator.destroy()
      }
    },
  }
}

const BROWSER_TRANSLATION_START_TIMEOUT_MS = 30_000

/** Reuse one browser translator for a whole document and serialize its calls. */
export interface BrowserTranslationSession {
  translate(text: string, signal: AbortSignal): Promise<string>
  close(): void
}

/**
 * Start a browser translator immediately, inside the click that asked for the
 * translation. A language model that still needs downloading requires that
 * user gesture; reusing the instance also keeps every chunk on one model.
 * @param options - the fixed language pair, scope, and download progress.
 * @param apis - browser translation APIs, injectable for tests.
 * @returns the session, or nothing when the browser has no translator.
 */
export function browserTranslationSession(
  options: {
    readonly source: string
    readonly target: string
    readonly signal: AbortSignal
    readonly onDownloadProgress?: (percent: number | undefined) => void
  },
  apis: BrowserTranslationApis = globalThis as typeof globalThis & BrowserTranslationApis,
): BrowserTranslationSession | undefined {
  const { Translator } = apis
  if (!Translator) return undefined
  let translator: Promise<Translator> | undefined
  let released = false
  const destroy = () => {
    const pending = translator
    if (pending === undefined) return
    void pending.then(
      (instance) => instance.destroy(),
      () => {},
    )
  }
  const load = () => {
    if (translator !== undefined) return translator
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const armTimeout = () => {
      if (settled) return
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (settled) return
        settled = true
        rejectStart(new Error('The browser translation model did not start downloading.'))
      }, BROWSER_TRANSLATION_START_TIMEOUT_MS)
    }
    let rejectStart!: (reason: Error) => void
    const created = Translator.create({
      sourceLanguage: options.source,
      targetLanguage: options.target,
      signal: options.signal,
      monitor: progressMonitor((percent) => {
        armTimeout()
        options.onDownloadProgress?.(percent)
      }),
    })
    translator = new Promise<Translator>((resolve, reject) => {
      rejectStart = (reason) => reject(reason)
      armTimeout()
      void created.then(
        (instance) => {
          if (settled) {
            instance.destroy()
            return
          }
          settled = true
          clearTimeout(timer)
          options.onDownloadProgress?.(undefined)
          resolve(instance)
        },
        (error: unknown) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          reject(error instanceof Error ? error : new Error(String(error)))
        },
      )
    })
    return translator
  }
  // Calling this now, not in the first async chunk, keeps the user activation
  // alive for a model that the browser still has to download.
  if (options.source !== options.target) void load().catch(() => {})
  let queue: Promise<unknown> = Promise.resolve()
  return {
    translate(text, signal) {
      const run = queue.then(async () => {
        signal.throwIfAborted()
        if (options.source === options.target) return text
        const instance = await load()
        signal.throwIfAborted()
        return await instance.translate(text, { signal })
      })
      queue = run.then(
        () => undefined,
        () => undefined,
      )
      return run
    },
    close() {
      if (released) return
      released = true
      destroy()
    },
  }
}

/**
 * Guess the source language from the document itself when LanguageDetector is
 * unavailable. Latin-script documents fall back to English; CJK, Hangul and
 * Cyrillic documents take their own language so the browser gets a valid pair.
 * @param text - the document text, sampled near its start.
 * @returns a BCP 47 language code accepted by the browser translator.
 */
export function guessBrowserTranslationSource(text: string): string {
  const sample = text.slice(0, 20_000)
  const count = (pattern: RegExp) => sample.match(pattern)?.length ?? 0
  const han = count(/[\u3400-\u4dbf\u4e00-\u9fff]/gu)
  const kana = count(/[\u3040-\u30ff]/gu)
  const hangul = count(/[\uac00-\ud7af]/gu)
  const cyrillic = count(/[\u0400-\u04ff]/gu)
  const latin = count(/[A-Za-z]/g)
  if (kana > 20 || kana > han * 0.1) return 'ja'
  if (hangul > 0 && hangul >= latin * 0.3) return 'ko'
  if (han > 0 && han >= latin * 0.3) return 'zh'
  if (cyrillic > 0 && cyrillic >= latin * 0.3) return 'ru'
  return 'en'
}
