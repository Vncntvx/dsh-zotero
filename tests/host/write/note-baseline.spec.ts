import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApprovingQuestions, approvalLane, resetApprovalStub } from '../../helpers/approval-stub.js'
import type { HostLane } from '../../helpers/lanes/host-lane.js'
import { WRITE_SERVER_ID as SERVER_ID } from '../../helpers/server/keys.js'

let lane: HostLane | undefined

afterEach(async () => {
  await lane?.teardown()
  lane = undefined
})

describe('agent note approval baseline', () => {
  it('refuses to replace a note changed after its plan was approved', async () => {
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
    lane.mock.route('GET', '/api/', (_req, _res, helpers) =>
      helpers.raw(200, { 'Zotero-Server-ID': SERVER_ID }, '{}'),
    )
    lane.mock.route('GET', '/api/users/0/items/NOTE0001', (_req, _res, helpers) => {
      const version = approved ? 8 : 7
      helpers.json(
        {
          key: 'NOTE0001',
          version,
          data: {
            key: 'NOTE0001',
            version,
            itemType: 'note',
            note: `<p>version ${version}</p>`,
          },
        },
        { 'Zotero-Server-ID': SERVER_ID, 'Last-Modified-Version': String(version) },
      )
    })

    const result = await lane.runTool('zotero_update_note', {
      ref: 'zotero://user/0/item/NOTE0001',
      markdown: 'replacement',
    })

    expect(result.isError).toBe(true)
    expect(JSON.stringify(result)).toContain('ZOTERO_WRITE_CONFLICT')
    expect(questions.asks[0]?.questions[0]?.detail).toContain('Approved note version: 7')
    expect(lane.mock.requests.some((request) => request.method === 'PATCH')).toBe(false)
    expect(lane.mock.requests.some((request) => request.method === 'POST')).toBe(false)
  })
})
