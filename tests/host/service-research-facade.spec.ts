import { Service } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ZoteroService } from '../../src/service.js'
import { ResearchIndex } from '../../src/sources/research-index.js'
import type { ResearchCommit, ResearchEvent } from '../../src/sources/research-model.js'
import {
  ZOTERO_CAPABILITY_UNAVAILABLE,
  ZOTERO_PROVIDER_UNAVAILABLE,
} from '../../src/error-codes.js'
import { type HostLane, setupHostLane } from '../helpers/lanes/host-lane.js'

let lane: HostLane | undefined

afterEach(async () => {
  vi.restoreAllMocks()
  await lane?.ctx.fiber.dispose()
  await lane?.teardown()
  lane = undefined
})

const revision = 'b'.repeat(64)
const commit: ResearchCommit = {
  version: 2,
  artifactId: 'question',
  kind: 'ResearchQuestion',
  revision,
  parents: [],
  inputs: [],
  stage: 'protocol',
  status: 'active',
  gaps: [],
  changes: [],
}
const event: ResearchEvent = {
  sessionId: 'facade-session',
  callId: 'facade-call',
  seq: 1,
  formatVersion: 4,
  settledAt: 1,
}
const session = { header: { id: 'facade-session' } }
const signal = new AbortController().signal

function indexFor() {
  const index = new ResearchIndex()
  index.restore(commit, [], [], 'facade-session', 1, 'workspace')
  return index
}

function attachWorkspace(context: HostLane['ctx']) {
  class Registry extends Service {
    constructor() {
      super(context, 'workspaceRegistry')
      Object.assign(this, { list: () => [{ id: 'workspace-id', sessionIds: ['facade-session'] }] })
    }
  }
  new Registry()
}

describe('the research facade surface', () => {
  it('loads a revision from the session fold or the durable workspace location', async () => {
    lane = await setupHostLane()
    attachWorkspace(lane.ctx)
    const service = lane.ctx.get('zotero') as ZoteroService
    const index = indexFor()
    const state = vi.spyOn(service, 'researchState').mockResolvedValue({ index } as never)
    const load = vi.spyOn(service.researchStore, 'loadArtifactPage').mockResolvedValue({
      index,
      revision: 1,
    })

    const fromSession = await service.researchRevision(
      session as never,
      'session',
      'question',
      revision,
      signal,
    )
    expect(fromSession.snapshot?.commit).toEqual(commit)
    expect(state).toHaveBeenCalledWith(session, signal)

    const fromWorkspace = await service.researchRevision(
      session as never,
      'workspace',
      'question',
      revision,
      signal,
    )
    expect(fromWorkspace.snapshot?.commit).toEqual(commit)
    expect(load).toHaveBeenCalledWith('workspace', 'workspace-id', 'question', revision)
  })

  it('confirms a legacy origin against the resolved workspace location', async () => {
    lane = await setupHostLane()
    attachWorkspace(lane.ctx)
    const service = lane.ctx.get('zotero') as ZoteroService
    const confirm = vi.spyOn(service.researchStore, 'confirmOrigin').mockResolvedValue()
    const authorized = () => true

    await service.confirmLegacyResearchOrigin(
      session as never,
      'workspace',
      commit,
      event,
      authorized,
    )

    expect(confirm).toHaveBeenCalledWith(
      'workspace',
      'workspace-id',
      commit,
      event,
      true,
      authorized,
    )
  })

  it('reads the installed passage locator per request', async () => {
    lane = await setupHostLane()
    const service = lane.ctx.get('zotero') as ZoteroService
    const locator = { locate: vi.fn() }
    expect(service.passageLocator()).toBeUndefined()
    service.setPassageLocator(locator as never)
    expect(service.passageLocator()).toBe(locator)
    service.setPassageLocator(undefined)
    expect(service.passageLocator()).toBeUndefined()
  })

  it('delegates rendered text export and reports unsupported providers explicitly', async () => {
    lane = await setupHostLane()
    const service = lane.ctx.get('zotero') as ZoteroService
    const internals = service as unknown as { providers: Map<string, unknown> }
    const key = service.config.provider
    const previous = internals.providers.get(key)
    const exportText = vi.fn(async () => ({ format: 'bibtex', text: '@article{key}' }))
    try {
      internals.providers.set(key, { id: key, capabilities: new Set(['citation']), exportText })
      await expect(service.exportText({ refs: [], format: 'bibtex' }, signal)).resolves.toEqual({
        format: 'bibtex',
        text: '@article{key}',
      })
      expect(exportText).toHaveBeenCalledWith({ refs: [], format: 'bibtex' }, signal, undefined)

      internals.providers.set(key, { id: key, capabilities: new Set() })
      await expect(service.exportText({ refs: [], format: 'bibtex' })).rejects.toMatchObject({
        code: ZOTERO_CAPABILITY_UNAVAILABLE,
      })

      internals.providers.set(key, { id: key, capabilities: new Set(['citation']) })
      await expect(service.exportText({ refs: [], format: 'bibtex' })).rejects.toMatchObject({
        code: ZOTERO_PROVIDER_UNAVAILABLE,
      })
    } finally {
      if (previous === undefined) internals.providers.delete(key)
      else internals.providers.set(key, previous)
    }
  })
})
