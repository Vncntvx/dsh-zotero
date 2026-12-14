/** Parse uploads release source buffers before the long polling phase begins. */
import { describe, expect, it } from 'vitest'
import { ParseFlight, parseOnce } from '../../src/enrichment/parse-once.ts'
import { ParsedArtifactStore } from '../../src/enrichment/artifact-store.ts'
import { clientOf } from './support/mineru-transport.ts'
import { memoryFiles } from './support/enrichment-parse-domain.ts'

describe('parse document byte ownership', () => {
  it('releases the owned buffer after upload and before polling', async () => {
    let released = false
    const input = {
      identity: 'https://example.org/paper.pdf',
      generation: '7e8148b0-924e-4d05-9c87-1d56792df325',
      bytes: new TextEncoder().encode('%PDF-1.7 synthetic input'),
      releaseSourceBytes: () => {
        released = true
      },
      mode: 'free' as const,
    }
    const { client } = clientOf(async (url, init) => {
      if (init?.method === 'POST') {
        expect(released).toBe(false)
        return new Response(
          JSON.stringify({
            code: 0,
            data: { task_id: 'task-1', file_url: 'https://oss.example/u' },
          }),
        )
      }
      if (init?.method === 'PUT') {
        expect(released).toBe(false)
        return new Response(null)
      }
      if (url.includes('task-1')) {
        expect(released).toBe(true)
        expect(input.bytes).toBeUndefined()
        return new Response(
          JSON.stringify({
            code: 0,
            data: { task_id: 'task-1', state: 'done', markdown_url: 'https://cdn.example/full.md' },
          }),
        )
      }
      return new Response('# Parsed')
    })
    const store = new ParsedArtifactStore('/parsed', memoryFiles().deps)

    const result = await parseOnce(input, {
      client,
      store,
      flight: new ParseFlight(),
      timing: { pollIntervalMs: 0, maxPolls: 1 },
    })

    expect(result.artifact.markdown).toBe('# Parsed')
    expect(released).toBe(true)
  })
})
