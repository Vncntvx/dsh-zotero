// @vitest-environment jsdom
/** Tag picker retries keep a single failure notice and suppress loading and empty-state copy. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { RemoteError, type RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { useState } from 'react'
import type { SupportedLocalLibrary, ZoteroLibraryBrowseResultView } from '../../../src/contract.ts'
import { LibraryTagPicker } from '../../../src/client/components/library/LibraryTagPicker.tsx'
import type { LibraryFeedFace } from '../../../src/client/components/library/library-feed-types.ts'
import type { LibraryFilters } from '../../../src/client/components/library/library-model.ts'
import { zh } from '../../../src/client/locales.ts'
import { mockT } from '../helpers/mock-translate.ts'
import { deferred } from '../../helpers/sync.ts'

afterEach(cleanup)

function tagPage(tag: string): RemoteResult<ZoteroLibraryBrowseResultView> {
  return {
    ok: true,
    value: {
      kind: 'tags',
      items: [{ kind: 'tag', tag }],
      total: 1,
      offset: 0,
      returned: 1,
      limit: 50,
    },
  }
}

function mountPicker(browse: LibraryFeedFace['browse']) {
  const face: LibraryFeedFace = {
    collectionPath: vi.fn(),
    browse,
    search: vi.fn(),
    item: vi.fn(),
    childPage: vi.fn(),
  }
  function Picker({ library }: { library: SupportedLocalLibrary }) {
    const [value, setValue] = useState<LibraryFilters>({})
    return (
      <LibraryTagPicker
        t={mockT}
        face={face}
        library={library}
        value={value}
        change={setValue}
        enabled
        tagsRefresh={0}
      />
    )
  }
  return render(<Picker library={{ type: 'user', id: 0 }} />)
}

it('keeps the failure notice instead of loading or empty copy while a retry is pending', async () => {
  const pending = deferred<RemoteResult<ZoteroLibraryBrowseResultView>>()
  const browse = vi
    .fn<LibraryFeedFace['browse']>()
    .mockResolvedValueOnce({
      ok: false,
      error: new RemoteError('zotero/unexpected', 'tag failure', { code: 'ZOTERO_UNEXPECTED' }),
    })
    .mockReturnValueOnce(pending.promise)
  mountPicker(browse)
  expect((await screen.findByRole('alert')).textContent).toBe(zh.errorUnknown)
  fireEvent.click(screen.getByRole('button', { name: zh.libraryRetry }))
  expect(screen.getAllByRole('alert')).toHaveLength(1)
  const busy = screen.getByRole('button', { name: zh.libraryRetry }) as HTMLButtonElement
  expect(busy.disabled).toBe(true)
  expect(busy.getAttribute('aria-busy')).toBe('true')
  expect(screen.queryByText(zh.libraryLoading)).toBeNull()
  expect(screen.queryByText(zh.libraryNoTags)).toBeNull()
  pending.resolve(tagPage('alpha'))
  expect(await screen.findByRole('option', { name: 'alpha' })).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})
