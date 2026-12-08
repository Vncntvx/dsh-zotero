/**
 * The `zotero_retrieve` domain: one item's annotations, notes, abstract, and
 * full-text chunks ranked as a single passage corpus by the ranking strategy
 * `src/local/evidence-ranker.ts` defines, with per-passage attachment
 * provenance under the multi-attachment policies. An annotation ranks on its
 * highlight and the reader's comment together, and reports which of the two
 * matched; notes, the abstract, and full-text chunks rank on their own text.
 * Each passage reports why it was returned (`matchKind`), so a meaning-level
 * hit is never presented as wording the source contains.
 * @module dsh-zotero/local/retrieve
 */
import { mapWithConcurrency } from '../concurrency.js';
import { attachmentTypeMessage, ZOTERO_INVALID_ARGUMENT, ZOTERO_NO_FULLTEXT, ZoteroError, } from '../errors.js';
import { chunkText, tokenize } from '../evidence.js';
import { clipUtf16Prefix } from '../utf16.js';
import { queryTermsAcross } from './evidence-ranker.js';
import { asRecord, asString } from '../json.js';
import { selectAttachments, bestAttachmentFromLinks } from '../attachments.js';
import { formatRef, libraryPrefix, refStringFor, requireSupportedLocalRef, sameLibrary, } from '../refs.js';
import { assertServedObjectKey, assertServerIdMatches, serverIdFromHeaders } from './identity.js';
import { partitionChildren, } from '../normalize-children.js';
import { plainNoteText, recordVersionOf, truncateText } from '../normalize-context.js';
import { loadChildRows } from './detail.js';
import { assertFulltextContinuation, attachmentFactOf, chunkFulltext, FULLTEXT_CONTINUATION_REQUIRED_MESSAGE, fulltextContinuationOf, fulltextProofOf, parseFulltextContinuation, fetchFulltext, fulltextWindowOf, isPdfCandidateContentType, normalizeCoverage, readFulltextDocument, readFulltextSources, lookupParsedFulltext, } from './retrieve-fulltext.js';
import { snapshotExpired } from './fulltext-snapshots.js';
/** The order `sourcesSkipped` reports in; stable regardless of the request order. */
const SOURCE_ORDER = ['annotation', 'note', 'abstract', 'fulltext'];
const MAX_EVIDENCE_RANK_INPUT_CHARS = 500_000;
/** Append one attachment's chunks as fulltext passages. */
function appendFulltextChunks(passages, attachmentRef, chunks, facts) {
    for (const chunk of chunks) {
        passages.push({
            source: 'fulltext',
            sourceRef: attachmentRef,
            text: chunk.text,
            ...facts,
            ...(chunk.start === undefined || chunk.end === undefined
                ? {}
                : { start: chunk.start, end: chunk.end }),
            chunkIndex: chunk.index,
            chunkCount: chunks.length,
        });
    }
}
/**
 * The `best` policy's fulltext read: the linked attachment when Zotero names
 * one, else the first PDF child. An unindexed attachment degrades like an
 * absent one — the other requested sources still answer.
 */
async function readBestFulltext(deps, ref, serverId, linkAttachment, childrenRows, bestFulltextKey, fulltextPromise, signal) {
    const passages = [];
    let skippedFulltext = false;
    let fulltextWasCut = false;
    let attachmentRef;
    let attachmentContentType;
    let textFormat;
    let artifact;
    let coverage;
    let attachmentKey = bestFulltextKey;
    // The link arm reports Zotero's own type (possibly empty); the child
    // fallback selects an application/pdf candidate whose type is known.
    let selectedContentType = linkAttachment?.contentType;
    if (attachmentKey === undefined) {
        const pdf = selectAttachments(childrenRows, 'pdf')[0];
        if (pdf === undefined)
            skippedFulltext = true;
        else {
            attachmentKey = pdf.key;
            selectedContentType = pdf.contentType;
        }
    }
    if (attachmentKey !== undefined) {
        attachmentRef = refStringFor(ref.library, 'attachment', attachmentKey, serverId);
        if (selectedContentType !== undefined && selectedContentType !== '') {
            attachmentContentType = selectedContentType;
        }
        // The shared single-source kernel selects between the parsed artifact and
        // the index text; only the eager prefetch below needs its own await,
        // because it may already be in flight from the overlap above.
        if (isPdfCandidateContentType(selectedContentType) && deps.enhancer !== undefined) {
            const parsed = await lookupParsedFulltext(deps, {
                key: attachmentRef,
                source: { kind: 'local', attachmentRef },
                ...(selectedContentType === undefined ? {} : { contentType: selectedContentType }),
            }, signal);
            if (parsed !== undefined) {
                const chunked = chunkFulltext(parsed.text, deps.limits.maxFulltextChars, deps.limits);
                fulltextWasCut = chunked.inputTruncated;
                textFormat = parsed.format;
                artifact = parsed.provenance;
                appendFulltextChunks(passages, attachmentRef, chunked.chunks, { textFormat, artifact });
            }
        }
        if (textFormat === undefined) {
            // Only an absent Zotero index is a skipped source. Artifact faults must
            // propagate even when their code happens to name an index condition.
            let payload;
            try {
                payload = await (fulltextPromise ??
                    fetchFulltext(deps, attachmentKey, ref.library, serverId, signal));
            }
            catch (error) {
                if (error instanceof ZoteroError && error.code === ZOTERO_NO_FULLTEXT) {
                    skippedFulltext = true;
                }
                else {
                    throw error;
                }
            }
            if (payload !== undefined) {
                const content = typeof payload.content === 'string' ? payload.content : '';
                const chunked = chunkFulltext(content, deps.limits.maxFulltextChars, deps.limits);
                fulltextWasCut = chunked.inputTruncated;
                textFormat = 'text';
                appendFulltextChunks(passages, attachmentRef, chunked.chunks, { textFormat });
                coverage = normalizeCoverage(payload);
            }
        }
    }
    return {
        skippedFulltext,
        fulltextWasCut,
        ...(attachmentRef !== undefined ? { attachmentRef } : {}),
        ...(attachmentContentType !== undefined ? { attachmentContentType } : {}),
        ...(textFormat !== undefined ? { textFormat } : {}),
        ...(artifact !== undefined ? { artifact } : {}),
        ...(coverage !== undefined ? { coverage } : {}),
        passages,
    };
}
/**
 * The multi-attachment policies' fulltext read: every selected PDF is a
 * first-class source, and each passage carries its own attachment provenance.
 */
async function readMultiAttachmentFulltext(deps, ref, serverId, prefix, policy, attachmentRefs, childrenRows, signal) {
    const passages = [];
    let skippedFulltext = false;
    let fulltextWasCut = false;
    let attachmentRef;
    let attachmentContentType;
    let textFormat;
    let artifact;
    let coverage;
    let attachments;
    let candidates;
    if (policy === 'allIndexed') {
        candidates = selectAttachments(childrenRows, 'pdf').map((candidate) => ({
            key: candidate.key,
            contentType: candidate.contentType,
        }));
    }
    else {
        // One attachment contributes once: the same text entering the corpus
        // twice would read as two sources agreeing with each other. The set is
        // taken before the cap so a list that repeats one ref is not rejected
        // as if it named many.
        const distinct = new Map();
        for (const attachmentRef of attachmentRefs) {
            const identity = formatRef(attachmentRef);
            if (!distinct.has(identity))
                distinct.set(identity, attachmentRef);
        }
        if (distinct.size > deps.limits.retrieveAttachmentCap) {
            throw new ZoteroError(`attachmentRefs lists ${distinct.size} attachments; at most ${deps.limits.retrieveAttachmentCap} can enter one ranking; split the work across calls.`, ZOTERO_INVALID_ARGUMENT);
        }
        candidates = await mapWithConcurrency([...distinct.values()], deps.limits.graphConcurrency, async (wanted, poolSignal) => {
            // The ref is a claim about where this text comes from. Reading a
            // same-key object out of the wrong library or the wrong database
            // would attach a stranger's words to this item, so the claim is
            // checked against the ref itself before any read, and against the
            // object's own answer after it.
            if (!sameLibrary(wanted.library, ref.library)) {
                throw new ZoteroError(`Attachment ref ${wanted.key} belongs to library ${wanted.library.type}/${wanted.library.id}, not to ${ref.library.type}/${ref.library.id}. Full text entering this item's evidence must come from this item's own library.`, ZOTERO_INVALID_ARGUMENT);
            }
            assertServerIdMatches(wanted.serverId, serverId);
            const row = await deps.client.getJson(`${prefix}/items/${wanted.key}`, undefined, {
                signal: poolSignal,
                serverId,
                sendServerId: false,
            });
            assertServerIdMatches(serverIdFromHeaders(row.headers, serverId), serverId);
            assertServedObjectKey(row.json, wanted.key);
            const rowData = asRecord(asRecord(row.json)?.data);
            const rowType = asString(rowData?.itemType);
            const parentKey = asString(rowData?.parentItem);
            if (rowType !== 'attachment') {
                throw new ZoteroError(rowType === undefined
                    ? `Attachment ref ${wanted.key} cannot be proven an attachment: Zotero's answer named no item type for it, so nothing rules out a bibliographic item. Read the item's attachments with zotero_get (with include: ["attachments"]) and name an attachment ref from there.`
                    : attachmentTypeMessage(rowType), ZOTERO_INVALID_ARGUMENT);
            }
            if (parentKey !== ref.key) {
                throw new ZoteroError(parentKey === undefined
                    ? `Attachment ref ${wanted.key} is a top-level attachment with no parent item, so its text is not evidence for ${ref.key}.`
                    : `Attachment ref ${wanted.key} is attached to item ${parentKey}, not to ${ref.key}; its text would be another work's evidence. Read this item's attachments with zotero_get to get refs that belong to it.`, ZOTERO_INVALID_ARGUMENT);
            }
            return { key: wanted.key, contentType: asString(rowData?.contentType) };
        }, { signal });
    }
    // An `allIndexed` selection can repeat a key only if the listing did; the
    // set is taken for both policies so no attachment enters the corpus twice.
    const unique = new Map();
    for (const candidate of candidates) {
        if (!unique.has(candidate.key))
            unique.set(candidate.key, candidate);
    }
    candidates = [...unique.values()];
    if (candidates.length === 0) {
        skippedFulltext = true;
    }
    else {
        const sources = await readFulltextSources(deps, ref, serverId, candidates, signal);
        const indexed = sources.filter((source) => source.status === 'indexed');
        if (indexed.length === 0)
            skippedFulltext = true;
        for (const source of indexed) {
            const passageAttachmentRef = refStringFor(ref.library, 'attachment', source.key, serverId);
            fulltextWasCut = fulltextWasCut || source.inputTruncated;
            appendFulltextChunks(passages, passageAttachmentRef, source.chunks, {
                textFormat: source.textFormat,
                ...(source.artifact === undefined ? {} : { artifact: source.artifact }),
            });
        }
        attachments = sources.map((source) => ({
            ref: refStringFor(ref.library, 'attachment', source.key, serverId),
            ...(source.contentType === undefined || source.contentType === ''
                ? {}
                : { contentType: source.contentType }),
            ...attachmentFactOf(source),
        }));
        // Result-level provenance stays unambiguous: with exactly one
        // contributing attachment it names that file; with several, the
        // per-passage refs carry the mapping.
        if (indexed.length === 1) {
            const source = indexed[0];
            attachmentRef = refStringFor(ref.library, 'attachment', source.key, serverId);
            if (source.contentType !== undefined && source.contentType !== '') {
                attachmentContentType = source.contentType;
            }
            textFormat = source.textFormat;
            artifact = source.artifact;
            coverage = source.coverage;
        }
    }
    return {
        skippedFulltext,
        fulltextWasCut,
        ...(attachmentRef !== undefined ? { attachmentRef } : {}),
        ...(attachmentContentType !== undefined ? { attachmentContentType } : {}),
        ...(textFormat !== undefined ? { textFormat } : {}),
        ...(artifact !== undefined ? { artifact } : {}),
        ...(coverage !== undefined ? { coverage } : {}),
        ...(attachments !== undefined ? { attachments } : {}),
        passages,
    };
}
export async function retrieve(deps, request, signal) {
    if (request.mode === 'fulltext') {
        if ('complete' in request) {
            return await readFulltextComplete(deps, request, signal);
        }
        if (!Number.isSafeInteger(request.start) ||
            request.start < 0 ||
            !Number.isSafeInteger(request.maxChars) ||
            request.maxChars < 1 ||
            request.maxChars > deps.limits.fulltextWindowChars)
            throw new ZoteroError(`Fulltext start must be nonnegative and maxChars must be 1..${deps.limits.fulltextWindowChars}.`, ZOTERO_INVALID_ARGUMENT);
        return await readFulltextMode(deps, request, signal);
    }
    if (!Number.isSafeInteger(request.passages) ||
        request.passages < 1 ||
        request.passages > deps.limits.maxEvidencePassages)
        throw new ZoteroError(`passages must be 1..${deps.limits.maxEvidencePassages}.`, ZOTERO_INVALID_ARGUMENT);
    // Admit the ranking scope before any source I/O so an accepted request keeps
    // its committed model/config generation for its whole lifetime.
    const scope = deps.ranker.admit?.();
    try {
        return await retrieveWithScope(deps, request, scope?.handle, signal);
    }
    finally {
        scope?.release();
    }
}
/**
 * `mode:"fulltext"` reads one document in source order instead of ranking
 * passages. Each call returns one character window of the whole document,
 * which is itself bounded by `maxFulltextChars`; the window size is `maxChars`
 * and the chain continues with `nextStart` plus the previous window's
 * `continuation` token. The first window of a long
 * document also names a spill copy of the whole bounded text, so a caller that
 * wants every character in one handle can read that instead of walking.
 */
async function readFulltextMode(deps, request, signal) {
    signal?.throwIfAborted();
    const continuation = request.continuation;
    if (request.start > 0 && continuation === undefined)
        throw new ZoteroError(FULLTEXT_CONTINUATION_REQUIRED_MESSAGE, ZOTERO_INVALID_ARGUMENT);
    const snapshot = request.consistency === 'snapshot' ? deps.snapshot : undefined;
    if (request.consistency === 'snapshot' && snapshot === undefined)
        throw snapshotExpired();
    const previous = request.start > 0 ? continuation : undefined;
    const proof = snapshot === undefined && continuation !== undefined
        ? parseFulltextContinuation(continuation)
        : undefined;
    if (snapshot !== undefined && request.start === 0 && continuation !== undefined)
        throw snapshotExpired();
    let publication;
    const document = snapshot !== undefined && previous !== undefined
        ? await snapshot.registry.read(snapshot, request.source, previous, signal)
        : await readFulltextDocument(deps, request.source, signal, snapshot === undefined ? undefined : (valid) => (publication = valid));
    signal?.throwIfAborted();
    // Prove the continuation against the current bounded source before
    // validating its requested offset. A shorter replacement document should
    // be reported as a stale chain, not as an unrelated range error.
    const currentProof = snapshot === undefined && proof !== undefined && previous !== undefined
        ? fulltextProofOf(document, truncateText(document.text, deps.limits.maxFulltextChars).text)
        : undefined;
    if (proof !== undefined && currentProof !== undefined)
        assertFulltextContinuation(currentProof, proof);
    const { read, boundedText } = fulltextWindowOf(document, request.start, request.maxChars, deps.limits.maxFulltextChars);
    let nextContinuation;
    if (snapshot === undefined &&
        ((proof !== undefined && previous !== undefined) || read.isTruncated)) {
        const current = currentProof ?? fulltextProofOf(document, boundedText);
        if (read.isTruncated)
            nextContinuation = fulltextContinuationOf(current);
    }
    const serverId = document.serverId;
    const client = deps.client;
    const instanceCurrent = () => serverId === undefined || client.serverId === serverId;
    const valid = async (signal) => instanceCurrent() &&
        (publication === undefined || (await publication(signal))) &&
        instanceCurrent();
    if (snapshot !== undefined && previous === undefined) {
        const current = await valid(signal);
        signal?.throwIfAborted();
        if (!current || !snapshot.current())
            throw snapshotExpired();
    }
    // One spill per read: only the first window pays for it, and only when
    // another window follows. Whether the document is large enough to be worth
    // a handle is the sink's decision (the tool layer prices it against the
    // inline token budget); the domain only decides when the attempt happens.
    const spill = request.start === 0 && read.isTruncated ? deps.spill : undefined;
    signal?.throwIfAborted();
    const spillRef = spill === undefined ? undefined : await spill(boundedText);
    signal?.throwIfAborted();
    if (snapshot !== undefined) {
        if (spill !== undefined && !(await valid(signal))) {
            signal?.throwIfAborted();
            throw snapshotExpired();
        }
        signal?.throwIfAborted();
        if (!snapshot.current() || !instanceCurrent())
            throw snapshotExpired();
        if (read.isTruncated) {
            nextContinuation =
                previous ??
                    snapshot.registry.open(snapshot, request.source, { ...document, text: boundedText, inputTruncated: read.inputTruncated }, valid);
        }
    }
    const fulltext = {
        ...read,
        ...(snapshot === undefined ? {} : { consistency: 'snapshot' }),
        ...(nextContinuation === undefined ? {} : { continuation: nextContinuation }),
        ...(spillRef === undefined ? {} : { spillRef }),
        spillAvailable: spillRef !== undefined,
    };
    return { mode: 'fulltext', fulltext };
}
/**
 * Read the whole bounded document in one call. The result carries the complete
 * text when it fits the inline budget, or a whole-document spill handle when
 * the sink returned one; the text is then omitted so the same characters do
 * not appear twice. `isTruncated` is false because this read covers the entire
 * bounded document; `inputTruncated` still reports the `maxFulltextChars` cut.
 */
async function readFulltextComplete(deps, request, signal) {
    signal?.throwIfAborted();
    const document = await readFulltextDocument(deps, request.source, signal);
    signal?.throwIfAborted();
    const { read, boundedText } = fulltextWindowOf(document, 0, deps.limits.maxFulltextChars, deps.limits.maxFulltextChars);
    signal?.throwIfAborted();
    const spillRef = deps.spill === undefined ? undefined : await deps.spill(boundedText);
    signal?.throwIfAborted();
    const fulltext = {
        ...read,
        ...(spillRef === undefined ? {} : { text: '', spillRef }),
        spillAvailable: spillRef !== undefined,
    };
    return { mode: 'fulltext', fulltext };
}
async function retrieveWithScope(deps, request, scope, signal) {
    const policy = request.attachmentPolicy ?? 'best';
    if (policy === 'specified' && (request.attachmentRefs?.length ?? 0) === 0) {
        throw new ZoteroError('attachmentPolicy "specified" requires at least one attachmentRef.', ZOTERO_INVALID_ARGUMENT);
    }
    const ref = requireSupportedLocalRef(request.ref, ['item']);
    const prefix = libraryPrefix(ref.library);
    const expected = ref.serverId ?? deps.client.serverId;
    const parent = await deps.client.getJson(`${prefix}/items/${ref.key}`, undefined, {
        signal,
        serverId: expected,
        sendServerId: false,
    });
    const serverId = serverIdFromHeaders(parent.headers, expected);
    assertServerIdMatches(serverId, expected);
    assertServedObjectKey(parent.json, ref.key);
    const record = asRecord(parent.json);
    const data = asRecord(record?.data);
    const itemType = asString(data?.itemType) ?? asString(record?.itemType);
    const linkAttachment = bestAttachmentFromLinks(parent.json);
    const wantsAnnotations = request.sources.includes('annotation');
    const wantsNotes = request.sources.includes('note');
    const wantsFulltext = request.sources.includes('fulltext');
    // A note item's own body is its note source, so its children are only
    // needed for annotation sources, the PDF fallback, or an allIndexed scan.
    const isNoteItem = itemType === 'note';
    const needsChildrenForFulltext = wantsFulltext &&
        (policy === 'allIndexed' || (policy === 'best' && linkAttachment === undefined));
    const fetchChildren = wantsAnnotations || (wantsNotes && !isNoteItem) || needsChildrenForFulltext;
    const rankingDeps = {
        ...deps,
        limits: {
            ...deps.limits,
            maxFulltextChars: Math.min(deps.limits.maxFulltextChars, MAX_EVIDENCE_RANK_INPUT_CHARS),
        },
    };
    const rankingInputLimit = Math.min(MAX_EVIDENCE_RANK_INPUT_CHARS, (wantsFulltext ? rankingDeps.limits.maxFulltextChars : 0) + deps.limits.maxEvidenceChars);
    // Children and a linked fulltext are independent once the parent has
    // arrived; start both before awaiting either. The noop handler keeps a
    // fulltext rejection that lands while children are still in flight from
    // being reported as unhandled before the try below awaits it.
    const bestFulltextKey = wantsFulltext && policy === 'best' ? linkAttachment?.key : undefined;
    // With an enhancer installed the higher-quality parser is tried first; an
    // eager index read would be wasted work whenever it succeeds. The fallback
    // path starts the same loopback request after the enhancer declines. With no
    // enhancer, the original overlap with the children fetch is preserved.
    const fulltextPromise = bestFulltextKey === undefined || deps.enhancer !== undefined
        ? undefined
        : fetchFulltext(deps, bestFulltextKey, ref.library, serverId, signal);
    fulltextPromise?.catch(() => { });
    let childrenRows = [];
    if (fetchChildren) {
        childrenRows = (await loadChildRows(deps, ref.key, ref.library, serverId, signal, {
            // Full-text fallback and note sources still read the bare listing;
            // annotations ride their own filtered contract.
            direct: true,
            annotations: wantsAnnotations,
            paged: true,
        })).rows;
    }
    const skipped = [];
    let fulltextWasCut = false;
    let attachmentRef;
    let attachmentContentType;
    let textFormat;
    let artifact;
    let coverage;
    let attachments;
    const passages = [];
    let fulltext;
    if (wantsFulltext && policy === 'best') {
        fulltext = await readBestFulltext(rankingDeps, ref, serverId, linkAttachment, childrenRows, bestFulltextKey, fulltextPromise, signal);
    }
    else if (wantsFulltext && policy !== 'best') {
        fulltext = await readMultiAttachmentFulltext(rankingDeps, ref, serverId, prefix, policy, request.attachmentRefs ?? [], childrenRows, signal);
    }
    if (fulltext !== undefined) {
        if (fulltext.skippedFulltext)
            skipped.push('fulltext');
        fulltextWasCut = fulltext.fulltextWasCut;
        attachmentRef = fulltext.attachmentRef;
        attachmentContentType = fulltext.attachmentContentType;
        textFormat = fulltext.textFormat;
        artifact = fulltext.artifact;
        coverage = fulltext.coverage;
        attachments = fulltext.attachments;
        passages.push(...fulltext.passages);
    }
    let rankingInputUsed = passages.reduce((total, passage) => total + passage.text.length, 0);
    let rankingInputTruncated = false;
    const partitioned = fetchChildren
        ? partitionChildren(childrenRows, { library: ref.library, serverId }, undefined, new Set([
            ...(wantsNotes ? ['note'] : []),
            ...(wantsAnnotations ? ['annotation'] : []),
        ]), true)
        : { notes: [], annotations: [], attachments: [] };
    if (wantsAnnotations) {
        if (partitioned.annotations.length === 0)
            skipped.push('annotation');
        for (const annotation of partitioned.annotations) {
            const comment = annotation.comment;
            const available = Math.max(0, rankingInputLimit - rankingInputUsed);
            if (available === 0) {
                rankingInputTruncated = true;
                break;
            }
            const separatorChars = comment === undefined ? 0 : 1;
            let textLimit = Math.min(annotation.text.length, comment === undefined
                ? available
                : Math.max(0, Math.floor((available - separatorChars) * 0.75)));
            let text = clipUtf16Prefix(annotation.text, textLimit);
            let commentLimit = comment === undefined ? 0 : Math.max(0, available - text.length - separatorChars);
            if (comment !== undefined && text.length < annotation.text.length) {
                const spare = Math.max(0, available - text.length - separatorChars - commentLimit);
                textLimit = Math.min(annotation.text.length, text.length + spare);
                text = clipUtf16Prefix(annotation.text, textLimit);
                commentLimit = Math.max(0, available - text.length - separatorChars);
            }
            const boundedComment = comment === undefined ? undefined : clipUtf16Prefix(comment, commentLimit);
            if (text.length < annotation.text.length || boundedComment?.length !== comment?.length)
                rankingInputTruncated = true;
            if (text === '' && (boundedComment === undefined || boundedComment === ''))
                continue;
            rankingInputUsed += text.length + (boundedComment?.length ?? 0) + separatorChars;
            passages.push({
                source: 'annotation',
                sourceRef: annotation.ref,
                text,
                ...(boundedComment !== undefined ? { comment: boundedComment } : {}),
                ...(annotation.pageLabel !== undefined ? { pageLabel: annotation.pageLabel } : {}),
                ...(annotation.position === undefined
                    ? {}
                    : {
                        position: {
                            pageIndex: annotation.position.pageIndex,
                            rects: [...annotation.position.rects],
                        },
                    }),
                ...(annotation.parentRef === undefined ? {} : { attachmentRef: annotation.parentRef }),
                // A reader's comment is part of what the annotation says about the
                // paper ("the method looks biased here" is a finding in its own
                // right, and a highlight whose words say nothing about it must still
                // be findable by the comment's terms). Both fields rank; the evidence
                // keeps them apart and names the one that matched.
                ...(boundedComment === undefined ? {} : { rankText: `${text}\n${boundedComment}` }),
            });
        }
    }
    if (wantsNotes) {
        const noteRef = refStringFor(ref.library, 'item', ref.key, serverId);
        const version = recordVersionOf(record?.version);
        const noteSources = isNoteItem
            ? [{ ref: noteRef, text: plainNoteText(data?.note), version }]
            : partitioned.notes;
        // A note item's own body is its note source, so only a non-note item
        // without child notes cannot provide the source.
        if (!isNoteItem && partitioned.notes.length === 0)
            skipped.push('note');
        for (const note of noteSources) {
            const available = Math.max(0, rankingInputLimit - rankingInputUsed);
            if (available === 0) {
                rankingInputTruncated = true;
                break;
            }
            const boundedText = clipUtf16Prefix(note.text, available);
            if (boundedText.length < note.text.length)
                rankingInputTruncated = true;
            const chunks = chunkText(boundedText, deps.limits.fulltextChunkWords, Math.max(1, deps.limits.maxEvidenceChars));
            rankingInputUsed += boundedText.length;
            for (const chunk of chunks) {
                passages.push({
                    source: 'note',
                    sourceRef: note.ref,
                    text: chunk.text,
                    ...(note.version === undefined ? {} : { noteVersion: note.version }),
                    start: chunk.start,
                    end: chunk.end,
                    chunkIndex: chunk.index,
                    chunkCount: chunks.length,
                });
            }
        }
    }
    let abstractWasCut = false;
    if (request.sources.includes('abstract')) {
        const raw = asString(data?.abstractNote) ?? '';
        if (raw !== '') {
            const available = Math.max(0, rankingInputLimit - rankingInputUsed);
            const text = clipUtf16Prefix(raw, available);
            abstractWasCut = text.length < raw.length;
            if (text !== '') {
                rankingInputUsed += text.length;
                passages.push({
                    source: 'abstract',
                    sourceRef: refStringFor(ref.library, 'item', ref.key, serverId),
                    text,
                });
            }
        }
        else {
            skipped.push('abstract');
        }
    }
    const rankResult = await deps.ranker.rank({
        query: request.query,
        ...(request.queryVariants === undefined ? {} : { queryVariants: request.queryVariants }),
        chunks: passages.map((passage, index) => ({
            text: passage.rankText ?? passage.text,
            index,
            ...(passage.artifact === undefined
                ? {}
                : {
                    artifact: {
                        artifactId: passage.artifact.artifactId,
                        generation: passage.artifact.generation,
                        chunkIndex: passage.chunkIndex ?? index,
                    },
                }),
        })),
        ...(signal === undefined ? {} : { signal }),
        ...(scope === undefined ? {} : { scope }),
    });
    const ranked = rankResult.matches;
    // The ranker returns only passages some route hit, so "no entries" is the one
    // fact it reports: no overlap between this query and the sources read. Zero-
    // score passages are never returned as "evidence", which would present
    // arbitrary excerpts as matches. An empty corpus is a different fact — no
    // overlap test ever ran — and is named separately below.
    const queryTerms = queryTermsAcross(request.query, request.queryVariants);
    const queryTermSet = new Set(queryTerms);
    const evidence = [];
    let used = 0;
    let truncated = ranked.length > request.passages || fulltextWasCut || abstractWasCut || rankingInputTruncated;
    for (const entry of ranked.slice(0, request.passages)) {
        const passage = passages[entry.index];
        // The budget charges every character the passage puts in front of the
        // model: the text and, for an annotation, its comment. Charging only the
        // text let a long comment ride in above the configured bound.
        const charged = passage.text.length + (passage.comment?.length ?? 0);
        if (used + charged > deps.limits.maxEvidenceChars) {
            truncated = true;
            break;
        }
        used += charged;
        const matchedFields = matchedFieldsOf(queryTermSet, passage, entry.matchKind);
        evidence.push({
            source: passage.source,
            sourceRef: passage.sourceRef,
            text: passage.text,
            ...(passage.textFormat === undefined ? {} : { textFormat: passage.textFormat }),
            ...(passage.artifact === undefined ? {} : { artifact: passage.artifact }),
            ...(passage.start === undefined || passage.end === undefined
                ? {}
                : { start: passage.start, end: passage.end }),
            ...(passage.noteVersion === undefined ? {} : { noteVersion: passage.noteVersion }),
            ...(passage.chunkIndex !== undefined ? { chunkIndex: passage.chunkIndex } : {}),
            ...(passage.chunkCount !== undefined ? { chunkCount: passage.chunkCount } : {}),
            ...(passage.comment !== undefined ? { comment: passage.comment } : {}),
            ...(passage.pageLabel !== undefined ? { pageLabel: passage.pageLabel } : {}),
            ...(passage.position === undefined ? {} : { position: passage.position }),
            ...(passage.attachmentRef !== undefined ? { attachmentRef: passage.attachmentRef } : {}),
            matchKind: entry.matchKind,
            ...(matchedFields !== undefined ? { matchedFields } : {}),
        });
    }
    // A stable report order keeps the contract predictable: the sources the
    // caller asked for but the item could not provide, deduplicated.
    const sourcesSkipped = [...new Set(skipped)].sort((a, b) => SOURCE_ORDER.indexOf(a) - SOURCE_ORDER.indexOf(b));
    return {
        mode: 'evidence',
        ref: refStringFor(ref.library, 'item', ref.key, serverId),
        ...(attachmentRef !== undefined ? { attachmentRef } : {}),
        ...(attachmentContentType !== undefined ? { attachmentContentType } : {}),
        ...(textFormat !== undefined ? { textFormat } : {}),
        ...(artifact !== undefined ? { artifact } : {}),
        ...(coverage !== undefined ? { coverage } : {}),
        ...(attachments !== undefined ? { attachments } : {}),
        evidence,
        truncated,
        sourcesSkipped,
        queryTerms,
        rankedRoutes: [...rankResult.routes],
        ...(ranked.length === 0
            ? {
                noMatch: (passages.length === 0 ? 'no-sources' : 'no-overlap'),
            }
            : {}),
    };
}
/**
 * Which of a passage's ranked fields carry query terms. An annotation is the
 * only two-field source (the highlight a reader selected and the comment
 * they wrote), and the comment is the reader's own view rather than the
 * paper's, so the evidence names the field that matched.
 *
 * A `semantic` match names no field at all: the passage answered the query
 * without sharing its wording, so claiming a field carried the terms would
 * assert an overlap that does not exist. For a lexical or hybrid match a ranked
 * passage always matched somewhere, and a single field's tokens are a subset of
 * the stream that was scored.
 * @param queryTerms - the distinct terms the lexical route scored.
 * @param passage - the passage's two text fields, when it has a comment.
 * @param matchKind - why the passage was returned.
 * @returns the matched field names, or `undefined` when none apply.
 */
function matchedFieldsOf(queryTerms, passage, matchKind) {
    if (matchKind === 'semantic')
        return undefined;
    if (passage.comment === undefined)
        return undefined;
    const fields = [];
    if (carriesQueryTerm(queryTerms, passage.text))
        fields.push('text');
    if (carriesQueryTerm(queryTerms, passage.comment))
        fields.push('comment');
    return fields.length === 0 ? undefined : fields;
}
/** Whether any query term appears in a field's own tokens. */
function carriesQueryTerm(queryTerms, text) {
    return tokenize(text).some((term) => queryTerms.has(term));
}
//# sourceMappingURL=retrieve.js.map