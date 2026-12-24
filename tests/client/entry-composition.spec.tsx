// @vitest-environment jsdom
/** The browser entry mounts under the production bootClient, Cordis and SlotRegistry. */
import type { Context } from '@deepseek-ai/cordis'
import { ClientRoster } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/roster.ts'
import { TestClient } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/test-client.ts'
import { remoteDefaultResponses } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/remote-default-responses.ts'
import { RemoteMock, ok } from '@deepseek-ai/dsh-remote-mock'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionPanelActivity } from '@deepseek-ai/dsh-client-ui-session-panel/client'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import type { PropsRenderSlots } from '@deepseek-ai/dsh-client-ui-slots/client'
import { expect, it, vi } from 'vitest'
import * as feature from '../../src/client/index.ts'
import type { ParsedDocumentTabFace } from '../../src/client/components/library/ParsedDocumentTab.tsx'
import { fakeWorld } from './helpers/apply-world.ts'

it('boots the actual entry and withdraws its registered surfaces on unload', async () => {
  const ports = fakeWorld()
  const services = ports.ctx as Context
  const mock = RemoteMock.create()
  mock.load(remoteDefaultResponses)
  const activities = new Map<string, SessionPanelActivity>()
  const ownerSession = SessionId('entry')
  const otherSession = SessionId('other-entry')
  const registerRemotes = () => {
    mock.stream('zotero/libraryChanges', () => {})
    mock.stream('zotero/watchBatchParse', ([request], stream) => {
      const { sessionId } = (request as { request: { sessionId: string } }).request
      stream.push({
        batch:
          sessionId === ownerSession
            ? {
                operationId: '11111111-1111-4111-8111-111111111111',
                revision: 1,
                startedAt: 1,
                state: 'running',
                total: 3,
                parsed: 1,
                reused: 0,
                failed: 0,
                skipped: 0,
              }
            : null,
      })
    })
    mock.unary('zotero/cancelBatchParse', async (args) => {
      const request = args as { request?: { sessionId: string }; sessionId?: string }
      expect((request.request ?? request).sessionId).toBe(ownerSession)
      return ok({
        operationId: '11111111-1111-4111-8111-111111111111',
        state: 'stopping',
        total: 3,
        parsed: 1,
        reused: 0,
        failed: 0,
        skipped: 0,
        failures: [],
      })
    })
  }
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
    { name: 'zotero-test-ports', inject: ['slots'], immediately: true },
    {
      name: '@deepseek-ai/dsh-client-ui-context-menu',
      inject: ['slots', 'locale', 'shortcuts'],
      immediately: false,
    },
    { name: 'dsh-zotero', inject: [...feature.inject], immediately: false },
  ])
  const client = await TestClient.start(
    {
      roster,
      provide: {
        'dsh-zotero': feature,
        'zotero-test-upload': {
          apply(ctx: Context) {
            ctx.provide('fileUpload', {
              upload: async () => {
                throw new Error('Unexpected upload')
              },
              uploadImage: async () => {
                throw new Error('Unexpected image upload')
              },
            } as never)
          },
        },
        'zotero-test-ports': {
          inject: ['slots'],
          apply: (ctx: Context) => {
            registerRemotes()
            mock.unary('zotero/status', async () =>
              ok({ providerId: 'local', sourceProjection: { state: 'ready' }, connected: true }),
            )
            mock.unary('zotero/semanticModelStatus', async () =>
              ok({
                model: 'balanced',
                ready: false,
                downloading: false,
                path: '',
                downloadedBytes: 0,
                totalBytes: 0,
                percent: 0,
              }),
            )

            for (const name of [
              'configForms',
              'sidebarRight',
              'sidebarRightTabs',
              'resources',
              'jobs',
            ] as const)
              ctx.provide(name, services[name] as never)
            ctx.provide('locale', {
              ...services.locale,
              ...createSnapshotStore({ revision: 0 }),
            } as unknown as typeof services.locale)
            ctx.provide('sessionPanelActivities', {
              register(activity) {
                activities.set(activity.id, activity)
                return () => {
                  activities.delete(activity.id)
                }
              },
            })
            ctx.provide('shortcuts', { catalog: createSnapshotStore([]) } as never)
            ctx.slots.installLocale({
              ...createSnapshotStore({ revision: 0 }),
              bind: services.locale.bind,
            })
            ctx.slots.register(
              {
                name: 'root',
                children: {
                  'plugins.bundle.config': { kind: 'keyed', scope: 'root' },
                  'plugins.bundle.activation': { kind: 'keyed', scope: 'root' },
                  'plugins.detail.section': { kind: 'list', scope: 'root' },
                  'plugins.row.config': { kind: 'keyed', scope: 'root' },
                  'shell.overlay': { kind: 'list', scope: 'root' },
                  'sidebar.right.pane.tab': {
                    kind: 'keyed',
                    scope: 'session',
                    inject: {
                      hooks: {
                        tabInfo: () => {
                          throw new Error('This fixture does not render sidebar tabs')
                        },
                      },
                    },
                  },
                },
              },
              (props: PropsRenderSlots<'plugins.bundle.config' | 'shell.overlay'>) => (
                <>
                  {props.renderSlot(
                    'plugins.bundle.config',
                    { view: 'page' },
                    { entryKey: 'dsh-zotero' },
                  )}
                  {props.renderSlot('shell.overlay', {})}
                </>
              ),
            )
          },
        },
      },
    },
    mock,
    { mount: true },
  )
  try {
    expect(client.ctx.slots.entries('plugins.bundle.config').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('tab')).toHaveLength(5)
    fireEvent.click(screen.getByRole('tab', { name: 'tabEnrichment' }))
    const language = screen.getByLabelText('enrichmentOcrLanguage')
    expect(language).toHaveProperty('value', 'ch')
    fireEvent.change(language, { target: { value: 'en' } })
    fireEvent.click(screen.getByRole('button', { name: 'save' }))
    await waitFor(() =>
      expect(ports.enrichmentScope.writes).toContainEqual({
        op: 'set',
        field: 'ocrLanguage',
        value: 'en',
      }),
    )
    const count = client.ctx.slots.entries('plugins.bundle.config').length
    await act(async () => client.reload('dsh-zotero'))
    expect(client.ctx.slots.entries('plugins.bundle.config')).toHaveLength(count)
    expect(client.ctx.contextMenus.registeredKinds.getSnapshot()).toContain('file')
    let jobSignal: AbortSignal | undefined
    const parsed = client.ctx.slots
      .entriesOfSlot('sidebar.right.pane.tab')
      .find((entry) => entry.options.key === 'dsh-zotero#parsed')
    expect(parsed?.inject).toBeDefined()
    const { translations: jobs } = parsed!.inject!() as unknown as ParsedDocumentTabFace
    const batchActivity = activities.get('zotero-batch-parse')!
    const batchAccess = client.ctx.remoteAccess.source(
      'session',
      ownerSession,
      'zotero/watchBatchParse',
    )
    await vi.waitFor(() => expect(batchAccess.getSnapshot()).toBe(true))
    const ownerBatch = batchActivity.observe(ownerSession)
    const foreignBatch = batchActivity.observe(otherSession)
    const releaseOwner = ownerBatch.subscribe(() => {})
    const releaseForeign = foreignBatch.subscribe(() => {})
    try {
      await vi.waitFor(() => {
        expect(
          mock.log
            .streams('zotero/watchBatchParse')
            .map(({ args, state, pushed }) => ({ args, state, pushed })),
        ).toMatchObject([
          { args: [{ request: { sessionId: ownerSession } }], pushed: 1 },
          { args: [{ request: { sessionId: otherSession } }], pushed: 1 },
        ])
        expect(ownerBatch.getSnapshot()[0]).toMatchObject({ status: 'running' })
      })
      expect(foreignBatch.getSnapshot()).toEqual([])
      const row = ownerBatch.getSnapshot()[0]!
      expect(row.text).toBe('batchProgressCount')
      if (row.action?.kind === 'goto') row.action.onClick()
      expect(ports.openResourceInCalls.at(-1)).toMatchObject({
        sessionId: ownerSession,
        params: { batchOperationId: row.id },
      })
      await expect(row.onStop?.()).resolves.toBe(true)
    } finally {
      releaseOwner()
      releaseForeign()
    }
    jobs.start({
      sessionId: 'entry',
      artifactId: 'entry-paper',
      target: 'en',
      engine: 'model',
      title: 'Entry paper',
      run: (signal) =>
        new Promise<never>((_resolve, reject) => {
          jobSignal = signal
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        }),
    })
    expect(jobs.getSnapshot()).toHaveLength(1)
    const translation = activities.get('zotero-translations')!
    expect(translation.observe(otherSession).getSnapshot()).toEqual([])
    expect(translation.observe(ownerSession).getSnapshot()[0]).toMatchObject({ status: 'running' })
    await client.unload('dsh-zotero')
    expect(jobSignal?.aborted).toBe(true)
    expect(jobs.getSnapshot()).toEqual([])
    expect(activities.size).toBe(0)
    expect(client.ctx.slots.entries('plugins.bundle.config')).toEqual([])
    expect(client.ctx.get('remote:zotero')).toBeUndefined()
  } finally {
    await client.dispose()
  }
})
