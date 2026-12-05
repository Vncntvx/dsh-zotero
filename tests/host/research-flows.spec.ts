import { describe, expect, it } from 'vitest'
import type { ResearchRow } from '../../src/sources/research-model.js'
import { fixture, row } from './support/research-flows.js'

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
