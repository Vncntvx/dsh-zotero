import { useId, useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './reader.module.css'

export function AnnotationComment({ t }: PropsLocale<'zoteroReader'>) {
  const commentId = useId()
  const [comment, setComment] = useState('')

  return (
    <div className={css.annotationCommentField}>
      <label className={css.annotationLabel} htmlFor={commentId}>
        {t('annotationComment')}
      </label>
      <textarea
        id={commentId}
        className={css.field}
        name="comment"
        rows={2}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
      />
    </div>
  )
}
