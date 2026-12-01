/** The bibliographic table's label/value row shared by both library panels. */

import type { ReactNode } from 'react'
import clsx from 'clsx'
import {
  IconCheckOutlineRegular,
  IconCopyOutlineRegular,
  IconLinkOutlineRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { IconButton } from '../IconButton.tsx'
import { useCopyFeedback } from '../useCopyFeedback.ts'
import { webUrlOf } from '../../actions/web-url.ts'
import css from './inspector.module.css'

/**
 * Render one row of the metadata table.
 * @param props.label - the row's term.
 * @param props.value - the readable value.
 * @param props.actions - optional trailing copy/open controls.
 * @returns the row.
 */
export function MetaRow({
  label,
  value,
  actions,
}: {
  label: string
  value: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className={css.metaRow}>
      <dt className={clsx(css.caption, css.metaLabel)}>{label}</dt>
      <dd className={css.metaValue}>
        {actions === undefined ? (
          value
        ) : (
          <div className={css.metaActionRow}>
            <span className={css.metaText}>{value}</span>
            <div className={css.metaActions}>{actions}</div>
          </div>
        )}
      </dd>
    </div>
  )
}

/** Localized labels of a copyable row's controls. */
export interface CopyableMetaRowLabels {
  /** Tooltip/accessible verb for the copy control. */
  readonly copy: string
  /** Copy control label while its feedback window is open. */
  readonly copied: string
  /** Suffix naming the open control's destination. */
  readonly open: string
}

/**
 * Render a row whose value can be copied and, when it is a web URL, opened.
 * @param props.label - the row's term, also part of the copy control's name.
 * @param props.value - the displayed and copied text.
 * @param props.openUrl - the raw URL; non-web values expose no open control.
 * @param props.labels - localized control labels.
 * @returns the row.
 */
export function CopyableMetaRow({
  label,
  value,
  openUrl,
  labels,
}: {
  readonly label: string
  readonly value: string
  readonly openUrl?: string
  readonly labels: CopyableMetaRowLabels
}) {
  const { phase, copyText } = useCopyFeedback(value)
  const copied = phase === 'done'
  const webUrl = webUrlOf(openUrl)

  return (
    <MetaRow
      label={label}
      value={value}
      actions={
        <>
          <Tooltip
            label={copied ? labels.copied : `${value} (${labels.copy})`}
            side="bottom"
            delayMs={500}
            portal
          >
            <IconButton
              size="sm"
              shape="square"
              icon={
                copied ? (
                  <IconCheckOutlineRegular size={12} />
                ) : (
                  <IconCopyOutlineRegular size={12} />
                )
              }
              aria-label={`${copied ? labels.copied : labels.copy} ${label}`}
              onClick={(event) => {
                event.stopPropagation()
                copyText(value)
              }}
            />
          </Tooltip>
          {webUrl !== undefined && (
            <Tooltip label={openUrl ?? labels.open} side="bottom" delayMs={500} portal>
              <IconButton
                size="sm"
                shape="square"
                icon={<IconLinkOutlineRegular size={12} />}
                aria-label={`${openUrl} (${labels.open})`}
                onClick={(event) => {
                  event.stopPropagation()
                  window.open(webUrl, '_blank', 'noopener,noreferrer')
                }}
              />
            </Tooltip>
          )}
        </>
      }
    />
  )
}
