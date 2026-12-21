// @vitest-environment jsdom
import { LibraryPreferencesContext } from '../../../src/client/library-preferences.tsx'
import { LIBRARY_DEFAULTS, LIBRARY_SECTIONS } from '../../../src/library-preferences.ts'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { LibraryInspector } from '../../../src/client/components/library/LibraryInspector.tsx'
import { zh } from '../../../src/client/locales.ts'
import { ITEM_DETAIL } from '../helpers/library-panel-fixtures.ts'
import { mockT } from '../helpers/mock-translate.ts'

afterEach(() => {
  document.body.innerHTML = ''
})

function mount(overrides: Partial<Parameters<typeof LibraryInspector>[0]> = {}) {
  return render(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        t={mockT}
        sessionId="session-1"
        locale={{ getSnapshot: () => ({ active: 'en' }) }}
        inspector={{ phase: 'ready', detail: { ...ITEM_DETAIL, version: 4, tags: ['existing'] } }}
        retry={vi.fn()}
        pageChild={vi.fn()}
        childStates={{}}
        retryChild={vi.fn()}
        inputActions={undefined}
        openFile={undefined}
        resolveAttachment={undefined}
        userWriteEnabled
        {...overrides}
      />
    </LibraryPreferencesContext.Provider>,
  )
}

it('preserves the tag when its removal returns a remote failure', async () => {
  mount({
    writeItemTags: vi.fn(async () => ({
      ok: false as const,
      error: new RemoteError('zotero/write', 'Tag update failed.', { code: 'ZOTERO_UNEXPECTED' }),
    })),
  })
  fireEvent.click(
    screen.getByRole('button', { name: zh.libraryFilterRemove.replace('{label}', 'existing') }),
  )

  expect(await screen.findByText('Tag update failed.')).toBeTruthy()
  expect(screen.getByText('existing')).toBeTruthy()
})

it('preserves the tag when its removal throws a non-Error value', async () => {
  mount({
    writeItemTags: vi.fn(async () => {
      throw 'connection lost'
    }),
  })
  fireEvent.click(
    screen.getByRole('button', { name: zh.libraryFilterRemove.replace('{label}', 'existing') }),
  )

  expect(await screen.findByText('connection lost')).toBeTruthy()
})

it('keeps collection membership unchanged when the owner endpoint rejects it', async () => {
  const collectionTarget = {
    ref: 'zotero://user/0/collection/COLL0002',
    name: 'Methods',
  }
  const writeItemCollections = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'failed' as const,
      operation: 'update' as const,
      message: 'Membership rejected.',
    },
  }))
  mount({ collectionTarget, writeItemCollections })
  fireEvent.click(
    screen.getByRole('button', { name: zh.libraryAddToCollection.replace('{name}', 'Methods') }),
  )

  expect(await screen.findByText('Membership rejected.')).toBeTruthy()
  expect(writeItemCollections).toHaveBeenCalledWith({
    ref: ITEM_DETAIL.ref,
    expectedVersion: 4,
    add: [collectionTarget.ref],
  })
})

it('keeps collection membership unchanged when the owner transport throws', async () => {
  const collectionTarget = {
    ref: 'zotero://user/0/collection/COLL0002',
    name: 'Methods',
  }
  const writeItemCollections = vi.fn(async () => {
    throw new Error('Collection service unavailable.')
  })
  mount({ collectionTarget, writeItemCollections })
  fireEvent.click(
    screen.getByRole('button', { name: zh.libraryAddToCollection.replace('{name}', 'Methods') }),
  )

  expect(await screen.findByText('Collection service unavailable.')).toBeTruthy()
  expect(writeItemCollections).toHaveBeenCalledOnce()
})

it('refreshes after an applied tag removal', async () => {
  const retry = vi.fn()
  const writeItemTags = vi.fn(async () => ({
    ok: true as const,
    value: { kind: 'applied' as const, operation: 'update' as const, message: 'Tag removed.' },
  }))
  mount({ retry, writeItemTags })
  fireEvent.click(
    screen.getByRole('button', { name: zh.libraryFilterRemove.replace('{label}', 'existing') }),
  )

  expect(await screen.findByText('Tag removed.')).toBeTruthy()
  expect(writeItemTags).toHaveBeenCalledExactlyOnceWith({
    ref: ITEM_DETAIL.ref,
    expectedVersion: 4,
    remove: ['existing'],
  })
  expect(retry).toHaveBeenCalledOnce()
})

it('refreshes after an applied owner collection-membership write', async () => {
  const retry = vi.fn()
  const collectionTarget = {
    ref: 'zotero://user/0/collection/COLL0002',
    name: 'Methods',
  }
  const writeItemCollections = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'applied' as const,
      operation: 'update' as const,
      message: 'Added to Methods.',
    },
  }))
  mount({ retry, collectionTarget, writeItemCollections })
  fireEvent.click(
    screen.getByRole('button', { name: zh.libraryAddToCollection.replace('{name}', 'Methods') }),
  )

  expect(await screen.findByText('Added to Methods.')).toBeTruthy()
  expect(writeItemCollections).toHaveBeenCalledExactlyOnceWith({
    ref: ITEM_DETAIL.ref,
    expectedVersion: 4,
    add: [collectionTarget.ref],
  })
  expect(retry).toHaveBeenCalledOnce()
})

it('settles an unverified removal after a newer version omits the tag', async () => {
  const writeItemTags = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'committed-unverified' as const,
      operation: 'update' as const,
      ref: ITEM_DETAIL.ref,
      message: 'Verify the tag update.',
    },
  }))
  const view = mount({ writeItemTags })
  fireEvent.click(
    screen.getByRole('button', { name: zh.libraryFilterRemove.replace('{label}', 'existing') }),
  )
  await act(async () => vi.waitFor(() => expect(writeItemTags).toHaveBeenCalledOnce()))

  act(() => {
    view.rerender(
      <LibraryPreferencesContext.Provider
        value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
      >
        <LibraryInspector
          t={mockT}
          sessionId="session-1"
          locale={{ getSnapshot: () => ({ active: 'en' }) }}
          inspector={{
            phase: 'ready',
            detail: { ...ITEM_DETAIL, version: 5, tags: [] },
          }}
          retry={vi.fn()}
          pageChild={vi.fn()}
          childStates={{}}
          retryChild={vi.fn()}
          inputActions={undefined}
          openFile={undefined}
          resolveAttachment={undefined}
          writeItemTags={writeItemTags as never}
          userWriteEnabled
        />
      </LibraryPreferencesContext.Provider>,
    )
  })

  expect(await view.findByText(zh.libraryWriteVerified)).toBeTruthy()
})

it('holds an unverified collection-membership result until manual reconciliation', async () => {
  const writeItemCollections = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'committed-unverified' as const,
      operation: 'update' as const,
      ref: ITEM_DETAIL.ref,
      serverId: 'server-2',
      message: 'Verify collection membership.',
    },
  }))
  const collectionTarget = {
    ref: 'zotero://user/0/collection/COLL0002',
    name: 'Methods',
  }
  mount({ collectionTarget, writeItemCollections })
  fireEvent.click(
    screen.getByRole('button', { name: zh.libraryAddToCollection.replace('{name}', 'Methods') }),
  )

  expect(await screen.findByText('Verify collection membership.')).toBeTruthy()
  expect(
    screen
      .getAllByRole('alert')
      .map((alert) => alert.textContent)
      .join('\n'),
  ).toContain('server-2')
  expect(screen.getByRole('button', { name: zh.libraryWriteManuallyResolved })).toBeTruthy()
  expect(writeItemCollections).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: zh.libraryWriteManuallyResolved }))
  expect(await screen.findByText(zh.libraryWriteManuallyResolved)).toBeTruthy()
  expect(writeItemCollections).toHaveBeenCalledOnce()
})

it('reconciles an unverified collection membership when a newer item includes it', async () => {
  const target = { ref: 'zotero://user/0/collection/COLL0002', name: 'Methods' }
  const writeItemCollections = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'committed-unverified' as const,
      operation: 'update' as const,
      ref: ITEM_DETAIL.ref,
      serverId: 'server-2',
      message: 'Verify membership.',
    },
  }))
  const view = mount({ collectionTarget: target, writeItemCollections })
  fireEvent.click(
    screen.getByRole('button', { name: zh.libraryAddToCollection.replace('{name}', 'Methods') }),
  )
  await act(async () => vi.waitFor(() => expect(writeItemCollections).toHaveBeenCalledOnce()))
  act(() => {
    view.rerender(
      <LibraryPreferencesContext.Provider
        value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
      >
        <LibraryInspector
          t={mockT}
          sessionId="session-1"
          locale={{ getSnapshot: () => ({ active: 'en' }) }}
          inspector={{
            phase: 'ready',
            detail: {
              ...ITEM_DETAIL,
              version: 5,
              collections: [...ITEM_DETAIL.collections, target],
            },
          }}
          retry={vi.fn()}
          pageChild={vi.fn()}
          childStates={{}}
          retryChild={vi.fn()}
          inputActions={undefined}
          openFile={undefined}
          resolveAttachment={undefined}
          userWriteEnabled
          collectionTarget={target}
          writeItemCollections={writeItemCollections as never}
        />
      </LibraryPreferencesContext.Provider>,
    )
  })
  expect(await screen.findByText(zh.libraryWriteVerified)).toBeTruthy()
})
