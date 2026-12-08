/**
 * Match a selected conversation text against the session's proved evidence.
 *
 * The host matches the complete source ledger for the authorized session.
 * @module dsh-zotero/sources/evidence-locate
 */
import { isEvidenceSource } from '../evidence-item.js';
import { clipUtf16Prefix } from '../utf16.js';
/** The minimum selected/passage length that can identify a source. */
export const EVIDENCE_LOCATE_MIN_CHARS = 12;
/** The most candidates one action shows. */
export const EVIDENCE_LOCATE_MAX_CANDIDATES = 5;
export function evidenceLocation(evidence, matchedField, excerpt) {
    const { source, attachmentRef, start, end } = evidence;
    if (source === 'fulltext' && evidence.artifact !== undefined) {
        if (start === undefined || end === undefined || start >= end)
            return undefined;
        const { artifactId, fingerprint } = evidence.artifact;
        return { source: 'parsed', attachmentRef, artifactId, fingerprint, start, end };
    }
    switch (source) {
        case 'annotation':
            return {
                source,
                attachmentRef,
                matchedField,
                pageLabel: evidence.pageLabel,
                position: attachmentRef === undefined ? undefined : evidence.position,
            };
        case 'note':
            return { source, noteVersion: evidence.noteVersion, ...notePassageRange(start, excerpt) };
        case 'fulltext':
            return {
                source,
                attachmentRef: attachmentRef ?? evidence.sourceRef,
                ...(start !== undefined && end !== undefined && start < end ? { start, end } : {}),
            };
        case 'abstract':
            return { source };
    }
}
export function passagePreview(text, query) {
    return passageExcerpt(text, query).preview;
}
export function passageExcerpt(text, query) {
    const index = text.toLowerCase().indexOf(query.toLowerCase());
    let from = index < 0 ? 0 : Math.min(Math.max(0, index - 160), Math.max(0, text.length - 2_000));
    if (from > 0 && text.charCodeAt(from) >= 0xdc00 && text.charCodeAt(from) <= 0xdfff)
        from -= 1;
    const preview = clipUtf16Prefix(text.slice(from), 2_000);
    return {
        offset: from,
        preview: { text: preview, previewTruncated: preview.length !== text.length },
    };
}
/** Return the source-relative range of the preview shown for a note. */
export function notePassageRange(start, excerpt) {
    if (start === undefined)
        return {};
    return {
        start: start + excerpt.offset,
        end: start + excerpt.offset + excerpt.preview.text.length,
    };
}
export function passageKey(candidate) {
    return JSON.stringify([
        candidate.sourceRef,
        candidate.artifactId,
        candidate.noteVersion,
        candidate.start,
        candidate.end,
        candidate.position,
        candidate.matchedField,
        candidate.text,
    ]);
}
function normalized(text) {
    return text.replace(/\s+/gu, ' ').trim().toLowerCase();
}
/**
 * Find projection evidence for one selected conversation text.
 * @param workspace - the session's `zoteroSources` view.
 * @param text - the selected text.
 * @param limit - maximum candidates to return.
 * @returns matching passages, the most specific first.
 */
export function locateProjectionEvidence(workspace, text, limit = EVIDENCE_LOCATE_MAX_CANDIDATES) {
    const query = normalized(text);
    if (query.length < EVIDENCE_LOCATE_MIN_CHARS)
        return [];
    const seen = new Set();
    const candidates = [];
    for (const source of workspace.sources) {
        for (const evidence of source.evidence) {
            const evidenceSource = evidence.source;
            if (!isEvidenceSource(evidenceSource))
                continue;
            const fields = [
                { kind: 'text', value: evidence.text, truncated: evidence.previewTruncated },
                {
                    kind: 'comment',
                    value: evidence.commentPreview,
                    truncated: evidence.commentPreviewTruncated,
                },
            ];
            for (const field of fields) {
                if (!field.value)
                    continue;
                const passage = normalized(field.value);
                if (passage.length < EVIDENCE_LOCATE_MIN_CHARS)
                    continue;
                const contains = passage.includes(query);
                if (!contains && !query.includes(passage))
                    continue;
                const excerpt = passageExcerpt(field.value, text);
                const { preview } = excerpt;
                const location = evidenceLocation({ ...evidence, source: evidenceSource }, field.kind, excerpt);
                if (location === undefined)
                    continue;
                const candidate = {
                    ref: source.ref,
                    sourceRef: evidence.sourceRef,
                    ...location,
                    ...(source.title === undefined ? {} : { title: clipUtf16Prefix(source.title, 500) }),
                    ...preview,
                    previewTruncated: preview.previewTruncated || field.truncated === true,
                    ...(evidence.matchKind === undefined ? {} : { matchKind: evidence.matchKind }),
                };
                const key = passageKey(candidate);
                if (seen.has(key))
                    continue;
                seen.add(key);
                candidates.push({
                    ...candidate,
                    // A passage that contains the whole selection is more specific than one
                    // the selection happens to contain.
                    score: contains
                        ? passage.length - query.length
                        : 10_000 + (query.length - passage.length),
                });
            }
        }
    }
    return candidates
        .sort((left, right) => left.score - right.score)
        .slice(0, Math.max(0, limit))
        .map(({ score: _score, ...candidate }) => candidate);
}
//# sourceMappingURL=evidence-locate.js.map