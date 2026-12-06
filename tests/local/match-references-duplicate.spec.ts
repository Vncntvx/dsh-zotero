import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ZOTERO_UNEXPECTED } from '../../src/errors.js'
import {
  setupProvider,
  teardownProvider,
  type ProviderHarness,
} from '../helpers/provider-harness.js'
import { searchHit } from '../helpers/server/objects.js'
import { SERVER_ID } from '../helpers/server/keys.js'

describe('matchReferences DOI listing integrity', () => {
  let harness: ProviderHarness

  beforeEach(async () => {
    harness = await setupProvider()
  })

  afterEach(async () => {
    await teardownProvider(harness)
  })

  it('rejects a repeated item key across pages even when total and version match', async () => {
    const rows = Array.from({ length: 100 }, (_, index) =>
      searchHit({
        key: `PAGE1${String(index).padStart(3, '0')}`,
        data: { DOI: index === 0 ? '10.1000/repeated' : `10.1000/other-${index}` },
      }),
    )
    harness.mock.route('GET', /^\/api\/users\/0\/items\/top$/, (_req, res, helpers, search) => {
      const start = Number(search.get('start') ?? '0')
      helpers.json(start === 0 ? rows : [rows[0]], {
        'Total-Results': '101',
        'Zotero-Server-ID': SERVER_ID,
        'Last-Modified-Version': '3',
      })
    })

    await expect(
      harness.provider.matchReferences({
        references: [{ inputId: 'repeated', doi: '10.1000/repeated' }],
      }),
    ).rejects.toMatchObject({
      code: ZOTERO_UNEXPECTED,
      message: expect.stringContaining('Zotero returned a repeated item key during the DOI lookup'),
    })
  })
})
