export const PERFORMANCE_REPORT_KIND =
  'release-machine wall-clock report v2; isolated ResearchStore peak-memory measurements'

/**
 * Compare matching numeric wall-clock and peak-memory measurements.
 * @param {unknown} current
 * @param {unknown} baseline
 * @returns {string[]}
 */
export function performanceRegressions(current, baseline) {
  if (
    typeof current === 'object' &&
    current !== null &&
    typeof baseline === 'object' &&
    baseline !== null &&
    'kind' in current &&
    'kind' in baseline &&
    current.kind !== baseline.kind
  )
    return [`report kind mismatch: ${String(baseline.kind)} -> ${String(current.kind)}`]
  /** @type {string[]} */
  const regressions = []
  /**
   * @param {unknown} value
   * @param {unknown} previous
   * @param {string} path
   */
  const walk = (value, previous, path) => {
    const segments = path.split('.')
    if (segments.includes('samples')) return
    if (typeof value === 'number' && typeof previous === 'number' && previous > 0) {
      const ratio = value / previous
      if (segments.some((segment) => /(?:Ms|MiB)$/u.test(segment)) && ratio > 1.25)
        regressions.push(`${path}: ${previous} -> ${value} (${(ratio * 100).toFixed(1)}%)`)
      return
    }
    if (
      value === null ||
      previous === null ||
      typeof value !== 'object' ||
      typeof previous !== 'object'
    )
      return
    const previousRecord = /** @type {Record<string, unknown>} */ (previous)
    for (const [key, entry] of Object.entries(/** @type {Record<string, unknown>} */ (value))) {
      if (key in previousRecord)
        walk(entry, previousRecord[key], path === '' ? key : `${path}.${key}`)
    }
  }
  walk(current, baseline, '')
  return regressions
}
