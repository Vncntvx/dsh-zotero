import { useState, type ReactNode } from 'react'
import { Button, Tag } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import { asRecord, asString, numberField, stringArrayOf } from '../../json.js'
import type { ArgsView } from '../../sources/block-types.js'
import type { EvidenceCardTool } from '../../sources/tool-card-result.js'
import { artifactIdOf } from '../../contract.js'
import { CopyButton } from '../components/CopyButton.tsx'
import { ZoteroLocateActions } from '../components/open/ZoteroLocateActions.tsx'
import { downloadBlob } from '../download.ts'
import { fileNameForFormat, mimeOf } from '../export-formats.ts'
import type { ParsedPassage } from '../parsed-tab.ts'
import link from '../components/link.module.css'
import notice from '../components/notice.module.css'
import { ToolItemRow } from './ToolItemRow.tsx'
import { RawTextFallback } from './ZoteroToolRow.tsx'
import css from './toolviews.module.css'

type RecordValue = Record<string, unknown>
export type CardTranslate = TranslateNS<'zotero'>

export function coverageSummary(coverage: RecordValue, t: CardTranslate): string {
  const { status, searchable, discovered, stale, missing } = coverage
  if ([searchable, discovered, stale, missing].some((value) => typeof value !== 'number')) return ''
  const label =
    status === 'complete'
      ? discovered === 0
        ? t('cardEmptyInventory')
        : t('cardComplete')
      : status === 'partial'
        ? t('cardPartial')
        : status === 'unavailable'
          ? t('cardUnavailable')
          : ''
  return label
    ? t('cardCoverage', {
        label,
        searchable: String(searchable),
        discovered: String(discovered),
        stale: String(stale),
        missing: String(missing),
      })
    : ''
}

export function directionLabel(direction: unknown, t: CardTranslate) {
  if (direction === 'citations') return t('cardCitedBy')
  if (direction === 'references') return t('cardReferences')
  return direction === 'related' ? t('cardRelated') : ''
}
interface BodyProps {
  readonly tool: EvidenceCardTool
  readonly data: RecordValue
  readonly facts: RecordValue
  readonly args: ArgsView
  readonly t: CardTranslate
  readonly openParsed?: (artifactId: string, title: string, passage: ParsedPassage) => void
  readonly openZotero?: (url: string) => Promise<boolean>
}

function records(value: unknown): RecordValue[] {
  return Array.isArray(value) ? value.map(asRecord).filter((row) => row !== undefined) : []
}

function scalar(value: unknown): string | undefined {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : undefined
}

function webLink(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  try {
    const url = new URL(value)
    if (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.href.startsWith(`${url.origin}/`)
    )
      return url.href
  } catch {
    /* an external index may return an invalid URL */
  }
}

function SourceLink({ href, children }: { href?: string; children: ReactNode }) {
  return href === undefined ? null : (
    <a href={href} className={link.link} rel="noopener noreferrer" target="_blank">
      {children}
    </a>
  )
}

function Copy({ value, label, t }: { value: string; label?: string; t: CardTranslate }) {
  return (
    <CopyButton value={value} label={label ?? t('copy')} copiedLabel={t('copied')} variant="link" />
  )
}

function ResultList({
  rows,
  renderRow,
  t,
}: {
  rows: RecordValue[]
  renderRow: (row: RecordValue, index: number) => ReactNode
  t: CardTranslate
}) {
  const [limit, setLimit] = useState(12)
  return (
    <div className={css.cardList}>
      {rows.slice(0, limit).map(renderRow)}
      {limit < rows.length && (
        <Button size="sm" variant="outline" onClick={() => setLimit(limit + 12)}>
          {t('cardShowMore', { shown: limit, total: rows.length })}
        </Button>
      )}
    </div>
  )
}

const INDEX_NAMES: Record<string, string> = {
  arxiv: 'arXiv',
  openalex: 'OpenAlex',
  crossref: 'Crossref',
  semanticscholar: 'Semantic Scholar',
  pubmed: 'PubMed',
  europepmc: 'Europe PMC',
  dblp: 'DBLP',
}

function paperId(paper: RecordValue): string | undefined {
  return (
    asString(paper.doi) ??
    asString(paper.arxiv) ??
    asString(paper.pmid) ??
    asString(paper.pmcid) ??
    asString(paper.openalex) ??
    asString(paper.s2) ??
    asString(paper.recordedId)
  )
}

function paperLink(paper: RecordValue): string | undefined {
  if (typeof paper.doi === 'string' && /^10\.\d{4,9}\/\S+$/i.test(paper.doi))
    return `https://doi.org/${paper.doi.split('/').map(encodeURIComponent).join('/')}`
  return webLink(paper.url)
}

function paperKey(paper: RecordValue): string {
  return (
    [
      paperId(paper),
      asString(paper.title),
      scalar(paper.year),
      asString(paper.venue),
      asString(paper.kind),
    ]
      .filter((part) => part !== undefined && part !== '')
      .join('|') || 'paper'
  )
}

function passageKey(row: RecordValue, provenance?: RecordValue): string {
  return (
    [
      scalar(row.heading),
      scalar(row.start),
      scalar(row.end),
      scalar(provenance?.artifactId ?? row.artifactId),
      scalar(provenance?.generation ?? row.generation),
      asString(row.matchKind),
    ]
      .filter((part) => part !== undefined && part !== '')
      .join('|') || 'passage'
  )
}

function PaperRow({
  paper,
  t,
  openZotero,
  abstractMode,
  detail = false,
}: {
  paper: RecordValue
  t: CardTranslate
  openZotero?: BodyProps['openZotero']
  abstractMode: string
  detail?: boolean
}) {
  const title = asString(paper.title) ?? t('cardNotRecorded')
  const id = paperId(paper)
  const library = asRecord(paper.inLibrary)
  const ref = asString(library?.ref)
  const versions = records(paper.versions)
  const abstract =
    abstractMode === 'none'
      ? undefined
      : abstractMode === 'snippet'
        ? (asString(paper.tldr) ?? asString(paper.abstract))
        : asString(paper.abstract)
  const identifiers = [
    paper.doi && `DOI: ${paper.doi}`,
    paper.arxiv && `arXiv: ${paper.arxiv}`,
    paper.pmid && `PMID: ${paper.pmid}`,
    paper.pmcid && `PMCID: ${paper.pmcid}`,
  ]
    .filter(Boolean)
    .join(' · ')
  const facts = [
    stringArrayOf(paper.authors).join(', '),
    scalar(paper.date ?? paper.year),
    asString(paper.venue),
    asString(paper.type),
    identifiers,
    stringArrayOf(paper.sources)
      .map((source) => INDEX_NAMES[source] ?? source)
      .join(', '),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <ToolItemRow
      title={title}
      meta={<span className={css.cardText}>{facts}</span>}
      trailing={
        <>
          {paper.retracted === true && <Tag tone="danger">{t('cardRetracted')}</Tag>}
          {paper.retracted !== true && versions.some((version) => version.retracted === true) && (
            <Tag tone="warning">{t('cardVersionRetracted')}</Tag>
          )}
          {(paper.openAccess === true || webLink(paper.pdfUrl)) && (
            <Tag tone="info">{t('cardOpenAccess')}</Tag>
          )}
          {typeof paper.citations === 'number' && (
            <Tag tone="neutral">{t('cardCitationCount', { count: paper.citations })}</Tag>
          )}
        </>
      }
      actions={
        <>
          <SourceLink href={paperLink(paper)}>{t('cardOpenSource')}</SourceLink>
          <SourceLink href={webLink(paper.pdfUrl)}>{t('cardOpenPdf')}</SourceLink>
          {id && <Copy value={id} label={t('cardCopyIdentifier')} t={t} />}
          {ref && openZotero && (
            <ZoteroLocateActions itemRef={ref} openProtocol={openZotero} t={t} variant="link" />
          )}
        </>
      }
    >
      {!detail && (
        <div>
          {library
            ? [t('cardInLibrary'), stringArrayOf(library.collections).join(' / ')]
                .filter(Boolean)
                .join(' · ')
            : paper.libraryLookup === 'no-match'
              ? t('cardLibraryNoMatch')
              : t('cardLibraryUnknown')}
        </div>
      )}
      {detail && asString(paper.kind) && (
        <div>{t('cardVersionKind', { kind: String(paper.kind) })}</div>
      )}
      {abstract !== undefined && (
        <div className={css.cardText}>
          {abstractMode === 'snippet' && abstract.length > 300
            ? `${abstract.slice(0, 300)}…`
            : abstract}
        </div>
      )}
      {versions.length > 0 && (
        <details>
          <summary>{t('cardVersions', { count: versions.length })}</summary>
          <div className={css.cardList}>
            {versions.map((version) => (
              <PaperRow
                key={paperKey(version)}
                paper={version}
                t={t}
                detail
                abstractMode={abstractMode}
              />
            ))}
          </div>
        </details>
      )}
    </ToolItemRow>
  )
}

function PaperResults({ data, facts, args, tool, t, openZotero }: BodyProps) {
  const papers = records(data.papers)
  const sources = records(data.indexCoverage)
  const anchor = asRecord(data.anchor)
  const abstractMode =
    tool === 'scholarly_search'
      ? (asString(facts.abstract) ?? args.text('abstract') ?? 'snippet')
      : tool === 'scholarly_citations'
        ? 'snippet'
        : 'full'
  const failed = typeof facts.attempted === 'number' && facts.attempted !== facts.answered
  const filters = [
    asString(facts.sort),
    scalar(facts.yearFrom),
    scalar(facts.yearTo),
    facts.openAccess === true ? t('cardOpenAccess') : undefined,
    scalar(facts.limit),
    ...stringArrayOf(args.value('categories')),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <>
      {tool === 'scholarly_search' && filters && <div>{t('cardFilters', { filters })}</div>}
      {tool === 'scholarly_citations' && (
        <div>
          {directionLabel(facts.direction, t)} · {INDEX_NAMES.openalex}
          {facts.order === 'index'
            ? ` · ${t('cardIndexOrder')}`
            : facts.order === 'cited-by-count'
              ? ` · ${t('cardCitationOrder')}`
              : ''}
        </div>
      )}
      {anchor && <PaperRow paper={anchor} t={t} abstractMode="none" detail />}
      {sources.length > 0 && (
        <ul>
          {sources.map((source) => (
            <li
              key={`${scalar(source.sourceId) ?? 'source'}:${scalar(source.reason) ?? scalar(source.hits) ?? scalar(source.found)}`}
            >
              {INDEX_NAMES[String(source.sourceId)] ?? scalar(source.sourceId)}:{' '}
              {typeof source.reason === 'string'
                ? `${source.local === true ? t('cardLocalRefusal') : t('cardUnavailable')} · ${source.reason}`
                : typeof source.hits === 'number'
                  ? t('cardReturned', { count: source.hits })
                  : source.found === true
                    ? t('cardSourceMatch')
                    : t('cardSourceNoMatch')}
            </li>
          ))}
        </ul>
      )}
      {!sources.length &&
        stringArrayOf(data.issues).map((issue) => (
          <p role="status" className={notice.notice} key={issue}>
            {issue}
          </p>
        ))}
      {papers.length ? (
        <ResultList
          rows={papers}
          t={t}
          renderRow={(paper) => (
            <PaperRow
              key={paperKey(paper)}
              paper={paper}
              t={t}
              openZotero={openZotero}
              abstractMode={abstractMode}
            />
          )}
        />
      ) : (
        <p role="status" className={notice.notice}>
          {facts.anchorStatus === 'unrecognized'
            ? t('cardAnchorUnknown')
            : facts.answered === 0 || facts.anchorStatus === 'failed'
              ? t('cardUnavailable')
              : failed
                ? t('cardNoMatchesPartial')
                : t('toolNoResults')}
        </p>
      )}
    </>
  )
}

function Passage({
  row,
  provenance,
  t,
  openParsed,
  openZotero,
}: Pick<BodyProps, 't' | 'openParsed' | 'openZotero'> & {
  row: RecordValue
  provenance?: RecordValue
}) {
  const text = asString(row.text)
  const heading = asString(row.heading)
  const start = numberField(row, 'start')
  const end = numberField(row, 'end')
  const artifact = artifactIdOf(asString(provenance?.artifactId) ?? '')
  const fingerprint = asString(provenance?.fingerprint)
  const attachmentRef = asString(row.attachmentRef)
  const itemRef = asString(row.itemRef)
  const span =
    start !== undefined &&
    end !== undefined &&
    Number.isSafeInteger(start) &&
    Number.isSafeInteger(end) &&
    start >= 0 &&
    end >= start
      ? { start, end }
      : undefined
  const label = span ? `[${span.start}, ${span.end})` : t('cardNotRecorded')
  return (
    <ToolItemRow
      title={heading ? `${heading} · ${label}` : label}
      meta={asString(row.matchKind)}
      actions={
        <>
          {text !== undefined && (
            <Copy
              value={text}
              label={t(row.previewOnly ? 'cardCopyPreview' : 'cardCopyPassage')}
              t={t}
            />
          )}
          {artifact && fingerprint && span && openParsed && (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                openParsed(artifact, heading || artifact.slice(0, 12), {
                  attachmentRef,
                  fingerprint,
                  markdownRange: span,
                  generation: asString(provenance?.generation),
                  sourceId: asString(provenance?.sourceId),
                })
              }
            >
              {t('cardOpenPassage')}
            </Button>
          )}
          {itemRef && openZotero && (
            <ZoteroLocateActions itemRef={itemRef} openProtocol={openZotero} t={t} variant="link" />
          )}
        </>
      }
    >
      {text !== undefined && (
        <div className={css.cardText}>
          {text}
          {row.previewTruncated === true ? ` ${t('truncatedPreview')}` : ''}
        </div>
      )}
    </ToolItemRow>
  )
}

function ParsedSearch({ data, facts, args, t, openParsed, openZotero }: BodyProps) {
  const coverage = asRecord(data.coverage) ?? asRecord(facts.coverage)
  const rows = records(data.passages)
  const groups = new Map<string, RecordValue[]>()
  for (const row of rows) {
    const key = JSON.stringify([row.artifactId, row.generation])
    const group = groups.get(key)
    if (group) group.push(row)
    else groups.set(key, [row])
  }
  const scope = asRecord(args.value('scope'))
  const ids = stringArrayOf(scope?.artifactIds)
  const library = asRecord(scope?.library)
  return (
    <>
      {scope && (
        <div className={css.cardText}>
          {t('cardScope', {
            scope: [
              scalar(scope.kind),
              scalar(scope.ref),
              scalar(library?.type),
              scalar(library?.id),
              ...ids,
            ]
              .filter(Boolean)
              .join(' · '),
          })}
        </div>
      )}
      {coverage && (
        <p role="status" className={notice.notice}>
          {coverageSummary(coverage, t)}
        </p>
      )}
      {rows.length === 0 && (
        <p role="status" className={notice.notice}>
          {t('toolNoResults')}
        </p>
      )}
      {[...groups.entries()].map(([key, passages]) => (
        <section key={key} className={css.cardList}>
          <div className={css.cardText}>
            {[
              scalar(passages[0]?.itemRef ?? passages[0]?.attachmentRef),
              scalar(passages[0]?.sourceId),
              scalar(passages[0]?.mode),
              scalar(passages[0]?.artifactId),
              scalar(passages[0]?.generation),
              scalar(passages[0]?.fingerprint),
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
          <ResultList
            rows={passages}
            t={t}
            renderRow={(row) => (
              <Passage
                key={passageKey(row, row)}
                row={row}
                provenance={row}
                t={t}
                openParsed={openParsed}
                openZotero={openZotero}
              />
            )}
          />
        </section>
      ))}
    </>
  )
}

function ScholarlyRead({ data, facts, args, t, openParsed }: BodyProps) {
  const doc = asRecord(data.document)
  if (doc === undefined)
    return (
      <p role="alert" className={notice.notice}>
        {t('cardInvalidData')}
      </p>
    )
  const sections = records(doc.sections)
  const passages = records(doc.passages)
  const provenance = asRecord(doc.provenance)
  const next = numberField(doc, 'nextStart')
  const text = asString(doc.text)
  const routes = stringArrayOf(doc.routes).join(' · ')
  const section = asString(args.text('section'))
  const mode =
    asString(facts.mode) ??
    (Array.isArray(doc.passages)
      ? 'query'
      : Array.isArray(doc.sections)
        ? 'outline'
        : text !== undefined
          ? 'chunk'
          : undefined)
  const provenanceLine = provenance
    ? [
        asString(provenance.parser),
        asString(provenance.mode),
        asString(provenance.sourceId),
        asString(provenance.artifactId),
        asString(provenance.generation),
        asString(provenance.fingerprint),
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  const resume =
    next === undefined
      ? undefined
      : JSON.stringify({
          id: doc.id,
          ...(section ? { section } : {}),
          start: next,
          ...(args.value('max_chars') === undefined ? {} : { max_chars: args.value('max_chars') }),
        })
  return (
    <>
      <div className={css.cardText}>
        {[doc.id, doc.provider, doc.source, doc.format, doc.sectionTitle]
          .map(scalar)
          .filter(Boolean)
          .join(' · ')}
      </div>
      <SourceLink href={webLink(doc.url)}>{t('cardOpenSource')}</SourceLink>
      {stringArrayOf(data.issues).map((issue) => (
        <p role="status" className={notice.notice} key={issue}>
          {issue}
        </p>
      ))}
      {provenanceLine && <div className={css.cardText}>{provenanceLine}</div>}
      {mode === 'outline' &&
        (sections.length === 0 ? (
          <p role="status" className={notice.notice}>
            {t('cardNoOutline')}
          </p>
        ) : (
          <ResultList
            rows={sections}
            t={t}
            renderRow={(row) => (
              <ToolItemRow
                key={`${scalar(row.id) ?? ''}:${scalar(row.start) ?? ''}:${scalar(row.end) ?? ''}:${scalar(row.title) ?? ''}`}
                title={`${scalar(row.id)} · ${scalar(row.title)}`}
                data-depth={Math.max(0, Math.min(4, (numberField(row, 'level') ?? 1) - 1))}
                meta={
                  typeof row.start === 'number' && typeof row.end === 'number'
                    ? `[${row.start}, ${row.end})`
                    : undefined
                }
              />
            )}
          />
        ))}
      {mode === 'query' && (
        <>
          {routes && <div>{t('cardReadRoutes', { routes })}</div>}
          {passages.length === 0 ? (
            <p role="status" className={notice.notice}>
              {t('cardNoPassages')}
            </p>
          ) : (
            <ResultList
              rows={passages}
              t={t}
              renderRow={(row) => (
                <Passage
                  key={passageKey(row, provenance)}
                  row={row}
                  provenance={provenance}
                  t={t}
                  openParsed={openParsed}
                />
              )}
            />
          )}
        </>
      )}
      {text !== undefined && (
        <>
          <Passage
            row={{ text, start: doc.sourceStart, end: doc.sourceEnd, heading: doc.sectionTitle }}
            provenance={provenance}
            t={t}
            openParsed={openParsed}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              downloadBlob(
                text,
                doc.format === 'markdown' ? 'scholarly-window.md' : 'scholarly-window.txt',
                'text/plain',
              )
            }
          >
            {t('cardDownloadWindow')}
          </Button>
        </>
      )}
      {resume && (
        <div className={css.itemActions}>
          <span>{t('cardNextWindow', { offset: next! })}</span>
          <Copy value={resume} label={t('cardCopyNext')} t={t} />
        </div>
      )}
      {asRecord(data.spill) && (
        <div className={css.cardText}>{scalar(asRecord(data.spill)?.retrievalHint)}</div>
      )}
    </>
  )
}

const VERDICTS = {
  verified: 'cardVerified',
  check: 'cardCheck',
  not_found: 'cardNotFound',
  unverified: 'cardUnverified',
  skipped: 'cardSkipped',
} as const

function VerifyResults({ data, args, t }: BodyProps) {
  const [filter, setFilter] = useState<string>('review')
  const original = stringArrayOf(args.value('references'))
  const skipped = Array.isArray(data.skipped) ? data.skipped : []
  const rows: RecordValue[] = [
    ...records(data.checks),
    ...skipped.map((inputIndex) => ({ inputIndex, verdict: 'skipped' })),
  ]
  const shown = rows
    .filter(
      (row) =>
        filter === 'all' ||
        (filter === 'review' ? row.verdict !== 'verified' : row.verdict === filter),
    )
    .sort((a, b) => Number(a.inputIndex) - Number(b.inputIndex))
  return (
    <>
      <p role="status" className={notice.notice}>
        {t('cardRegistryOnly')}
      </p>
      <div className={css.itemActions}>
        {[
          ['review', t('cardReview')],
          ['all', t('cardAll')],
          ...Object.entries(VERDICTS).map(([id, label]) => [id, t(label)]),
        ].map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            variant={filter === id ? 'outline' : 'ghost'}
            aria-pressed={filter === id}
            onClick={() => setFilter(id!)}
          >
            {label}
          </Button>
        ))}
      </div>
      {shown.length === 0 && (
        <p role="status" className={notice.notice}>
          {t('cardNoMatches')}
        </p>
      )}
      <ResultList
        key={filter}
        rows={shown}
        t={t}
        renderRow={(row, index) => {
          const inputIndex = numberField(row, 'inputIndex') ?? index
          const title = original[inputIndex] || asString(row.raw) || t('cardSkipped')
          const key = asString(row.verdict)
          const verdict =
            key !== undefined && Object.hasOwn(VERDICTS, key)
              ? VERDICTS[key as keyof typeof VERDICTS]
              : undefined
          const fields = asRecord(row.fields)
          const registry = asRecord(row.foundPaper)
          return (
            <ToolItemRow
              key={inputIndex}
              title={`${inputIndex + 1}. ${title}`}
              trailing={
                <>
                  {verdict && (
                    <Tag tone={row.verdict === 'verified' ? 'success' : 'warning'}>
                      {t(verdict)}
                    </Tag>
                  )}
                  {row.retracted === true && <Tag tone="danger">{t('cardRetracted')}</Tag>}
                </>
              }
            >
              {registry && <PaperRow paper={registry} t={t} abstractMode="none" detail />}
              {typeof row.doi === 'string' && (
                <SourceLink href={paperLink(row)}>{row.doi}</SourceLink>
              )}
              {fields && (
                <ul>
                  {(
                    [
                      ['title', 'cardFieldTitle'],
                      ['authors', 'cardFieldAuthors'],
                      ['year', 'cardFieldYear'],
                    ] as const
                  ).map(([key, label]) => (
                    <li key={key}>
                      {t(label)}:{' '}
                      {fields[key] === 'match'
                        ? t('cardFieldMatch')
                        : fields[key] === 'mismatch'
                          ? t('cardFieldMismatch')
                          : t('cardFieldUncompared')}
                    </li>
                  ))}
                </ul>
              )}
              {stringArrayOf(row.notes).map((note) => (
                <div className={css.cardText} key={note}>
                  {note}
                </div>
              ))}
            </ToolItemRow>
          )
        }}
      />
    </>
  )
}

export function citationBatch(format: string, values: readonly string[]): string {
  if (format !== 'csljson') return values.join(format === 'text' ? '\n' : '\n\n')
  return JSON.stringify(
    values.flatMap((value) => {
      const parsed: unknown = JSON.parse(value)
      if (asRecord(parsed)) return [parsed]
      if (Array.isArray(parsed) && parsed.length === 1 && asRecord(parsed[0])) return parsed
      throw new Error('Invalid CSL JSON citation')
    }),
    null,
    2,
  )
}

function CiteResults({ data, facts, args, t }: BodyProps) {
  const rows = records(data.citations)
  const values = rows.flatMap((row) =>
    row.status === 'resolved' && typeof row.value === 'string' ? [row.value] : [],
  )
  const format = asString(facts.format) ?? args.text('format') ?? 'text'
  let all: string | undefined
  try {
    if (values.length > 0) all = citationBatch(format, values)
  } catch {
    /* report invalid data below */
  }
  return (
    <>
      <div>{[format, scalar(facts.style), scalar(facts.locale)].filter(Boolean).join(' · ')}</div>
      {all ? (
        <div className={css.itemActions}>
          <Copy value={all} label={t('cardCopyCitations')} t={t} />
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadBlob(all!, fileNameForFormat(format), mimeOf(format))}
          >
            {t('downloadArtifact')}
          </Button>
        </div>
      ) : (
        values.length > 0 && (
          <p role="alert" className={notice.notice}>
            {t('cardInvalidData')}
          </p>
        )
      )}
      <ResultList
        rows={rows}
        t={t}
        renderRow={(row, index) => (
          <ToolItemRow
            key={`${scalar(row.inputIndex) ?? ''}:${scalar(row.requestedId) ?? ''}:${scalar(row.status) ?? ''}`}
            title={`${(numberField(row, 'inputIndex') ?? index) + 1}. ${scalar(row.requestedId) ?? ''}`}
            meta={scalar(row.resolvedDoi)}
          >
            {row.status === 'resolved' && typeof row.value === 'string' ? (
              <RawTextFallback text={row.value} copyLabel={t('copy')} copiedLabel={t('copied')} />
            ) : (
              <p role="alert" className={`${notice.notice} ${notice.noticeError}`}>
                {asString(row.reason) ?? t('cardInvalidData')}
              </p>
            )}
          </ToolItemRow>
        )}
      />
    </>
  )
}

export function EvidenceResultBody(props: BodyProps) {
  const { tool, data, t } = props
  const required = {
    zotero_search_parsed: 'passages',
    scholarly_search: 'papers',
    scholarly_get: 'papers',
    scholarly_citations: 'papers',
    scholarly_read: 'document',
    scholarly_verify: 'checks',
    scholarly_cite: 'citations',
  }[tool]
  if (tool === 'scholarly_read' ? !asRecord(data[required]) : !Array.isArray(data[required]))
    return (
      <p role="alert" className={`${notice.notice} ${notice.noticeError}`}>
        {t('cardInvalidData')}
      </p>
    )
  switch (tool) {
    case 'zotero_search_parsed':
      return <ParsedSearch {...props} />
    case 'scholarly_read':
      return <ScholarlyRead {...props} />
    case 'scholarly_verify':
      return <VerifyResults {...props} />
    case 'scholarly_cite':
      return <CiteResults {...props} />
    default:
      return <PaperResults {...props} />
  }
}
