/**
 * The shell-write detector reads the harness shell tools by name and parameter
 * key. Pin those names to the target tag so a host rename fails this spec
 * instead of silently blinding the detector.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { detectShellWrite, SHELL_TOOL_NAMES } from '../../../src/shell-write-detector.js'
import { pinnedHarness } from '../../../scripts/style-tokens.mjs'

interface ShellToolsPin {
  readonly pin: string
  readonly tools: Record<string, Record<string, string>>
}

const fixture = JSON.parse(
  readFileSync(new URL('../../fixtures/harness-shell-tools-pin.json', import.meta.url), 'utf8'),
) as ShellToolsPin
const config = { baseUrl: 'http://127.0.0.1:23119/api' } as const
const write = `curl -X POST -d '{}' ${config.baseUrl}/users/0/items`

describe('the harness shell tool contract pin', () => {
  it('covers exactly the shell tools the detector reads', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
    ) as Parameters<typeof pinnedHarness>[0]
    expect(fixture.pin).toBe(`dsh-v${pinnedHarness(manifest)}`)
    expect([...SHELL_TOOL_NAMES].sort()).toEqual(Object.keys(fixture.tools).sort())
  })

  it('denies a bash write when the optional description is absent', () => {
    expect(
      detectShellWrite(config, {
        name: 'bash',
        arguments: { [fixture.tools['bash']?.['command'] ?? 'command']: write },
      }),
    ).toBeDefined()
  })

  it.each(Object.keys(fixture.tools))('denies a write through the pinned %s parameter', (name) => {
    const parameters = fixture.tools[name] ?? {}
    const args: Record<string, unknown> = {}
    if (name === 'terminal_send') {
      args.sessionId = 't1'
      args[parameters['text'] ?? 'text'] = write
      args[parameters['submit'] ?? 'submit'] = true
    } else {
      args[parameters['command'] ?? 'command'] = write
    }
    expect(detectShellWrite(config, { name, arguments: args })).toBeDefined()
  })
})
