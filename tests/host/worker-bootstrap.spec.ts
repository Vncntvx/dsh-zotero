/**
 * The semantic Worker imports the host-resolved Harness profile-resolution
 * banner before its business runtime, and the entry helper rewrites only
 * development `.js` specifiers.
 * @module tests/host/worker-bootstrap
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { workerEntryUrl } from '../../src/enrichment/worker-bootstrap.js'

const WORKER_BOOTSTRAP = '@deepseek-ai/dsh-app-boot/worker/profile-resolution-bootstrap'
const workerSource = readFileSync(
  new URL('../../src/enrichment/semantic/model-worker.ts', import.meta.url),
  'utf8',
)
const embedderSource = readFileSync(
  new URL('../../src/enrichment/semantic/worker-embedder.ts', import.meta.url),
  'utf8',
)
const bootstrapSource = readFileSync(
  new URL('../../src/enrichment/worker-bootstrap.ts', import.meta.url),
  'utf8',
)

describe('semantic Worker bootstrap', () => {
  it('resolves the official banner in the parent and imports it before the business runtime', () => {
    expect(embedderSource).toContain(WORKER_BOOTSTRAP)
    const banner = workerSource.indexOf('await import(bootstrap)')
    const runtime = workerSource.indexOf("await import('./worker-runtime.js')")
    expect(banner).toBeGreaterThan(-1)
    expect(runtime).toBeGreaterThan(banner)
    expect(workerSource).not.toContain(`from '${WORKER_BOOTSTRAP}'`)
  })

  it('keeps no hard-coded Harness package list in the entry helper', () => {
    expect(bootstrapSource).not.toContain('hostPackages')
    expect(bootstrapSource).not.toContain(WORKER_BOOTSTRAP)
    expect(bootstrapSource).not.toMatch(/dsh-error|dsh-tools|dsh-typert-protocol/)
  })

  it('wraps a development entry with the TypeScript rewrite only', () => {
    const entry = workerEntryUrl(new URL('./model-worker.js', import.meta.url))
    expect(entry.protocol).toBe('data:')
    const source = decodeURIComponent(entry.href.slice('data:text/javascript,'.length))
    expect(source).toContain("specifier.endsWith('.js')")
    expect(source).not.toContain('dsh-error')
    expect(source).not.toContain('dsh-app-boot')
  })
})
