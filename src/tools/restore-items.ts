import { assertWritePayload } from '../write-bounds.js'
import { requireWriteSelection } from '../write-item-rules.js'
import type { Context } from '@deepseek-ai/cordis'
import { planValue, WRITE_AUTHORIZATION_PLAN_LINE } from '../write-plan.js'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import {
  type InferArgs,
  type InferValue,
  type ToolResult,
  type ToolResultView,
} from '@deepseek-ai/dsh-tools'
import { defineZoteroTool as defineTool } from '../define-tool.js'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { metaRecordOf, renderDeclined } from './present.js'
import {
  COMMITTED_UNVERIFIED_VARIANT,
  DECLINED_OUTPUT_SCHEMA,
  WRITE_FAILURE_ITEM,
  declinedWriteTitle,
  libraryVersionLine,
} from '../write-present.js'
import { parseWritableRef, assertWriteList, WRITE_REF_ARG_HINT } from './validate.js'
import { WRITE_PLAN_LIBRARY_LINE, WRITE_PLAN_OUTCOME_DESCRIPTION } from '../write-approval.js'
import { ZOTERO_WRITE_OBJECT_BATCH } from '../constants.js'
import type { ZoteroService } from '../service.js'
import type { ZoteroRestoreItemsOutcome, ZoteroRestoreItemsRequest } from '../types.js'

export const PARAMETERS = {
  refs: {
    type: 'array',
    required: true,
    items: { type: 'string' },
    description: `Trashed ${WRITE_REF_ARG_HINT} refs to restore.`,
  },
} as const
type Args = InferArgs<typeof PARAMETERS>

/** One restored item: the closed shape `ZoteroRestoreItemResult` carries. */
const RESTORED_ITEM = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ref: { type: 'string', required: true },
    restored: { type: 'boolean', required: true },
    alreadyPresent: { type: 'boolean' },
    version: { type: 'integer', required: true },
    libraryVersion: { type: 'integer' },
    serverId: { type: 'string' },
    children: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { ref: { type: 'string', required: true } },
      },
    },
  },
} as const

const OUTPUT = {
  oneOf: [
    DECLINED_OUTPUT_SCHEMA,
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['restored', 'partial', 'failed'], required: true },
        restored: { type: 'array', required: true, items: RESTORED_ITEM },
        unverified: { type: 'array', required: true, items: COMMITTED_UNVERIFIED_VARIANT },
        failed: { type: 'array', required: true, items: WRITE_FAILURE_ITEM },
        serverId: { type: 'string' },
      },
    },
  ],
} as const
type Output = InferValue<typeof OUTPUT>

function restoreItemsPlan(args: Args): string {
  return [
    '**Restore Zotero Trash items**',
    WRITE_PLAN_LIBRARY_LINE,
    `- Items: ${args.refs.map(planValue).join(', ')}`,
    WRITE_AUTHORIZATION_PLAN_LINE,
    "Each item's whole child graph (attachments, notes, annotations) is restored children-first, every node under its own version precondition, and the graph is read back to prove the restore; failures and unverified receipts are reported per ref with the refs already acknowledged. Never retry an unverified receipt.",
  ].join('\n')
}

export function renderRestoreItems(_args: Args, value: Output): ContentBlock[] {
  if (value.kind === 'declined') return renderDeclined(value)
  const written = value.restored.filter((item) => item.restored)
  const alreadyLive = value.restored.filter((item) => item.alreadyPresent === true)
  return [
    {
      type: 'text',
      text: [
        `Restored ${written.length} item(s) from Trash; ${alreadyLive.length} already live; ${value.unverified.length} unverified; ${value.failed.length} failed.`,
        ...value.restored.map((item) => {
          if (item.alreadyPresent === true) {
            return `- Already live in the library (nothing written): ${item.ref} (version ${item.version}).`
          }
          const children =
            item.children === undefined
              ? ''
              : ` Restored ${item.children.length} child object(s) beside it.`
          const version = libraryVersionLine({
            libraryVersion: item.libraryVersion ?? item.version,
            serverId: item.serverId,
          })
          return `- Restored ${item.ref} (version ${item.version}).${children} ${version}`
        }),
        ...value.failed.map(
          (item) =>
            `- Failed ${item.ref ?? `index ${item.index}`}: ${item.code}: ${item.message}${item.completedRefs === undefined ? '' : `\n  Completed refs: ${item.completedRefs.join(', ')}`}`,
        ),
        ...value.unverified.map((item) => {
          const identity = item.ref ?? `key ${item.key ?? 'unknown'}`
          const parent =
            item.parentRef === undefined ? '' : ` The write was issued for ${item.parentRef}.`
          const acknowledged =
            item.completedRefs === undefined || item.completedRefs.length === 0
              ? ''
              : ` Refs acknowledged before the outcome turned unknown: ${item.completedRefs.join(', ')}.`
          return `- Unverified restore outcome for ${identity} on server ${item.serverId}: Zotero may have committed it. Do not retry; reconcile the item before further action.${parent}${acknowledged}`
        }),
      ].join('\n'),
    },
  ]
}

/** Replayable projection: the per-arm counts, so the card can state them without the rows. */
function presentRestoreItemsMeta(_args: Args, value: Output): JsonValue {
  if (value.kind === 'declined') return { ...value }
  const alreadyPresentCount = value.restored.filter((item) => item.alreadyPresent === true).length
  return {
    kind: value.kind,
    restoredCount: value.restored.filter((item) => item.restored).length,
    failedCount: value.failed.length,
    ...(value.unverified.length > 0 ? { unverifiedCount: value.unverified.length } : {}),
    ...(alreadyPresentCount > 0 ? { alreadyPresentCount } : {}),
    ...(value.serverId === undefined ? {} : { serverId: value.serverId }),
  }
}

function presentRestoreItemsResult(_args: Args, result: ToolResult): ToolResultView | undefined {
  const record = metaRecordOf(result)
  if (record === undefined) return undefined
  if (record.kind === 'declined') {
    return { card: 'generic', title: declinedWriteTitle('restore', record.stage) }
  }
  if (
    typeof record.restoredCount !== 'number' ||
    typeof record.failedCount !== 'number' ||
    (record.unverifiedCount !== undefined && typeof record.unverifiedCount !== 'number')
  )
    return undefined
  const already = typeof record.alreadyPresentCount === 'number' ? record.alreadyPresentCount : 0
  const unverified = typeof record.unverifiedCount === 'number' ? record.unverifiedCount : 0
  return {
    card: 'generic',
    title: `Zotero restore: ${record.restoredCount} restored, ${already} already live, ${unverified} unverified, ${record.failedCount} failed`,
  }
}

export function registerRestoreItemsTool(ctx: Context, service: ZoteroService): () => void {
  return ctx.tools.register(
    defineTool({
      name: 'zotero_restore_items',
      description: `Restore items from Zotero Trash. ${WRITE_PLAN_OUTCOME_DESCRIPTION}`,
      parameters: PARAMETERS,
      output: {
        schema: OUTPUT,
        render: renderRestoreItems,
        presentationMeta: presentRestoreItemsMeta,
      },
      presentCall: (args) => ({
        card: 'generic',
        kind: 'edit',
        title: 'Restore Zotero Trash items',
        rawInput: `${args.refs.length} items`,
      }),
      presentResult: presentRestoreItemsResult,
      async execute(args, exec): Promise<ZoteroRestoreItemsOutcome> {
        assertWritePayload(args, service.config.writeFieldMaxChars)
        requireWriteSelection('refs', args.refs)
        const refs = assertWriteList('refs', args.refs, ZOTERO_WRITE_OBJECT_BATCH).map((ref) =>
          parseWritableRef(ref, ['item']),
        )
        const request: ZoteroRestoreItemsRequest = { items: refs }
        const outcome = await service.restoreItems(request, {
          exec,
          plan: restoreItemsPlan(args),
        })
        if (exec.signal?.aborted && exec.parent && outcome.kind !== 'declined') {
          exec.deferContext(
            createUserMessage({
              content: renderRestoreItems(args, outcome),
              source: { kind: 'ptc-mode' },
            }),
          )
        }
        return outcome
      },
    }),
  )
}
