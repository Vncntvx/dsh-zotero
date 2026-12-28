import type { PdfReaderRegistry } from '../url-pdf-readers.ts'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-workspace-files/remote'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SidebarRightOpenResourceOptions } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import {
  DEFAULT_READER_TRANSLATION_PREFERENCES,
  readerTranslationPreferences,
  type PdfEvidenceTarget,
  type ReaderTranslationPreferences,
  type ResolvedReaderConfig,
  type TextRange,
  type ZoteroAttachmentLocationView,
} from '../../contract.ts'
import { isPdfContentType } from '../../media-types.ts'
import {
  ZOTERO_READER_ANNOTATION_COLOR_DEFAULT,
  ZOTERO_READER_CAPTURE_SCALE_DEFAULT,
  ZOTERO_READER_HISTORY_DEFAULT_LIMIT,
  ZOTERO_READER_HISTORY_PERSIST_DEFAULT,
} from '../../constants.ts'
import { READER_SETTINGS_NAMESPACE } from '../../settings-namespace.ts'
import {
  readerAddress,
  readerAttachmentAddress,
  readerNavigationParams,
  readerTarget,
  READER_TAB_KIND,
  READER_TAB_PATTERN,
} from './address.ts'
import { loadReaderPdf, loadReaderTab } from './load-chunks.ts'
import { ReaderTabLoader, ReaderTurnCitationLoader } from './load-tab.tsx'
import { readerShellEn, readerShellZh } from './shell-locales.ts'
import type { ReaderTabFace, ReaderHistoryFace } from './reader-face.ts'
import {
  EMPTY_REVIEW_SOURCES,
  READER_REVIEW_SESSIONS,
  updateReviewMap,
  type ReaderReviewSource,
  type ReaderReviews,
} from './ReaderQuote.tsx'
import {
  createReadingHistory,
  READING_HISTORY_KEY,
  type HistoryEntry,
  type ReadingVisits,
} from './reading-history.ts'
import { createReaderTabTitles } from './tab-title.ts'
import type { LibraryPreferenceSource } from '../library-preferences.tsx'
import type { ReaderTurnCitations } from './ReaderTurnCitations.tsx'
import {
  createCitationHistoryCache,
  type HistoricalCitation,
  type HistoricalTextCitation,
} from './historical-citations.ts'
import { attachmentTextFormat } from '../attachment-format.ts'
import { parsedArtifactTabAddress } from '../parsed-tab.ts'
import { createPdfWindowScheduler } from './pdf-file.ts'
import { createNoteDraftRepository } from './note-draft.ts'

const TAB_ID = 'dsh-zotero#reader'

/**
 * The keyed source family behind the quote-review hook: one stable source per
 * session while it remains in the bounded cache. A recreated source would make
 * the render resubscribe, so recently resolved sessions keep their source; the
 * cache is capped at the review store's session limit and evicts the least
 * recently resolved key. Eviction is safe because every source reads the same
 * live store and a later resolve rebuilds an equivalent wrapper.
 * @param store - The review map of every session.
 * @returns A resolver the slot binds as the `review` keyed hook.
 */
export function reviewSourcesOf(
  store: ReaderReviews,
): (key: string) => HostObservable<readonly ReaderReviewSource[]> | undefined {
  const sources = new Map<SessionId, HostObservable<readonly ReaderReviewSource[]>>()
  return (key) => {
    const sessionId = key as SessionId
    const cached = sources.get(sessionId)
    if (cached !== undefined) {
      // Refresh recency so Map insertion order stays LRU order.
      sources.delete(sessionId)
      sources.set(sessionId, cached)
      return cached
    }
    const source: HostObservable<readonly ReaderReviewSource[]> = {
      getSnapshot: () => store.getSnapshot().get(sessionId) ?? EMPTY_REVIEW_SOURCES,
      subscribe: (listener) => store.subscribe(listener),
    }
    sources.set(sessionId, source)
    if (sources.size > READER_REVIEW_SESSIONS) {
      const oldest = sources.keys().next()
      if (!oldest.done) sources.delete(oldest.value)
    }
    return source
  }
}

async function readerValue<T>(pending: Promise<RemoteResult<T>>): Promise<T> {
  const result = await pending
  if (!result.ok) throw result.error
  return result.value
}

export function registerReader(
  ctx: Context,
  libraryPreferences?: LibraryPreferenceSource,
  notify?: (text: string, tone?: 'success') => void,
  pdfReaders?: PdfReaderRegistry,
) {
  let open: ReaderOpener | undefined
  let openNote: ReaderNoteOpener | undefined
  const visitStore = createSnapshotStore<readonly HistoryEntry[]>([])
  let rememberTitles: (titles: ReadonlyMap<string, string>) => void = () => {}
  let resetHistory: () => void = () => {}
  let persistenceOf: ReadingVisits['persistenceOf'] = (snapshot) =>
    snapshot.length === 0 ? 'empty' : 'stored'
  const visits: ReadingVisits = {
    getSnapshot: visitStore.getSnapshot,
    subscribe: visitStore.subscribe,
    rememberTitles: (titles) => rememberTitles(titles),
    reset: () => resetHistory(),
    persistenceOf: (snapshot) => persistenceOf(snapshot),
  }
  ctx.inject(['remote:workspaceFiles'], (scope) => {
    const readerDrafts = createNoteDraftRepository()
    const readerTitles = createReaderTabTitles()
    const readerCitations = createCitationHistoryCache()
    const readerPdfFiles = createPdfWindowScheduler()
    scope.effect(() =>
      scope.configForms.whileServed([READER_SETTINGS_NAMESPACE], () => {
        const t = scope.locale.bind('zoteroReaderShell')
        const config = scope.configForms.get<ResolvedReaderConfig>(READER_SETTINGS_NAMESPACE)
        const translationPreferencesOf = (): ReaderTranslationPreferences => {
          const value = config.getSnapshot().value
          return value === undefined
            ? DEFAULT_READER_TRANSLATION_PREFERENCES
            : readerTranslationPreferences(value)
        }
        const translationPreferences = createSnapshotStore<ReaderTranslationPreferences>(
          translationPreferencesOf(),
        )
        let active = true
        const history = createReadingHistory(
          () =>
            (active ? config.getSnapshot().value : undefined) ?? {
              historyLimit: ZOTERO_READER_HISTORY_DEFAULT_LIMIT,
              persistReadingState: ZOTERO_READER_HISTORY_PERSIST_DEFAULT,
            },
          visitStore,
        )
        persistenceOf = history.persistenceOf
        const historyFace: ReaderHistoryFace = {
          save: history.save,
          restore: history.restore,
          refresh: history.refresh,
          reset: history.reset,
          rememberTitles: history.rememberTitles,
          currentVisits: visitStore.getSnapshot,
          persistenceOf: history.persistenceOf,
        }
        const reviewStore = createSnapshotStore<ReturnType<ReaderReviews['getSnapshot']>>(new Map())
        const reviewSource = reviewSourcesOf(reviewStore)
        const addReview = (
          sessionId: SessionId,
          change: (entries: readonly ReaderReviewSource[]) => readonly ReaderReviewSource[],
        ) => {
          reviewStore.set(updateReviewMap(reviewStore.getSnapshot(), sessionId, change))
        }
        rememberTitles = (titles) => history.rememberTitles?.(titles)
        resetHistory = () => history.reset()
        const stopConfig = config.subscribe(() => {
          history.refresh()
          translationPreferences.set(translationPreferencesOf())
        })
        history.refresh()
        const refreshStorage = (event: StorageEvent) => {
          if (event.key === READING_HISTORY_KEY || event.key === null) history.refresh()
        }
        globalThis.addEventListener?.('storage', refreshStorage)
        let disposeUiLocale: (() => void) | undefined
        const loadUi = async () => {
          const ui = await loadReaderTab()
          if (!active || !ui?.readerEn || !ui.readerZh) return undefined
          disposeUiLocale ??= scope.locale.register('zoteroReader', {
            en: ui.readerEn,
            zh: ui.readerZh,
          })
          return ui
        }
        const face: ReaderTabFace &
          Pick<Parameters<typeof ReaderTabLoader>[0], 'loadUi' | 'shellText'> = {
          hooks: {
            visits: visitStore,
            translationPreferences,
          },
          keyedHooks: {
            review: reviewSource,
          },
          loadUi,
          drafts: readerDrafts,
          titles: readerTitles,
          citations: readerCitations,
          shellText: t,
          contextMenus: scope.contextMenus,
          notify,
          defaultCaptureWatermark: () => config.getSnapshot().value?.captureWatermark ?? false,
          readerDefaults: () => {
            const value = config.getSnapshot().value
            return {
              annotationColor: value?.annotationColor ?? ZOTERO_READER_ANNOTATION_COLOR_DEFAULT,
              fitMode: value?.defaultFitMode ?? 'width',
              panel: value?.defaultPanel ?? 'none',
              captureScale: value?.captureScale ?? ZOTERO_READER_CAPTURE_SCALE_DEFAULT,
            }
          },
          load: loadReaderPdf,
          history: historyFace,
          addReview,
          async openParsedPassage(sessionId, source, selection, signal) {
            const access = scope.remoteAccess.source(
              'session',
              sessionId,
              'zotero/documentArtifact',
            )
            if (!access.getSnapshot()) return false
            const artifact = await readerValue(
              scope.remote.zotero.documentArtifact(
                {
                  sessionId,
                  op: 'inspect',
                  target: { kind: 'attachment', ref: source.attachmentRef },
                },
                signal,
              ),
            )
            signal.throwIfAborted()
            if (
              !active ||
              !access.getSnapshot() ||
              artifact.kind !== 'ready' ||
              artifact.sourceRef !== source.attachmentRef ||
              `sha256:${artifact.fingerprint}` !== source.fingerprint
            )
              return false
            scope.sidebarRight.openResourceIn(
              sessionId,
              parsedArtifactTabAddress({ sessionId, artifactId: artifact.artifactId }),
              {
                destination: 'sidebar',
                params: {
                  title: source.title,
                  parsedPassage: {
                    ...selection,
                    attachmentRef: source.attachmentRef,
                    fingerprint: artifact.fingerprint,
                  },
                },
              },
            )
            return true
          },
          async readParsedText(sessionId, source, regions, signal) {
            const access = scope.remoteAccess.source(
              'session',
              sessionId,
              'zotero/documentArtifact',
            )
            if (!active || !access.getSnapshot() || !source.fingerprint.startsWith('sha256:'))
              return
            signal.throwIfAborted()
            const fingerprint = source.fingerprint.slice(7)
            const result = await readerValue(
              scope.remote.zotero.documentArtifact(
                {
                  sessionId,
                  op: 'inspect',
                  target: { kind: 'attachment', ref: source.attachmentRef },
                  regionText: { fingerprint, regions },
                },
                signal,
              ),
            )
            signal.throwIfAborted()
            if (
              active &&
              access.getSnapshot() &&
              result.kind === 'ready' &&
              result.sourceRef === source.attachmentRef &&
              result.fingerprint === fingerprint
            )
              return result.regionText
          },
          async openProtocol(url) {
            const result = await scope.remote.zotero.openProtocol(url)
            return result.ok && result.value.success
          },
          annotations: (request, signal) =>
            readerValue(scope.remote.zotero.readerAnnotations(request, signal)),
          details: (request, signal) =>
            readerValue(scope.remote.zotero.readerDetails(request, signal)),
          readTitle: (request, signal) =>
            readerValue(scope.remote.zotero.readerTitle(request, signal)),
          readNote: (request, signal) =>
            readerValue(scope.remote.zotero.readerNote(request, signal)),
          async readNoteImage(sessionId, noteRef, imageRef, signal) {
            const access = [
              scope.remoteAccess.source('session', sessionId, 'zotero/readerNote'),
              scope.remoteAccess.source('session', sessionId, 'zotero/resolveAttachment'),
              scope.remoteAccess.source('session', sessionId, 'workspaceFiles/readBytes'),
            ]
            const check = () => {
              signal.throwIfAborted()
              if (!active || access.some((grant) => !grant.getSnapshot()))
                throw new Error(t('unavailable'))
            }
            check()
            const file = await readerValue(scope.remote.zotero.resolveAttachment(imageRef))
            check()
            const { kind, path, parentRef, ref, contentType } = file
            if (
              kind !== 'file' ||
              !path ||
              parentRef !== noteRef ||
              ref !== imageRef ||
              !/^image\/(?:apng|avif|bmp|gif|jpeg|png|webp)$/.test(contentType)
            )
              throw new Error(t('unavailable'))
            const length = 2 * 1024 * 1024
            const { data, eof, offset } = await readerValue(
              scope.remote.workspaceFiles.readBytes(
                sessionId,
                { path },
                { range: { length } },
                signal,
              ),
            )
            check()
            if (!eof || offset !== 0 || data.length === 0 || data.length > length)
              throw new Error(t('unavailable'))
            return new Blob([data], { type: contentType })
          },
          translate: (request, signal) =>
            readerValue(scope.remote.zotero.readerTranslate(request, signal)),
          writeNote: (request, signal) =>
            readerValue(scope.remote.zotero.readerWriteNote(request, signal)),
          citationCopy: {
            preferences: libraryPreferences,
            translate: scope.locale.bind('zotero'),
            read: (request, signal) => scope.remote.zotero.export(request, signal),
          },
          updateAnnotation: (request, signal) =>
            readerValue(scope.remote.zotero.readerUpdateAnnotation(request, signal)),
          createAnnotations: (request, signal) =>
            readerValue(scope.remote.zotero.readerCreateAnnotations(request, signal)),
          deleteAnnotation: (request, signal) =>
            readerValue(scope.remote.zotero.readerDeleteAnnotation(request, signal)),
          async resolve(ref, signal, sessionId) {
            signal.throwIfAborted()
            const registered =
              sessionId === undefined
                ? undefined
                : pdfReaders?.location(readerAddress(sessionId, ref))
            const location =
              registered ?? (await readerValue(scope.remote.zotero.resolveAttachment(ref, signal)))
            signal.throwIfAborted()
            const { kind, path, contentType, ref: resolvedRef, parentRef } = location
            if (
              kind !== 'file' ||
              !path ||
              resolvedRef !== ref ||
              (!isPdfContentType(contentType) && !attachmentTextFormat(contentType, path))
            )
              throw new Error(t('unavailable'))
            return {
              path,
              ref: resolvedRef,
              contentType,
              ...(parentRef === undefined ? {} : { parentRef }),
            }
          },
          async read(sessionId, path, signal) {
            const access = scope.remoteAccess.source(
              'session',
              sessionId,
              'workspaceFiles/readBytes',
            )
            const unavailable = () => new Error(t('unavailable'))
            return await readerPdfFiles.open(
              async (offset, length, request) => {
                request.throwIfAborted()
                if (!active || !access.getSnapshot()) throw unavailable()
                const data = await readerValue(
                  scope.remote.workspaceFiles.readBytes(
                    sessionId,
                    { path },
                    { range: { offset, length } },
                    request,
                  ),
                )
                request.throwIfAborted()
                if (!active || !access.getSnapshot()) throw unavailable()
                return data
              },
              signal,
              unavailable,
              async (identity, request) => {
                request.throwIfAborted()
                if (!active || !access.getSnapshot()) throw unavailable()
                const digest = await readerValue(
                  scope.remote.zotero.readerPdfDigest({ sessionId, path, ...identity }, request),
                )
                request.throwIfAborted()
                if (!active || !access.getSnapshot()) throw unavailable()
                return digest
              },
            )
          },
          async readTextAttachment(sessionId, ref, signal) {
            signal.throwIfAborted()
            const attachment = await scope.remote.zotero.resolveAttachment(ref)
            signal.throwIfAborted()
            if (!attachment.ok) throw attachment.error
            const { kind, path, ref: resolvedRef, contentType, parentRef } = attachment.value
            const format = attachmentTextFormat(contentType, path)
            if (kind !== 'file' || !path || resolvedRef !== ref || !format)
              throw new Error(t('unavailable'))
            // Read the whole attachment; the Host enforces `maxFileBytes`.
            const result = await scope.remote.workspaceFiles.readBytes(
              sessionId,
              { path },
              {},
              signal,
            )
            signal.throwIfAborted()
            if (!result.ok) throw result.error
            const file = result.value
            const current = await scope.remote.workspaceFiles.stat(sessionId, { path }, signal)
            signal.throwIfAborted()
            if (!current.ok) throw current.error
            if (
              !file.eof ||
              file.offset !== 0 ||
              file.absolutePath !== current.value.absolutePath ||
              file.version !== current.value.version ||
              (current.value.bytes !== undefined && file.data.length !== current.value.bytes)
            )
              throw Object.assign(new Error('Text attachment changed during the read'), {
                code: 'zotero/text-attachment-changed',
              })
            return { format, parentRef, data: file.data, eof: file.eof }
          },
        }
        const disposeLocale = scope.locale.register('zoteroReaderShell', {
          en: readerShellEn,
          zh: readerShellZh,
        })
        const disposeTab = scope.sidebarRightTabs.register({
          id: TAB_ID,
          kind: READER_TAB_KIND,
          // Harness opens the plan preview in the sidebar during a Reader write.
          keepMounted: true,
          patterns: [READER_TAB_PATTERN],
          canOpen: (address) => readerTarget(address) !== undefined,
          title: (address) => readerTitles.get(address) ?? t('title'),
        })
        const disposeBody = scope.slots.inject('sidebar.right.pane.tab', () =>
          scope.slots.register(
            {
              name: 'sidebar.right.pane.tab',
              key: TAB_ID,
              locale: 'zoteroReader',
              inject: () => face,
            },
            ReaderTabLoader,
          ),
        )
        const disposeTitle = scope.slots.inject('sidebar.right.pane.tab.title', () =>
          scope.slots.register(
            {
              name: 'sidebar.right.pane.tab.title',
              key: TAB_ID,
              locale: 'zoteroReaderShell',
            },
            // A restored tab loses its opener params; fall back to the
            // remembered title, then the host's persisted record title.
            (props) => {
              const { tab } = props.useTabInfo()
              const params = readerNavigationParams(tab.navigation.address, tab.navigation.params)
              return (
                params?.title ??
                readerTitles.get(tab.navigation.address) ??
                tab.title ??
                props.t('title')
              )
            },
          ),
        )
        open = async (
          sessionId,
          location,
          destination,
          signal,
          { evidence, expectedFingerprint, textCitation, bindDownloadedPdf } = {},
        ) => {
          if (location.kind !== 'file' || !location.path) return false
          const pdf = isPdfContentType(location.contentType)
          const format = attachmentTextFormat(location.contentType, location.path)
          if (!pdf && (!format || evidence || expectedFingerprint)) return false
          if (textCitation && format !== textCitation.documentType) return false
          const readAccess = scope.remoteAccess.source(
            'session',
            sessionId,
            'workspaceFiles/readBytes',
          )
          const resolveAccess = scope.remoteAccess.source(
            'session',
            sessionId,
            'zotero/resolveAttachment',
          )
          if (!readAccess.getSnapshot() || !resolveAccess.getSnapshot()) return false
          const address = readerAttachmentAddress(sessionId, location.ref, location.contentType)
          if (!readerTarget(address)) return false
          try {
            const [runtime, ui] = await Promise.all([pdf ? loadReaderPdf() : undefined, loadUi()])
            signal.throwIfAborted()
            if (
              !active ||
              !readAccess.getSnapshot() ||
              !resolveAccess.getSnapshot() ||
              (pdf && typeof runtime?.mountPdf !== 'function') ||
              typeof ui?.ReaderTab !== 'function'
            )
              return false
            // Remembered before the open so the layout captures this title, not the fallback.
            const title =
              location.title.trim() && (!pdf || !/^pdf$/i.test(location.title.trim()))
                ? location.title.trim()
                : location.path.split(/[\\/]/).pop() || t('title')
            readerTitles.remember(address, title)
            bindDownloadedPdf?.(address)
            scope.sidebarRight.openResourceIn(sessionId, address, {
              destination,
              params: {
                title,
                ...(evidence === undefined
                  ? {}
                  : 'artifactRegion' in evidence
                    ? { artifactEvidence: evidence }
                    : 'quote' in evidence
                      ? { evidenceQuote: evidence }
                      : { position: evidence }),
                ...(expectedFingerprint === undefined ? {} : { expectedFingerprint }),
                ...(textCitation && { textCitation }),
              },
            })
            return true
          } catch {
            signal.throwIfAborted()
            return false
          }
        }
        openNote = async (sessionId, ref, title, signal, noteVersion, noteQuote, noteRange) => {
          const access = scope.remoteAccess.source('session', sessionId, 'zotero/readerNote')
          const address = readerAddress(sessionId, ref, 'note')
          if (!readerTarget(address) || !access.getSnapshot()) return false
          try {
            const ui = await loadUi()
            signal.throwIfAborted()
            if (!active || !access.getSnapshot() || typeof ui?.ReaderTab !== 'function')
              return false
            readerTitles.remember(address, title)
            scope.sidebarRight.openResourceIn(sessionId, address, {
              destination: 'sidebar',
              params: { title, noteVersion, noteQuote, noteRange },
            })
            return true
          } catch {
            signal.throwIfAborted()
            return false
          }
        }
        const openCitation = async (
          sessionId: SessionId,
          citation: HistoricalCitation,
          signal: AbortSignal,
        ) => {
          if ('artifactId' in citation) {
            const access = scope.remoteAccess.source(
              'session',
              sessionId,
              'zotero/documentArtifact',
            )
            if (!active || signal.aborted || !access.getSnapshot()) return false
            const {
              artifactId,
              attachmentRef,
              fingerprint,
              textRange,
              textPrefix,
              textLane,
              title,
            } = citation
            scope.sidebarRight.openResourceIn(
              sessionId,
              parsedArtifactTabAddress({ sessionId, artifactId }),
              {
                destination: 'sidebar',
                params: {
                  title,
                  parsedPassage: {
                    attachmentRef,
                    fingerprint,
                    textRange,
                    textPrefix,
                    ...(textLane && { textLane }),
                  },
                },
              },
            )
            return true
          }
          if ('noteRef' in citation)
            return (
              (await openNote?.(
                sessionId,
                citation.noteRef,
                citation.title,
                signal,
                citation.noteVersion,
              )) ?? false
            )
          const resolveAccess = scope.remoteAccess.source(
            'session',
            sessionId,
            'zotero/resolveAttachment',
          )
          if (signal.aborted || !active || !resolveAccess.getSnapshot()) return false
          const resolved = await scope.remote.zotero.resolveAttachment(citation.attachmentRef)
          if (
            !resolved.ok ||
            resolved.value.ref !== citation.attachmentRef ||
            signal.aborted ||
            !active ||
            !resolveAccess.getSnapshot()
          )
            return false
          if ('textRange' in citation) {
            const { documentType, textRange, fingerprint, textPrefix } = citation
            return (
              (await open?.(sessionId, resolved.value, 'sidebar', signal, {
                textCitation: { documentType, textRange, fingerprint, textPrefix },
              })) ?? false
            )
          }
          return (
            (await open?.(sessionId, resolved.value, 'sidebar', signal, {
              evidence: citation.artifactRegion
                ? {
                    artifactRegion: citation.artifactRegion,
                    contentFingerprint: citation.fingerprint,
                  }
                : citation.position,
              expectedFingerprint: citation.fingerprint,
            })) ?? false
          )
        }
        const prepareNote: NonNullable<
          Parameters<typeof ReaderTurnCitations>[0]['prepareNote']
        > = async (sessionId, citation, signal) => {
          const details = scope.remoteAccess.source('session', sessionId, 'zotero/readerDetails')
          const write = scope.remoteAccess.source('session', sessionId, 'zotero/readerWriteNote')
          if (!active || !details.getSnapshot() || !write.getSnapshot()) return
          const item = await face.details(
            { sessionId, ref: citation.attachmentRef, offset: 0 },
            signal,
          )
          if (!item.noteWriteEnabled) return
          const ui = await loadUi()
          signal.throwIfAborted()
          if (!active || !details.getSnapshot() || !write.getSnapshot() || !ui?.ReaderNoteMutation)
            return
          return {
            ref: item.ref,
            title: item.title,
            Editor: ui.ReaderNoteMutation,
            drafts: readerDrafts,
            t: scope.locale.bind('zoteroReader'),
            write: face.writeNote,
          }
        }
        const disposeCitations = scope.slots.inject('conversation.chat.turnTail', () =>
          scope.slots.register(
            {
              name: 'conversation.chat.turnTail',
              id: 'zotero.readerCitations',
              locale: 'zoteroReaderShell',
              inject: () => ({
                loadUi,
                openCitation,
                prepareNote,
                citationCache: readerCitations,
              }),
            },
            ReaderTurnCitationLoader,
          ),
        )
        return () => {
          active = false
          rememberTitles = () => {}
          resetHistory = () => {}
          persistenceOf = (snapshot) => (snapshot.length === 0 ? 'empty' : 'stored')
          open = undefined
          openNote = undefined
          stopConfig()
          globalThis.removeEventListener?.('storage', refreshStorage)
          visitStore.set([])
          disposeCitations()
          disposeTitle()
          disposeBody()
          disposeTab()
          readerPdfFiles.dispose()
          readerCitations.dispose()
          readerTitles.dispose()
          readerDrafts.dispose()
          disposeUiLocale?.()
          disposeLocale()
        }
      }),
    )
  })
  const opener: ReaderOpener = async (...args) => (await open?.(...args)) ?? false
  const noteOpener: ReaderNoteOpener = async (...args) => (await openNote?.(...args)) ?? false
  return { open: opener, openNote: noteOpener, visits }
}

interface ReaderOpenOptions {
  readonly bindDownloadedPdf?: (address: string) => void
  readonly evidence?: PdfEvidenceTarget
  readonly expectedFingerprint?: string
  readonly textCitation?: Pick<
    HistoricalTextCitation,
    'documentType' | 'textRange' | 'fingerprint' | 'textPrefix'
  >
}

export type ReaderOpener = (
  sessionId: SessionId,
  location: ZoteroAttachmentLocationView,
  destination: NonNullable<SidebarRightOpenResourceOptions['destination']>,
  signal: AbortSignal,
  options?: ReaderOpenOptions,
) => Promise<boolean>

export type ReaderNoteOpener = (
  sessionId: SessionId,
  ref: string,
  title: string,
  signal: AbortSignal,
  noteVersion?: number,
  noteQuote?: string,
  noteRange?: TextRange,
) => Promise<boolean>
