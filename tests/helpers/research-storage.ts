import type { Context } from '@deepseek-ai/cordis'

type Workspace = { readonly id: string; readonly sessionIds: readonly string[] }

export function composeResearchStorage(ctx: Context, workspaces: readonly Workspace[] = []): void {
  const tables = new Map<string, Map<string, unknown>>()
  const globals = new Map<string, unknown>()
  const table = (name: string) => {
    const rows = tables.get(name) ?? new Map<string, unknown>()
    tables.set(name, rows)
    return {
      get: (id: string) => rows.get(id),
      keys: () => rows.keys(),
      put: async (id: string, value: unknown) => void rows.set(id, value),
      deleteMany: async (ids: readonly string[]) => {
        let deleted = 0
        for (const id of ids) deleted += Number(rows.delete(id))
        return deleted
      },
      entries: () => rows.entries(),
      update: async (id: string, update: (current: unknown) => unknown) => {
        const current = rows.get(id)
        if (current === undefined) throw new Error(`Missing storage record ${id}.`)
        rows.set(id, update(current))
      },
    }
  }
  ctx.provide('storageDomain', {
    open: async (spec: {
      readonly name: string
      readonly global?: { readonly initial: unknown }
    }) => {
      const initial = spec.global?.initial
      return {
        global: {
          get: () => globals.get(spec.name) ?? initial,
          set: async (value: unknown) => void globals.set(spec.name, value),
        },
        table,
        close: async () => {},
      }
    },
  } as never)
  ctx.provide('workspaceRegistry', { list: () => workspaces } as never)
}
