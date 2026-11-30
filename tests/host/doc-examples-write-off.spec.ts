/**
 * The write-off composition omits `scholarly_save_to_zotero`. Its documented
 * examples still get counted: the write-enabled gate validates them, and the
 * write-off gate skips exactly that tool.
 * @module tests/host/doc-examples-write-off
 */

import { readFileSync } from 'node:fs'
import { Context } from '@deepseek-ai/cordis'
import { createVolatile } from '@deepseek-ai/cosmokit'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import LocalJobRegistry from '@deepseek-ai/dsh-jobs-local'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import ZoteroService from '../../src/index.js'
import { ScholarlyService } from '../../src/scholarly/service.js'
import { SCHOLARLY_SAVE_TOOL_NAME } from '../../src/constants.js'
import { mountSystemPrompt } from '../helpers/lanes/tool-context.js'

const SAVE_CALL = `${SCHOLARLY_SAVE_TOOL_NAME}(`

describe('documented save example with the write surface off', () => {
  let ctx: Context

  beforeAll(async () => {
    ctx = new Context()
    await mountSystemPrompt(ctx)
    await ctx.plugin(ToolRuntime, {})
    ctx.tools.setRoot(new NativeToolRegistry())
    await ctx.plugin(LocalJobRegistry, {})
    ctx.jobs.attachController('doc examples write off')
    await ctx.plugin(ZoteroService, {
      baseUrl: 'http://127.0.0.1:23119/api',
      writeEnabled: false,
    })
    new ScholarlyService(ctx, { email: createVolatile('doc-examples@example.edu') })
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  afterAll(async () => {
    await ctx.fiber.dispose()
  })

  it('keeps the documented call while withholding the unregistered tool', () => {
    const docs = readFileSync(new URL('../../docs/tools.md', import.meta.url), 'utf8')
    expect(docs).toContain(SAVE_CALL)
    expect(ctx.tools.get(SCHOLARLY_SAVE_TOOL_NAME)).toBeUndefined()
  })
})
