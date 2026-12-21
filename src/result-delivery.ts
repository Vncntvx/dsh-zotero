import { receiptSchema, type DeliveredResult } from './result-contract.js'
export { fileSchema, receiptSchema, isFileAttachmentRef } from './result-contract.js'
/**
 * Complete tool values backed by standard Harness attachments and durable receipts.
 * Native delivery uses the Harness token estimator and a standard FileBlock.
 * Programs receive the declared result. The versioned attachment also serves
 * downloads, nested context, and durable job receipts.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Session } from '@deepseek-ai/dsh-session'
import { createHash } from 'node:crypto'
import { isAttachmentError } from '@deepseek-ai/dsh-attachment'
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { estimateContent } from '@deepseek-ai/dsh-token-meter/estimate'
import { defineDomain, domainTable, type Domain } from '@deepseek-ai/dsh-storage-domain'
import type {} from '@deepseek-ai/dsh-tool-registry-ptc/types'
import { validateJsonSchemaValue } from '@deepseek-ai/dsh-tools'
import { ToolContextUnavailableError, ToolOutputError } from '@deepseek-ai/dsh-tools'
import type { ToolDefinition, ToolExecution, ToolExecutionToken } from '@deepseek-ai/dsh-tools'
import { snapshotJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { z } from 'zod'
import type { ResolvedConfig } from './config.js'
import { PARSED_SEARCH_TOOL, RESULT_RECEIPT_PREFIX } from './constants.js'
import { SCHOLARLY_RESULT_TOOLS } from './result-receipt.js'
import { bytesToHex } from './sha256-hex.js'
import {
  ZOTERO_OUTPUT_TOO_LARGE,
  ZOTERO_UNEXPECTED,
  errorMessageOf,
  ZoteroError,
} from './errors.js'
import { asRecord } from './json.js'
import { isJobArm } from './job-runner.js'
import type { DiagnosticSink } from './diagnostics.js'

/** A broken producer cannot hold plugin teardown forever. */
export const RESULT_DELIVERY_DRAIN_MS = 5_000
const MAX_SESSION_DELIVERIES = 128
const MAX_TOTAL_DELIVERIES = 1024

/** Opaque path-safe keys work with every official storageDomain backend. */
export async function resultReceiptKey(...coordinates: string[]): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(coordinates))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return bytesToHex(new Uint8Array(digest))
}

const resultDomain = defineDomain({
  name: 'zotero_results',
  version: 1,
  layout: 'per-record',
  invalidRecords: 'backup-and-skip',
  tables: { receipts: domainTable(receiptSchema), scholarly_cards: domainTable(receiptSchema) },
})
type Receipt = z.infer<typeof receiptSchema>
type PreparedResult = { result: DeliveredResult; content?: ContentBlock[] }
export type { DeliveredResult } from './result-contract.js'

async function fileRefForJson(
  value: unknown,
  name: string,
  signal: AbortSignal,
): Promise<FileAttachmentRef> {
  const hash = createHash('sha256')
  let bytes = 0
  for await (const chunk of jsonBytes(value, signal)) {
    hash.update(chunk)
    bytes += chunk.byteLength
  }
  return {
    attachmentId: `sha256:${hash.digest('hex')}` as FileAttachmentRef['attachmentId'],
    name,
    bytes,
  }
}

/** A registration transform applied to one tool definition before it is registered. */
export type ToolWrapper = (definition: ToolDefinition) => ToolDefinition

/** The pass-through wrapper for registrations that need no delivery envelope. */
export const identityToolWrapper: ToolWrapper = (definition) => definition

/** JSON encoder with bounded string chunks, including pathological single-line fields. */
export async function* jsonBytes(value: unknown, signal?: AbortSignal): AsyncGenerator<Uint8Array> {
  const encode = (text: string) => new TextEncoder().encode(text)
  signal?.throwIfAborted()
  if (typeof value === 'string') {
    yield encode('"')
    for (let offset = 0; offset < value.length;) {
      signal?.throwIfAborted()
      let end = Math.min(value.length, offset + 4096)
      if (end < value.length && /[\uD800-\uDBFF]/.test(value[end - 1]!)) end--
      yield encode(JSON.stringify(value.slice(offset, end)).slice(1, -1))
      offset = end
    }
    yield encode('"')
  } else if (Array.isArray(value)) {
    yield encode('[')
    for (let index = 0; index < value.length; index++) {
      if (index > 0) yield encode(',')
      yield* jsonBytes(value[index] ?? null, signal)
    }
    yield encode(']')
  } else if (value !== null && typeof value === 'object') {
    yield encode('{')
    let first = true
    for (const [key, entry] of Object.entries(value)) {
      if (entry === undefined) continue
      if (!first) yield encode(',')
      first = false
      yield encode(`${JSON.stringify(key)}:`)
      yield* jsonBytes(entry, signal)
    }
    yield encode('}')
  } else yield encode(JSON.stringify(value) ?? 'null')
}

/**
 * Count an inline result's bytes and recover its canonical text in one pass.
 *
 * `jsonBytes` is the only encoder: decoding each chunk with a streaming
 * `TextDecoder` rebuilds exactly the text that encoder emitted, so the caller
 * no longer pays for a second `JSON.stringify` of the same object. A chunk may
 * split a multi-byte UTF-8 sequence, which is why the decoder stays open until
 * the final `decode()`; `jsonBytes` additionally avoids splitting surrogate
 * pairs. Returning `undefined` at the first chunk past `limit` preserves the
 * original early-exit behaviour (including the generator's cleanup).
 *
 * The value must be JSON-shaped (`JsonValue`): encoder and `JSON.stringify`
 * agree on strings, arrays, plain objects, skipped `undefined` properties and
 * non-finite numbers, but not on `toJSON()` hosts such as `Date` or BigInt.
 * @param value - the object to encode.
 * @param limit - maximum byte length before the inline branch gives up.
 * @param signal - cancellation carried into every encoded chunk.
 * @returns byte count and canonical text, or undefined when over the limit.
 */
export async function inlineJson(
  value: unknown,
  limit: number,
  signal?: AbortSignal,
): Promise<{ bytes: number; canonical: string } | undefined> {
  const decoder = new TextDecoder()
  let bytes = 0
  let canonical = ''
  for await (const chunk of jsonBytes(value, signal)) {
    bytes += chunk.byteLength
    if (bytes > limit) return undefined
    canonical += decoder.decode(chunk, { stream: true })
  }
  canonical += decoder.decode()
  return { bytes, canonical }
}

export function renderDelivered(
  value: DeliveredResult,
  render: (value: JsonValue) => ContentBlock[],
): ContentBlock[] {
  return value.delivery === 'inline'
    ? render(value.data)
    : [
        {
          type: 'text',
          text: receiptText(JSON.stringify(value)),
        },
        { type: 'file', attachment: value.file as FileAttachmentRef },
      ]
}

function receiptText(canonical: string): string {
  return `${RESULT_RECEIPT_PREFIX}${canonical}\nFull versioned JSON is in the attached file. Parse with run_code Node file APIs for long fields; line-based read previews may truncate individual lines.`
}

function receiptContentWithinBudget(
  receipt: Receipt,
  config: ResolvedConfig,
): ContentBlock[] | undefined {
  const content = renderDelivered(receipt, () => [])
  return estimateContent(content) <= config.maxInlineResultTokens &&
    new TextEncoder().encode(JSON.stringify(content)).byteLength <= config.maxInlineResultBytes
    ? content
    : undefined
}

function compactEvidenceReceipt(receipt: Receipt): Receipt {
  if (!receipt.facts) return receipt
  const { evidenceRefs, researchSources, researchAbstract, researchPreview, ...facts } =
    receipt.facts
  if (
    [evidenceRefs, researchSources, researchAbstract, researchPreview].every(
      (value) => value === undefined,
    )
  )
    return receipt
  return { ...receipt, facts: { ...facts, detailOmitted: true } }
}

/** Fit the chat receipt into the inline budget by dropping detail fields first. */
function fitReceiptWithinBudget(
  receipt: Receipt,
  config: ResolvedConfig,
): ContentBlock[] | undefined {
  let content = receiptContentWithinBudget(receipt, config)
  for (const field of ['cardData', 'items', 'notesPreview', 'annotationsPreview']) {
    if (content !== undefined) break
    if (receipt.facts?.[field] !== undefined) {
      delete receipt.facts[field]
      if (receipt.facts) receipt.facts.detailOmitted = true
      content = receiptContentWithinBudget(receipt, config)
    }
  }
  if (content === undefined) {
    const compact = compactEvidenceReceipt(receipt)
    if (compact !== receipt) {
      if (receipt.facts) receipt.facts.detailOmitted = true
      content = receiptContentWithinBudget(compact, config)
    }
  }
  return content
}

export class ResultDelivery {
  private facility?: unknown
  private domain?: Promise<Domain<typeof resultDomain>>
  private readonly domains = new Set<Promise<Domain<typeof resultDomain>>>()
  private stopping = false
  private committing = Promise.resolve()
  private readonly pending = new Set<Promise<unknown>>()
  private readonly outputs = new Map<string, ToolDefinition['output']>()
  /**
   * One publication per owning call. A foreground settle and a promotion can
   * both reach the same call after a timeout; deduplicating in flight keeps
   * them from streaming the same body twice.
   */
  private readonly publishing = new Map<string, Promise<PreparedResult>>()
  constructor(
    private readonly ctx: Context,
    private readonly config: () => ResolvedConfig,
    private readonly diagnostics?: DiagnosticSink,
    private readonly researchJobOf?: (
      session: Session,
      jobId: string,
    ) => { readonly callId: string; readonly owner: string } | undefined,
  ) {
    ctx.effect(() => async () => {
      this.stopping = true
      const cleanup = (async () => {
        // Accepted producers retain their storage handles until they settle.
        // A late producer can finish its receipt without writing to a closed table.
        while (this.pending.size > 0) await Promise.allSettled([...this.pending])
        await Promise.all([...this.domains].map(async (opening) => (await opening).close()))
      })()
      {
        let timer: ReturnType<typeof setTimeout> | undefined
        const deadline = new Promise<'timeout'>((resolve) => {
          timer = setTimeout(() => resolve('timeout'), RESULT_DELIVERY_DRAIN_MS)
          timer.unref?.()
        })
        try {
          const outcome = await Promise.race([cleanup.then(() => 'drained' as const), deadline])
          if (outcome === 'timeout') {
            this.diagnostics?.warn(
              'delivery.drain.timeout',
              'Result delivery cleanup exceeded its deadline; accepted producers retain their storage until settlement.',
              { pending: this.pending.size, deadlineMs: RESULT_DELIVERY_DRAIN_MS },
            )
            void cleanup.catch((error) =>
              this.diagnostics?.warn('delivery.drain.failed', errorMessageOf(error)),
            )
          }
        } finally {
          if (timer !== undefined) clearTimeout(timer)
        }
      }
    })
  }
  track<T>(promise: Promise<T>): Promise<T> {
    this.pending.add(promise)
    void promise.then(
      () => this.pending.delete(promise),
      () => this.pending.delete(promise),
    )
    return promise
  }
  private async resultDomain() {
    this.assertActive()
    // The facility is resolved per call and the opened domain is cached
    // against it: a storageDomain replacement must be picked up instead of
    // pinning a handle to a facility that was disposed with its own fiber.
    const facility = this.ctx.get('storageDomain')
    if (!facility) {
      throw new ToolContextUnavailableError(
        'Complete result delivery requires storageDomain and attachments services.',
      )
    }
    if (this.domain === undefined || this.facility !== facility) {
      this.facility = facility
      const opening = facility.open(resultDomain)
      this.domain = opening
      this.domains.add(opening)
      void opening.catch(() => {
        this.domains.delete(opening)
        if (this.domain === opening) {
          this.domain = undefined
          this.facility = undefined
        }
      })
    }
    return await this.domain
  }
  private async receipts() {
    return (await this.resultDomain()).table('receipts')
  }
  async prepare(
    exec: ToolExecution,
    data: JsonValue,
    render: (value: JsonValue) => ContentBlock[],
    signal: AbortSignal,
    jobId?: string,
    facts?: JsonValue | (() => JsonValue | undefined),
  ): Promise<DeliveredResult> {
    return (await this.prepareResult(exec, data, render, signal, jobId, facts)).result
  }
  private async prepareResult(
    exec: ToolExecution,
    data: JsonValue,
    render: (value: JsonValue) => ContentBlock[],
    signal: AbortSignal,
    jobId?: string,
    facts?: JsonValue | (() => JsonValue | undefined),
    cardOnly = false,
  ): Promise<PreparedResult> {
    this.assertActive()
    const dedupeKey = JSON.stringify([exec.agent?.session?.header.id, exec.callId])
    const running = this.publishing.get(dedupeKey)
    if (running) return await running
    const task = this.track(this.publish(exec, data, render, signal, jobId, facts, cardOnly))
    this.publishing.set(dedupeKey, task)
    try {
      return await task
    } finally {
      if (this.publishing.get(dedupeKey) === task) this.publishing.delete(dedupeKey)
    }
  }
  private assertActive(): void {
    if (this.stopping) throw new ToolContextUnavailableError('Result delivery is stopping.')
  }
  private async publish(
    exec: ToolExecution,
    data: JsonValue,
    render: (value: JsonValue) => ContentBlock[],
    signal: AbortSignal,
    jobId?: string,
    facts?: JsonValue | (() => JsonValue | undefined),
    cardOnly = false,
  ): Promise<PreparedResult> {
    const config = this.config()
    const parsedFacts =
      exec.name === PARSED_SEARCH_TOOL && typeof facts === 'function'
        ? asRecord(facts())
        : undefined
    if (!cardOnly && jobId === undefined) {
      const inline = await inlineJson(data, config.maxInlineResultBytes, signal)
      if (inline !== undefined) {
        const content = render(data)
        if (
          estimateContent([{ type: 'text', text: inline.canonical }]) <=
            config.maxInlineResultTokens &&
          estimateContent(content) <= config.maxInlineResultTokens &&
          new TextEncoder().encode(JSON.stringify(content)).byteLength <=
            config.maxInlineResultBytes
        ) {
          if (parsedFacts === undefined || parsedFacts.cardData !== undefined)
            return { result: { delivery: 'inline', data } }
          // The canonical result fits the model budget but the complete card
          // would not fit Session metadata. Save a presentation attachment only.
          cardOnly = true
        }
      }
    }
    const attachments = this.ctx.get('attachments')
    const sessionId = exec.agent?.session?.header.id
    if (!attachments || sessionId === undefined)
      throw new ToolContextUnavailableError(
        'Complete result delivery requires attachments and an owning Session.',
      )
    const table = await this.receipts()
    const scholarlyCards =
      cardOnly || (jobId !== undefined && SCHOLARLY_RESULT_TOOLS.has(exec.name))
        ? (await this.resultDomain()).table('scholarly_cards')
        : undefined
    const key = await resultReceiptKey(sessionId, exec.callId)
    const existing = scholarlyCards?.get(key) ?? table.get(key)
    const projected =
      typeof facts === 'function'
        ? facts()
        : (facts ?? this.outputs.get(exec.name)?.presentationMeta?.(exec.arguments, data))
    const projection = asRecord(projected) === undefined ? undefined : { ...asRecord(projected) }
    if (projection !== undefined) delete projection.cardData
    const record = asRecord(data)
    if (projection && typeof record?.outputFile === 'string')
      Object.assign(projection, {
        outputFile: record.outputFile,
        delivered: record.delivered === true,
      })
    const fileName = `${exec.name}-result.json`
    const filePayload = { version: 1, tool: exec.name, request: exec.arguments, data }
    const plannedFile = existing?.file ?? (await fileRefForJson(filePayload, fileName, signal))
    const bytes = plannedFile.bytes
    const createdAt = existing?.createdAt ?? Date.now()
    const estimatedReceipt = receiptSchema.parse({
      delivery: 'file',
      version: 1,
      tool: exec.name,
      sessionId,
      callId: exec.callId,
      ...(jobId ? { jobId } : {}),
      summary: `${exec.name}: full result persisted (${bytes} bytes).`,
      createdAt,
      file: plannedFile,
      ...(asRecord(projection) ? { facts: projection } : {}),
    })
    if (
      !cardOnly &&
      scholarlyCards === undefined &&
      fitReceiptWithinBudget(estimatedReceipt, config) === undefined
    )
      throw new ZoteroError(
        'Result reference exceeds the configured inline budget.',
        ZOTERO_OUTPUT_TOO_LARGE,
      )
    let saved = existing?.file
    if (saved === undefined) {
      try {
        saved = await attachments.saveFileStream({
          name: fileName,
          signal,
          data: jsonBytes(filePayload, signal),
        })
      } catch (error) {
        if (isAttachmentError(error) && error.code === 'ATTACHMENT_FILES_UNSUPPORTED')
          throw new ZoteroError(
            'This result exceeds the inline budget, and the configured attachment backend cannot store complete files. Configure a file-capable attachment backend and repeat the read.',
            ZOTERO_OUTPUT_TOO_LARGE,
            { cause: error },
          )
        throw error
      }
    }
    if (
      saved.attachmentId !== plannedFile.attachmentId ||
      saved.name !== plannedFile.name ||
      saved.bytes !== plannedFile.bytes
    ) {
      throw new ZoteroError(
        'The attachment provider returned a file reference that does not match the complete result.',
        ZOTERO_UNEXPECTED,
      )
    }
    // Publication is settle-once-begun from here: saveFileStream itself cleans
    // up a mid-stream abort (staged temp files), but once the file is
    // published the attachment store has no way to reclaim it, so the receipt
    // writes below run to completion regardless of the signal — either no file
    // and no receipt, or the file and all of its receipts. Cancelling before
    // the save still aborts cleanly, and the aborted caller still observes its
    // own abort; the durable record must not depend on that race.
    const receipt = receiptSchema.parse({
      delivery: 'file',
      version: 1,
      tool: exec.name,
      sessionId,
      callId: exec.callId,
      ...(jobId ? { jobId } : {}),
      summary: `${exec.name}: full result persisted (${saved.bytes} bytes).`,
      createdAt,
      file: saved,
      ...(asRecord(projection) ? { facts: projection } : {}),
    })
    const content = cardOnly ? undefined : fitReceiptWithinBudget(receipt, config)
    if (!cardOnly && scholarlyCards === undefined && content === undefined) {
      throw new ZoteroError(
        'Result reference exceeds the configured inline budget.',
        ZOTERO_OUTPUT_TOO_LARGE,
      )
    }
    const commit = this.committing.then(async () => {
      if (cardOnly) {
        await scholarlyCards!.put(key, receipt)
        await this.pruneTable(scholarlyCards!, sessionId)
      } else {
        if (scholarlyCards !== undefined) await scholarlyCards.put(key, receipt)
        await table.put(key, receipt)
        if (jobId) await table.put(await resultReceiptKey('job', sessionId, jobId), receipt)
        await this.pruneTable(table, sessionId)
      }
    })
    this.committing = commit.catch(() => {})
    await commit
    return { result: receipt, ...(content === undefined ? {} : { content }) }
  }

  wrapScholarlyCard(definition: ToolDefinition): ToolDefinition {
    const output = definition.output
    const projections = new WeakMap<object, JsonValue>()
    return {
      ...definition,
      output: {
        ...output,
        presentationMeta: (args, value) => {
          const key = asRecord(args)
          const meta = key === undefined ? undefined : projections.get(key)
          if (key !== undefined) projections.delete(key)
          return {
            ...asRecord(meta ?? output.presentationMeta?.(args, value)),
            cardTool: definition.name,
          } as JsonValue
        },
      },
      execute: async (args, exec) => {
        const value = snapshotJsonValue(await definition.execute(args, exec)) as
          JsonValue | undefined
        if (value === undefined)
          throw new ToolOutputError(definition.name, ['Result must be lossless JSON data.'])
        if (isJobArm(value)) return value
        const key = asRecord(exec.arguments)
        const meta = asRecord(output.presentationMeta?.(exec.arguments, value))
        if (key === undefined || meta === undefined || !meta.card || meta.cardData !== undefined)
          return value
        if (exec.agent?.session === undefined) return value
        try {
          const { result } = await this.prepareResult(
            exec,
            value,
            (data) => output.render(args, data),
            exec.signal,
            undefined,
            () => meta as JsonValue,
            true,
          )
          if (result.delivery === 'file')
            projections.set(key, { ...meta, cardFile: result.file } as JsonValue)
        } catch (error) {
          exec.signal.throwIfAborted()
          this.diagnostics?.warn('delivery.card-failed', errorMessageOf(error), { tool: exec.name })
          projections.set(key, { ...meta, cardFileFailed: true } as JsonValue)
        }
        return value
      },
    }
  }
  wrap(definition: ToolDefinition): ToolDefinition {
    const output = definition.output
    this.outputs.set(definition.name, output)
    const contentByCall = new WeakMap<ToolExecutionToken, ContentBlock[]>()
    const deliveryByArguments = new WeakMap<
      object,
      { result: DeliveredResult; cardOnly: boolean }
    >()
    return {
      ...definition,
      output: {
        ...output,
        presentationMeta: (args, value) => {
          const key = asRecord(args)
          const prepared = key === undefined ? undefined : deliveryByArguments.get(key)
          if (key !== undefined) deliveryByArguments.delete(key)
          const delivered = prepared?.result
          if (delivered?.delivery === 'file')
            return prepared!.cardOnly
              ? ({
                  ...(asRecord(delivered.facts) ?? {}),
                  delivery: 'inline',
                  cardTool: definition.name,
                  cardFile: delivered.file,
                } as JsonValue)
              : ({
                  ...(asRecord(delivered.facts) ?? {}),
                  delivery: 'file',
                  file: delivered.file,
                } as JsonValue)
          const meta = output.presentationMeta?.(args, value)
          return delivered?.delivery === 'inline'
            ? ({ ...(asRecord(meta) ?? {}), delivery: 'inline' } as JsonValue)
            : (meta ?? {})
        },
      },
      projectContent: (exec, result) => {
        const content = contentByCall.get(exec.token)
        contentByCall.delete(exec.token)
        return !result.isError && content !== undefined
          ? content
          : definition.projectContent?.(exec, result)
      },
      execute: (args, exec) => {
        this.assertActive()
        return this.track(
          (async () => {
            const candidate = await definition.execute(args, exec)
            const value = snapshotJsonValue(candidate) as JsonValue | undefined
            if (value === undefined)
              throw new ToolOutputError(definition.name, ['Result must be lossless JSON data.'])
            if (isJobArm(value)) return value
            const violations = validateJsonSchemaValue(output.schema, value)
            if (violations.length) throw new ToolOutputError(definition.name, violations)
            const { result: delivered, content } = await this.prepareResult(
              exec,
              value,
              (data) => output.render(args, data),
              exec.signal,
              undefined,
              () => output.presentationMeta?.(args, value),
            )
            const key = asRecord(exec.arguments)
            if (key !== undefined)
              deliveryByArguments.set(key, {
                result: delivered,
                cardOnly: delivered.delivery === 'file' && content === undefined,
              })
            if (content !== undefined) {
              contentByCall.set(exec.token, content)
              if (exec.parent)
                exec.deferContext(createUserMessage({ content, source: { kind: 'ptc-mode' } }))
            }
            return value
          })(),
        )
      },
    }
  }
  async receipt(sessionId: string, callId: string): Promise<Receipt | undefined> {
    return (await this.receipts()).get(await resultReceiptKey(sessionId, callId))
  }

  async scholarlyCardReceipt(sessionId: string, callId: string): Promise<Receipt | undefined> {
    const key = await resultReceiptKey(sessionId, callId)
    return (
      (await this.resultDomain()).table('scholarly_cards').get(key) ??
      (await this.receipts()).get(key)
    )
  }

  /** FIFO retention counts deliveries, keeping their call and job aliases together. */
  async pruneReceipts(sessionId: string, max = MAX_SESSION_DELIVERIES): Promise<number> {
    const table = await this.receipts()
    return this.pruneTable(table, sessionId, max)
  }
  private async pruneTable(
    table: Awaited<ReturnType<ResultDelivery['receipts']>>,
    sessionId: string,
    max = MAX_SESSION_DELIVERIES,
  ): Promise<number> {
    const deliveries = new Map<string, { sessionId: string; createdAt: number; keys: string[] }>()
    for (const [key, receipt] of table.entries()) {
      const identity = JSON.stringify([receipt.sessionId, receipt.callId])
      let entry = deliveries.get(identity)
      if (entry === undefined) {
        entry = { sessionId: receipt.sessionId, createdAt: receipt.createdAt, keys: [] }
        deliveries.set(identity, entry)
      }
      entry.keys.push(key)
    }
    const ordered = [...deliveries].sort((a, b) => a[1].createdAt - b[1].createdAt)
    const sessionDeliveries = ordered
      .filter(([, entry]) => entry.sessionId === sessionId)
      .map(([key]) => key)
    const remove = new Set(sessionDeliveries.slice(0, Math.max(0, sessionDeliveries.length - max)))
    let remaining = deliveries.size - remove.size
    for (const [identity] of ordered) {
      if (remaining <= MAX_TOTAL_DELIVERIES) break
      if (remove.has(identity)) continue
      remove.add(identity)
      remaining -= 1
    }
    const keys = [...remove].flatMap((identity) => deliveries.get(identity)!.keys)
    return keys.length === 0 ? 0 : await table.deleteMany(keys)
  }
  installJobs(): void {
    this.ctx.on('tools/post-execute', async (exec, result, next) => {
      if (exec.name !== 'job_output' || result.isError || !exec.agent) return next()
      const jobId = asRecord(exec.arguments)?.job_id
      if (typeof jobId !== 'string') return next()
      const job = this.ctx
        .get('jobs')
        ?.list(exec.agent.id)
        .find((entry) => entry.id === jobId)
      if (
        !job ||
        (job.kind !== 'zotero' && job.kind !== 'scholarly') ||
        job.owner !== exec.agent.id ||
        job.status !== 'completed'
      )
        return next()
      const session = exec.agent.session.header.id
      // Receipt lookup is a delivery enhancement, not a job-output requirement:
      // a missing or failing storage facility leaves the job's own result intact
      // instead of turning a completed job into a tool failure.
      let receipt: Receipt | undefined
      try {
        const table = await this.receipts()
        receipt = table.get(await resultReceiptKey('job', session, jobId))
        if (!receipt) {
          // The two receipt puts are not atomic: a crash or storage failure
          // between them can leave the per-call receipt without its job-key
          // twin. Reconcile by the job id the receipt itself carries instead of
          // dropping the re-attach — the write domain's reconcile-never-retry
          // discipline applied to the delivery side.
          for (const [, candidate] of table.entries()) {
            if (candidate.jobId === jobId && candidate.sessionId === session) {
              receipt = candidate
              break
            }
          }
        }
      } catch (error) {
        this.ctx.logger?.warn?.(
          `job_output receipt lookup failed; delivering the job result without it: ${errorMessageOf(error)}`,
        )
        return next()
      }
      if (
        !receipt ||
        receipt.sessionId !== session ||
        receipt.jobId !== jobId ||
        (job.kind === 'scholarly' && !SCHOLARLY_RESULT_TOOLS.has(receipt.tool))
      )
        return next()
      if (job.kind === 'scholarly') {
        const origin = this.researchJobOf?.(exec.agent.session, jobId)
        if (origin === undefined || origin.callId !== receipt.callId || origin.owner !== session)
          return next()
      }
      const decision = await next()
      if (decision.kind !== 'accept' || Object.hasOwn(decision, 'value')) return decision
      const content =
        receiptContentWithinBudget(receipt, this.config()) ??
        receiptContentWithinBudget(compactEvidenceReceipt(receipt), this.config())
      if (content === undefined) return decision
      return {
        kind: 'accept',
        content: [...(decision.content ?? result.content), ...content],
        additionalContexts: [
          ...(decision.additionalContexts ?? []),
          ...(exec.parent ? [createUserMessage({ content, source: { kind: 'ptc-mode' } })] : []),
        ],
      }
    })
  }
}
