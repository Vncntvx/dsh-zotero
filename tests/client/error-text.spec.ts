/** UI failures never leak raw English Error.message into a localized surface. */
import { describe, expect, it } from 'vitest'
import { ClientFailure, userFacingErrorText } from '../../src/client/error-text.ts'
import { en, zh, type ZoteroLocaleKey } from '../../src/client/locales.ts'

const translate = (dictionary: Record<ZoteroLocaleKey, string>) =>
  ((key: ZoteroLocaleKey, params?: Record<string, string | number>) => {
    let text = dictionary[key]
    for (const [name, value] of Object.entries(params ?? {}))
      text = text.replace(`{${name}}`, String(value))
    return text
  }) as never

describe('client error text', () => {
  it('maps known codes and unknown errors to localized text', () => {
    const t = translate(zh)
    expect(
      userFacingErrorText({ code: 'ZOTERO_URL_PDF_DISABLED', message: 'Raw English' }, t),
    ).toBe('URL PDF 阅读未启用')
    expect(userFacingErrorText(new Error('Internal English failure'), t)).toBe('操作失败，请重试')
    expect(userFacingErrorText('raw string', t)).toBe('操作失败，请重试')
    expect(zh.errorUnknown).not.toMatch(/Error|failed/)
  })

  it('reads typed remote codes from details and maps approval and library failures', () => {
    const t = translate(zh)
    expect(
      userFacingErrorText(
        {
          code: 'zotero/url-pdf',
          message: 'Raw English',
          details: { code: 'ZOTERO_URL_PDF_TIMEOUT' },
        },
        t,
      ),
    ).toBe('PDF 下载超时')
    expect(userFacingErrorText({ code: 'ZOTERO_WRITE_APPROVAL_UNAVAILABLE' }, t)).toBe(
      '写入授权不可用',
    )
    expect(
      userFacingErrorText(
        {
          code: 'zotero/write',
          message: 'Raw English',
          details: { code: 'ZOTERO_WRITE_APPROVAL_UNAVAILABLE' },
        },
        t,
      ),
    ).toBe('写入授权不可用')
    expect(userFacingErrorText({ code: 'libraryErrorPagination', message: 'Raw English' }, t)).toBe(
      zh.libraryErrorPagination,
    )
    expect(userFacingErrorText({ code: 4 }, t)).toBe(zh.errorUnknown)
  })

  it('keeps client failures localizable at render time', () => {
    const failure = new ClientFailure('errorPdfTabClosed')
    expect(userFacingErrorText(failure, translate(en))).toBe('The PDF tab is closed.')
    expect(userFacingErrorText(failure, translate(zh))).toBe('PDF 标签页已关闭')
  })
})
