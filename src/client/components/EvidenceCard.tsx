/**
 * One source's evidence card: the header with the in-app PDF read action and
 * the clipboard locate actions (the read is gated when the item's
 * evidenceMatch is a mismatch, the clipboard actions never are), the indexing
 * coverage line, the budget note, the deduplicated passages with their source
 * tags and page labels, and the per-source availability lines. Everything
 * here is provable session facts: the panel never claims the passages
 * supported the answer.
 * @module dsh-zotero/client/components/EvidenceCard
 */

import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { IconLinkOutlineRegular, Tag, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ZoteroAttachmentLocationView } from '../../contract.ts'
import { joinNonEmpty, shortKeyOf } from '../../sources/presenters.js'
import { pdfUrlOf, selectUrlOf } from '../actions/open-zotero.ts'
import {
  availabilityLineOf,
  coverageLineOf,
  emptyEvidenceNoteOf,
  sourceLabelKeyOf,
} from '../evidence-labels.ts'
import type { EvidenceMatchStatus, EvidencePassage, SourceItem } from '../../sources/model.js'
import { pdfCapabilityOf, type PdfCapability } from '../sources/source-capabilities.ts'
import { CopyButton } from './CopyButton.tsx'
import { BlockedReadAction } from './open/BlockedReadAction.tsx'
import { PdfReadButton } from './open/PdfReadButton.tsx'
import { ZoteroLocateActions } from './open/ZoteroLocateActions.tsx'
import css from './cards.module.css'
import linkCss from './link.module.css'

/** One deduplicated passage with its tags and optional annotation deep link. */
function PassageRow({
  passage,
  pdfRef,
  pdfFilePath,
  evidenceMatch,
  onOpenFile,
  resolveAttachment,
  openProtocol,
  t,
}: {
  readonly passage: EvidencePassage
  /** The source's file-PDF ref; annotation jumps prefer the passage's own parent attachment. */
  readonly pdfRef: string | null
  readonly pdfFilePath?: string
  readonly evidenceMatch: EvidenceMatchStatus
  readonly onOpenFile?: (path: string) => void
  readonly resolveAttachment?: (ref: string) => Promise<RemoteResult<ZoteroAttachmentLocationView>>
  readonly openProtocol?: (url: string) => Promise<boolean>
  readonly t: TranslateNS<'zotero'>
}) {
  const targetPdfRef = passage.attachmentRef ?? pdfRef
  const targetFilePath = targetPdfRef === pdfRef ? pdfFilePath : undefined
  const annotationKey = passage.source === 'annotation' ? shortKeyOf(passage.sourceRef) : null
  const annotationUrl =
    annotationKey !== null && targetPdfRef !== null
      ? pdfUrlOf(targetPdfRef, { annotation: annotationKey })
      : null
  return (
    <li className={css.passage} data-source={passage.source}>
      <p className={css.passageHead}>
        <Tag tone="neutral">{t(sourceLabelKeyOf(passage.source))}</Tag>
        {passage.pageLabel !== undefined && (
          <span className={css.note}>{t('pageLabel', { label: passage.pageLabel })}</span>
        )}
        {targetPdfRef !== null &&
          (evidenceMatch === 'mismatch' ? (
            <BlockedReadAction label={t('readPdf')} t={t} className={linkCss.link} />
          ) : (
            <PdfReadButton
              attachmentRef={targetPdfRef}
              filePath={targetFilePath}
              onOpenFile={onOpenFile}
              resolveAttachment={resolveAttachment}
              t={t}
              variant="link"
              className={linkCss.link}
            />
          ))}
        {annotationUrl !== null && (
          <>
            <Tooltip label={t('openInZoteroTooltip')} side="bottom" delayMs={500} portal>
              <button
                type="button"
                className={linkCss.link}
                onClick={() => {
                  if (openProtocol !== undefined) void openProtocol(annotationUrl)
                }}
                aria-label={t('openInZotero')}
              >
                <IconLinkOutlineRegular size={12} className={linkCss.linkIcon} />
                <span>{t('openInZotero')}</span>
              </button>
            </Tooltip>
            <CopyButton
              value={annotationUrl}
              label={t('copyZoteroLink')}
              copiedLabel={t('copied')}
              title={t('copyZoteroLinkTooltip')}
              className={linkCss.link}
            />
          </>
        )}
      </p>
      <p className={css.line}>
        {passage.text}
        {passage.previewTruncated ? ` ${t('truncatedPreview')}` : ''}
      </p>
      {passage.callIds.length > 1 && (
        <p className={css.note}>{t('retrievedMultiple', { count: passage.callIds.length })}</p>
      )}
    </li>
  )
}

interface EvidenceCardProps {
  readonly item: SourceItem
  readonly t: TranslateNS<'zotero'>
  readonly openFile?: (path: string) => void
  readonly resolveAttachment?: (ref: string) => Promise<RemoteResult<ZoteroAttachmentLocationView>>
  /** Host-backed protocol launcher from the shared client face. */
  readonly openProtocol?: (url: string) => Promise<boolean>
}

/** The source's file-PDF ref for annotation jumps; a web PDF cannot jump to annotations. */
function pdfRefOf(capability: PdfCapability | null): string | null {
  return capability !== null && capability.kind === 'file' ? capability.ref : null
}

/** One source's evidence card. */
export function EvidenceCard({
  item,
  t,
  openFile,
  resolveAttachment,
  openProtocol,
}: EvidenceCardProps) {
  const handleOpenFile = openFile
  const evidenceMatch = item.evidenceMatch
  const selectUrl = selectUrlOf(item.ref)
  const pdfCapability = pdfCapabilityOf(item)
  const pdfRef = pdfRefOf(pdfCapability)
  const coverageLine =
    item.retrievalFacts?.coverage === undefined
      ? ''
      : coverageLineOf(item.retrievalFacts.coverage, t)
  const availabilityEntries =
    item.retrievalFacts === undefined ? [] : Object.entries(item.retrievalFacts.sourceAvailability)
  const truncated = item.retrievalFacts?.truncated === true
  const reportedCount = item.facts.reportedEvidenceCount
  const hasEvidence = item.evidence.length > 0
  return (
    <section className={css.card} data-evidence-match={item.evidenceMatch}>
      <header className={css.cardHead}>
        <span className={css.cardTitle}>{item.title ?? item.ref}</span>
        <span className={css.note}>{joinNonEmpty(item.creators, item.year)}</span>
        {pdfCapability !== null &&
          (evidenceMatch === 'mismatch' ? (
            <BlockedReadAction label={t('readPdf')} t={t} className={linkCss.link} />
          ) : (
            <PdfReadButton
              capability={pdfCapability}
              onOpenFile={handleOpenFile}
              resolveAttachment={resolveAttachment}
              t={t}
              variant="link"
              className={linkCss.link}
            />
          ))}
        {selectUrl !== null && (
          <ZoteroLocateActions
            title={item.title}
            itemRef={item.ref}
            selectUrl={selectUrl}
            t={t}
            variant="link"
            className={linkCss.link}
            openProtocol={openProtocol}
          />
        )}
        {evidenceMatch === 'unknown' && <Tag tone="warning">{t('instanceUnverified')}</Tag>}
      </header>
      {coverageLine !== '' && <p className={css.note}>{coverageLine}</p>}
      {truncated && (hasEvidence || reportedCount > 0) && (
        <p className={css.note}>{t('evidenceRetrievalPartial')}</p>
      )}
      <ul className={css.passages}>
        {item.evidence.map((passage, index) => (
          <PassageRow
            key={`${passage.sourceRef}-${index}`}
            passage={passage}
            pdfRef={pdfRef}
            pdfFilePath={pdfCapability?.kind === 'file' ? pdfCapability.filePath : undefined}
            evidenceMatch={evidenceMatch}
            onOpenFile={handleOpenFile}
            resolveAttachment={resolveAttachment}
            openProtocol={openProtocol}
            t={t}
          />
        ))}
      </ul>
      {availabilityEntries.length > 0 && (
        <ul className={css.availability}>
          {availabilityEntries.map(([source, entry]) => (
            <li key={source} className={css.note}>
              {t('availabilityEntry', {
                source: t(sourceLabelKeyOf(source)),
                detail: availabilityLineOf(entry, t),
              })}
            </li>
          ))}
        </ul>
      )}
      {item.retrievalFacts !== undefined && !hasEvidence && (
        <p className={css.note}>{emptyEvidenceNoteOf(reportedCount, t, truncated)}</p>
      )}
    </section>
  )
}
