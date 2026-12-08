/**
 * Shared identity and text rules used by Zotero record normalizers.
 * @module dsh-zotero/normalize-context
 */
import { asRecord, asString, detachUtf16, isObjectKey } from './json.js';
import { clipUtf16Prefix } from './utf16.js';
const PERSONAL_CONTEXT = { library: { type: 'user', id: 0 } };
export function resolveNormalizeContext(context) {
    return context ?? PERSONAL_CONTEXT;
}
export const ITEM_WITHOUT_KEY_MESSAGE = 'Zotero returned an item without a valid object key.';
export function recordVersionOf(value) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
export function parentKeyOf(data) {
    const parentKey = asString(data?.parentItem);
    return parentKey !== undefined && isObjectKey(parentKey) ? parentKey : undefined;
}
export function normalizeTags(data) {
    const rawTags = Array.isArray(data?.tags) ? data.tags : [];
    const tags = [];
    for (const raw of rawTags) {
        const tag = asString(asRecord(raw)?.tag);
        if (tag !== undefined && tag !== '')
            tags.push(tag);
    }
    return tags;
}
const HTML_ENTITIES = {
    '&nbsp;': ' ',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&amp;': '&',
};
const HTML_ENTITY_PATTERN = /&(?:nbsp|lt|gt|quot|#39|apos|amp);/gi;
export function plainNoteText(value) {
    const raw = asString(value) ?? '';
    if (raw === '')
        return '';
    return raw
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:p|li|div|h[1-6])\s*>/gi, '\n')
        .replace(/<[^>]*>/g, '')
        .replace(HTML_ENTITY_PATTERN, (match) => HTML_ENTITIES[match.toLowerCase()] ?? match)
        .trim();
}
export function itemTitleOf(data, itemType) {
    const title = asString(data?.title) ?? '';
    if (itemType !== 'note' || title !== '')
        return title;
    return (plainNoteText(data?.note)
        .split('\n')
        .map((line) => line.trim())
        .find(Boolean) ?? '(untitled note)');
}
export function truncateText(text, max) {
    if (text.length <= max)
        return { text, truncated: false };
    // The cut detaches the excerpt so a previewed abstract or note in tool
    // meta does not pin the full field it came from.
    return { text: detachUtf16(clipUtf16Prefix(text, max)), truncated: true };
}
//# sourceMappingURL=normalize-context.js.map