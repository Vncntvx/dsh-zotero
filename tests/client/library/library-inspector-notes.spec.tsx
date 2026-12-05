// @vitest-environment jsdom
import { LibraryPreferencesContext } from '../../../src/client/library-preferences.tsx'
import { LIBRARY_DEFAULTS, LIBRARY_SECTIONS } from '../../../src/library-preferences.ts'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LibraryInspector } from '../../../src/client/components/library/LibraryInspector.tsx'
import type { ZoteroItemDetailView } from '../../../src/contract.ts'
import { zh } from '../../../src/client/locales.ts'
import { ITEM_DETAIL } from '../helpers/library-panel-fixtures.ts'
import { mockT } from '../helpers/mock-translate.ts'

afterEach(cleanup)

const noteRef = 'zotero://user/0/item/NOTE0001'

function noteDetail(offset: number | undefined): ZoteroItemDetailView {
  return {
    ...ITEM_DETAIL,
    itemType: 'note',
    ref: noteRef,
    title: 'Study note',
    notes: {
      ...ITEM_DETAIL.notes!,
      offset: offset as number,
      items: [{ ref: noteRef, text: 'A long note '.repeat(20), truncated: true }],
    },
  }
}

function mount(
  detail: ZoteroItemDetailView,
  openNote?: Parameters<typeof LibraryInspector>[0]['openNote'],
  writeNote?: Parameters<typeof LibraryInspector>[0]['writeNote'],
) {
  const retry = vi.fn()
  const pageChild = vi.fn()
  return render(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        t={mockT}
        sessionId="session-1"
        locale={{ getSnapshot: () => ({ active: 'en' }) }}
        inspector={{ phase: 'ready', detail }}
        retry={retry}
        pageChild={pageChild}
        childStates={{}}
        retryChild={vi.fn()}
        inputActions={undefined}
        openFile={undefined}
        resolveAttachment={undefined}
        openNote={openNote}
        writeNote={writeNote}
      />
    </LibraryPreferencesContext.Provider>,
  )
}

it('creates a linked note from an explicit panel submission and refreshes the parent', async () => {
  const retry = vi.fn()
  const pageChild = vi.fn()
  const writeNote = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'applied' as const,
      operation: 'create' as const,
      ref: 'zotero://user/0/item/NOTE0002',
      message: 'Saved note.',
    },
  }))
  const detail = ITEM_DETAIL
  const view = render(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        t={mockT}
        locale={{ getSnapshot: () => ({ active: 'en' }) }}
        inspector={{ phase: 'ready', detail }}
        retry={retry}
        pageChild={pageChild}
        childStates={{}}
        retryChild={vi.fn()}
        inputActions={undefined}
        openFile={undefined}
        resolveAttachment={undefined}
        writeNote={writeNote}
        userWriteEnabled
      />
    </LibraryPreferencesContext.Provider>,
  )

  fireEvent.click(screen.getByRole('button', { name: zh.libraryCreateNote }))
  const textbox = await screen.findByLabelText(zh.libraryNewNoteBody)
  fireEvent.change(textbox, {
    target: { value: 'A finding worth keeping.' },
  })
  fireEvent.click(screen.getByRole('button', { name: zh.save }))

  await vi.waitFor(() =>
    expect(writeNote).toHaveBeenCalledWith({
      ref: ITEM_DETAIL.ref,
      markdown: 'A finding worth keeping.',
    }),
  )
  expect(pageChild).toHaveBeenCalledWith('notes', 0)
  expect(retry).toHaveBeenCalledOnce()
  expect(await view.findByText('Saved note.')).toBeTruthy()
})

it('edits item fields against the version shown in the inspector', async () => {
  const writeItem = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'applied' as const,
      operation: 'update' as const,
      ref: ITEM_DETAIL.ref,
      message: 'Updated item.',
    },
  }))
  const detail = { ...ITEM_DETAIL, version: 12 }
  const view = render(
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
        writeItem={writeItem}
        userWriteEnabled
      />
    </LibraryPreferencesContext.Provider>,
  )
  fireEvent.click(screen.getByRole('button', { name: zh.libraryEditFields }))
  fireEvent.change(screen.getByLabelText(zh.libraryFieldTitle), {
    target: { value: 'Revised title' },
  })
  fireEvent.click(screen.getByRole('button', { name: zh.save }))
  await vi.waitFor(() =>
    expect(writeItem).toHaveBeenCalledWith({
      ref: detail.ref,
      expectedVersion: 12,
      set: { title: 'Revised title' },
    }),
  )
  expect(await view.findByText('Updated item.')).toBeTruthy()
})

it('adds and removes item tags through explicit owner panel actions', async () => {
  const writeItemTags = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'applied' as const,
      operation: 'update' as const,
      ref: ITEM_DETAIL.ref,
      message: 'Updated tags.',
    },
  }))
  const detail = { ...ITEM_DETAIL, version: 4, tags: ['existing'] }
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
        writeItemTags={writeItemTags}
        userWriteEnabled
      />
    </LibraryPreferencesContext.Provider>,
  )
  fireEvent.change(screen.getByLabelText(zh.libraryMetaTags), { target: { value: 'reviewed' } })
  fireEvent.click(screen.getByRole('button', { name: zh.libraryAddTag }))
  await vi.waitFor(() =>
    expect(writeItemTags).toHaveBeenNthCalledWith(1, {
      ref: detail.ref,
      expectedVersion: 4,
      add: ['reviewed'],
    }),
  )
  await vi.waitFor(() =>
    expect(
      (
        screen.getByRole('button', {
          name: zh.libraryFilterRemove.replace('{label}', 'existing'),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  )
  fireEvent.click(
    screen.getByRole('button', {
      name: zh.libraryFilterRemove.replace('{label}', 'existing'),
    }),
  )
  await vi.waitFor(() =>
    expect(writeItemTags).toHaveBeenNthCalledWith(2, {
      ref: detail.ref,
      expectedVersion: 4,
      remove: ['existing'],
    }),
  )
})

it('holds an unverified item edit until a newer item version is read', async () => {
  const writeItem = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'committed-unverified' as const,
      operation: 'update' as const,
      ref: ITEM_DETAIL.ref,
      serverId: 'server-1',
      message: 'Verify the item.',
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
    writeItem,
    userWriteEnabled: true,
  } as const
  const view = render(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        {...props}
        inspector={{ phase: 'ready', detail: { ...ITEM_DETAIL, version: 4 } }}
      />
    </LibraryPreferencesContext.Provider>,
  )
  fireEvent.click(screen.getByRole('button', { name: zh.libraryEditFields }))
  fireEvent.change(screen.getByLabelText(zh.libraryFieldTitle), {
    target: { value: 'Possibly saved' },
  })
  fireEvent.click(screen.getByRole('button', { name: zh.save }))
  await vi.waitFor(() => expect(writeItem).toHaveBeenCalledOnce())
  expect((screen.getByLabelText(zh.libraryFieldTitle) as HTMLInputElement).disabled).toBe(true)
  act(() => {
    view.rerender(
      <LibraryPreferencesContext.Provider
        value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
      >
        <LibraryInspector
          {...props}
          inspector={{
            phase: 'ready',
            detail: { ...ITEM_DETAIL, title: 'Possibly saved', version: 5 },
          }}
        />
      </LibraryPreferencesContext.Provider>,
    )
  })
  expect(await view.findByText(zh.libraryWriteVerified)).toBeTruthy()
  expect(screen.queryByLabelText(zh.libraryFieldTitle)).toBeNull()
})

it('keeps an unverified item edit locked when the refreshed fields do not match', async () => {
  const writeItem = vi.fn(async () => ({
    ok: true as const,
    value: {
      kind: 'committed-unverified' as const,
      operation: 'update' as const,
      ref: ITEM_DETAIL.ref,
      serverId: 'server-1',
      message: 'Verify the item.',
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
    writeItem,
    userWriteEnabled: true,
  } as const
  const view = render(
    <LibraryPreferencesContext.Provider
      value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
    >
      <LibraryInspector
        {...props}
        inspector={{ phase: 'ready', detail: { ...ITEM_DETAIL, version: 4 } }}
      />
    </LibraryPreferencesContext.Provider>,
  )
  fireEvent.click(screen.getByRole('button', { name: zh.libraryEditFields }))
  fireEvent.change(screen.getByLabelText(zh.libraryFieldTitle), {
    target: { value: 'Possibly saved' },
  })
  fireEvent.click(screen.getByRole('button', { name: zh.save }))
  await vi.waitFor(() => expect(writeItem).toHaveBeenCalledOnce())
  act(() => {
    view.rerender(
      <LibraryPreferencesContext.Provider
        value={{ preferences: { ...LIBRARY_DEFAULTS, detailExpandedSections: LIBRARY_SECTIONS } }}
      >
        <LibraryInspector
          {...props}
          inspector={{
            phase: 'ready',
            detail: { ...ITEM_DETAIL, title: 'Different remote title', version: 5 },
          }}
        />
      </LibraryPreferencesContext.Provider>,
    )
  })
  expect((screen.getByLabelText(zh.libraryFieldTitle) as HTMLInputElement).disabled).toBe(true)
  expect(await view.findByText(zh.libraryWriteNeedsReview)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: zh.libraryWriteManuallyResolved }))
  expect(screen.queryByLabelText(zh.libraryFieldTitle)).toBeNull()
})

it('numbers a note from the start of an unpaged list and expands its truncated preview', () => {
  mount(noteDetail(undefined))
  expect(screen.getByText('#1')).toBeTruthy()
  expect(screen.getByText(zh.libraryAbstractTruncated)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: zh.libraryExpand }))
  expect(screen.queryByText(zh.libraryAbstractTruncated)).toBeNull()
  expect(screen.getByRole('button', { name: zh.libraryCollapse })).toBeTruthy()
})

it('opens a note in Reader when the inspector carries that seat', async () => {
  const openNote = vi.fn(async () => true)
  mount(noteDetail(0), openNote)
  fireEvent.click(screen.getAllByRole('button', { name: zh.libraryOpenNoteReader }).at(-1)!)
  await vi.waitFor(() =>
    expect(openNote).toHaveBeenCalledExactlyOnceWith(
      noteRef,
      zh.libraryMetaNote,
      expect.any(AbortSignal),
    ),
  )
})

it('leaves the note row without a Reader action when no seat is mounted', () => {
  mount(noteDetail(0))
  expect(screen.queryByRole('button', { name: zh.libraryOpenNoteReader })).toBeNull()
})
