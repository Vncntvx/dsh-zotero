import { useState, type CSSProperties } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  ANNOTATION_PRESET_COLORS,
  DEFAULT_ANNOTATION_COLOR,
  annotationColorOf,
} from './annotation-color.ts'
import css from './reader.module.css'

/** Zotero's preset palette plus one custom colour, kept in the form's `color` value. */
export function AnnotationColors({
  t,
  defaultColor = DEFAULT_ANNOTATION_COLOR,
}: PropsLocale<'zoteroReader'> & {
  /** Starting colour; the settings' default when the opener passes one. */
  defaultColor?: string
}) {
  const [color, setColor] = useState(() => annotationColorOf(defaultColor))
  const custom = !ANNOTATION_PRESET_COLORS.some((preset) => preset.value === color)

  return (
    <div className={css.annotationColorField}>
      <span className={css.annotationLabel}>{t('annotationColor')}</span>
      <div className={css.annotationColorChoices}>
        <div className={css.colorPresets} role="radiogroup" aria-label={t('annotationColor')}>
          {ANNOTATION_PRESET_COLORS.map(({ value, label }) => (
            <label key={value} className={css.colorChoice}>
              <input
                type="radio"
                className={css.colorChip}
                name="colorPreset"
                value={value}
                checked={color === value}
                onChange={() => setColor(value)}
                aria-label={t(label)}
                style={{ '--annotation-color': value } as CSSProperties}
              />
            </label>
          ))}
        </div>
        <label className={css.customColor} data-selected={custom ? '' : undefined}>
          <span className={css.customColorSeat}>
            <input
              type="color"
              className={`${css.colorChip} ${css.customColorChip}`}
              value={color}
              onChange={(event) => setColor(annotationColorOf(event.target.value))}
              aria-label={t('annotationCustomColor')}
              style={{ '--annotation-color': color } as CSSProperties}
            />
            {!custom && (
              <span className={css.customColorPlus} aria-hidden="true">
                +
              </span>
            )}
          </span>
          <span className={css.customColorLabel} aria-hidden="true">
            {t('annotationCustomColor')}
          </span>
        </label>
      </div>
      <input type="hidden" name="color" value={color} />
    </div>
  )
}
