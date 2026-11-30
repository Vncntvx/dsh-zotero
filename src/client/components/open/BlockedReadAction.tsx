/**
 * The blocked form of the in-app PDF read action: the ref belongs to a
 * different Zotero database, so resolving it against the connected instance
 * could show the wrong document. The button stays focusable (`aria-disabled`,
 * not native `disabled`, because a native disabled button receives no pointer
 * or focus events, so no tooltip could anchor to it), explains the mismatch
 * through a tooltip and a screen-reader description, and never executes. The
 * visible label is the accessible name; the tooltip is never the only
 * explanation. Clipboard actions are never gated: the deep link is data, and
 * copying it does not touch the instance.
 * @module dsh-zotero/client/components/open/BlockedReadAction
 */

import { useId } from 'react'
import clsx from 'clsx'
import { Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './open.module.css'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'

interface BlockedReadActionProps {
  readonly label: string
  readonly t: TranslateNS<'zotero'>
  /** The button's class; defaults to the shared action button. */
  readonly className?: string
}

/** One blocked read action: disabled but focusable, with its reason exposed. */
export function BlockedReadAction({ label, t, className }: BlockedReadActionProps) {
  const reason = t('databaseMismatch')
  const reasonId = useId()
  return (
    <>
      <Tooltip label={reason}>
        <Button
          variant="outline"
          size="sm"
          className={clsx(className, css.blocked)}
          aria-disabled="true"
          aria-describedby={reasonId}
          onClick={(event) => {
            // aria-disabled keeps real activation out; the block is the point.
            event.preventDefault()
          }}
        >
          {label}
        </Button>
      </Tooltip>
      <span id={reasonId} className={css.srOnly}>
        {reason}
      </span>
    </>
  )
}
