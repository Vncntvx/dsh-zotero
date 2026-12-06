/**
 * Plugin configuration. Every deployment-varying choice is a validated
 * `Config` field; the schema fills defaults and `resolveConfig` enforces the
 * constraints Schemastery cannot express (loopback-only `baseUrl`, positive
 * finite limits) at load time, failing loud on misconfiguration.
 *
 * Fields are `volatile`: the settings page edits the live entry without
 * remounting. `Config` is what the loader hands the constructor (references);
 * `Options` is what humans write (plain values); `resolveConfig` accepts
 * either, unwraps, and validates.
 * @module dsh-zotero/config
 */

import type { Volatile } from '@deepseek-ai/cordis'
import { isVolatile } from '@deepseek-ai/cosmokit'
import Schema from '@deepseek-ai/schemastery'
import { MAX_TIMER_DELAY_MS } from '@deepseek-ai/dsh-timeout'
import {
  DEFAULT_MAX_RESPONSE_BYTES,
  LOCAL_PROVIDER_ID,
  ZOTERO_FULLTEXT_CHUNK_WORDS,
  ZOTERO_FULLTEXT_WINDOW_CHARS,
  ZOTERO_MAX_EVIDENCE_CHARS,
  ZOTERO_WRITE_OBJECT_BATCH,
} from './constants.js'
import { CORE_RESEARCH_SKILL_IDS, SCHOLARLY_RESEARCH_SOP_IDS } from './skills/research-stages.js'

export interface Config {
  maxInlineResultTokens?: Volatile<number>
  maxInlineResultBytes?: Volatile<number>
  /** Zotero Local API base URL. Must be plain loopback HTTP. */
  baseUrl?: Volatile<string>
  /** Provider id to select; the built-in local provider registers as `local`. */
  provider?: Volatile<string>
  /** Per-request provider deadline in milliseconds. */
  timeoutMs?: Volatile<number>
  /**
   * Upper bound for concurrent in-flight requests to the Local API. Each
   * domain pool bounds one call's fan-out; this is the process-wide slot
   * count, the real bound on what Zotero is asked to serve at once. Two calls
   * run at full width, and a burst queues instead of stacking.
   */
  maxInFlightRequests?: Volatile<number>
  /** Upper bound for `zotero_search` `limit`. */
  maxSearchResults?: Volatile<number>
  /** Upper bound for note records `zotero_search` scans for body matches. */
  maxNoteScanRecords?: Volatile<number>
  /**
   * Parallel parent-attribution queries `zotero_search` may keep in flight
   * (`ZOTERO_ITEMKEY_BATCH` itemKeys each).
   */
  searchConcurrency?: Volatile<number>
  /** Total character budget for retrieved evidence passages. */
  maxEvidenceChars?: Volatile<number>
  /** Upper bound for the number of evidence passages. */
  maxEvidencePassages?: Volatile<number>
  /** Per-note character budget for panel child-page previews. */
  maxNoteChars?: Volatile<number>
  /** Maximum notes in an explicitly requested child page. */
  maxNoteRecords?: Volatile<number>
  /** Maximum annotations in an explicitly requested child page. */
  maxAnnotationRecords?: Volatile<number>
  /** Maximum attachments in an explicitly requested child page. */
  maxAttachmentRecords?: Volatile<number>
  /** Word count of each full-text passage entering evidence ranking. */
  fulltextChunkWords?: Volatile<number>
  /** Character bound for full text: the evidence ranking budget and the fulltext-mode document bound. */
  maxFulltextChars?: Volatile<number>
  /** Characters in one `zotero_retrieve` fulltext window. */
  fulltextWindowChars?: Volatile<number>
  /**
   * Upper bound for attachments one `zotero_retrieve` call ranks full text
   * from: each member costs a metadata read and a full-text read and all of
   * their text enters one ranking. `specified` rejects a longer list;
   * `allIndexed` reads the first entries in selection order and reports the
   * rest as unread.
   */
  retrieveAttachmentCap?: Volatile<number>
  /** Parallel attachment reads `zotero_retrieve` may keep in flight; annotation children ride the single `?itemType=annotation` listing instead. */
  graphConcurrency?: Volatile<number>
  /** Streaming byte bound for every API response body. */
  maxResponseBytes?: Volatile<number>
  /** Provider hard limit for export output; the model-facing inline budget is deployment spill policy. */
  maxExportChars?: Volatile<number>
  /** Upper bound for refs in one `zotero_export` call; citation batches up to this value, the other formats refuse to exceed the API's 50-key request cap. */
  maxExportRefs?: Volatile<number>
  /** Upper bound for items a browse call may return */
  maxBrowseResults?: Volatile<number>
  /** Display cap for `zotero_changes` listings; the diff itself always reads the whole range. */
  maxChangesResults?: Volatile<number>
  /** How long a collections/searches scope listing is trusted before a re-read (ms); the provider reads it live, so an edit applies to the next lookup without rebuilding the transport. */
  scopeListingTtlMs?: Volatile<number>
  /** CSL style for citation/bibliography formats; must be bundled with Zotero (e.g. `apa`). */
  defaultStyle?: Volatile<string>
  /** CSL locale for citation/bibliography formats. */
  defaultLocale?: Volatile<string>
  /**
   * Whether the write tools register and the `local` provider serves writes
   * (research notes, tags, collection membership). Off by default: writing
   * is an explicit opt-in, and the capability stays absent until it is.
   */
  writeEnabled?: Volatile<boolean>
  /** Allow the host owner to submit writes from the library panel and Reader. */
  userWriteEnabled?: Volatile<boolean>
  /**
   * Whether an Always-Allow grant from Zotero's authorization dialog is
   * persisted into the host credentials store (bound to the Zotero instance
   * that issued it). One-time keys are never persisted regardless.
   */
  writePersistKey?: Volatile<boolean>
  /** Character budget for one research note body write; the converted HTML rides the batch's successful bucket (bounded by `maxResponseBytes`), and this bound keeps one pathological note from dominating a batch. */
  writeNoteMaxChars?: Volatile<number>
  writeFieldMaxChars?: Volatile<number>
  /** Upper bound for items in one tags/collection-membership write's list arguments, the same scale as the write batch cap, so one call cannot fan out into many protocol batches. */
  writeListMaxItems?: Volatile<number>
  /** Deadline for the Zotero authorization dialog during a write (ms). That request waits for a person to read the dialog, so it is independent of `timeoutMs` and deliberately far above it. */
  writeAuthorizeDeadlineMs?: Volatile<number>
  /**
   * Whether the dedicated Zotero web view (tool cards in a conversation tab) is enabled.
   * Client-only: the host half never reads this (it shares the `zotero`
   * settings namespace so the card and the tab stay on one document); only
   * `src/client/` gates on it. Do not branch host behavior on it.
   */
  webEnabled?: Volatile<boolean>
  /** Enable core research Skills; the `zotero_research` record tool stays available. */
  researchEnabled?: Volatile<boolean>
  /**
   * Core research Skills exposed to the agent. Omit the field to use the
   * schema default (all); an empty array selects none.
   */
  researchSkills?: Volatile<string[]>
  /**
   * Allow the explicit `run_in_background` parameter on heavy tools. Timeout
   * promotion is controlled separately by `promoteOnTimeout`.
   */
  enableRunInBackground?: Volatile<boolean>
  /** Keep a tool call running as a background job when foreground wait times out. */
  promoteOnTimeout?: Volatile<boolean>
  /** How long a tool call waits in the foreground before promoting to a background job (ms). */
  foregroundWaitMs?: Volatile<number>
  /**
   * Whether the local diagnostics ring also retains `debug` entries (HTTP
   * request lines, tool argument digests, cache hits). The ring itself is
   * in-process memory served only over the loopback remote face; nothing is
   * written to a file or sent anywhere at either setting.
   */
  debug?: Volatile<boolean>
}

/**
 * Every field is `volatile`: the settings page edits the live entry, and the
 * loader commits volatile edits into the running fiber without remounting
 * (non-volatile edits would remount instead, and the settings write path
 * refuses them). The service re-reads the references per request and reacts
 * to `loader/volatile-update` for structural flips (transport, write tools,
 * research skills).
 */
export const Config = Schema.object({
  maxInlineResultTokens: Schema.number().default(4000).step(1).min(1).volatile(),
  maxInlineResultBytes: Schema.number().default(65536).step(1).min(1).volatile(),
  baseUrl: Schema.string().default('http://127.0.0.1:23119/api').volatile(),
  provider: Schema.string().default(LOCAL_PROVIDER_ID).volatile(),
  timeoutMs: Schema.number().default(5000).step(1).min(1).volatile(),
  maxInFlightRequests: Schema.number().default(8).step(1).min(1).volatile(),
  maxSearchResults: Schema.number().default(20).step(1).min(1).volatile(),
  maxNoteScanRecords: Schema.number().default(200).step(1).min(1).volatile(),
  searchConcurrency: Schema.number().default(4).step(1).min(1).volatile(),
  maxEvidenceChars: Schema.number().default(ZOTERO_MAX_EVIDENCE_CHARS).step(1).min(1).volatile(),
  maxEvidencePassages: Schema.number().default(4).step(1).min(1).volatile(),
  maxNoteChars: Schema.number().default(2000).step(1).min(1).volatile(),
  maxNoteRecords: Schema.number().default(50).step(1).min(1).volatile(),
  maxAnnotationRecords: Schema.number().default(100).step(1).min(1).volatile(),
  maxAttachmentRecords: Schema.number().default(50).step(1).min(1).volatile(),
  fulltextChunkWords: Schema.number()
    .default(ZOTERO_FULLTEXT_CHUNK_WORDS)
    .step(1)
    .min(1)
    .volatile(),
  maxFulltextChars: Schema.number().default(250_000).step(1).min(1).volatile(),
  fulltextWindowChars: Schema.number()
    .default(ZOTERO_FULLTEXT_WINDOW_CHARS)
    .step(1)
    .min(1)
    .volatile(),
  retrieveAttachmentCap: Schema.number().default(16).step(1).min(1).volatile(),
  graphConcurrency: Schema.number().default(4).step(1).min(1).volatile(),
  maxResponseBytes: Schema.number().default(DEFAULT_MAX_RESPONSE_BYTES).step(1).min(1).volatile(),
  maxExportChars: Schema.number().default(1_000_000).step(1).min(1).volatile(),
  maxExportRefs: Schema.number().default(50).step(1).min(1).volatile(),
  maxBrowseResults: Schema.number().default(50).step(1).min(1).volatile(),
  maxChangesResults: Schema.number().default(50).step(1).min(1).volatile(),
  scopeListingTtlMs: Schema.number().default(30_000).step(1).min(1).volatile(),
  defaultStyle: Schema.string().default('apa').volatile(),
  defaultLocale: Schema.string().default('en-US').volatile(),
  writeEnabled: Schema.boolean().default(false).volatile(),
  userWriteEnabled: Schema.boolean().default(false).volatile(),
  writePersistKey: Schema.boolean().default(true).volatile(),
  writeNoteMaxChars: Schema.number().default(65_536).step(1).min(1).volatile(),
  writeFieldMaxChars: Schema.number().default(16_384).step(1).min(1).volatile(),
  writeListMaxItems: Schema.number()
    .default(50)
    .step(1)
    .min(1)
    .max(ZOTERO_WRITE_OBJECT_BATCH)
    .volatile(),
  writeAuthorizeDeadlineMs: Schema.number().default(120_000).step(1).min(1).volatile(),
  webEnabled: Schema.boolean().default(true).volatile(),
  researchEnabled: Schema.boolean().default(true).volatile(),
  researchSkills: Schema.array(Schema.string())
    .default([...CORE_RESEARCH_SKILL_IDS])
    .volatile(),
  enableRunInBackground: Schema.boolean().default(true).volatile(),
  promoteOnTimeout: Schema.boolean().default(true).volatile(),
  foregroundWaitMs: Schema.number().default(4000).step(1).min(1).volatile(),
  debug: Schema.boolean().default(false).volatile(),
})

export interface ResolvedConfig {
  readonly maxInlineResultTokens: number
  readonly maxInlineResultBytes: number
  readonly baseUrl: string
  readonly provider: string
  readonly timeoutMs: number
  readonly maxInFlightRequests: number
  readonly maxSearchResults: number
  readonly maxNoteScanRecords: number
  readonly searchConcurrency: number
  readonly maxEvidenceChars: number
  readonly maxEvidencePassages: number
  readonly maxNoteChars: number
  readonly maxNoteRecords: number
  readonly maxAnnotationRecords: number
  readonly maxAttachmentRecords: number
  readonly fulltextChunkWords: number
  readonly maxFulltextChars: number
  readonly fulltextWindowChars: number
  readonly retrieveAttachmentCap: number
  readonly graphConcurrency: number
  readonly maxResponseBytes: number
  readonly maxExportChars: number
  readonly maxExportRefs: number
  readonly maxBrowseResults: number
  readonly maxChangesResults: number
  readonly scopeListingTtlMs: number
  readonly defaultStyle: string
  readonly defaultLocale: string
  readonly writeEnabled: boolean
  readonly userWriteEnabled: boolean
  readonly writePersistKey: boolean
  readonly writeNoteMaxChars: number
  readonly writeFieldMaxChars: number
  readonly writeListMaxItems: number
  readonly writeAuthorizeDeadlineMs: number
  readonly webEnabled: boolean
  readonly researchEnabled: boolean
  readonly researchSkills: string[]
  readonly enableRunInBackground: boolean
  readonly promoteOnTimeout: boolean
  readonly foregroundWaitMs: number
  readonly debug: boolean
}

/**
 * Hostnames that are loopback by definition. `localhost` is pinned to the
 * IPv4 literal before any request leaves the plugin; the set is the single
 * spelling authority for validation and for the shell-write detector's
 * host anchors, so the two can never drift.
 */
export const LOOPBACK_HOSTNAMES: ReadonlySet<string> = new Set([
  '127.0.0.1',
  'localhost',
  '::1',
  '[::1]',
])

/**
 * Pin a loopback hostname to a loopback IP literal. `localhost` would
 * otherwise resolve through the system resolver, whose answer a hosts-file
 * change can redirect after validation; rewriting it here locks every
 * request to a verified loopback address. The pin is a plain string rewrite:
 * `localhost` becomes the IPv4 loopback literal, the address every mainstream
 * platform resolves it to. That keeps validation synchronous and the resolver
 * out of every request.
 */
function pinLoopbackHostname(hostname: string): string {
  if (hostname !== 'localhost') return hostname
  return '127.0.0.1'
}

function assertPositiveInteger(name: string, value: unknown): asserts value is number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`dsh-zotero: ${name} must be a positive integer; got ${value}`)
  }
}

function assertNonEmpty(name: string, value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`dsh-zotero: ${name} must be a non-empty string`)
  }
}

function assertBoolean(name: string, value: unknown): asserts value is boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`dsh-zotero: ${name} must be a boolean; got ${typeof value}`)
  }
}

/** Plain options as humans write them: every `Config` reference unwrapped. */
export type Options = {
  [K in keyof Config]?: NonNullable<Config[K]> extends Volatile<infer T> ? T : never
}

/**
 * Read the current value behind a volatile reference. Plain values pass
 * through untouched, so callers holding pre-resolution input need no
 * wrapping.
 * @param value - a field value, possibly a volatile reference.
 * @returns the current plain value.
 */
function current(value: unknown): unknown {
  return isVolatile(value) ? value.get() : value
}

/**
 * Unwrap every top-level field of an entry to its plain value.
 * @param config - a Loader-resolved `Config` or human-written `Options`.
 * @returns the plain field map, without schema defaults.
 */
function unwrapConfig(config: Config | Options): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(config ?? {}).map(([key, value]) => [key, current(value)]),
  )
}

/** Schema defaults, computed once: `Config({})` then unwrapped. */
const SCHEMA_DEFAULTS: Record<string, unknown> = unwrapConfig(Config({}) as Config)

/**
 * Whether an entry already carries every `ResolvedConfig` field (after
 * unwrap). True for Loader/fiber-delivered config, where that path applies
 * the same Schemastery schema before the constructor runs, and for a complete
 * `Options` object.
 */
function isSchemaComplete(config: Config | Options): boolean {
  const raw = unwrapConfig(config)
  return Object.keys(SCHEMA_DEFAULTS).every((key) => Object.hasOwn(raw, key))
}

/**
 * Normalize an entry for the service's live read. Schema-complete input is
 * kept as-is (Loader hands stable volatile references; live commits write
 * those same refs). Partial `Options` cannot observe volatile commits, so the
 * resolved snapshot is stored instead of re-applying Schemastery per request.
 * @param config - the constructor's entry, already accepted by {@link resolveConfig}.
 * @returns the entry the live getter reads.
 */
export function toLiveEntry(config: Config | Options): Config | Options {
  return isSchemaComplete(config) ? config : resolveConfig(config)
}

/**
 * Constraint checks and the loopback hostname pin. Input must already carry
 * every `ResolvedConfig` field with a usable value (Schemastery applied, or
 * unwrapped from a complete entry).
 * @throws {Error} on loopback/URL/limit violations.
 */
function assertResolvedConfig(plain: Record<string, unknown>): ResolvedConfig {
  if (typeof plain.baseUrl !== 'string') {
    throw new Error(
      `dsh-zotero: invalid baseUrl ${JSON.stringify(plain.baseUrl)}; expected an http:// loopback URL like http://127.0.0.1:23119/api`,
    )
  }
  let url: URL
  try {
    url = new URL(plain.baseUrl)
  } catch (error) {
    throw new Error(
      `dsh-zotero: invalid baseUrl ${JSON.stringify(plain.baseUrl)}; expected an http:// loopback URL like http://127.0.0.1:23119/api`,
      { cause: error },
    )
  }
  if (url.protocol !== 'http:') {
    throw new Error(
      `dsh-zotero: baseUrl must use the http: scheme (the Zotero Local API is plain loopback HTTP); got ${plain.baseUrl}`,
    )
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error(
      'dsh-zotero: baseUrl must not carry credentials (the Zotero Local API is unauthenticated)',
    )
  }
  if (url.search !== '' || url.hash !== '') {
    throw new Error(
      'dsh-zotero: baseUrl must not carry a query string or fragment (the Zotero Local API takes none)',
    )
  }
  if (!LOOPBACK_HOSTNAMES.has(url.hostname)) {
    throw new Error(
      `dsh-zotero: baseUrl must point at loopback (127.0.0.1, localhost, or ::1) to reach the Zotero Local API; got ${plain.baseUrl}`,
    )
  }
  if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) {
    throw new Error(
      `dsh-zotero: baseUrl path must be the Local API root (/api); got ${plain.baseUrl}`,
    )
  }
  const hostname = pinLoopbackHostname(url.hostname)
  if (hostname !== url.hostname) {
    // The pin only rewrites `localhost` (to the IPv4 loopback literal), so
    // the assignment needs no bracket handling, because IPv6 literals come
    // back unchanged and never enter this branch.
    url.hostname = hostname
  }
  assertNonEmpty('provider', plain.provider)
  assertNonEmpty('defaultStyle', plain.defaultStyle)
  assertNonEmpty('defaultLocale', plain.defaultLocale)
  assertBoolean('writeEnabled', plain.writeEnabled)
  assertBoolean('userWriteEnabled', plain.userWriteEnabled)
  assertBoolean('writePersistKey', plain.writePersistKey)
  assertBoolean('webEnabled', plain.webEnabled)
  assertBoolean('researchEnabled', plain.researchEnabled)
  if (
    Array.isArray(plain.researchSkills) &&
    plain.researchSkills.every((skill) => typeof skill === 'string')
  ) {
    // Stored selections from earlier builds may list the Scholarly SOPs; those
    // IDs move with the Scholarly component and are not part of this field.
    const retired = new Set<string>(SCHOLARLY_RESEARCH_SOP_IDS)
    plain.researchSkills = plain.researchSkills.filter((skill) => !retired.has(skill))
  }
  if (
    !Array.isArray(plain.researchSkills) ||
    plain.researchSkills.some((skill) => typeof skill !== 'string')
  )
    throw new Error('dsh-zotero: researchSkills must be an array of strings')
  if (
    new Set(plain.researchSkills).size !== plain.researchSkills.length ||
    plain.researchSkills.some(
      (skill) => !(CORE_RESEARCH_SKILL_IDS as readonly string[]).includes(skill),
    )
  )
    throw new Error('dsh-zotero: researchSkills contains a duplicate or unknown skill id')
  assertBoolean('enableRunInBackground', plain.enableRunInBackground)
  assertBoolean('promoteOnTimeout', plain.promoteOnTimeout)
  assertBoolean('debug', plain.debug)
  for (const field of [
    'timeoutMs',
    'scopeListingTtlMs',
    'foregroundWaitMs',
    'writeAuthorizeDeadlineMs',
  ] as const) {
    const value = plain[field]
    if (typeof value === 'number' && value > MAX_TIMER_DELAY_MS)
      throw new Error(`dsh-zotero: ${field} exceeds the maximum timer delay ${MAX_TIMER_DELAY_MS}`)
  }
  if (
    typeof plain.timeoutMs !== 'number' ||
    !Number.isFinite(plain.timeoutMs) ||
    plain.timeoutMs <= 0
  ) {
    throw new Error(
      `dsh-zotero: timeoutMs must be a positive finite number; got ${plain.timeoutMs}`,
    )
  }
  assertPositiveInteger('maxInFlightRequests', plain.maxInFlightRequests)
  assertPositiveInteger('maxSearchResults', plain.maxSearchResults)
  assertPositiveInteger('maxNoteScanRecords', plain.maxNoteScanRecords)
  assertPositiveInteger('searchConcurrency', plain.searchConcurrency)
  assertPositiveInteger('maxEvidenceChars', plain.maxEvidenceChars)
  assertPositiveInteger('maxEvidencePassages', plain.maxEvidencePassages)
  assertPositiveInteger('maxInlineResultTokens', plain.maxInlineResultTokens)
  assertPositiveInteger('maxInlineResultBytes', plain.maxInlineResultBytes)
  assertPositiveInteger('maxNoteChars', plain.maxNoteChars)
  assertPositiveInteger('maxNoteRecords', plain.maxNoteRecords)
  assertPositiveInteger('maxAnnotationRecords', plain.maxAnnotationRecords)
  assertPositiveInteger('maxAttachmentRecords', plain.maxAttachmentRecords)
  assertPositiveInteger('fulltextChunkWords', plain.fulltextChunkWords)
  assertPositiveInteger('maxFulltextChars', plain.maxFulltextChars)
  assertPositiveInteger('fulltextWindowChars', plain.fulltextWindowChars)
  assertPositiveInteger('retrieveAttachmentCap', plain.retrieveAttachmentCap)
  assertPositiveInteger('graphConcurrency', plain.graphConcurrency)
  assertPositiveInteger('maxResponseBytes', plain.maxResponseBytes)
  assertPositiveInteger('maxExportChars', plain.maxExportChars)
  assertPositiveInteger('maxExportRefs', plain.maxExportRefs)
  assertPositiveInteger('maxBrowseResults', plain.maxBrowseResults)
  assertPositiveInteger('maxChangesResults', plain.maxChangesResults)
  assertPositiveInteger('scopeListingTtlMs', plain.scopeListingTtlMs)
  assertPositiveInteger('foregroundWaitMs', plain.foregroundWaitMs)
  assertPositiveInteger('writeNoteMaxChars', plain.writeNoteMaxChars)
  assertPositiveInteger('writeFieldMaxChars', plain.writeFieldMaxChars)
  assertPositiveInteger('writeListMaxItems', plain.writeListMaxItems)
  if (plain.writeListMaxItems > ZOTERO_WRITE_OBJECT_BATCH)
    throw new Error(`writeListMaxItems must not exceed ${ZOTERO_WRITE_OBJECT_BATCH}`)
  assertPositiveInteger('writeAuthorizeDeadlineMs', plain.writeAuthorizeDeadlineMs)
  // Window bound: a window this wide cannot stay inline at the default budget
  // and always falls to file delivery, defeating the windowed read. The
  // inline-budget pairing itself is a delivery property, not a validity rule:
  // a caller that lowers maxInlineResultBytes governs delivery per call, so
  // it is not refused here.
  if (plain.fulltextWindowChars > 64_000) {
    throw new Error(
      `fulltextWindowChars (${plain.fulltextWindowChars}) exceeds the 64_000-character window bound`,
    )
  }
  // Every field above proved its type (schema application rejects mistyped
  // input; the asserts reject out-of-range values), so the spread is a
  // ResolvedConfig once the normalized URL is set.
  return { ...plain, baseUrl: url.toString() } as ResolvedConfig
}

/**
 * Live read of a schema-complete entry (the Loader/fiber contract: every
 * field is present as a stable volatile reference or a plain value that
 * already passed {@link resolveConfig}). Unwrap and constraint checks only:
 * Schemastery is not re-applied on this path.
 * @throws {Error} on loopback/URL/limit violations, or when a field is missing.
 */
export function readResolvedConfig(entry: Config | Options): ResolvedConfig {
  return assertResolvedConfig(unwrapConfig(entry))
}

/**
 * Validate a raw config and fill schema defaults.
 *
 * The single schema+constraint authority: runs at load (a violating entry
 * fails loud) and as the `internal/config` veto (a violating settings commit
 * is refused before it lands). The service's per-request live read goes
 * through {@link readResolvedConfig} on an entry that already passed this
 * function (or arrived Loader schema-complete), so it never observes a value
 * this function would reject.
 * @throws {Error} on loopback/URL/limit violations; misconfiguration fails the plugin load.
 */
export function resolveConfig(config: Config | Options): ResolvedConfig {
  // Unwrap both sides of the schema: the loader hands parsed config whose
  // volatile fields are already references, while commits and tests hand
  // plain values, and application wraps every volatile field in a fresh
  // reference either way. Validation below always reads plain values.
  const applied = unwrapConfig(Config(unwrapConfig(config)) as Config)
  return assertResolvedConfig(applied)
}
