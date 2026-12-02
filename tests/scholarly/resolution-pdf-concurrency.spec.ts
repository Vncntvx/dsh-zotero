import { expect, it, vi } from 'vitest'
import { resolveScholarlyFullText } from '../../src/scholarly/fulltext/resolve.js'
import { createScholarlyHttp } from '../../src/scholarly/transport/http.js'
import { HostPacer } from '../../src/scholarly/transport/pacing.js'
import { stubPublicAccess } from '../helpers/scholarly-runtime.js'
import { deferred } from '../helpers/sync.js'
import { readablePdf } from './support/readable-pdf.ts'

const json = (body: unknown) => Response.json(body)
const pdf = () => new Response(readablePdf(), { headers: { 'content-type': 'application/pdf' } })

it('runs two PDF origins concurrently and cancels the losing response body', async () => {
  const first = 'https://repo.example.org/slow.pdf'
  const sameOrigin = 'https://repo.example.org/another.pdf'
  const winner = 'https://archive.example.org/winner.pdf'
  const reading = deferred<void>()
  const cancelled = vi.fn()
  const downloads: string[] = []
  const http = createScholarlyHttp({
    publicAccess: stubPublicAccess,
    pacer: new HostPacer({}),
    fetchImpl: async (url) => {
      const href = String(url)
      if (href.includes('webservices/rest/search'))
        return json({
          resultList: {
            result: [
              {
                id: '1',
                source: 'MED',
                fullTextUrlList: {
                  fullTextUrl: [{ documentStyle: 'pdf', availabilityCode: 'OA', url: first }],
                },
              },
            ],
          },
        })
      if (href.includes('api.openalex.org'))
        return json({
          id: 'https://openalex.org/W1',
          display_name: 'Copy',
          best_oa_location: { pdf_url: sameOrigin },
        })
      if (href.includes('api.unpaywall.org'))
        return json({ best_oa_location: { url_for_pdf: winner } })
      downloads.push(href)
      if (href === first) {
        return new Response(
          new ReadableStream<Uint8Array>({
            pull() {
              reading.resolve()
            },
            cancel: cancelled,
          }),
        )
      }
      expect(href).toBe(winner)
      await reading.promise
      return pdf()
    },
  })
  try {
    const record = await resolveScholarlyFullText(
      { kind: 'doi', id: '10.1234/pdf-race' },
      { http, keys: { email: 'reader@example.org' }, signal: AbortSignal.timeout(2_000) },
    )
    expect(record).toMatchObject({ sourceIdentity: winner, provider: 'pdf-extract' })
    expect(downloads).toEqual([first, winner])
    expect(cancelled).toHaveBeenCalledTimes(1)
  } finally {
    await http.dispose()
  }
})
