/** Locale usage includes static keys and the finite key transforms used by settings forms. */
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parse } from '@babel/parser'

/**
 * @param {string} root
 * @returns {Array<[string, string]>} the `[path, source]` pairs.
 */
export function clientLocaleSources(root) {
  /** @type {Array<[string, string]>} */
  const sources = []
  /** @param {string} dir */
  function visit(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) visit(path)
      else if (/\.tsx?$/.test(path) && !/locales\.ts$/.test(path))
        sources.push([relative(root, path), readFileSync(path, 'utf8')])
    }
  }
  visit(join(root, 'src/client'))
  return sources
}

/**
 * @param {ReadonlyArray<string>} keys
 * @param {ReadonlyArray<readonly [string, string]>} sources
 * @returns {string[]} the keys no client source mentions.
 */
export function unusedLocaleKeys(keys, sources) {
  const literals = new Set()
  /** @param {any} [node] a Babel AST fragment; `@babel/parser` ships no usable node types. */
  function visit(node) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) visit(child)
      return
    }
    if (node.type === 'StringLiteral') literals.add(node.value)
    for (const [key, child] of Object.entries(node))
      if (
        ![
          'loc',
          'extra',
          'comments',
          'leadingComments',
          'trailingComments',
          'innerComments',
        ].includes(key)
      )
        visit(child)
  }
  for (const [path, source] of sources)
    visit(
      parse(source, {
        sourceType: 'module',
        plugins: path.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'],
      }),
    )
  const used = new Set(literals)
  for (const key of literals) {
    // ZoteroSettingsForm/CitationDefaultsForm: key + Hint; group key + Desc.
    used.add(key + 'Hint')
    used.add(key + 'Desc')
    // ScholarlySettingsForm's value and secret fields capitalize the actual field key.
    const scholarly = 'scholarly' + key.charAt(0).toUpperCase() + key.slice(1)
    used.add(scholarly)
    used.add(scholarly + 'Hint')
  }
  return keys.filter((key) => !used.has(key)).sort()
}

/** Attributes whose literal values are user-visible copy rather than names or styles. */
const COPY_ATTRIBUTES = new Set([
  'label',
  'aria-label',
  'title',
  'placeholder',
  'alt',
  'description',
  'summary',
])

/** Reviewed protocol/format abbreviations that may stay literal in client copy. */
const COPY_ALLOWLIST = new Set([
  'PDF',
  'URL',
  'BibTeX',
  'CSL',
  'JCR',
  'CN',
  'ISBN',
  'ISSN',
  'PMID',
  'arXiv',
  'HTML',
  'Markdown',
  'MiB /',
  'MiB (',
  'Zotero ·',
  'p.',
  // Version prefix rendered next to a number in changes rows.
  'v',
])

/**
 * Report user-visible hardcoded copy in client JSX: JSX text nodes and literal
 * copy attributes. `t(...)` expressions are variables, not literals, so they
 * never report.
 * @param {ReadonlyArray<readonly [string, string]>} sources `[path, source]` pairs.
 * @returns {Array<{ path: string, line: number, text: string }>} violations in source order.
 */
export function hardcodedCopyViolations(sources) {
  /** @type {Array<{ path: string, line: number, text: string }>} */
  const violations = []
  /** @param {string} text */
  const ignored = (text) => {
    const trimmed = text.trim()
    if (trimmed === '') return true
    if (/^[\s\p{P}\p{S}\d]+$/u.test(trimmed)) return true
    if (COPY_ALLOWLIST.has(trimmed)) return true
    return false
  }
  for (const [path, source] of sources) {
    const ast = parse(source, {
      sourceType: 'module',
      plugins: path.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'],
    })
    /** @param {any} node @param {string} text */
    const report = (node, text) => {
      if (ignored(text)) return
      violations.push({ path, line: node.loc?.start?.line ?? 0, text: text.trim() })
    }
    /** @param {any} node */
    const visit = (node) => {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) {
        for (const child of node) visit(child)
        return
      }
      if (node.type === 'JSXText') {
        report(node, node.value)
        return
      }
      if (node.type === 'JSXAttribute') {
        const name =
          node.name?.type === 'JSXIdentifier'
            ? node.name.name
            : node.name?.type === 'JSXNamespacedName'
              ? `${node.name.namespace?.name}:${node.name.name?.name}`
              : undefined
        const value = node.value
        if (name !== undefined && COPY_ATTRIBUTES.has(name) && value) {
          if (value.type === 'StringLiteral') report(value, value.value)
          else if (value.type === 'JSXExpressionContainer') {
            const expression = value.expression
            if (expression?.type === 'StringLiteral') report(expression, expression.value)
            else if (
              expression?.type === 'TemplateLiteral' &&
              expression.expressions.length === 0
            ) {
              /** @type {Array<{ value: { cooked?: string, raw: string } }>} */
              const quasis = expression.quasis
              report(
                expression,
                quasis.map((quasi) => quasi.value.cooked ?? quasi.value.raw).join(''),
              )
            }
          }
        }
      }
      for (const [key, child] of Object.entries(node))
        if (
          ![
            'loc',
            'extra',
            'comments',
            'leadingComments',
            'trailingComments',
            'innerComments',
          ].includes(key)
        )
          visit(child)
    }
    visit(ast.program)
  }
  return violations
}
