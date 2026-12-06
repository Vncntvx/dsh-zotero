import { describe, expect, it } from 'vitest'
import { CORE_SOPS } from '../../../src/skills/core.js'
import { SCHOLARLY_SOPS } from '../../../src/skills/scholarly.js'
import {
  CORE_RESEARCH_SKILL_IDS,
  CORE_RESEARCH_SOP_IDS,
  CORE_RESEARCH_WORKFLOW_IDS,
  RESEARCH_LEAF_SOPS,
  SCHOLARLY_RESEARCH_SOP_IDS,
  workflowOf,
  workflowSops,
  workflows,
} from '../../../src/skills/research-stages.js'

const bareName = ({ name }: { readonly name: string }): string => name.replace(/^zotero-/, '')

describe('research catalog', () => {
  it('derives the core skill ids from the two catalog lists', () => {
    expect(CORE_RESEARCH_SKILL_IDS).toEqual([
      ...CORE_RESEARCH_SOP_IDS,
      ...CORE_RESEARCH_WORKFLOW_IDS,
    ])
    expect(CORE_RESEARCH_SKILL_IDS).toHaveLength(20)
    expect(CORE_RESEARCH_SOP_IDS).toHaveLength(14)
    expect(CORE_RESEARCH_WORKFLOW_IDS).toHaveLength(6)
    expect(SCHOLARLY_RESEARCH_SOP_IDS).toHaveLength(4)
    expect(RESEARCH_LEAF_SOPS).toHaveLength(18)
  })

  it('keeps the SOP objects and the catalog ids in lockstep', () => {
    expect(CORE_SOPS.map(bareName).sort()).toEqual([...CORE_RESEARCH_SOP_IDS].sort())
    expect(SCHOLARLY_SOPS.map(bareName).sort()).toEqual([...SCHOLARLY_RESEARCH_SOP_IDS].sort())
    expect([...CORE_RESEARCH_SOP_IDS, ...SCHOLARLY_RESEARCH_SOP_IDS].sort()).toEqual(
      [...RESEARCH_LEAF_SOPS].sort(),
    )
  })

  it('derives each workflow dependency list from its stage graph', () => {
    for (const id of Object.keys(workflows)) {
      const workflow = workflowOf(id)
      expect(workflow, id).toBeDefined()
      expect(workflowSops(id), id).toEqual(
        workflow?.stages.map((stage) => ({
          sop: stage.sop,
          optional: stage.optional === true,
        })),
      )
    }
    expect(workflowSops('research-workflow')).toEqual(
      CORE_RESEARCH_SOP_IDS.map((sop) => ({ sop, optional: false })),
    )
  })
})
