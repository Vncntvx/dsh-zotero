// @vitest-environment jsdom
/**
 * The Zotero core settings form renders only the visible subset of its
 * namespace, and a save writes only the fields the user edited: a hidden
 * config-file field has no control and never turns into a write by accident.
 * @module tests/client/settings/ZoteroSettingsSection.visibility
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CORE_RESEARCH_SKILL_IDS } from '../../../src/skills/research-stages.ts'
import { ZoteroSettingsForm } from '../../../src/client/ZoteroSettingsForm.tsx'
import { zh } from '../../../src/client/locales.ts'
import {
  FIELD_GROUPS,
  HIDDEN_FIELD_KEYS,
  ZoteroCardController,
  type ZoteroCardFace,
} from '../../../src/client/zotero-card-controller.ts'
import { fakeScope, type FakeScope } from '../helpers/fake-scope.ts'
import { makeTranslate } from '../helpers/mock-translate.ts'

let scope: FakeScope

afterEach(() => {
  cleanup()
  scope = undefined as unknown as FakeScope
})

/** Render the core form over a fresh card and return its face. */
function mount(): ZoteroCardFace {
  const controller = new ZoteroCardController(scope)
  const face = controller.inject()
  render(
    <ZoteroSettingsForm
      t={makeTranslate(zh)}
      state={face.hooks.zoteroCard.getSnapshot()}
      actions={face}
    />,
  )
  return face
}

describe('Zotero core settings visibility', () => {
  it('renders one control per visible field and none for hidden fields', () => {
    scope = fakeScope({ value: {} })
    mount()
    expect(document.querySelectorAll('input')).toHaveLength(
      FIELD_GROUPS.flatMap((group) => group.fields).length - 1 + CORE_RESEARCH_SKILL_IDS.length,
    )
    for (const key of HIDDEN_FIELD_KEYS) {
      expect(
        document.getElementById(`zotero-settings-${key}`),
        `${key} must stay off the settings page`,
      ).toBeNull()
    }
  })

  it('shows research workflows and every skill enabled when no values were saved', () => {
    scope = fakeScope({ value: {} })
    mount()
    expect((screen.getByLabelText(zh.researchEnabled) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByLabelText(zh.researchSkill_paperDigest) as HTMLInputElement).checked).toBe(
      true,
    )
    expect(
      (screen.getByLabelText(zh.researchSkill_researchCoordinator) as HTMLInputElement).checked,
    ).toBe(true)
  })

  it('saves workflow SOP dependencies when a composite workflow is selected', async () => {
    scope = fakeScope({ value: { researchEnabled: true, researchSkills: ['paper-digest'] } })
    const face = mount()
    fireEvent.click(screen.getByLabelText(zh.researchSkill_systematicReview))
    await face.save()
    await vi.waitFor(() =>
      expect(scope.writes).toContainEqual(
        expect.objectContaining({
          op: 'set',
          field: 'researchSkills',
          value: expect.arrayContaining([
            'systematic-review',
            'targeted-search',
            'literature-screening',
            'critical-appraisal',
            'data-extraction',
            'evidence-synthesis',
            'review-synthesis',
            'manuscript-reference-audit',
          ]),
        }),
      ),
    )
  })

  it('keeps workflow SOP dependencies selected when the workflow is deselected', async () => {
    const dependencies = [
      'targeted-search',
      'literature-screening',
      'critical-appraisal',
      'data-extraction',
      'evidence-synthesis',
      'review-synthesis',
      'manuscript-reference-audit',
    ]
    scope = fakeScope({
      value: { researchEnabled: true, researchSkills: ['systematic-review', ...dependencies] },
    })
    const face = mount()
    fireEvent.click(screen.getByLabelText(zh.researchSkill_systematicReview))
    await face.save()
    await vi.waitFor(() =>
      expect(scope.writes).toContainEqual(
        expect.objectContaining({
          op: 'set',
          field: 'researchSkills',
          value: dependencies,
        }),
      ),
    )
  })

  it('omits the four Scholarly-only research skill keys', () => {
    scope = fakeScope({ value: {} })
    mount()
    for (const key of [
      'researchSkill_researchLandscape',
      'researchSkill_citationLineage',
      'researchSkill_publicationIntegrity',
      'researchSkill_literatureIntake',
    ]) {
      expect(Object.keys(zh)).not.toContain(key)
    }
  })

  it('leaves an optional stage SOP unselected and selectable', async () => {
    scope = fakeScope({ value: { researchEnabled: true, researchSkills: ['research-proposal'] } })
    const face = mount()
    const optional = screen.getByLabelText(
      zh.researchSkill_contradictoryEvidence,
    ) as HTMLInputElement
    expect(optional.checked).toBe(false)
    expect(optional.disabled).toBe(false)
    fireEvent.click(optional)
    await face.save()
    await vi.waitFor(() =>
      expect(scope.writes).toContainEqual(
        expect.objectContaining({
          op: 'set',
          field: 'researchSkills',
          value: expect.arrayContaining(['contradictory-evidence']),
        }),
      ),
    )
  })

  it('does not write a hidden field that was never edited', async () => {
    scope = fakeScope({ value: { webEnabled: true, provider: 'local' } })
    const face = mount()
    fireEvent.click(screen.getByLabelText(zh.webEnabled))
    face.save()
    await vi.waitFor(() =>
      expect(scope.writes).toEqual([{ op: 'set', field: 'webEnabled', value: false }]),
    )
  })
})
