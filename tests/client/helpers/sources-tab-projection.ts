import type { ChatNode, ChatSnapshot } from '@deepseek-ai/dsh-client-ui-chat/client'
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-ui-conversation/client'
import { buildSourceWorkspace } from '../../../src/sources/ledger.js'
import type { SourceWorkspace } from '../../../src/sources/model.ts'

/**
 * Build the fixture projection from a chat snapshot. Production never folds
 * the chat window; this helper exists only so view specs can supply a
 * projection without duplicating every fixture.
 * @param snapshot - the chat snapshot to fold.
 * @returns the fixture workspace.
 */
export function projectionOfChat(snapshot: ChatSnapshot): SourceWorkspace {
  const blocks: ToolCallBlock[] = []
  const visit = (block: ToolCallBlock): void => {
    blocks.push(block)
    for (const child of block.subCalls) visit(child)
  }
  for (const key of snapshot.order) {
    const node = snapshot.nodes.get(key) as ChatNode | undefined
    if (node?.kind !== 'tool-call' || node.visibility !== 'visible') continue
    visit(node.data.root)
  }
  return buildSourceWorkspace(blocks)
}
