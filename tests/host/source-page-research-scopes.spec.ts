import { describe, expect, it } from 'vitest'
import { emptyLedgerState, foldLedgerEvent } from '../../src/sources/event-ledger.js'
import { readSourcePage } from '../../src/source-page.js'
import type { ResearchCommit } from '../../src/sources/research-model.js'
import { composeResearchStorage } from '../helpers/research-storage.js'
import { ResearchStore } from '../../src/research-store.js'
import { ResearchIndex } from '../../src/sources/research-index.js'
import { boot, event, sessionStub, setup, sourcesRequest } from './support/source-page.js'

const SIGNAL = new AbortController().signal

describe('research scope pages in sourcePage', () => {
  it('serves profile and Workspace research scopes and fences durable revisions', async () => {
    const state = emptyLedgerState()
    const ctx = setup({ allowed: true, state, session: sessionStub('session', 3) })
    composeResearchStorage(ctx, [{ id: 'stable-workspace', sessionIds: ['session'] }])
    const commit = (artifactId: string): ResearchCommit => ({
      version: 1,
      artifactId,
      revision: artifactId === 'profile-item' ? 'a'.repeat(64) : 'b'.repeat(64),
      kind: 'EvidenceSet',
      status: 'complete',
      stage: 'reading',
      parents: [],
      inputs: [],
      gaps: [],
      changes: [{ op: 'upsert', rowId: 'finding', row: { fields: { claim: 'Observed' } } }],
    })
    const store = new ResearchStore(ctx)
    const profileIndex = new ResearchIndex()
    const profileCommit = commit('profile-item')
    profileIndex.restore(profileCommit, [], [], 'origin-session', 1, 'profile')
    await store.save('profile', 'default', 'origin-session', profileCommit, profileIndex)
    const workspaceIndex = new ResearchIndex()
    const workspaceCommit = commit('workspace-item')
    workspaceIndex.restore(workspaceCommit, [], [], 'origin-session', 1, 'workspace')
    await store.save(
      'workspace',
      'stable-workspace',
      'origin-session',
      workspaceCommit,
      workspaceIndex,
    )
    await store.close()
    await boot(ctx, state)

    const profile = await readSourcePage(
      ctx,
      {
        sessionId: 'session',
        target: { kind: 'research-list' },
        researchScope: 'profile',
      },
      SIGNAL,
    )
    expect(profile.workspace.research).toMatchObject([
      { id: 'profile-item', scope: 'profile', originSessionId: 'origin-session' },
    ])
    const workspace = await readSourcePage(
      ctx,
      {
        sessionId: 'session',
        target: { kind: 'research-list' },
        researchScope: 'workspace',
      },
      SIGNAL,
    )
    expect(workspace.workspace.research).toMatchObject([
      { id: 'workspace-item', scope: 'workspace', originSessionId: 'origin-session' },
    ])
    await expect(
      readSourcePage(
        ctx,
        {
          sessionId: 'session',
          target: { kind: 'research-list' },
          researchScope: 'workspace',
          revision: 0,
        },
        SIGNAL,
      ),
    ).rejects.toMatchObject({ code: 'ZOTERO_SOURCE_PAGE_STALE' })
    await ctx.fiber.dispose()
  })

  it('pages session research with the default limit and rejects scope on other targets', async () => {
    let state = emptyLedgerState()
    const commit = {
      version: 1,
      artifactId: 'evidence',
      revision: 'a'.repeat(64),
      kind: 'EvidenceSet',
      status: 'complete',
      stage: 'reading',
      parents: [],
      inputs: [],
      gaps: [],
      changes: [{ op: 'upsert', rowId: 'finding', row: { fields: { claim: 'Observed' } } }],
    }
    for (const entry of [
      event('tool/call', {
        callId: 'research-call',
        name: 'zotero_research',
        arguments: '{}',
      }),
      event('tool/result', {
        message: { toolCallId: 'research-call', content: [] },
        meta: { researchCommit: commit },
      }),
    ])
      state = foldLedgerEvent(state, entry)
    const ctx = setup({ allowed: true, state, session: sessionStub('session', 3) })
    await boot(ctx, state)

    const page = await readSourcePage(
      ctx,
      {
        sessionId: 'session',
        target: { kind: 'research-list' },
        researchScope: 'session',
      },
      SIGNAL,
    )
    expect(page.limit).toBe(10)
    expect(page.workspace.research).toMatchObject([{ id: 'evidence', status: 'complete' }])
    await expect(
      readSourcePage(ctx, { ...sourcesRequest(), researchScope: 'workspace' }, SIGNAL),
    ).rejects.toMatchObject({ code: 'ZOTERO_INVALID_ARGUMENT' })
    await expect(
      readSourcePage(ctx, { ...sourcesRequest(), offset: 1 }, SIGNAL),
    ).rejects.toMatchObject({ code: 'ZOTERO_INVALID_ARGUMENT' })
    await ctx.fiber.dispose()
  })
})
