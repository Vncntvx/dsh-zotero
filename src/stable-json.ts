/**
 * One stable JSON serialization for content hashes and keys: object keys are
 * sorted recursively, arrays keep their order, and a root `undefined` becomes
 * the JSON literal `null`. Native JSON semantics apply to `NaN`, infinities,
 * omitted object properties, and `BigInt` (which throws).
 * @module dsh-zotero/stable-json
 */

/**
 * Serialize `value` with sorted object keys.
 * @param value - any JSON-shaped value.
 * @returns the stable JSON text; `'null'` when the root is undefined.
 */
export function stableJson(value: unknown): string {
  return (
    JSON.stringify(value, (_key, item: unknown) =>
      item !== null && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
        : item,
    ) ?? 'null'
  )
}
