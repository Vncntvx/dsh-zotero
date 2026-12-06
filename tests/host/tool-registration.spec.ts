import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { registerSavedSearchTools } from '../../src/tools/saved-search.js'
import { registerWriteTools } from '../../src/tool-registration.js'
import type ZoteroService from '../../src/service.js'
import { type HostLane, setupHostLane } from '../helpers/lanes/host-lane.js'

let lane: HostLane | undefined

afterEach(async () => {
  await lane?.ctx.fiber.dispose()
  await lane?.teardown()
  lane = undefined
})

describe('write tool registration', () => {
  it('rolls back earlier tools when a later write registration throws', async () => {
    lane = await setupHostLane()
    const service = lane.ctx.get('zotero') as ZoteroService
    let calls = 0
    const register = lane.ctx.tools.register.bind(lane.ctx.tools)
    const spy = vi
      .spyOn(lane.ctx.tools, 'register')
      .mockImplementation((definition: ToolDefinition) => {
        calls += 1
        if (calls === 4) throw new Error('registration boom')
        return register(definition)
      })
    try {
      expect(() => registerWriteTools(lane!.ctx, service)).toThrow('registration boom')
    } finally {
      spy.mockRestore()
    }
    expect(lane.tool('zotero_create_note')).toBeUndefined()
    expect(lane.tool('zotero_update_note')).toBeUndefined()
    expect(lane.tool('zotero_update_item_tags')).toBeUndefined()
  })

  it('rolls back a partially registered saved-search family', async () => {
    lane = await setupHostLane()
    const service = lane.ctx.get('zotero') as ZoteroService
    let calls = 0
    const register = lane.ctx.tools.register.bind(lane.ctx.tools)
    const spy = vi
      .spyOn(lane.ctx.tools, 'register')
      .mockImplementation((definition: ToolDefinition) => {
        calls += 1
        if (calls === 2) throw new Error('saved-search registration boom')
        return register(definition)
      })
    try {
      expect(() => registerSavedSearchTools(lane!.ctx, service)).toThrow(
        'saved-search registration boom',
      )
    } finally {
      spy.mockRestore()
    }
    expect(lane.tool('zotero_create_saved_search')).toBeUndefined()
  })
})
