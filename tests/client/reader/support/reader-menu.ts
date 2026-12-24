import { fireEvent } from '@testing-library/react'
import type { MenuAction } from '@deepseek-ai/dsh-client-ui-context-menu/client'
import { vi } from 'vitest'
import type { ReaderTabFace } from '../../../../src/client/reader/ReaderTab.tsx'
import {
  createFakeContextMenus,
  type FakeContextMenuSink,
} from '../../helpers/fake-context-menus.ts'
import type { pdfRuntime } from './reader-tab.ts'

/** Menu service for reader specs: a recording fake plus an opener spy. */
export function menuService() {
  const sink: FakeContextMenuSink = {
    contextMenuRegistrations: [],
    notifications: [],
    contextMenuDisposes: 0,
  }
  const open = vi.fn<NonNullable<ReaderTabFace['contextMenus']>['open']>()
  const contextMenus = {
    ...createFakeContextMenus(sink),
    open,
  } as unknown as ReaderTabFace['contextMenus']
  return {
    sink,
    open,
    contextMenus,
    actions() {
      const target = open.mock.lastCall?.[0]
      if (target?.kind !== 'zoteroSelection') throw new Error('No selection menu opened')
      return sink.contextMenuRegistrations.flatMap((entry) =>
        entry.target === target.kind
          ? (entry.resolve(
              target.value,
              new AbortController().signal,
            ) as import('@deepseek-ai/dsh-client-ui-context-menu/client').MenuAction[])
          : [],
      )
    },
  }
}

/**
 * Open the selection menu on the mounted PDF surface.
 * @param runtime - the stub returned by {@link pdfRuntime}.
 */
export function openSelectionMenu(runtime: ReturnType<typeof pdfRuntime>) {
  const surface = runtime.page()
  if (!surface) throw new Error('The PDF surface is not mounted.')
  fireEvent.contextMenu(surface, { clientX: 40, clientY: 60 })
}

/**
 * Return the actions of the most recent selection menu.
 * @param service - the service the reader rendered with.
 * @returns the actions the popup would show, in order.
 */
export function selectionActions(service: ReturnType<typeof menuService>) {
  const registration = service.sink.contextMenuRegistrations.find(
    (entry) => entry.target === 'zoteroSelection',
  )
  const opened = service.open.mock.lastCall
  if (!registration || !opened) throw new Error('The reader opened no selection menu.')
  return registration.resolve(
    opened[0]!.value,
    new AbortController().signal,
  ) as readonly MenuAction[]
}

/**
 * Open the selection menu on the mounted PDF surface and run one action.
 * @param service - the service the reader rendered with.
 * @param runtime - the stub returned by {@link pdfRuntime}.
 * @param id - action id in that menu.
 */
export function runSelectionAction(
  service: ReturnType<typeof menuService>,
  runtime: ReturnType<typeof pdfRuntime>,
  id: string,
) {
  openSelectionMenu(runtime)
  const action = selectionActions(service).find((entry) => entry.id === id)
  if (!action) throw new Error(`The selection menu has no ${id} action.`)
  return action.run?.()
}
