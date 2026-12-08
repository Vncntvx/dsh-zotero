import { afterEach, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import {
  buildSessionHeader,
  SessionId,
  SessionLogOffset,
  SessionSeq,
} from '@deepseek-ai/dsh-session'
import { LocalApiProvider } from '../../src/local/provider.ts'
import { ZoteroService } from '../../src/service.ts'
import { readLocatePassage } from '../../src/locate-passage.ts'
import { ZOTERO_INVALID_ARGUMENT } from '../../src/error-codes.ts'
import { ZoteroError } from '../../src/errors.ts'
import { zoteroLocatePassageResultSchema } from '../../src/wire-schemas.ts'
import { setupCompositionLane, type CompositionLane } from '../helpers/lanes/composition-lane.ts'
import { locateProjectionEvidence } from '../../src/sources/evidence-locate.ts'
import { createSourceLedgerProjection } from '../../src/session-projection/source-ledger.ts'
import { createEventFactory } from './support/source-ledger-events.ts'

const item = 'zotero://user/0/item/PAPER001'
const attachment = 'zotero://user/0/attachment/PDF00001'
const text = 'a sufficiently long selected answer passage'

let lane: CompositionLane | undefined

afterEach(async () => {
  vi.restoreAllMocks()
  await lane?.dispose()
  lane = undefined
})

it('merges ranked evidence from the candidate item search', async () => {
  lane = await setupCompositionLane()
  const service = lane.context.get('zotero') as ZoteroService
  const search = vi.spyOn(service, 'search').mockResolvedValue({
    items: [{ ref: item, title: 'Paper', creatorSummary: 'Dao', itemType: 'journalArticle' }],
  } as never)
  const retrieve = vi.spyOn(LocalApiProvider.prototype, 'retrieveLocalEvidence').mockResolvedValue({
    evidence: [
      {
        source: 'annotation',
        sourceRef: item,
        text: 'The passage the selected answer cited.',
        attachmentRef: attachment,
        pageLabel: '7',
        position: { pageIndex: 6, rects: [{ x: 1, y: 2, width: 3, height: 4 }] },
        matchKind: 'lexical',
      },
    ],
  } as never)

  const result = await service.locatePassage(
    { sessionId: 's1', scope: 'library', text, limit: 5 },
    new AbortController().signal,
  )

  expect(search).toHaveBeenCalledWith(
    expect.objectContaining({ query: text, mode: 'everything', scope: { kind: 'library' } }),
    expect.any(AbortSignal),
    { includeSupplemental: false },
  )
  expect(retrieve).toHaveBeenCalledWith(
    expect.objectContaining({
      mode: 'evidence',
      ref: expect.objectContaining({ key: 'PAPER001' }),
      query: text,
    }),
    expect.any(AbortSignal),
  )
  expect(result.candidates).toEqual([
    {
      ref: item,
      sourceRef: item,
      source: 'annotation',
      title: 'Paper',
      previewTruncated: false,
      matchedField: 'text',
      attachmentRef: attachment,
      text: 'The passage the selected answer cited.',
      pageLabel: '7',
      position: { pageIndex: 6, rects: [{ x: 1, y: 2, width: 3, height: 4 }] },
      matchKind: 'lexical',
    },
  ])
})

it('uses the installed parsed locator before the Zotero fallback', async () => {
  lane = await setupCompositionLane()
  const service = lane.context.get('zotero') as ZoteroService
  const search = vi.spyOn(service, 'search')
  service.setPassageLocator({
    locate: async () => [
      {
        ref: item,
        sourceRef: attachment,
        source: 'parsed',
        attachmentRef: attachment,
        artifactId: 'a'.repeat(64),
        fingerprint: 'b'.repeat(64),
        start: 0,
        end: 'Parsed passage.'.length,
        text: 'Parsed passage.',
        previewTruncated: false,
        matchKind: 'lexical',
      },
    ],
  })
  try {
    const result = await service.locatePassage(
      { sessionId: 's1', scope: 'library', text, limit: 5 },
      new AbortController().signal,
    )
    expect(result.candidates[0]).toMatchObject({ ref: item, text: 'Parsed passage.' })
    expect(search).not.toHaveBeenCalled()
  } finally {
    service.setPassageLocator(undefined)
  }
})

it('rejects text outside the bounded locate range', async () => {
  lane = await setupCompositionLane()
  const service = lane.context.get('zotero') as ZoteroService
  const short = await service
    .locatePassage(
      { sessionId: 's1', scope: 'library', text: 'short' },
      new AbortController().signal,
    )
    .catch((error: unknown) => error)
  expect(short).toMatchObject({ code: ZOTERO_INVALID_ARGUMENT })
  const long = await service
    .locatePassage(
      { sessionId: 's1', scope: 'library', text: 'x'.repeat(2_001) },
      new AbortController().signal,
    )
    .catch((error: unknown) => error)
  expect(long).toMatchObject({ code: ZOTERO_INVALID_ARGUMENT })
})

it('refuses an unauthorized session before reading the library', async () => {
  const ctx = {
    get: (name: string) => (name === 'remoteAccess' ? { allows: () => false } : undefined),
  } as unknown as Context
  await expect(
    readLocatePassage(
      ctx,
      { sessionId: 's1', scope: 'library', text },
      new AbortController().signal,
    ),
  ).rejects.toMatchObject({ code: 'remote-access/denied' })
})

it('reports a closed session as not found', async () => {
  const ctx = {
    get: (name: string) => {
      if (name === 'remoteAccess') return { allows: () => true }
      if (name === 'sessions') return { get: () => undefined }
      return undefined
    },
  } as unknown as Context
  await expect(
    readLocatePassage(
      ctx,
      { sessionId: 's1', scope: 'library', text },
      new AbortController().signal,
    ),
  ).rejects.toBeInstanceOf(ZoteroError)
})

it('replays a stale checkpoint through the registry and locates the annotation comment', async () => {
  lane = await setupCompositionLane()
  const now = createEventFactory()
  const comment = 'The control group excludes the relevant population.'
  const position = { pageIndex: 6, rects: [{ x: 1, y: 2, width: 3, height: 4 }] }
  const events = [
    { type: 'turn/start', seq: SessionSeq(0), time: 0, data: { turn: 1 } } as const,
    now('tool/call', {
      callId: 'annotation-evidence',
      name: 'zotero_retrieve',
      arguments: JSON.stringify({ ref: item, query: 'population' }),
    }),
    now('tool/result', {
      message: { toolCallId: 'annotation-evidence', content: [] },
      meta: {
        count: 1,
        items: [
          {
            source: 'annotation',
            sourceRef: 'zotero://user/0/annotation/ANNOT001',
            attachmentRef: attachment,
            preview: 'Published PDF wording',
            previewTruncated: false,
            commentPreview: comment,
            commentPreviewTruncated: false,
            position,
          },
        ],
      },
    }),
  ]
  const registry = lane.context.sessionProjections
  const checkpoint = { zoteroSources: { ver: 7, seq: SessionSeq(2), val: { invalid: true } } }
  expect(registry.viewCheckpoint(checkpoint)).toEqual({})
  expect(registry.restoreFloor(checkpoint)).toBe(0)
  const { checkpoint: rebuilt, snapshot } = registry.restore(
    checkpoint,
    events,
    SessionLogOffset(0),
    buildSessionHeader(SessionId('locate-replay')),
    SessionLogOffset(0),
  )
  expect(rebuilt.zoteroSources?.ver).toBe(8)
  expect(snapshot.values.zoteroSources).toBeDefined()
  const projection = createSourceLedgerProjection()
  const state = projection.definition.stateSchema.parse(rebuilt.zoteroSources?.val)
  expect(
    locateProjectionEvidence(projection.fullWorkspaceOf(state), 'excludes the relevant population'),
  ).toMatchObject([
    { ref: item, matchedField: 'comment', attachmentRef: attachment, position, text: comment },
  ])
})

it('encodes source-specific note, parsed, PDF geometry and abstract candidates together', () => {
  const base = { ref: item, sourceRef: item, text, previewTruncated: false }
  const candidates = [
    {
      ...base,
      source: 'annotation',
      attachmentRef: attachment,
      matchedField: 'comment',
      position: {
        pageIndex: 2,
        rects: Array.from({ length: 1024 }, () => ({ x: 1, y: 2, width: 3, height: 4 })),
      },
    },
    { ...base, source: 'note', noteVersion: 9, start: 5, end: 5 + text.length },
    {
      ...base,
      source: 'parsed',
      artifactId: 'b'.repeat(64),
      fingerprint: 'a'.repeat(64),
      start: 5,
      end: 5 + text.length,
    },
    { ...base, source: 'abstract' },
    { ...base, source: 'fulltext', attachmentRef: attachment },
  ]
  expect(zoteroLocatePassageResultSchema.parse({ candidates })).toEqual({ candidates })
  for (const candidate of [
    { ...base, source: 'note', start: 4 },
    { ...base, source: 'fulltext', start: 4, end: 3 },
    { ...base, source: 'parsed', artifactId: 'b'.repeat(64), start: 4, end: 6 },
    { ...base, source: 'abstract', start: 4, end: 6 },
  ]) {
    expect(zoteroLocatePassageResultSchema.safeParse({ candidates: [candidate] }).success).toBe(
      false,
    )
  }
})
