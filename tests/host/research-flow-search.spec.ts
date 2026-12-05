import { describe, expect, it } from 'vitest'
import { fixture, row } from './support/research-flows.js'

describe('research search manifest behavior', () => {
  it('records an observed failed search without inventing a candidate or a successful query', async () => {
    const flow = await fixture('zotero-manuscript-writing')
    try {
      const failed = await flow.invoke('zotero_search', { query: 'measured population', limit: 0 })
      expect(failed.result.isError).toBe(true)
      const attempt = row(
        {
          query: 'measured population',
          callId: failed.callId,
          database: 'local Zotero',
          coverage: 'failed',
        },
        { origin: 'system-observation' },
      )
      expect(
        await flow.put('search', 'SearchManifest', {
          one: row({ ...attempt.fields, returned: 20 }, { origin: 'system-observation' }),
        }),
      ).toMatchObject({ error: expect.stringContaining('observed search attempt') })
      expect(
        await flow.put('search', 'SearchManifest', {
          one: row(
            { ...attempt.fields, query: 'invented query' },
            { origin: 'system-observation' },
          ),
        }),
      ).toMatchObject({ error: expect.stringContaining('observed search attempt') })
      await flow.save('search', 'SearchManifest', { one: attempt }, [], {
        status: 'partial',
        gaps: ['Local search rejected the request'],
      })
      expect(await flow.guide()).toMatchObject({ status: 'partial' })
    } finally {
      await flow.lane.teardown()
    }
  })
})
