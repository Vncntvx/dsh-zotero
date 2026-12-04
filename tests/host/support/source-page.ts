import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { Context, Service } from '@deepseek-ai/cordis'
import { mountSystemPrompt } from '../../helpers/lanes/tool-context.js'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import type { Session } from '@deepseek-ai/dsh-session'
import { emptyLedgerState, foldLedgerEvent } from '../../../src/sources/event-ledger.js'
import ZoteroService from '../../../src/index.js'
import { createEventFactory } from './source-ledger-events.js'

export const event = createEventFactory()

export const REF_A = 'zotero://user/0/item/AAAA1234'
export const SEARCH_META = {
  returned: 1,
  total: 1,
  displayed: 1,
  omitted: 0,
  items: [{ ref: REF_A, title: 'A', creatorSummary: 'Vaswani', year: 2017 }],
}

function searchEvent(callId: string, ref: string): readonly SessionEvent[] {
  return [
    event('tool/call', {
      turn: 1,
      step: 1,
      callId,
      name: 'zotero_search',
      arguments: JSON.stringify({ query: 'attention' }),
    }),
    event('tool/result', {
      turn: 1,
      step: 1,
      message: { toolCallId: callId, content: [{ type: 'text', text: 'ok' }] },
      meta: { ...SEARCH_META, items: [{ ...SEARCH_META.items[0], ref }] },
    }),
  ] as never
}

export function ledgerWithSources(count: number) {
  let state = emptyLedgerState()
  for (let index = 0; index < count; index++) {
    const suffix = String(index + 1).padStart(4, '0')
    for (const entry of searchEvent(`call-${index}`, `zotero://user/0/item/KEY${suffix}`)) {
      state = foldLedgerEvent(state, entry)
    }
  }
  return state
}

export function sessionStub(id: string, seq: number): Session {
  return { id, seq, header: { id } } as unknown as Session
}

interface LaneOptions {
  readonly allowed: boolean
  readonly state: ReturnType<typeof emptyLedgerState>
  readonly session?: Session
}

export function setup(options: LaneOptions): Context {
  const ctx = new Context()
  class StubAccess extends Service {
    constructor(host: Context) {
      super(host, 'remoteAccess')
    }
    allows(): boolean {
      return options.allowed
    }
  }
  new StubAccess(ctx)
  class StubSessions extends Service {
    constructor(host: Context) {
      super(host, 'sessions')
    }
    get(id: string): Session | undefined {
      return options.session?.id === id ? options.session : undefined
    }
  }
  new StubSessions(ctx)
  return ctx
}

export async function boot(
  ctx: Context,
  state: ReturnType<typeof emptyLedgerState>,
): Promise<void> {
  await ctx.plugin(TypertRegistry)
  await mountSystemPrompt(ctx.isolate('sessionProjections'))
  await ctx.plugin(ToolRuntime, {})
  class StubProjections extends Service {
    constructor(host: Context) {
      super(host, 'sessionProjections')
    }
    async register(): Promise<unknown> {
      return {
        stateOf: () => ({ ledger: state }),
        dispose: async () => {},
      }
    }
  }
  new StubProjections(ctx)
  await ctx.plugin(ZoteroService, { baseUrl: 'http://127.0.0.1:23119/api/' })
}

export function sourcesRequest(offset?: number, revision?: number) {
  return {
    sessionId: 'session',
    target: { kind: 'sources' as const, filter: 'all' as const },
    ...(offset === undefined ? {} : { offset }),
    ...(revision === undefined ? {} : { revision }),
  }
}
