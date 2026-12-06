/** Cordis service for the optional Zotero Reader component. */
import type { Context } from '@deepseek-ai/cordis'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import {
  ZOTERO_READER_SERVICE_KEY,
  ZOTERO_SETTINGS_NAMESPACE,
  type ZoteroItemDetailView,
  type ZoteroLibraryWriteResultView,
  type ZoteroReaderAnnotationsRequest,
  type ZoteroReaderAnnotationsView,
  type ZoteroReaderCreateAnnotationsRequest,
  type ZoteroReaderCreateAnnotationsView,
  type ZoteroReaderDeleteAnnotationRequest,
  type ZoteroReaderDetailsRequest,
  type ZoteroReaderNoteRequest,
  type ZoteroReaderNoteView,
  type ZoteroReaderPdfDigestRequest,
  type ZoteroReaderTranslateRequest,
  type ZoteroReaderWriteNoteRequest,
  type ZoteroReaderUpdateAnnotationRequest,
} from '../contract.js'
import {
  domainCall,
  invalid,
  ZOTERO_INVALID_ARGUMENT,
  ZOTERO_FILE_UNREADABLE,
  ZoteroError,
  ZOTERO_NOT_FOUND,
  ZOTERO_UNEXPECTED,
  ZOTERO_WRITE_CONFLICT,
  requireNonBlank,
} from '../errors.js'
import { ZOTERO_CHILD_PAGE_ROWS, ZOTERO_READER_NOTE_TEXT_CHARS } from '../constants.js'
import { childPageViewOf, itemRequestOf, itemViewOf } from '../library-views.js'
import { executeZoteroSessionWrite, requireZoteroWriteSession } from '../library-write.js'
import { noteTextRuns } from '../local/note-text-edits.js'
import { formatRef, parseSupportedRef, requireWritableRef } from '../refs.js'
import { requireZoteroService } from '../service.js'
import { LruTtlCache } from '../ttl-cache.js'
import { measurePerformance } from '../diagnostics.js'
import { WRITE_PLAN_LIBRARY_LINE } from '../write-approval.js'
import { planValue } from '../write-plan.js'
import { translateExcerpt } from './translation.js'
import { readerPdfDigest } from './pdf-digest.js'
import { ConcurrencyGate } from '../concurrency.js'
import {
  ReaderConfigSchema,
  readerTranslationPreferences,
  resolveReaderConfig,
  type ReaderConfig,
  type ResolvedReaderConfig,
} from './config.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    reader: ReaderService
  }
}

function requireReaderAccess(
  ctx: Context,
  sessionId: string,
  method: 'readerAnnotations' | 'readerDetails' | 'readerTitle' | 'readerNote' | 'readerTranslate',
) {
  if (ctx.get('remoteAccess')?.allows({ kind: 'session', id: SessionId(sessionId) })) return
  throw new RemoteError('remote-access/denied', 'Zotero Reader is unavailable in this session.', {
    action: `zotero/${method}`,
    reason: 'no-allow',
  })
}

/** Owner Remote invocations write directly; the plan is unused without a review card. */
function ownerWriteCall(ctx: Context, signal: AbortSignal, name: string) {
  if (
    ctx.invocation?.peer.principal.kind !== 'owner' ||
    !requireZoteroService(ctx, signal).config.userWriteEnabled
  )
    throw new RemoteError('remote-access/denied', 'Direct Zotero writes are unavailable.', {
      action: `zotero/${name}`,
      reason: 'no-allow',
    })
  return {
    exec: { agent: undefined as never, signal, name },
    plan: '',
    source: 'owner-submitted' as const,
  }
}

/** Resolve the write authority: owner submissions write directly, agent sessions need approval. */
async function readerWriteAuthorization(
  ctx: Context,
  sessionId: string,
  action:
    | 'zotero/readerWriteNote'
    | 'zotero/readerUpdateAnnotation'
    | 'zotero/readerCreateAnnotations'
    | 'zotero/readerDeleteAnnotation',
  signal: AbortSignal,
) {
  const service = requireZoteroService(ctx, signal)
  if (ctx.invocation?.peer.principal.kind === 'owner') {
    ownerWriteCall(ctx, signal, action.slice('zotero/'.length))
    return { service, agent: undefined as never, direct: true }
  }
  const { agent } = await requireZoteroWriteSession(ctx, sessionId, action, signal)
  return { service, agent, direct: false }
}

async function verifyReaderPdfIdentity(
  reader: Pick<ReaderService, 'readerPdfDigest'>,
  sessionId: SessionId,
  file: ZoteroReaderCreateAnnotationsRequest['file'],
  signal: AbortSignal,
): Promise<void> {
  const current = await reader.readerPdfDigest(
    {
      sessionId,
      path: file.path,
      absolutePath: file.absolutePath,
      version: file.version,
      length: file.length,
    },
    signal,
  )
  if (current !== file.fingerprint)
    throw new ZoteroError(
      'The PDF changed after the annotation was reviewed.',
      ZOTERO_FILE_UNREADABLE,
    )
}

/**
 * Resolve the pinned excerpt route outside the service instance. Remote
 * methods run through a traceable Proxy, which fails ECMAScript #private
 * brand checks before the method body.
 */
function excerptModelRoute(config: ResolvedReaderConfig) {
  const preferences = readerTranslationPreferences(config)
  if (preferences.invalidRoute)
    invalid('Set both translationProvider and translationModel, or clear both.')
  return preferences.route
}

export class ReaderService extends TypertRemoteService {
  static readonly Config = ReaderConfigSchema
  static readonly inject = ['zotero']
  private readonly parentRefs = new LruTtlCache<{ ref: string; offset: number; fetchedAt: number }>(
    128,
    30_000,
  )
  private parentCacheCore?: ReturnType<typeof requireZoteroService>['diagnostics']
  private readonly digestSlots = new ConcurrencyGate(4)
  private readonly digestLifetime = new AbortController()
  private readonly digests = new Set<Promise<string>>()

  constructor(
    ctx: Context,
    public config: ReaderConfig = {},
  ) {
    super(ctx, ZOTERO_READER_SERVICE_KEY, { namespace: ZOTERO_SETTINGS_NAMESPACE })
    ctx.effect(() => () => this.parentRefs.clear(), 'zotero: reader parent cache teardown')
    ctx.effect(
      () => async () => {
        this.digestLifetime.abort()
        await Promise.allSettled(this.digests)
      },
      'zotero: reader PDF digests teardown',
    )
  }

  get currentConfig(): ResolvedReaderConfig {
    return resolveReaderConfig(this.config)
  }

  async readerPdfDigest(
    request: ZoteroReaderPdfDigestRequest,
    signal: AbortSignal,
  ): Promise<string> {
    const lifetime = AbortSignal.any([signal, this.digestLifetime.signal])
    const operation = domainCall(async () => {
      const release = await this.digestSlots.acquire(lifetime)
      try {
        return await readerPdfDigest(this.ctx, request, lifetime)
      } finally {
        release()
      }
    })
    this.digests.add(operation)
    try {
      return await operation
    } finally {
      this.digests.delete(operation)
    }
  }

  async readerDetails(
    { sessionId, ref, offset, notesOffset = 0 }: ZoteroReaderDetailsRequest,
    signal: AbortSignal,
  ): Promise<ZoteroItemDetailView> {
    return await domainCall(async () => {
      signal.throwIfAborted()
      try {
        requireReaderAccess(this.ctx, sessionId, 'readerDetails')
      } catch (error) {
        this.parentRefs.clear()
        throw error
      }
      const core = requireZoteroService(this.ctx, signal)
      // Cordis returns a fresh service proxy for each injection read.
      if (this.parentCacheCore !== core.diagnostics) {
        this.parentRefs.clear()
        this.parentCacheCore = core.diagnostics
      }
      const attachmentRef = parseSupportedRef(ref, ['attachment'])
      const cacheKey = JSON.stringify([sessionId, formatRef(attachmentRef)])
      const readParent = (parentRef: string) =>
        measurePerformance(core.diagnostics?.sink, 'reader.details.parent', () =>
          core.get(
            itemRequestOf({
              ref: parentRef,
              include: ['attachments', 'notes'],
              childPages: {
                attachments: { offset, limit: ZOTERO_CHILD_PAGE_ROWS },
                notes: { offset: notesOffset, limit: ZOTERO_CHILD_PAGE_ROWS },
              },
            }),
            signal,
          ),
        )
      const view = (item: Awaited<ReturnType<typeof readParent>>) => ({
        ...itemViewOf(item),
        ...((core.config.writeEnabled || core.config.userWriteEnabled) &&
        attachmentRef.library.type === 'user'
          ? { noteWriteEnabled: true }
          : {}),
      })
      const cached = this.parentRefs.get(cacheKey)
      const includesAttachment = (item: Awaited<ReturnType<typeof readParent>>) =>
        item.attachments?.items.some(
          ({ ref }) => parseSupportedRef(ref, ['attachment']).key === attachmentRef.key,
        ) === true
      if (cached?.offset === offset) {
        const parent = parseSupportedRef(cached.ref, ['item'])
        const result = await readParent(
          formatRef({
            ...parent,
            serverId: attachmentRef.serverId,
          }),
        ).catch((error: unknown) => {
          if (error instanceof ZoteroError && error.code === ZOTERO_NOT_FOUND) return undefined
          throw error
        })
        // The fresh child page proves the cached parent still owns this attachment.
        if (
          result !== undefined &&
          result.serverId === parent.serverId &&
          includesAttachment(result)
        )
          return view(result)
        this.parentRefs.delete(cacheKey)
      }
      const attachment = await measurePerformance(
        core.diagnostics?.sink,
        'reader.details.attachment',
        () => core.get({ ref: attachmentRef, include: new Set(), includeParentRef: true }, signal),
      )
      if (cached !== undefined && attachment.parentRef !== cached.ref)
        this.parentRefs.delete(cacheKey)
      if (!attachment.parentRef) return itemViewOf(attachment)
      const item = await readParent(attachment.parentRef)
      signal.throwIfAborted()
      if (
        attachment.serverId !== undefined &&
        this.parentCacheCore === core.diagnostics &&
        includesAttachment(item)
      )
        this.parentRefs.set(cacheKey, { ref: attachment.parentRef, offset, fetchedAt: Date.now() })
      return view(item)
    })
  }

  async readerTitle(
    { sessionId, ref }: import('../contract.js').ZoteroReaderTitleRequest,
    signal: AbortSignal,
  ): Promise<string> {
    return await domainCall(async () => {
      signal.throwIfAborted()
      requireReaderAccess(this.ctx, sessionId, 'readerTitle')
      const core = requireZoteroService(this.ctx, signal)
      const attachment = await core.get(
        { ref: parseSupportedRef(ref, ['attachment']), include: new Set(), includeParentRef: true },
        signal,
      )
      signal.throwIfAborted()
      const item = attachment.parentRef
        ? await core.get(itemRequestOf({ ref: attachment.parentRef, include: [] }), signal)
        : attachment
      signal.throwIfAborted()
      requireReaderAccess(this.ctx, sessionId, 'readerTitle')
      return item.title.slice(0, 500)
    })
  }

  async readerNote(
    { sessionId, ref }: ZoteroReaderNoteRequest,
    signal: AbortSignal,
  ): Promise<ZoteroReaderNoteView> {
    return await domainCall(async () => {
      signal.throwIfAborted()
      requireReaderAccess(this.ctx, sessionId, 'readerNote')
      const core = requireZoteroService(this.ctx, signal)
      const item = parseSupportedRef(ref, ['item'])
      const note = await core.get({ ref: item, include: new Set(), includeNoteHtml: true }, signal)
      if (note.itemType !== 'note')
        throw new ZoteroError('The target item is not a Zotero note.', ZOTERO_INVALID_ARGUMENT)
      const text = note.noteBody?.text ?? ''
      const runs =
        core.config.userWriteEnabled &&
        item.library.type === 'user' &&
        item.library.id === 0 &&
        note.version !== undefined &&
        note.noteHtml !== undefined
          ? noteTextRuns(note.noteHtml).map(({ offset, text }) => ({ offset, text }))
          : []
      return {
        ref: note.ref,
        title: note.title,
        ...(note.noteHtml === undefined ? {} : { html: note.noteHtml }),
        ...(note.version === undefined ? {} : { version: note.version }),
        ...(runs.length === 0 ? {} : { editableRuns: runs }),
        text: text.slice(0, ZOTERO_READER_NOTE_TEXT_CHARS),
        truncated: note.noteBody?.truncated === true || text.length > ZOTERO_READER_NOTE_TEXT_CHARS,
      }
    })
  }

  async readerTranslate(
    request: ZoteroReaderTranslateRequest,
    signal: AbortSignal,
  ): Promise<string> {
    return await domainCall(async () => {
      signal.throwIfAborted()
      requireReaderAccess(this.ctx, request.sessionId, 'readerTranslate')
      return await translateExcerpt(
        this.ctx,
        request,
        signal,
        excerptModelRoute(this.currentConfig),
      )
    })
  }

  async readerWriteNote(
    request: ZoteroReaderWriteNoteRequest,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall<ZoteroLibraryWriteResultView>(async () => {
      const { sessionId, ref, operation } = request
      const direct = this.ctx.invocation?.peer.principal.kind === 'owner'
      const service = requireZoteroService(this.ctx, signal)
      const authorization = direct
        ? ownerWriteCall(this.ctx, signal, 'readerWriteNote')
        : await requireZoteroWriteSession(this.ctx, sessionId, 'zotero/readerWriteNote', signal)
      const agent = 'agent' in authorization ? authorization.agent : (undefined as never)
      const item = requireWritableRef(parseSupportedRef(ref, ['item']), ['item'])
      const exec = { agent, signal, name: `zotero_reader_${operation}_note` }
      try {
        const result =
          operation === 'create'
            ? await service.createNote(
                { parentItem: item, markdown: requireNonBlank('markdown', request.markdown) },
                {
                  exec,
                  ...(direct ? { source: 'owner-submitted' as const } : {}),
                  plan: [
                    '**Create a linked Zotero note**',
                    WRITE_PLAN_LIBRARY_LINE,
                    `- Parent: ${planValue(ref)}`,
                    `- Markdown: ${planValue(request.markdown.trim())}`,
                  ].join('\n'),
                },
              )
            : await service.modifyNote(
                {
                  ...(request.operation === 'edit'
                    ? { operation: request.operation, edits: request.edits }
                    : request.operation === 'replace'
                      ? { operation: request.operation, markdown: request.markdown }
                      : { operation: request.operation }),
                  expectedVersion: request.expectedVersion,
                  item,
                },
                {
                  exec,
                  ...(direct ? { source: 'owner-submitted' as const } : {}),
                  ...(operation === 'delete' ? { risk: 'irreversible-delete' as const } : {}),
                  plan: [
                    operation === 'delete'
                      ? '**Permanently delete a Zotero note**'
                      : operation === 'replace'
                        ? '**Replace Zotero note text**'
                        : '**Edit Zotero note text**',
                    WRITE_PLAN_LIBRARY_LINE,
                    `- Note: ${planValue(ref)}`,
                    `- Expected version: ${request.expectedVersion}`,
                    ...(request.operation === 'replace'
                      ? [`- Markdown: ${planValue(request.markdown.trim())}`]
                      : []),
                    ...(request.operation === 'edit'
                      ? request.edits.map(({ offset, text, format, formatRange, formatting }) => {
                          const formats =
                            formatting?.map(({ format: name, range }) =>
                              range
                                ? `${name}[${range.start}, ${range.end}): ${planValue(text.slice(range.start, range.end))}`
                                : name,
                            ) ??
                            (format === undefined
                              ? []
                              : [
                                  formatRange
                                    ? `${format}[${formatRange.start}, ${formatRange.end}): ${planValue(text.slice(formatRange.start, formatRange.end))}`
                                    : format,
                                ])
                          const summary = formats.length === 0 ? '' : ` (${formats.join(', ')})`
                          return `- Text at offset ${offset}${summary}: ${planValue(text)}`
                        })
                      : []),
                  ].join('\n'),
                },
              )
        if (result.kind === 'declined')
          return { kind: 'declined', operation, ref, message: 'Note write was declined.' }
        if (result.kind === 'committed-unverified')
          return {
            kind: 'committed-unverified',
            operation,
            ...(result.ref ? { ref: result.ref } : { ref }),
            ...(result.key ? { key: result.key } : {}),
            ...(result.serverId ? { serverId: result.serverId } : {}),
            message: `Check the note in Zotero before submitting another write. ${result.ref ?? ref}`,
          }
        return {
          kind: 'applied',
          operation,
          ref: result.ref,
          ...('key' in result && typeof result.key === 'string' ? { key: result.key } : {}),
          ...('serverId' in result && typeof result.serverId === 'string'
            ? { serverId: result.serverId }
            : {}),
          message: `${operation === 'delete' ? 'Deleted' : 'Saved'} ${result.ref}.`,
        }
      } catch (error) {
        if (
          error instanceof ZoteroError &&
          (error.code === ZOTERO_WRITE_CONFLICT || error.code === ZOTERO_NOT_FOUND)
        )
          return { kind: 'failed', operation, ref, code: error.code, message: error.message }
        throw error
      }
    })
  }

  async readerAnnotations(
    request: ZoteroReaderAnnotationsRequest,
    signal: AbortSignal,
  ): Promise<ZoteroReaderAnnotationsView> {
    return await domainCall(async () => {
      signal.throwIfAborted()
      requireReaderAccess(this.ctx, request.sessionId, 'readerAnnotations')
      const core = requireZoteroService(this.ctx, signal)
      const ref = parseSupportedRef(request.ref, ['attachment'])
      const children = await core.childPage(
        {
          ref,
          kind: 'annotations',
          includeAnnotationPosition: true,
          offset: request.offset,
          limit: request.limit,
        },
        signal,
      )
      const result = childPageViewOf(children)
      if (result.kind !== 'annotations')
        throw new ZoteroError('Zotero returned an unexpected child listing.', ZOTERO_UNEXPECTED)
      return {
        ...result.page,
        userWriteEnabled:
          core.config.userWriteEnabled && ref.library.type === 'user' && ref.library.id === 0,
      }
    })
  }

  async readerUpdateAnnotation(
    { sessionId, ...args }: ZoteroReaderUpdateAnnotationRequest,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall(async () => {
      const annotation = requireWritableRef(parseSupportedRef(args.ref, ['annotation']), [
        'annotation',
      ])
      if (this.ctx.invocation?.peer.principal.kind === 'owner') {
        const { service } = await readerWriteAuthorization(
          this.ctx,
          sessionId,
          'zotero/readerUpdateAnnotation',
          signal,
        )
        const result = await service.updateItem(
          {
            item: annotation,
            expectedVersion: args.expectedVersion,
            set: args.set,
            ...(args.tagChanges ? { tagChanges: args.tagChanges } : {}),
          },
          {
            exec: { agent: undefined as never, signal, name: 'zotero_reader_update_annotation' },
            plan: '',
            source: 'owner-submitted',
          },
        )
        if (result.kind === 'declined')
          return {
            kind: 'declined',
            operation: 'updateAnnotation',
            ref: args.ref,
            message: 'Annotation update was declined.',
          }
        if (result.kind === 'committed-unverified')
          return {
            kind: 'committed-unverified',
            operation: 'updateAnnotation',
            ref: result.ref ?? args.ref,
            ...(result.serverId ? { serverId: result.serverId } : {}),
            message: `Check ${result.ref ?? args.ref} in Zotero before another write.`,
          }
        return {
          kind: 'applied',
          operation: 'updateAnnotation',
          ref: result.ref,
          ...('serverId' in result && typeof result.serverId === 'string'
            ? { serverId: result.serverId }
            : {}),
          message: `Saved ${result.ref}.`,
        }
      }
      const result = await executeZoteroSessionWrite(
        this.ctx,
        sessionId,
        'zotero/readerUpdateAnnotation',
        'zotero_update_item',
        args,
        signal,
      )
      return { ...result, operation: 'updateAnnotation', ref: args.ref }
    })
  }

  async readerCreateAnnotations(
    { sessionId, ref, file, ...input }: ZoteroReaderCreateAnnotationsRequest,
    signal: AbortSignal,
  ): Promise<ZoteroReaderCreateAnnotationsView> {
    return await domainCall<ZoteroReaderCreateAnnotationsView>(async () => {
      const { agent, service, direct } = await readerWriteAuthorization(
        this.ctx,
        sessionId,
        'zotero/readerCreateAnnotations',
        signal,
      )
      const attachment = parseSupportedRef(ref, ['attachment'])
      const result = await service.createAnnotations(
        { ...input, attachment },
        {
          exec: { agent, signal, name: 'zotero_reader_create_annotations' },
          ...(direct ? { source: 'owner-submitted' as const } : {}),
          plan: [
            `**Create ${input.pages.length} PDF ${input.type} annotations**`,
            WRITE_PLAN_LIBRARY_LINE,
            `- Attachment: ${planValue(ref)}`,
            `- Verified PDF version: ${planValue(file.fingerprint)}`,
            `- Color: ${planValue(input.color.toLowerCase())}`,
            ...(input.comment?.trim()
              ? [`- Comment on each annotation: ${planValue(input.comment.trim().normalize())}`]
              : []),
            ...input.pages.map(
              ({ pageIndex, pageLabel, text }) =>
                `- Physical page ${pageIndex + 1} (${planValue(pageLabel.trim().normalize() || String(pageIndex + 1))}): ${planValue(text.trim().normalize())}`,
            ),
          ].join('\n'),
        },
        async (writeSignal) => {
          const resolved = await service.resolveAttachment(ref, writeSignal)
          if (
            resolved.kind !== 'file' ||
            resolved.path !== file.absolutePath ||
            resolved.ref !== formatRef(attachment)
          )
            throw new ZoteroError(
              'The selected PDF does not match the target Zotero attachment.',
              ZOTERO_FILE_UNREADABLE,
            )
          await verifyReaderPdfIdentity(this, SessionId(sessionId), file, writeSignal)
        },
      )
      if ('kind' in result) return { kind: 'declined' }
      return {
        kind: 'settled',
        operation: 'createAnnotations',
        attachmentRef: formatRef({ ...attachment, serverId: result.serverId }),
        serverId: result.serverId,
        pages: input.pages.map(({ pageIndex }, index) => {
          const created = result.created.find((entry) => entry.index === index)
          if (created) return { pageIndex, status: 'applied', ref: created.ref }
          const failed = result.failed.find((entry) => entry.index === index)
          if (failed) return { pageIndex, status: 'failed', message: failed.message }
          const unverified = result.unverified.find((entry) => entry.index === index)
          return {
            pageIndex,
            status: 'committed-unverified',
            ...(unverified?.ref ? { ref: unverified.ref } : {}),
          }
        }),
      }
    })
  }

  async readerDeleteAnnotation(
    { sessionId, ref, expectedVersion }: ZoteroReaderDeleteAnnotationRequest,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall<ZoteroLibraryWriteResultView>(async () => {
      const { agent, service, direct } = await readerWriteAuthorization(
        this.ctx,
        sessionId,
        'zotero/readerDeleteAnnotation',
        signal,
      )
      const annotation = requireWritableRef(parseSupportedRef(ref, ['annotation']), ['annotation'])
      try {
        const result = await service.deleteAnnotation(
          { annotation, expectedVersion },
          {
            exec: { agent, signal, name: 'zotero_reader_delete_annotation' },
            ...(direct ? { source: 'owner-submitted' as const } : {}),
            risk: 'irreversible-delete',
            plan: [
              '**Permanently delete a Zotero PDF annotation**',
              WRITE_PLAN_LIBRARY_LINE,
              `- Annotation: ${planValue(ref)}`,
              `- Expected version: ${expectedVersion}`,
            ].join('\n'),
          },
        )
        if (result.kind === 'declined')
          return {
            kind: 'declined',
            operation: 'deleteAnnotation',
            ref,
            message: 'Annotation deletion was declined.',
          }
        if (result.kind === 'committed-unverified')
          return {
            kind: 'committed-unverified',
            operation: 'deleteAnnotation',
            ref: result.ref ?? ref,
            ...(result.serverId ? { serverId: result.serverId } : {}),
            message: `Deletion may have committed. Check the annotation in Zotero before submitting another write. ${result.ref ?? ref}`,
          }
        return {
          kind: 'applied',
          operation: 'deleteAnnotation',
          ref: result.ref,
          ...('serverId' in result && typeof result.serverId === 'string'
            ? { serverId: result.serverId }
            : {}),
          message: `Deleted ${result.ref}.`,
        }
      } catch (error) {
        if (
          error instanceof ZoteroError &&
          (error.code === ZOTERO_WRITE_CONFLICT || error.code === ZOTERO_NOT_FOUND)
        )
          return {
            kind: 'failed',
            operation: 'deleteAnnotation',
            ref,
            code: error.code,
            message: error.message,
          }
        throw error
      }
    })
  }
}

export default ReaderService
