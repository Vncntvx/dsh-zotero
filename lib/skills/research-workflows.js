import { ToolArgsError } from '@deepseek-ai/dsh-tools';
import { describeStages, isResearchLeafSop, RESEARCH_LEAF_SOPS, validateResearchStages, workflowOf, workflows, workflowStatus, } from './research-stages.js';
export { validateResearchStage, validateResearchStages } from './research-stages.js';
export { RESEARCH_DOMAIN_PROFILES } from '../sources/research-model.js';
import { researchSopContractOf } from '../sources/research-validation.js';
import { EXAMPLE_REF } from './definition.js';
const localRead = {
    tool: 'zotero_retrieve',
    args: {
        ref: EXAMPLE_REF,
        mode: 'evidence',
        query: 'primary outcome methods sample size',
        passages: 4,
    },
    purpose: 'Find bounded evidence for a specific question in an observed local item',
};
const localSearch = {
    tool: 'zotero_search',
    args: { query: 'primary outcome research method', limit: 8 },
    purpose: 'Run one bounded search using the question and its terminology',
};
const newSops = [
    [
        'targeted-search',
        'Find candidate papers that match a defined research question and explicit constraints. Return a query manifest and candidate set.',
        'SearchManifest',
        'Freeze the question and limits. Translate each concept into a small set of controlled terms and synonyms. Use local search and Scholarly only if visible. Record actual queries, filters, source failures and why each candidate matches. Leave unresolved coverage visible.',
    ],
    [
        'literature-screening',
        'Apply explicit eligibility criteria to a supplied candidate set. Return one traceable decision per input.',
        'LiteratureSet',
        'Freeze the rule revision. Separate duplicates from exclusions, inspect title and abstract first, escalate uncertain decisions once, and leave unreadable records pending. Count includes, excludes, pending and duplicates against the input total.',
    ],
    [
        'deep-reading',
        'Trace how one paper establishes its main claims. Return an argument and evidence map with limitations.',
        'ClaimEvidenceMap',
        'Identify the central claims and the experiment or derivation for each. Locate methods and results independently. Mark whether the passage is an observation, an author explanation or your inference. Report inaccessible sections.',
    ],
    [
        'method-reconstruction',
        'Reconstruct the procedure or algorithm reported by one paper. Return ordered steps, parameters and gaps.',
        'MethodProtocol',
        'Extract prerequisites, controls and documented steps in order. Cite the source of each critical setting. Separate published values from missing or inaccessible settings. Mark the protocol blocked when a required parameter is unknown.',
    ],
    [
        'data-extraction',
        'Extract reported measurements or experimental parameters into a structured table with locations, units and conditions.',
        'ExtractionTable',
        'Freeze fields and data types before reading. Preserve raw value, unit, statistical definition, conditions and source. Mark not-reported, unavailable or not-applicable separately. Keep derived values and conversion rules apart from raw measurements.',
    ],
    [
        'scientific-qa',
        'Answer a bounded scientific question using supporting evidence, counterevidence and explicit scope.',
        'ClaimEvidenceMap',
        'State a testable question, seek direct evidence and at least one plausible counterexample where available. Separate reported facts from inference. Answer only within observed conditions and report uncertainties that could change the answer.',
    ],
    [
        'contradictory-evidence',
        'Explain a specific disagreement between papers. Return comparable conditions, remaining conflicts and possible explanations.',
        'ClaimEvidenceMap',
        'Match population, procedure, endpoints and units before comparing. Label apparent disagreement, remaining conflict or insufficient information. Separate evidence for each rival explanation from suggestions for verification.',
    ],
    [
        'research-gap-hypothesis',
        'Identify bounded research gaps and propose testable hypotheses, competing explanations and falsifying observations.',
        'ResearchGapMap',
        'Track the searched scope and unresolved questions. Tie each gap to evidence and any counterexamples. State a prediction and a practical falsifying observation. A missing search hit alone cannot establish novelty.',
    ],
    [
        'critical-appraisal',
        'Assess the reliability of a study design. Return criterion-level judgments with reasons and observed evidence.',
        'CriticalAppraisal',
        'Identify the design, compare its controls and measurement against the study question, assess possible bias and analysis, and judge the scope of the conclusion. Mark unclear reporting separately from observed flaws. Use reasoned judgments without a universal score.',
    ],
    [
        'review-synthesis',
        'Write an evidence-grounded review from a corpus and claim map. Return a draft with traceable support and gaps.',
        'ManuscriptDraft',
        'Record or inspect the claim map before drafting. Group conclusions by strength, conditions and counterevidence. Link section claims to the map and leave unsupported assertions in a gap list. Audit citations against sources after drafting.',
    ],
];
const strategy = {
    'targeted-search': {
        phases: ['Freeze search scope', 'Run bounded discovery', 'Reconcile and hand off'],
        boundary: 'Use landscape for topic coverage; screening for a fixed corpus.',
        scope: 'Identify the target population or object, outcome, date range and acceptable source types. Reuse prior queries only when they cover this scope.',
        verify: 'Return SearchManifest rows for actual attempts (query, database, filters, callId, returned, coverage), followed by candidate IDs and matching rationale.',
        stop: 'Stop once the relevance target is met, the scope is covered at the requested depth or three bounded discovery rounds are spent.',
        output: 'Return actual query attempts, candidate IDs, matching rationale, source coverage and unresolved search gaps. Do not claim exhaustive coverage or novelty from bounded search.',
        recipes: [
            localSearch,
            {
                tool: 'scholarly_search',
                args: { query: 'primary outcome research method', limit: 8 },
                requires: 'Scholarly visible',
                purpose: 'Search an external index with the same inclusion concepts',
            },
        ],
    },
    'literature-screening': {
        phases: ['Freeze corpus and rules', 'Classify each candidate', 'Reconcile decisions'],
        boundary: 'Use targeted search when candidates are not yet selected.',
        scope: 'Freeze candidate IDs and a rule revision before screening. Ask once if criteria are underspecified.',
        verify: 'Return one decision per candidate, including pending with reason. Duplicate rows point to a canonical candidate. Escalate only uncertain cases that can be resolved with text.',
        stop: 'Stop when candidate counts reconcile. Leave inaccessible eligibility evidence pending.',
        output: 'Return one include, exclude, duplicate or pending decision per input, with rule revision and reason. Reconcile counts to the frozen corpus and do not claim eligibility for unread records.',
        recipes: [localRead],
    },
    'deep-reading': {
        phases: ['Select claims and source', 'Trace claim evidence', 'Map limits and hand off'],
        boundary: 'Use paper digest for a brief; appraisal for study reliability.',
        scope: 'Identify the paper and target claims. Map the relevant methods, results, discussion and supplements.',
        verify: 'Connect each claim to supporting, limiting or refuting passages. Distinguish author observations, interpretations and your inferences.',
        stop: 'Stop when the target claims are mapped. Mark inaccessible methods, figures or supplements and respect the focused-read budget.',
        output: 'Return claim IDs linked to evidence and locators, label observation versus author interpretation versus inference, and state limitations and inaccessible sections. Do not claim uninspected coverage.',
        recipes: [localRead],
    },
    'method-reconstruction': {
        phases: [
            'Set reproducibility target',
            'Recover ordered procedure',
            'Check parameters and gaps',
        ],
        boundary: 'Use data extraction for reported quantities in a table.',
        scope: 'Locate the target method, materials or inputs, control conditions and reported code/data availability.',
        verify: 'Order steps, parameters, units and stop conditions with locations. Separate author-reported settings from optional adaptations the user supplied.',
        stop: 'A missing critical parameter blocks a reproducible protocol. Return all located steps and the missing information.',
        output: 'Return ordered steps, reported parameters, units, stop conditions and locators, with missing critical settings marked. Do not call the procedure reproducible when a required parameter is unknown.',
        recipes: [localRead],
    },
    'data-extraction': {
        phases: ['Freeze fields and units', 'Extract reported values', 'Reconcile coverage'],
        boundary: 'Use method reconstruction for ordered procedures.',
        scope: 'Freeze required fields, types and units. In a workflow enumerate each included candidate against the requested field matrix.',
        verify: 'Record raw values, units, availability, conditions and source. Record derived values and conversion rules separately.',
        stop: 'Finish once each included study and field has a reported value or an explicit missing state. Mark a limited pass partial.',
        output: 'Return the frozen field matrix with raw values, units, conditions, availability and locators; separate normalized values and conversion rules. Do not present derived values as reported measurements.',
        recipes: [localRead],
    },
    'scientific-qa': {
        phases: ['Bound the question', 'Test against evidence', 'State answer and uncertainty'],
        boundary: 'Use evidence synthesis for a fixed comparison matrix.',
        scope: 'State the question and plausible boundary conditions. Start with evidence the user already supplied.',
        verify: 'Return the answer, supporting and counterevidence, competing explanations and conditions that could change the answer.',
        stop: 'Stop when the available observations warrant a scoped answer or when uncertainty is the answer.',
        output: 'Return a scoped answer, supporting evidence, counterevidence, conditions and material uncertainty. Do not generalize beyond studied conditions or claim an unsearched counterexample absent.',
        recipes: [localRead, localSearch],
    },
    'contradictory-evidence': {
        phases: ['Name the disagreement', 'Match comparison conditions', 'Classify conflict'],
        boundary: 'Use evidence synthesis for general alignment.',
        scope: 'Name the conflicting claims and observed outcomes. Identify experiments or samples underlying them.',
        verify: 'Match definitions and units, retain separate groups when conditions differ and state each explanation with evidence or a suggested check.',
        stop: 'Stop when the mismatch is explained, a conflict remains under matched conditions or information is insufficient.',
        output: 'Return claims, matched and unmatched conditions, evidence for each explanation, remaining conflict and suggested verification. Do not label differing conditions a direct contradiction.',
        recipes: [localRead],
    },
    'research-gap-hypothesis': {
        phases: [
            'Bound the evidence base',
            'Locate supported gaps',
            'Test hypotheses against falsifiers',
        ],
        boundary: 'Use research proposal for a field map and study design.',
        scope: 'Freeze the coverage and time window where the gap is being assessed. Reuse prior comparisons and disagreements.',
        verify: 'Distinguish under-studied conditions, incompatible results and sparse evidence. Tie each hypothesis to a prediction, alternative and falsifier.',
        stop: 'Report a scoped uncertainty if evidence is insufficient to claim a gap. Do not infer global novelty from a bounded search.',
        output: 'Return searched scope, evidence-linked gap, prediction, alternative, falsifier and verification design. Do not claim global novelty from missing search hits.',
        recipes: [localRead],
    },
    'critical-appraisal': {
        phases: ['Set design and inference', 'Judge relevant criteria', 'Report reliability limits'],
        boundary: 'Use publication integrity for registry and retraction checks.',
        scope: 'Identify design, intended inference and comparison. Choose criterion families appropriate to the question and study.',
        verify: 'Give criterion-level judgments with evidence and reasons. Separate unclear reporting, observed limitation and indeterminate bias.',
        stop: 'Unreported methods remain unclear. Do not collapse judgments into a universal score.',
        output: 'Return design and intended inference, criterion judgments with observed reasons, and separate unclear reporting from observed flaws. Do not imply unreported methods were absent or reduce judgments to one score.',
        recipes: [localRead],
    },
    'review-synthesis': {
        phases: ['Set claim map and scope', 'Draft supported sections', 'Audit and hand off'],
        boundary: 'Use systematic review when a reproducible screening protocol is required.',
        scope: 'Inspect or build the claim map before writing. Align claim IDs, sections, audience and review scope.',
        verify: 'Write sections against the claim map and preserve boundary conditions, counterevidence and source links. Pass exact draft revision to the audit.',
        stop: 'Return supported sections and unresolved gaps. Leave unsupported claims outside the draft.',
        output: 'Return requested draft sections linked to claim IDs, followed by unsupported assertions and gaps. Do not say citations were audited until source checking is complete.',
        recipes: [],
    },
};
export const NEW_RESEARCH_SOPS = newSops.map(([name, description, kind, instruction]) => {
    const { boundary, scope, verify, stop, recipes, phases } = strategy[name];
    return {
        name: `zotero-${name}`,
        component: 'core',
        description: `${description} ${boundary}`,
        whenToUse: `${description} ${boundary}`,
        produces: [kind, ...(name === 'targeted-search' ? ['LiteratureSet'] : [])],
        phases: [
            { name: phases[0], instruction: scope },
            { name: phases[1], instruction },
            { name: phases[2], instruction: verify },
        ],
        recipes,
        failureModes: [
            stop,
            'Keep unresolved inputs pending and report observed coverage; use partial only when the available rows remain traceable.',
        ],
        output: `${strategy[name].output} Record ${kind} with stable row IDs.`,
    };
});
const artifactFields = {
    ResearchQuestion: [
        'question',
        'scope',
        'eligibility',
        'workflow',
        'profile',
        'discipline',
        'researchParadigm',
        'appraisalCriteria',
        'outputRequirements',
        'searchLimit',
        'readLimit',
        'extractionFields',
        'issueId',
    ],
    SearchManifest: ['query', 'database', 'filters', 'callId', 'returned', 'coverage'],
    LiteratureSet: [
        'ref',
        'inputId',
        'ruleRevision',
        'decision',
        'reason',
        'duplicateOf',
        'theme',
        'targetRef',
        'direction',
        'relation',
    ],
    EvidenceSet: ['ref', 'scope', 'coverage'],
    MethodProtocol: ['order', 'procedure', 'parameter', 'value', 'unit', 'availability'],
    ExtractionTable: [
        'ref',
        'inputId',
        'field',
        'value',
        'unit',
        'availability',
        'conditions',
        'normalizedValue',
        'conversion',
    ],
    CriticalAppraisal: ['criterion', 'judgment', 'reason'],
    ClaimEvidenceMap: [
        'claimId',
        'claim',
        'answer',
        'endpoint',
        'group',
        'comparability',
        'conflictStatus',
        'explanation',
        'limitations',
    ],
    ResearchGapMap: ['scope', 'prediction', 'alternative', 'falsifier', 'verificationDesign'],
    ManuscriptDraft: ['section', 'claimIds', 'issueId'],
    AuditReport: ['subjectId', 'verdict', 'reason', 'revisionAdvice'],
};
const profiles = {
    general: {
        fields: [],
        reading: 'Question, method, result and limitations.',
        appraisal: 'Judge support relative to the stated claim and study design.',
    },
    'natural-sciences': {
        fields: ['observation', 'measurementError', 'calibration'],
        reading: 'Track controls, instrument and conditions.',
        appraisal: 'Check measurement error, replication and calibration.',
    },
    'materials-chemistry': {
        fields: ['preparation', 'composition', 'testConditions'],
        reading: 'Track composition, thermal history and characterization.',
        appraisal: 'Check comparable test conditions and sample preparation.',
    },
    biomedicine: {
        fields: ['population', 'endpoint', 'followUp'],
        reading: 'Track population, comparator and endpoint definition.',
        appraisal: 'Use design-specific bias and precision; distinguish surrogate and clinical outcomes.',
    },
    computing: {
        fields: ['datasetSplit', 'baseline', 'metric', 'compute'],
        reading: 'Track dataset splits, baseline configuration and evaluation protocol.',
        appraisal: 'Check leakage, matched compute and reproducibility artifacts.',
    },
    engineering: {
        fields: ['operatingConditions', 'tolerance', 'failureMode'],
        reading: 'Track operating envelope, validation setup and failures.',
        appraisal: 'Check uncertainty and extrapolation across operating conditions.',
    },
    'social-sciences': {
        fields: ['sampling', 'identificationAssumptions', 'measure'],
        reading: 'Track sampling, operational definitions and context.',
        appraisal: 'Check measurement validity and assumptions underlying causal interpretation.',
    },
};
export const RESEARCH_WORKFLOWS = Object.entries(workflows).map(([id, workflow]) => ({
    name: `zotero-${id}`,
    source: 'runtime',
    description: workflow.description,
    invocation: { modelInvocable: true, userInvocable: false },
    metadata: { component: 'core', workflow: true },
    content: [
        'Run stages in dependency order. Missing required inputs block entry; accepted partial inputs carry their gaps forward. Record each output with exact source revisions.',
        `Create or resume a ResearchQuestion with a stable ID and a row named "protocol" with fields question, scope and workflow="zotero-${id}". Record profile, discipline, researchParadigm, appraisalCriteria and outputRequirements when supplied. That row may set searchLimit and readLimit after the user agrees to a larger scope. Call zotero_research guide with the protocol ID. For each eligible stage, load the exact leaf skill if available and use guide with the chosen discipline and output kind. Request missing material decisions with ask_user_question when available or in the conversation. Record artifacts with stage "<protocol ID>/<stage ID>" and exact input revisions, including the whole protocol in each stage. Pass activate=true to guide when starting or resuming a turn. Save skips and reasons. Read the current status and unresolved inputs from guide. Reuse valid revisions, preserve partial work, and ask when user input materially changes scope. Do not load other composite workflows.`,
        'When reporting a completed review, label which searched sources, eligibility decisions and critical appraisals substantiate it. Use a default limit of 3 discovery rounds with 8 candidates per round and a first reading batch of at most 12 papers. Use at most one focused query and one reformulation per paper unless a larger budget is explicitly agreed. Count failed attempts; do not loop on a failed or empty source.',
        workflow.condition,
        ...workflow.stages.map((stage) => `- ${stage.id}: ${stage.requires.length ? `after ${stage.requires.join(', ')}` : 'with protocol and scope fixed'}, run zotero-${stage.sop}; record ${stage.produces}, exact inputs and coverage${stage.optional ? '; reason required to skip' : ''}.`),
    ].join('\n\n'),
}));
export const RESEARCH_COORDINATOR_SKILL = {
    name: 'zotero-research-workflow',
    source: 'runtime',
    description: 'Coordinate a complex research request across existing SOPs and persist its validated stage plan and outputs.',
    invocation: { modelInvocable: true, userInvocable: false },
    metadata: { component: 'core', workflow: true, coordinator: true },
    content: [
        'Route by requested intent to one of the five named templates first. If the request spans their stages but has no matching name, ask which outcome and scope the user wants. Define a custom workflow only when none fits, with at most 20 stages, each using one registered leaf SOP, declared output kind and explicit dependencies. Never silently replace a multi-stage request with one SOP, nest a composite workflow or add loops.',
        'Create or resume a ResearchQuestion protocol with the selected workflow and stable scope. For a custom plan, use workflow="custom" and attach workflowPlan. Record supplied profile and constraints in the protocol row. Call zotero_research guide with protocol and scope="workspace". Activate the plan when starting or resuming, inspect current status, and invoke a leaf only when its required inputs are settled. Load that leaf Skill, pass exact protocol and upstream revisions, then record its output and status through guide.',
        'Missing required inputs, unresolved identity, absent approval and unverified writes block the dependent stage. Partial upstream evidence, limited coverage and unavailable optional sources may continue only with the limitation recorded. On empty results or tool failure, preserve completed work, mark the affected stage pending or partial, and do not repeat beyond the shared recorded budget. A revised plan creates a new protocol revision. Reuse compatible outputs and flag downstream work for review when inputs changed.',
        'At handoff, report completed stages and exact artifact revisions, remaining inputs, partial coverage and blocked stages. Downstream work reuses settled discovery and does not repeat it.',
    ].join('\n\n'),
};
function capabilityOf(sop, context) {
    const contract = researchSopContractOf(sop.replace(/^zotero-/, ''));
    if (!contract)
        return { status: 'unknown' };
    const components = context?.components;
    const missingRequired = contract.requiredComponent !== undefined &&
        components !== undefined &&
        !components.includes(contract.requiredComponent);
    const missingOptional = contract.optionalComponent !== undefined &&
        components !== undefined &&
        !components.includes(contract.optionalComponent);
    const missingExternal = contract.optionalExternalComponent !== undefined &&
        components !== undefined &&
        !components.includes(contract.optionalExternalComponent);
    const writeDisabled = contract.writes && context?.writeEnabled === false;
    const status = context === undefined
        ? 'not-checked'
        : missingRequired
            ? contract.fallback === undefined
                ? 'unavailable'
                : 'limited'
            : missingOptional || missingExternal || writeDisabled
                ? 'limited'
                : 'available';
    return {
        status,
        ...(contract.requiredComponent && { requiredComponent: contract.requiredComponent }),
        ...(contract.optionalComponent && { optionalComponent: contract.optionalComponent }),
        ...(contract.optionalExternalComponent && {
            optionalExternalComponent: contract.optionalExternalComponent,
        }),
        ...(contract.writes && {
            writeAccess: context?.writeEnabled === undefined
                ? 'check-at-execution'
                : context.writeEnabled
                    ? 'enabled-subject-to-approval'
                    : 'disabled',
        }),
        toolsToCheckInCurrentAgentScope: contract.tools,
        toolAccess: 'verify-each-tool-in-the-current-agent-scope',
        ...(contract.fallback && { fallback: contract.fallback }),
    };
}
export function researchGuide(sop, profile, kind, index, protocol, capabilities) {
    const protocolFields = protocol === undefined ? undefined : index?.get(protocol)?.rows.get('protocol')?.fields;
    const storedProfile = protocolFields?.['profile'];
    const resolvedProfile = profile ?? (typeof storedProfile === 'string' ? storedProfile : 'general');
    const selected = profiles[resolvedProfile];
    if (!Object.hasOwn(profiles, resolvedProfile) || selected === undefined)
        throw new ToolArgsError([`Unknown profile. Choose from ${Object.keys(profiles).join(', ')}.`]);
    const coordinator = sop.replace(/^zotero-/, '') === 'research-workflow';
    const protocolSnapshot = protocol === undefined ? undefined : index?.get(protocol);
    const protocolName = protocolSnapshot?.rows.get('protocol')?.fields['workflow'];
    const customStages = protocolSnapshot?.commit.workflowPlan;
    const workflow = workflowOf(protocolName) ??
        (protocolName === 'custom' && customStages
            ? { description: 'Custom research workflow', condition: '', stages: customStages }
            : workflowOf(sop));
    if (!workflow && !coordinator && !isResearchLeafSop(sop))
        throw new ToolArgsError([
            'Unknown research SOP or workflow. Choose an available research skill.',
        ]);
    if (protocolName === 'custom' && !customStages)
        throw new ToolArgsError(['Custom workflow protocol is missing its stage plan.']);
    if (protocolName === 'custom' && customStages) {
        try {
            validateResearchStages('custom', customStages);
        }
        catch (error) {
            throw new ToolArgsError([error instanceof Error ? error.message : 'Invalid custom workflow.']);
        }
    }
    if (coordinator && protocol !== undefined && protocolSnapshot === undefined)
        throw new ToolArgsError(['Research workflow protocol was not found in the selected scope.']);
    const artifacts = index?.summaries() ?? [];
    const stages = workflow &&
        describeStages(workflow, artifacts, protocol).map((stage) => ({
            ...stage,
            capability: capabilityOf(stage.sop, capabilities),
        }));
    if (protocol !== undefined &&
        (!workflow ||
            (!coordinator && workflowOf(protocolName) !== workflow && protocolName !== 'custom')))
        throw new ToolArgsError(['Protocol belongs to another workflow.']);
    if (coordinator && protocol === undefined)
        return {
            sop,
            profile: resolvedProfile,
            templates: Object.keys(workflows).map((id) => `zotero-${id}`),
            leafSops: RESEARCH_LEAF_SOPS.map((id) => `zotero-${id}`),
            workflowPlan: 'For custom plans, attach workflowPlan to a ResearchQuestion commit.',
            availableComponents: capabilities?.components ?? 'not-checked',
            stages: undefined,
        };
    if (coordinator && protocolName === undefined)
        throw new ToolArgsError(['Research workflow protocol must define a recognized workflow.']);
    return {
        sop,
        profile: resolvedProfile,
        domainProfile: {
            profile: resolvedProfile,
            ...(typeof protocolFields?.['discipline'] === 'string' && {
                discipline: protocolFields['discipline'],
            }),
            ...(typeof protocolFields?.['researchParadigm'] === 'string' && {
                researchParadigm: protocolFields['researchParadigm'],
            }),
            ...(typeof protocolFields?.['appraisalCriteria'] === 'string' && {
                appraisalCriteria: protocolFields['appraisalCriteria'],
            }),
            ...(typeof protocolFields?.['outputRequirements'] === 'string' && {
                outputRequirements: protocolFields['outputRequirements'],
            }),
        },
        capability: capabilityOf(sop, capabilities),
        ...(kind === undefined ? {} : { kind }),
        fields: [
            ...new Set([
                'object',
                'conditions',
                'measurement',
                'evidenceLevel',
                ...selected.fields,
                ...(kind === undefined ? [] : artifactFields[kind]),
            ]),
        ],
        reading: selected.reading,
        appraisal: selected.appraisal,
        handoff: {
            change: {
                op: 'upsert',
                rowId: 'stable-id',
                row: { fields: {}, sources: [{ sourceId: 'from list sources' }] },
            },
            note: 'Substitute observed source IDs. Only include a direct quote when it matches the source text. Use origin="import" for an explicit handoff from another session, and put the original coordinates in fields.',
        },
        ...(stages === undefined
            ? {}
            : { stages, ...(protocol && { status: workflowStatus(stages) }) }),
    };
}
//# sourceMappingURL=research-workflows.js.map