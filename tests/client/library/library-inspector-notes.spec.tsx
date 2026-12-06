// @vitest-environment jsdom
import { LibraryPreferencesContext } from '../../../src/client/library-preferences.tsx'
import { LIBRARY_DEFAULTS, LIBRARY_SECTIONS } from '../../../src/library-preferences.ts'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
      />
    </LibraryPreferencesContext.Provider>,
  )
}

it('shows existing tags and only submits explicit removals', async () => {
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
  expect(screen.getByText('existing')).toBeTruthy()
  expect(screen.queryByRole('textbox', { name: zh.libraryMetaTags })).toBeNull()
  expect(screen.queryByRole('button', { name: '添加标签' })).toBeNull()
  fireEvent.click(
    screen.getByRole('button', {
      name: zh.libraryFilterRemove.replace('{label}', 'existing'),
    }),
  )
  await vi.waitFor(() =>
    expect(writeItemTags).toHaveBeenCalledExactlyOnceWith({
      ref: detail.ref,
      expectedVersion: 4,
      remove: ['existing'],
    }),
  )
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
