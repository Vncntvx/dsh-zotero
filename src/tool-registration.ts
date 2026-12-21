import type { Context } from '@deepseek-ai/cordis'
import type { ZoteroService } from './service.js'
import { ResultDelivery, type ToolWrapper } from './result-delivery.js'
import { registerBrowseTool } from './tools/browse.js'
import { registerChangesTool } from './tools/changes.js'
import { registerExportTool } from './tools/export.js'
import { registerGetTool } from './tools/get.js'
import { registerGetBatchTool } from './tools/get-batch.js'
import { registerMatchReferencesTool } from './tools/match-references.js'
import { registerResolveAmbiguityTool } from './tools/resolve-ambiguity.js'
import { registerRetrieveTool } from './tools/retrieve.js'
import { registerSearchTool } from './tools/search.js'
import { registerBatchItemsTool } from './tools/batch-items.js'
import { registerCreateCollectionTool } from './tools/create-collection.js'
import { registerCreateItemTool } from './tools/create-item.js'
import { registerCreateNoteTool } from './tools/create-note.js'
import { registerDeleteCollectionTool } from './tools/delete-collection.js'
import { registerDeleteLibraryTagsTool } from './tools/delete-library-tags.js'
import { registerRestoreItemsTool } from './tools/restore-items.js'
import { registerSavedSearchTools } from './tools/saved-search.js'
import { registerUpdateCollectionTool } from './tools/update-collection.js'
import { registerUpdateItemCollectionsTool } from './tools/update-item-collections.js'
import { registerUpdateItemTagsTool } from './tools/update-item-tags.js'
import { registerUpdateItemTool } from './tools/update-item.js'
import { registerUpdateNoteTool } from './tools/update-note.js'

/** The lifecycle-owned registrations of the two background-capable read tools. */
export interface ReadToolRegistration {
  /** Dispose their registrations on service teardown. */
  dispose(): void
}

export function registerReadTools(
  ctx: Context,
  service: ZoteroService,
  delivery: ResultDelivery,
): ReadToolRegistration {
  delivery.installJobs()
  // Wrap the read tools in result delivery. Each tool module owns
  // its schema and execute.
  const wrap: ToolWrapper = (definition) => delivery.wrap(definition)
  const disposers: Array<() => void> = []
  try {
    // Register one tool at a time: if a later call throws, the catch still
    // holds the disposers for everything registered before it.
    disposers.push(registerSearchTool(ctx, service, wrap))
    disposers.push(registerGetTool(ctx, service, wrap))
    disposers.push(registerGetBatchTool(ctx, service, wrap))
    disposers.push(registerMatchReferencesTool(ctx, service, wrap))
    disposers.push(registerResolveAmbiguityTool(ctx, service, wrap))
    disposers.push(registerRetrieveTool(ctx, service, wrap))
    disposers.push(registerBrowseTool(ctx, service, wrap))
    disposers.push(registerExportTool(ctx, service, wrap))
    disposers.push(registerChangesTool(ctx, service, wrap))
  } catch (error) {
    for (let index = disposers.length - 1; index >= 0; index -= 1) disposers[index]?.()
    throw error
  }
  return {
    dispose: () => {
      for (let index = disposers.length - 1; index >= 0; index -= 1) disposers[index]?.()
    },
  }
}

export function registerWriteTools(ctx: Context, service: ZoteroService): Array<() => void> {
  const disposes: Array<() => void> = []
  try {
    disposes.push(registerCreateNoteTool(ctx, service))
    disposes.push(registerUpdateNoteTool(ctx, service))
    disposes.push(registerUpdateItemTagsTool(ctx, service))
    disposes.push(registerUpdateItemCollectionsTool(ctx, service))
    disposes.push(registerBatchItemsTool(ctx, service))
    disposes.push(registerCreateCollectionTool(ctx, service))
    disposes.push(registerUpdateCollectionTool(ctx, service))
    disposes.push(registerDeleteCollectionTool(ctx, service))
    disposes.push(registerCreateItemTool(ctx, service))
    disposes.push(registerUpdateItemTool(ctx, service))
    disposes.push(registerRestoreItemsTool(ctx, service))
    disposes.push(...registerSavedSearchTools(ctx, service))
    disposes.push(registerDeleteLibraryTagsTool(ctx, service))
  } catch (error) {
    for (let index = disposes.length - 1; index >= 0; index -= 1) disposes[index]?.()
    throw error
  }
  return disposes
}
