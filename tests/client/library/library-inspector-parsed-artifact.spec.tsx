// @vitest-environment jsdom
import { LibraryPreferencesContext } from '../../../src/client/library-preferences.tsx'
import { LIBRARY_DEFAULTS, LIBRARY_SECTIONS } from '../../../src/library-preferences.ts'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LibraryInspector } from '../../../src/client/components/library/LibraryInspector.tsx'
import { zh } from '../../../src/client/locales.ts'
import { ITEM_DETAIL } from '../helpers/library-panel-fixtures.ts'
import { mockT } from '../helpers/mock-translate.ts'

afterEach(() => {
  document.body.innerHTML = ''
})

it('opens a ready parsed attachment through the inspector handoff', async () => {
  const attachment = ITEM_DETAIL.attachments!.items[0]!
  const open = vi.fn()
  const read = vi.fn(async (request: { op: string; refs?: readonly string[] }) =>
    request.op === 'probe'
      ? {
          ok: true as const,
          value: {
            kind: 'probed' as const,
            results: (request.refs ?? []).map((ref) => ({ ref, state: 'ready' as const })),
          },
        }
      : {
          ok: true as const,
          value: {
            kind: 'meta' as const,
            artifactId: 'a'.repeat(64),
            fingerprint: 'f'.repeat(64),
            sourceId: 'source',
            targetLabel: attachment.title,
            mode: 'free' as const,
            characterCount: 100,
            images: [],
          },
        },
  )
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
        parsePdf={vi.fn()}
        parsedArtifact={{ sessionId: 'parse-session', read: read as never, open }}
      />
    </LibraryPreferencesContext.Provider>,
  )
  await act(async () => {})
  fireEvent.click(
    screen.getByRole('button', {
      name: zh.libraryParsedResultNamed.replace('{title}', attachment.title),
    }),
  )

  expect(open).toHaveBeenCalledExactlyOnceWith(attachment, ITEM_DETAIL.title, ITEM_DETAIL.ref)
})
