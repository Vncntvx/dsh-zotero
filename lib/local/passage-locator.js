/**
 * The optional cross-document passage locator seam.
 *
 * The core serves `locatePassage` for the browser's answer-to-source action.
 * It works without this slot by searching the Zotero fulltext index and
 * ranking each candidate item's evidence; the enrichment row installs a
 * locator over its committed MinerU Markdown index so parsed-only documents
 * are found too. The slot is read per request and withdrawn on unmount.
 * @module dsh-zotero/local/passage-locator
 */
export {};
//# sourceMappingURL=passage-locator.js.map