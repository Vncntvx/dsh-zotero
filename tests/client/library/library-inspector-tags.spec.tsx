// @vitest-environment jsdom
import { LibraryPreferencesContext } from '../../../src/client/library-preferences.tsx'
import { LIBRARY_DEFAULTS, LIBRARY_SECTIONS } from '../../../src/library-preferences.ts'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LibraryInspector } from '../../../src/client/components/library/LibraryInspector.tsx'
import { zh } from '../../../src/client/locales.ts'
import { ITEM_DETAIL } from '../helpers/library-panel-fixtures.ts'
import { mockT } from '../helpers/mock-translate.ts'

afterEach(cleanup)

it('keeps an unverified tag change locked until refresh or explicit reconciliation', async () => {
  const writeItemTags = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'committed-unverified' as const,
      operation: 'update' as const,
      ref: ITEM_DETAIL.ref,
      serverId: 'server-1',
      message: 'Verify tags.',
    },
  }))
  const props = {
    t: mockT,
    sessionId: 'session-1',
    locale: { getSnapshot: () => ({ active: 'en' }) },
    retry: vi.fn(),
    pageChild: vi.fn(),
    childStates: {},
    retryChild: vi.fn(),
    inputActions: undefined,
    openFile: undefined,
    resolveAttachment: undefined,
    writeItemTags,
    userWriteEnabled: true,
  } as const
  const view = render(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        {...props}
        inspector={{
          phase: 'ready',
          detail: { ...ITEM_DETAIL, version: 4, tags: ['existing'] },
        }}
      />
    </LibraryPreferencesContext.Provider>,
  )
  fireEvent.click(
    screen.getByRole('button', {
      name: zh.libraryFilterRemove.replace('{label}', 'existing'),
    }),
  )
  await vi.waitFor(() => expect(writeItemTags).toHaveBeenCalledOnce())
  await vi.waitFor(() =>
    expect(
      (
        screen.getByRole('button', {
          name: zh.libraryFilterRemove.replace('{label}', 'existing'),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true),
  )
  act(() => {
    view.rerender(
      <LibraryPreferencesContext.Provider
        value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
      >
        <LibraryInspector
          {...props}
          inspector={{
            phase: 'ready',
            detail: { ...ITEM_DETAIL, version: 5, tags: ['existing'] },
          }}
        />
      </LibraryPreferencesContext.Provider>,
    )
  })
  expect(await view.findByText(zh.libraryWriteNeedsReview)).toBeTruthy()
  expect(
    (
      screen.getByRole('button', {
        name: zh.libraryFilterRemove.replace('{label}', 'existing'),
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: zh.libraryWriteManuallyResolved }))
  expect(
    (
      screen.getByRole('button', {
        name: zh.libraryFilterRemove.replace('{label}', 'existing'),
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false)
})

it('adds the selected exact collection and removes linked memberships', async () => {
  const writeItemCollections = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'applied' as const,
      operation: 'update' as const,
      ref: ITEM_DETAIL.ref,
      message: 'Updated collection membership.',
    },
  }))
  const target = { ref: 'zotero://user/0/collection/COLECT01', name: 'Methods' }
  const detail = {
    ...ITEM_DETAIL,
    version: 3,
    collections: [{ ref: 'zotero://user/0/collection/COLECT02', name: 'Review' }],
  }
  render(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        t={mockT}
        sessionId="session-1"
        locale={{ getSnapshot: () => ({ active: 'en' }) }}
        inspector={{ phase: 'ready', detail }}
        retry={vi.fn()}
        pageChild={vi.fn()}
        childStates={{}}
        retryChild={vi.fn()}
        inputActions={undefined}
        openFile={undefined}
        resolveAttachment={undefined}
        writeItemCollections={writeItemCollections}
        collectionTarget={target}
        userWriteEnabled
      />
    </LibraryPreferencesContext.Provider>,
  )
  fireEvent.click(
    screen.getByRole('button', { name: zh.libraryAddToCollection.replace('{name}', target.name) }),
  )
  await vi.waitFor(() =>
    expect(writeItemCollections).toHaveBeenNthCalledWith(1, {
      ref: detail.ref,
      expectedVersion: 3,
      add: [target.ref],
    }),
  )
  await vi.waitFor(() =>
    expect(
      (
        screen.getByRole('button', {
          name: zh.libraryFilterRemove.replace('{label}', 'Review'),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  )
  fireEvent.click(
    screen.getByRole('button', { name: zh.libraryFilterRemove.replace('{label}', 'Review') }),
  )
  await vi.waitFor(() =>
    expect(writeItemCollections).toHaveBeenNthCalledWith(2, {
      ref: detail.ref,
      expectedVersion: 3,
      remove: ['zotero://user/0/collection/COLECT02'],
    }),
  )
})

it('does not repeat an unverified collection membership write before reconciliation', async () => {
  const writeItemCollections = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'committed-unverified' as const,
      operation: 'update' as const,
      ref: ITEM_DETAIL.ref,
      serverId: 'server-1',
      message: 'Verify membership.',
    },
  }))
  const target = { ref: 'zotero://user/0/collection/COLECT01', name: 'Methods' }
  const props = {
    t: mockT,
    sessionId: 'session-1',
    locale: { getSnapshot: () => ({ active: 'en' }) },
    retry: vi.fn(),
    pageChild: vi.fn(),
    childStates: {},
    retryChild: vi.fn(),
    inputActions: undefined,
    openFile: undefined,
    resolveAttachment: undefined,
    writeItemCollections,
    collectionTarget: target,
    userWriteEnabled: true,
  } as const
  const view = render(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        {...props}
        inspector={{ phase: 'ready', detail: { ...ITEM_DETAIL, version: 3, collections: [] } }}
      />
    </LibraryPreferencesContext.Provider>,
  )
  fireEvent.click(
    screen.getByRole('button', { name: zh.libraryAddToCollection.replace('{name}', target.name) }),
  )
  await vi.waitFor(() => expect(writeItemCollections).toHaveBeenCalledOnce())
  const addButton = screen.getByRole('button', {
    name: zh.libraryAddToCollection.replace('{name}', target.name),
  }) as HTMLButtonElement
  await vi.waitFor(() => expect(addButton.disabled).toBe(true))
  act(() => {
    view.rerender(
      <LibraryPreferencesContext.Provider
        value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
      >
        <LibraryInspector
          {...props}
          inspector={{ phase: 'ready', detail: { ...ITEM_DETAIL, version: 4, collections: [] } }}
        />
      </LibraryPreferencesContext.Provider>,
    )
  })
  expect(await view.findByText(zh.libraryWriteNeedsReview)).toBeTruthy()
  expect(
    (
      screen.getByRole('button', {
        name: zh.libraryAddToCollection.replace('{name}', target.name),
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: zh.libraryWriteManuallyResolved }))
  expect(
    (
      screen.getByRole('button', {
        name: zh.libraryAddToCollection.replace('{name}', target.name),
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false)
})

it('does not expose item writes for Trash rows', () => {
  render(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        t={mockT}
        sessionId="session-1"
        locale={{ getSnapshot: () => ({ active: 'en' }) }}
        inspector={{ phase: 'ready', detail: ITEM_DETAIL }}
        retry={vi.fn()}
        pageChild={vi.fn()}
        childStates={{}}
        retryChild={vi.fn()}
        inputActions={undefined}
        openFile={undefined}
        resolveAttachment={undefined}
        writeItem={vi.fn()}
        writeItemTags={vi.fn()}
        writeItemCollections={vi.fn()}
        writeNote={vi.fn()}
        allowWrites={false}
        userWriteEnabled
      />
    </LibraryPreferencesContext.Provider>,
  )
  expect(screen.queryByRole('button', { name: zh.libraryEditFields })).toBeNull()
  expect(screen.queryByLabelText(zh.libraryMetaTags)).toBeNull()
  expect(screen.queryByRole('button', { name: zh.libraryCreateNote })).toBeNull()
})

it('requires both user-write authorization and an observed item version', () => {
  const view = render(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        t={mockT}
        locale={{ getSnapshot: () => ({ active: 'en' }) }}
        inspector={{ phase: 'ready', detail: { ...ITEM_DETAIL, version: undefined } }}
        retry={vi.fn()}
        pageChild={vi.fn()}
        childStates={{}}
        retryChild={vi.fn()}
        inputActions={undefined}
        openFile={undefined}
        resolveAttachment={undefined}
        writeItemTags={vi.fn()}
        writeItemCollections={vi.fn()}
        userWriteEnabled
      />
    </LibraryPreferencesContext.Provider>,
  )
  expect(screen.queryByLabelText(zh.libraryMetaTags)).toBeNull()
  expect(screen.queryByRole('button', { name: /加入合集/ })).toBeNull()
  view.rerender(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        t={mockT}
        locale={{ getSnapshot: () => ({ active: 'en' }) }}
        inspector={{ phase: 'ready', detail: { ...ITEM_DETAIL, version: 4, tags: [] } }}
        retry={vi.fn()}
        pageChild={vi.fn()}
        childStates={{}}
        retryChild={vi.fn()}
        inputActions={undefined}
        openFile={undefined}
        resolveAttachment={undefined}
        writeItemTags={vi.fn()}
        userWriteEnabled={false}
      />
    </LibraryPreferencesContext.Provider>,
  )
  expect(screen.queryByLabelText(zh.libraryMetaTags)).toBeNull()
})

it('keeps a tag draft visible when its direct write fails', async () => {
  render(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        t={mockT}
        locale={{ getSnapshot: () => ({ active: 'en' }) }}
        inspector={{ phase: 'ready', detail: { ...ITEM_DETAIL, version: 4, tags: [] } }}
        retry={vi.fn()}
        pageChild={vi.fn()}
        childStates={{}}
        retryChild={vi.fn()}
        inputActions={undefined}
        openFile={undefined}
        resolveAttachment={undefined}
        writeItemTags={vi.fn(async () => {
          throw new Error('Write failed.')
        })}
        userWriteEnabled
      />
    </LibraryPreferencesContext.Provider>,
  )
  const input = screen.getByLabelText(zh.libraryMetaTags)
  fireEvent.change(input, { target: { value: 'review later' } })
  fireEvent.click(screen.getByRole('button', { name: zh.libraryAddTag }))
  expect(await screen.findByText('Write failed.')).toBeTruthy()
  expect((input as HTMLInputElement).value).toBe('review later')
})
