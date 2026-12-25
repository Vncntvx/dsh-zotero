/**
 * One-line display text of a thrown value, shared by the render-fault
 * fallbacks (surface and card boundaries).
 */

/** The first line of a thrown value, as a fallback's one-line detail. */
export function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  const firstLine = message.split('\n')[0].trim()
  return firstLine || String(error)
}

import { userFacingErrorText } from './error-text.ts'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ZoteroLocaleKey } from './locales.ts'

/** A client-authored failure whose text is chosen at render time in the active locale. */
export class ClientFailure extends Error {
  constructor(
    readonly key: ZoteroLocaleKey,
    readonly params?: Record<string, string | number>,
  ) {
    super(key)
    this.name = 'ClientFailure'
  }
}

const ERROR_KEYS: Readonly<Record<string, ZoteroLocaleKey>> = {
  ZOTERO_CREDENTIAL_UNAVAILABLE: 'errorCredential',
  ZOTERO_CREDENTIALS_UNAVAILABLE: 'errorCredential',
  ZOTERO_URL_PDF_DISABLED: 'errorUrlPdfDisabled',
  ZOTERO_URL_PDF_BUSY: 'errorUrlPdfBusy',
  ZOTERO_URL_PDF_NOT_URL: 'errorUrlPdfNotUrl',
  ZOTERO_URL_PDF_REDIRECT: 'errorUrlPdfRedirect',
  ZOTERO_URL_PDF_HTTP: 'errorUrlPdfHttp',
  ZOTERO_URL_PDF_NOT_PDF: 'errorUrlPdfNotPdf',
  ZOTERO_URL_PDF_TIMEOUT: 'errorUrlPdfTimeout',
  ZOTERO_URL_PDF_FORBIDDEN_TARGET: 'errorUrlPdfForbiddenTarget',
  ZOTERO_URL_PDF_TOO_LARGE: 'errorUrlPdfTooLarge',
  ZOTERO_URL_PDF_NETWORK: 'errorUrlPdfNetwork',
}

/** Return localized display text for a failure; unknown errors use the generic message. */
export function userFacingErrorText(cause: unknown, t: TranslateNS<'zotero'>): string {
  if (cause instanceof ClientFailure) return t(cause.key, (cause.params ?? {}) as never) as string
  if (cause !== null && typeof cause === 'object') {
    const code = 'code' in cause && typeof cause.code === 'string' ? cause.code : undefined
    if (code !== undefined) {
      if (code.startsWith('libraryError')) return t(code as ZoteroLocaleKey) as string
      const key = ERROR_KEYS[code]
      if (key !== undefined) return t(key) as string
      if (code === 'ZOTERO_WRITE_APPROVAL_UNAVAILABLE') return t('errorWriteApproval') as string
    }
  }
  return t('errorUnknown') as string
}
