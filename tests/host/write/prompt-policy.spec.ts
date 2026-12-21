import { createUnpublishedSession } from '@deepseek-ai/dsh-agent-loop-testkit'
import { SessionId } from '@deepseek-ai/dsh-session'
import { afterEach, expect, it } from 'vitest'
import {
  CONNECTIVITY_POLICY_SENTENCE,
  WRITE_DISABLED_SENTENCE,
  WRITE_POLICY_SENTENCE,
  WRITE_SURFACE_FAILED_SENTENCE,
  WRITE_UNAVAILABLE_SENTENCE,
  ZOTERO_ACCESS_BOUNDARY,
  ZOTERO_CONSENT_SENTENCE,
  ZOTERO_UNAVAILABLE_SENTENCE,
  ZOTERO_UNTRUSTED_SENTENCE,
} from '../../../src/prompt.js'
import ScholarlyService from '../../../src/scholarly/index.js'
import { commitLive, setupHostLane, type HostLane } from '../../helpers/lanes/host-lane.js'
import { openPromptAgents, sectionTextOf } from '../../helpers/ptc-prompt.js'

let lane: HostLane | undefined
afterEach(async () => {
  await lane?.teardown()
  lane = undefined
})

const standing = [
  ZOTERO_CONSENT_SENTENCE,
  ZOTERO_UNTRUSTED_SENTENCE,
  CONNECTIVITY_POLICY_SENTENCE,
  ZOTERO_ACCESS_BOUNDARY,
].join('\n')

it('renders standing policy for a preview and never borrows the tools of another scope', async () => {
  lane = await setupHostLane({ writeEnabled: true })
  const agents = await openPromptAgents(lane.ctx)
  try {
    const owner = agents.spawn('owner')
    const other = agents.spawn('other')
    const toolStep = owner.capture()
    for (const context of [{}, { toolStep }, { toolStep, scope: other.agent }]) {
      const assembly = await lane.ctx.systemPrompt.assemble(context)
      expect(sectionTextOf(assembly, 'zotero:policy')).toBe(standing)
    }
  } finally {
    await agents.dispose()
  }
})

it('distinguishes a disabled write setting from a step without any Zotero tool', async () => {
  lane = await setupHostLane()
  const agents = await openPromptAgents(lane.ctx)
  try {
    const agent = agents.spawn('read-only')
    const read = sectionTextOf(await agent.assemble(), 'zotero:policy')
    expect(read).toContain(WRITE_DISABLED_SENTENCE)
    expect(read).not.toContain(WRITE_UNAVAILABLE_SENTENCE)
    agent.restrict({ deny: (await agent.assemble()).tools.map(({ name }) => name) })
    expect(sectionTextOf(await agent.assemble(), 'zotero:policy')).toBe(
      `${standing}\n${ZOTERO_UNAVAILABLE_SENTENCE}`,
    )
  } finally {
    await agents.dispose()
  }
})

it('gives the only admitted scholarly save the same write discipline as a core write', async () => {
  lane = await setupHostLane({ writeEnabled: true })
  await lane.ctx.plugin(ScholarlyService, {})
  const agents = await openPromptAgents(lane.ctx)
  try {
    for (const name of ['scholarly_save_to_zotero', 'zotero_create_note']) {
      const agent = agents.spawn(name)
      agent.restrict({ allow: [name] })
      const assembly = await agent.assemble()
      expect(assembly.tools.map((tool) => tool.name)).toEqual([name])
      expect(sectionTextOf(assembly, 'zotero:policy')).toBe(`${standing}\n${WRITE_POLICY_SENTENCE}`)
    }
  } finally {
    await agents.dispose()
  }
})

it('reports a failed write surface even when write definitions remain declared', async () => {
  lane = await setupHostLane()
  const dispose = lane.ctx.on('zotero/write-enabled', () => {
    throw new Error('write-surface listener failed')
  })
  const agents = await openPromptAgents(lane.ctx)
  try {
    await commitLive(lane, { writeEnabled: true })
    const assembly = await agents.spawn('failed-write').assemble()
    expect(assembly.tools.some(({ name }) => name === 'zotero_create_note')).toBe(true)
    const text = sectionTextOf(assembly, 'zotero:policy')
    expect(text).toContain(WRITE_SURFACE_FAILED_SENTENCE)
    expect(text).not.toContain(WRITE_DISABLED_SENTENCE)
    expect(text).not.toContain(WRITE_POLICY_SENTENCE)
  } finally {
    dispose()
    await agents.dispose()
  }
})

it('supersedes old routing when a session loses its Zotero tools', async () => {
  lane = await setupHostLane({ writeEnabled: true })
  const { ctx } = lane
  const session = await createUnpublishedSession(ctx, { id: SessionId('policy-withdrawal') })
  const agents = await openPromptAgents(ctx)
  try {
    const agent = agents.spawn('policy-withdrawal')
    const assemble = () =>
      ctx.systemPrompt.assemble({ scope: agent.agent, toolStep: agent.capture(), session })
    const before = await assemble()
    expect(sectionTextOf(before, 'zotero:policy')).toContain(WRITE_POLICY_SENTENCE)
    for (const { message, intent } of before.systemUpdates(false)) {
      session.append('system/message', { turn: 1, step: 1, message }, intent)
    }
    agent.restrict({ deny: before.tools.map(({ name }) => name) })
    const after = await assemble()
    const updates = after.systemUpdates(false)
    const content = JSON.stringify(updates.map(({ message }) => message.content))
    expect(content).toContain('replaces the earlier instructions from zotero:policy')
    expect(content).toContain(ZOTERO_UNAVAILABLE_SENTENCE)
    expect(content).toContain(ZOTERO_UNTRUSTED_SENTENCE)
    expect(content).not.toContain('zotero_get_batch')
    expect(content).not.toContain(WRITE_POLICY_SENTENCE)
  } finally {
    await agents.dispose()
  }
})
