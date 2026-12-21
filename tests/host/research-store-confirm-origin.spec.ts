import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ResearchStore } from '../../src/research-store.js'
import { ResearchIndex } from '../../src/sources/research-index.js'
import type { ResearchEvent } from '../../src/sources/research-model.js'
import { commit, openResearchStorage, revision } from '../helpers/research-store-disk.js'

let root: string | undefined
const contexts: Context[] = []

afterEach(async () => {
  for (const ctx of contexts) await ctx.fiber.dispose()
  contexts.length = 0
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

const event: ResearchEvent = {
  sessionId: 'origin-session',
  callId: 'origin-call',
  seq: 1,
  formatVersion: 4,
  settledAt: 1,
}

async function savedStore() {
  root = await mkdtemp(join(tmpdir(), 'dsh-zotero-origin-'))
  const ctx = await openResearchStorage(root)
  contexts.push(ctx)
  const store = new ResearchStore(ctx)
  const value = commit('question', 'ResearchQuestion', revision(1), [])
  const index = new ResearchIndex()
  index.restore(value, [], [], 'origin-session', 1, 'workspace')
  await store.save('workspace', 'origin-scope', 'origin-session', value, index, 'origin-call')
  return { store, value }
}

describe('research origin confirmation', () => {
  it('records the confirmed origin event on a matching commit revision', async () => {
    const { store, value } = await savedStore()
    await store.confirmOrigin('workspace', 'origin-scope', value, event)
    const page = await store.historyPage('workspace', 'origin-scope', 'question', 0, 10)
    expect(page.items[0]?.origin).toEqual({
      sessionId: 'origin-session',
      callId: 'origin-call',
      event,
    })
    await store.close()
  })

  it('leaves the revision origin unchanged after authorization is revoked', async () => {
    const { store, value } = await savedStore()
    await store.confirmOrigin('workspace', 'origin-scope', value, event, false, () => false)
    const page = await store.historyPage('workspace', 'origin-scope', 'question', 0, 10)
    expect(page.items[0]?.origin).toEqual({ sessionId: 'origin-session', callId: 'origin-call' })
    await store.close()
  })

  it('ignores an event whose call or session does not match the stored origin', async () => {
    const { store, value } = await savedStore()
    await store.confirmOrigin('workspace', 'origin-scope', value, {
      ...event,
      callId: 'other-call',
    })
    await store.confirmOrigin('workspace', 'other-scope', value, event)
    const page = await store.historyPage('workspace', 'origin-scope', 'question', 0, 10)
    expect(page.items[0]?.origin).not.toHaveProperty('event')
    await store.close()
  })
})
