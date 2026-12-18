// @vitest-environment jsdom
/**
 * The Reader publishes its stores through the slot `hooks` compartment: the
 * pinned renderer binds them to `use<Name>` selector hooks, and the reader
 * root reads the selected snapshot instead of owning a subscription.
 */
import type { Context } from '@deepseek-ai/cordis'
import { ClientRoster } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/roster.ts'
import { TestClient } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/test-client.ts'
import { remoteDefaultResponses } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/remote-default-responses.ts'
import { RemoteMock } from '@deepseek-ai/dsh-remote-mock'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import { act, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import type { ReaderReviewSource } from '../../../src/client/reader/ReaderQuote.tsx'
import type { ReaderTabFace } from '../../../src/client/reader/reader-face.ts'
import type { HistoryEntry } from '../../../src/client/reader/reading-history.ts'
import type { ReaderTranslationPreferences } from '../../../src/contract.ts'
import { register, SESSION } from './support/register.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    'zotero.readerHooksProbe': { kind: 'keyed'; scope: 'root' }
  }
}

const OTHER = 'other-reader-session' as typeof SESSION

beforeEach(() => localStorage.clear())

/** The component the renderer binds the reader face to. */
function Probe(props: {
  useVisits: (sel: (value: readonly HistoryEntry[]) => unknown) => unknown
  useTranslationPreferences: (sel: (value: ReaderTranslationPreferences) => unknown) => unknown
  useReview: (
    key: string,
    sel: (value: readonly ReaderReviewSource[] | undefined) => unknown,
  ) => unknown
}) {
  const visits = props.useVisits((value) => value.length) as number
  const engine = props.useTranslationPreferences((value) => value.engine) as string
  const reviews = props.useReview(String(SESSION), (value) => value?.length ?? 0) as number
  const others = props.useReview(String(OTHER), (value) => value?.length ?? 0) as number
  return <span data-probe>{`${visits}/${engine}/${reviews}/${others}`}</span>
}

async function mountFace(face: ReaderTabFace) {
  const mock = RemoteMock.create()
  mock.load(remoteDefaultResponses)
  const roster = ClientRoster.of([
    { name: '@deepseek-ai/dsh-client-modules', inject: ['loader'], immediately: true },
    { name: '@deepseek-ai/dsh-client-connection', inject: [], immediately: true },
    { name: '@deepseek-ai/dsh-api-remote-access', inject: [], immediately: true },
    { name: '@deepseek-ai/dsh-typert-registry', inject: [], immediately: true },
    { name: '@deepseek-ai/dsh-api-gateway', inject: ['typert', 'connection'], immediately: true },
    {
      name: '@deepseek-ai/dsh-api-session-controller',
      inject: ['remote', 'connection'],
      immediately: true,
    },
    {
      name: '@deepseek-ai/dsh-client-ui-session',
      inject: ['slots', 'sessions'],
      immediately: true,
    },
    { name: '@deepseek-ai/dsh-client-ui-renderer', inject: [], immediately: true },
    { name: 'zotero-test-upload', inject: [], immediately: true },
    { name: 'zotero-reader-probe', inject: ['slots'], immediately: false },
  ])
  const client = await TestClient.start(
    {
      roster,
      provide: {
        'zotero-test-upload': {
          apply(ctx: Context) {
            ctx.provide('fileUpload', {
              upload: async () => {
                throw new Error('Unexpected upload')
              },
              uploadImage: async () => {
                throw new Error('Unexpected upload')
              },
            } as never)
          },
        },
        'zotero-reader-probe': {
          inject: ['slots'],
          apply(ctx: Context) {
            ctx.slots.register(
              {
                name: 'root',
                children: { 'zotero.readerHooksProbe': { kind: 'keyed', scope: 'root' } },
              },
              (props: PropsRenderSlots<'zotero.readerHooksProbe'>) =>
                props.renderSlot('zotero.readerHooksProbe', {}, { entryKey: 'probe' }),
            )
            ctx.slots.register(
              { name: 'zotero.readerHooksProbe', key: 'probe', inject: () => face },
              Probe,
            )
          },
        },
      },
    },
    mock,
    { mount: true },
  )
  return client
}

it('publishes the reader stores through the slot hooks compartment', async () => {
  const reader = register()
  const face = reader.face
  if (face === undefined) throw new Error('expected the reader face')
  // The face hands the renderer bare sources, never a hand-rolled hook.
  expect(Object.keys(face.hooks)).toEqual(['visits', 'translationPreferences'])
  expect(Object.keys(face.keyedHooks)).toEqual(['review'])
  expect('useVisits' in face).toBe(false)
  expect('useTranslationPreferences' in face).toBe(false)
  expect('useReview' in face).toBe(false)

  const client = await mountFace(face)
  try {
    expect(await screen.findByText('0/browser/0/0')).toBeTruthy()

    // A recorded visit reaches the bound hook.
    await act(async () => {
      face.history.save({
        attachmentRef: 'zotero://user/0/attachment/ABCD1234?server=instance-a',
        fingerprint: 'copy-1',
        format: 'pdf',
        pageIndex: 0,
        pageOffset: 0,
        zoom: 1,
        fitMode: 'width',
        rotation: 0,
        panels: { outline: false, info: false },
        readingSeconds: 1,
        lastVisitedAt: 1000,
      })
    })
    expect(await screen.findByText('1/browser/0/0')).toBeTruthy()

    // The configuration change reaches the bound preference hook.
    await act(async () => {
      reader.config.set({
        value: {
          historyLimit: 10,
          persistReadingState: true,
          defaultFitMode: 'width',
          defaultPanel: 'none',
          annotationColor: '#ffd400',
          captureScale: 2,
          defaultTranslationTarget: 'auto',
          translationEngine: 'model',
          translationConcurrency: 4,
          captureWatermark: false,
        },
      })
    })
    expect(await screen.findByText('1/model/0/0')).toBeTruthy()

    // A review reaches the bound keyed hook of its own session only.
    await act(async () => {
      face.addReview?.(SESSION, () => [
        {
          provenance: {
            attachmentRef: 'zotero://user/0/attachment/ABCD1234?server=instance-a',
            libraryRef: 'zotero://user/0/',
            fingerprint: 'copy-1',
            title: 'Paper',
          },
          label: 'p. 1',
          excerpt: 'Quote',
        },
      ])
    })
    expect(await screen.findByText('1/model/1/0')).toBeTruthy()
  } finally {
    await act(async () => {
      await client.dispose()
      reader.dispose()
    })
  }
})

it('empties an evicted review session and stops publishing after the reader is disposed', async () => {
  const reader = register()
  const face = reader.face
  if (face === undefined) throw new Error('expected the reader face')
  const client = await mountFace(face)
  try {
    expect(await screen.findByText('0/browser/0/0')).toBeTruthy()
    const sessions = Array.from({ length: 17 }, (_, index) => `session-${index}` as typeof SESSION)
    await act(async () => {
      for (const session of sessions)
        face.addReview?.(session, () => [
          {
            provenance: {
              attachmentRef: 'zotero://user/0/attachment/ABCD1234?server=instance-a',
              libraryRef: 'zotero://user/0/',
              fingerprint: 'copy-1',
              title: 'Paper',
            },
            label: 'p. 1',
            excerpt: 'Quote',
          },
        ])
    })
    // The oldest session fell out of the capped map, so its source reads empty.
    const oldest = face.keyedHooks.review(sessions[0]!)
    expect(oldest?.getSnapshot()).toEqual([])
    const newest = face.keyedHooks.review(sessions.at(-1)!)
    expect(newest?.getSnapshot()).toHaveLength(1)

    await act(async () => {
      reader.dispose()
    })
    await waitFor(() => expect(reader.visits.getSnapshot()).toEqual([]))
  } finally {
    await act(async () => {
      await client.dispose()
    })
  }
})
