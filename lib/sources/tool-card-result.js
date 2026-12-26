import { asRecord } from '../json.js';
export const EVIDENCE_CARD_TOOLS = [
    'zotero_search_parsed',
    'scholarly_search',
    'scholarly_get',
    'scholarly_citations',
    'scholarly_read',
    'scholarly_verify',
    'scholarly_cite',
];
export function isEvidenceCardTool(name) {
    return EVIDENCE_CARD_TOOLS.includes(name);
}
export function cardResultOf(value) {
    const record = asRecord(value);
    return record?.version === 1 ? record : undefined;
}
//# sourceMappingURL=tool-card-result.js.map