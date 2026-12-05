import { researchSopContractOf } from '../sources/research-validation.js';
export const RESEARCH_LEAF_SOPS = [
    'targeted-search',
    'literature-screening',
    'deep-reading',
    'method-reconstruction',
    'data-extraction',
    'scientific-qa',
    'contradictory-evidence',
    'research-gap-hypothesis',
    'critical-appraisal',
    'review-synthesis',
    'paper-digest',
    'evidence-synthesis',
    'manuscript-reference-audit',
    'library-governance',
    'research-landscape',
    'citation-lineage',
    'publication-integrity',
    'literature-intake',
];
const leafSops = new Set(RESEARCH_LEAF_SOPS);
export function isResearchLeafSop(name) {
    return leafSops.has(name.replace(/^zotero-/, ''));
}
const from = (stage, partial, optional) => ({
    stage,
    ...(partial && { partial }),
    ...(optional && { optional }),
});
const search = {
    id: 'search',
    sop: 'targeted-search',
    requires: [],
    produces: 'SearchManifest',
    optional: true,
    gate: 'manifest',
};
const candidates = {
    id: 'candidates',
    sop: 'targeted-search',
    requires: [],
    inputs: [from('search', true, true)],
    produces: 'LiteratureSet',
    gate: 'candidates',
};
const screen = {
    id: 'screen',
    sop: 'literature-screening',
    requires: ['candidates'],
    produces: 'LiteratureSet',
    gate: 'screen',
};
const appraise = {
    id: 'appraise',
    sop: 'critical-appraisal',
    requires: ['screen'],
    inputs: [from('screen', true)],
    produces: 'CriticalAppraisal',
};
const extract = {
    id: 'extract',
    sop: 'data-extraction',
    requires: ['screen'],
    inputs: [from('screen', true)],
    produces: 'ExtractionTable',
    gate: 'extraction',
};
export const workflows = {
    'systematic-review': {
        description: 'Conduct a systematic literature review with a protocol, eligibility screening, appraisal, synthesis and citation audit. Use for method-documented reviews of a research question.',
        condition: 'Freeze eligibility, required extraction fields and scope before discovery. A user-supplied corpus is a scoped alternative. Describe actual coverage and use the systematic-review label only when its methodological conditions were met. Claim meta-analysis only after running and checking the statistical analysis.',
        stages: [
            search,
            candidates,
            screen,
            appraise,
            extract,
            {
                id: 'compare',
                sop: 'evidence-synthesis',
                requires: ['extract', 'appraise'],
                inputs: [from('extract', true), from('appraise', true)],
                produces: 'ClaimEvidenceMap',
                gate: 'compare',
            },
            {
                id: 'write',
                sop: 'review-synthesis',
                requires: ['compare'],
                inputs: [from('compare', true)],
                produces: 'ManuscriptDraft',
                gate: 'draft',
            },
            {
                id: 'audit',
                sop: 'manuscript-reference-audit',
                requires: ['write'],
                inputs: [from('write', true)],
                produces: 'AuditReport',
                gate: 'audit',
            },
        ],
    },
    'research-proposal': {
        description: 'Build a research proposal that connects a field map and open disagreements to hypotheses and verification designs. Use for planning new studies beyond simply identifying a gap.',
        condition: 'Record the sources checked when discussing novelty, competing explanations, and observations that could overturn each hypothesis. User-supplied anchor papers can replace landscape discovery.',
        stages: [
            {
                id: 'landscape',
                sop: 'research-landscape',
                requires: [],
                produces: 'SearchManifest',
                optional: true,
            },
            {
                id: 'lineage',
                sop: 'citation-lineage',
                requires: [],
                inputs: [from('landscape', true, true)],
                produces: 'LiteratureSet',
                optional: true,
            },
            {
                id: 'read',
                sop: 'deep-reading',
                requires: [],
                inputs: [from('landscape', true, true), from('lineage', true, true)],
                produces: 'ClaimEvidenceMap',
            },
            {
                id: 'contrast',
                sop: 'contradictory-evidence',
                requires: ['read'],
                inputs: [from('read', true)],
                produces: 'ClaimEvidenceMap',
                optional: true,
            },
            {
                id: 'hypothesize',
                sop: 'research-gap-hypothesis',
                requires: ['read'],
                inputs: [from('read', true), from('contrast', true, true)],
                produces: 'ResearchGapMap',
                gate: 'verification',
            },
        ],
    },
    'manuscript-writing': {
        description: 'Prepare or revise a manuscript with evidence-backed claims and a citation audit, using supplied research results. Use when the requested final deliverable is a manuscript or section draft.',
        condition: 'Use the user’s actual results and writing scope. Label user findings separately from literature. Leave placeholders for missing data.',
        stages: [
            search,
            {
                id: 'claims',
                sop: 'scientific-qa',
                requires: [],
                inputs: [from('search', true, true)],
                produces: 'ClaimEvidenceMap',
            },
            {
                id: 'draft',
                sop: 'review-synthesis',
                requires: ['claims'],
                inputs: [from('claims', true)],
                produces: 'ManuscriptDraft',
                gate: 'draft',
            },
            {
                id: 'audit',
                sop: 'manuscript-reference-audit',
                requires: ['draft'],
                inputs: [from('draft', true)],
                produces: 'AuditReport',
                gate: 'audit',
            },
        ],
    },
    'peer-review': {
        description: 'Review a manuscript or address reviewer comments with issue-by-issue judgments, revision suggestions and reply drafts. Use when the requested output includes a peer review or response to reviewers.',
        condition: 'Put each reviewer or review question in the protocol as a row with issueId. Say a revision was made only when its location is available in the supplied revised manuscript.',
        stages: [
            { id: 'appraise', sop: 'critical-appraisal', requires: [], produces: 'CriticalAppraisal' },
            {
                id: 'citations',
                sop: 'manuscript-reference-audit',
                requires: [],
                produces: 'AuditReport',
                optional: true,
            },
            search,
            {
                id: 'response',
                sop: 'review-synthesis',
                requires: ['appraise'],
                inputs: [from('appraise', true), from('citations', true, true), from('search', true, true)],
                produces: 'ManuscriptDraft',
                gate: 'response',
            },
        ],
    },
    'cross-study-analysis': {
        description: 'Compare experimental data across studies, starting with eligibility, methods and structured extraction. Use for a cross-study dataset or condition-aware comparison beyond a supplied evidence matrix.',
        condition: 'Define required extraction fields. Retain raw units and conversion rules. Separate non-comparable effects and explain exclusion from comparative groups.',
        stages: [
            search,
            candidates,
            screen,
            {
                id: 'methods',
                sop: 'method-reconstruction',
                requires: ['screen'],
                inputs: [from('screen', true)],
                produces: 'MethodProtocol',
            },
            extract,
            {
                id: 'compare',
                sop: 'evidence-synthesis',
                requires: ['extract', 'methods'],
                inputs: [from('extract', true), from('methods', true)],
                produces: 'ClaimEvidenceMap',
                gate: 'compare',
            },
            {
                id: 'contrast',
                sop: 'contradictory-evidence',
                requires: ['compare'],
                inputs: [from('compare', true)],
                produces: 'ClaimEvidenceMap',
                optional: true,
            },
        ],
    },
};
export function workflowOf(name) {
    if (typeof name !== 'string')
        return undefined;
    const id = name.replace(/^zotero-/, '');
    return Object.hasOwn(workflows, id) ? workflows[id] : undefined;
}
function inputsOf(stage) {
    return stage.inputs ?? stage.requires.map((required) => from(required));
}
export function validateResearchStages(name, definitions) {
    const stages = new Map(definitions.map((stage) => [stage.id, stage]));
    const pending = new Set(stages.keys());
    if (stages.size !== definitions.length)
        throw new Error(`Duplicate research stage in ${name}.`);
    for (const stage of definitions) {
        if (!isResearchLeafSop(stage.sop))
            throw new Error(`Unknown research leaf SOP ${stage.sop} in ${name}.`);
        const contract = researchSopContractOf(stage.sop.replace(/^zotero-/, ''));
        if (!contract?.outputs.includes(stage.produces))
            throw new Error(`Research stage ${name}/${stage.id} declares ${stage.produces}, which ${stage.sop} cannot produce.`);
        if (new Set(stage.requires).size !== stage.requires.length)
            throw new Error(`Duplicate research dependency in ${name}/${stage.id}.`);
        const inputDependencies = inputsOf(stage).map(({ stage }) => stage);
        if (new Set(inputDependencies).size !== inputDependencies.length)
            throw new Error(`Duplicate research dependency in ${name}/${stage.id}.`);
        const dependencies = [...new Set([...stage.requires, ...inputDependencies])];
        for (const dependency of dependencies)
            if (!stages.has(dependency))
                throw new Error(`Invalid research dependency ${dependency} in ${name}/${stage.id}.`);
    }
    while (pending.size > 0) {
        const ready = [...pending].filter((id) => {
            const stage = stages.get(id);
            return [...stage.requires, ...inputsOf(stage).map(({ stage }) => stage)].every((dependency) => !pending.has(dependency));
        });
        if (ready.length === 0)
            throw new Error(`Invalid research stage dependencies in ${name}.`);
        for (const id of ready)
            pending.delete(id);
    }
}
for (const [name, workflow] of Object.entries(workflows))
    validateResearchStages(name, workflow.stages);
export function describeStages(workflow, artifacts, protocol) {
    return workflow.stages.map((stage) => {
        const forStage = (id, kind) => artifacts.filter((item) => item.stage === `${protocol}/${id}` && item.kind === kind);
        const saved = forStage(stage.id, stage.produces);
        const inputs = inputsOf(stage).map((requirement) => {
            const required = requirement.stage;
            const results = forStage(required, workflow.stages.find(({ id }) => id === required).produces);
            const options = results
                .filter((item) => item.status === 'complete' || (item.status === 'partial' && requirement.partial))
                .map((item) => ({ artifactId: item.id, revision: item.heads[0] }));
            return {
                ...requirement,
                required,
                options,
                needed: !requirement.optional || options.length > 0,
            };
        });
        return {
            ...stage,
            sop: `zotero-${stage.sop}`,
            inputs,
            missing: inputs
                .filter(({ needed, options }) => needed && options.length === 0)
                .map(({ required }) => required),
            ...(saved.length > 1 && { competingArtifacts: saved.map(({ id }) => id) }),
            ...(saved[0] && { saved: saved[0] }),
        };
    });
}
export function workflowStatus(stages) {
    if (stages.some(({ saved }) => saved?.status === 'waiting-user'))
        return 'waiting-user';
    if (stages.some(({ saved, competingArtifacts }) => competingArtifacts || saved?.status === 'conflict' || saved?.status === 'needs-review'))
        return 'needs-review';
    if (stages.some(({ saved, optional }) => !optional && saved?.status === 'blocked'))
        return 'blocked';
    if (stages.every(({ saved, optional }) => saved?.status === 'complete' || (optional && (!saved || saved.status === 'skipped'))))
        return 'complete';
    if (stages.some(({ saved }) => saved?.status === 'complete' || saved?.status === 'partial'))
        return 'partial';
    return 'active';
}
export function validateResearchStage(value, index) {
    const slash = value.stage.lastIndexOf('/');
    if (slash < 1)
        return undefined;
    const protocol = value.stage.slice(0, slash);
    const stageId = value.stage.slice(slash + 1);
    const question = index.get(protocol);
    const workflowName = question?.rows.get('protocol')?.fields['workflow'];
    const workflow = workflowOf(workflowName) ??
        (workflowName === 'custom' && question?.commit.workflowPlan
            ? {
                description: 'Custom research workflow',
                condition: '',
                stages: question.commit.workflowPlan,
            }
            : undefined);
    if (!workflow || question?.commit.kind !== 'ResearchQuestion')
        return 'Save a protocol row naming the workflow.';
    const stage = describeStages(workflow, index.summaries(), protocol).find(({ id }) => id === stageId);
    if (!stage || stage.produces !== value.kind)
        return 'This artifact does not satisfy the named workflow stage.';
    if (stage.competingArtifacts)
        return 'This stage has competing artifact IDs. Review their rows and start a revised protocol.';
    if (stage.saved && stage.saved.id !== value.artifactId)
        return `Continue stage ${stageId} using artifact ${stage.saved.id}.`;
    if (!value.inputs.some((input) => input.artifactId === protocol &&
        input.revision === question.commit.revision &&
        !input.rowIds))
        return 'Supply the exact current protocol revision as a whole-artifact input.';
    if (value.status === 'skipped' && (!stage.optional || !value.gaps.length))
        return 'Only optional stages with a reason may be skipped.';
    if (value.status !== 'complete' && value.status !== 'partial')
        return undefined;
    if (stage.gate === 'response' &&
        ![...question.rows.values()].some(({ fields }) => typeof fields['issueId'] === 'string'))
        return 'Define review issues with stable issue IDs in the protocol.';
    for (const { required, needed, options } of stage.inputs)
        if (needed &&
            !options.some((option) => value.inputs.some((input) => input.artifactId === option.artifactId &&
                (input.revision === option.revision || index.isCurrentInput(input)))))
            return `Supply the settled input revision for stage ${required}.`;
    if (value.status === 'complete' &&
        stage.inputs.some(({ options, optional }) => !optional &&
            options.some(({ artifactId }) => value.inputs.some((input) => input.artifactId === artifactId && index.get(artifactId)?.commit.status === 'partial'))) &&
        !value.gaps.length)
        return 'Record the upstream limits inherited by this completed stage in gaps.';
    return index.validateRows(value, stage.gate, stage.sop);
}
//# sourceMappingURL=research-stages.js.map