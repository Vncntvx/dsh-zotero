/**
 * Generated from @deepseek-ai/dsh-client-ui-primitives@0.4.0-alpha.1. Do not edit.
 * Regenerate with `node scripts/sync-host-math.mjs --write`.
 */
/**
 * Parses TeX alongside Markdown so punctuation inside formulas stays literal. Match complete dollar runs.
 * On an unmatched delimiter or KaTeX failure, treat the opener as text and resume Markdown parsing
 * immediately after it.
 * @see [Rendering agent output](../../../README.md#rendering-agent-output)
 */
import type { Literal } from 'mdast';
import type { Extension as FromMarkdownExtension } from 'mdast-util-from-markdown';
import type { Extension, Point } from 'micromark-util-types';
/** Display math: a formula typeset as its own block. `value` is the TeX source without delimiters. */
export interface DisplayMath extends Literal {
    type: 'math';
}
/** Inline math: a formula typeset within a line of text. `value` is the TeX source without delimiters. */
export interface InlineMath extends Literal {
    type: 'inlineMath';
}
declare module 'mdast' {
    interface BlockContentMap {
        math: DisplayMath;
    }
    interface PhrasingContentMap {
        inlineMath: InlineMath;
        /** Display math is the only child of a heading whose whole content is `$$…$$`. */
        math: DisplayMath;
    }
    interface RootContentMap {
        math: DisplayMath;
        inlineMath: InlineMath;
    }
}
declare module 'micromark-util-types' {
    interface TokenTypeMap {
        /** One display formula, delimiters included. */
        mathFlow: 'mathFlow';
        /** One inline formula, delimiters included. */
        mathText: 'mathText';
        /** An opening or closing delimiter. */
        mathDelimiter: 'mathDelimiter';
        /** Formula text within one line. */
        mathValue: 'mathValue';
    }
}
declare module 'mdast-util-from-markdown' {
    interface CompileData {
        /** Where the text of the formula being compiled starts: the end of its opening delimiter. */
        mathValueStart?: Point | undefined;
    }
}
/**
 * The math grammar as a micromark syntax extension for one parse; pair it with {@link mathFromMarkdown}.
 * @param source - The Markdown source of that parse. Display math reads ahead in it for its closing
 * delimiter before it takes any line, so that an opening delimiter without one leaves the lines after it to
 * the rest of the Markdown grammar.
 * @returns The micromark syntax extension.
 */
export declare function math(source: string): Extension;
/**
 * Compile the tokens of {@link math} to `math` and `inlineMath` mdast nodes, for one parse.
 * @returns The mdast-util-from-markdown extension.
 */
export declare function mathFromMarkdown(): FromMarkdownExtension;
//# sourceMappingURL=host-math.d.ts.map