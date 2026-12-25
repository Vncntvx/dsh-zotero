import { createSourceWireView } from '../sources/window.js'
/**
 * The literature-trail projection: a pure fold over committed session events
 * that serves the whole trail to the browser without the history window.
 *
 * `apply` records settled Zotero outcomes; `view` freezes the workspace the
 * event fold accumulates. The fold is incremental and its cache is owned by
 * this instance: `apply` extends one {@link SourceWorkspaceIndex} per session
 * state chain, and `view` costs the blocks folded since the last read instead
 * of the whole log. A module-level memo would outlive the registration, so the
 * factory hands back a `dispose` and the service calls it on unload.
 *
 * `evidenceMatch` is left `unknown` here because the connected Server ID is a
 * client probe fact; the browser materializes it with {@link withEvidenceMatch}.
 */

import { z } from 'zod'
import { chunkedListSchema } from '@deepseek-ai/dsh-chunked-list'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import {
  blockCountOf,
  createEventLedgerCache,
  emptyLedgerState,
  appendedFactOf,
  factsOf,
  foldLocatedLedgerEvent,
  pendingBlocksOf,
  settledBlockOf,
  type SourceLedgerProjectionState,
  type SourceLedgerState,
} from '../sources/event-ledger.js'
import { SourceWorkspaceIndex } from '../sources/ledger.js'
import type { ZoteroSourcePageTarget } from '../contract.js'
import type { SourceWorkspace } from '../sources/model.js'
import { sourceWorkspaceSchema } from '../sources/workspace-schema.js'
import { researchBudgetSchema } from '../sources/research-budget.js'
import { asRecord } from '../json.js'

/** The projection key the browser reads. */
const SOURCE_LEDGER_KEY = 'zoteroSources'

const blockFactSchema = z
  .object({
    callId: z.string().min(1),
    seq: z.number().int().nonnegative(),
    callSeq: z.number().int().nonnegative().optional(),
    time: z.number(),
    location: z
      .strictObject({
        sessionId: z.string(),
        formatVersion: z.number().int(),
        inherited: z.literal(true).optional(),
      })
      .optional(),
    name: z.string().min(1),
    argsRaw: z.string(),
    callTime: z.number(),
    content: z.array(z.json()),
    isError: z.boolean(),
    error: z
      .object({ name: z.string(), code: z.string(), reason: z.string().optional() })
      .strict()
      .optional(),
    meta: z.json().optional(),
    tracked: z.literal(true).optional(),
  })
  .strict()

const pendingCallSchema = z
  .object({
    callId: z.string().min(1),
    name: z.string().min(1),
    argsRaw: z.string(),
    seq: z.number().int().nonnegative(),
    time: z.number(),
  })
  .strict()

const singleChunkSchema = chunkedListSchema(blockFactSchema)
const checkpointChunks = z.transform((head, ctx): SourceLedgerState['blockChunks'] => {
  const chunks: NonNullable<SourceLedgerState['blockChunks']>['values'][] = []
  const seen = new Set<object>()
  let node = head
  while (node !== undefined) {
    const record = asRecord(node)
    if (record === undefined || seen.has(record)) {
      ctx.issues.push({ code: 'custom', message: 'Invalid source ledger chunk chain', input: node })
      return z.NEVER
    }
    seen.add(record)
    const { previous, ...shallow } = record
    const parsed = singleChunkSchema.safeParse(shallow)
    if (!parsed.success) {
      ctx.issues.push({ code: 'custom', message: 'Invalid source ledger chunk', input: node })
      return z.NEVER
    }
    chunks.push(parsed.data.values)
    node = previous
  }
  let restored: SourceLedgerState['blockChunks']
  for (let i = chunks.length - 1; i >= 0; i--) {
    restored = { values: chunks[i]!, ...(restored === undefined ? {} : { previous: restored }) }
  }
  return restored
})

/**
 * The fold state's strict schema. Exported so the spec can prove the bounds
 * the writer respects are also the bounds a replayed state must satisfy.
 */
export const ledgerStateSchema: z.ZodType<SourceLedgerState> = z
  .object({
    // Validate each chunk with the Harness schema. Walking the chain here
    // keeps validation independent of the call stack depth at long checkpoints.
    blockChunks: checkpointChunks.optional(),
    researchBudget: researchBudgetSchema.optional(),
    researchJobs: z
      .record(
        z.string(),
        z.strictObject({ callId: z.string(), owner: z.string(), kind: z.string() }),
      )
      .optional(),
    pending: z.record(z.string(), pendingCallSchema),
  })
  .strict()

const stateSchema = z
  .object({
    ledger: ledgerStateSchema,
    session: z
      .strictObject({
        id: z.string(),
        formatVersion: z.number().int(),
        inherited: z.number().int(),
      })
      .optional(),
  })
  .strict()

type SourceLedgerProjectionDefinition = Omit<
  ProjectionDefinition<typeof SOURCE_LEDGER_KEY, SourceLedgerProjectionState>,
  'wire'
> & {
  readonly wire: {
    readonly viewSchema: typeof sourceWorkspaceSchema
    readonly view: (state: SourceLedgerProjectionState) => SourceWorkspace
    readonly summary: false
  }
}

/** One session's incremental fold; `index.applied` is the number of blocks it covers. */
interface LedgerChain {
  readonly index: SourceWorkspaceIndex
  head: SourceLedgerState['blockChunks']
}

/** The literature-trail projection together with the fold cache it owns. */
export interface SourceLedgerProjection {
  researchOf(state: SourceLedgerProjectionState): SourceWorkspaceIndex['research']
  readonly definition: SourceLedgerProjectionDefinition
  /**
   * The complete (unwindowed) workspace at one state. Repeated reads of the
   * same state and windowing shape return the same object, and the full and
   * wire views share one fold/index (not one object: their shapes differ).
   * @param state - the projection state to read.
   * @param currentServerId - the connected instance's Server ID, when known.
   * @returns the aggregated workspace over the full fold.
   */
  fullWorkspaceOf(state: SourceLedgerProjectionState, currentServerId?: string): SourceWorkspace
  pageOf(
    state: SourceLedgerProjectionState,
    target: ZoteroSourcePageTarget,
    offset: number,
    limit: number,
    currentServerId?: string,
  ): ReturnType<SourceWorkspaceIndex['page']>
  /**
   * Drop every cached fold and view. The definition stays usable: the next
   * read rebuilds once from the state it is handed.
   */
  dispose(): void
}

/**
 * Create the literature-trail projection and the fold cache it owns.
 *
 * Fork-inherited events are folded like any other: a forked session's trail is
 * the history its user can see. The fold is lazy: a session whose trail is
 * never viewed stores its blocks but builds no index; the first view builds
 * one from the whole log, and every later apply extends it.
 * @returns the definition to register, plus the full-view reader and the disposer.
 */
export function createSourceLedgerProjection(): SourceLedgerProjection {
  /**
   * The fold cache: one chain per state the harness handed back. A state that
   * this instance never folded (a restored checkpoint, or one whose index
   * moved past it) is rebuilt from its own blocks once, then keeps folding, so
   * a cold or interleaved read is linear instead of wrong.
   */
  let compactView = createSourceWireView()
  let chains = new WeakMap<SourceLedgerProjectionState, LedgerChain>()

  const currentChain = (state: SourceLedgerProjectionState): LedgerChain | undefined => {
    const chain = chains.get(state)
    if (chain === undefined) return undefined
    return chain.head === state.ledger.blockChunks ? chain : undefined
  }

  const chainOf = (state: SourceLedgerProjectionState): LedgerChain => {
    const current = currentChain(state)
    if (current !== undefined) return current
    const index = new SourceWorkspaceIndex()
    for (const fact of factsOf(state.ledger)) index.apply(settledBlockOf(fact))
    const rebuilt: LedgerChain = { index, head: state.ledger.blockChunks }
    chains.set(state, rebuilt)
    return rebuilt
  }

  const read = (
    state: SourceLedgerProjectionState,
    currentServerId: string | undefined,
    windowed: boolean,
  ): SourceWorkspace =>
    chainOf(state).index.workspace(pendingBlocksOf(state.ledger), {
      ...(currentServerId === undefined ? {} : { currentServerId }),
      windowed,
    })

  const ledgerCache = createEventLedgerCache()
  const definition: SourceLedgerProjectionDefinition = {
    key: SOURCE_LEDGER_KEY,
    // Rebuild checkpoints from durable events to recover the current evidence coordinates.
    stateVersion: 9,
    stateSchema,
    init: (header, inherited) => ({
      ledger: emptyLedgerState() satisfies SourceLedgerState,
      ...(header && {
        session: { id: String(header.id), formatVersion: header.version, inherited },
      }),
    }),
    apply: (state, event) => {
      const session = state.session
      const location =
        session === undefined
          ? undefined
          : {
              sessionId: session.id,
              formatVersion: session.formatVersion,
              ...(event.seq < session.inherited ? { inherited: true as const } : {}),
            }
      const ledger = foldLocatedLedgerEvent(state.ledger, event, location, ledgerCache)
      if (ledger === state.ledger) return state
      const next = { ...state, ledger }
      const chain = currentChain(state)
      if (chain !== undefined) {
        const fact = appendedFactOf(state.ledger, ledger)
        if (fact !== undefined) chain.index.apply(settledBlockOf(fact))
        chain.head = ledger.blockChunks
        chains.set(next, chain)
      }
      return next
    },
    wire: {
      summary: false,
      viewSchema: sourceWorkspaceSchema,
      view: (state) =>
        compactView(read(state, undefined, true), blockCountOf(state.ledger, ledgerCache)),
    },
  }

  return {
    definition,
    researchOf: (state) => chainOf(state).index.research,
    fullWorkspaceOf: (state, currentServerId) => read(state, currentServerId, false),
    pageOf: (state, target, offset, limit, currentServerId) =>
      chainOf(state).index.page(
        pendingBlocksOf(state.ledger),
        target,
        offset,
        limit,
        currentServerId,
      ),
    dispose: () => {
      ledgerCache.chunkCounts = new WeakMap()
      ledgerCache.dispatchesByHead = new WeakMap()
      chains = new WeakMap()
      compactView = createSourceWireView()
    },
  }
}
