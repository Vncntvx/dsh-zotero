import { jobStartedMessage, jobPromotedMessage } from './job-messages.js'
export { jobStartedMessage, jobPromotedMessage } from './job-messages.js'
/**
 * Generic-job adaptation for long-running Zotero operations:
 * connects heavy domain operations (export, changes) to `ctx.jobs`,
 * providing progress updates to the Web session header, non-intrusive logging,
 * user cancellation (kill), and promote-on-timeout foreground execution.
 */

import type { ResultDelivery } from './result-delivery.js'
import type { Context } from '@deepseek-ai/cordis'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { ToolExecution, ToolResultView } from '@deepseek-ai/dsh-tools'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {
  JobHandle,
  JobHooks,
  JobId,
  JobOutcome,
  JobRegistry,
  JobSpec,
  JobView,
} from '@deepseek-ai/dsh-jobs'
import { ToolArgsError, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import { TOOL_ABORTED_MESSAGE } from './abort.js'
import { abortError } from './abort-error.js'
import {
  errorMessageOf,
  ZOTERO_OUTPUT_TOO_LARGE,
  ZOTERO_UNEXPECTED,
  ZoteroError,
} from './errors.js'
import type { DiagnosticSink } from './diagnostics.js'
import { FIBER_STATE } from './fiber-state.js'
import type { ZoteroProgressEvent } from './types.js'
// Type-only: brings the loader `loader/volatile-update` Events merge here.
import type {} from '@deepseek-ai/cordis-plugin-loader'

/** Structured abort thrown when a tool call or job wait is cancelled by the caller. */
function toolAborted(): HarnessError {
  return abortError()
}

/**
 * Shown when the host serves no job registry. The model cannot change the
 * deployment, so the sentence names the one thing it can do — run the call in
 * the foreground — instead of the packages the host would have to compose.
 */
export const JOBS_UNAVAILABLE_MESSAGE =
  'Background execution is unavailable in this session; run the call in the foreground.'

export const RUN_IN_BACKGROUND_DISABLED_MESSAGE =
  'run_in_background is disabled in this deployment; run the call in the foreground.'

/**
 * Register a tool whose `run_in_background` parameter exists only when this
 * composition can serve it: the deployment enabled the flag and a job registry
 * is mounted. One long-lived registration follows both facts: it starts with
 * the arm the current composition can serve, swaps when the jobs service
 * mounts or unloads, and swaps again when the live switch flips through
 * `loader/volatile-update`. Execute still refuses an undeclared background
 * request, because the registry admits argument keys the schema omits.
 * @param ctx - the plugin context.
 * @param backgroundEnabled - the live deployment switch.
 * @param register - registers one arm and returns its disposer.
 * @returns the disposer for the whole registration.
 */
export function registerBackgroundAware(
  ctx: Context,
  backgroundEnabled: () => boolean,
  register: (background: boolean) => () => void,
): () => void {
  let jobsPresent = ctx.get('jobs') !== undefined
  let current: (() => void) | undefined
  let currentBackground: boolean | undefined
  let closed = false
  const install = (): void => {
    if (closed) return
    const desired = backgroundEnabled() && jobsPresent
    if (currentBackground === desired) return
    current?.()
    current = register(desired)
    currentBackground = desired
  }
  install()
  const injection = ctx.inject(['jobs'], () => {
    jobsPresent = true
    install()
    return () => {
      jobsPresent = false
      // The registry unloaded while this plugin stayed active: degrade to the
      // foreground schema instead of disappearing from the registry.
      if (ctx.fiber.state === FIBER_STATE.ACTIVE) install()
    }
  })
  const offConfig = ctx.on('loader/volatile-update', (paths: readonly (readonly string[])[]) => {
    if (!paths.some((path) => path.length === 0 || path[0] === 'enableRunInBackground')) return
    install()
  })
  return () => {
    closed = true
    offConfig()
    current?.()
    current = undefined
    currentBackground = undefined
    void injection.dispose()
  }
}

/** Grace period for a cancelled job to settle before removing from the registry (ms). */
const JOB_CANCELLATION_SETTLE_MS = 1000

/**
 * The plugin's own view of a settled job: the harness `JobOutcome` plus the
 * object a failed producer actually threw.
 *
 * The harness boundary is string-only (`JobOutcome.detail`, `JobView.detail`,
 * `JobOutcome.result`), so `ZoteroError` identity cannot cross it. A foreground
 * wait that settles inside the promotion window is the one case the plugin can
 * still answer with the original error, because it holds this promise itself.
 * Every other arm (background, promoted, cancellation) reports the harness's
 * text and keeps the plugin's error out of reach. That is deliberate: nothing
 * at those boundaries can carry an error object.
 */
interface ZoteroJobOutcome extends JobOutcome {
  /** The thrown producer error, present only on the `failed` arm. */
  readonly error?: unknown
}

/** Honest promotion copy when the foreground wait itself failed, not a timeout. */
export function jobWaitFailedMessage(jobId: string, error: unknown): string {
  const reason = errorMessageOf(error)
  return `foreground wait failed (${reason}); the work continues as background job ${jobId}`
}

/**
 * Whether a tool result is one of the two job arms rather than a domain payload.
 * Structural (not `JobArmResult`) so it narrows schema-inferred unions whose
 * `jobId` is a plain string.
 */
export function isJobArm(
  value: unknown,
): value is { readonly kind: 'background' | 'promoted'; readonly jobId: string } {
  if (typeof value !== 'object' || value === null) return false
  const kind = (value as { kind?: unknown }).kind
  return kind === 'background' || kind === 'promoted'
}

/** Render the started/promoted text a model reads for a job arm. */
export function renderJobArm(value: {
  readonly kind: 'background' | 'promoted'
  readonly jobId: string
  readonly message?: string
}): ContentBlock[] {
  const text =
    value.kind === 'background'
      ? jobStartedMessage(value.jobId)
      : (value.message ?? jobStartedMessage(value.jobId))
  return [{ type: 'text', text }]
}

/** Generic card title for a job arm, with the tool noun supplied by the caller. */
export function presentJobArm(
  noun: string,
  record: Record<string, unknown>,
): ToolResultView | undefined {
  if (!isJobArm(record)) return undefined
  const jobId = String(record.jobId)
  const title =
    record.kind === 'background'
      ? `${noun}: background job ${jobId}`
      : `${noun}: promoted to job ${jobId}`
  return { card: 'generic', title }
}

/**
 * Output-schema arms for the two job returns every heavy tool shares. Kept
 * here so a third tool cannot spell them a third way.
 */
export const BACKGROUND_OUTPUT_PROPERTIES = {
  kind: { type: 'string', required: true, const: 'background' },
  jobId: { type: 'string', required: true },
  resultSessionId: { type: 'string' },
} as const

export const PROMOTED_OUTPUT_PROPERTIES = {
  kind: { type: 'string', required: true, const: 'promoted' },
  jobId: { type: 'string', required: true },
  resultSessionId: { type: 'string' },
  timeoutMs: { type: 'number', required: true },
  message: { type: 'string', required: true },
} as const

/**
 * Parameter schema for the `run_in_background` flag that heavy tools share.
 */
export const RUN_IN_BACKGROUND_PARAMETER = {
  run_in_background: {
    type: 'boolean',
    default: false,
    description:
      'Run in the background and return a job id immediately (collect with job_output, stop with job_kill).',
  },
} as const

/** The job kind a shared task registers under. */
type JobSpecKind = JobSpec['kind']

/** One heavy operation the shared job runner can start or promote. */
interface ZoteroJobTask<T> {
  readonly label: string
  readonly exec: ToolExecution
  readonly kind?: JobSpecKind
  readonly outputLimitBytes?: number
  readonly run: (
    signal: AbortSignal,
    onProgress: (event: ZoteroProgressEvent) => void,
    log: (text: string) => void,
    jobId?: string,
  ) => Promise<T>
  readonly renderResult?: (value: T) => string
  readonly deliveryFacts?: (value: T) => JsonValue
}

type JobRegistrySource = () => JobRegistry | undefined

interface ActiveJob {
  readonly registry: JobRegistry
  readonly owner: SessionId | undefined
  readonly done: Promise<ZoteroJobOutcome>
}

interface PromotedJobResult {
  readonly kind: 'promoted'
  readonly jobId: JobId
  readonly timeoutMs: number
  readonly message: string
  /** The owning session whose receipts resolve this job's persisted result. */
  readonly resultSessionId?: string
}

interface BackgroundJobResult {
  readonly kind: 'background'
  readonly jobId: JobId
  /** The owning session whose receipts resolve this job's persisted result. */
  readonly resultSessionId?: string
}

export type JobArmResult = BackgroundJobResult | PromotedJobResult

/** Job policy knobs every heavy tool reads from live config. */
export interface JobPolicy {
  readonly enableRunInBackground: boolean
  readonly promoteOnTimeout: boolean
  readonly foregroundWaitMs: number
}

/** Read the three job controls from a live config without repeating the mapping in each tool. */
export function jobPolicyOf(config: JobPolicy): JobPolicy {
  return {
    enableRunInBackground: config.enableRunInBackground,
    promoteOnTimeout: config.promoteOnTimeout,
    foregroundWaitMs: config.foregroundWaitMs,
  }
}

/**
 * Shared execute policy for heavy tools: explicit background start, promote
 * on foreground timeout, or a plain synchronous run. Tools supply the domain
 * call and the text renderer.
 */
export async function executeWithJobs<T>(options: {
  readonly runner: ZoteroJobRunner
  readonly exec: ToolExecution
  readonly label: string
  readonly kind?: ZoteroJobTask<T>['kind']
  readonly outputLimitBytes?: number
  readonly run: ZoteroJobTask<T>['run']
  readonly renderResult?: ZoteroJobTask<T>['renderResult']
  readonly deliveryFacts?: ZoteroJobTask<T>['deliveryFacts']
  readonly runInBackground: boolean
  readonly policy: JobPolicy
}): Promise<T | JobArmResult> {
  const { runner, exec, label, run, renderResult, policy } = options
  const task: ZoteroJobTask<T> = {
    label,
    exec,
    ...(options.kind === undefined ? {} : { kind: options.kind }),
    ...(options.outputLimitBytes === undefined
      ? {}
      : { outputLimitBytes: options.outputLimitBytes }),
    run,
    renderResult,
    deliveryFacts: options.deliveryFacts,
  }

  if (options.runInBackground) {
    if (!policy.enableRunInBackground) {
      throw new ToolArgsError([RUN_IN_BACKGROUND_DISABLED_MESSAGE])
    }
    if (!runner.isAvailable) {
      throw new ToolContextUnavailableError(JOBS_UNAVAILABLE_MESSAGE)
    }
    const { id } = runner.start(task)
    return {
      kind: 'background',
      jobId: id,
      ...(exec.agent?.session ? { resultSessionId: exec.agent.session.header.id } : {}),
    }
  }

  if (runner.isAvailable && policy.promoteOnTimeout) {
    const outcome = await runner.waitOrPromote(task, policy.foregroundWaitMs)
    return outcome.kind === 'promoted'
      ? {
          ...outcome,
          ...(exec.agent?.session ? { resultSessionId: exec.agent.session.header.id } : {}),
        }
      : outcome.value
  }

  return await run(
    exec.signal,
    () => {},
    () => {},
  )
}

export class ZoteroJobRunner {
  /** Live jobs this runner started, with the owner the registry fences on. */
  private readonly active = new Map<JobId, ActiveJob>()

  constructor(
    private readonly registrySource?: JobRegistrySource,
    private readonly sink?: DiagnosticSink,
    private readonly deliverySource?: () => ResultDelivery | undefined,
  ) {}

  /** Resolve the current core delivery at the publish point: core may remount. */
  private get delivery(): ResultDelivery | undefined {
    return this.deliverySource?.()
  }

  private registry(): JobRegistry | undefined {
    return this.registrySource?.()
  }

  get isAvailable(): boolean {
    return this.registry() !== undefined
  }

  /**
   * Stop every job this runner started and has not observed settling. Used by
   * a component teardown so disabling a producer does not leave its jobs
   * pointing at a disposed store or transport. Resolves only after each
   * producer has settled.
   * @param reason - registry-visible cancellation reason.
   */
  async killAll(reason: string): Promise<void> {
    const jobs = [...this.active.entries()]
    for (const [id, { registry, owner }] of jobs) {
      try {
        registry.kill(id, owner, reason)
      } catch {
        // A job that settled between the snapshot and kill is already gone.
      }
    }
    await Promise.allSettled(jobs.map(([, job]) => job.done))
  }

  /**
   * Start an asynchronous background job with `ctx.jobs`.
   * @param task - the job body and its rendered outcome text.
   * @param options - `persistAtCompletion` is read once the body settles; a
   *   foreground wait passes a predicate so only a promoted settle publishes.
   */
  start<T>(
    task: ZoteroJobTask<T>,
    options?: { readonly persistAtCompletion?: () => boolean },
  ): { id: JobId; done: Promise<ZoteroJobOutcome> } {
    const registry = this.registry()
    if (!registry) {
      throw new ToolContextUnavailableError(JOBS_UNAVAILABLE_MESSAGE)
    }

    if (task.exec.signal.aborted) {
      throw toolAborted()
    }

    const abortController = new AbortController()
    let resolveOutcome!: (outcome: ZoteroJobOutcome) => void
    const donePromise = new Promise<ZoteroJobOutcome>((resolve) => {
      resolveOutcome = resolve
    })

    const id = registry.start({
      kind: task.kind ?? 'zotero',
      label: task.label,
      ...(task.outputLimitBytes === undefined ? {} : { outputLimitBytes: task.outputLimitBytes }),
      toolCall: { callId: task.exec.callId, rootCallId: task.exec.rootCallId },
      ...(task.exec.agent ? { owner: task.exec.agent.id } : {}),
      run: (job: JobHandle): JobHooks => {
        void (async () => {
          try {
            const value = await task.run(
              abortController.signal,
              (event) => {
                job.updateProgress(event.message)
                job.append(`[progress] ${event.message}\n`, { channel: 'log' })
              },
              (text) => {
                job.append(text.endsWith('\n') ? text : `${text}\n`, { channel: 'log' })
              },
              job.id,
            )
            const shouldPersist = options?.persistAtCompletion?.() ?? true
            const delivery = this.delivery
            const prepared =
              delivery && shouldPersist
                ? await delivery
                    .prepare(
                      task.exec,
                      value as JsonValue,
                      (data) => [{ type: 'text', text: task.renderResult?.(data as T) ?? '' }],
                      abortController.signal,
                      job.id,
                      task.deliveryFacts?.(value),
                    )
                    .catch((error: unknown) => {
                      if (task.kind !== 'scholarly' || abortController.signal.aborted) throw error
                      this.sink?.warn('job.publish-failed', errorMessageOf(error), {
                        jobId: job.id,
                      })
                      return undefined
                    })
                : undefined
            // Foreground candidates keep their complete value in waitOrPromote.
            // A late promotion publishes that value; the registry never receives
            // a second, unbounded copy of its rendered body during this race.
            const result =
              !shouldPersist && delivery && task.kind !== 'scholarly'
                ? undefined
                : prepared?.delivery === 'file' && task.kind !== 'scholarly'
                  ? prepared.summary
                  : task.renderResult?.(value)
            if (
              result !== undefined &&
              task.outputLimitBytes !== undefined &&
              Buffer.byteLength(result) > task.outputLimitBytes
            )
              throw new ZoteroError(
                'The complete job result exceeds its delivery byte budget; file delivery is required.',
                ZOTERO_OUTPUT_TOO_LARGE,
              )
            this.sink?.info('job.outcome', `${task.label} completed`)
            resolveOutcome({
              status: 'completed',
              detail: task.label,
              ...(result !== undefined ? { result } : {}),
            })
          } catch (error) {
            if (abortController.signal.aborted) {
              const reason =
                typeof abortController.signal.reason === 'string'
                  ? abortController.signal.reason
                  : abortController.signal.reason instanceof Error
                    ? abortController.signal.reason.message
                    : 'cancelled'
              this.sink?.info('job.outcome', `${task.label} cancelled: ${reason}`)
              resolveOutcome({
                status: 'killed',
                detail: reason,
              })
            } else {
              const message = errorMessageOf(error)
              const code = error instanceof ZoteroError ? error.code : undefined
              this.sink?.error(
                'job.outcome',
                `${task.label} failed: ${message}`,
                code === undefined ? undefined : { errorCode: code },
              )
              resolveOutcome({
                status: 'failed',
                detail: message,
                error,
              })
            }
          }
        })()

        return {
          cancel: (reason) => {
            abortController.abort(reason ?? 'Job cancelled by user')
          },
          // The registry reads `JobOutcome` only: strip the plugin-private
          // `error` arm before the object crosses the harness boundary, so a
          // future harness-side freeze or projection of the outcome cannot
          // silently drop the original error the plugin still holds.
          done: donePromise.then(({ error: _error, ...outcome }) => outcome),
        }
      },
    })

    this.delivery?.track(donePromise)
    this.active.set(id, { registry, owner: task.exec.agent?.id, done: donePromise })
    // `donePromise` resolves with every producer outcome, including failures.
    void donePromise.then(() => this.active.delete(id))
    return { id, done: donePromise }
  }

  /**
   * Wait for a job in the foreground up to `waitTimeoutMs`.
   * If it completes in time, the job record is removed from the registry (clean foreground experience)
   * and the result is returned.
   * If it times out, the job is promoted to run in the background.
   */
  async waitOrPromote<T>(
    task: ZoteroJobTask<T>,
    waitTimeoutMs: number,
  ): Promise<{ kind: 'foreground'; value: T } | PromotedJobResult> {
    const registry = this.registry()
    if (!registry) {
      const value = await task.run(
        task.exec.signal,
        () => {},
        () => {},
      )
      return { kind: 'foreground', value }
    }

    if (task.exec.signal.aborted) {
      throw toolAborted()
    }

    let resultValue: T | undefined
    /** A promoted job publishes its result; a foreground settle leaves that to `wrap`. */
    let promoted = false
    // Outcome text is always materialized when the job settles. Skipping it for
    // a foreground settle is racy: the job can finish and render just as the
    // wait times out, leaving a promoted `JobOutcome.result` empty for
    // `job_output`. A discarded foreground string is cheaper than a wrong one.
    const wrappedTask: ZoteroJobTask<T> = {
      ...task,
      run: async (signal, onProgress, log) => {
        const val = await task.run(signal, onProgress, log)
        resultValue = val
        return val
      },
    }

    // A registry that refuses admission (no controller for the owner, job
    // limit) must not fail a healthy foreground call: run under the caller's
    // own deadline instead, exactly as a composition without a registry does.
    // Mirrors tool-bash's startJob catch → foreground fallback.
    let started: { id: JobId; done: Promise<ZoteroJobOutcome> } | undefined
    try {
      started = this.start(wrappedTask, { persistAtCompletion: () => promoted })
    } catch (error) {
      this.sink?.warn(
        'job.refused',
        `job registration refused, running in the foreground: ${errorMessageOf(error)}`,
      )
      const value = await task.run(
        task.exec.signal,
        () => {},
        () => {},
      )
      return { kind: 'foreground', value }
    }
    const { id, done } = started
    const owner = task.exec.agent?.id
    const publishSettled = async (): Promise<void> => {
      const delivery = this.delivery
      if (resultValue === undefined || delivery === undefined) return
      try {
        await delivery.prepare(
          task.exec,
          resultValue as JsonValue,
          (data) => [{ type: 'text', text: task.renderResult?.(data as T) ?? '' }],
          task.exec.signal,
          id,
          task.deliveryFacts?.(resultValue),
        )
      } catch (error) {
        // The caller still needs the job ID to inspect the promoted job.
        this.sink?.warn('job.publish-failed', errorMessageOf(error), { jobId: id })
      }
    }

    let view: JobView
    try {
      view = await registry.wait(id, waitTimeoutMs, owner, task.exec.signal)
    } catch (error) {
      // Only a caller abort cancels the job. A registry failure (unknown id,
      // owner fence, internal error) must not destroy a healthy in-flight
      // operation or be reported as cancellation.
      if (task.exec.signal.aborted) {
        try {
          registry.kill(id, owner, TOOL_ABORTED_MESSAGE)
        } catch {
          // The owner may have been disposed, or the registry may have
          // observed terminal settlement between wait rejection and here.
        }
        // The cancellation chain is: `registry.kill` asks the registry to
        // stop the job, the registry calls the `cancel` hook this runner
        // registered, that hook aborts the producer's signal, and the
        // producer settles. This wait is the upstream `dsh-jobs` contract
        // ("owner and service disposal cancel live work and await compliant
        // producers"), so it has no timeout: the registry record is removed
        // only after the producer has settled, never while work still runs.
        // A producer that ignores its signal would block this wait, so every
        // producer must honour the abort it is handed.
        await done
        await this.removeAfterCancellation(registry, id, owner)
        throw toolAborted()
      }
      // The job is still live and the id is the only handle. Hand it back as a
      // promotion so the model can collect or kill it, rather than rethrowing
      // and leaving unowned work in the registry.
      this.sink?.warn(
        'job.promoted',
        `${task.label} handed to the background after a wait failure`,
        {
          jobId: id,
        },
      )
      promoted = true
      await publishSettled()
      return {
        kind: 'promoted',
        jobId: id,
        timeoutMs: waitTimeoutMs,
        message: jobWaitFailedMessage(id, error),
      }
    }

    if (view.status === 'running' || view.status === 'stopping') {
      // Timed out: job is promoted to background.
      this.sink?.info('job.promoted', `${task.label} promoted to the background`, {
        jobId: id,
        waitMs: waitTimeoutMs,
      })
      promoted = true
      await publishSettled()
      return {
        kind: 'promoted',
        jobId: id,
        timeoutMs: waitTimeoutMs,
        message: jobPromotedMessage(id, waitTimeoutMs),
      }
    }

    try {
      registry.remove(id, owner)
    } catch (error) {
      this.sink?.warn('job.remove', errorMessageOf(error), { jobId: id })
    }

    if (view.status === 'failed') {
      // Prefer the producer's own error: the registry's `detail` is a string,
      // and a `ZoteroError`'s code is what the model routes on. `done` is
      // already settled here, because the registry publishes its terminal view
      // only after the producer promise resolves, so this await cannot block.
      const settled = await done
      if (settled.error instanceof Error) throw settled.error
      throw new ZoteroError(view.detail ?? 'Zotero operation failed', ZOTERO_UNEXPECTED)
    }
    if (view.status === 'killed') {
      // A job killed while this call waited is an abort, not a generic failure:
      // the model must not retry work another caller cancelled.
      throw abortError(
        undefined,
        new Error(`Zotero operation cancelled: ${view.detail ?? 'cancelled'}`),
      )
    }

    if (resultValue === undefined)
      throw new ZoteroError('The completed Zotero job produced no value.', ZOTERO_UNEXPECTED)
    return { kind: 'foreground', value: resultValue }
  }

  /** Remove a cancelled foreground record after the registry has settled it. */
  private async removeAfterCancellation(
    registry: JobRegistry,
    id: JobId,
    owner: SessionId | undefined,
  ): Promise<void> {
    try {
      // LocalJobRegistry settles from the producer promise in a following
      // microtask; wait through its public view rather than racing remove.
      const view = await registry.wait(id, JOB_CANCELLATION_SETTLE_MS, owner)
      if (view.status === 'completed' || view.status === 'failed' || view.status === 'killed') {
        registry.remove(id, owner)
      }
    } catch {
      // A cancelled foreground call has no model-visible job id. If the
      // producer refuses to settle within the window, the registry retains it
      // for normal owner disposal rather than turning cancellation into a
      // second error.
    }
  }
}
