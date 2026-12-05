/**
 * @module dsh-zotero/service-config
 */

import type { ResolvedConfig } from './config.js'
import type { LocalApiLimits } from './local/limits.js'

/**
 * Top-level config keys whose change rebuilds the transport stack: the HTTP
 * client identity and bounds (`baseUrl`, `timeoutMs`, `maxResponseBytes`,
 * `maxInFlightRequests`, the last of which sizes the client-wide concurrency
 * gate), the write client's human-scale dialog budget
 * (`writeAuthorizeDeadlineMs`), and the write-capability flip (writer,
 * authorizer, and tool set). `provider` and `writePersistKey` are live reads
 * (`resolveProvider()` and the authorizer's `persistKey` callback) and never
 * rebuild; every remaining bound, the scope-listing TTL included, is read
 * through the provider's live limits getter on the next call. The background
 * switch is not here: the read-tool registration follows it through its own
 * `loader/volatile-update` listener without rebuilding the transport.
 */
export const TRANSPORT_CONFIG_KEYS: ReadonlySet<keyof ResolvedConfig> = new Set([
  'baseUrl',
  'timeoutMs',
  'maxResponseBytes',
  'maxInFlightRequests',
  'writeAuthorizeDeadlineMs',
  'writeEnabled',
  'userWriteEnabled',
])

export function touchesTransport(paths: readonly (readonly string[])[]): boolean {
  return paths.some(
    (path) =>
      path.length === 0 ||
      (path[0] !== undefined && TRANSPORT_CONFIG_KEYS.has(path[0] as keyof ResolvedConfig)),
  )
}

export function sameTransportConfig(current: ResolvedConfig, built: ResolvedConfig): boolean {
  for (const key of TRANSPORT_CONFIG_KEYS) {
    if (current[key] !== built[key]) return false
  }
  return true
}

export function localProviderLimits(config: ResolvedConfig): LocalApiLimits {
  return {
    maxNoteScanRecords: config.maxNoteScanRecords,
    maxNoteChars: config.maxNoteChars,
    maxNoteRecords: config.maxNoteRecords,
    maxAnnotationRecords: config.maxAnnotationRecords,
    maxAttachmentRecords: config.maxAttachmentRecords,
    fulltextChunkWords: config.fulltextChunkWords,
    maxEvidenceChars: config.maxEvidenceChars,
    maxEvidencePassages: config.maxEvidencePassages,
    maxFulltextChars: config.maxFulltextChars,
    fulltextWindowChars: config.fulltextWindowChars,
    maxExportChars: config.maxExportChars,
    maxBrowseResults: config.maxBrowseResults,
    maxSearchResults: config.maxSearchResults,
    maxInFlightRequests: config.maxInFlightRequests,
    maxChangesResults: config.maxChangesResults,
    scopeListingTtlMs: config.scopeListingTtlMs,
    searchConcurrency: config.searchConcurrency,
    graphConcurrency: config.graphConcurrency,
    retrieveAttachmentCap: config.retrieveAttachmentCap,
    defaultStyle: config.defaultStyle,
    defaultLocale: config.defaultLocale,
  }
}
