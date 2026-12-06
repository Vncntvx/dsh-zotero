import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUnpublishedSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { SessionId } from '@deepseek-ai/dsh-session'
import { expect } from 'vitest'
import { setupHostLane } from '../../helpers/lanes/host-lane.js'
import { composeResearchStorage } from '../../helpers/research-storage.js'
import type { ResearchRow, ResearchSubmission } from '../../../src/sources/research-model.js'

export const row = (fields: ResearchRow['fields'], extra: Omit<ResearchRow, 'fields'> = {}) => ({
  fields,
  ...extra,
})
type Input = ResearchSubmission['inputs'][number]
type Output = Record<string, ResearchRow>

export async function fixture(workflow: string) {
  const lane = await setupHostLane(
    {},
    {
      sessions: 'memory',
      compose: async (ctx) =>
        composeResearchStorage(ctx, [
          { id: 'research-flow-workspace', sessionIds: ['research-flow'] },
        ]),
    },
  )
  const session = await createUnpublishedSession(lane.ctx, { id: SessionId('research-flow') })
  const agent = { id: session.header.id, session, ctx: lane.ctx } as unknown as Agent
  let callId = 0
  session.append('turn/start', { turn: 1 })
  session.append('step/start', { turn: 1, step: 1 })

  const invoke = async (name: string, arguments_: object) => {
    const { results } = await lane.ctx.tools.execute({
      agent,
      signal: AbortSignal.timeout(2000),
      log: { turn: 1, step: 1 },
      calls: [
        {
          type: 'tool-call',
          id: ToolCallId(`flow-${++callId}`),
          name,
          arguments: JSON.stringify(arguments_),
        },
      ],
    })
    return results[0]!
  }
  const call = async (arguments_: object) => {
    const { result } = await invoke('zotero_research', arguments_)
    return result.isError
      ? { error: result.error?.message ?? JSON.stringify(result.content) }
      : (result.value as { result: { revision: string; status?: string } }).result
  }
  const write = (value: Partial<ResearchSubmission>, output: Output) =>
    call({
      action: 'record',
      parents: [],
      inputs: [],
      status: 'complete',
      gaps: [],
      ...value,
      changes: Object.entries(output).map(([rowId, row]) => ({ op: 'upsert', rowId, row })),
    })
  const protocol = await write(
    { artifactId: 'scope', kind: 'ResearchQuestion', stage: 'protocol' },
    {
      protocol: row({
        workflow,
        question: 'What changed under matched conditions?',
        scope: 'User-specified corpus',
        eligibility: 'Matched conditions and a reported result',
        extractionFields: ['n'],
      }),
      reviewer: row({ issueId: 'R1' }),
    },
  )
  if ('error' in protocol) {
    await lane.teardown()
    throw new Error(protocol.error)
  }
  const protocolInput = { artifactId: 'scope', revision: protocol.revision }
  const put = (
    stage: string,
    kind: ResearchSubmission['kind'],
    output: Output,
    inputs: Input[] = [],
    overrides: Partial<ResearchSubmission> = {},
  ) =>
    write(
      {
        artifactId: stage,
        stage: `scope/${stage}`,
        kind,
        inputs: [protocolInput, ...inputs],
        ...overrides,
      },
      output,
    )
  const save = async (...args: Parameters<typeof put>) => {
    const outcome = await put(...args)
    if ('error' in outcome) throw new Error(outcome.error)
    return { artifactId: args[4]?.artifactId ?? args[0], revision: outcome.revision }
  }
  const guide = () => call({ action: 'guide', sop: workflow, protocol: 'scope' })
  const screening = async () => {
    const papers = await save('candidates', 'LiteratureSet', {
      A: row({ ref: '10.1000/a', reason: 'User-supplied corpus' }, { origin: 'user' }),
      B: row({ ref: '10.1000/b', reason: 'User-supplied corpus' }, { origin: 'user' }),
      C: row({ ref: '10.1000/c', reason: 'User-supplied corpus' }, { origin: 'user' }),
    })
    const decision = (inputId: string, decision: string, extra: ResearchRow['fields'] = {}) =>
      row(
        {
          inputId,
          decision,
          reason: 'Examined against scope',
          ruleRevision: protocol.revision,
          ...extra,
        },
        { origin: 'user' },
      )
    const decisions = {
      A: decision('A', 'include'),
      B: decision('B', 'duplicate', { duplicateOf: 'A' }),
      C: decision('C', 'include'),
    }
    expect(await put('screen', 'LiteratureSet', { A: decisions.A }, [papers])).toMatchObject({
      error: expect.stringContaining('missing candidate B'),
    })
    expect(
      await put('screen', 'LiteratureSet', decisions, [{ ...papers, rowIds: ['A'] }]),
    ).toMatchObject({
      error: expect.stringContaining('whole candidate set'),
    })
    expect(
      await put(
        'screen',
        'LiteratureSet',
        { ...decisions, B: decision('B', 'duplicate', { duplicateOf: 'B' }) },
        [papers],
      ),
    ).toMatchObject({
      error: expect.stringContaining('canonical candidate'),
    })
    const screen = await save('screen', 'LiteratureSet', decisions, [papers])
    const n = row(
      { inputId: 'A', field: 'n', availability: 'reported', value: 20 },
      { origin: 'user' },
    )
    expect(await put('extract', 'ExtractionTable', { A: n }, [screen])).toMatchObject({
      error: expect.stringContaining('Missing output'),
    })
    const values = await save(
      'extract',
      'ExtractionTable',
      {
        A: n,
        C: row(
          { inputId: 'C', field: 'n', availability: 'unavailable', value: null },
          { origin: 'user' },
        ),
      },
      [screen],
    )
    return { screen, values }
  }
  return { lane, put, save, guide, screening, invoke }
}
