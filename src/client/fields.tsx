import { useState, type ReactNode } from 'react'
import {
  Button,
  Checkbox,
  IconChevronDownOutlineRegular,
  Menu,
  MenuItemButton,
  RiskConfirmation,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useRiskGate, type BooleanRiskCopy } from './risk-gate.ts'
import css from './fields.module.css'

interface BooleanFieldProps {
  /** Visible label; the official checkbox renders it as the accessible name. */
  label: string
  hint: string
  /** Draft text this control renders ('true'/'false'). */
  text: string
  /** True when saving would leave a user-layer entry for this field. */
  overridden: boolean
  overriddenLabel: string
  resetLabel: string
  /** Disables the control (read-only document, or an unavailable namespace). */
  disabled: boolean
  onEdit: (text: string) => void
  /** Stage a clear so the field re-inherits the composition layer. */
  onReset: () => void
  /** When set, enabling requires acknowledging this risk dialog first. */
  risk?: BooleanRiskCopy
}

export function BooleanField(props: BooleanFieldProps): ReactNode {
  const gate = useRiskGate()
  const enabled = props.text === 'true'
  const risk = props.risk

  const stage = (next: boolean): void => {
    props.onEdit(next ? 'true' : 'false')
  }

  return (
    <div className={css.field}>
      <div className={css.toggleRow}>
        <Checkbox
          checked={enabled}
          disabled={props.disabled}
          label={props.label}
          onChange={(next) => {
            if (next && risk !== undefined && !enabled) {
              gate.request()
              return
            }
            stage(next)
          }}
        />
        {props.overridden ? (
          <span className={css.badges}>
            <Tag tone="neutral">{props.overriddenLabel}</Tag>
            <button
              type="button"
              className={css.reset}
              disabled={props.disabled}
              aria-label={`${props.resetLabel}: ${props.label}`}
              onClick={props.onReset}
            >
              {props.resetLabel}
            </button>
          </span>
        ) : null}
      </div>
      <p className={css.hint}>{props.hint}</p>
      {risk !== undefined ? (
        <RiskConfirmation
          open={gate.confirming}
          title={risk.title}
          description={risk.description}
          acknowledgeLabel={risk.acknowledgeLabel}
          cancelLabel={risk.cancelLabel}
          closeLabel={risk.closeLabel}
          confirmLabel={risk.confirmLabel}
          acknowledged={gate.acknowledged}
          disabled={props.disabled}
          onAcknowledgedChange={gate.setAcknowledged}
          onCancel={gate.cancel}
          onConfirm={() => {
            gate.confirm(() => {
              stage(true)
            })
          }}
        />
      ) : null}
    </div>
  )
}

interface SecretFieldProps {
  /** Stable DOM id associating the label with its control. */
  id: string
  label: string
  hint: string
  /** Draft text; always empty after a save because the value never rides a response. */
  text: string
  /** Whether the Host reports a configured credential for this reference. */
  configured: boolean
  stateLabel: string
  /** Disables the control (read-only document, or an unavailable namespace). */
  disabled: boolean
  onEdit: (text: string) => void
  /** Optional persistent help rendered under the hints. */
  help?: ReactNode
}

/**
 * A blank draft preserves the stored secret. Use SettingsSecretField once it
 * supports both a configured-value placeholder and persistent help.
 */
export function SecretField(props: SecretFieldProps): ReactNode {
  return (
    <div className={css.field}>
      <div className={css.fieldHead}>
        <label className={css.fieldLabel} htmlFor={props.id}>
          {props.label}
        </label>
        <span className={css.badges}>
          <Tag tone={props.configured ? 'neutral' : 'quiet'}>{props.stateLabel}</Tag>
        </span>
      </div>
      <input
        id={props.id}
        className={css.secretInput}
        type="password"
        autoComplete="new-password"
        value={props.text}
        placeholder={props.configured ? '************' : ''}
        disabled={props.disabled}
        onChange={(event) => {
          props.onEdit(event.target.value)
        }}
      />
      <p className={css.hint}>{props.hint}</p>
      {props.help}
    </div>
  )
}

export interface ChoiceOption {
  readonly value: string
  readonly label: string
}

/** Props of the shared choice row; the label doubles as the accessible name. */
interface ChoiceFieldProps {
  /** Stable DOM id for the trigger button. */
  id: string
  label: string
  hint?: string
  /** The staged value; rendered as its option's label when known. */
  value: string
  /** The closed option set, in display order. */
  options: readonly ChoiceOption[]
  /** True when saving would leave a user-layer entry for this field. */
  overridden?: boolean
  /** True when the staged value is outside the option set. */
  invalid?: boolean
  disabled: boolean
  overriddenLabel?: string
  resetLabel?: string
  onSelect: (value: string) => void
  /** Stage a clear so the field re-inherits the composition layer. */
  onReset?: () => void
}

export function ChoiceField(props: ChoiceFieldProps): ReactNode {
  const [open, setOpen] = useState(false)
  const currentOption = props.options.find((option) => option.value === props.value)
  const showReset = props.overridden && props.resetLabel && props.onReset
  return (
    <div className={css.field}>
      <div className={css.fieldHead}>
        <span className={css.fieldLabel}>{props.label}</span>
        {props.overridden && (props.overriddenLabel || showReset) && (
          <span className={css.badges}>
            {props.overriddenLabel && <Tag tone="neutral">{props.overriddenLabel}</Tag>}
            {showReset && (
              <button
                type="button"
                className={css.reset}
                disabled={props.disabled}
                aria-label={`${props.resetLabel}: ${props.label}`}
                onClick={props.onReset}
              >
                {props.resetLabel}
              </button>
            )}
          </span>
        )}
      </div>
      <Menu
        open={open && !props.disabled}
        onClose={() => setOpen(false)}
        className={css.choiceMenu}
        portal
        autoFocus
        minWidthFromAnchor
        anchor={
          <Button
            id={props.id}
            variant="outline"
            size="md"
            className={css.choiceControl}
            disabled={props.disabled}
            onClick={() => setOpen((v) => !v)}
            aria-label={props.label}
            aria-haspopup="menu"
            aria-expanded={open && !props.disabled}
            aria-invalid={props.invalid}
          >
            <span>{currentOption?.label ?? props.value}</span>
            <IconChevronDownOutlineRegular />
          </Button>
        }
      >
        {props.options.map((option) => (
          <MenuItemButton
            key={option.value}
            current={option.value === props.value}
            onSelect={() => {
              props.onSelect(option.value)
              setOpen(false)
            }}
          >
            {option.label}
          </MenuItemButton>
        ))}
      </Menu>
      {props.hint !== undefined && <p className={css.hint}>{props.hint}</p>}
    </div>
  )
}
