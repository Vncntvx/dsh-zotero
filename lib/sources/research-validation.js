import { RESEARCH_DOMAIN_PROFILES, } from './research-model.js';
/** Allowed outputs and capabilities for registered leaf SOPs. */
export const RESEARCH_SOP_CONTRACTS = {
    'targeted-search': {
        outputs: ['SearchManifest', 'LiteratureSet'],
        tools: ['zotero_search', 'scholarly_search'],
        optionalComponent: 'scholarly',
        fallback: 'Search the currently available Zotero library and report that external index coverage is absent.',
    },
    'literature-screening': {
        outputs: ['LiteratureSet'],
        tools: ['zotero_get_batch', 'zotero_retrieve'],
        fallback: 'Screen supplied metadata and mark decisions pending when eligibility cannot be checked.',
    },
    'deep-reading': {
        outputs: ['ClaimEvidenceMap'],
        tools: ['zotero_get', 'zotero_retrieve'],
        fallback: 'Use abstracts or annotations and mark inaccessible methods and results as gaps.',
    },
    'method-reconstruction': {
        outputs: ['MethodProtocol'],
        tools: ['zotero_get', 'zotero_retrieve'],
        fallback: 'Return located steps and mark missing critical parameters as unavailable.',
    },
    'data-extraction': {
        outputs: ['ExtractionTable'],
        tools: ['zotero_retrieve'],
        fallback: 'Record explicit missing-value states for unavailable fields.',
    },
    'scientific-qa': {
        outputs: ['ClaimEvidenceMap'],
        tools: ['zotero_search', 'zotero_retrieve'],
        fallback: 'Answer from supplied or local evidence and state the coverage boundary.',
    },
    'contradictory-evidence': {
        outputs: ['ClaimEvidenceMap'],
        tools: ['zotero_retrieve'],
        fallback: 'Separate unmatched conditions and leave unresolved conflicts open.',
    },
    'research-gap-hypothesis': {
        outputs: ['ResearchGapMap'],
        tools: ['zotero_search', 'zotero_retrieve'],
        fallback: 'Limit gap statements to the recorded search scope and avoid global novelty claims.',
    },
    'critical-appraisal': {
        outputs: ['CriticalAppraisal'],
        tools: ['zotero_get', 'zotero_retrieve'],
        fallback: 'Assess only reported design details and mark unreported criteria unclear.',
    },
    'review-synthesis': {
        outputs: ['ManuscriptDraft'],
        tools: [],
        fallback: 'Draft only claims covered by the supplied evidence map and leave unsupported claims unresolved.',
    },
    'paper-digest': {
        outputs: ['EvidenceSet'],
        tools: ['zotero_get', 'zotero_retrieve', 'zotero_export'],
        fallback: 'Provide an abstract-only digest when full text is unavailable and label that coverage.',
    },
    'evidence-synthesis': {
        outputs: ['ClaimEvidenceMap'],
        tools: ['zotero_get_batch', 'zotero_retrieve', 'zotero_search_parsed', 'scholarly_read'],
        optionalComponent: 'enrichment',
        optionalExternalComponent: 'scholarly',
        fallback: 'Use bounded local retrieval when parsed search or external full text is unavailable.',
    },
    'manuscript-reference-audit': {
        outputs: ['AuditReport'],
        tools: ['zotero_match_references', 'zotero_retrieve', 'scholarly_verify'],
        optionalComponent: 'scholarly',
        fallback: 'Reconcile against the local library and label external identity or registry checks unavailable.',
    },
    'library-governance': {
        outputs: ['AuditReport'],
        tools: ['zotero_browse', 'zotero_search'],
        writes: true,
        fallback: 'Return a read-only difference report when writes are disabled or not approved.',
    },
    'research-landscape': {
        outputs: ['LiteratureSet', 'SearchManifest'],
        tools: ['scholarly_search', 'scholarly_get'],
        requiredComponent: 'scholarly',
        fallback: 'Map only the locally searchable collection and label external coverage unavailable.',
    },
    'citation-lineage': {
        outputs: ['LiteratureSet'],
        tools: ['scholarly_get', 'scholarly_citations'],
        requiredComponent: 'scholarly',
        fallback: undefined,
    },
    'publication-integrity': {
        outputs: ['AuditReport'],
        tools: ['scholarly_verify', 'scholarly_get'],
        requiredComponent: 'scholarly',
        fallback: undefined,
    },
    'literature-intake': {
        outputs: ['AuditReport'],
        tools: ['scholarly_verify', 'zotero_match_references', 'zotero_batch_items'],
        requiredComponent: 'scholarly',
        writes: true,
        fallback: 'Prepare a proposal from user-supplied verified metadata; defer external verification and any write that lacks required approval.',
    },
};
export function researchSopContractOf(sop) {
    return Object.hasOwn(RESEARCH_SOP_CONTRACTS, sop)
        ? RESEARCH_SOP_CONTRACTS[sop]
        : undefined;
}
const decisions = new Set(['include', 'exclude', 'pending', 'duplicate']);
const missing = new Set(['not-reported', 'unavailable', 'not-applicable']);
const present = (value) => typeof value === 'string' && value.trim() !== '';
const textual = new Set(['abstract', 'annotation', 'fulltext']);
export function validateResearchRows(value, rows, index, gate, explicitSop) {
    const stageId = value.stage.slice(value.stage.lastIndexOf('/') + 1).replace(/^zotero-/, '');
    const inferredSop = !value.stage.includes('/') && researchSopContractOf(stageId) ? stageId : undefined;
    const sop = explicitSop?.replace(/^zotero-/, '') ?? inferredSop;
    const contract = sop && researchSopContractOf(sop);
    if (sop && !contract)
        return `Unknown research leaf SOP ${sop}.`;
    if (contract && !contract.outputs.includes(value.kind))
        return `SOP ${sop} cannot produce ${value.kind}.`;
    const completed = value.status === 'complete';
    const evidenceKinds = new Set([
        'EvidenceSet',
        'MethodProtocol',
        'ExtractionTable',
        'CriticalAppraisal',
        'ClaimEvidenceMap',
        'ResearchGapMap',
        'ManuscriptDraft',
    ]);
    const requiredFields = {
        'paper-digest': ['ref'],
        'literature-screening': ['inputId', 'decision', 'reason', 'ruleRevision'],
        'evidence-synthesis': ['claimId', 'endpoint', 'comparability'],
        'deep-reading': ['claimId'],
        'scientific-qa': ['claimId'],
        'contradictory-evidence': ['claimId', 'endpoint', 'comparability'],
        'research-gap-hypothesis': [
            'scope',
            'prediction',
            'alternative',
            'falsifier',
            'verificationDesign',
        ],
        'critical-appraisal': ['criterion', 'judgment', 'reason'],
        'review-synthesis': ['section', 'claimIds'],
        'manuscript-reference-audit': ['subjectId', 'verdict', 'reason'],
        'publication-integrity': ['inputId', 'verdict', 'checkedAt', 'registry'],
        'literature-intake': ['inputId', 'ref', 'verdict'],
        'library-governance': ['subjectId', 'verdict', 'reason'],
        'citation-lineage': ['ref', 'targetRef', 'direction'],
    };
    const hasValue = (value) => value !== null &&
        value !== undefined &&
        (typeof value !== 'string' || value.trim() !== '') &&
        (!Array.isArray(value) || value.length > 0);
    if (value.kind === 'ResearchQuestion' && completed) {
        const protocol = rows.get('protocol')?.fields;
        if (!protocol ||
            !present(protocol['question']) ||
            !present(protocol['scope']) ||
            !present(protocol['workflow']))
            return 'A complete ResearchQuestion requires protocol question, scope and workflow fields.';
        if (protocol['profile'] !== undefined &&
            (typeof protocol['profile'] !== 'string' ||
                !RESEARCH_DOMAIN_PROFILES.includes(protocol['profile'])))
            return `Unknown profile. Choose from ${RESEARCH_DOMAIN_PROFILES.join(', ')}.`;
        if ((protocol['searchLimit'] !== undefined &&
            (typeof protocol['searchLimit'] !== 'number' ||
                !Number.isInteger(protocol['searchLimit']) ||
                protocol['searchLimit'] < 1 ||
                protocol['searchLimit'] > 100)) ||
            (protocol['readLimit'] !== undefined &&
                (typeof protocol['readLimit'] !== 'number' ||
                    !Number.isInteger(protocol['readLimit']) ||
                    protocol['readLimit'] < 1 ||
                    protocol['readLimit'] > 500)))
            return 'ResearchQuestion searchLimit must be 1–100 and readLimit must be 1–500.';
        for (const field of [
            'discipline',
            'researchParadigm',
            'appraisalCriteria',
            'outputRequirements',
        ])
            if (protocol[field] !== undefined && !present(protocol[field]))
                return `ResearchQuestion ${field} must be a non-empty string.`;
    }
    if (contract) {
        for (const [id, row] of rows) {
            const required = gate === 'response' && sop === 'review-synthesis'
                ? ['issueId']
                : (requiredFields[sop] ?? []);
            const missingField = completed
                ? required.find((field) => !hasValue(row.fields[field]))
                : undefined;
            if (missingField)
                return `Complete ${sop} row ${id} requires ${missingField}.`;
            if (evidenceKinds.has(value.kind) && !row.origin)
                return `Evidence row ${id} requires an explicit origin.`;
            if (evidenceKinds.has(value.kind) &&
                (row.origin === 'author-report' || row.origin === 'author-interpretation') &&
                !(row.sources ?? []).some(({ sourceId }) => {
                    const source = index.source(sourceId, index.originSessionId(value.artifactId));
                    if (!source ||
                        !source.text ||
                        !['abstract', 'annotation', 'fulltext'].includes(source.kind))
                        return false;
                    return (source.kind === 'abstract' ||
                        source.pageLabel !== undefined ||
                        source.locator !== undefined ||
                        source.start !== undefined ||
                        source.position !== undefined);
                }))
                return `Author-attributed row ${id} requires located source text.`;
            if (evidenceKinds.has(value.kind) &&
                (row.origin === 'agent-inference' || row.origin === 'hypothesis') &&
                !(row.sources ?? []).some(({ sourceId }) => {
                    const source = index.source(sourceId, index.originSessionId(value.artifactId));
                    return Boolean(source?.text &&
                        textual.has(source.kind) &&
                        (source.kind === 'abstract' ||
                            source.pageLabel !== undefined ||
                            source.locator !== undefined ||
                            source.start !== undefined ||
                            source.position !== undefined));
                }))
                return `Inference row ${id} requires located supporting or limiting text.`;
        }
    }
    if (gate === 'verification' &&
        value.status === 'complete' &&
        [...rows.values()].some(({ fields }) => !present(fields['scope']) ||
            !present(fields['prediction']) ||
            !present(fields['alternative']) ||
            !present(fields['falsifier']) ||
            !present(fields['verificationDesign'])))
        return 'A complete research proposal requires scope, prediction, alternative, falsifier and verificationDesign for every hypothesis.';
    const protocolId = value.stage.slice(0, value.stage.lastIndexOf('/'));
    const protocol = value.inputs.find(({ artifactId }) => artifactId === protocolId);
    const protocolRows = protocol && index.get(protocol.artifactId, protocol.revision)?.rows;
    const upstream = (stage) => value.inputs.flatMap((input) => {
        const snapshot = index.get(input.artifactId, input.revision);
        if (snapshot?.commit.stage !== `${protocolId}/${stage}`)
            return [];
        return [...snapshot.rows].filter(([id]) => !input.rowIds || input.rowIds.includes(id));
    });
    const expected = new Set();
    const seen = new Set();
    if (gate === 'screen') {
        if (!present(protocolRows?.get('protocol')?.fields['eligibility']))
            return 'Define eligibility in the protocol before screening.';
        // Screening qualifies the whole candidate set, so a narrowed input fails.
        const candidate = value.inputs.find((input) => index.get(input.artifactId, input.revision)?.commit.stage ===
            `${protocol?.artifactId}/candidates`);
        if (candidate?.rowIds)
            return 'Screening requires the whole candidate set.';
        for (const [id] of upstream('candidates'))
            expected.add(id);
    }
    if (gate === 'extraction') {
        if (value.status === 'complete' &&
            value.inputs.some((input) => input.rowIds &&
                index.get(input.artifactId, input.revision)?.commit.stage === `${protocolId}/screen`))
            return 'Complete extraction requires the whole screening revision.';
        const requiredFields = protocolRows?.get('protocol')?.fields['extractionFields'];
        if (!Array.isArray(requiredFields) || !requiredFields.length || !requiredFields.every(present))
            return 'Define extractionFields in the protocol before extracting data.';
        for (const [, row] of upstream('screen'))
            if (row.fields['decision'] === 'include' && present(row.fields['inputId']))
                for (const field of requiredFields)
                    expected.add(JSON.stringify([row.fields['inputId'], field]));
    }
    if (gate === 'draft') {
        for (const [, row] of [...upstream('compare'), ...upstream('claims')])
            if (present(row.fields['claimId']))
                expected.add(row.fields['claimId']);
    }
    if (gate === 'audit') {
        if (value.status === 'complete' &&
            value.inputs.some((input) => {
                const stage = index.get(input.artifactId, input.revision)?.commit.stage;
                return input.rowIds && (stage === `${protocolId}/write` || stage === `${protocolId}/draft`);
            }))
            return 'Complete citation audit requires the whole draft revision.';
        for (const [, row] of [...upstream('write'), ...upstream('draft')])
            for (const claim of Array.isArray(row.fields['claimIds']) ? row.fields['claimIds'] : [])
                if (present(claim))
                    expected.add(claim);
    }
    if (gate === 'response') {
        for (const [, row] of protocolRows ?? [])
            if (present(row.fields['issueId']))
                expected.add(row.fields['issueId']);
    }
    const sourceRows = [...upstream('search'), ...upstream('landscape')];
    const calls = new Set(sourceRows.map(([, row]) => row.fields['callId']));
    const observations = (row) => (row.sources ?? []).flatMap(({ sourceId }) => {
        const source = index.source(sourceId, index.originSessionId(value.artifactId));
        return source ? [source] : [];
    });
    if (contract && value.kind === 'SearchManifest') {
        for (const [id, row] of rows)
            if (row.origin !== 'system-observation' && row.origin !== 'user')
                return `Search manifest row ${id} requires system-observation or user origin.`;
    }
    if (contract && value.kind === 'MethodProtocol') {
        for (const [id, row] of rows) {
            const { fields } = row;
            if (!hasValue(fields['procedure']) && !hasValue(fields['parameter']))
                return `Method row ${id} requires a procedure or parameter.`;
            if (!hasValue(fields['order']))
                return `Method row ${id} requires its observed step order.`;
            if (hasValue(fields['parameter'])) {
                const state = fields['availability'];
                if (!['reported', 'not-reported', 'unavailable', 'not-applicable'].includes(String(state)))
                    return `Method parameter row ${id} requires an explicit availability state.`;
                if (state === 'reported' && (!hasValue(fields['value']) || !row.sources?.length))
                    return `Reported method parameter row ${id} requires a value and source.`;
                if (state !== 'reported' && fields['value'] != null)
                    return `Missing method parameter row ${id} cannot contain a value.`;
            }
        }
    }
    const use = (id, allowRepeat = false) => {
        if (!present(id) || !expected.has(id) || (!allowRepeat && seen.has(id)))
            return false;
        seen.add(id);
        return true;
    };
    for (const [id, row] of rows) {
        const { fields, origin } = row;
        if ((origin === 'author-report' || origin === 'author-interpretation') &&
            !observations(row).some(({ kind, text }) => text && textual.has(kind)))
            return `Author attribution in row ${id} requires an observed abstract, annotation or full-text passage.`;
        if (origin === 'import') {
            if (!present(fields['originalArtifactId']) ||
                !present(fields['originalRevision']) ||
                !/^[0-9a-f]{64}$/i.test(fields['originalRevision']) ||
                !present(fields['originalRowId']))
                return `Imported row ${id} requires explicit original artifact, revision and row coordinates.`;
            if (value.status === 'complete' &&
                !observations(row).some((source) => present(fields['ref']) &&
                    source.ref === fields['ref'] &&
                    (source.identityStatus !== 'title-only' || (source.text && textual.has(source.kind)))))
                return `Imported row ${id} awaits local verification.`;
        }
        if (value.kind === 'SearchManifest' && (gate === 'manifest' || sop !== undefined)) {
            const attempt = present(fields['callId']) ? index.searches.get(fields['callId']) : undefined;
            if (!attempt ||
                !present(fields['query']) ||
                !present(fields['database']) ||
                !present(fields['coverage']) ||
                (attempt.query !== undefined && attempt.query !== fields['query']) ||
                (attempt.failed
                    ? fields['coverage'] !== 'failed' || fields['returned'] != null
                    : attempt.returned !== undefined && attempt.returned !== fields['returned']))
                return `Search manifest row ${id} must match an observed search attempt and its coverage.`;
        }
        if (gate === 'candidates' &&
            (!present(fields['ref']) ||
                (!observations(row).some(({ ref, callId }) => ref === fields['ref'] && calls.has(callId)) &&
                    origin !== 'user')))
            return `Candidate ${id} requires its observed ref or user-supplied corpus provenance.`;
        if (contract && sop === 'targeted-search' && value.kind === 'LiteratureSet') {
            const observedSearch = observations(row).some(({ callId }) => index.searches.has(callId));
            if (!present(fields['ref']) ||
                !present(fields['reason']) ||
                (origin !== 'user' && origin !== 'import' && !observedSearch))
                return `Search candidate ${id} requires an observed ref, match rationale and search or user provenance.`;
        }
        if (contract && sop === 'research-landscape' && value.kind === 'LiteratureSet') {
            if (!present(fields['ref']) ||
                !present(fields['theme']) ||
                !present(fields['reason']) ||
                (!row.sources?.length && origin !== 'user'))
                return `Landscape entry ${id} requires a ref, theme, selection rationale and source.`;
        }
        if (contract && sop === 'literature-screening') {
            const decision = fields['decision'];
            const ruleInput = value.inputs.find((input) => index.get(input.artifactId, input.revision)?.commit.kind === 'ResearchQuestion');
            if (!decisions.has(decision) ||
                !present(fields['reason']) ||
                (decision === 'duplicate' && !present(fields['duplicateOf'])) ||
                (ruleInput !== undefined && fields['ruleRevision'] !== ruleInput.revision))
                return `Screening row ${id} requires a valid decision, reason and canonical duplicate target when applicable.`;
            if (origin !== 'agent-inference' && origin !== 'user' && origin !== 'import')
                return `Screening row ${id} requires agent-inference, user or import origin.`;
            if (origin === 'agent-inference' && !row.sources?.length)
                return `Screening row ${id} requires the observed material used for its decision.`;
        }
        if (gate === 'screen') {
            const decision = fields['decision'];
            if (!use(fields['inputId']) ||
                !decisions.has(decision) ||
                !present(fields['reason']) ||
                fields['ruleRevision'] !== protocol?.revision ||
                (decision === 'pending' && value.status === 'complete'))
                return `Screening row ${id} requires a unique candidate, current rule revision, decision and reason.`;
            if (decision === 'duplicate' &&
                (!present(fields['duplicateOf']) ||
                    fields['duplicateOf'] === fields['inputId'] ||
                    ![...rows.values()].some(({ fields: other }) => other['inputId'] === fields['duplicateOf'] && other['decision'] !== 'duplicate')))
                return `Screening row ${id} requires a different, canonical candidate for the duplicate.`;
        }
        if (gate === 'extraction' || value.stage === 'zotero-data-extraction') {
            const state = fields['availability'];
            if (!present(fields['field']) ||
                (gate === 'extraction' && !use(JSON.stringify([fields['inputId'], fields['field']]))) ||
                !((missing.has(state) && fields['value'] == null) ||
                    (state === 'reported' &&
                        fields['value'] != null &&
                        (origin === 'user' ||
                            observations(row).some((source) => source.text &&
                                textual.has(source.kind) &&
                                (!fields['ref'] || fields['ref'] === source.ref)))))) {
                return `Extraction row ${id} requires a requested field, an observed value or an explicit missing-value state.`;
            }
            if (fields['normalizedValue'] != null &&
                (!present(fields['conversion']) || !present(fields['unit'])))
                return `Extraction row ${id} requires the raw unit and conversion rule.`;
        }
        if (gate === 'compare' ||
            (contract && (sop === 'evidence-synthesis' || sop === 'contradictory-evidence'))) {
            const comparison = fields['comparability'];
            if (!present(fields['claimId']) ||
                !present(fields['endpoint']) ||
                !['comparable', 'separate', 'insufficient'].includes(String(comparison)) ||
                (comparison === 'comparable' ? !present(fields['group']) : !present(fields['limitations'])))
                return `Comparison row ${id} requires a claim, endpoint and documented comparability.`;
        }
        if (gate === 'draft' &&
            (!present(fields['section']) ||
                !Array.isArray(fields['claimIds']) ||
                !fields['claimIds'].length ||
                fields['claimIds'].some((claim) => !use(claim, true))))
            return `Draft row ${id} requires a section and claims from the input map.`;
        if (gate === 'audit' &&
            (!use(fields['subjectId']) ||
                !['supported', 'partial', 'unsupported', 'unverified'].includes(String(fields['verdict'])) ||
                !present(fields['reason']) ||
                (fields['verdict'] === 'supported' &&
                    !observations(row).some(({ text, kind }) => text && textual.has(kind)))))
            return `Audit row ${id} requires a known claim, verdict, reason and observed evidence for support.`;
        if (contract &&
            sop === 'manuscript-reference-audit' &&
            (!['supported', 'partial', 'unsupported', 'unverified'].includes(String(fields['verdict'])) ||
                !present(fields['reason']) ||
                (fields['verdict'] === 'supported' &&
                    !observations(row).some(({ text, kind }) => text && textual.has(kind)))))
            return `Citation audit row ${id} requires a verdict, reason and observed text for supported claims.`;
        if (gate === 'response' && (!use(fields['issueId']) || !present(row.text)))
            return `Response row ${id} requires a current issue ID and response text.`;
        if (contract &&
            sop === 'citation-lineage' &&
            (!['citations', 'references', 'related'].includes(String(fields['direction'])) ||
                (fields['direction'] !== 'related' && !present(fields['relation'])) ||
                !observations(row).some(({ kind }) => kind === 'citation')))
            return `Citation edge ${id} requires an observed direction and citation source.`;
        if (contract && sop === 'citation-lineage' && origin !== 'system-observation')
            return `Citation edge ${id} requires system-observation origin.`;
        if (contract && sop === 'publication-integrity') {
            const verdicts = new Set(['VERIFIED', 'CHECK', 'NOT FOUND', 'UNVERIFIED']);
            if (!verdicts.has(String(fields['verdict'])) || !observations(row).length)
                return `Integrity row ${id} requires a registry verdict and its observed check source.`;
        }
        if (contract &&
            sop === 'literature-intake' &&
            !['proposed', 'imported', 'duplicate', 'deferred', 'unverified'].includes(String(fields['verdict'])))
            return `Intake row ${id} requires an explicit proposed, imported, duplicate, deferred or unverified verdict.`;
        if (contract &&
            (sop === 'deep-reading' || sop === 'scientific-qa' || sop === 'contradictory-evidence') &&
            !present(fields['claim']) &&
            !present(row.text))
            return `Claim row ${id} requires a claim statement.`;
        if (contract &&
            sop === 'contradictory-evidence' &&
            !['apparent', 'remaining', 'insufficient'].includes(String(fields['conflictStatus'])))
            return `Contradiction row ${id} requires conflictStatus apparent, remaining or insufficient.`;
        if (contract && sop === 'review-synthesis') {
            const claimIds = Array.isArray(fields['claimIds']) ? fields['claimIds'] : [];
            const inputClaims = new Set(value.inputs.flatMap((input) => {
                const snapshot = index.get(input.artifactId, input.revision);
                if (snapshot?.commit.kind !== 'ClaimEvidenceMap')
                    return [];
                return [...snapshot.rows.values()].flatMap(({ fields: inputFields }) => present(inputFields['claimId']) ? [inputFields['claimId']] : []);
            }));
            if (claimIds.some((claim) => typeof claim !== 'string' || !inputClaims.has(claim)))
                return `Draft row ${id} references a claim outside its supplied evidence map.`;
        }
        if (contract &&
            fields['availability'] !== undefined &&
            missing.has(fields['availability']) &&
            fields['value'] != null)
            return `Row ${id} cannot contain a value marked ${String(fields['availability'])}.`;
    }
    if (contract && sop === 'literature-screening' && completed) {
        const candidates = value.inputs.flatMap((input) => {
            const snapshot = index.get(input.artifactId, input.revision);
            if (snapshot?.commit.kind !== 'LiteratureSet')
                return [];
            return [...snapshot.rows.keys()].filter((id) => !input.rowIds || input.rowIds.includes(id));
        });
        if (candidates.length === 0)
            return 'Complete screening requires a supplied candidate LiteratureSet.';
        const candidateIds = new Set(candidates);
        const decisions = new Set();
        for (const { fields } of rows.values()) {
            const inputId = fields['inputId'];
            if (!present(inputId) || !candidateIds.has(inputId))
                return 'Screening output references an ID outside the supplied candidate set.';
            if (decisions.has(inputId))
                return `Screening output repeats candidate ${inputId}.`;
            decisions.add(inputId);
        }
        const omitted = candidates.find((id) => !decisions.has(id));
        if (omitted !== undefined)
            return `Screening output is missing candidate ${omitted}.`;
    }
    if (gate === 'screen' ||
        (value.status === 'complete' &&
            (gate === 'extraction' || gate === 'audit' || gate === 'response'))) {
        const firstMissing = [...expected].find((id) => !seen.has(id));
        if (firstMissing !== undefined)
            return `Missing output for ${firstMissing}. Record an explicit pending or missing-value row where applicable.`;
    }
    if (gate === 'compare' ||
        (contract && (sop === 'evidence-synthesis' || sop === 'contradictory-evidence'))) {
        const groups = new Map();
        for (const { fields } of rows.values()) {
            if (fields['comparability'] !== 'comparable')
                continue;
            const group = fields['group'];
            const endpoint = fields['endpoint'];
            if (groups.has(group) && groups.get(group) !== endpoint)
                return 'Comparison groups cannot mix endpoints.';
            groups.set(group, endpoint);
        }
    }
    return undefined;
}
//# sourceMappingURL=research-validation.js.map