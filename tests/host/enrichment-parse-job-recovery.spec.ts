import { JobId } from '@deepseek-ai/dsh-jobs'
import { SessionId } from '@deepseek-ai/dsh-session'
import { afterEach, describe, expect, it } from 'vitest'
import { parseDigest } from '../../src/enrichment/parse-target.js'
import { deferred } from '../helpers/sync.js'
import {
  parseJobsFixture,
  parsedResult,
  parseRequest,
  parseSignal,
  type ParseJobsFixture,
} from './support/enrichment-parse-jobs.js'

let fixture: ParseJobsFixture | undefined

afterEach(async () => {
  await fixture?.dispose()
  fixture = undefined
})

describe('parse receipt recovery', () => {
  it('recovers a committed artifact as completed when its completion receipt was not persisted', async () => {
    const gate = deferred<void>()
    const executeEntered = deferred<void>()
    let executeCalls = 0
    fixture = await parseJobsFixture({
      execute: async (execution) => {
        executeCalls++
        executeEntered.resolve()
        await gate.promise
        return parsedResult(execution)
      },
      recover: async () => ({
        artifactId: parseDigest('committed artifact'),
        fingerprint: parseDigest('committed bytes'),
        format: 'markdown',
        characterCount: 15,
        preview: '# recovered',
        cached: false,
      }),
    })
    const request = parseRequest()
    const started = await fixture.helper.startDocumentParse(request, parseSignal())
    await executeEntered.promise

    const remounted = fixture.remount()
    const replay = await remounted.startDocumentParse(request, parseSignal())
    expect(replay).toMatchObject({
      status: 'completed',
      jobId: started.jobId,
      receipt: {
        operationId: request.operationId,
        artifactId: parseDigest('committed artifact'),
        preview: '# recovered',
      },
    })
    expect(executeCalls).toBe(1)
    expect(
      await remounted.documentParseReceipt(
        { sessionId: request.sessionId, operationId: request.operationId },
        parseSignal(),
      ),
    ).toMatchObject({ kind: 'completed', receipt: { preview: '# recovered' } })

    gate.resolve()
    expect(
      await fixture.ctx.jobs.wait(JobId(started.jobId), 5000, SessionId(request.sessionId)),
    ).toMatchObject({ status: 'completed' })
  })
})
