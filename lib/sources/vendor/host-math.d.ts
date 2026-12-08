/**
 * Generated from @deepseek-ai/dsh-client-ui-primitives@0.2.3-alpha.4. Do not edit.
 * Regenerate with `node scripts/sync-host-math.mjs --write`.
 */
/**
 * TeX math grammar for settled Markdown: micromark constructs that tokenize math in the same pass as code
 * spans, emphasis, and lists, so Markdown markers inside a formula stay TeX, and the mdast compiler for their
 * tokens.
 *
 * Display math, written with `$$…$$` or `\[…\]`, starts a line and its closing delimiter ends a line:
 *
 * - where a paragraph could start, the formula runs to the next closing delimiter, across line endings and
 *   blank lines, like a code fence;
 * - inside a paragraph, which it ends, the formula holds no blank line.
 *
 * A formula that holds no blank line and whose delimiters each have a line to themselves also takes lines
 * that only lazily continue its block quote or list item.
 *
 * Inline math, written with `$…$`, `$$…$$`, or `\(…\)`, lies within one paragraph, heading, or table cell
 * and may span line endings that are not hard breaks. `$$…$$` that is not display math is inline math,
 * unless it is the whole content of its paragraph or heading, where it is display math.
 *
 * In every form a backslash keeps the next character from closing the formula, and a formula needs a
 * non-whitespace character. A run of dollars counts as a whole: only a run of exactly one or two dollars
 * opens a formula, a longer run than the opening one ends the attempt, and one dollar inside `$$…$$` is
 * formula text. Inside `\(…\)` and `\[…\]`, a second opening delimiter ends the attempt.
 *
 * An opening delimiter without its closing delimiter is text, and so is the opening delimiter of a formula
 * that KaTeX cannot parse: Markdown parsing continues after it, where the closing delimiter of that formula
 * may open another.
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