/**
 * SECURITY.md is the published egress inventory. Pin the EasyScholar endpoint
 * to the implementation and require the disclosure of its opt-in and the
 * other external egress families so a review change cannot drop them silently.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ZOTERO_WRITE_TOOL_NAMES } from '../../src/constants.js'

const security = readFileSync(new URL('../../SECURITY.md', import.meta.url), 'utf8')
const journalMetrics = readFileSync(
  new URL('../../src/library/journal-metrics.ts', import.meta.url),
  'utf8',
)

describe('SECURITY.md external egress inventory', () => {
  it('names the EasyScholar endpoint, its opt-in flag, and its credential reference', () => {
    const endpoint = /const ENDPOINT = '([^']+)'/u.exec(journalMetrics)?.[1]
    expect(endpoint).toBe('https://www.easyscholar.cc/open/getPublicationRank')
    const host = new URL(endpoint ?? '').host
    expect(security).toContain(host)
    expect(security).toContain(endpoint ?? '')
    expect(security).toContain('journalMetricsEnabled')
    expect(security).toContain('easyScholarSecretKeyRef')
    expect(security).toContain('client disclosure, not a')
  })

  it('keeps the loopback, scholarly, MinerU, and model-download boundaries named', () => {
    expect(security).toContain('Zotero Local API')
    expect(security).toContain('dsh-zotero/scholarly')
    expect(security).toContain('MinerU')
    expect(security).toContain('dsh-zotero/enrichment')
    expect(security).toContain('model downloads')
    expect(security).toContain('src/enrichment/model-download-client.ts')
    expect(ZOTERO_WRITE_TOOL_NAMES.length).toBe(15)
  })
})
