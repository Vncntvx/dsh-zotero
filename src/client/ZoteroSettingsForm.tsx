/**
 * The general settings form body: the 13 visible connection, capability and
 * runtime configuration fields, grouped as elevated cards. The other 24
 * namespace fields stay in the schema and the profile config file; they are
 * not rendered here.
 *
 * Groups: conversation tab and personal library write gate, Local API
 * connection, search and browsing limits, passage and full-text budgets,
 * background job policy, and diagnostics.
 *
 * The form renders inside the `plugins.bundle.config` slot on the Zotero
 * plugin details page. The official `<SettingsForm>` supplies the chrome
 * (status lines, failed notice, save button); this module owns the group cards
 * and per-field controls.
 * @module dsh-zotero/client/ZoteroSettingsForm
 */

import type { ReactNode } from 'react'
import {
  Checkbox,
  SettingsValueField,
  type SettingsFormActions,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { BooleanField } from './fields.tsx'
import { writeRiskCopy } from './risk-gate.ts'
import {
  BOOLEAN_FIELD_KEYS,
  FIELD_GROUPS,
  NUMERIC_FIELD_KEYS,
  type GroupKey,
  type VisibleFieldKey,
  type ZoteroCardState,
} from './zotero-card-controller.ts'
import type { ZoteroLocaleKey } from './locales.ts'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { ZoteroStatusView, ZoteroWriteGrantRevokeView } from '../contract.ts'
import { WriteGrantAction } from './components/WriteGrantAction.tsx'
import css from './ZoteroSettingsForm.module.css'
import {
  CORE_RESEARCH_SOP_IDS,
  CORE_RESEARCH_WORKFLOW_IDS,
  workflowSops,
  type ResearchSkillId,
} from '../skills/research-stages.ts'

/** Field-editing actions, wired from the surface's card face. */
type ZoteroFormActions = Pick<SettingsFormActions, 'edit' | 'resetField'>

/** What the form body needs from its surface: copy, snapshot, and actions. */
interface ZoteroSettingsFormProps {
  /** Locale reader bound to the plugin dictionary. */
  t: (key: ZoteroLocaleKey) => string
  /** The card snapshot, from the surface's bound selector. */
  state: ZoteroCardState
  /** The form's staged-edit actions. */
  actions: ZoteroFormActions
  /** Live connectivity probe, for the write-grant row. */
  probe?: () => Promise<RemoteResult<ZoteroStatusView>>
  /** Revoke the persisted write grant, for the write-grant row. */
  revokeWriteGrant?: () => Promise<RemoteResult<ZoteroWriteGrantRevokeView>>
}

/**
 * Render the grouped general settings view.
 * @param props - copy, snapshot, and staged-edit actions.
 * @returns the grouped form view.
 */
export function ZoteroSettingsForm(props: ZoteroSettingsFormProps) {
  const { t, state, actions } = props
  const grant =
    props.probe !== undefined && props.revokeWriteGrant !== undefined
      ? { probe: props.probe, revoke: props.revokeWriteGrant }
      : undefined

  return (
    <>
      {FIELD_GROUPS.map(({ key, fields }) =>
        renderGroupSection(t, state, actions, key, fields, grant),
      )}
    </>
  )
}

function renderGroupSection(
  t: (key: ZoteroLocaleKey) => string,
  state: ZoteroCardState,
  actions: ZoteroFormActions,
  groupKey: GroupKey,
  fields: readonly VisibleFieldKey[],
  grant?: {
    readonly probe: () => Promise<RemoteResult<ZoteroStatusView>>
    readonly revoke: () => Promise<RemoteResult<ZoteroWriteGrantRevokeView>>
  },
): ReactNode {
  return (
    <section key={groupKey} className={css.group} aria-label={t(groupKey)}>
      <div className={css.groupHeader}>
        <h3 className={css.groupHeading}>{t(groupKey)}</h3>
        <p className={css.groupNote}>{t(`${groupKey}Desc`)}</p>
      </div>
      <div className={css.fields}>
        {fields
          .filter((key) => key !== 'researchSkills')
          .map((key) => field(t, state, actions, key))}
        {groupKey === 'groupResearch' && researchSkillChoices(t, state, actions)}
        {groupKey === 'groupWrite' && grant !== undefined && (
          <WriteGrantAction t={t} probe={grant.probe} revoke={grant.revoke} />
        )}
      </div>
    </section>
  )
}

const RESEARCH_SKILL_COPY = {
  'paper-digest': { label: 'researchSkill_paperDigest', hint: 'researchSkill_paperDigestHint' },
  'evidence-synthesis': {
    label: 'researchSkill_evidenceSynthesis',
    hint: 'researchSkill_evidenceSynthesisHint',
  },
  'manuscript-reference-audit': {
    label: 'researchSkill_referenceAudit',
    hint: 'researchSkill_referenceAuditHint',
  },
  'library-governance': {
    label: 'researchSkill_libraryGovernance',
    hint: 'researchSkill_libraryGovernanceHint',
  },
  'targeted-search': {
    label: 'researchSkill_targetedSearch',
    hint: 'researchSkill_targetedSearchHint',
  },
  'literature-screening': {
    label: 'researchSkill_literatureScreening',
    hint: 'researchSkill_literatureScreeningHint',
  },
  'deep-reading': { label: 'researchSkill_deepReading', hint: 'researchSkill_deepReadingHint' },
  'method-reconstruction': {
    label: 'researchSkill_methodReconstruction',
    hint: 'researchSkill_methodReconstructionHint',
  },
  'data-extraction': {
    label: 'researchSkill_dataExtraction',
    hint: 'researchSkill_dataExtractionHint',
  },
  'scientific-qa': { label: 'researchSkill_scientificQa', hint: 'researchSkill_scientificQaHint' },
  'contradictory-evidence': {
    label: 'researchSkill_contradictoryEvidence',
    hint: 'researchSkill_contradictoryEvidenceHint',
  },
  'research-gap-hypothesis': {
    label: 'researchSkill_researchGap',
    hint: 'researchSkill_researchGapHint',
  },
  'critical-appraisal': {
    label: 'researchSkill_criticalAppraisal',
    hint: 'researchSkill_criticalAppraisalHint',
  },
  'review-synthesis': {
    label: 'researchSkill_reviewSynthesis',
    hint: 'researchSkill_reviewSynthesisHint',
  },
  'systematic-review': {
    label: 'researchSkill_systematicReview',
    hint: 'researchSkill_systematicReviewHint',
  },
  'research-proposal': {
    label: 'researchSkill_researchProposal',
    hint: 'researchSkill_researchProposalHint',
  },
  'manuscript-writing': {
    label: 'researchSkill_manuscriptWriting',
    hint: 'researchSkill_manuscriptWritingHint',
  },
  'peer-review': { label: 'researchSkill_peerReview', hint: 'researchSkill_peerReviewHint' },
  'cross-study-analysis': {
    label: 'researchSkill_crossStudyAnalysis',
    hint: 'researchSkill_crossStudyAnalysisHint',
  },
  'research-workflow': {
    label: 'researchSkill_researchCoordinator',
    hint: 'researchSkill_researchCoordinatorHint',
  },
} as const satisfies Record<
  ResearchSkillId,
  { readonly label: ZoteroLocaleKey; readonly hint: ZoteroLocaleKey }
>

/**
 * Render the SOP and workflow checkboxes. Selecting a workflow adds its
 * required stage SOPs; deselecting the workflow keeps those SOPs selected.
 */
function researchSkillChoices(
  t: (key: ZoteroLocaleKey) => string,
  state: ZoteroCardState,
  actions: ZoteroFormActions,
): ReactNode {
  let selected: string[] = []
  try {
    const value: unknown = JSON.parse(state.researchSkills.text)
    if (Array.isArray(value)) selected = value.filter((id): id is string => typeof id === 'string')
  } catch {
    /* invalid drafts remain visible through the form validation state */
  }
  const disabled = !state.writable || state.saving || state.researchEnabled.text !== 'true'
  const toggle = (id: ResearchSkillId, checked: boolean): void => {
    let next = checked ? [...new Set([...selected, id])] : selected.filter((value) => value !== id)
    if (checked) {
      const required = workflowSops(id)
        .filter((stage) => !stage.optional)
        .map((stage) => stage.sop)
      next = [...new Set([...next, ...required])]
    }
    actions.edit('researchSkills', JSON.stringify(next))
  }
  const requiredSops = new Set(
    selected.flatMap((id) =>
      workflowSops(id)
        .filter((stage) => !stage.optional)
        .map((stage) => stage.sop),
    ),
  )
  const effectiveSelection = new Set([...selected, ...requiredSops])
  return (
    <div className={css.skillChoices}>
      <p>{t('researchSopGroup')}</p>
      {CORE_RESEARCH_SOP_IDS.map((id) =>
        researchSkillOption(id, t, effectiveSelection, disabled, requiredSops.has(id), toggle),
      )}
      <p>{t('researchWorkflowGroup')}</p>
      <p className={css.skillGroupHint}>{t('researchWorkflowGroupHint')}</p>
      {CORE_RESEARCH_WORKFLOW_IDS.map((id) =>
        researchSkillOption(id, t, effectiveSelection, disabled, false, toggle),
      )}
    </div>
  )
}

function researchSkillOption(
  id: ResearchSkillId,
  t: (key: ZoteroLocaleKey) => string,
  selected: ReadonlySet<string>,
  disabled: boolean,
  required: boolean,
  toggle: (id: ResearchSkillId, checked: boolean) => void,
): ReactNode {
  const copy = RESEARCH_SKILL_COPY[id]
  return (
    <div key={id} className={css.skillOption}>
      <Checkbox
        label={t(copy.label)}
        checked={selected.has(id)}
        disabled={disabled || required}
        title={required ? t('researchSkillRequiredHint') : undefined}
        onChange={(checked) => toggle(id, checked)}
      />
      <p>{t(copy.hint)}</p>
      <p
        className={
          required
            ? css.skillDependency
            : `${css.skillDependency} ${css.skillDependencyPlaceholder}`
        }
        aria-hidden={!required}
      >
        {required ? t('researchSkillRequiredHint') : '\u00a0'}
      </p>
    </div>
  )
}

/**
 * One field control bound to the form's state and actions.
 * @param t - locale reader.
 * @param state - the card snapshot.
 * @param actions - staged-edit actions.
 * @param key - the field key, naming both the copy and the state member.
 * @returns the labelled control.
 */
function field(
  t: (key: ZoteroLocaleKey) => string,
  state: ZoteroCardState,
  actions: ZoteroFormActions,
  key: VisibleFieldKey,
): ReactNode {
  if (key === 'researchSkills') return null
  const shared = {
    overriddenLabel: t('overridden'),
    resetLabel: t('reset'),
    // Disabled while the Host is read-only **or** a save is crossing the wire:
    // SettingsFormModel.save() clears every staged draft on success, so an edit
    // typed during the round-trip would be dropped with them.
    disabled: !state.writable || state.saving,
    ...state[key],
    onEdit: (text: string) => {
      actions.edit(key, text)
    },
    onReset: () => {
      actions.resetField(key)
    },
  }
  if (BOOLEAN_FIELD_KEYS.has(key)) {
    return (
      <BooleanField
        key={key}
        label={t(key)}
        hint={t(`${key}Hint`)}
        risk={key === 'writeEnabled' || key === 'userWriteEnabled' ? writeRiskCopy(t) : undefined}
        {...shared}
      />
    )
  }
  return (
    <SettingsValueField
      key={key}
      id={`zotero-settings-${key}`}
      label={t(key)}
      hint={t(`${key}Hint`)}
      invalidLabel={t('invalidNumber')}
      numeric={NUMERIC_FIELD_KEYS.has(key)}
      {...shared}
    />
  )
}
