import { JobId } from '@deepseek-ai/dsh-jobs'
import { expect, it } from 'vitest'
import {
  zoteroDocumentParseReceiptResultSchema,
  zoteroParseReceiptStateSchema,
} from '../../src/wire-schemas.js'
import { OWNER, RESULT, endpointFixture } from './support/enrichment-parse-endpoints.js'

it('returns the live phase without persisting it or resubmitting the parse', async () => {
  const fixture = await endpointFixture({ holdResult: true })
  try {
    fixture.grant()
    const started = await fixture.start(undefined, fixture.guest)
    await fixture.http.activity.when(() => fixture.http.calls.some(({ url }) => url === RESULT))
    const pending = { kind: 'pending', generation: started.generation, jobId: started.jobId }
    const phased = { ...pending, phase: 'downloading' }
    expect(
      zoteroDocumentParseReceiptResultSchema.parse(await fixture.receipt(fixture.guest)),
    ).toEqual(phased)
    expect(zoteroParseReceiptStateSchema.parse(pending)).toEqual(pending)
    expect(zoteroParseReceiptStateSchema.safeParse(phased).success).toBe(false)
    expect(
      zoteroDocumentParseReceiptResultSchema.safeParse({ ...pending, phase: 'invalid' }).success,
    ).toBe(false)
    expect(fixture.ctx.jobs.get(JobId(started.jobId), OWNER).progress).toBe(
      'Downloading parse results',
    )
    await expect(fixture.receipt(fixture.guest)).resolves.toEqual(phased)
    expect(fixture.http.calls.filter(({ init }) => init.method === 'POST')).toHaveLength(1)
    fixture.http.releaseResult()
    await fixture.ctx.jobs.wait(JobId(started.jobId), 5000, OWNER)
    const terminal = await fixture.receipt(fixture.guest)
    expect(terminal).toMatchObject({ kind: 'completed' })
    expect(terminal).not.toHaveProperty('phase')
    expect(
      zoteroDocumentParseReceiptResultSchema.safeParse({ ...terminal, phase: 'writing' }).success,
    ).toBe(false)
  } finally {
    fixture.http.releaseResult()
    await fixture.dispose()
  }
})
