/**
 * Common contracts, descriptors, and helpers shared across scholarly tools.
 */
import { spilledNoticeOf } from '../../spill.js';
import { asRecord, asString } from '../../json.js';
import { researchSource } from '../../sources/research-model.js';
import { identityKeysOf } from '../normalize.js';
import { presentationMetaBytes, MAX_PRESENTATION_META_BYTES } from '../../presentation-meta.js';
/** One bounded, model-readable Scholarly receipt. Text remains the human rendering. */
export const SCHOLARLY_TEXT_OUTPUT_DESCRIPTOR = {
    schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
            text: { type: 'string', required: true },
            papers: { type: 'array', items: { type: 'object', additionalProperties: true } },
            citations: { type: 'array', items: { type: 'object', additionalProperties: true } },
            checks: { type: 'array', items: { type: 'object', additionalProperties: true } },
            document: { type: 'object', additionalProperties: true },
            issues: { type: 'array', items: { type: 'string' } },
            cardFacts: { type: 'object', additionalProperties: true },
            indexCoverage: { type: 'array', items: { type: 'object', additionalProperties: true } },
            anchor: { type: 'object', additionalProperties: true },
            skipped: { type: 'array', items: { type: 'integer' } },
            spill: {
                type: 'object',
                additionalProperties: false,
                properties: {
                    locator: { type: 'string', required: true },
                    bytes: { type: 'integer', required: true },
                    retrievalHint: { type: 'string', required: true },
                },
            },
        },
    },
    presentationMeta: (_args, value) => scholarlyPresentation(value),
    render: (_args, value) => {
        const text = value.text;
        // A result whose body does not already carry the handle gets the
        // persisted-spill notice: the complete content is at the locator, and the
        // byte count is stated in the harness spelling a spill-aware reader knows.
        const recovery = value.spill !== undefined && !text.includes(value.spill.locator)
            ? spilledNoticeOf(value.spill, value.spill.bytes)
            : '';
        return [{ type: 'text', text: `${text}${recovery}` }];
    },
};
export function scholarlyPresentation(value) {
    const facts = scholarlyResearchFacts(value);
    if (value.cardFacts === undefined)
        return facts;
    const { text: _text, ...details } = value;
    const meta = { ...facts, card: { version: 1, ...(value.cardFacts ?? {}) } };
    const inline = { ...meta, cardData: toCleanJsonRecord(details) };
    return presentationMetaBytes(inline) <= MAX_PRESENTATION_META_BYTES ? inline : meta;
}
function paperKeys(paper) {
    const keys = identityKeysOf({
        doi: asString(paper['doi']),
        arxiv: asString(paper['arxiv']),
        pmid: asString(paper['pmid']),
        pmcid: asString(paper['pmcid']),
    });
    const aliases = [asString(paper['openalex']), asString(paper['s2'])].filter((id) => Boolean(id));
    return [...new Set([...keys, ...aliases])];
}
export function scholarlyResearchFacts(value) {
    const rows = [];
    for (const edge of value.citations ?? []) {
        rows.push({
            kind: 'citation',
            ref: edge['ref'],
            targetRef: edge['targetRef'],
            direction: edge['direction'],
        });
    }
    for (const paper of (value.papers ?? []).slice(0, 20)) {
        const identifiers = paperKeys(paper);
        const ref = identifiers[0] ?? asString(paper['title'])?.slice(0, 400);
        if (ref === undefined)
            continue;
        rows.push({
            kind: 'metadata',
            ref,
            identifiers,
            identityStatus: identifiers.length ? 'identified' : 'title-only',
            text: asString(paper['title'])?.slice(0, 400),
        });
        const abstract = asString(paper['abstract']);
        if (abstract)
            rows.push({
                kind: 'abstract',
                ref,
                identifiers,
                identityStatus: identifiers.length ? 'identified' : 'title-only',
                text: abstract.slice(0, 600),
                truncated: abstract.length > 600,
            });
    }
    for (const check of value.checks ?? []) {
        const ref = asString(check['doi']) ?? asString(check['raw']);
        const paper = asRecord(check['foundPaper']);
        if (ref !== undefined)
            rows.push({
                kind: 'check',
                ref,
                retraction: check['retracted'] === true ? 'reported' : 'unknown',
                locator: asString(check['verdict']),
                text: [
                    check['retracted'] === true ? 'Retraction reported' : undefined,
                    Array.isArray(paper?.['sources'])
                        ? paper['sources'].filter((item) => typeof item === 'string').join(', ')
                        : undefined,
                ]
                    .filter(Boolean)
                    .join(' · ') || undefined,
            });
    }
    const document = value.document;
    const ref = asString(document?.['id']);
    if (ref !== undefined) {
        const passages = document?.['passages'];
        const pieces = Array.isArray(passages)
            ? passages.map(asRecord)
            : [
                {
                    text: document?.['text'],
                    start: document?.['sourceStart'],
                    end: document?.['sourceEnd'],
                },
            ];
        const parsed = asRecord(document?.['provenance']);
        for (const piece of pieces) {
            const text = asString(piece?.['text']);
            if (text === undefined)
                continue;
            rows.push({
                kind: 'fulltext',
                ref,
                text: text.slice(0, 1200),
                truncated: text.length > 1200,
                start: piece?.['start'],
                end: piece?.['end'],
                locator: asString(document?.['source'])?.slice(0, 512),
                provider: asString(document?.['provider']),
                artifactId: asString(parsed?.['artifactId']),
                fingerprint: asString(parsed?.['fingerprint']),
                previewEnd: typeof piece?.['start'] === 'number'
                    ? piece['start'] + Math.min(1200, text.length)
                    : undefined,
            });
        }
    }
    const schema = researchSource.omit({ id: true, callId: true });
    const researchSources = [];
    let bytes = 0;
    for (const row of rows.slice(0, 20)) {
        const parsed = schema.safeParse(row);
        if (!parsed.success)
            continue;
        const compact = toCleanJsonRecord(parsed.data);
        bytes += Buffer.byteLength(JSON.stringify(compact)) + 1;
        if (bytes > 6000)
            break;
        researchSources.push(compact);
    }
    return {
        ...(value.papers && { researchReturned: value.papers.length }),
        ...(researchSources.length > 0 && { researchSources }),
        ...(researchSources.length < rows.length && {
            researchSourcesOmitted: rows.length - researchSources.length,
        }),
    };
}
/**
 * Recursively clean an object into pure JsonValue by removing undefined entries.
 */
function toCleanJsonValue(value) {
    if (value === null ||
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean') {
        return value;
    }
    if (Array.isArray(value)) {
        return value.filter((v) => v !== undefined).map(toCleanJsonValue);
    }
    if (typeof value === 'object') {
        const res = {};
        for (const [k, v] of Object.entries(value)) {
            if (v !== undefined) {
                res[k] = toCleanJsonValue(v);
            }
        }
        return res;
    }
    return null;
}
export function toCleanJsonRecord(item) {
    return toCleanJsonValue(item);
}
export function toCleanJsonRecords(items) {
    return items.map(toCleanJsonRecord);
}
//# sourceMappingURL=common.js.map