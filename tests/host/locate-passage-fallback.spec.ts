import { afterEach, expect, it, vi } from 'vitest'
import { ZOTERO_NOT_FOUND } from '../../src/error-codes.js'
import { ZoteroError } from '../../src/errors.js'
import { LocalApiProvider } from '../../src/local/provider.js'
import type { ZoteroEvidenceRetrieveResult } from '../../src/types.js'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'
import { deferred, progress } from '../helpers/sync.js'

const text = 'an exact passage selected from the answer'
const items = ['PAPER001', 'PAPER002', 'PAPER003'].map((key) => ({
  ref: `zotero://user/0/item/${key}`,
  title: key,
  creatorSummary: '',
  itemType: 'journalArticle',
}))
let lane: HostLane | undefined

afterEach(async () => {
  vi.restoreAllMocks()
  await lane?.teardown()
  lane = undefined
})

async function setup() {
  lane = await setupHostLane({ debug: true })
  const service = lane.ctx.zotero
  vi.spyOn(service, 'search').mockResolvedValue({
    items,
    scope: { kind: 'library', library: { type: 'user', id: 0 } },
    offset: 0,
    returned: items.length,
    total: items.length,
  })
  return {
    service,
    locate: (signal: AbortSignal) =>
      service.locatePassage({ scope: 'library', sessionId: 's1', text }, signal),
    retrieve: vi.spyOn(LocalApiProvider.prototype, 'retrieveLocalEvidence'),
  }
}

function waitForAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
}

it('skips a missing candidate and returns evidence from the remaining items', async () => {
  const { locate, retrieve, service } = await setup()
  const ref = items[1]!.ref
  const evidence: ZoteroEvidenceRetrieveResult = {
    ref,
    mode: 'evidence',
    truncated: false,
    sourcesSkipped: [],
    queryTerms: ['passage'],
    evidence: [{ source: 'abstract', sourceRef: ref, text, matchKind: 'lexical' }],
  }
  retrieve.mockImplementation(async ({ ref: candidate }) => {
    if (candidate.key === 'PAPER001') throw new ZoteroError('Missing candidate', ZOTERO_NOT_FOUND)
    return candidate.key === 'PAPER002' ? evidence : { ...evidence, evidence: [] }
  })

  const result = await locate(new AbortController().signal)
  expect(result.candidates.map((candidate) => candidate.ref)).toEqual([ref])
  expect(retrieve).toHaveBeenCalledTimes(3)
  expect(service.diagnostics.snapshot().entries).toContainEqual(
    expect.objectContaining({
      event: 'locate.passage',
      level: 'debug',
      detail: { elapsedMs: expect.any(Number), ok: true },
    }),
  )
})

it('returns the first non-404 failure and cancels the other in-flight read', async () => {
  const { locate, retrieve, service } = await setup()
  const siblingStarted = deferred<AbortSignal>()
  const failure = new Error('Evidence read failed')
  retrieve.mockImplementation(async ({ ref }, signal) => {
    if (ref.key === 'PAPER001') {
      await siblingStarted.promise
      throw failure
    }
    siblingStarted.resolve(signal)
    return waitForAbort(signal)
  })

  await expect(locate(new AbortController().signal)).rejects.toBe(failure)
  expect((await siblingStarted.promise).reason).toBe(failure)
  expect(retrieve).toHaveBeenCalledTimes(2)
  expect(service.diagnostics.snapshot().entries).toContainEqual(
    expect.objectContaining({
      event: 'locate.passage',
      detail: { elapsedMs: expect.any(Number), ok: false },
    }),
  )
})

it('passes caller cancellation to all active reads and stops queued work', async () => {
  const { locate, retrieve } = await setup()
  const started = progress()
  const signals: AbortSignal[] = []
  retrieve.mockImplementation(async (_request, signal) => {
    signals.push(signal)
    started.notify()
    return waitForAbort(signal)
  })
  const controller = new AbortController()
  const reason = new Error('Caller cancelled')
  const rejection = expect(locate(controller.signal)).rejects.toBe(reason)
  await started.when(() => signals.length === 2)
  controller.abort(reason)
  await rejection
  expect(signals.map((signal) => signal.reason)).toEqual([reason, reason])
  expect(retrieve).toHaveBeenCalledTimes(2)
})
