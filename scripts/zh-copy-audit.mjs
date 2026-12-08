#!/usr/bin/env node
/**
 * Audit the client dictionaries for Chinese notice punctuation.
 *
 * A short Chinese notice (at most two sentences) omits its final 句号; a
 * three-sentence or longer body keeps normal punctuation. The script parses the
 * TypeScript sources with @babel/parser so multiline strings and template
 * literals are counted exactly once, then reports any short value ending in
 * `。`.
 *
 * Run with `node scripts/zh-copy-audit.mjs`; `--verbose` prints every entry.
 */
import { parse } from '@babel/parser'
import { readFileSync } from 'node:fs'

/** @typedef {{ file: string, name: string, prose?: readonly string[] }} Dictionary */

/** @type {readonly Dictionary[]} */
const DICTIONARIES = [
  { file: 'src/client/locales.ts', name: 'zh' },
  { file: 'src/client/library-settings-locales.ts', name: 'libraryZh' },
  { file: 'src/client/enrichment/parse-locales.ts', name: 'parseZh' },
  { file: 'src/client/library-item-type-locales.ts', name: 'itemTypeZh' },
  { file: 'src/client/reader/shell-locales.ts', name: 'readerShellZh' },
  {
    file: 'src/client/reader/locales.ts',
    name: 'readerZh',
    prose: [
      // Prompt text sent to the model.
      'askPrompt',
      'quoteReviewPrompt',
      'translationPrompt',
      // Explanatory copy in forms and confirmation dialogs.
      'documentCaptureTextFallback',
      'noteDraftStale',
      'noteDraftUnverified',
      'quoteExtractedText',
      'quotePageRangeHint',
      'quoteCharacterRangeHint',
      'quoteCharacterHint',
      'quoteOutlinePages',
      'quoteBudget',
      'translationLocal',
      'translationModelLimit',
    ],
  },
]

const SENTENCE_END = /[。！？!?]/g

/**
 * Read the literal value of a string or template node.
 * @param {import('@babel/types').Node} node - a dictionary value node.
 * @returns {string | undefined} the cooked text, or undefined for non-literals.
 */
function stringValue(node) {
  if (node.type === 'StringLiteral') return node.value
  if (node.type === 'TemplateLiteral') {
    return node.quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw).join('${…}')
  }
  return undefined
}

/**
 * Check the Chinese string literals of one named dictionary export.
 * @param {string} source - the TypeScript source.
 * @param {Dictionary} dictionary - the export and its prose keys.
 * @param {boolean} verbose - print every audited value.
 * @returns {{ total: number, failures: string[] }} the audit result.
 */
export function auditDictionary(source, { file, name, prose = [] }, verbose = false) {
  const ast = parse(source, {
    sourceType: 'module',
    plugins: ['typescript'],
  })
  const failures = []
  let total = 0
  for (const statement of ast.program.body) {
    if (statement.type !== 'ExportNamedDeclaration') continue
    const declaration = statement.declaration
    if (declaration?.type !== 'VariableDeclaration') continue
    for (const declarator of declaration.declarations) {
      if (declarator.id.type !== 'Identifier' || declarator.id.name !== name) continue
      if (declarator.init?.type !== 'ObjectExpression') continue
      for (const property of declarator.init.properties) {
        if (property.type !== 'ObjectProperty') continue
        const key =
          property.key.type === 'Identifier'
            ? property.key.name
            : property.key.type === 'StringLiteral'
              ? property.key.value
              : undefined
        if (key === undefined) continue
        const value = stringValue(property.value)
        if (value === undefined || !/[\u4e00-\u9fff]/.test(value)) continue
        total += 1
        const count = value.match(SENTENCE_END)?.length ?? 1
        if (verbose) console.log(`${file}\t${key}\t${count}\t${value}`)
        if (!prose.includes(key) && value.endsWith('。') && count <= 2) {
          failures.push(`${file}:${key} (${count} sentence(s)) ends with 句号`)
        }
      }
      return { total, failures }
    }
  }
  throw new Error(`${file}: expected an exported dictionary object named ${name}`)
}

if (import.meta.main) {
  const verbose = process.argv.includes('--verbose')
  const results = DICTIONARIES.map((dictionary) =>
    auditDictionary(readFileSync(dictionary.file, 'utf8'), dictionary, verbose),
  )
  const failures = results.flatMap((result) => result.failures)
  if (failures.length > 0) {
    console.error(`zh-copy-audit: ${failures.length} short notice(s) keep a trailing 句号`)
    for (const failure of failures) console.error(`- ${failure}`)
    process.exitCode = 1
  } else {
    const total = results.reduce((sum, result) => sum + result.total, 0)
    console.log(
      `zh-copy-audit ok: ${total} Chinese values across ${DICTIONARIES.length} dictionaries`,
    )
  }
}
