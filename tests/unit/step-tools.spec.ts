/**
 * The step tool-name resolver under a native root and the structured PTC root
 * adapter. The native path reads step declarations only; the PTC path validates
 * the pinned host contract, passes the exact agent and step to the selected
 * root, merges the step's fixed binding names, and caches per assembly.
 */

import type { AssembleContext } from '@deepseek-ai/dsh-system-prompt'
import {
  RUN_CODE_NAME,
  defineTool,
  type ToolDefinition,
  type ToolStep,
  type ToolsService,
} from '@deepseek-ai/dsh-tools'
import { describe, expect, it, vi } from 'vitest'
import { stepToolNamesOf } from '../../src/step-tools.js'
import { admittedStep } from '../helpers/tool-set.js'

function probeDefinition(name: string): ToolDefinition {
  return defineTool({
    name,
    description: `${name} probe definition.`,
    parameters: {},
    output: { schema: { type: 'string' }, render: () => [] },
    execute: async () => 'ok',
  })
}

const runCode = probeDefinition(RUN_CODE_NAME)
const search = probeDefinition('zotero_search')
const createNote = probeDefinition('zotero_create_note')

function fakeTools(selectBaseRoot: (scope: object) => unknown): ToolsService {
  return { selectBaseRoot } as unknown as ToolsService
}

describe('stepToolNamesOf', () => {
  it('returns undefined without a resolvable step or for another scope', () => {
    const agent = {}
    const select = vi.fn(() => {
      throw new Error('the guard must not read a root')
    })
    const tools = { selectBaseRoot: select } as unknown as ToolsService

    expect(stepToolNamesOf({ scope: agent }, tools)).toBeUndefined()
    expect(
      stepToolNamesOf({ toolStep: admittedStep(agent, [search]), scope: {} }, tools),
    ).toBeUndefined()
    expect(select).not.toHaveBeenCalled()
  })

  it('keeps native steps on declarations without reading the selected root', () => {
    const agent = {}
    const step = admittedStep(agent, [search, createNote])
    const select = vi.fn(() => {
      throw new Error('a native step has no PTC bindings')
    })
    const tools = { selectBaseRoot: select } as unknown as ToolsService

    expect(stepToolNamesOf({ toolStep: step, scope: agent }, tools)).toEqual(
      new Set(['zotero_search', 'zotero_create_note']),
    )
    expect(select).not.toHaveBeenCalled()
  })

  it('merges the step-pinned PTC bindings through the selected root', () => {
    const agent = {}
    const step = admittedStep(agent, [runCode])
    const root = {
      declaredBy: vi.fn((candidate: ToolStep | undefined) => candidate === step),
      bindings: vi.fn((scope: object, candidate: ToolStep) => {
        expect(scope).toBe(agent)
        expect(candidate).toBe(step)
        return [search, createNote]
      }),
    }
    const select = vi.fn(function (this: unknown, scope: object) {
      expect(this).toBe(tools)
      expect(scope).toBe(agent)
      return root
    })
    const tools = { selectBaseRoot: select } as unknown as ToolsService

    const names = stepToolNamesOf({ toolStep: step, scope: agent }, tools)

    expect(names).toEqual(new Set([RUN_CODE_NAME, 'zotero_search', 'zotero_create_note']))
    expect(select).toHaveBeenCalledWith(agent)
    expect(root.declaredBy).toHaveBeenCalledWith(step)
    expect(root.bindings).toHaveBeenCalledWith(agent, step)
  })

  it('resolves one assembly once across repeated section reads', () => {
    const agent = {}
    const step = admittedStep(agent, [runCode])
    const select = vi.fn(() => ({
      declaredBy: () => true,
      bindings: () => [search],
    }))
    const tools = fakeTools(select)
    const context: AssembleContext = { toolStep: step, scope: agent }

    const first = stepToolNamesOf(context, tools)
    const second = stepToolNamesOf(
      context,
      fakeTools(() => {
        throw new Error('the cached assembly must not resolve bindings again')
      }),
    )

    expect(second).toBe(first)
    expect(first).toEqual(new Set([RUN_CODE_NAME, 'zotero_search']))
    expect(select).toHaveBeenCalledTimes(1)
  })

  it('fails clearly when the pinned host root selector is missing', () => {
    const agent = {}
    const step = admittedStep(agent, [runCode])

    expect(() => stepToolNamesOf({ toolStep: step, scope: agent }, {} as ToolsService)).toThrow(
      /run_code[\s\S]*DN-62/u,
    )
  })

  it('fails clearly when the selected root lacks the PTC binding contract', () => {
    const agent = {}
    const step = admittedStep(agent, [runCode])
    const malformed = [undefined, null, {}, { declaredBy: () => true }, { bindings: () => [] }]
    for (const root of malformed) {
      expect(() =>
        stepToolNamesOf(
          { toolStep: step, scope: agent },
          fakeTools(() => root),
        ),
      ).toThrow(/run_code[\s\S]*DN-62/u)
    }
  })

  it('fails clearly when the selected root does not declare the step', () => {
    const agent = {}
    const step = admittedStep(agent, [runCode])
    const bindings = vi.fn(() => [search])
    const root = { declaredBy: () => false, bindings }

    expect(() =>
      stepToolNamesOf(
        { toolStep: step, scope: agent },
        fakeTools(() => root),
      ),
    ).toThrow(/run_code[\s\S]*DN-62/u)
    expect(bindings).not.toHaveBeenCalled()
  })

  it('propagates root and binding failures without rewriting them', () => {
    const agent = {}
    const step = admittedStep(agent, [runCode])
    const selectorFailure = new Error('root unavailable')
    expect(() =>
      stepToolNamesOf(
        { toolStep: step, scope: agent },
        fakeTools(() => {
          throw selectorFailure
        }),
      ),
    ).toThrow(selectorFailure)

    const bindingFailure = new Error('binding composition failed')
    const root = {
      declaredBy: () => true,
      bindings: () => {
        throw bindingFailure
      },
    }
    expect(() =>
      stepToolNamesOf(
        { toolStep: step, scope: agent },
        fakeTools(() => root),
      ),
    ).toThrow(bindingFailure)
  })
})
