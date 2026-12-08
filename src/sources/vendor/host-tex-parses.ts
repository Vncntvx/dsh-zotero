/**
 * Generated from @deepseek-ai/dsh-client-ui-primitives@0.2.3-alpha.4. Do not edit.
 * Regenerate with `node scripts/sync-host-math.mjs --write`.
 */
import katex from 'katex'
import type { KatexOptions } from 'katex'

/** KaTeX's parse-only entry, which its typings omit. */
interface ParsingKatex {
  /** Parse TeX source to a syntax tree, throwing KaTeX's `ParseError` for source that does not parse. */
  __parse(tex: string, options: KatexOptions): object
}

/** The KaTeX module including that entry. */
const parsingKatex = katex as typeof katex & ParsingKatex

export function texParses(value: string, displayMode: boolean): boolean {
  try {
    // KaTeX's parse-only entry, which skips building the typeset tree.
    parsingKatex.__parse(value, { displayMode, strict: 'ignore' })
    return true
  } catch {
    return false
  }
}
