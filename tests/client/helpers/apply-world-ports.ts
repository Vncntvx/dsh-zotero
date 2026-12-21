/** Extracted ports for {@link FakeApplyWorld}; keeps the main fixture below its size baseline. */
export interface FakeApplyWorldExtras {
  /** Listeners registered through `ctx.remote.$on`, keyed by event name. */
  remoteListeners: Map<string, Array<(payload: unknown) => void>>
  /** Context-menu and frame updates requested from the right sidebar. */
  openContentCalls: unknown[]
  closeCalls: string[]
  /** Current mounted sidebar session; undefined models no mounted sidebar. */
  mountedSessionId?: string
  /** Open right-sidebar tabs readable through `sidebarRight.openTabs`. */
  openTabs: Array<{
    sessionId: string
    tabId: string
    kind: string
    contentId: string
    title?: string
  }>
  /** Activity definitions registered through `sessionPanelActivities`. */
  activityDefinitions: Array<Record<string, unknown>>
  /** Resource providers registered through `ctx.resources.register`. */
  resourceProviders: unknown[]
  /** Pinned resource addresses requested through `ctx.resources.pin`. */
  pinnedResources: string[]
  /** Subscribers listening to right-sidebar open-tab snapshots. */
  openTabListeners: Set<() => void>
  closeInCalls: Array<{ sessionId: string; tabId: string }>
}

export function worldExtras(): FakeApplyWorldExtras {
  return {
    remoteListeners: new Map(),
    openContentCalls: [],
    closeCalls: [],
    openTabs: [],
    activityDefinitions: [],
    resourceProviders: [],
    pinnedResources: [],
    openTabListeners: new Set(),
    closeInCalls: [],
  }
}

export function resourcesPort(world: any) {
  return {
    register: (provider: unknown) => {
      world.resourceProviders.push(provider)
      return () => {}
    },
    pin: (address: string) => void world.pinnedResources.push(address),
    source: () => ({
      getSnapshot: () => ({
        status: 'live' as const,
        value: {
          phase: 'ready' as const,
          item: { key: 'ITEMKEY1', itemType: 'journalArticle', title: 'Item' },
          revision: 1_000_000,
        },
      }),
      subscribe: (listener: () => void) => {
        listener()
        return () => {}
      },
    }),
  }
}

export function remoteEventsPort(world: any) {
  return {
    $on: (event: string, listener: (payload: unknown) => void) => {
      const listeners = world.remoteListeners.get(event) ?? []
      listeners.push(listener)
      world.remoteListeners.set(event, listeners)
      return () => {
        const index = listeners.indexOf(listener)
        if (index !== -1) listeners.splice(index, 1)
      }
    },
    $stream: <T>(options: { open: (signal: AbortSignal) => AsyncIterable<T> }) => {
      const controller = new AbortController()
      return {
        async *[Symbol.asyncIterator]() {
          for await (const value of options.open(controller.signal)) {
            yield { value, accept: () => {} }
          }
        },
        dispose: async () => {
          controller.abort()
        },
      }
    },
  }
}

export function conversationPort(world: any, options: { conversation?: boolean }) {
  return {
    ...(options.conversation
      ? {
          uiSession: {
            whenAccess: (_sessionId: string, _action: string, callback: () => unknown) => {
              const dispose = callback()
              return typeof dispose === 'function' ? dispose : () => {}
            },
          },
        }
      : {}),
    uiConversation: {
      userText: { register: () => () => {} },
      ...(options.conversation
        ? {
            interactions: {
              register: (definition: Record<string, unknown>) => {
                world.interactionDefinitions.push(definition)
                return () => {}
              },
            },
          }
        : {}),
      events: {
        register: (definition: { kind: string }) => {
          world.eventDefinitions.push(definition)
          return () => {
            world.eventDisposes += 1
          }
        },
      },
    },
  }
}

export function sidebarRightPort(world: any) {
  return {
    mounted: { getSnapshot: () => world.mountedSessionId },
    openTabs: {
      getSnapshot: () => world.openTabs,
      subscribe: (listener: () => void) => {
        world.openTabListeners.add(listener)
        return () => {
          world.openTabListeners.delete(listener)
        }
      },
    },
    openContent: (...args: unknown[]) => {
      world.openContentCalls.push(args)
    },
    close: (tabId: string) => {
      world.closeCalls.push(tabId)
    },
    closeIn: (sessionId: string, tabId: string) => {
      world.closeInCalls.push({ sessionId, tabId })
    },
    openResource: (url: string) => {
      world.openResourceCalls.push(url)
    },
    openResourceIn: (
      sessionId: string,
      address: string,
      options?: { params?: unknown; replaceTab?: string },
    ) => {
      world.openResourceInCalls.push({
        sessionId,
        address,
        params: options?.params,
        ...(options?.replaceTab === undefined ? {} : { replaceTab: options.replaceTab }),
      })
    },
    openTab: (kind: string) => {
      world.openTabCalls.push({ kind })
    },
    openTabIn: (sessionId: string, kind: string) => {
      world.openTabCalls.push({ sessionId, kind })
    },
  }
}

export function sidebarTabsPort(world: any) {
  return {
    sessionPanelActivities: {
      register: (definition: Record<string, unknown>) => {
        world.activityDefinitions.push(definition)
        return () => {}
      },
    },
    sidebarRightTabs: {
      register: (definition: unknown) => {
        world.sidebarRightTabDefinitions.push(definition)
        return () => {
          world.sidebarRightTabDisposes += 1
        }
      },
      get: (kind: string) =>
        world.sidebarRightTabDefinitions.find(
          (definition: unknown) => (definition as { kind?: string }).kind === kind,
        ),
    },
  }
}
