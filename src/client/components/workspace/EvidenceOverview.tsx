/**
 * The passage overview: the cross-source board, every passage of the session
 * grouped by literature, reached from the sidebar's aggregate entry ("片段总览
 * N"). This is the plugin's comparative value over a plain Zotero list:
 * passages from many items side by side, to weigh conflicting claims. The
 * default workflow stays on the master-detail sources view; this board is the
 * aggregation surface. One card per evidence-bearing source, and the cards
 * carry their own facts, so no scope note is needed on the page itself.
 * @module dsh-zotero/client/components/workspace/EvidenceOverview
 */

import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { ZoteroAttachmentLocationView } from '../../../contract.ts'
import type { SourceWorkspace } from '../../../sources/model.js'
import { filterSources } from '../../sources/selectors.ts'
import { EvidenceCard } from '../EvidenceCard.tsx'
import css from './workspace.module.css'

interface EvidenceOverviewProps {
  readonly workspace: SourceWorkspace
  readonly onBack: () => void
  readonly openFile?: (path: string) => void
  readonly resolveAttachment?: (ref: string) => Promise<RemoteResult<ZoteroAttachmentLocationView>>
  readonly openProtocol?: (url: string) => Promise<boolean>
  readonly t: TranslateNS<'zotero'>
}

/** The evidence overview: one card per evidence-bearing source. */
export function EvidenceOverview({
  workspace,
  onBack,
  openFile,
  resolveAttachment,
  openProtocol,
  t,
}: EvidenceOverviewProps) {
  const sources = filterSources(workspace.sources, 'evidence')
  return (
    <div className={css.evidencePage}>
      <Button variant="outline" size="sm" className={css.backSeat} onClick={onBack}>
        {t('backToSources')}
      </Button>
      {sources.length === 0 ? (
        <p className={css.emptyNote}>{t('evidenceEmptyNote')}</p>
      ) : (
        <>
          {sources.map((item) => (
            <EvidenceCard
              key={item.key}
              item={item}
              openFile={openFile}
              resolveAttachment={resolveAttachment}
              openProtocol={openProtocol}
              t={t}
            />
          ))}
        </>
      )}
    </div>
  )
}
