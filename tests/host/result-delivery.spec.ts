import { serveExportText } from '../helpers/server/export.ts'
/** Result delivery through the real pipeline: inline versus persisted-file publication. */
import { AttachmentError } from '@deepseek-ai/dsh-attachment'
import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { estimateContent } from '@deepseek-ai/dsh-token-meter/estimate'
import { resolveConfig } from '../../src/config.ts'
import { registerParsedSearchTool } from '../../src/enrichment/search-parsed-tool.ts'
import { ResultDelivery } from '../../src/result-delivery.ts'
import { parseReceiptLine } from '../../src/result-receipt.ts'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.ts'
import { resultStorage } from '../helpers/result-storage.ts'
import { attachment, item, annotationRow } from '../helpers/server/objects.ts'
import { serveItemGraph } from '../helpers/server/serve.ts'
import { defineZoteroTool } from '../../src/define-tool.ts'
import { SCHOLARLY_TEXT_OUTPUT_DESCRIPTOR } from '../../src/scholarly/tools/common.ts'

let lane: HostLane | undefined
afterEach(async () => {
  await lane?.ctx.fiber.dispose()
  await lane?.teardown()
})

it('records scholarly detail as a private attachment without rewriting the tool transcript', async () => {
  lane = await setupHostLane()
  const storage = resultStorage(lane.ctx)
  const delivery = new ResultDelivery(lane.ctx, () => resolveConfig({}))
  const abstract = '长文本'.repeat(8000)
  const paper = { title: 'A paper', abstract }
  lane.ctx.tools.register(
    delivery.wrapScholarlyCard(
      defineZoteroTool({
        name: 'scholarly_get',
        description: 'Return one scholarly work',
        parameters: { id: { type: 'string', required: true } },
        output: SCHOLARLY_TEXT_OUTPUT_DESCRIPTOR,
        async execute() {
          return { text: 'Registry result', papers: [paper], cardFacts: { returned: 1 } }
        },
      }),
    ),
  )
  const result = await lane.runTool('scholarly_get', { id: '10.1234/example' })
  expect(result.isError).toBe(false)
  if (result.isError) throw new Error('scholarly result failed')
  expect(result.content).toEqual([{ type: 'text', text: 'Registry result' }])
  expect(result.value).toMatchObject({ papers: [paper] })
  expect(result.meta).toMatchObject({
    card: { version: 1, returned: 1 },
    cardFile: { name: 'scholarly_get-result.json' },
  })
  expect(result.meta).not.toHaveProperty('cardData')
  expect(storage.receipts.size).toBe(0)
  expect(storage.scholarlyCards.size).toBe(1)
  const [body] = storage.files.values()
  expect(JSON.parse(Buffer.from(body!).toString())).toMatchObject({ data: { papers: [paper] } })
})

it('keeps the parsed-search model result inline when only its full card needs a file', async () => {
  lane = await setupHostLane()
  const storage = resultStorage(lane.ctx)
  const delivery = new ResultDelivery(lane.ctx, () => resolveConfig({}))
  const generation = '11111111-1111-4111-8111-111111111111'
  const passages = Array.from({ length: 20 }, (_, index) => ({
    artifactId: index.toString(16).padStart(64, 'b'),
    sourceId: 'a'.repeat(64),
    generation,
    mode: 'free' as const,
    fingerprint: 'f'.repeat(64),
    start: index * 100,
    end: index * 100 + 80,
    text: `Passage ${index} ${'evidence '.repeat(7)}`,
    heading: `Heading ${index}`,
  }))
  registerParsedSearchTool(
    lane.ctx,
    async () => ({
      query: 'evidence',
      queryTerms: ['evidence'],
      passages,
      coverage: { status: 'complete', discovered: 20, searchable: 20, stale: 0, missing: 0 },
    }),
    (definition) => delivery.wrap(definition),
  )
  const result = await lane.runTool('zotero_search_parsed', {
    query: 'evidence',
    scope: { kind: 'artifacts', artifactIds: passages.map((row) => row.artifactId) },
  })
  expect(result.isError).toBe(false)
  if (result.isError) throw new Error('parsed search failed')
  expect((result.value as { passages: unknown }).passages).toEqual(passages)
  expect(result.content).toMatchObject([
    { type: 'text', text: expect.stringContaining('Artifact ') },
  ])
  expect(result.content.some((block) => block.type === 'file')).toBe(false)
  expect(result.meta).toMatchObject({
    card: { version: 1 },
    total: 20,
    delivery: 'inline',
    cardFile: expect.any(Object),
  })
  expect([...storage.scholarlyCards.values()]).toHaveLength(1)
})

it.each([1200, 3200])(
  'retains parsed evidence in the receipt and session metadata at %s bytes',
  async (maxInlineResultBytes) => {
    lane = await setupHostLane()
    const storage = resultStorage(lane.ctx)
    const delivery = new ResultDelivery(lane.ctx, () => resolveConfig({ maxInlineResultBytes }))
    const ids = Array.from({ length: 12 }, (_, i) => i.toString(16).padStart(64, 'b'))
    const text = 'evidence '.repeat(250)
    const passages = ids.map((artifactId) => ({
      artifactId,
      sourceId: 'a'.repeat(64),
      generation: '11111111-1111-4111-8111-111111111111',
      mode: 'free' as const,
      fingerprint: 'f'.repeat(64),
      start: 0,
      end: text.length,
      text,
      heading: 'Evidence',
    }))
    registerParsedSearchTool(
      lane.ctx,
      async () => ({
        query: 'evidence',
        queryTerms: ['evidence'],
        passages,
        coverage: {
          status: 'complete',
          discovered: ids.length,
          searchable: ids.length,
          stale: 0,
          missing: 0,
        },
      }),
      (definition) => delivery.wrap(definition),
    )
    const result = await lane.runTool('zotero_search_parsed', {
      query: 'evidence',
      scope: { kind: 'artifacts', artifactIds: ids },
    })
    expect(result.isError).toBe(false)
    expect(result.value).toMatchObject({ passages })
    expect(result.meta).toMatchObject({ evidenceRefs: ids, detailOmitted: true, delivery: 'file' })
    expect(result.meta).not.toHaveProperty('items')
    expect([...storage.receipts.values()]).toEqual([
      expect.objectContaining({
        facts: expect.objectContaining({ evidenceRefs: ids, detailOmitted: true }),
      }),
    ])
    expect(Buffer.byteLength(JSON.stringify(result.content))).toBeLessThanOrEqual(
      maxInlineResultBytes,
    )
    const [announcement, file] = result.content
    if (announcement?.type !== 'text' || file?.type !== 'file')
      throw new Error('missing file delivery')
    const bytes = storage.files.get(file.attachment.attachmentId)
    expect(JSON.parse(Buffer.from(bytes!).toString())).toMatchObject({ data: { passages } })
    const projected = parseReceiptLine(announcement.text)
    expect(projected).toMatchObject({
      file: file.attachment,
      facts: { detailOmitted: true, total: 12 },
    })
    if (maxInlineResultBytes === 3200) expect(projected).toHaveProperty('facts.evidenceRefs', ids)
    else expect(projected).not.toHaveProperty('facts.evidenceRefs')
  },
)

it('keeps a two-million-character annotation field complete in a single standard file', async () => {
  lane = await setupHostLane(
    {},
    {
      compose: async (ctx) => {
        resultStorage(ctx)
      },
    },
  )
  const text = '字'.repeat(2_000_000) + 'END'
  serveItemGraph(lane.mock, {
    parent: item(),
    children: [attachment()],
    annotations: [annotationRow({ data: { annotationText: text } })],
  })
  const result = await lane.runTool('zotero_get', {
    ref: 'zotero://user/0/item/ABCD1234',
    include: ['annotations'],
  })
  expect(result.isError).toBe(false)
  if (result.isError) throw new Error('get failed')
  expect(result.value).toMatchObject({ annotations: { items: [{ text }] } })
  expect(estimateContent(result.content)).toBeLessThanOrEqual(4000)
  expect(Buffer.byteLength(JSON.stringify(result.content))).toBeLessThanOrEqual(65536)
  expect(JSON.stringify(result.meta).length).toBeLessThan(10_000)
  const block = result.content.find((block) => block.type === 'file')!
  if (block.type !== 'file') throw new Error('missing standard file')
  const chunks = []
  for await (const chunk of lane.ctx.attachments.readFileStream(block.attachment))
    chunks.push(chunk)
  const document = JSON.parse(Buffer.concat(chunks).toString())
  expect(document.data.annotations.items[0].text).toBe(text)
  expect(document.data.annotations.completeness).toBe('complete')
})

it.each(['absent', 'disk', 'index'])('fails explicitly when persistence is %s', async (failure) => {
  lane = await setupHostLane(
    { maxInlineResultTokens: 1000 },
    {
      compose: async (ctx) => {
        if (failure === 'absent') return
        const storage = resultStorage(ctx)
        if (failure === 'disk') storage.save.mockRejectedValue(new Error('ENOSPC'))
        else storage.put.mockRejectedValue(new Error('index write failed'))
      },
    },
  )
  serveExportText(lane.mock, 'x'.repeat(20_000))
  const result = await lane.runTool('zotero_export', {
    refs: ['zotero://user/0/item/ABCD1234'],
    format: 'ris',
  })
  expect(result.isError).toBe(true)
  expect(JSON.stringify(result.content)).not.toContain('x'.repeat(100))
})

it('reports a stable domain refusal when the attachment backend cannot persist complete files', async () => {
  lane = await setupHostLane(
    { maxInlineResultTokens: 1000 },
    {
      compose: async (ctx) => {
        resultStorage(ctx).save.mockRejectedValue(
          new AttachmentError('file persistence unsupported', 'ATTACHMENT_FILES_UNSUPPORTED'),
        )
      },
    },
  )
  serveExportText(lane.mock, 'complete'.repeat(5000))
  const result = await lane.runTool('zotero_export', {
    refs: ['zotero://user/0/item/ABCD1234'],
    format: 'ris',
  })
  expect(result.isError).toBe(true)
  expect(JSON.stringify(result)).toContain('ZOTERO_OUTPUT_TOO_LARGE')
  expect(JSON.stringify(result.content)).toContain('file-capable attachment backend')
  expect(JSON.stringify(result)).not.toContain('complete'.repeat(100))
})

it('refuses a persisted result reference whose identity differs from the submitted file', async () => {
  let receipts: Map<string, unknown> | undefined
  lane = await setupHostLane(
    { maxInlineResultTokens: 1000 },
    {
      compose: async (ctx) => {
        const storage = resultStorage(ctx)
        receipts = storage.receipts
        storage.save.mockResolvedValue({
          attachmentId: 'sha256:wrong',
          name: 'result.json',
          bytes: 1,
        } as FileAttachmentRef)
      },
    },
  )
  serveExportText(lane.mock, 'complete'.repeat(5000))

  const result = await lane.runTool('zotero_export', {
    refs: ['zotero://user/0/item/ABCD1234'],
    format: 'ris',
  })

  expect(result.isError).toBe(true)
  expect(JSON.stringify(result)).toContain('ZOTERO_UNEXPECTED')
  expect(receipts?.size).toBe(0)
})

it('also applies the token budget to canonical values hidden by a short renderer', async () => {
  lane = await setupHostLane(
    { maxInlineResultTokens: 1000 },
    {
      compose: async (ctx) => {
        resultStorage(ctx)
      },
    },
  )
  serveItemGraph(lane.mock, { parent: item({ data: { extra: 'x'.repeat(20_000) } }) })
  const result = await lane.runTool('zotero_get', { ref: 'zotero://user/0/item/ABCD1234' })
  expect(result.isError).toBe(false)
  expect(result.content.some((block) => block.type === 'file')).toBe(true)
})

it('reopens the receipts domain when the storage facility is replaced', async () => {
  // A storageDomain replacement (its own fiber reloading) must be picked up
  // per call: the delivery caches the opened domain against the facility it
  // came from, so a swapped facility gets a fresh domain instead of a handle
  // to one that was closed with its fiber.
  const attachmentsStub = {
    saveFileStream: async (input: { data: AsyncIterable<Uint8Array>; name?: string }) => {
      const chunks: Uint8Array[] = []
      for await (const chunk of input.data) chunks.push(chunk)
      const bytes = Buffer.concat(chunks)
      const attachmentId = `sha256:${createHash('sha256').update(bytes).digest('hex')}`
      return {
        attachmentId,
        name: input.name ?? 'result.json',
        bytes: bytes.length,
      } as FileAttachmentRef
    },
    async *readFileStream(ref: FileAttachmentRef) {
      yield new Uint8Array(0)
    },
  }
  const facilities: Array<{ opened: ReturnType<typeof vi.fn>; receipts: Map<string, unknown> }> = []
  const makeFacility = () => {
    const receipts = new Map<string, unknown>()
    const opened = vi.fn(async () => ({
      table: () => ({
        get: (key: string) => receipts.get(key),
        put: async (key: string, value: unknown) => {
          receipts.set(key, value)
        },
        entries: () => receipts.entries(),
      }),
      close: async () => {},
    }))
    return { opened, receipts, facility: { open: opened } }
  }
  let disposeStorage: (() => Promise<void> | void) | undefined
  lane = await setupHostLane(
    { maxInlineResultTokens: 1000 },
    {
      compose: async (ctx) => {
        ctx.provide('attachments', attachmentsStub as never)
        const first = makeFacility()
        facilities.push(first)
        disposeStorage = ctx.provide('storageDomain', first.facility as never)
      },
    },
  )
  serveItemGraph(lane.mock, { parent: item({ data: { extra: 'x'.repeat(20_000) } }) })
  const first = await lane.runTool('zotero_get', { ref: 'zotero://user/0/item/ABCD1234' })
  expect(first.isError).toBe(false)
  expect(facilities[0]!.opened).toHaveBeenCalledTimes(1)

  // Replace the facility the way its own fiber would: dispose, then provide.
  await disposeStorage?.()
  const second = makeFacility()
  facilities.push(second)
  lane.ctx.provide('storageDomain', second.facility as never)

  const again = await lane.runTool('zotero_get', { ref: 'zotero://user/0/item/ABCD1234' })
  expect(again.isError).toBe(false)
  expect(facilities[0]!.opened).toHaveBeenCalledTimes(1)
  expect(facilities[1]!.opened).toHaveBeenCalledTimes(1)
  expect([...facilities[1]!.receipts.keys()].length).toBeGreaterThan(0)
})
