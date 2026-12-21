import { describe, expect, it, vi } from 'vitest'
import { PARSED_TAB_KIND, parsedArtifactTabAddress } from '../../src/client/parsed-tab.ts'
import { applyEntry, fakeWorld, type FakeApplyWorld } from './helpers/apply-world.ts'

function materialize(world: FakeApplyWorld, name: string) {
  for (const entry of world.injected.filter((item) => item.name === name)) entry.register()
  return world.registered.filter((entry) => entry.name === name)
}

function faceOf<T>(
  world: FakeApplyWorld,
  name: string,
  predicate: (entry: { options: Record<string, unknown> }) => boolean = () => true,
): T {
  const entry = materialize(world, name).find((item) => predicate(item))
  if (entry === undefined) throw new Error(`No ${name} registration matched.`)
  return (entry.options.inject as () => T)()
}

const flush = async () => {
  for (let index = 0; index < 8; index++) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

const oldArtifact = 'b'.repeat(64)
const newArtifact = 'a'.repeat(64)
const receiptFor = (sourceId: string, artifactId = newArtifact) => ({
  operationId: 'op-1',
  generation: 'g1',
  sourceId,
  targetLabel: 'zotero://user/0/item/I1',
  mode: 'free' as const,
  cached: false,
  artifactId,
  fingerprint: 'f'.repeat(64),
  format: 'markdown' as const,
  characterCount: 1,
  preview: 'x',
})

describe('parse completion transitions', () => {
  it('replaces an older parsed tab and closes a duplicate after a committed read', async () => {
    const world = fakeWorld()
    world.grantedActions.add('zotero/documentArtifact')
    await applyEntry(world)
    const manager = faceOf<{
      parse: { remote: { startDocumentParse: (r: unknown) => Promise<unknown> } }
    }>(world, 'sidebar.right.pane.tab', (entry) =>
      String(entry.options.key).endsWith('#parsed-manager'),
    )
    const parse = manager.parse
    const remote = (world.ctx as { remote: { zotero: Record<string, unknown> } }).remote.zotero
    const oldAddress = parsedArtifactTabAddress({ sessionId: 's1', artifactId: oldArtifact })
    const newAddress = parsedArtifactTabAddress({ sessionId: 's1', artifactId: newArtifact })
    remote.documentArtifact = async (request: { target: { kind: string } }) => ({
      ok: true,
      value: {
        kind: 'meta',
        sourceId: 'source-1',
        currentArtifactId: newArtifact,
        targetLabel: request.target.kind === 'artifact' ? 'zotero://user/0/item/I1' : 'tab',
      },
    })
    remote.startDocumentParse = async () => ({
      ok: true,
      value: {
        operationId: 'op-1',
        generation: 'g1',
        jobId: 'job-1',
        status: 'completed',
        receipt: receiptFor('source-1'),
      },
    })
    world.openTabs.push({
      sessionId: 's1',
      tabId: 'tab-old',
      kind: PARSED_TAB_KIND,
      contentId: oldAddress,
    })
    const request = {
      sessionId: 's1',
      operationId: 'op-1',
      generation: 'g1',
      target: { kind: 'attachment', ref: 'zotero://user/0/attachment/P1' },
    }
    await parse.remote.startDocumentParse(request)
    await flush()
    expect(world.openResourceInCalls).toContainEqual(
      expect.objectContaining({ sessionId: 's1', address: newAddress, replaceTab: 'tab-old' }),
    )

    world.openTabs.push({
      sessionId: 's1',
      tabId: 'tab-new',
      kind: PARSED_TAB_KIND,
      contentId: newAddress,
    })
    remote.documentArtifact = async (request: { target: { kind: string } }) => ({
      ok: true,
      value: {
        kind: 'meta',
        sourceId: 'source-2',
        currentArtifactId: newArtifact,
        targetLabel: request.target.kind === 'artifact' ? 'zotero://user/0/item/I1' : 'tab',
      },
    })
    remote.startDocumentParse = async () => ({
      ok: true,
      value: {
        operationId: 'op-2',
        generation: 'g2',
        jobId: 'job-2',
        status: 'completed',
        receipt: { ...receiptFor('source-2'), operationId: 'op-2', generation: 'g2' },
      },
    })
    await parse.remote.startDocumentParse(request)
    await flush()
    expect(world.closeInCalls).toContainEqual({ sessionId: 's1', tabId: 'tab-old' })
  })

  it('skips rejected, false, stale, and missing-current transitions with warnings', async () => {
    const world = fakeWorld()
    world.grantedActions.add('zotero/documentArtifact')
    const warn = vi.spyOn(
      (world.ctx as { logger: { warn: (...args: unknown[]) => void } }).logger,
      'warn',
    )
    await applyEntry(world)
    const manager = faceOf<{
      parse: { remote: { startDocumentParse: (r: unknown) => Promise<unknown> } }
    }>(world, 'sidebar.right.pane.tab', (entry) =>
      String(entry.options.key).endsWith('#parsed-manager'),
    )
    const parse = manager.parse
    const remote = (world.ctx as { remote: { zotero: Record<string, unknown> } }).remote.zotero
    const oldAddress = parsedArtifactTabAddress({ sessionId: 's1', artifactId: oldArtifact })
    const request = {
      sessionId: 's1',
      operationId: 'op-1',
      generation: 'g1',
      target: { kind: 'attachment', ref: 'zotero://user/0/attachment/P1' },
    }
    let sequence = 0
    const respond = (sourceId: string) => {
      sequence += 1
      const operationId = `op-${sequence}`
      const generation = `g${sequence}`
      remote.startDocumentParse = async () => ({
        ok: true,
        value: {
          operationId,
          generation,
          jobId: `job-${sequence}`,
          status: 'completed',
          receipt: { ...receiptFor(sourceId), operationId, generation },
        },
      })
    }
    world.openTabs.push({
      sessionId: 's1',
      tabId: 'tab-old',
      kind: PARSED_TAB_KIND,
      contentId: oldAddress,
    })

    let rejectedCalls = 0
    remote.documentArtifact = async () => {
      rejectedCalls += 1
      if (rejectedCalls === 2) return { ok: false, error: new Error('meta failed') }
      return {
        ok: true,
        value: {
          kind: 'meta',
          sourceId: 'source-3',
          currentArtifactId: newArtifact,
          targetLabel: 'zotero://user/0/item/I1',
        },
      }
    }
    respond('source-3')
    await parse.remote.startDocumentParse(request)
    await flush()
    expect(warn).toHaveBeenCalledWith(
      'Parsed document tab could not follow the committed reading',
      expect.anything(),
    )

    let falseCalls = 0
    remote.documentArtifact = async () => {
      falseCalls += 1
      if (falseCalls === 2)
        return {
          ok: true,
          value: { kind: 'meta', sourceId: 'other', currentArtifactId: 'c'.repeat(64) },
        }
      return {
        ok: true,
        value: {
          kind: 'meta',
          sourceId: 'source-4',
          currentArtifactId: newArtifact,
          targetLabel: 'zotero://user/0/item/I1',
        },
      }
    }
    respond('source-4')
    await parse.remote.startDocumentParse(request)
    await flush()

    let calls = 0
    remote.documentArtifact = async () => {
      calls += 1
      if (calls === 3) world.openTabs.length = 0
      return {
        ok: true,
        value: {
          kind: 'meta',
          sourceId: 'source-5',
          currentArtifactId: newArtifact,
          targetLabel: 'zotero://user/0/item/I1',
        },
      }
    }
    respond('source-5')
    await parse.remote.startDocumentParse(request)
    await flush()

    remote.documentArtifact = async () => ({ ok: true, value: { kind: 'meta' } })
    respond('source-6')
    await parse.remote.startDocumentParse({ ...request, operationId: 'op-6' })
    world.openTabs.push({
      sessionId: 's1',
      tabId: 'tab-old',
      kind: PARSED_TAB_KIND,
      contentId: oldAddress,
    })
    remote.documentArtifact = async () => ({ ok: false, error: new Error('read failed') })
    respond('source-7')
    await parse.remote.startDocumentParse({ ...request, operationId: 'op-7' })
    await flush()
    expect(warn).toHaveBeenCalledWith(
      'Parsed document tab could not follow the committed reading',
      expect.any(Error),
    )
    respond('source-8')
    const invalid = {
      ...receiptFor('source-8', 'not-an-id'),
      operationId: `op-${sequence + 1}`,
      generation: `g${sequence + 1}`,
    }
    remote.startDocumentParse = async () => ({
      ok: true,
      value: {
        operationId: invalid.operationId,
        generation: invalid.generation,
        jobId: 'job-8',
        status: 'completed',
        receipt: invalid,
      },
    })
    await parse.remote.startDocumentParse({ ...request, operationId: 'op-8' })
    await flush()
  })
})
