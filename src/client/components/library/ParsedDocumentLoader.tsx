import { StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './parsed-document.module.css'
import type { ParsedDocumentTabProps } from './ParsedDocumentTab.tsx'
import { loadParsedDocument } from './load-parsed-document.ts'
import { useLazyModule } from '../useLazyModule.ts'

export function ParsedDocumentLoader(props: ParsedDocumentTabProps) {
  const { module: ui, failed } = useLazyModule(loadParsedDocument, 'ParsedDocumentTab')
  if (ui) return <ui.ParsedDocumentTab {...props} />
  return (
    <div
      className={css.loadingState}
      role={failed ? 'alert' : 'status'}
      aria-busy={failed ? undefined : true}
    >
      {!failed && <StateDot state="ongoing" size={28} />}
      {props.t(failed ? 'parsedUnavailable' : 'libraryParsedLoading')}
    </div>
  )
}
