import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApprovingQuestions, approvalLane, resetApprovalStub } from '../../helpers/approval-stub.js'
import type { HostLane } from '../../helpers/lanes/host-lane.js'
import { WRITE_SERVER_ID as SERVER_ID } from '../../helpers/server/keys.js'

let lane: HostLane | undefined

afterEach(async () => {
  await lane?.teardown()
  lane = undefined
})

describe('approved collection deletion snapshots', () => {
  it('refuses to delete when the subtree changes after approval', async () => {
    lane = await approvalLane({ writeEnabled: true })
    resetApprovalStub()
    await lane.ctx.plugin(ApprovingQuestions)
    const questions = lane.ctx.get('userQuestions') as unknown as ApprovingQuestions
    let approved = false
    vi.spyOn(questions, 'ask').mockImplementation(async (request) => {
      questions.asks.push(request)
      approved = true
      return {
        answers: request.questions.map((question) => ({ id: question.id, selected: ['Apply'] })),
      }
    })

    lane.mock.route('GET', '/api/users/0/collections/TARGET01', (_req, _res, helpers) =>
      helpers.json(
        { key: 'TARGET01', version: 7, data: { key: 'TARGET01', name: 'Target' } },
        { 'Zotero-Server-ID': SERVER_ID, 'Last-Modified-Version': '7' },
      ),
    )
    lane.mock.route('GET', '/api/users/0/collections/TARGET01/items/top', (_req, _res, helpers) =>
      helpers.json([], {
        'Zotero-Server-ID': SERVER_ID,
        'Last-Modified-Version': '7',
        'Total-Results': '0',
      }),
    )
    lane.mock.route(
      'GET',
      '/api/users/0/collections/TARGET01/collections',
      (_req, _res, helpers) => {
        const changed = approved
        helpers.json(
          changed
            ? [{ key: 'CHILD001', version: 8, data: { key: 'CHILD001', name: 'Child' } }]
            : [],
          {
            'Zotero-Server-ID': SERVER_ID,
            'Last-Modified-Version': '7',
            'Total-Results': changed ? '1' : '0',
          },
        )
      },
    )
    lane.mock.route('GET', '/api/users/0/collections/CHILD001', (_req, _res, helpers) =>
      helpers.json(
        { key: 'CHILD001', version: 8, data: { key: 'CHILD001', name: 'Child' } },
        { 'Zotero-Server-ID': SERVER_ID, 'Last-Modified-Version': '7' },
      ),
    )
    lane.mock.route('GET', '/api/users/0/collections/CHILD001/collections', (_req, _res, helpers) =>
      helpers.json([], {
        'Zotero-Server-ID': SERVER_ID,
        'Last-Modified-Version': '7',
        'Total-Results': '0',
      }),
    )

    lane.mock.route('GET', '/api/users/0/collections', (_req, _res, helpers) => {
      const collections = approved
        ? [
            { key: 'TARGET01', version: 7, data: { key: 'TARGET01', version: 7, name: 'Target' } },
            {
              key: 'CHILD001',
              version: 8,
              data: { key: 'CHILD001', version: 8, name: 'Child', parentCollection: 'TARGET01' },
            },
          ]
        : [{ key: 'TARGET01', version: 7, data: { key: 'TARGET01', version: 7, name: 'Target' } }]
      helpers.json(collections, {
        'Zotero-Server-ID': SERVER_ID,
        'Last-Modified-Version': '7',
        'Total-Results': String(collections.length),
      })
    })

    const result = await lane.runTool('zotero_delete_collection', {
      collection: 'zotero://user/0/collection/TARGET01',
    })

    expect(result.isError).toBe(true)
    expect(JSON.stringify(result)).toContain('ZOTERO_WRITE_CONFLICT')
    expect(questions.asks[0]?.questions[0]?.detail).toContain('Exact descendants: none')
    expect(lane.mock.requests.some((request) => request.method === 'DELETE')).toBe(false)
    expect(lane.mock.requests.some((request) => request.method === 'POST')).toBe(false)
  })
})
