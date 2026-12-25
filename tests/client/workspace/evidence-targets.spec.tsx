// @vitest-environment jsdom
/** Passage jumps target the fulltext attachment and its matching source kind. */
import { describe, expect, it } from 'vitest'
import { passagePdfTarget } from '../../../src/client/components/workspace/SourceEvidence.tsx'
import { passageOf, sourceOf } from '../helpers/source-fixtures.ts'

const item = sourceOf()
const artifact = {
  parser: 'mineru' as const,
  mode: 'free' as const,
  artifactId: 'a'.repeat(64),
  fingerprint: 'f'.repeat(64),
  sourceId: 'source-1',
  generation: 'generation-1',
}

describe('passagePdfTarget', () => {
  it('marks an artifact passage as MinerU evidence with its content fingerprint', () => {
    const target = passagePdfTarget(
      passageOf({ source: 'fulltext', text: 'Quoted passage.', artifact }),
      item,
    )
    expect(target.evidence).toMatchObject({
      quote: 'Quoted passage.',
      sourceType: 'mineru',
      contentFingerprint: `sha256:${'f'.repeat(64)}`,
    })
  })

  it('falls back to a search source type when an unclassified passage has no match kind', () => {
    const target = passagePdfTarget(
      passageOf({ source: 'fulltext', text: 'Quoted passage.' }),
      item,
    )
    expect(target.evidence).toMatchObject({
      quote: 'Quoted passage.',
      sourceType: 'search',
    })
  })
})
