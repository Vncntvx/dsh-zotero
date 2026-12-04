import type { Context } from '@deepseek-ai/cordis'

type Workspace = { readonly id: string; readonly sessionIds: readonly string[] }

export function composeResearchStorage(ctx: Context, workspaces: readonly Workspace[] = []): void {
  const tables = new Map<string, Map<string, unknown>>()
  const table = (name: string) => {
    const rows = tables.get(name) ?? new Map<string, unknown>()
    tables.set(name, rows)
    return {
      get: (id: string) => rows.get(id),
      put: async (id: string, value: unknown) => void rows.set(id, value),
      entries: () => rows.entries(),
      update: async (id: string, update: (current: unknown) => unknown) => {
        const current = rows.get(id)
        if (current === undefined) throw new Error(`Missing storage record ${id}.`)
        rows.set(id, update(current))
      },
    }
  }
  ctx.provide('storageDomain', {
    open: async () => ({ table, close: async () => {} }),
  } as never)
  ctx.provide('workspaceRegistry', { list: () => workspaces } as never)
}
