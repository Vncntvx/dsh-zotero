/**
 * Normalize Zotero note, annotation, and attachment child rows.
 * @module dsh-zotero/normalize-children
 */
import { normalizeAttachmentRecord } from './attachments.js';
import { ZOTERO_UNEXPECTED, ZoteroError } from './errors.js';
import { asRecord, asString, isObjectKey } from './json.js';
import { refStringFor } from './refs.js';
import { normalizeTags, parentKeyOf, plainNoteText, resolveNormalizeContext, truncateText, recordVersionOf, } from './normalize-context.js';
const ALL_CHILD_KINDS = new Set(['note', 'annotation', 'attachment']);
export function normalizeNoteRecord(json, context, maxChars, includeVersion = false) {
    const resolved = resolveNormalizeContext(context);
    const record = asRecord(json);
    const key = asString(record?.key);
    if (key === undefined || !isObjectKey(key)) {
        throw new ZoteroError('Zotero returned a note without a valid object key.', ZOTERO_UNEXPECTED);
    }
    const data = asRecord(record?.data);
    const raw = plainNoteText(data?.note);
    const { text, truncated } = truncateText(raw, maxChars ?? raw.length);
    const parent = parentKeyOf(data);
    const version = includeVersion ? recordVersionOf(record?.version) : undefined;
    return {
        ref: refStringFor(resolved.library, 'item', key, resolved.serverId),
        text,
        truncated,
        ...(version === undefined ? {} : { version }),
        ...(parent !== undefined
            ? { parentRef: refStringFor(resolved.library, 'item', parent, resolved.serverId) }
            : {}),
    };
}
export function normalizeAnnotationRecord(json, context, includePosition = false) {
    const resolved = resolveNormalizeContext(context);
    const record = asRecord(json);
    const key = asString(record?.key);
    if (key === undefined || !isObjectKey(key)) {
        throw new ZoteroError('Zotero returned an annotation without a valid object key.', ZOTERO_UNEXPECTED);
    }
    const data = asRecord(record?.data);
    const comment = asString(data?.annotationComment);
    const color = asString(data?.annotationColor);
    const pageLabel = asString(data?.annotationPageLabel);
    const version = includePosition
        ? typeof record?.version === 'number' &&
            Number.isSafeInteger(record.version) &&
            record.version >= 0
            ? record.version
            : typeof data?.version === 'number' && Number.isSafeInteger(data.version) && data.version >= 0
                ? data.version
                : undefined
        : undefined;
    const position = includePosition ? annotationPositionOf(data?.annotationPosition) : undefined;
    const parent = parentKeyOf(data);
    return {
        ref: refStringFor(resolved.library, 'annotation', key, resolved.serverId),
        type: asString(data?.annotationType) ?? '',
        text: asString(data?.annotationText) ?? '',
        ...(comment !== undefined ? { comment } : {}),
        ...(color !== undefined ? { color } : {}),
        ...(pageLabel !== undefined ? { pageLabel } : {}),
        ...(version !== undefined ? { version } : {}),
        ...(includePosition && Array.isArray(data?.tags) ? { tags: normalizeTags(data) } : {}),
        ...(position === undefined ? {} : { position }),
        ...(parent !== undefined
            ? { parentRef: refStringFor(resolved.library, 'attachment', parent, resolved.serverId) }
            : {}),
    };
}
function annotationPositionOf(raw) {
    let position = raw;
    if (typeof raw === 'string') {
        try {
            position = JSON.parse(raw);
        }
        catch {
            return undefined;
        }
    }
    const record = asRecord(position);
    const { pageIndex, rects } = record ?? {};
    if (typeof pageIndex !== 'number' || !Number.isSafeInteger(pageIndex) || pageIndex < 0)
        return undefined;
    if (!Array.isArray(rects))
        return { pageIndex, rects: [] };
    const rectangles = rects.slice(0, 1024).flatMap((bounds) => {
        if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite))
            return [];
        const [left, bottom, right, top] = bounds;
        const width = Math.abs(right - left);
        const height = Math.abs(top - bottom);
        if (!Number.isFinite(width) || !Number.isFinite(height) || width === 0 || height === 0)
            return [];
        return [{ x: Math.min(left, right), y: Math.min(bottom, top), width, height }];
    });
    return { pageIndex, rects: rectangles };
}
function annotationSortIndex(row) {
    return asString(asRecord(asRecord(row)?.data)?.annotationSortIndex) ?? '';
}
export function partitionChildren(rows, context, noteMaxChars, kinds = ALL_CHILD_KINDS, includeEvidenceCoordinates = false) {
    const resolved = resolveNormalizeContext(context);
    const notes = [];
    const annotationRows = [];
    const attachments = [];
    for (const row of rows) {
        const itemType = asString(asRecord(asRecord(row)?.data)?.itemType);
        if (itemType === 'note') {
            if (kinds.has('note'))
                notes.push(normalizeNoteRecord(row, resolved, noteMaxChars, includeEvidenceCoordinates));
        }
        else if (itemType === 'annotation') {
            if (kinds.has('annotation'))
                annotationRows.push(row);
        }
        else if (itemType === 'attachment' && kinds.has('attachment')) {
            attachments.push(normalizeAttachmentRecord(row));
        }
    }
    annotationRows.sort((left, right) => {
        const leftIndex = annotationSortIndex(left);
        const rightIndex = annotationSortIndex(right);
        return leftIndex < rightIndex ? -1 : leftIndex > rightIndex ? 1 : 0;
    });
    return {
        notes,
        annotations: annotationRows.map((row) => normalizeAnnotationRecord(row, resolved, includeEvidenceCoordinates)),
        attachments,
    };
}
export function attachmentRecordOf(candidate, context) {
    return {
        ref: refStringFor(context.library, 'attachment', candidate.key, context.serverId),
        title: candidate.title,
        contentType: candidate.contentType,
        ...(candidate.linkMode !== undefined ? { linkMode: candidate.linkMode } : {}),
        ...(candidate.url !== undefined ? { url: candidate.url } : {}),
    };
}
//# sourceMappingURL=normalize-children.js.map