/**
 * The boot every host-lane spec shares: a scripted Zotero Local API, a Cordis
 * context carrying the system prompt and the tool runtime, and the plugin
 * mounted over the mock's base URL.
 *
 * The lane is returned as one object rather than installed by a global setup
 * file, so each spec calls `setupHostLane()` in its own `beforeEach` (or in
 * the test body where the boot varies per case), and `teardown()` in its own
 * `afterEach`: the wiring is visible at the call site that depends on it.
 * `runTool` keeps the call-id scheme the tool specs were written against
 * (`tool-<n>`, counted per lane), so `ctx.tools` sees the assembly it always
 * did. {@link expectValue} lives here too: it settles the success arm of one
 * `runTool` result, which is the one assertion every tool spec needs, and
 * {@link commitLive} is the live-commit path the settings and diagnostics
 * specs share.
 *
 * The optional compositions are the seams the host specs exercise beyond the
 * tool lane. Each one mounts before the plugin, because the plugin resolves
 * its injects at mount time: the Typert registry (`typert`, whose endpoint
 * registration has to be up while the service mounts), and the in-memory
 * settings provider (`settings`).
 */

import { Context, Service, type Fiber } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import { SessionStore } from '@deepseek-ai/dsh-session-store'
import { createVolatile, updateVolatile, volatileEntries } from '@deepseek-ai/cosmokit'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { executeModelToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import ToolRuntime, {
  type ToolDefinition,
  type ToolExecutionFailure,
  type ToolExecutionResult,
  type ToolExecutionSuccess,
} from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import type { Options } from '../../../src/config.js'
import ZoteroService from '../../../src/index.js'
import { MockZotero } from '../mock-zotero.js'
import { mountPtcRoot, type PtcRuntimeClass } from './ptc-root.js'

/** The optional services a lane composes before the plugin mounts. */
export interface HostLaneOptions {
  /**
   * Select the root tool registry before the plugin mounts: the native root
   * by default, or the PTC root over the inert test runtime.
   */
  readonly toolsRoot?: 'native' | 'ptc'
  /** Runtime service class for the PTC root; omitted mounts the inert stub. */
  readonly ptcRuntime?: PtcRuntimeClass
  /**
   * Compose the Typert registry before the plugin, so the host manifest
   * self-registers while the service is mounting (the optional inject waits
   * for it).
   */
  readonly typert?: boolean
  /**
   * Mount the in-memory Session data provider and the Store before the plugin.
   * Only specs that construct Sessions opt in; the default lane stays free of
   * session services so headless paths remain observable.
   */
  readonly sessions?: 'memory'
  /**
   * Compose any further service before the plugin mounts: a user-questions
   * stand-in, for one: a plugin fiber resolves services at call time, but a
   * seam the tools must find has to exist before the plugin's own fiber
   * snapshot is taken.
   */
  readonly compose?: (ctx: Context) => Promise<void>
}

/**
 * The caller a tool spec uses when it does not vary the agent: the agent loop
 * always sets one, and the write gate routes and audits by it.
 *
 * A live `Agent` is only constructible by the loop — it carries the driver,
 * inbox, cancellation, and status surface — so this is the external-stub
 * boundary: the literal supplies the members the tool surfaces read (`id`,
 * `session.header`, and, where a scope is involved, `ctx`) and asserts the
 * published handle once, here, instead of at every call site.
 */
const DEFAULT_SESSION = {
  header: { id: 'test-session' },
  inheritedEventCount: 0,
  seq: 0,
  snapshotEvents: () => [],
  eventAt: () => undefined,
  readonlyView() {
    return this
  },
}
const DEFAULT_AGENT = {
  id: 'test-session',
  session: DEFAULT_SESSION,
} as never

/** One booted lane: the mounted context, the scripted server, and the call surface. */
export interface HostLane {
  /** The context the plugin is mounted on. */
  readonly ctx: Context
  /** The settings.configure calls the services suppressing their pages made. */
  readonly configureCalls: { auto: boolean }[]
  /** The scripted Zotero Local API the plugin talks to. */
  readonly mock: MockZotero
  /** The plugin's own fiber; disposing it unwinds every registration. */
  readonly zoteroFiber: Fiber
  /**
   * Execute one tool call the way the harness does, with a fresh signal and
   * call id. Omit `agent` for the lane's default caller; pass one to exercise
   * a caller-scoped policy.
   */
  runTool(name: string, args: Record<string, unknown>, agent?: Agent): Promise<ToolExecutionResult>
  /** The registered definition for one tool name, if the assembly carries it. */
  tool(name: string): ToolDefinition | undefined
  /** Dispose the context and close the mock server. Safe to call again. */
  teardown(): Promise<void>
}

/**
 * Boot the lane: a fresh mock server and a plugin mounted over it.
 * @param config - plugin options merged over the mock's base URL.
 * @param options - the optional services to compose before the plugin mounts.
 * @returns the booted lane; call {@link HostLane.teardown} when the test ends.
 */
export async function setupHostLane(
  config: Options = {},
  options: HostLaneOptions = {},
): Promise<HostLane> {
  const mock = await MockZotero.start()
  const ctx = new Context()
  let cleanup: Promise<void> | undefined
  const teardown = (): Promise<void> =>
    (cleanup ??= (async () => {
      try {
        await ctx.fiber.dispose()
      } finally {
        await mock.close()
      }
    })())
  try {
    // The settings plane the Zotero and library services suppress their
    // schema-generated pages against; the stub records the call.
    const configureCalls: { auto: boolean }[] = []
    class StubSettings extends Service {
      constructor(settingsCtx: Context) {
        super(settingsCtx, 'settings')
      }

      configure(config: { auto: boolean }, _fiber: Fiber): void {
        configureCalls.push(config)
      }
    }
    await ctx.plugin(StubSettings, undefined)
    // The required registry must live where the plugin mounts. The prompt is
    // still composed in an isolated fork so its own copy cannot shadow this
    // registry.
    // The target install chain is `sessionData → sessionProjections →
    // systemPrompt → tools`; each service injects the previous one from its own
    // or an ancestor scope, so every link lives where the plugin mounts.
    await ctx.plugin(MemorySessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt, {})
    await ctx.plugin(ToolRuntime, {})
    if (options.toolsRoot === 'ptc') await mountPtcRoot(ctx, options.ptcRuntime)
    else ctx.tools.setRoot(new NativeToolRegistry())
    if (options.sessions === 'memory') {
      await ctx.plugin(SessionStore)
    }
    if (options.typert === true) await ctx.plugin(TypertRegistry)
    if (options.compose !== undefined) await options.compose(ctx)
    const entry: Options = { baseUrl: mock.baseUrl, ...config }
    const zoteroFiber = ctx.plugin(ZoteroService, entry)
    await zoteroFiber
    let callCounter = 0
    return {
      ctx,
      mock,
      configureCalls,
      zoteroFiber,
      async runTool(name, args, agent) {
        return await executeModelToolFixture(ctx, {
          callId: ToolCallId(`tool-${++callCounter}`),
          name,
          arguments: args,
          signal: new AbortController().signal,
          agent: agent ?? DEFAULT_AGENT,
        })
      },
      tool(name) {
        return ctx.tools.get(name)
      },
      teardown,
    }
  } catch (error) {
    try {
      await teardown()
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Host lane boot and cleanup failed', {
        cause: error,
      })
    }
    throw error
  }
}

/**
 * Assert one tool call succeeded, then hand the result back narrowed to its
 * success arm. This is the `expect(result.isError).toBe(false)` plus
 * `if (result.isError) throw new Error('unreachable')` pair the tool specs
 * spelled out at every call, in one place: the call site keeps reading
 * `.value`, `.content`, and `.meta` off the same binding, and the compiler
 * still sees the arm that carries them.
 *
 * The returned result is the input object itself. A failure throws instead of
 * returning, so every assertion after the call runs only on a success, and
 * the thrown message names the tool and carries the text a reader would
 * otherwise have to fetch from the result by hand: the registry's failure
 * message, its `{ name, code }` when the tool threw a `HarnessError`, and the
 * model-facing content blocks.
 * @param result - a settled `ctx.tools.execute` result.
 * @param tool - the tool name the call used, for the failure message.
 * @returns the same result, typed as its success arm.
 */
export function expectValue(result: ToolExecutionResult, tool: string): ToolExecutionSuccess {
  if (!result.isError) return result
  throw new Error(`${tool} failed${failureCode(result)}: ${failureText(result)}`)
}

/** ` [ZoteroError: ZOTERO_NOT_RUNNING]`, when the tool threw a `HarnessError`. */
function failureCode(result: ToolExecutionFailure): string {
  const info = result.error.info
  return info === undefined ? '' : ` [${info.name}: ${info.code}]`
}

/**
 * Commit one live config edit the way the loader does: write the fiber's
 * volatile references, then dispatch the update event the service reacts to.
 * Values are already validated at this point (the veto gate refuses a
 * violating commit before it lands), exactly as a landed commit is.
 * @param lane - the booted lane whose plugin fiber receives the commit.
 * @param patch - top-level field values to commit.
 */
export async function commitLive(lane: HostLane, patch: Record<string, unknown>): Promise<void> {
  const refs = new Map(
    volatileEntries(lane.zoteroFiber.effectiveConfig).map(({ path, ref }) => [path.join('.'), ref]),
  )
  for (const [field, value] of Object.entries(patch)) {
    const ref = refs.get(field)
    if (ref === undefined) throw new Error(`no volatile reference for ${field}`)
    updateVolatile(ref, createVolatile(value))
  }
  await lane.zoteroFiber.ctx.emit(
    'loader/volatile-update',
    Object.keys(patch).map((field) => [field]),
  )
}

/**
 * The failure text a spec would inspect: the registry's message, plus the
 * model-facing blocks when they say more than the `Error: ` envelope the
 * registry derives from that same message.
 */
function failureText(result: ToolExecutionFailure): string {
  const blocks = result.content
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('\n')
  if (blocks === '' || blocks === `Error: ${result.error.message}`) return result.error.message
  return `${result.error.message}\n${blocks}`
}
