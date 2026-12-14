/**
 * DN-55: replace this declaration when the deliverables package exposes its
 * ConversationTurnDataMap augmentation through a public entry.
 */

import type { PresentedFile } from '@deepseek-ai/dsh-tool-present/types'

/** A file a successful first-party mutation wrote in this turn. */
export interface ProducedPath {
  readonly path: string
  readonly argumentPath?: string
}

/** A declared file with its authorized open coordinates. */
export interface PresentedPath extends PresentedFile {
  readonly seq: number
  readonly index: number
}

/** The latest `workspace/changes` announcement of one turn. */
export interface ChangesTurnData {
  readonly seq: number
}

/** Immutable produced-file facts published against one turn. */
export interface DeliverablesTurnData {
  readonly produced: readonly ProducedPath[]
  readonly presented?: readonly PresentedPath[]
  readonly changes?: ChangesTurnData
}

declare module '@deepseek-ai/dsh-client-ui-conversation/client' {
  interface ConversationTurnDataMap {
    /** Produced paths, change announcements, and deliveries accumulated in this turn. */
    deliverables: DeliverablesTurnData
  }
}
