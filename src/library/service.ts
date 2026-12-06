import type {} from '@deepseek-ai/dsh-fs'
import { dshCachePath } from '@deepseek-ai/dsh-home-paths'
import { pathToFileURL } from 'node:url'
import { PdfReadingFiles } from './pdf-files.js'
import { UrlPdfReader } from './url-pdf.js'
import { JournalMetrics } from './journal-metrics.js'
import { closePinnedQuietly } from '../transport/network.js'
import {
  dnsAddressResolver,
  createPinnedDispatcher,
  createPublicDispatcher,
  egressRouteFor,
  publicFetch,
} from '../transport/connections.js'
import {
  zoteroJournalMetricsRequestSchema,
  zoteroReadUrlPdfRequestSchema,
  zoteroReleaseUrlPdfSchema,
} from '../wire-schemas.js'
import type { ZoteroUrlPdfView } from '../contract.js'
import type { ZoteroAttachmentLocationView } from '../contract.js'
/**
 * Cordis Service plugin providing `ctx.zoteroLibrary` and its Typert remote
 * endpoints: browse, collection path, search, item detail, citation/BibTeX
 * export, approved writes, and URL PDF read/release.
 *
 * @module dsh-zotero/library/service
 */

import type {
  ZoteroCollectionPathRequestView,
  ZoteroCollectionPathResultView,
} from '../contract.js'

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-settings'
import { RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { isOwnConfigFiber } from '../service-lifecycle.js'
import {
  domainCall,
  invalid,
  ZoteroError,
  ZOTERO_FILE_UNREADABLE,
  ZOTERO_URL_PDF_DISABLED,
} from '../errors.js'
import { assertExportRefsWithinCap } from '../export-limits.js'
import {
  browseRequestOf,
  browseViewOf,
  childPageRequestOf,
  childPageViewOf,
  exportRequestOf,
  exportViewOf,
  itemRequestOf,
  itemViewOf,
  searchOptionsOf,
  searchRequestOf,
  searchViewOf,
} from '../library-views.js'
import { requireZoteroService } from '../service.js'
import {
  ZOTERO_LIBRARY_SERVICE_KEY,
  ZOTERO_SETTINGS_NAMESPACE,
  type ZoteroChildPageView,
  type ZoteroItemDetailView,
  type ZoteroJournalMetricsRefreshView,
  type ZoteroJournalMetricsRequestView,
  type ZoteroJournalMetricsView,
  type ZoteroLibraryBrowseRequestView,
  type ZoteroLibraryBrowseResultView,
  type ZoteroLibraryChildPageRequestView,
  type ZoteroLibraryExportRequestView,
  type ZoteroLibraryExportResultView,
  type ZoteroLibraryWriteItemRequestView,
  type ZoteroLibraryWriteItemTagsRequestView,
  type ZoteroLibraryWriteItemCollectionsRequestView,
  type ZoteroLibraryWriteNoteRequestView,
  type ZoteroLibraryRestoreRequestView,
  type ZoteroLibraryCreateCollectionRequestView,
  type ZoteroLibraryRenameCollectionRequestView,
  type ZoteroLibraryCollectionDeletePreviewRequestView,
  type ZoteroLibraryCollectionDeletePreviewView,
  type ZoteroLibraryDeleteCollectionRequestView,
  type ZoteroLibraryItemTrashPreviewRequestView,
  type ZoteroLibraryItemTrashPreviewView,
  type ZoteroLibraryTrashItemRequestView,
  type ZoteroLibraryCreateItemRequestView,
  type ZoteroLibraryManageSavedSearchRequestView,
  type ZoteroLibraryWriteResultView,
  type ZoteroLibraryItemRequestView,
  type ZoteroLibrarySearchRequestView,
  type ZoteroSearchResultView,
} from '../contract.js'
import { LibraryConfigSchema, resolveLibraryConfig, type LibraryConfig } from './config.js'
import { formatRef, parseSupportedRef, requireWritableRef } from '../refs.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    zoteroLibrary: ZoteroLibraryService
  }
}

/** The library panel's host service: browse, search, item detail, child page, export, and journal metrics. */
export class ZoteroLibraryService extends TypertRemoteService {
  private readonly urlPdf: UrlPdfReader
  private readonly metrics: JournalMetrics
  private readonly pdfFiles = new PdfReadingFiles()
  private readonly reading = new Set<Promise<unknown>>()
  static readonly Config = LibraryConfigSchema
  static readonly inject = ['zotero']

  constructor(
    ctx: Context,
    public config: LibraryConfig = {},
  ) {
    super(ctx, ZOTERO_LIBRARY_SERVICE_KEY, { namespace: ZOTERO_SETTINGS_NAMESPACE })

    resolveLibraryConfig(config)
    this.urlPdf = new UrlPdfReader({
      allowed: () => resolveLibraryConfig(this.config).allowUrlPdfRead,
      resolver: dnsAddressResolver,
      dispatcher: createPinnedDispatcher,
      fetch: publicFetch,
    })
    const direct = createPublicDispatcher()
    this.metrics = new JournalMetrics({
      cacheDirectory: dshCachePath('zotero-journal-metrics', 'v1'),
      onCacheWriteError: () =>
        ctx.logger.warn('Could not save EasyScholar metrics to the host cache.'),
      reference: () => {
        const config = resolveLibraryConfig(this.config)
        return config.journalMetricsEnabled ? config.easyScholarSecretKeyRef : undefined
      },
      credential: async (ref) => (await ctx.get('credentials')?.resolve(ref))?.value,
      fetch: (url, signal) => {
        const route = egressRouteFor(url)
        return publicFetch(url, {
          redirect: 'manual',
          signal,
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          headers: { accept: 'application/json' },
          dispatcher: route.proxied ? route.dispatcher : direct.dispatcher,
        } as RequestInit)
      },
    })
    ctx.on('loader/volatile-update', () => {
      this.urlPdf.revoke()
      this.metrics.sync()
    })
    ctx.on('credentials/reference-updated', (ref) => this.metrics.credentialChanged(ref))
    ctx.effect(() => async () => {
      // Unmounting the row removes the capability the download was granted
      // under: an in-flight URL PDF read is aborted now and settles as the
      // caller's cancellation, not left to its 60-second deadline.
      this.urlPdf.dispose()
      const metricsClosed = this.metrics.dispose().finally(() => closePinnedQuietly(direct))
      await Promise.allSettled([...this.reading])
      await metricsClosed
      await this.pdfFiles.dispose()
    })
    ctx.on('internal/config', (fiber, next) => {
      const raw = next()
      if (isOwnConfigFiber(fiber, ctx.fiber)) resolveLibraryConfig(raw as LibraryConfig)
      return raw
    })

    // Configuration comes from the client's SettingsSection; the framework
    // does not generate a settings page from the schema.
    ctx.inject(['settings'], (settingsCtx) => {
      settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber))
    })
  }

  async journalMetrics(
    request: ZoteroJournalMetricsRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroJournalMetricsView> {
    return await domainCall(() =>
      this.metrics.lookup(zoteroJournalMetricsRequestSchema.parse(request), signal),
    )
  }

  async refreshJournalMetrics(
    _request: Record<string, never>,
    signal: AbortSignal,
  ): Promise<ZoteroJournalMetricsRefreshView> {
    return await domainCall(() => this.metrics.refresh(signal))
  }

  /** Read one existing URL attachment after independent user-reading authorization. */
  async readUrlPdf(request: { ref: string }, signal: AbortSignal): Promise<ZoteroUrlPdfView> {
    const task = domainCall(async () => {
      if (!resolveLibraryConfig(this.config).allowUrlPdfRead)
        throw new ZoteroError(
          'URL PDF reading is disabled in Literature panel settings.',
          ZOTERO_URL_PDF_DISABLED,
        )
      const ref = zoteroReadUrlPdfRequestSchema.parse(request).ref
      const attachment = await requireZoteroService(this.ctx, signal).resolveAttachment(ref, signal)
      return await this.readResolvedUrlPdf(attachment, signal)
    })
    this.reading.add(task)
    try {
      return await task
    } finally {
      this.reading.delete(task)
    }
  }

  private async readResolvedUrlPdf(
    attachment: ZoteroAttachmentLocationView,
    signal: AbortSignal,
  ): Promise<ZoteroUrlPdfView> {
    if (!resolveLibraryConfig(this.config).allowUrlPdfRead)
      throw new ZoteroError(
        'URL PDF reading is disabled in Literature panel settings.',
        ZOTERO_URL_PDF_DISABLED,
      )
    const fs = this.ctx.get('fs')
    if (!fs)
      throw new ZoteroError(
        'The host filesystem required for PDF reading is unavailable.',
        ZOTERO_FILE_UNREADABLE,
      )
    const pdf = await this.urlPdf.read(attachment, signal)
    const file = await this.pdfFiles.stage(pdf.data, signal)
    try {
      const mapped = fs.processPathFromHostPath(file.path)
      if (!mapped)
        throw new ZoteroError(
          'The session filesystem cannot read host PDF files.',
          ZOTERO_FILE_UNREADABLE,
        )
      const target = await fs.resolve(mapped, { signal })
      if (fs.fileUrl(target) !== pathToFileURL(file.path).href)
        throw new ZoteroError(
          'The session filesystem has no verified mapping for this PDF.',
          ZOTERO_FILE_UNREADABLE,
        )
      signal.throwIfAborted()
      if (!resolveLibraryConfig(this.config).allowUrlPdfRead)
        throw new ZoteroError('URL PDF reading permission was revoked.', ZOTERO_URL_PDF_DISABLED)
      return {
        ref: pdf.ref,
        title: pdf.title,
        contentType: pdf.contentType,
        path: fs.processPath(target),
        lease: file.lease,
      }
    } catch (error) {
      await this.pdfFiles.release(file.lease)
      throw error
    }
  }

  async releaseUrlPdf(
    request: { lease: string },
    signal: AbortSignal,
  ): Promise<{ released: true }> {
    signal.throwIfAborted()
    return domainCall(async () => {
      if (!(await this.pdfFiles.release(zoteroReleaseUrlPdfSchema.parse(request).lease)))
        this.ctx.logger.debug('pdf.release.unknown-lease')
      return { released: true }
    })
  }

  /** Apply an explicit, version-bound scalar edit submitted by the panel owner. */
  async writeItem(
    request: ZoteroLibraryWriteItemRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Direct Literature panel writes require an owner Remote invocation.',
          { action: 'zotero/writeItem', reason: 'no-allow' },
        )
      const target = requireWritableRef(parseSupportedRef(request.ref, ['item']), ['item'])
      const result = await requireZoteroService(this.ctx, signal).updateItem(
        {
          item: target,
          expectedVersion: request.expectedVersion,
          set: request.set,
        },
        {
          exec: {
            agent: undefined as never,
            signal,
            name: 'zotero_library_panel_update_item',
          },
          source: 'owner-submitted',
          plan: [
            '**Update Zotero item fields**',
            `- Target: ${request.ref}`,
            `- Version: ${request.expectedVersion}`,
            ...Object.entries(request.set).map(([field, value]) => `- ${field}: ${value}`),
          ].join('\n'),
        },
      )
      if (result.kind === 'declined')
        return {
          kind: 'declined',
          operation: 'update',
          ref: request.ref,
          message: 'Edit declined.',
        }
      if (result.kind === 'committed-unverified')
        return {
          kind: 'committed-unverified',
          operation: 'update',
          ref: result.ref ?? request.ref,
          ...(result.key ? { key: result.key } : {}),
          ...(result.serverId ? { serverId: result.serverId } : {}),
          message: `Verify ${result.ref ?? request.ref} in Zotero before submitting another edit.`,
        }
      return {
        kind: 'applied',
        operation: 'update',
        ref: result.ref,
        serverId: result.serverId,
        message: `Updated ${result.ref}.`,
      }
    })
  }

  /** Apply explicit tag additions or removals from the owner-facing panel. */
  async writeItemTags(
    request: ZoteroLibraryWriteItemTagsRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Direct Literature panel writes require an owner Remote invocation.',
          { action: 'zotero/writeItemTags', reason: 'no-allow' },
        )
      const target = requireWritableRef(parseSupportedRef(request.ref, ['item']), ['item'])
      const result = await requireZoteroService(this.ctx, signal).updateItemTags(
        {
          item: target,
          expectedVersion: request.expectedVersion,
          ...(request.add === undefined ? {} : { add: [...request.add] }),
          ...(request.remove === undefined ? {} : { remove: [...request.remove] }),
        },
        {
          exec: {
            agent: undefined as never,
            signal,
            name: 'zotero_library_panel_update_item_tags',
          },
          source: 'owner-submitted',
          plan: [
            '**Update Zotero item tags**',
            `- Target: ${request.ref}`,
            ...(request.add ?? []).map((tag) => `- Add tag: ${tag}`),
            ...(request.remove ?? []).map((tag) => `- Remove tag: ${tag}`),
          ].join('\n'),
        },
      )
      if (result.kind === 'declined')
        return {
          kind: 'declined',
          operation: 'update',
          ref: request.ref,
          message: 'Tag edit declined.',
        }
      if (result.kind === 'committed-unverified')
        return {
          kind: 'committed-unverified',
          operation: 'update',
          ref: result.ref ?? request.ref,
          ...(result.key ? { key: result.key } : {}),
          ...(result.serverId ? { serverId: result.serverId } : {}),
          message: `Verify ${result.ref ?? request.ref} in Zotero before submitting another edit.`,
        }
      return {
        kind: 'applied',
        operation: 'update',
        ref: result.ref,
        ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
        message: result.unchanged
          ? 'Tags were already up to date.'
          : `Updated tags on ${result.ref}.`,
      }
    })
  }

  /** Apply owner-submitted membership changes using exact collection refs. */
  async writeItemCollections(
    request: ZoteroLibraryWriteItemCollectionsRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Direct Literature panel writes require an owner Remote invocation.',
          { action: 'zotero/writeItemCollections', reason: 'no-allow' },
        )
      const target = requireWritableRef(parseSupportedRef(request.ref, ['item']), ['item'])
      const result = await requireZoteroService(this.ctx, signal).updateItemCollections(
        {
          item: target,
          expectedVersion: request.expectedVersion,
          ...(request.add === undefined ? {} : { add: [...request.add] }),
          ...(request.remove === undefined ? {} : { remove: [...request.remove] }),
        },
        {
          exec: {
            agent: undefined as never,
            signal,
            name: 'zotero_library_panel_update_item_collections',
          },
          source: 'owner-submitted',
          plan: [
            '**Update Zotero item collection membership**',
            `- Item: ${request.ref}`,
            ...(request.add ?? []).map((ref) => `- Add to: ${ref}`),
            ...(request.remove ?? []).map((ref) => `- Remove from: ${ref}`),
          ].join('\n'),
        },
      )
      if (result.kind === 'declined')
        return {
          kind: 'declined',
          operation: 'update',
          ref: request.ref,
          message: 'Collection membership edit declined.',
        }
      if (result.kind === 'committed-unverified')
        return {
          kind: 'committed-unverified',
          operation: 'update',
          ref: result.ref ?? request.ref,
          ...(result.key ? { key: result.key } : {}),
          ...(result.serverId ? { serverId: result.serverId } : {}),
          message: `Verify ${result.ref ?? request.ref} in Zotero before submitting another edit.`,
        }
      return {
        kind: 'applied',
        operation: 'update',
        ref: result.ref,
        ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
        message: result.unchanged
          ? 'Collection membership was already up to date.'
          : `Updated collection membership on ${result.ref}.`,
      }
    })
  }

  /** Create a linked note from an explicit owner action in the Literature panel. */
  async writeNote(
    request: ZoteroLibraryWriteNoteRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Direct Literature panel writes require an owner Remote invocation.',
          { action: 'zotero/writeNote', reason: 'no-allow' },
        )
      const parentItem = requireWritableRef(parseSupportedRef(request.ref, ['item']), ['item'])
      const result = await requireZoteroService(this.ctx, signal).createNote(
        { parentItem, markdown: request.markdown },
        {
          exec: {
            agent: undefined as never,
            signal,
            name: 'zotero_library_panel_create_note',
          },
          source: 'owner-submitted',
          plan: [
            '**Create a linked Zotero note**',
            `- Parent: ${request.ref}`,
            `- Markdown: ${request.markdown.trim()}`,
          ].join('\n'),
        },
      )
      if (result.kind === 'declined')
        return {
          kind: 'declined',
          operation: 'create',
          ref: request.ref,
          message: 'Note creation declined.',
        }
      if (result.kind === 'committed-unverified')
        return {
          kind: 'committed-unverified',
          operation: 'create',
          ...(result.ref ? { ref: result.ref } : {}),
          ...(result.key ? { key: result.key } : {}),
          ...(result.serverId ? { serverId: result.serverId } : {}),
          message: `Note creation may have committed. Check Zotero before submitting another note.`,
        }
      return {
        kind: 'applied',
        operation: 'create',
        ref: result.ref,
        ...(result.key ? { key: result.key } : {}),
        ...(result.serverId ? { serverId: result.serverId } : {}),
        message: `Created ${result.ref}.`,
      }
    })
  }

  /** Restore a Trashed item and its child graph. */
  async restoreItem(
    request: ZoteroLibraryRestoreRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Direct Literature panel writes require an owner Remote invocation.',
          { action: 'zotero/restoreItem', reason: 'no-allow' },
        )
      const item = requireWritableRef(parseSupportedRef(request.ref, ['item']), ['item'])
      const result = await requireZoteroService(this.ctx, signal).restoreItems(
        { items: [item] },
        {
          exec: {
            agent: undefined as never,
            signal,
            name: 'zotero_library_panel_restore_item',
          },
          source: 'owner-submitted',
          plan: [
            '**Restore Zotero item from Trash**',
            `- Item: ${request.ref}`,
            '- Children: entire Zotero item graph',
          ].join('\n'),
          risk: 'mutation',
        },
      )
      if (result.kind === 'declined')
        return {
          kind: 'declined',
          operation: 'update',
          ref: request.ref,
          message: 'Restore declined.',
        }
      const items = [
        ...result.restored.map((entry) => ({
          ref: entry.ref,
          status: entry.restored ? ('restored' as const) : ('unchanged' as const),
        })),
        ...result.unverified.map((entry) => ({
          ref: entry.ref ?? request.ref,
          status: 'committed-unverified' as const,
          message: 'Verify this item graph in Zotero before submitting another restore.',
        })),
        ...result.failed.map((entry) => ({
          ref: entry.ref ?? request.ref,
          status: 'failed' as const,
          message: entry.message,
        })),
      ]
      const kind = result.kind === 'restored' ? 'restored' : result.kind
      return {
        kind,
        operation: 'update',
        ref: request.ref,
        ...(result.serverId ? { serverId: result.serverId } : {}),
        items,
        message:
          kind === 'restored'
            ? `Restored ${items.filter((entry) => entry.status === 'restored').length} item graph node(s).`
            : `Restore ${kind}. Review each item result before retrying.`,
      }
    })
  }

  /** Capture an item's child graph and versions before the owner confirms Trash. */
  async previewItemTrash(
    request: ZoteroLibraryItemTrashPreviewRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryItemTrashPreviewView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Item Trash previews require an owner Remote invocation.',
          { action: 'zotero/previewItemTrash', reason: 'no-allow' },
        )
      const item = requireWritableRef(parseSupportedRef(request.ref, ['item']), ['item'])
      const target = await requireZoteroService(this.ctx, signal).previewItemTrash(item, signal)
      return { target }
    })
  }

  /** Move only the item graph shown in the owner's confirmed Trash preview. */
  async trashItem(
    request: ZoteroLibraryTrashItemRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Direct Literature panel writes require an owner Remote invocation.',
          { action: 'zotero/trashItem', reason: 'no-allow' },
        )
      const target = request.target
      requireWritableRef(parseSupportedRef(target.ref, ['item']), ['item'])
      const result = await requireZoteroService(this.ctx, signal).trashItem(target, {
        exec: { agent: undefined as never, signal, name: 'zotero_library_panel_trash_item' },
        source: 'owner-submitted',
        risk: 'mutation',
        plan: [
          '**Move Zotero item to Trash**',
          `- Exact target: ${target.ref}`,
          `- Zotero instance: ${target.serverId}`,
          `- Item version: ${target.version}`,
          `- Child objects: ${target.descendants.length}`,
          ...target.descendants.map(({ ref, version }) => `- ${ref} (version ${version})`),
        ].join('\n'),
      })
      if (result.kind === 'declined')
        return {
          kind: 'declined',
          operation: 'delete',
          ref: target.ref,
          message: 'Move to Trash declined.',
        }
      const items = [
        ...result.deleted.flatMap((entry) => [
          { ref: entry.ref, status: 'trashed' as const },
          ...entry.children.map((ref) => ({ ref, status: 'trashed' as const })),
        ]),
        ...result.unverified.map((entry) => ({
          ref: entry.ref ?? target.ref,
          status: 'committed-unverified' as const,
          message: 'Verify this item graph in Zotero before submitting another Trash action.',
        })),
        ...result.failed.map((entry) => ({
          ref: entry.ref ?? target.ref,
          status: 'failed' as const,
          message: entry.message,
        })),
      ]
      return {
        kind: result.kind === 'applied' ? 'applied' : result.kind,
        operation: 'delete',
        ref: target.ref,
        ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
        items,
        message:
          result.kind === 'applied'
            ? `Moved ${items.filter((entry) => entry.status === 'trashed').length} item graph node(s) to Trash.`
            : `Trash ${result.kind}. Review each item result before retrying.`,
      }
    })
  }

  /**
   * The exact parent chain of one collection, read fresh under the caller's
   * library version. Read-only and gated on the browse capability, because it
   * walks the same collection endpoints the browse listings do.
   * @param request - the library, the collection ref, and the version to prove.
   * @param signal - caller cancellation.
   * @returns the rows from root to target and the version they were read at.
   */
  async collectionPath(
    request: ZoteroCollectionPathRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroCollectionPathResultView> {
    return domainCall(() => requireZoteroService(this.ctx, signal).collectionPath(request, signal))
  }

  /**
   * The panel's page size is the request's, clamped to the core read bounds:
   * the panel consumes the same provider limits the tools honor, so a lowered
   * `maxBrowseResults`/`maxSearchResults` narrows its pages. The view echoes
   * the effective size for the client's pager.
   */
  async browse(
    request: ZoteroLibraryBrowseRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryBrowseResultView> {
    return await domainCall(async () => {
      const service = requireZoteroService(this.ctx, signal)
      const domain = browseRequestOf(request)
      const limit = Math.min(domain.limit, service.config.maxBrowseResults)
      return browseViewOf(await service.browse({ ...domain, limit }, signal), limit)
    })
  }

  async search(
    request: ZoteroLibrarySearchRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroSearchResultView> {
    return await domainCall(async () => {
      const service = requireZoteroService(this.ctx, signal)
      const domain = searchRequestOf(request)
      const limit = Math.min(domain.limit, service.config.maxSearchResults)
      return searchViewOf(
        await service.search({ ...domain, limit }, signal, searchOptionsOf(request)),
        limit,
      )
    })
  }

  async item(
    request: ZoteroLibraryItemRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroItemDetailView> {
    return await domainCall(async () => {
      const service = requireZoteroService(this.ctx, signal)
      return itemViewOf(await service.get(itemRequestOf(request), signal))
    })
  }

  async childPage(
    request: ZoteroLibraryChildPageRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroChildPageView> {
    return await domainCall(async () => {
      const service = requireZoteroService(this.ctx, signal)
      return childPageViewOf(await service.childPage(childPageRequestOf(request), signal))
    })
  }

  /**
   * Export the requested refs as citations, a bibliography, or a translator
   * format. The panel renders the rendered text only: it takes the provider's
   * text arm through `service.exportText`, so no per-document itemization
   * runs. The live `maxExportRefs` cap refuses an over-long list with the
   * same message the tool uses, and style/locale are forwarded only when the
   * panel supplied them so the export domain's configured defaults apply.
   * The cap check rides `domainCall` so the panel receives the same stable
   * `ZOTERO_INVALID_ARGUMENT` the tool reports, not a generic gateway error.
   */
  async export(
    request: ZoteroLibraryExportRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryExportResultView> {
    return await domainCall(async () => {
      const service = requireZoteroService(this.ctx, signal)
      assertExportRefsWithinCap(request.refs.length, service.config.maxExportRefs, invalid)
      return exportViewOf(await service.exportText(exportRequestOf(request), signal))
    })
  }

  /** Create a collection in the Literature panel. */
  async createCollection(
    request: ZoteroLibraryCreateCollectionRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Direct Literature panel writes require an owner Remote invocation.',
          { action: 'zotero/createCollection', reason: 'no-allow' },
        )
      const result = await requireZoteroService(this.ctx, signal).createCollection(
        {
          name: request.name,
          ...(request.parentRef === undefined ? {} : { parent: request.parentRef }),
        },
        {
          exec: {
            agent: undefined as never,
            signal,
            name: 'zotero_library_panel_create_collection',
          },
          source: 'owner-submitted',
          plan: [
            '**Create Zotero collection**',
            `- Name: ${request.name}`,
            `- Parent: ${request.parentRef ?? 'Personal library root'}`,
          ].join('\n'),
        },
      )
      if (result.kind === 'declined')
        return {
          kind: 'declined',
          operation: 'create',
          message: 'Collection creation declined.',
        }
      if (result.kind === 'committed-unverified')
        return {
          kind: 'committed-unverified',
          operation: 'create',
          ...(result.ref === undefined ? {} : { ref: result.ref }),
          ...(result.key === undefined ? {} : { key: result.key }),
          ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
          message: 'Collection creation may have committed. Check Zotero before submitting again.',
        }
      return {
        kind: 'applied',
        operation: 'create',
        ref: result.ref,
        key: result.key,
        ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
        message: `Created collection ${result.name}.`,
      }
    })
  }

  /** Rename the collection selected in the Literature panel. */
  async renameCollection(
    request: ZoteroLibraryRenameCollectionRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Direct Literature panel writes require an owner Remote invocation.',
          { action: 'zotero/renameCollection', reason: 'no-allow' },
        )
      const ref = requireWritableRef(parseSupportedRef(request.ref, ['collection']), ['collection'])
      const result = await requireZoteroService(this.ctx, signal).updateCollection(
        { collection: ref, name: request.name },
        {
          exec: { agent: undefined as never, signal, name: 'zotero_panel_rename_collection' },
          source: 'owner-submitted',
          plan: [
            '**Rename Zotero collection**',
            `- Target: ${request.ref}`,
            `- New name: ${request.name}`,
          ].join('\n'),
        },
      )
      if (result.kind === 'declined')
        return {
          kind: 'declined',
          operation: 'edit',
          ref: request.ref,
          message: 'Rename declined.',
        }
      if (result.kind === 'committed-unverified')
        return {
          kind: 'committed-unverified',
          operation: 'edit',
          ...(result.ref === undefined ? {} : { ref: result.ref }),
          ...(result.key === undefined ? {} : { key: result.key }),
          ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
          message: 'Collection rename may have committed. Check Zotero before submitting again.',
        }
      return {
        kind: 'applied',
        operation: 'edit',
        ref: result.ref,
        ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
        message: `Renamed collection to ${request.name}.`,
      }
    })
  }

  /** Capture the exact collection subtree before the owner confirms deletion. */
  async previewCollectionDelete(
    request: ZoteroLibraryCollectionDeletePreviewRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryCollectionDeletePreviewView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Collection deletion previews require an owner Remote invocation.',
          { action: 'zotero/previewCollectionDelete', reason: 'no-allow' },
        )
      const collection = requireWritableRef(parseSupportedRef(request.ref, ['collection']), [
        'collection',
      ])
      const target = await requireZoteroService(this.ctx, signal).previewCollectionDelete(
        collection,
        signal,
      )
      return { target }
    })
  }

  /** Delete only the collection subtree shown in the owner's confirmed preview. */
  async deleteCollection(
    request: ZoteroLibraryDeleteCollectionRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Direct Literature panel writes require an owner Remote invocation.',
          { action: 'zotero/deleteCollection', reason: 'no-allow' },
        )
      const target = request.target
      const collection = requireWritableRef(parseSupportedRef(target.ref, ['collection']), [
        'collection',
      ])
      const result = await requireZoteroService(this.ctx, signal).deleteCollection(
        { collection: formatRef(collection), approvedTarget: target },
        {
          exec: { agent: undefined as never, signal, name: 'zotero_panel_delete_collection' },
          source: 'owner-submitted',
          plan: [
            '**Delete Zotero collection subtree**',
            `- Exact target: ${target.ref}`,
            `- Zotero instance: ${target.serverId}`,
            `- Collection version: ${target.version}`,
            `- Library version: ${target.libraryVersion}`,
            `- Descendant collections: ${target.descendants.length}`,
            ...target.descendants.map(({ ref, version }) => `- ${ref} (version ${version})`),
          ].join('\n'),
          risk: 'mutation',
        },
      )
      if (result.kind === 'declined')
        return {
          kind: 'declined',
          operation: 'delete',
          ref: target.ref,
          message: 'Collection deletion declined.',
        }
      if (result.kind === 'committed-unverified')
        return {
          kind: 'committed-unverified',
          operation: 'delete',
          ...(result.ref === undefined ? {} : { ref: result.ref }),
          ...(result.key === undefined ? {} : { key: result.key }),
          ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
          message: 'Collection deletion may have committed. Check Zotero before submitting again.',
        }
      return {
        kind: 'applied',
        operation: 'delete',
        ref: result.ref,
        key: result.key,
        ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
        message: 'Deleted the confirmed collection subtree.',
      }
    })
  }

  /** Create a bibliographic item in the Literature panel. */
  async createItem(
    request: ZoteroLibraryCreateItemRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Direct Literature panel writes require an owner Remote invocation.',
          { action: 'zotero/createItem', reason: 'no-allow' },
        )
      const result = await requireZoteroService(this.ctx, signal).createItem(
        {
          itemType: request.itemType,
          ...(request.title === undefined ? {} : { title: request.title }),
          ...(request.url === undefined ? {} : { url: request.url }),
          ...(request.date === undefined ? {} : { date: request.date }),
          ...(request.doi === undefined ? {} : { doi: request.doi }),
          ...(request.abstractNote === undefined ? {} : { abstractNote: request.abstractNote }),
          ...(request.publicationTitle === undefined
            ? {}
            : { publicationTitle: request.publicationTitle }),
          ...(request.creators === undefined
            ? {}
            : { creators: request.creators.map((creator) => ({ ...creator })) }),
          ...(request.tags === undefined ? {} : { tags: [...request.tags] }),
          ...(request.collections === undefined ? {} : { collections: [...request.collections] }),
        },
        {
          exec: {
            agent: undefined as never,
            signal,
            name: 'zotero_library_panel_create_item',
          },
          source: 'owner-submitted',
          plan: [
            '**Create Zotero item**',
            `- Item type: ${request.itemType}`,
            ...Object.entries(request)
              .filter(([field]) => field !== 'itemType')
              .map(([field, value]) => `- ${field}: ${JSON.stringify(value)}`),
          ].join('\n'),
        },
      )
      if (result.kind === 'declined')
        return {
          kind: 'declined',
          operation: 'create',
          message: 'Item creation declined.',
        }
      if (result.kind === 'committed-unverified')
        return {
          kind: 'committed-unverified',
          operation: 'create',
          ...(result.ref === undefined ? {} : { ref: result.ref }),
          ...(result.key === undefined ? {} : { key: result.key }),
          ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
          message: 'Item creation may have committed. Check Zotero before submitting again.',
        }
      return {
        kind: 'applied',
        operation: 'create',
        ref: result.ref,
        key: result.key,
        ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
        message: `Created ${result.itemType}${result.title ? `: ${result.title}` : ''}.`,
      }
    })
  }

  /** Create, rename, or remove a saved search in the Literature panel. */
  async manageSavedSearch(
    request: ZoteroLibraryManageSavedSearchRequestView,
    signal: AbortSignal,
  ): Promise<ZoteroLibraryWriteResultView> {
    return await domainCall(async () => {
      if (this.ctx.invocation?.peer.principal.kind !== 'owner')
        throw new RemoteError(
          'remote-access/denied',
          'Direct Literature panel writes require an owner Remote invocation.',
          { action: 'zotero/manageSavedSearch', reason: 'no-allow' },
        )
      const service = requireZoteroService(this.ctx, signal)
      const plan =
        request.operation === 'create'
          ? [
              '**Create Zotero saved search**',
              `- Name: ${request.name}`,
              `- Condition: title contains ${request.query}`,
            ].join('\n')
          : [
              `${request.operation === 'rename' ? '**Rename' : '**Delete'} Zotero saved search**`,
              `- Target: ${request.ref}`,
              ...(request.operation === 'rename' ? [`- New name: ${request.name}`] : []),
            ].join('\n')
      const result =
        request.operation === 'create'
          ? await service.createSavedSearch(
              {
                name: request.name,
                conditions: [{ condition: 'title', operator: 'contains', value: request.query }],
              },
              {
                exec: {
                  agent: undefined as never,
                  signal,
                  name: 'zotero_panel_create_saved_search',
                },
                source: 'owner-submitted',
                plan,
              },
            )
          : request.operation === 'rename'
            ? await service.updateSavedSearch(
                {
                  search: requireWritableRef(parseSupportedRef(request.ref, ['search']), [
                    'search',
                  ]),
                  name: request.name,
                },
                {
                  exec: {
                    agent: undefined as never,
                    signal,
                    name: 'zotero_panel_rename_saved_search',
                  },
                  source: 'owner-submitted',
                  plan,
                },
              )
            : await service.deleteSavedSearch(
                {
                  search: requireWritableRef(parseSupportedRef(request.ref, ['search']), [
                    'search',
                  ]),
                },
                {
                  exec: {
                    agent: undefined as never,
                    signal,
                    name: 'zotero_panel_delete_saved_search',
                  },
                  source: 'owner-submitted',
                  plan,
                  risk: 'mutation',
                },
              )
      if (result.kind === 'declined')
        return {
          kind: 'declined',
          operation:
            request.operation === 'create'
              ? 'create'
              : request.operation === 'rename'
                ? 'edit'
                : 'delete',
          message: 'Saved-search change declined.',
        }
      if (result.kind === 'committed-unverified')
        return {
          kind: 'committed-unverified',
          operation:
            request.operation === 'create'
              ? 'create'
              : request.operation === 'rename'
                ? 'edit'
                : 'delete',
          ...(result.ref === undefined ? {} : { ref: result.ref }),
          ...(result.key === undefined ? {} : { key: result.key }),
          ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
          message: 'Saved-search change may have committed. Check Zotero before submitting again.',
        }
      return {
        kind: 'applied',
        operation:
          request.operation === 'create'
            ? 'create'
            : request.operation === 'rename'
              ? 'edit'
              : 'delete',
        ref: result.ref,
        ...(result.key === undefined ? {} : { key: result.key }),
        ...(result.serverId === undefined ? {} : { serverId: result.serverId }),
        message:
          request.operation === 'delete'
            ? 'Deleted saved search.'
            : request.operation === 'rename'
              ? 'Renamed saved search.'
              : 'Created saved search.',
      }
    })
  }
}

export default ZoteroLibraryService
