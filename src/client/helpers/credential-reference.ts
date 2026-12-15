/**
 * The credential-reference grammar both settings controllers share, and the
 * staged field spec that validates one. One definition keeps the client aligned
 * with the host's `role('credential-ref')` grammar and with the other form.
 */

import type { SettingsFieldSpec } from '@deepseek-ai/dsh-client-ui-primitives/client'

/** A POSIX-style environment-variable name, mirroring the host's grammar. */
export const CREDENTIAL_REFERENCE = /^[A-Za-z_][A-Za-z0-9_]*$/

/** The observable facts of a failed credential-status read. */
export interface CredentialReadFailure {
  readonly code?: string
  readonly message: string
}

/** One credential answer, reduced to the facts a form renders. */
export interface CredentialInfo {
  readonly configured: boolean
  readonly writable: boolean
  readonly failure?: CredentialReadFailure
}

/** Normalize a rejected credential call or an error projection for display. */
export function credentialFailureOf(error: unknown): CredentialReadFailure {
  if (typeof error === 'object' && error !== null) {
    const record = error as { readonly code?: unknown; readonly message?: unknown }
    const message =
      typeof record.message === 'string'
        ? record.message
        : error instanceof Error
          ? error.message
          : String(error)
    return typeof record.code === 'string' ? { code: record.code, message } : { message }
  }
  return { message: String(error) }
}

/** The staged field spec for one credential-reference text input. */
export function credentialRefFieldSpec(field: string): SettingsFieldSpec {
  return {
    field,
    format: (value) => (typeof value === 'string' ? value : ''),
    parse: (text) => {
      const trimmed = text.trim()
      if (trimmed === '') return { kind: 'clear' }
      return CREDENTIAL_REFERENCE.test(trimmed) ? { kind: 'set', value: trimmed } : undefined
    },
  }
}
