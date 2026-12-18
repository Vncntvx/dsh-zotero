/**
 * The `dsh-zotero/cordis` function entry mounted as a real Cordis plugin.
 *
 * The Loader normalizer test only proves the namespace shape; this lane mounts
 * the namespace through `ctx.plugin`, so an `apply` that returns the service
 * instance (an invalid effect) fails here instead of passing a shape check.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { MemorySessionDataService } from '@deepseek-ai/dsh-agent-loop-testkit'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import ZoteroService from '../../src/index.js'
import { MockZotero } from '../helpers/mock-zotero.js'

let mock: MockZotero | undefined
let ctx: Context | undefined

afterEach(async () => {
  await ctx?.fiber.dispose()
  ctx = undefined
  await mock?.close()
  mock = undefined
})

describe('the ./cordis function-plugin entry', () => {
  it('mounts the service and registers write tools when writeEnabled', async () => {
    mock = await MockZotero.start()
    ctx = new Context()
    class StubSettings extends Service {
      constructor(settingsCtx: Context) {
        super(settingsCtx, 'settings')
      }

      configure(_config: { auto: boolean }, _fiber: unknown): void {}
    }
    await ctx.plugin(StubSettings)
    await ctx.plugin(MemorySessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt, {})
    await ctx.plugin(ToolRuntime, {})
    ctx.tools.setRoot(new NativeToolRegistry())

    const entry = await import('../../src/cordis.js')
    const fiber = ctx.plugin(entry, { baseUrl: mock.baseUrl, writeEnabled: true })
    await fiber

    expect(ctx.get('zotero')).toBeInstanceOf(ZoteroService)
    expect(ctx.tools.get('zotero_search')).toBeDefined()
    expect(ctx.tools.get('zotero_create_note')).toBeDefined()
  })

  it('keeps write tools off when writeEnabled is false', async () => {
    mock = await MockZotero.start()
    ctx = new Context()
    class StubSettings extends Service {
      constructor(settingsCtx: Context) {
        super(settingsCtx, 'settings')
      }

      configure(_config: { auto: boolean }, _fiber: unknown): void {}
    }
    await ctx.plugin(StubSettings)
    await ctx.plugin(MemorySessionDataService)
    await ctx.plugin(SessionProjectionRegistry)
    await ctx.plugin(SystemPrompt, {})
    await ctx.plugin(ToolRuntime, {})
    ctx.tools.setRoot(new NativeToolRegistry())

    const entry = await import('../../src/cordis.js')
    await ctx.plugin(entry, { baseUrl: mock.baseUrl })

    expect(ctx.get('zotero')).toBeInstanceOf(ZoteroService)
    expect(ctx.tools.get('zotero_search')).toBeDefined()
    expect(ctx.tools.get('zotero_create_note')).toBeUndefined()
  })
})
