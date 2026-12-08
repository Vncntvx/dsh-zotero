/**
 * Tool-boundary argument errors use the harness vocabulary.
 *
 * A schema cannot express every refusal a tool body makes — an empty list, an
 * identifier the tool cannot resolve, a section the fetched paper does not
 * contain. Those are argument corrections, not Zotero domain failures, so they
 * must surface as `ToolArgsError` / `INVALID_ARGS` at the tool boundary while
 * the shared domain rules keep `ZOTERO_INVALID_ARGUMENT` behind the wire.
 * @module tests/tools/tool-args-errors
 */

import { afterEach, describe, expect, it } from 'vitest'
import { setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'
import { createMockHost, createMockHttp, EXEC_CONTEXT } from '../helpers/scholarly-runtime.js'
import { createScholarlySearchTool } from '../../src/scholarly/tools/search.js'
import { createScholarlyGetTool } from '../../src/scholarly/tools/get.js'
import { createScholarlyCitationsTool } from '../../src/scholarly/tools/citations.js'
import { createScholarlyCiteTool } from '../../src/scholarly/tools/cite.js'
import { createScholarlyReadTool } from '../../src/scholarly/tools/read.js'
import { createScholarlyVerifyTool } from '../../src/scholarly/tools/verify.js'

const host = createMockHost(createMockHttp(() => new Response('{}', { status: 404 })))
const lanes: HostLane[] = []

afterEach(async () => {
  for (const lane of lanes.splice(0)) await lane.teardown()
})

function expectArgsError(run: () => Promise<unknown>) {
  return expect(run()).rejects.toMatchObject({
    name: 'ToolArgsError',
    code: 'INVALID_ARGS',
  })
}

function writeLane(): Promise<HostLane> {
  return setupHostLane({ writeEnabled: true })
}

describe('scholarly tool argument refusals', () => {
  it('rejects an empty query as INVALID_ARGS', async () => {
    await expectArgsError(() =>
      createScholarlySearchTool(host).execute({ query: '   ' }, EXEC_CONTEXT as never),
    )
  })

  it('rejects an empty get id as INVALID_ARGS', async () => {
    await expectArgsError(() =>
      createScholarlyGetTool(host).execute({ id: '   ' }, EXEC_CONTEXT as never),
    )
  })

  it('rejects an unparseable citations id as INVALID_ARGS', async () => {
    await expectArgsError(() =>
      createScholarlyCitationsTool(host).execute({ id: 'not-an-id' }, EXEC_CONTEXT as never),
    )
  })

  it('rejects empty cite ids as INVALID_ARGS', async () => {
    await expectArgsError(() =>
      createScholarlyCiteTool(host).execute({ ids: [], format: 'bibtex' }, EXEC_CONTEXT as never),
    )
  })

  it('rejects an empty read id as INVALID_ARGS', async () => {
    await expectArgsError(() =>
      createScholarlyReadTool(host).execute({ id: '   ' }, EXEC_CONTEXT as never),
    )
  })

  it('rejects empty verify references as INVALID_ARGS', async () => {
    await expectArgsError(() =>
      createScholarlyVerifyTool(host).execute({ references: [] }, EXEC_CONTEXT as never),
    )
  })
})

describe('write tool argument refusals', () => {
  it('rejects empty saved-search conditions as INVALID_ARGS', async () => {
    const lane = await writeLane()
    lanes.push(lane)
    const result = await lane.runTool('zotero_create_saved_search', {
      name: 'Recent',
      conditions: [],
    })
    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect(result.error.info).toMatchObject({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
  })

  it('rejects an empty batch as INVALID_ARGS', async () => {
    const lane = await writeLane()
    lanes.push(lane)
    const result = await lane.runTool('zotero_batch_items', {})
    expect(result.isError).toBe(true)
    if (!result.isError) throw new Error('unreachable')
    expect(result.error.info).toMatchObject({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
  })
})
