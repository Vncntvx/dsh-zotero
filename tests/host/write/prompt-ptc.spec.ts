/**
 * Zotero policy visibility under a real PTC root. `tools:sdk` renders the
 * program bindings; `zotero:policy` must classify the same fixed bindings,
 * including restricted and subagent-style views, step pinning, parsed search,
 * and the truly-empty fallback.
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import { afterEach, describe, expect, it } from 'vitest'
import {
  LIBRARY_WRITE_TOOL_NAMES,
  PARSED_SEARCH_TOOL,
  ZOTERO_READ_TOOL_NAMES,
  ZOTERO_TOOL_NAMES,
  ZOTERO_WRITE_TOOL_NAMES,
} from '../../../src/constants.js'
import { registerParsedSearchTool } from '../../../src/enrichment/search-parsed-tool.ts'
import {
  WRITE_DISABLED_SENTENCE,
  WRITE_POLICY_SENTENCE,
  WRITE_UNAVAILABLE_SENTENCE,
  ZOTERO_UNAVAILABLE_SENTENCE,
  READ_EVIDENCE_SENTENCE,
} from '../../../src/prompt.js'
import { identityToolWrapper } from '../../../src/result-delivery.ts'
import { commitLive, setupHostLane, type HostLane } from '../../helpers/lanes/host-lane.js'
import {
  openPromptAgents,
  sdkToolNamesOf,
  sectionTextOf,
  type PromptAgents,
} from '../../helpers/ptc-prompt.js'

let lane: HostLane | undefined
let agents: PromptAgents | undefined

afterEach(async () => {
  await agents?.dispose()
  await lane?.teardown()
  agents = undefined
  lane = undefined
})

async function bootPtc(config: Parameters<typeof setupHostLane>[0] = {}) {
  const host = await setupHostLane(config, { toolsRoot: 'ptc' })
  lane = host
  const scoped = await openPromptAgents(host.ctx)
  agents = scoped
  return { host, scoped }
}

function policyOf(assembly: Parameters<typeof sdkToolNamesOf>[0]): string {
  return sectionTextOf(assembly, 'zotero:policy')
}

function sdkOf(assembly: Parameters<typeof sdkToolNamesOf>[0]): string {
  return sectionTextOf(assembly, 'tools:sdk')
}

describe('Zotero policy under the PTC root', () => {
  it('renders the full read and write policy from the step bindings', async () => {
    await bootPtc({ writeEnabled: true })
    const agent = agents!.spawn('root')
    const assembly = await agent.assemble()
    const policy = policyOf(assembly)
    const sdk = sdkOf(assembly)

    expect(assembly.tools.map(({ name }) => name)).toEqual(['run_code'])
    expect(sdkToolNamesOf(assembly)).toEqual([...ZOTERO_TOOL_NAMES].sort())
    for (const name of [...ZOTERO_READ_TOOL_NAMES, ...ZOTERO_WRITE_TOOL_NAMES]) {
      expect(sdk).toContain(name)
    }
    expect(policy).toContain('Batch known refs with zotero_get_batch')
    expect(sdk).toContain('limit: 1–20')
    expect(sdk).toContain('passages: 1–4')
    expect(sdk).toContain('limit: 1–50')
    expect(policy).toContain('Read tools return structured values to run_code.')
    expect(sdk).toContain('mode="fulltext"')
    expect(policy).toContain(WRITE_POLICY_SENTENCE)
    expect(policy).not.toContain(ZOTERO_UNAVAILABLE_SENTENCE)
    expect(policy).not.toContain(WRITE_UNAVAILABLE_SENTENCE)
    expect(policy).not.toContain(WRITE_DISABLED_SENTENCE)
  })

  it('keeps read routing and caps while writes are disabled', async () => {
    await bootPtc({})
    const agent = agents!.spawn('read-only')
    const assembly = await agent.assemble()
    const policy = policyOf(assembly)

    expect(sdkToolNamesOf(assembly)).toEqual([...ZOTERO_READ_TOOL_NAMES].sort())
    expect(policy).toContain(READ_EVIDENCE_SENTENCE)
    expect(sdkOf(assembly)).toContain('limit: 1–20')
    expect(policy).toContain(WRITE_DISABLED_SENTENCE)
    expect(policy).not.toContain(WRITE_POLICY_SENTENCE)
    expect(policy).not.toContain(WRITE_UNAVAILABLE_SENTENCE)
    expect(policy).not.toContain(ZOTERO_UNAVAILABLE_SENTENCE)
  })

  it('trims a restricted agent without changing its sibling', async () => {
    await bootPtc({ writeEnabled: true })
    const restricted = agents!.spawn('restricted')
    const sibling = agents!.spawn('sibling')
    restricted.restrict({ allow: ['zotero_search', 'zotero_create_note'] })

    const restrictedAssembly = await restricted.assemble()
    const siblingAssembly = await sibling.assemble()
    const restrictedPolicy = policyOf(restrictedAssembly)

    expect(sdkToolNamesOf(restrictedAssembly)).toEqual(['zotero_create_note', 'zotero_search'])
    expect(restrictedPolicy).toContain(READ_EVIDENCE_SENTENCE)
    expect(sdkOf(restrictedAssembly)).toContain('limit: 1–20')
    expect(restrictedPolicy).toContain('All writes require session approval and an approved plan')
    expect(restrictedPolicy).not.toContain('zotero_browse')
    expect(restrictedPolicy).not.toContain('zotero_get')
    expect(restrictedPolicy).not.toContain('zotero_retrieve mode="fulltext"')
    expect(restrictedPolicy).not.toContain('zotero_update_note')
    expect(sdkToolNamesOf(siblingAssembly)).toEqual([...ZOTERO_TOOL_NAMES].sort())
    expect(policyOf(siblingAssembly)).toContain(WRITE_POLICY_SENTENCE)
  })

  it('classifies a subagent write denial as a read-only step', async () => {
    await bootPtc({ writeEnabled: true })
    const child = agents!.spawn('subagent')
    child.restrict({ deny: [...LIBRARY_WRITE_TOOL_NAMES] })
    const assembly = await child.assemble()
    const policy = policyOf(assembly)
    const names = sdkToolNamesOf(assembly)

    expect(names).toEqual([...ZOTERO_READ_TOOL_NAMES].sort())
    for (const name of LIBRARY_WRITE_TOOL_NAMES) expect(names).not.toContain(name)
    expect(policy).toContain(READ_EVIDENCE_SENTENCE)
    expect(sdkOf(assembly)).toContain('mode="fulltext"')
    expect(policy).toContain(WRITE_UNAVAILABLE_SENTENCE)
    expect(policy).not.toContain(ZOTERO_UNAVAILABLE_SENTENCE)
    expect(policy).not.toContain(WRITE_POLICY_SENTENCE)
  })

  it('uses the no-Zotero fallback only when another tool is the sole binding', async () => {
    const { host } = await bootPtc({ writeEnabled: true })
    await host.ctx.plugin({
      inject: ['tools'],
      apply: (ctx) => {
        ctx.tools.register(
          defineTool({
            name: 'probe_other',
            description: 'An unrelated probe tool.',
            parameters: {},
            output: { schema: { type: 'string' }, render: () => [] },
            execute: async () => 'ok',
          }),
        )
      },
    })
    const onlyOther = agents!.spawn('other-only')
    onlyOther.restrict({ allow: ['probe_other'] })
    const assembly = await onlyOther.assemble()
    const policy = policyOf(assembly)

    expect(sdkToolNamesOf(assembly)).toEqual(['probe_other'])
    expect(policy).toContain(ZOTERO_UNAVAILABLE_SENTENCE)
    expect(policy).not.toContain('Read route:')
    expect(policy).not.toContain('zotero_search limit')
    expect(policy).not.toContain('zotero_retrieve mode="fulltext"')
  })

  it('pins an old step to its read-only bindings after writes turn on', async () => {
    const { host } = await bootPtc({})
    const pinned = agents!.spawn('pinned')
    const oldStep = pinned.capture()
    const before = await pinned.assemble(oldStep)

    expect(policyOf(before)).toContain(WRITE_DISABLED_SENTENCE)
    expect(sdkToolNamesOf(before)).toEqual([...ZOTERO_READ_TOOL_NAMES].sort())

    await commitLive(host, { writeEnabled: true })
    const oldAfter = await pinned.assemble(oldStep)
    const freshStep = pinned.capture()
    const fresh = await pinned.assemble(freshStep)

    expect(policyOf(oldAfter)).toContain(WRITE_UNAVAILABLE_SENTENCE)
    expect(policyOf(oldAfter)).not.toContain(ZOTERO_UNAVAILABLE_SENTENCE)
    expect(policyOf(oldAfter)).not.toContain(WRITE_POLICY_SENTENCE)
    expect(sdkToolNamesOf(oldAfter)).toEqual([...ZOTERO_READ_TOOL_NAMES].sort())
    expect(policyOf(fresh)).toContain(WRITE_POLICY_SENTENCE)
    expect(sdkToolNamesOf(fresh)).toEqual([...ZOTERO_TOOL_NAMES].sort())
  })

  it('updates SDK limits without replacing the admitted binding', async () => {
    const { host, scoped } = await bootPtc()
    const agent = scoped.spawn('live-limits')
    agent.restrict({
      allow: ['zotero_search', 'zotero_retrieve', 'zotero_browse', 'zotero_export'],
    })
    const step = agent.capture()
    expect(sdkOf(await agent.assemble(step))).toContain('up to 200 notes')

    await commitLive(host, {
      maxSearchResults: 7,
      maxEvidencePassages: 3,
      maxFulltextChars: 1000,
      maxBrowseResults: 13,
      maxExportRefs: 8,
      maxNoteScanRecords: 17,
    })
    const updated = sdkOf(await agent.assemble(step))
    for (const text of [
      'limit: 1–7',
      'passages: 1–3',
      '1000 characters',
      'limit: 1–13',
      'up to 8 refs',
      'up to 17 notes',
    ]) {
      expect(updated).toContain(text)
    }
    expect(updated).not.toContain('up to 200 notes')
  })

  it('surfaces parsed-search guidance and counts it as a read surface', async () => {
    const { host } = await bootPtc({ writeEnabled: true })
    await host.ctx.plugin({
      inject: ['tools'],
      apply: (ctx) =>
        registerParsedSearchTool(
          ctx,
          async () => {
            throw new Error('this test makes no tool calls')
          },
          identityToolWrapper,
        ),
    })
    const full = agents!.spawn('parsed-full')
    const fullAssembly = await full.assemble()

    expect(sdkToolNamesOf(fullAssembly)).toEqual([...ZOTERO_TOOL_NAMES, PARSED_SEARCH_TOOL].sort())
    expect(sdkOf(fullAssembly)).toContain(PARSED_SEARCH_TOOL)
    expect(policyOf(fullAssembly)).toContain('After zotero_search_parsed, use zotero_retrieve')
    expect(sdkOf(fullAssembly)).toContain('limit: 1–20')
    expect(policyOf(fullAssembly)).toContain(WRITE_POLICY_SENTENCE)

    const parsedOnly = agents!.spawn('parsed-only')
    parsedOnly.restrict({ allow: [PARSED_SEARCH_TOOL] })
    const parsedAssembly = await parsedOnly.assemble()
    const parsedPolicy = policyOf(parsedAssembly)

    expect(sdkToolNamesOf(parsedAssembly)).toEqual([PARSED_SEARCH_TOOL])
    expect(parsedPolicy).not.toContain('zotero_retrieve')
    expect(sdkOf(parsedAssembly)).toContain('verbatim UTF-16 offsets')
    expect(parsedPolicy).toContain('Read tools return structured values to run_code.')
    expect(parsedPolicy).not.toContain('zotero_search limit')
    expect(parsedPolicy).toContain(WRITE_UNAVAILABLE_SENTENCE)
    expect(parsedPolicy).not.toContain(ZOTERO_UNAVAILABLE_SENTENCE)
  })
})
