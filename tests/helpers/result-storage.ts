/** External immutable-file and durable-index boundaries for delivery composition tests. */
import type { Context } from '@deepseek-ai/cordis'
import { createHash } from 'node:crypto'
import { vi } from 'vitest'
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment'

export function resultStorage(ctx: Context, beforeOpen?: () => Promise<void>) {
  const files = new Map<string, Uint8Array>()
  const receipts = new Map<string, unknown>()
  const scholarlyCards = new Map<string, unknown>()
  const put = vi.fn(async (key: string, value: unknown) => {
    receipts.set(key, value)
  })
  const close = vi.fn(async () => {})
  const save = vi.fn(
    async (input: { data: AsyncIterable<Uint8Array>; name?: string; signal?: AbortSignal }) => {
      const chunks: Uint8Array[] = []
      for await (const chunk of input.data) {
        input.signal?.throwIfAborted()
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      const attachmentId = `sha256:${createHash('sha256').update(bytes).digest('hex')}`
      files.set(attachmentId, bytes)
      return {
        attachmentId,
        name: input.name ?? 'result.json',
        bytes: bytes.length,
      } as FileAttachmentRef
    },
  )
  ctx.provide('attachments', {
    saveFileStream: save,
    async *readFileStream(ref: FileAttachmentRef, signal?: AbortSignal) {
      const bytes = files.get(ref.attachmentId)
      if (
        !bytes ||
        bytes.length !== ref.bytes ||
        `sha256:${createHash('sha256').update(bytes).digest('hex')}` !== ref.attachmentId
      )
        throw new Error('Corrupt result file')
      signal?.throwIfAborted()
      yield bytes
    },
  } as never) // Only external service operations consumed by production are substituted.
  ctx.provide('storageDomain', {
    open: vi.fn(async () => {
      await beforeOpen?.()
      return {
        table: (name: string) => {
          const records = name === 'scholarly_cards' ? scholarlyCards : receipts
          return {
            get: (key: string) => records.get(key),
            put:
              name === 'scholarly_cards'
                ? async (key: string, value: unknown) => {
                    records.set(key, value)
                  }
                : put,
            deleteMany: async (keys: readonly string[]) => {
              let deleted = 0
              for (const key of keys) if (records.delete(key)) deleted += 1
              return deleted
            },
            entries: () => records.entries(),
          }
        },
        close,
      }
    }),
  } as never)
  return { files, receipts, scholarlyCards, put, save, close }
}
