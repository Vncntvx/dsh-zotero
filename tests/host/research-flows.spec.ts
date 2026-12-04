import type { Agent } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import { describe, expect, it } from 'vitest'
import { setupHostLane } from '../helpers/lanes/host-lane.js'
import { composeResearchStorage } from '../helpers/research-storage.js'
import type { ResearchRow, ResearchSubmission } from '../../src/sources/research-model.js'

const row = (fields: ResearchRow['fields'], extra: Omit<ResearchRow, 'fields'> = {}) => ({
  fields,
  ...extra,
})
type Input = ResearchSubmission['inputs'][number]
type Output = Record<string, ResearchRow>

async function fixture(workflow: string) {
  const lane = await setupHostLane(
    {},
    {
      compose: async (ctx) =>
        composeResearchStorage(ctx, [
          { id: 'research-flow-workspace', sessionIds: ['research-flow'] },
        ]),
    },
  )
  const session = Session.create(SessionId('research-flow'))
  const agent = { id: session.header.id, session, ctx: lane.ctx } as Agent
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

const criterion = row(
  {
    criterion: 'controls',
    judgment: 'unclear',
    reason: 'Protocol unavailable',
  },
  { origin: 'user' },
)
const claim = row(
  {
    claimId: 'c1',
    claim: 'Yield under matched conditions',
    endpoint: 'yield',
    comparability: 'comparable',
    group: 'yield',
  },
  { origin: 'user' },
)
const chapter = row({ section: 'Discussion', claimIds: ['c1'] }, { origin: 'user' })
const verdict = row({
  subjectId: 'c1',
  verdict: 'unverified',
  reason: 'Underlying figures unavailable',
})

describe('registered composite research workflows', () => {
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

  it('settles the screened, appraised and audited systematic review', async () => {
    const flow = await fixture('zotero-systematic-review')
    try {
      expect(await flow.guide()).toMatchObject({ status: 'active' })
      const { screen, values } = await flow.screening()
      const appraisal = await flow.save('appraise', 'CriticalAppraisal', { one: criterion }, [
        screen,
      ])
      const compared = await flow.save('compare', 'ClaimEvidenceMap', { one: claim }, [
        values,
        appraisal,
      ])
      const written = await flow.save('write', 'ManuscriptDraft', { section: chapter }, [compared])
      await flow.save('audit', 'AuditReport', { one: verdict }, [written])
      expect(await flow.guide()).toMatchObject({ status: 'complete' })
      expect(flow.lane.mock.requests).toEqual([])
    } finally {
      await flow.lane.teardown()
    }
  })

  it('reuses anchored reading and consumes the available contradiction in a proposal', async () => {
    const flow = await fixture('zotero-research-proposal')
    try {
      const reading = await flow.save('read', 'ClaimEvidenceMap', { one: claim })
      await flow.save('landscape', 'SearchManifest', {}, [], {
        status: 'skipped',
        gaps: ['User supplied the anchors'],
      })
      const contrastClaim = row({ ...claim.fields, conflictStatus: 'apparent' }, { origin: 'user' })
      const contrast = await flow.save('contrast', 'ClaimEvidenceMap', { one: contrastClaim }, [
        reading,
      ])
      const gap = row(
        {
          scope: 'Matched design',
          prediction: 'Y rises',
          alternative: 'The difference follows sample selection',
          falsifier: 'Y does not rise',
          verificationDesign: 'Randomize the exposure and measure Y under matched conditions',
        },
        { origin: 'user' },
      )
      expect(
        await flow.put('hypothesize', 'ResearchGapMap', { one: gap }, [reading]),
      ).toMatchObject({
        error: expect.stringContaining('contrast'),
      })
      expect(
        await flow.put(
          'hypothesize',
          'ResearchGapMap',
          {
            one: row(
              {
                scope: 'Matched design',
                prediction: 'Y rises',
                alternative: 'The difference follows sample selection',
                falsifier: 'Y does not rise',
              },
              { origin: 'user' },
            ),
          },
          [reading, contrast],
        ),
      ).toMatchObject({ error: expect.stringContaining('verificationDesign') })
      await flow.save('hypothesize', 'ResearchGapMap', { one: gap }, [reading, contrast])
      expect(await flow.guide()).toMatchObject({ status: 'complete' })
    } finally {
      await flow.lane.teardown()
    }
  })

  it('keeps manuscript sections and their audit tied to the current claim map', async () => {
    const flow = await fixture('zotero-manuscript-writing')
    try {
      const claims = await flow.save('claims', 'ClaimEvidenceMap', { one: claim })
      expect(
        await flow.put(
          'draft',
          'ManuscriptDraft',
          { section: row({ section: 'Discussion', claimIds: ['ghost'] }, { origin: 'user' }) },
          [claims],
        ),
      ).toMatchObject({
        error: expect.stringContaining('input map'),
      })
      const draft = await flow.save('draft', 'ManuscriptDraft', { section: chapter }, [claims])
      expect(
        await flow.put(
          'audit',
          'AuditReport',
          { one: row({ ...verdict.fields, verdict: 'supported' }) },
          [draft],
        ),
      ).toMatchObject({
        error: expect.stringContaining('observed evidence'),
      })
      await flow.save('audit', 'AuditReport', { one: verdict }, [draft])
      expect(await flow.guide()).toMatchObject({ status: 'complete' })
    } finally {
      await flow.lane.teardown()
    }
  })

  it('resumes a peer-review response after missing user input and reconciles issue IDs', async () => {
    const flow = await fixture('zotero-peer-review')
    try {
      const paused = await flow.save('appraise', 'CriticalAppraisal', {}, [], {
        status: 'waiting-user',
        gaps: ['Provide the methods.'],
      })
      expect(await flow.guide()).toMatchObject({ status: 'waiting-user' })
      const appraisal = await flow.save('appraise', 'CriticalAppraisal', { one: criterion }, [], {
        parents: [paused.revision],
      })
      expect(
        await flow.put(
          'response',
          'ManuscriptDraft',
          { one: row({ issueId: 'R2' }, { text: 'Addressed', origin: 'user' }) },
          [appraisal],
        ),
      ).toMatchObject({
        error: expect.stringContaining('current issue ID'),
      })
      await flow.save(
        'response',
        'ManuscriptDraft',
        {
          one: row(
            { issueId: 'R1' },
            { text: 'Propose clarifying the sampling method.', origin: 'user' },
          ),
        },
        [appraisal],
      )
      expect(await flow.guide()).toMatchObject({ status: 'complete' })
    } finally {
      await flow.lane.teardown()
    }
  })

  it('separates incomparable endpoints and retains cross-study partial results', async () => {
    const flow = await fixture('zotero-cross-study-analysis')
    try {
      const { screen, values } = await flow.screening()
      const blocked = await flow.save('methods', 'MethodProtocol', {}, [screen], {
        status: 'blocked',
        gaps: ['Settings missing'],
      })
      expect(await flow.guide()).toMatchObject({ status: 'blocked' })
      const methods = await flow.save(
        'methods',
        'MethodProtocol',
        { one: row({ procedure: 'Published sequence', order: 1 }, { origin: 'user' }) },
        [screen],
        { parents: [blocked.revision], status: 'partial', gaps: ['Settings missing'] },
      )
      const compare = (extra: ResearchRow) => ({ one: claim, two: extra })
      const incompatible = row(
        { ...claim.fields, claimId: 'c2', endpoint: 'survival' },
        { origin: 'user' },
      )
      expect(
        await flow.put('compare', 'ClaimEvidenceMap', compare(incompatible), [values, methods], {
          gaps: ['Settings missing'],
        }),
      ).toMatchObject({
        error: expect.stringContaining('cannot mix endpoints'),
      })
      await flow.save(
        'compare',
        'ClaimEvidenceMap',
        compare(
          row(
            {
              ...incompatible.fields,
              comparability: 'separate',
              limitations: 'Different endpoint',
            },
            { origin: 'user' },
          ),
        ),
        [values, methods],
        { status: 'partial', gaps: ['Settings missing'] },
      )
      expect(await flow.guide()).toMatchObject({ status: 'partial' })
    } finally {
      await flow.lane.teardown()
    }
  })
})
