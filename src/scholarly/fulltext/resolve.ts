/**
 * Lawful Open Access full-text resolver.
 *
 * Tries, in order: arXiv HTML, ar5iv HTML, the arXiv PDF, PMC JATS XML via
 * Europe PMC, then an open-access PDF located through OpenAlex, Unpaywall, or
 * Semantic Scholar. Every attempt records why it failed, so the terminal error
 * can name the causes instead of asserting "likely a paywall": a 429, an
 * oversized PDF, and an absent copy are three different facts.
 * @module dsh-zotero/scholarly/fulltext/resolve
 */

import { ZOTERO_SCHOLARLY_NO_FULLTEXT, ZoteroError, errorDetailOf } from '../../errors.js'
import { measurePerformance, type DiagnosticSink } from '../../diagnostics.js'
import { abortError } from '../../abort-error.js'
import { extractArxivId } from '../sources/arxiv.js'
import { cleanDoi } from '../sources/helpers.js'
import { lookupOpenAlex } from '../sources/openalex.js'
import { fetchPmcFullTextXml, lookupEuropePmc } from '../sources/pmc.js'
import { lookupSemanticScholar } from '../sources/semanticscholar.js'
import type { ScholarlyHttp } from '../transport/http.js'
import type { ScholarlyKeys } from '../types.js'
import {
  FULLTEXT_ENHANCER_MIN_TEXT_CHARS,
  type FulltextEnhancer,
} from '../../local/fulltext-enhancer.js'
import {
  scholarlySourceIdentityOf,
  type FullTextCacheEntry,
  type FullTextRecord,
  type MarkdownRecord,
  type ScholarlyTextStore,
} from './store.js'
import { arxivHtmlToMarkdown, extractPdfText, jatsToMarkdown } from './markup.js'

type PaperIdentifier =
  | { kind: 'arxiv'; id: string }
  | { kind: 'doi'; id: string }
  | { kind: 'pmid'; id: string }
  | { kind: 'pmcid'; id: string }
  | { kind: 'url'; id: string }

export function parsePaperIdentifier(raw: string): PaperIdentifier | undefined {
  const text = raw.trim()

  const arxiv = extractArxivId(text)
  if (arxiv) return { kind: 'arxiv', id: arxiv }

  const pmcMatch =
    /^(?:PMCID:\s*)?(PMC\d+)$/i.exec(text)?.[1] ??
    /(?:ncbi\.nlm\.nih\.gov|europepmc\.org)\/.*?(PMC\d+)/i.exec(text)?.[1]
  if (pmcMatch) return { kind: 'pmcid', id: pmcMatch.toUpperCase() }

  const pmidMatch =
    /^(?:PMID:\s*)?(\d{4,9})$/i.exec(text)?.[1] ??
    /pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/i.exec(text)?.[1]
  if (pmidMatch) return { kind: 'pmid', id: pmidMatch }

  const doi = cleanDoi(text)
  if (doi) return { kind: 'doi', id: doi }

  if (/^https?:\/\/\S+$/i.test(text)) return { kind: 'url', id: text }

  return undefined
}

export function openAlexIdOf(id: PaperIdentifier): string | undefined {
  switch (id.kind) {
    case 'arxiv':
      return `doi:10.48550/arXiv.${id.id}`
    case 'doi':
      return `doi:${id.id}`
    case 'pmid':
      return `pmid:${id.id}`
    default:
      return undefined
  }
}

/** Why one PDF attempt produced no readable text. */
type PdfFailure = 'not-a-pdf' | 'too-short' | 'fetch' | 'parse'

/** Outcome of one PDF attempt: text, or the reason it yielded none. */
type PdfOutcome =
  | { readonly kind: 'record'; readonly record: FullTextRecord }
  | { readonly kind: 'none'; readonly reason: PdfFailure; readonly detail?: string }

/**
 * Look up the current artifact for one canonical PDF source. Faults propagate;
 * absence and expiry remain distinct so only absence can reuse plain text.
 */
async function lookupPdfArtifact(
  url: string,
  enhancer: FulltextEnhancer | undefined,
  signal?: AbortSignal,
): Promise<FullTextRecord | 'absent' | 'expired'> {
  if (!enhancer) return 'absent'
  const lookup = await enhancer.lookup(
    { key: url, source: { kind: 'url', url }, contentType: 'application/pdf' },
    signal,
  )
  if (lookup.kind === 'fault') throw lookup.error
  if (lookup.kind === 'miss') return lookup.reason
  return {
    provider: 'mineru',
    format: lookup.format,
    text: lookup.text,
    source: lookup.source,
    url,
    sourceIdentity: url,
    provenance: lookup.provenance,
  }
}

async function fetchPdfText(
  rawUrl: string,
  http: ScholarlyHttp,
  signal?: AbortSignal,
  enhancer?: FulltextEnhancer,
  source = 'the PDF at that URL',
): Promise<PdfOutcome> {
  let url: string
  try {
    url = scholarlySourceIdentityOf(rawUrl)
  } catch (error) {
    return { kind: 'none', reason: 'fetch', detail: errorDetailOf(error) }
  }
  const lookup = await lookupPdfArtifact(url, enhancer, signal)
  if (typeof lookup !== 'string') return { kind: 'record', record: lookup }
  return await extractRemotePdf(url, http, source, signal)
}

/** Download and locally extract only after artifact lookup has selected this path. */
async function extractRemotePdf(
  url: string,
  http: ScholarlyHttp,
  source: string,
  signal?: AbortSignal,
): Promise<PdfOutcome> {
  let bytes: Uint8Array
  try {
    bytes = await http.bytes(url, {
      signal,
      timeoutMs: 60_000,
      retries: 0,
      allowPublicPdf: true,
      headers: { accept: 'application/pdf,*/*' },
    })
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? abortError(signal, error)
    return { kind: 'none', reason: 'fetch', detail: errorDetailOf(error) }
  }

  // PDF magic bytes: %PDF
  if (bytes[0] !== 0x25 || bytes[1] !== 0x50 || bytes[2] !== 0x44 || bytes[3] !== 0x46) {
    return { kind: 'none', reason: 'not-a-pdf', detail: 'response body is not a PDF' }
  }

  let extracted: string
  try {
    extracted = await extractPdfText(bytes, signal)
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? abortError(signal, error)
    return { kind: 'none', reason: 'parse', detail: errorDetailOf(error) }
  }

  if (extracted.replace(/\[page \d+\]/g, '').trim().length < FULLTEXT_ENHANCER_MIN_TEXT_CHARS) {
    return {
      kind: 'none',
      reason: 'too-short',
      detail: 'no extractable text',
    }
  }
  return {
    kind: 'record',
    record: {
      provider: 'pdf-extract',
      format: 'text',
      text: extracted,
      source,
      url,
      sourceIdentity: url,
    },
  }
}

/**
 * One attempt's outcome: a record, or the reason it produced none.
 * Reasons accumulate so the terminal error can name every route that failed.
 */
type AttemptOutcome =
  | { readonly kind: 'record'; readonly record: FullTextRecord }
  | { readonly kind: 'none'; readonly reason: string }

/**
 * Try one HTML route and convert it to Markdown.
 * @param url - the HTML address.
 * @param http - the scholarly transport.
 * @param label - how this route is named in a failure reason.
 * @param signal - caller cancellation.
 * @returns a record, or the named reason it failed.
 */
async function tryHtmlRoute(
  url: string,
  http: ScholarlyHttp,
  label: string,
  provider: MarkdownRecord['provider'],
  signal?: AbortSignal,
): Promise<AttemptOutcome> {
  let markdown: string | undefined
  try {
    const html = await http.text(url, { signal, timeoutMs: 35_000, retries: 0 })
    markdown = arxivHtmlToMarkdown(html)
  } catch (error) {
    if (signal?.aborted) throw signal.reason ?? abortError(signal, error)
    return { kind: 'none', reason: `${label}: ${errorDetailOf(error)}` }
  }
  if (markdown === undefined) {
    return { kind: 'none', reason: `${label}: no article body found` }
  }
  return {
    kind: 'record',
    record: {
      provider,
      text: markdown,
      source: label,
      format: 'markdown',
      url,
      sourceIdentity: scholarlySourceIdentityOf(url),
    },
  }
}

/**
 * Resolve an arXiv identifier through HTML, ar5iv, then the PDF.
 * @param id - the arXiv identifier.
 * @param http - the scholarly transport.
 * @param signal - caller cancellation.
 * @param enhancer - optional higher-quality document parser.
 * @returns a record, or the accumulated reasons every route failed.
 */
async function resolveArxivFullText(
  id: string,
  http: ScholarlyHttp,
  signal?: AbortSignal,
  enhancer?: FulltextEnhancer,
): Promise<{ record: FullTextRecord } | { reasons: string[] }> {
  const reasons: string[] = []

  const html = await tryHtmlRoute(
    `https://arxiv.org/html/${id}`,
    http,
    "arXiv's HTML version (LaTeXML)",
    'arxiv-html',
    signal,
  )
  if (html.kind === 'record') return { record: html.record }
  reasons.push(html.reason)

  const ar5iv = await tryHtmlRoute(
    `https://ar5iv.labs.arxiv.org/html/${id}`,
    http,
    "ar5iv's HTML version",
    'ar5iv-html',
    signal,
  )
  if (ar5iv.kind === 'record') return { record: ar5iv.record }
  reasons.push(ar5iv.reason)

  const pdfUrl = `https://arxiv.org/pdf/${id}`
  const pdf = await fetchPdfText(pdfUrl, http, signal, enhancer, 'the arXiv PDF')
  if (pdf.kind === 'record') return { record: pdf.record }
  reasons.push(`arXiv PDF: ${pdf.reason}${pdf.detail === undefined ? '' : ` (${pdf.detail})`}`)

  return { reasons }
}

interface ScholarlyResolutionContext {
  readonly http: ScholarlyHttp
  readonly keys?: ScholarlyKeys
  readonly store?: ScholarlyTextStore
  readonly signal?: AbortSignal
  /** Artifact lookup slot, read lazily from `ctx.zotero.fulltextEnhancer()`. */
  readonly enhancer?: FulltextEnhancer
  readonly sink?: DiagnosticSink | undefined
}

export async function resolveScholarlyFullText(
  target: PaperIdentifier,
  context: ScholarlyResolutionContext,
): Promise<FullTextRecord & { readonly issues?: readonly string[] }> {
  const { http, keys, store, signal, enhancer, sink } = context
  const cacheKey = `${target.kind}-${target.kind === 'url' ? scholarlySourceIdentityOf(target.id) : target.id}`
  const reasons: string[] = []
  const issues: string[] = []
  const report = (issue: string | undefined): void => {
    if (issue !== undefined) issues.push(issue)
  }
  const resultOf = (record: FullTextRecord) =>
    issues.length === 0 ? record : { ...record, issues }
  let cachedPdf: Extract<FullTextCacheEntry, { kind: 'pdf' }> | undefined

  if (store !== undefined) {
    const cached = await store.get(cacheKey)
    if (cached.kind === 'hit') {
      const identity =
        cached.entry.kind === 'pdf'
          ? cached.entry.sourceIdentity
          : cached.entry.record.sourceIdentity
      if (target.kind === 'url' && identity !== scholarlySourceIdentityOf(target.id)) {
        report('cache: rejected a different URL source')
        report(await store.delete(cacheKey))
      } else if (cached.entry.kind === 'document') {
        return cached.entry.record
      } else {
        cachedPdf = cached.entry
      }
    }
    if (cached.kind === 'corrupt') {
      // The corrupt entry is evicted and re-fetched. It is a fact worth naming
      // in the terminal error, not a silent miss.
      report(`cache: rejected an unusable entry (${cached.reason})`)
    }
    if (cached.kind !== 'hit') report(cached.issue)
  }

  /**
   * Persist one record. The cache is an optimization: a store that refuses the
   * write must not fail the read it just served, so the failure only lands in
   * the reasons list.
   */
  const remember = async (record: FullTextRecord) => {
    if (store !== undefined) {
      try {
        await store.set(cacheKey, record)
      } catch (error) {
        report(`cache: write failed (${errorDetailOf(error)})`)
      }
    }
    return resultOf(record)
  }

  // Revalidate the exact PDF source, including discovered DOI/preprint targets.
  // A hit clears any prior local extraction from the cache; only absence may
  // reuse plain text. Expiry removes both tiers before attempting a refetch.
  if (cachedPdf) {
    const lookup = await lookupPdfArtifact(cachedPdf.url, enhancer, signal)
    if (typeof lookup !== 'string') {
      if (!cachedPdf.record) return resultOf(lookup)
      // The record just revalidated against the artifact store, so overwrite
      // the stale cache entry directly; deleting first would drop the old
      // record if the write then failed, and the cache is only an optimization.
      return await remember(lookup)
    }
    if (lookup === 'absent' && cachedPdf.record) return cachedPdf.record
    if (lookup === 'expired') report(await store!.delete(cacheKey))
    const pdf = await extractRemotePdf(
      cachedPdf.url,
      http,
      cachedPdf.record?.source ?? 'the PDF at that URL',
      signal,
    )
    if (pdf.kind === 'record') return await remember(pdf.record)
    throw new ZoteroError(
      `The cached PDF source did not yield readable text (${pdf.reason}${pdf.detail ? `: ${pdf.detail}` : ''}). ${issues.join('; ')}`.trim(),
      ZOTERO_SCHOLARLY_NO_FULLTEXT,
    )
  }

  // 1. arXiv directly
  if (target.kind === 'arxiv') {
    const resolved = await measurePerformance(sink, 'scholarly.arxiv', () =>
      resolveArxivFullText(target.id, http, signal, enhancer),
    )
    if ('record' in resolved) return await remember(resolved.record)
    throw new ZoteroError(
      `arXiv has no readable copy of ${target.id} right now. Tried: ${[...resolved.reasons, ...issues].join('; ')}.`,
      ZOTERO_SCHOLARLY_NO_FULLTEXT,
    )
  }

  // 2. Direct PDF URL
  if (target.kind === 'url') {
    const pdf = await measurePerformance(sink, 'scholarly.pdf', () =>
      fetchPdfText(target.id, http, signal, enhancer),
    )
    if (pdf.kind === 'record') return await remember(pdf.record)
    throw new ZoteroError(
      `That URL did not yield readable PDF text (${pdf.reason}${
        pdf.detail === undefined ? '' : `: ${pdf.detail}`
      }). ${issues.join('; ')}`.trim(),
      ZOTERO_SCHOLARLY_NO_FULLTEXT,
    )
  }

  // 3. DOI / PMID / PMCID resolution
  const record = await resolveDoiLikeRoute(
    target,
    http,
    keys,
    signal,
    reasons,
    remember,
    enhancer,
    sink,
  )
  if (record !== undefined) return resultOf(record)

  const tried = [...reasons, ...issues].join('; ') || 'no route was available for this identifier'
  throw new ZoteroError(
    `No open-access full text found for ${target.id}. Tried: ${tried}. ` +
      `If a route above reports a transport failure, the copy may exist but be unreachable right now — ` +
      `retry before concluding it is paywalled. ` +
      `If the user has it in their local Zotero library, read it with zotero_retrieve; ` +
      `otherwise work from the abstract (scholarly_get) and say plainly that no open copy was reachable.`,
    ZOTERO_SCHOLARLY_NO_FULLTEXT,
  )
}

/**
 * The DOI / PMID / PMCID route: Europe PMC, OpenAlex, and Unpaywall lookups
 * prefer PMC JATS XML, then discover PDF alternatives concurrently and try
 * the resulting open-access candidates in order. `reasons`
 * accumulates by reference so the caller's terminal error names every route;
 * the helper returns undefined when no route answered.
 */
async function resolveDoiLikeRoute(
  target: PaperIdentifier,
  http: ScholarlyHttp,
  keys: ScholarlyKeys | undefined,
  signal: AbortSignal | undefined,
  reasons: string[],
  remember: (record: FullTextRecord) => Promise<FullTextRecord>,
  enhancer?: FulltextEnhancer,
  sink?: DiagnosticSink,
): Promise<FullTextRecord | undefined> {
  let pmcid: string | undefined = target.kind === 'pmcid' ? target.id : undefined
  let doi: string | undefined = target.kind === 'doi' ? target.id : undefined

  // Initiate Europe PMC lookup
  const epmcPromise = measurePerformance(sink, 'scholarly.europePmc', () =>
    lookupEuropePmc(
      target.kind === 'doi'
        ? { doi: target.id }
        : target.kind === 'pmid'
          ? { pmid: target.id }
          : { pmcid: target.id },
      http,
      keys,
      signal,
    ),
  ).catch((error) => {
    if (signal?.aborted) throw signal.reason ?? abortError(signal, error)
    reasons.push(`Europe PMC lookup: ${errorDetailOf(error)}`)
    return undefined
  })

  const epmc = await epmcPromise

  if (epmc !== undefined) {
    if (pmcid === undefined && epmc.pmcid !== undefined) pmcid = epmc.pmcid
    if (doi === undefined && epmc.doi !== undefined) doi = epmc.doi
  }

  // PMC JATS XML retains priority over discovered PDF sources.
  if (pmcid !== undefined) {
    let xml: string | undefined
    try {
      xml = await measurePerformance(sink, 'scholarly.pmc', () =>
        fetchPmcFullTextXml(pmcid!, http, signal),
      )
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? abortError(signal, error)
      reasons.push(`PMC full text (${pmcid}): ${errorDetailOf(error)}`)
    }
    if (xml !== undefined) {
      let markdown: string | undefined
      try {
        markdown = jatsToMarkdown(xml)
      } catch (error) {
        if (signal?.aborted) throw signal.reason ?? abortError(signal, error)
        reasons.push(`PMC full text (${pmcid}): conversion failed (${errorDetailOf(error)})`)
      }
      if (markdown !== undefined) {
        return await remember({
          provider: 'pmc-jats',
          text: markdown,
          source: `PubMed Central (${pmcid})`,
          format: 'markdown',
          url: `https://europepmc.org/article/PMC/${pmcid}`,
          sourceIdentity: `https://europepmc.org/article/PMC/${pmcid}`,
        })
      }
      reasons.push(`PMC full text (${pmcid}): JATS XML carried no article body`)
    }
  }

  // Candidate open-access PDFs, in discovery order
  const candidatePdfUrls: Array<{ url: string; from: string }> = []
  const addCandidate = (raw: string | undefined | null, from: string): void => {
    if (raw === undefined || raw === null) return
    try {
      const url = scholarlySourceIdentityOf(raw)
      if (!candidatePdfUrls.some((candidate) => candidate.url === url))
        candidatePdfUrls.push({ url, from })
    } catch (error) {
      reasons.push(`open-access PDF via ${from}: invalid URL (${errorDetailOf(error)})`)
    }
  }
  addCandidate(epmc?.pdfUrl, 'Europe PMC')

  const attemptedArxivIds = new Set<string>()

  if (doi !== undefined) {
    // Discover PDF alternatives only after the preferred PMC route has missed.
    const openAlexPromise =
      doi !== undefined
        ? measurePerformance(sink, 'scholarly.openAlex', () =>
            lookupOpenAlex(`doi:${doi}`, http, keys, signal),
          )
            .then((work) => ({ kind: 'openalex' as const, work }))
            .catch((error) => {
              if (signal?.aborted) throw signal.reason ?? abortError(signal, error)
              reasons.push(`OpenAlex lookup: ${errorDetailOf(error)}`)
              return undefined
            })
        : Promise.resolve(undefined)

    const unpaywallPromise =
      doi !== undefined && keys?.email !== undefined
        ? measurePerformance(sink, 'scholarly.unpaywall', () =>
            http.json<{
              best_oa_location?: { url_for_pdf?: string | null } | null
              oa_locations?: Array<{ url_for_pdf?: string | null }>
            }>(
              `https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(
                keys.email!,
              )}`,
              { signal, timeoutMs: 25_000 },
            ),
          )
            .then((oa) => ({ kind: 'unpaywall' as const, oa }))
            .catch((error) => {
              if (signal?.aborted) throw signal.reason ?? abortError(signal, error)
              reasons.push(`Unpaywall lookup: ${errorDetailOf(error)}`)
              return undefined
            })
        : Promise.resolve(undefined)

    const [openAlexRes, unpaywallRes] = await Promise.all([openAlexPromise, unpaywallPromise])

    if (openAlexRes?.work !== undefined) {
      const work = openAlexRes.work
      const preprintId = work.arxiv ?? (work.pdfUrl ? extractArxivId(work.pdfUrl) : undefined)
      if (preprintId !== undefined) {
        attemptedArxivIds.add(preprintId)
        const preprint = await measurePerformance(sink, 'scholarly.arxiv', () =>
          resolveArxivFullText(preprintId, http, signal, enhancer),
        )
        if ('record' in preprint) {
          return await remember({
            ...preprint.record,
            source: `${preprint.record.source} (arXiv:${preprintId}, preprint of this paper)`,
          })
        }
        reasons.push(`preprint arXiv:${preprintId}: ${preprint.reasons.join('; ')}`)
      }
      addCandidate(work.pdfUrl, 'OpenAlex')
    }

    if (unpaywallRes?.oa !== undefined) {
      addCandidate(unpaywallRes.oa.best_oa_location?.url_for_pdf, 'Unpaywall')
    }

    if (candidatePdfUrls.length === 0) {
      let s2: Awaited<ReturnType<typeof lookupSemanticScholar>>
      try {
        s2 = await measurePerformance(sink, 'scholarly.semanticScholar', () =>
          lookupSemanticScholar(`DOI:${doi}`, http, keys, signal),
        )
      } catch (error) {
        if (signal?.aborted) throw signal.reason ?? abortError(signal, error)
        s2 = undefined
        reasons.push(`Semantic Scholar lookup: ${errorDetailOf(error)}`)
      }
      addCandidate(s2?.pdfUrl, 'Semantic Scholar')
    }
  }

  const pending = candidatePdfUrls.slice(0, 4).map((candidate, index) => ({
    candidate,
    index,
    origin:
      extractArxivId(candidate.url) === undefined
        ? new URL(candidate.url).origin
        : 'https://arxiv.org',
  }))
  const failures: string[] = []
  const running = new Map<
    string,
    { controller: AbortController; done: Promise<FullTextRecord | undefined> }
  >()
  const attempt = async (
    { candidate, index }: (typeof pending)[number],
    attemptSignal: AbortSignal,
  ): Promise<FullTextRecord | undefined> => {
    const arxivPreprint = extractArxivId(candidate.url)
    if (arxivPreprint !== undefined && !attemptedArxivIds.has(arxivPreprint)) {
      attemptedArxivIds.add(arxivPreprint)
      const preprint = await resolveArxivFullText(arxivPreprint, http, attemptSignal, enhancer)
      if ('record' in preprint) {
        return {
          ...preprint.record,
          source: `${preprint.record.source} (found via ${candidate.from})`,
        }
      }
      failures[index] =
        `arXiv:${arxivPreprint} via ${candidate.from}: ${preprint.reasons.join('; ')}`
      return undefined
    }

    const pdf = await fetchPdfText(
      candidate.url,
      http,
      attemptSignal,
      enhancer,
      `an open-access PDF (found via ${candidate.from})`,
    )
    if (pdf.kind === 'record') return pdf.record
    failures[index] = `open-access PDF via ${candidate.from}: ${pdf.reason}${
      pdf.detail === undefined ? '' : ` (${pdf.detail})`
    }`
    return undefined
  }
  try {
    while (pending.length > 0 || running.size > 0) {
      signal?.throwIfAborted()
      while (running.size < 2) {
        const index = pending.findIndex(({ origin }) => !running.has(origin))
        if (index < 0) break
        const [entry] = pending.splice(index, 1)
        const controller = new AbortController()
        const attemptSignal =
          signal === undefined ? controller.signal : AbortSignal.any([signal, controller.signal])
        running.set(entry!.origin, {
          controller,
          done: measurePerformance(
            sink,
            'scholarly.pdf.candidate',
            () => attempt(entry!, attemptSignal),
            () => ({ source: entry!.candidate.from, position: entry!.index }),
          ),
        })
      }
      const result = await Promise.race(
        [...running].map(async ([origin, { done }]) => ({ origin, record: await done })),
      )
      running.delete(result.origin)
      signal?.throwIfAborted()
      if (result.record !== undefined) {
        for (const { controller } of running.values()) controller.abort()
        return await remember(result.record)
      }
    }
  } finally {
    for (const { controller } of running.values()) controller.abort()
    await Promise.allSettled([...running.values()].map(({ done }) => done))
  }

  reasons.push(...failures)
  return undefined
}
