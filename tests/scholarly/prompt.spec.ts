import { expect, it } from 'vitest'
import ScholarlyService from '../../src/scholarly/index.js'
import {
  SCHOLARLY_ROUTE_TAIL,
  SCHOLARLY_UNANSWERED_SENTENCE,
  SCHOLARLY_UNTRUSTED_SENTENCE,
} from '../../src/scholarly/prompt.js'
import { bootToolContext } from '../helpers/lanes/tool-context.js'
import { openPromptAgents, sectionTextOf } from '../helpers/ptc-prompt.js'

const standing = `${SCHOLARLY_UNANSWERED_SENTENCE}\n${SCHOLARLY_UNTRUSTED_SENTENCE}`

it('scopes the full-text fallback to the two named tools in a standalone scholarly component', async () => {
  const ctx = await bootToolContext()
  try {
    const fiber = ctx.plugin(ScholarlyService, {})
    await fiber
    const agents = await openPromptAgents(ctx)
    try {
      const full = agents.spawn('scholarly')
      const restricted = agents.spawn('scholarly-read-only')
      restricted.restrict({ allow: ['scholarly_read'] })
      const text = sectionTextOf(await full.assemble(), 'scholarly:policy')
      expect(text).toContain('use scholarly_get for the abstract')
      expect(text).not.toContain('zotero_retrieve')
      expect(text).not.toContain('never touch the local library')
      expect(sectionTextOf(await restricted.assemble(), 'scholarly:policy')).toBe(
        `${standing}\n${SCHOLARLY_ROUTE_TAIL}`,
      )
      expect(sectionTextOf(await ctx.systemPrompt.assemble(), 'scholarly:policy')).toBe(standing)
      await fiber.dispose()
      expect(sectionTextOf(await full.assemble(), 'scholarly:policy')).toBe('')
    } finally {
      await agents.dispose()
    }
  } finally {
    await ctx.fiber.dispose()
  }
})
