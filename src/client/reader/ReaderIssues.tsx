/**
 * The reader's toolbar notice affordance: a warning button that opens the
 * active issues in a host dialog, with the same conditions mirrored to
 * assistive technology. Transient outcomes leave through the shell toast lane.
 * @module dsh-zotero/client/reader/ReaderIssues
 */

import { useState, type ReactNode } from 'react'
import {
  Button,
  IconWarningTriangleOutlineRegular,
  Modal,
  StateDot,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { IconButton } from '../components/IconButton.tsx'
import css from './reader.module.css'

type Translate = PropsLocale<'zoteroReader'>['t']

/** One persistent condition that keeps the reader from a clean result. */
export interface ReaderIssue {
  /** Localized sentence; actions and parameters are already resolved. */
  readonly text: string
  readonly tone: 'warning' | 'error'
  /** Optional recovery offered in the dialog (retry, cancel, choose a page). */
  readonly action?: { readonly label: string; readonly onSelect: () => void }
}

/**
 * Render the toolbar warning button and its issue dialog, or nothing when the
 * reader has no open issue.
 * @param props.t - reader locale seat.
 * @param props.issues - active issues, newest state first.
 * @returns the affordance plus its dialog.
 */
export function ReaderIssues({
  t,
  issues,
}: {
  readonly t: Translate
  readonly issues: readonly ReaderIssue[]
}): ReactNode {
  const [open, setOpen] = useState(false)
  if (issues.length === 0) return null
  const summary = t('readerIssues', { count: issues.length })
  return (
    <>
      {/* Announce the active conditions without opening the dialog. */}
      <ul className={css.srOnly} role="status" aria-live="polite">
        {issues.map((issue, index) => (
          <li key={`${issue.text}:${String(index)}`}>{issue.text}</li>
        ))}
      </ul>
      <Tooltip label={summary} side="bottom" delayMs={400}>
        <IconButton
          data-reader-issues=""
          icon={<IconWarningTriangleOutlineRegular size={14} />}
          aria-label={summary}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        />
      </Tooltip>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={summary}
        closeLabel={t('readerIssuesClose')}
        tone="warning"
      >
        <ul className={css.issueList}>
          {issues.map((issue, index) => (
            <li key={`${issue.text}:${String(index)}`} className={css.issueRow}>
              <StateDot state={issue.tone} />
              <span>{issue.text}</span>
              {issue.action && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    issue.action?.onSelect()
                    setOpen(false)
                  }}
                >
                  {issue.action.label}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Modal>
    </>
  )
}
