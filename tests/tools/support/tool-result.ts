import type { ToolResult } from '@deepseek-ai/dsh-tools'
import type { HostLane } from '../../helpers/lanes/host-lane.js'

export function definition(lane: HostLane, name: string) {
  const tool = lane.tool(name)
  if (!tool) throw new Error(`tool ${name} not registered`)
  return tool
}

export async function refusal(lane: HostLane, name: string, args: Record<string, unknown>) {
  const result = await lane.runTool(name, args)
  const first = result.content[0]
  if (!result.isError || first?.type !== 'text')
    throw new Error(`expected ${name} to refuse with text`)
  return first.text
}

export function ok(meta: ToolResult['meta']): ToolResult {
  return {
    content: [{ type: 'text', text: 'x' }],
    isError: false,
    ...(meta === undefined ? {} : { meta }),
  }
}
