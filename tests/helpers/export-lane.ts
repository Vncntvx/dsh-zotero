/**
 * Shared `zotero_export` host lane wiring: a real sandboxed local filesystem,
 * the owning session's policy stub, and the background/promotion switches the
 * export delivery specs need.
 */
import { vi } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SandboxedFileSystem } from '@deepseek-ai/dsh-fs-sandbox'
import type { ToolBatchResult } from '@deepseek-ai/dsh-tools'
import { serveExportText } from './server/export.ts'
import { resultStorage } from './result-storage.ts'
import type { HostLane } from './lanes/host-lane.ts'

/** The export lane wiring a delivery or policy spec drives. */
export interface ExportLane {
  readonly append: (...args: unknown[]) => unknown
  readonly policy: (...args: unknown[]) => unknown
  readonly saveText: (...args: unknown[]) => Promise<unknown>
  readonly session: object
  readonly invoke: (background: boolean, signal?: AbortSignal) => Promise<ToolBatchResult>
  readonly setHost: (next: { readonly id: string; readonly cwd: string } | undefined) => void
}

/** Install one export session, its filesystem/policy stubs, and a call helper. */
export function prepareExport(
  lane: HostLane,
  directory: string,
  mode: 'read-only' | 'workspace-write' = 'workspace-write',
  outputFile = 'references.ris',
  initialHost?: { readonly id: string; readonly cwd: string },
): ExportLane {
  const append = vi.fn()
  const session = {
    header: { id: 'delivery-session', cwd: directory },
    append,
    seq: 0,
    snapshotEvents: () => [],
    readonlyView: () => session,
  }
  const policy = vi.fn(() => ({ mode, workspaceRoot: directory }))
  // External service stubs model the owning session and its policy; the actual
  // filesystem below performs atomic writes and enforces this policy.
  lane.ctx.provide('sandboxPolicy', { defaultMode: 'workspace-write', resolve: policy } as never)
  new SandboxedFileSystem(lane.ctx, { cwd: directory, diffBasisMaxBytes: 1024 * 1024 })
  let host = initialHost
  lane.ctx.provide('workingDirectory', {
    ensure: async () => directory,
    host: () => host,
  } as never)
  const setHost = (next: { readonly id: string; readonly cwd: string } | undefined) => {
    host = next
  }
  serveExportText(lane.mock, 'TY  - JOUR\n' + 'x'.repeat(17_000))
  if (!lane.ctx.get('attachments')) resultStorage(lane.ctx)
  const saveText = vi.fn(async () => ({
    locator: 'spill://export',
    bytes: 17011,
    retrievalHint: 'read spill',
  }))
  lane.ctx.provide('spillStore', { saveText } as never)
  const invoke = (background: boolean, signal = new AbortController().signal) =>
    lane.ctx.tools.execute({
      calls: [
        {
          type: 'tool-call',
          id: ToolCallId('delivery-call'),
          name: 'zotero_export',
          arguments: JSON.stringify({
            refs: ['zotero://user/0/item/ABCD1234'],
            format: 'ris',
            outputFile,
            ...(background ? { run_in_background: true } : {}),
          }),
        },
      ],
      signal,
      agent: { session } as never,
    })
  return { append, policy, saveText, session, invoke, setHost }
}
