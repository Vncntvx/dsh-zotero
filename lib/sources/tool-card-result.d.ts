export declare const EVIDENCE_CARD_TOOLS: readonly ['zotero_search_parsed', 'scholarly_search', 'scholarly_get', 'scholarly_citations', 'scholarly_read', 'scholarly_verify', 'scholarly_cite'];
export type EvidenceCardTool = (typeof EVIDENCE_CARD_TOOLS)[number];
export declare function isEvidenceCardTool(name: string): name is EvidenceCardTool;
export declare function cardResultOf(value: unknown): Record<string, unknown> | undefined;
//# sourceMappingURL=tool-card-result.d.ts.map