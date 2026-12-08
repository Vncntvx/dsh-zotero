/**
 * Generated from @deepseek-ai/dsh-client-ui-primitives@0.2.3-alpha.4. Do not edit.
 * Regenerate with `node scripts/sync-host-math.mjs --write`.
 */
import katex from 'katex';
/** The KaTeX module including that entry. */
const parsingKatex = katex;
export function texParses(value, displayMode) {
    try {
        // KaTeX's parse-only entry, which skips building the typeset tree.
        parsingKatex.__parse(value, { displayMode, strict: 'ignore' });
        return true;
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=host-tex-parses.js.map