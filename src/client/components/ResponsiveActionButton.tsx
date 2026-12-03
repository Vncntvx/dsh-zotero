/** A labelled host action that uses the icon adapter's seat in a narrow container. */
import { useRef, type ComponentProps, type ReactNode } from 'react'
import clsx from 'clsx'
import { Button, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './IconButton.module.css'
import tipCss from './tip.module.css'
import { useLabelVisible } from './useLabelVisible.ts'

export function ResponsiveActionButton({
  label,
  icon,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, 'children' | 'icon'> & {
  readonly label: string
  readonly icon: ReactNode
}) {
  const labelRef = useRef<HTMLSpanElement>(null)
  const labelVisible = useLabelVisible(labelRef)
  const control = (
    <Button
      {...props}
      aria-label={label}
      icon={icon}
      className={clsx(css.responsiveButton, className)}
    >
      <span ref={labelRef} className={css.responsiveLabel}>
        {label}
      </span>
    </Button>
  )
  return (
    <Tooltip label={label} side="bottom" delayMs={500} disabled={labelVisible}>
      {props.disabled === true ? <span className={tipCss.seat}>{control}</span> : control}
    </Tooltip>
  )
}
