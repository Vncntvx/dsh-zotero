/**
 * Configuration schema for the scholarly literature subsystem.
 *
 * The schema is the single authority for defaults and bounds: the loader
 * validates a committed section and refuses one outside these ranges, so the
 * resolver below only unwraps volatile references and trims credential
 * reference names. It does not re-implement `min`, `max`, or `default` — a
 * second copy of a rule is a second answer to the same question, and a
 * silently clamped typo is worse than a refused commit.
 *
 * The schema carries no enablement field. The component's presence is the
 * authorization: while `dsh-zotero/scholarly` is not mounted, this service
 * does not exist and no request can leave the host. The schema describes only
 * how the component behaves once it is mounted.
 *
 * Every field is volatile: a settings commit lands in the running fiber's
 * references without remounting, and each tool reads the live value per call.
 */

import type { Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { currentVolatile } from '../schema-helpers.js'
import { SCHOLARLY_CREDENTIAL_REFERENCE_NAMES } from '../credential-names.js'

export interface ScholarlyConfig {
  email?: Volatile<string>
  s2ApiKeyEnv?: Volatile<string>
  ncbiApiKeyEnv?: Volatile<string>
  openalexApiKeyEnv?: Volatile<string>
  maxResults?: Volatile<number>
  maxContentChars?: Volatile<number>
  enableRunInBackground?: Volatile<boolean>
  promoteOnTimeout?: Volatile<boolean>
  foregroundWaitMs?: Volatile<number>
}

/** The plain values {@link resolveScholarlyConfig} produces from a live section. */
export interface ResolvedScholarlyConfig {
  email?: string
  s2ApiKeyEnv?: string
  ncbiApiKeyEnv?: string
  openalexApiKeyEnv?: string
  maxResults: number
  maxContentChars: number
  enableRunInBackground: boolean
  promoteOnTimeout: boolean
  foregroundWaitMs: number
}

export const ScholarlyConfig = Schema.object({
  email: Schema.string()
    .description(
      'Contact email sent to Crossref, OpenAlex, and NCBI/Europe PMC (polite pool for higher rate limits)',
    )
    .volatile(),
  s2ApiKeyEnv: Schema.string()
    .role('credential-ref')
    .default('')
    .description(
      `Credential reference for the Semantic Scholar API key (suggested: ${SCHOLARLY_CREDENTIAL_REFERENCE_NAMES.semanticScholar}); empty disables the key.`,
    )
    .volatile(),
  ncbiApiKeyEnv: Schema.string()
    .role('credential-ref')
    .default('')
    .description(
      `Credential reference for the NCBI / PubMed API key (suggested: ${SCHOLARLY_CREDENTIAL_REFERENCE_NAMES.ncbi}); empty disables the key.`,
    )
    .volatile(),
  openalexApiKeyEnv: Schema.string()
    .role('credential-ref')
    .default('')
    .description(
      `Credential reference for the OpenAlex API key (suggested: ${SCHOLARLY_CREDENTIAL_REFERENCE_NAMES.openalex}); empty disables the key.`,
    )
    .volatile(),
  maxResults: Schema.number()
    .default(20)
    .min(1)
    .step(1)
    .max(100)
    .description('Maximum number of papers returned in a single search')
    .volatile(),
  maxContentChars: Schema.number()
    .default(12_000)
    .min(1_000)
    .step(1)
    .max(50_000)
    .description('Character ceiling for chunked full-text reading')
    .volatile(),
  enableRunInBackground: Schema.boolean()
    .default(true)
    .description('Offer explicit background execution on long scholarly tools')
    .volatile(),
  promoteOnTimeout: Schema.boolean()
    .default(true)
    .description('Promote a long scholarly foreground call to a background job')
    .volatile(),
  foregroundWaitMs: Schema.number()
    .default(30_000)
    .min(1)
    .step(1)
    .max(240_000)
    .description('Foreground wait before a long scholarly call is promoted')
    .volatile(),
})

export const ScholarlyConfigSchema = ScholarlyConfig

/** Credential config fields of the pre-reference schema. */
const REMOVED_CREDENTIAL_FIELDS = ['s2Key', 'ncbiKey', 'openalexKey'] as const

/** How the removed literal-key fields in one raw section are classified by effect. */
export interface LegacyCredentialEffects {
  /** Non-empty old keys whose effect was lost; name them without rejecting the mount. */
  readonly lost: string[]
  /** Values no released schema accepted; these fail as misconfiguration. */
  readonly invalid: string[]
}

/**
 * Classify the removed literal-key fields a raw section still carries.
 *
 * Empty, whitespace-only, and `undefined` values are ignored. A non-empty
 * string is reported as lost-effect without blocking the mount. A non-string
 * value is invalid configuration.
 * @param section - the raw section the loader delivered.
 * @returns the lost-effect and invalid field names, in schema order.
 */
export function legacyCredentialEffectsOf(section: object): LegacyCredentialEffects {
  const lost: string[] = []
  const invalid: string[] = []
  for (const field of REMOVED_CREDENTIAL_FIELDS) {
    if (!Object.hasOwn(section, field)) continue
    const value = (section as Record<string, unknown>)[field]
    if (value === undefined) continue
    if (typeof value === 'string') {
      if (value.trim().length > 0) lost.push(field)
    } else {
      invalid.push(field)
    }
  }
  return { lost, invalid }
}

/**
 * Build the mount error for removed literal-key fields holding values no
 * released schema accepted.
 * @param fields - the invalid field names.
 * @returns an error naming the fields and the migration, never a value.
 */
export function invalidLegacyCredentialFieldsError(fields: readonly string[]): Error {
  const names = SCHOLARLY_CREDENTIAL_REFERENCE_NAMES
  return new Error(
    `dsh-zotero/scholarly: config field(s) ${fields.join(', ')} must be strings. ` +
      `Remove them from the scholarly config in the profile's cordis.patch.yml, store each key in the host credentials store, ` +
      `and set s2ApiKeyEnv/ncbiApiKeyEnv/openalexApiKeyEnv to ${names.semanticScholar}/${names.ncbi}/${names.openalex} (or your own reference names). ` +
      'Rotate the old key: it was stored as plaintext configuration.',
  )
}

/**
 * Build the lost-effect warning for removed literal-key fields that still hold
 * a non-empty key.
 * @param fields - the lost-effect field names.
 * @returns a message naming the fields and the migration, never a value.
 */
export function lostLegacyCredentialFieldsMessage(fields: readonly string[]): string {
  const names = SCHOLARLY_CREDENTIAL_REFERENCE_NAMES
  return (
    `dsh-zotero/scholarly: config field(s) ${fields.join(', ')} were removed in favor of credential references and no longer take effect. ` +
    `Remove them from the scholarly config in the profile's cordis.patch.yml, store each key in the host credentials store, ` +
    `and set s2ApiKeyEnv/ncbiApiKeyEnv/openalexApiKeyEnv to ${names.semanticScholar}/${names.ncbi}/${names.openalex} (or your own reference names). ` +
    'Rotate the old key: it was stored as plaintext configuration.'
  )
}

/**
 * Read one live field's current value.
 * @param value - a volatile reference, a plain value, or nothing.
 * @returns the current value, or undefined when the field is absent.
 */
function current<T>(value: unknown): T | undefined {
  return currentVolatile(value as T | Volatile<T> | undefined)
}

/**
 * Project one live config section into the plain values the tools read.
 *
 * Bounds are **not** re-applied here: the schema already refused anything
 * outside them at commit time, and a direct construction path (a test, an
 * embedder) is expected to supply values it validated itself.
 * @param input - the live section, as the loader delivered it.
 * @returns the resolved values.
 */
export function resolveScholarlyConfig(input?: Partial<ScholarlyConfig>): ResolvedScholarlyConfig {
  return {
    email: current<string>(input?.email)?.trim() || undefined,
    s2ApiKeyEnv: current<string>(input?.s2ApiKeyEnv)?.trim() || undefined,
    ncbiApiKeyEnv: current<string>(input?.ncbiApiKeyEnv)?.trim() || undefined,
    openalexApiKeyEnv: current<string>(input?.openalexApiKeyEnv)?.trim() || undefined,
    // The schema's defaults are the only source of these numbers and flags,
    // but a section that bypassed the schema still needs values to run with.
    // That is the one place a literal belongs: it mirrors the schema, and the
    // schema owns validation.
    maxResults: current<number>(input?.maxResults) ?? 20,
    maxContentChars: current<number>(input?.maxContentChars) ?? 12_000,
    enableRunInBackground: current<boolean>(input?.enableRunInBackground) ?? true,
    promoteOnTimeout: current<boolean>(input?.promoteOnTimeout) ?? true,
    foregroundWaitMs: current<number>(input?.foregroundWaitMs) ?? 30_000,
  }
}
