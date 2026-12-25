import type {} from '../job-kinds.js'
/**
 * Cordis Service plugin providing `ctx.scholarly`.
 *
 * Mounts the external literature retrieval subsystem as a first-class DSH
 * component: seven model tools, one shared HTTP transport, and one text store.
 *
 * The component's presence is the authorization. While the service is not
 * mounted, `ctx.scholarly` does not exist, the transport does not exist, and
 * no request can leave the host. A mounted service registers its seven tools
 * once and owns a prompt section; unmounting it withdraws both.
 *
 * Two lifecycle facts this file is responsible for:
 *
 * - **Tools are effects.** `ctx.tools.register()` is fiber-scoped, so
 *   registering from this constructor is disposal-safe.
 * - **The store outlives no fiber.** The text store owns a directory and an
 *   in-memory map, so its teardown is a declared effect.
 */

import { Context, Service } from '@deepseek-ai/cordis'
// Type-only: brings the `ctx.settings` Context merge into this program.
import type {} from '@deepseek-ai/dsh-settings'
// Type-only: brings the `ctx.systemPrompt` Context merge into this program.
import type {} from '@deepseek-ai/dsh-system-prompt'
// Type-only: brings the `ctx.jobs` Context merge into this program.
import type {} from '@deepseek-ai/dsh-jobs'
import {
  invalidLegacyCredentialFieldsError,
  legacyCredentialEffectsOf,
  lostLegacyCredentialFieldsMessage,
  resolveScholarlyConfig,
  ScholarlyConfigSchema,
  type ResolvedScholarlyConfig,
  type ScholarlyConfig,
} from './config.js'
import { ZOTERO_FULLTEXT_CHUNK_WORDS, ZOTERO_MAX_EVIDENCE_CHARS } from '../constants.js'
import type { ScholarlyToolHost } from './tools/common.js'
import { installParameterCorrection } from '../parameter-correction.js'
import { ZoteroJobRunner, jobPolicyOf, registerBackgroundAware } from '../job-runner.js'
import { registerResearchSkills } from '../skills/register.js'
import { SCHOLARLY_SOPS } from '../skills/scholarly.js'
import { resolveScholarlyKeys } from './credentials.js'
import { scholarlyJobSink } from './diagnostics.js'
import { ScholarlyTextStore } from './fulltext/store.js'
import { registerScholarlyPromptSection } from './prompt.js'
import {
  createScholarlyCitationsTool,
  createScholarlyCiteTool,
  createScholarlyGetTool,
  createScholarlyReadTool,
  createScholarlySaveToZoteroTool,
  createScholarlySearchTool,
  createScholarlyVerifyTool,
  type ScholarlyReadHost,
} from './tools/index.js'
import { createScholarlyHttp, type ScholarlyHttp } from './transport/http.js'
import { scholarlyPublicAccess, publicFetch } from '../transport/connections.js'
import { SCHOLARLY_TOOL_NAMES, type ScholarlyKeys } from './types.js'
import type { ZoteroServiceLike } from './zotero-link.js'
import type { FulltextEnhancer } from '../local/fulltext-enhancer.js'
import { createBm25EvidenceRanker, type EvidenceRanker } from '../local/evidence-ranker.js'

declare module '@deepseek-ai/cordis' {
  interface Context {
    scholarly: ScholarlyService
  }
}

/**
 * Register the save tool while the Zotero write surface is live. The
 * registration follows `zotero/write-enabled`, so it retires when writes turn
 * off and returns when they turn on.
 *
 * @param ctx - the component context.
 * @param host - the scholarly tool host.
 */
function registerSaveTool(ctx: Context, host: ScholarlyToolHost): void {
  const saveRegistration = ctx.inject(['zotero', 'tools'], (zctx) => {
    let dispose: (() => void) | undefined
    const reconcile = (enabled: boolean): void => {
      if (enabled && dispose === undefined)
        dispose = zctx.tools.register(createScholarlySaveToZoteroTool(host))
      else if (!enabled && dispose !== undefined) {
        dispose()
        dispose = undefined
      }
    }
    reconcile(zctx.zotero.writeSurfaceEnabled())
    const off = zctx.on('zotero/write-enabled', reconcile)
    return () => {
      off()
      dispose?.()
      dispose = undefined
    }
  })
  ctx.effect(
    () => () => {
      void saveRegistration.dispose()
    },
    'scholarly: save tool teardown',
  )
}

export class ScholarlyService extends Service {
  static readonly Config = ScholarlyConfigSchema
  static readonly inject = ['tools', 'systemPrompt']

  private readonly http: ScholarlyHttp
  private readonly store: ScholarlyTextStore
  private readonly jobRunner: ZoteroJobRunner
  private readonly fallbackEvidenceRanker = createBm25EvidenceRanker()

  private get currentConfig(): ResolvedScholarlyConfig {
    return resolveScholarlyConfig(this.config)
  }

  constructor(
    ctx: Context,
    public config: ScholarlyConfig = {},
  ) {
    super(ctx, 'scholarly')
    const legacyCredentials = legacyCredentialEffectsOf(config)
    if (legacyCredentials.invalid.length > 0) {
      throw invalidLegacyCredentialFieldsError(legacyCredentials.invalid)
    }
    if (legacyCredentials.lost.length > 0) {
      scholarlyJobSink(ctx).warn(
        'scholarly.config.legacy-credential-fields',
        lostLegacyCredentialFieldsMessage(legacyCredentials.lost),
        { fields: legacyCredentials.lost.join(', ') },
      )
    }

    this.http = createScholarlyHttp({
      publicAccess: scholarlyPublicAccess,
      fetchImpl: publicFetch,
    })
    this.store = new ScholarlyTextStore()
    // Lazy like the core service (`src/service.ts`): a plugin-loaded jobs
    // registry may mount after this row, and an eagerly captured `undefined`
    // would permanently disable scholarly background runs and promotion.
    this.jobRunner = new ZoteroJobRunner(
      () => ctx.get('jobs'),
      scholarlyJobSink(ctx),
      () => ctx.get('zotero')?.researchResultDelivery?.(),
    )
    ctx.effect(
      () => async () => {
        await this.jobRunner.killAll('scholarly service disposed')
        this.store.dispose()
        // Close the shared validating connection pool only after every job that
        // can use it has settled; this effect is its only release path.
        await this.http.dispose()
        this.fallbackEvidenceRanker.dispose?.()
      },
      'scholarly: text store and job teardown',
    )

    // This component ships its own settings page (the `plugins.row.config`
    // surface the client registers), so the schema-generated page would be a
    // second, conflicting surface for the same namespace. The optional child
    // lets a late-loading Settings service pick the policy up, and the row
    // still runs without Settings composed (`packages/settings/settings/README.md`).
    ctx.inject(['settings'], (settingsCtx) => {
      settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber))
    })

    const host: ScholarlyReadHost = {
      http: this.http,
      keys: (): Promise<ScholarlyKeys> => resolveScholarlyKeys(ctx, this.currentConfig),
      maxResults: () => this.currentConfig.maxResults,
      maxContentChars: () => this.currentConfig.maxContentChars,
      // The inline-delivery budget is the core's: one number decides what
      // rides inline for `scholarly_read` and `zotero_retrieve` alike.
      maxInlineResultTokens: () => ctx.get('zotero')?.inlineResultTokenBudget() ?? 4_000,
      jobPolicy: () => jobPolicyOf(this.currentConfig),
      jobRunner: () => this.jobRunner,
      cache: this.store,
      diagnostics: () => ctx.get('zotero')?.diagnostics.sink,
      // Optional dependency read through the official form: `ctx.get` returns
      // `undefined` when the local Zotero component is not composed, which is
      // exactly the in-library link's absent behavior.
      zoteroService: (): ZoteroServiceLike | undefined => ctx.get('zotero'),
      // The enrichment component is a separate, optional bundle row. Its
      // enhancer is read from the core's slot, the same hand-off
      // `zotero_retrieve` consumes, so both tools observe one installed
      // instance and neither imports the component.
      enrichmentEnhancer: (): FulltextEnhancer | undefined =>
        ctx.get('zotero')?.fulltextEnhancer?.(),
      // The ranking strategy and the chunk boundaries are read through the
      // local Zotero service, which owns both: its own lexical ranker while no
      // component is installed, and the live config that keeps
      // `scholarly_read` on the same passage boundaries as `zotero_retrieve`.
      // Reading per request keeps both tools on one strategy across a mount or
      // unmount, and keeps this subsystem from importing the enrichment
      // component at all. The fallbacks are the same defaults the core's
      // config schema ships, for the (rare) case where the local component is
      // not composed.
      evidenceRanker: (): EvidenceRanker =>
        ctx.get('zotero')?.evidenceRanker() ?? this.fallbackEvidenceRanker,
      evidenceChunkLimits: () => {
        const limits = ctx.get('zotero')?.evidenceChunkLimits()
        return (
          limits ?? {
            chunkWords: ZOTERO_FULLTEXT_CHUNK_WORDS,
            chunkChars: ZOTERO_MAX_EVIDENCE_CHARS,
          }
        )
      },
      ctx,
    }

    // The tools are registered once, here: they exist exactly as long as this
    // fiber does, because `ctx.tools.register()` is fiber-scoped. The save tool
    // is conditional: with writes disabled it could only ever answer
    // "write capability is disabled", which invites the model to retry it.

    const registerRead = (tool: ReturnType<typeof createScholarlyGetTool>) => {
      const delivery = ctx.get('zotero')?.researchResultDelivery?.()
      if (delivery === undefined) return ctx.tools.register(tool)
      return ctx.tools.register({
        ...delivery.wrapScholarlyCard(tool),
        get description() {
          return tool.description
        },
      })
    }

    // The three tools whose schema never carries `run_in_background`.
    for (const tool of [
      createScholarlyGetTool(host),
      createScholarlyCitationsTool(host),
      createScholarlyCiteTool(host),
    ]) {
      registerRead(tool)
    }
    registerSaveTool(ctx, host)

    // The three heavy tools advertise the parameter only while the deployment
    // can serve it; the registration follows both the jobs service and the
    // live switch by itself.
    const disposeBackgroundTools = registerBackgroundAware(
      ctx,
      () => this.currentConfig.enableRunInBackground,
      (background) => {
        const disposers = [
          createScholarlySearchTool(host, { background }),
          createScholarlyReadTool(host, { background }),
          createScholarlyVerifyTool(host, { background }),
        ].map(registerRead)
        return () => {
          for (const dispose of disposers) dispose()
        }
      },
    )
    ctx.effect(
      () => () => {
        disposeBackgroundTools()
      },
      'scholarly: background tool teardown',
    )
    registerResearchSkills(ctx, SCHOLARLY_SOPS)
    installParameterCorrection(ctx, SCHOLARLY_TOOL_NAMES)

    // The component owns the policy the model reads about these tools, so the
    // prompt names an external capability only while that capability exists.
    registerScholarlyPromptSection(ctx)
  }
}

export default ScholarlyService
