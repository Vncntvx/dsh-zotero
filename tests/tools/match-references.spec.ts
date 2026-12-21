import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { expectValue, setupHostLane, type HostLane } from '../helpers/lanes/host-lane.js'
import { searchHit } from '../helpers/server/objects.js'
import { MATCH_REFERENCES_MAX } from '../../src/local/match-references-domain.js'

let lane: HostLane

beforeEach(async () => {
  lane = await setupHostLane()
})

afterEach(async () => {
  await lane.teardown()
})

describe('zotero_match_references', () => {
  it.each([
    {
      selected: {
        ref: 'zotero://user/0/item/ABCD1234',
        title: 'Paper',
        matchMethod: 'doi',
        confidence: 'unproven',
      },
    },
    { selected: { title: 'Paper', matchMethod: 'doi', confidence: 'high' } },
    {
      candidates: [
        {
          ref: 'zotero://user/0/item/ABCD1234',
          title: 'Paper',
          matchMethod: 'guessed',
          confidence: 'high',
        },
      ],
    },
    { fieldDiff: { year: { zotero: 2024 } } },
  ])('rejects malformed matching evidence before rendering it as a match', async (invalid) => {
    const producer = vi.spyOn(lane.ctx.zotero, 'matchReferences').mockResolvedValueOnce({
      items: [{ inputId: 'reference', status: 'matched', ...invalid }],
    } as never) // Deliberately malformed external producer at the output-contract boundary.
    const result = await lane.runTool('zotero_match_references', {
      references: [{ inputId: 'reference', title: 'Paper' }],
    })
    expect(producer).toHaveBeenCalledOnce()
    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('returned invalid output')
  })
  it('matches DOI against the local metadata listing and returns its stable ref and citekey', async () => {
    lane.mock.route('GET', /^\/api\/users\/0\/items(\/top)?$/, (req, res, helpers, search) => {
      const query = search.get('q')
      const unfiltered = query === null || query === ''
      const doiProbe = query === '10.1000/example'
      helpers.json(
        doiProbe || unfiltered
          ? [
              searchHit({
                data: {
                  itemType: 'journalArticle',
                  title: 'A Paper',
                  DOI: '10.1000/example',
                  citationKey: 'doe2024',
                  creators: [{ creatorType: 'author', firstName: 'Jane', lastName: 'Doe' }],
                },
              }),
            ]
          : [],
        { 'Total-Results': doiProbe || unfiltered ? '1' : '0' },
      )
    })
    const result = expectValue(
      await lane.runTool('zotero_match_references', {
        references: [
          {
            inputId: 'ref-1',
            bibKey: 'doe2024',
            doi: '10.1000/example',
            title: 'A Paper',
            authors: ['Jane Doe'],
            year: 2024,
          },
        ],
      }),
      'zotero_match_references',
    )
    expect((result.value as { items: unknown[] }).items).toMatchObject([
      {
        inputId: 'ref-1',
        status: 'matched',
        selected: {
          ref: 'zotero://user/0/item/ABCD1234',
          citationKey: 'doe2024',
          citationKeySource: 'native',
          matchMethod: 'doi',
          confidence: 'high',
        },
      },
    ])
    expect(lane.mock.requests).toHaveLength(1)
    expect(lane.mock.requests[0]!.search.get('q')).toBeNull()
  })

  it('returns competing title candidates as ambiguous for explicit review', async () => {
    lane.mock.route('GET', /^\/api\/users\/0\/items(\/top)?$/, (req, res, helpers) =>
      helpers.json(
        [
          searchHit({
            key: 'ABCD1234',
            data: {
              itemType: 'journalArticle',
              title: 'A Paper',
              creators: [{ creatorType: 'author', firstName: 'Jane', lastName: 'Doe' }],
            },
          }),
          searchHit({
            key: 'BBBB2222',
            data: {
              itemType: 'journalArticle',
              title: 'A Paper',
              creators: [{ creatorType: 'author', firstName: 'Jane', lastName: 'Doe' }],
            },
          }),
        ],
        { 'Total-Results': '2' },
      ),
    )
    const result = expectValue(
      await lane.runTool('zotero_match_references', {
        references: [{ inputId: 'ambiguous', title: 'A Paper', authors: ['Jane Doe'], year: 2024 }],
      }),
      'zotero_match_references',
    )
    expect((result.value as { items: unknown[] }).items).toMatchObject([
      {
        status: 'ambiguous',
        candidates: [
          { ref: 'zotero://user/0/item/ABCD1234' },
          { ref: 'zotero://user/0/item/BBBB2222' },
        ],
      },
    ])
    const text = result.content
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('\n')
    expect(text).toContain('zotero://user/0/item/ABCD1234')
    expect(text).toContain('zotero://user/0/item/BBBB2222')
  })

  it('keeps the model-visible limit and the upper bound on the domain constant', async () => {
    const tool = lane.tool('zotero_match_references')
    expect(tool).toBeDefined()
    expect(JSON.stringify(tool?.parameters)).toContain(`Maximum ${MATCH_REFERENCES_MAX}.`)
    expect(tool?.description).toContain(`up to ${MATCH_REFERENCES_MAX}`)

    lane.mock.route('GET', /^\/api\/users\/0\/items(\/top)?$/, (_req, _res, helpers) =>
      helpers.json([], { 'Total-Results': '0' }),
    )
    const atLimit = Array.from({ length: MATCH_REFERENCES_MAX }, (_, index) => ({
      inputId: `r-${index}`,
      doi: `10.1000/${index}`,
    }))
    expect((await lane.runTool('zotero_match_references', { references: atLimit })).isError).toBe(
      false,
    )

    const overLimit = await lane.runTool('zotero_match_references', {
      references: [...atLimit, { inputId: 'over', doi: '10.1000/over' }],
    })
    expect(overLimit.isError).toBe(true)
    if (!overLimit.isError) throw new Error('unreachable')
    expect(overLimit.error.message).toContain(`1-${MATCH_REFERENCES_MAX}`)
  })
})
