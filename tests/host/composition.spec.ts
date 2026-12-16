/**
 * Loader composition test: boots the REAL bundle patch (`cordis.patch.yml`)
 * through the Cordis Loader, so the production assembly path (row id
 * `zotero`, package-name resolution, config validation against the service's
 * static schema, dependency-driven activation, and patch-layer override) is
 * exercised end to end, not just the hand-built `ctx.plugin(...)` wiring.
 *
 * The scholarly component's row is the single authorization for the external
 * tools: the shipped patch leaves the row off, an explicit `disabled: false`
 * layer turns it on, and unloading the component withdraws what it added.
 */

import { readFile } from 'node:fs/promises'
import { load } from 'js-yaml'
import { afterEach, describe, expect, it } from 'vitest'
import type { PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import ZoteroService from '../../src/index.js'
import ScholarlyService from '../../src/scholarly/index.js'
import ZoteroLibraryService from '../../src/library/index.js'
import EnrichmentService from '../../src/enrichment/index.js'
import { PARSED_SEARCH_TOOL } from '../../src/constants.js'
import {
  ENRICHMENT_SETTINGS_NAMESPACE,
  READER_SETTINGS_NAMESPACE,
  SCHOLARLY_SETTINGS_NAMESPACE,
  ZOTERO_SETTINGS_NAMESPACE,
} from '../../src/settings-namespace.js'
import { ZOTERO_LIBRARY_SETTINGS_NAMESPACE } from '../../src/contract.js'
import { expectValue } from '../helpers/lanes/host-lane.js'
import { setupCompositionLane, type CompositionLane } from '../helpers/lanes/composition-lane.js'
import { SCHOLARLY_TOOL_NAMES, ZOTERO_READ_TOOL_NAMES } from '../helpers/tool-names.js'

let lane: CompositionLane | undefined

afterEach(async () => {
  await lane?.dispose()
  lane = undefined
})

describe('the shipped bundle patch through a real Loader composition', () => {
  it('loads the plugin row, registers everything, and unwinds on disposal', async () => {
    lane = await setupCompositionLane([{ id: 'scholarly', disabled: false }])

    expect(lane.context.get('zotero')).toBeInstanceOf(ZoteroService)
    expect(lane.context.get('scholarly')).toBeInstanceOf(ScholarlyService)
    expect(lane.context.get('zoteroLibrary')).toBeInstanceOf(ZoteroLibraryService)
    const names = lane.registeredToolNames()
    // Registration order is a dependency-resolution artifact, not a contract,
    // so the composition asserts the set the shared list declares.
    expect([...names].sort()).toEqual(
      [
        ...ZOTERO_READ_TOOL_NAMES,
        ...SCHOLARLY_TOOL_NAMES.filter((name) => name !== 'scholarly_save_to_zotero'),
      ].sort(),
    )
    const assembly = await lane.context.systemPrompt.assemble()
    expect(assembly.sections.some((entry) => entry.name === 'zotero:policy')).toBe(true)

    // One end-to-end tool call through the assembled registry.
    lane.mock.route('GET', /^\/api\/users\/0\/items(\/top)?$/, (req, res, helpers) =>
      helpers.json(
        [
          {
            key: 'ABCD1234',
            version: 3,
            links: {},
            meta: { creatorSummary: 'Dao, Tri', parsedDate: '2023-07-28' },
            data: { key: 'ABCD1234', itemType: 'conferencePaper', title: 'FlashAttention-2' },
          },
        ],
        { 'Total-Results': '1' },
      ),
    )
    const batch = await lane.context.tools.execute({
      calls: [
        {
          type: 'tool-call',
          id: ToolCallId('composition-search'),
          name: 'zotero_search',
          arguments: JSON.stringify({ query: 'flash', limit: 5 }),
        },
      ],
      signal: new AbortController().signal,
    })
    const call = batch.results[0]
    if (call === undefined) throw new Error('Tool execution produced no result')
    const result = expectValue(call.result, 'zotero_search')
    expect(result.value).toMatchObject({ total: 1, returned: 1 })

    // Disposal unwinds every registration owned by the composed tree.
    await lane.context.fiber.dispose()
    expect(lane.context.get('zotero')).toBeUndefined()
    expect(lane.context.get('scholarly')).toBeUndefined()
    expect(lane.context.get('zoteroLibrary')).toBeUndefined()
    expect(lane.context.get('tools')).toBeUndefined()
  })

  it('leaves the scholarly component off until its row is enabled', async () => {
    // The shipped patch carries the scholarly row disabled, so the component
    // is not mounted: its service, its prompt section, and its read tools are
    // all absent.
    lane = await setupCompositionLane()

    expect(lane.context.get('zotero')).toBeInstanceOf(ZoteroService)
    expect(lane.context.get('scholarly')).toBeUndefined()
    expect(lane.context.get('zoteroLibrary')).toBeInstanceOf(ZoteroLibraryService)
    const names = lane.registeredToolNames()
    expect([...names].sort()).toEqual([...ZOTERO_READ_TOOL_NAMES].sort())
    expect(names.filter((name) => name.startsWith('scholarly_'))).toHaveLength(0)
    const assembly = await lane.context.systemPrompt.assemble()
    expect(assembly.sections.some((entry) => entry.name === 'zotero:policy')).toBe(true)
    expect(assembly.sections.some((entry) => entry.name === 'scholarly:policy')).toBe(false)
  })

  it('ships only core and library enabled, with the namespaces the browser reads', async () => {
    // The harness serves a settings namespace per loader entry id, so the row
    // id is what the browser's config form addresses and what the plugin
    // manager's switch handles.
    const bundlePatch = await readFile(new URL('../../cordis.patch.yml', import.meta.url), 'utf8')
    const parsed = load(bundlePatch) as PatchOptions[]
    const rows = parsed.flatMap((patch) => patch.insert ?? [])
    expect(rows.map(({ name, id, disabled }) => [name, id, disabled ?? false]).sort()).toEqual([
      ['dsh-zotero/cordis', ZOTERO_SETTINGS_NAMESPACE, false],
      ['dsh-zotero/enrichment', ENRICHMENT_SETTINGS_NAMESPACE, true],
      ['dsh-zotero/library', ZOTERO_LIBRARY_SETTINGS_NAMESPACE, false],
      ['dsh-zotero/reader', READER_SETTINGS_NAMESPACE, true],
      ['dsh-zotero/scholarly', SCHOLARLY_SETTINGS_NAMESPACE, true],
    ])
  })

  it('registers the scholarly tools and their prompt section once the row is enabled', async () => {
    lane = await setupCompositionLane([{ id: 'scholarly', disabled: false }])

    expect(lane.context.get('scholarly')).toBeInstanceOf(ScholarlyService)
    const names = lane.registeredToolNames()
    expect(names.filter((name) => name.startsWith('scholarly_')).sort()).toEqual(
      SCHOLARLY_TOOL_NAMES.filter((name) => name !== 'scholarly_save_to_zotero').sort(),
    )
    const assembly = await lane.context.systemPrompt.assemble()
    expect(assembly.sections.some((entry) => entry.name === 'scholarly:policy')).toBe(true)
  })

  it('withdraws the scholarly tools when the component is unloaded', async () => {
    // Unloading the component removes its tools and its prompt section,
    // while the local library keeps its own.
    lane = await setupCompositionLane([{ id: 'scholarly', disabled: false }])

    const entry = [...lane.context.loader.entries()].find((row) => row.options.id === 'scholarly')
    expect(entry).toBeDefined()
    await entry?.fiber?.dispose()

    const names = lane.registeredToolNames()
    expect(names.filter((name) => name.startsWith('scholarly_'))).toHaveLength(0)
    expect(names.filter((name) => name.startsWith('zotero_')).length).toBeGreaterThan(0)
    const assembly = await lane.context.systemPrompt.assemble()
    expect(assembly.sections.some((section) => section.name === 'scholarly:policy')).toBe(false)
    expect(assembly.sections.some((section) => section.name === 'zotero:policy')).toBe(true)
  })

  it('disables the library subcomponent when its row is disabled', async () => {
    lane = await setupCompositionLane([{ id: 'library', disabled: true }])
    expect(lane.context.get('zotero')).toBeInstanceOf(ZoteroService)
    expect(lane.context.get('zoteroLibrary')).toBeUndefined()
  })

  it('declares the library subcomponent row in cordis.patch.yml', async () => {
    const bundlePatch = await readFile(new URL('../../cordis.patch.yml', import.meta.url), 'utf8')
    const parsed = load(bundlePatch) as PatchOptions[]
    const rows = parsed.flatMap((patch) => patch.insert ?? [])
    const row = rows.find((entry) => entry.name === 'dsh-zotero/library')
    expect(row).toBeDefined()
    // The row id is the settings namespace the browser's config form
    // addresses; any other spelling leaves the library form unavailable.
    expect(row!.id).toBe(ZOTERO_LIBRARY_SETTINGS_NAMESPACE)
    expect(row!.config).toEqual({
      rightSidebarEnabled: true,
    })
  })

  it('declares the enrichment subcomponent row disabled by default', async () => {
    const bundlePatch = await readFile(new URL('../../cordis.patch.yml', import.meta.url), 'utf8')
    const parsed = load(bundlePatch) as PatchOptions[]
    const rows = parsed.flatMap((patch) => patch.insert ?? [])
    const row = rows.find((entry) => entry.name === 'dsh-zotero/enrichment')
    expect(row).toBeDefined()
    // The row id is the settings namespace the browser's config form
    // addresses, and the shipped layer keeps the component off.
    expect(row!.id).toBe(ENRICHMENT_SETTINGS_NAMESPACE)
    expect(row!.disabled).toBe(true)
  })

  it('adds the parsed search tool only while enrichment is mounted', async () => {
    lane = await setupCompositionLane([{ id: 'enrichment', disabled: false }])

    expect(lane.context.get('enrichment')).toBeInstanceOf(EnrichmentService)
    const names = lane.registeredToolNames()
    expect([...names].sort()).toEqual([...ZOTERO_READ_TOOL_NAMES, PARSED_SEARCH_TOOL].sort())
    const assembly = await lane.context.systemPrompt.assemble()
    expect(assembly.sections.some((entry) => entry.name === 'enrichment:policy')).toBe(false)
  })
})
