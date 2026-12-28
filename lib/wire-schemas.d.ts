import type * as Contract from './contract.js';
/**
 * The wire boundary's single source: every zod schema the `zotero` namespace
 * validates with, and the one shared invocation list both halves register.
 * `ZOTERO_COMMON_INVOCATIONS` names lazy schemas through
 * `strictCodec()`; the host manifest and browser face consume that list directly. Neither half
 * imports the other's module or builds its own descriptor list, so the two
 * sides cannot disagree about a boundary.
 *
 * Client-safe: its imports are `zod`, the contract's own types, type-only
 * domain unions from `types.ts` (erased at build), and the runtime constants
 * module (values and type-only imports only), all of which
 * `scripts/client-graph-authority.mjs` allowlists. The sort enum derives from
 * `src/constants.ts`, the export enums derive from the sibling arrays there,
 * and the updatable-field set is pinned to it by
 * `tests/unit/wire-schemas.spec.ts`. The parity specs read both arms and keep
 * a hand-written refusal table per schema.
 */
import { z } from 'zod';
import type { InvocationDescriptor } from '@deepseek-ai/dsh-typert-protocol';
/** Return the host Typert remote service method name for a wire method. */
export declare const remoteImplementationOf: (method: string) => string;
export declare const zoteroLibrarySortSchema: z.ZodLazy<z.ZodEnum<{
    creator: "creator";
    date: "date";
    dateAdded: "dateAdded";
    dateModified: "dateModified";
    title: "title";
}>>;
/** Wire schema: one status view (strict; absent optional facts stay absent). */
export declare const zoteroStatusSchema: z.ZodLazy<z.ZodReadonly<z.ZodObject<{
    providerId: z.ZodString;
    sourceProjection: z.ZodDiscriminatedUnion<[z.ZodObject<{
        state: z.ZodLiteral<"not-composed">;
    }, z.core.$strict>, z.ZodObject<{
        state: z.ZodLiteral<"pending">;
    }, z.core.$strict>, z.ZodObject<{
        state: z.ZodLiteral<"ready">;
    }, z.core.$strict>, z.ZodObject<{
        state: z.ZodLiteral<"failed">;
        code: z.ZodLiteral<"ZOTERO_SOURCE_PROJECTION_FAILED">;
    }, z.core.$strict>], "state">;
    endpoint: z.ZodOptional<z.ZodString>;
    connected: z.ZodBoolean;
    apiVersion: z.ZodOptional<z.ZodString>;
    serverId: z.ZodOptional<z.ZodString>;
    schemaVersion: z.ZodOptional<z.ZodString>;
    zoteroVersion: z.ZodOptional<z.ZodString>;
    write: z.ZodOptional<z.ZodObject<{
        enabled: z.ZodBoolean;
        authorized: z.ZodBoolean;
    }, z.core.$strict>>;
    userWriteEnabled: z.ZodOptional<z.ZodBoolean>;
    transport: z.ZodOptional<z.ZodObject<{
        state: z.ZodLiteral<"failed">;
        code: z.ZodLiteral<"ZOTERO_TRANSPORT_FAILED">;
    }, z.core.$strict>>;
    writeSurface: z.ZodOptional<z.ZodObject<{
        state: z.ZodLiteral<"degraded">;
        code: z.ZodLiteral<"ZOTERO_WRITE_SURFACE_FAILED">;
    }, z.core.$strict>>;
    diagnosis: z.ZodOptional<z.ZodString>;
}, z.core.$strict>>>;
/** Wire schema: openProtocol parameter (a string starting with zotero://). */
export declare const zoteroProtocolUrlSchema: z.ZodLazy<z.ZodString>;
export declare const zoteroSourcePageRequestSchema: z.ZodLazy<z.ZodObject<{
    sessionId: z.ZodString;
    target: z.ZodLazy<z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"sources">;
        filter: z.ZodEnum<{
            all: "all";
            evidence: "evidence";
            exported: "exported";
            issues: "issues";
            pdf: "pdf";
            retrieved: "retrieved";
        }>;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"source">;
        key: z.ZodString;
        rows: z.ZodEnum<{
            evidence: "evidence";
            exports: "exports";
            fulltext: "fulltext";
            searches: "searches";
        }>;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"session">;
        rows: z.ZodLiteral<"exports">;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"research-list">;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"research-history">;
        id: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"research">;
        id: z.ZodString;
        revision: z.ZodCustomStringFormat<"sha256_hex">;
        rowIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    }, z.core.$strict>], "kind">>;
    researchScope: z.ZodOptional<z.ZodEnum<{
        profile: "profile";
        session: "session";
        workspace: "workspace";
    }>>;
    currentServerId: z.ZodOptional<z.ZodString>;
    limit: z.ZodOptional<z.ZodNumber>;
    offset: z.ZodOptional<z.ZodNumber>;
    revision: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>>;
export declare const zoteroSourcePageResultSchema: z.ZodLazy<z.ZodObject<{
    sessionId: z.ZodString;
    target: z.ZodLazy<z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"sources">;
        filter: z.ZodEnum<{
            all: "all";
            evidence: "evidence";
            exported: "exported";
            issues: "issues";
            pdf: "pdf";
            retrieved: "retrieved";
        }>;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"source">;
        key: z.ZodString;
        rows: z.ZodEnum<{
            evidence: "evidence";
            exports: "exports";
            fulltext: "fulltext";
            searches: "searches";
        }>;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"session">;
        rows: z.ZodLiteral<"exports">;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"research-list">;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"research-history">;
        id: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"research">;
        id: z.ZodString;
        revision: z.ZodCustomStringFormat<"sha256_hex">;
        rowIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
    }, z.core.$strict>], "kind">>;
    revision: z.ZodNumber;
    offset: z.ZodNumber;
    limit: z.ZodNumber;
    total: z.ZodNumber;
    workspace: z.ZodLazy<z.ZodObject<{
        research: z.ZodOptional<z.ZodArray<z.ZodObject<{
            id: z.ZodString;
            kind: z.ZodEnum<{
                AuditReport: "AuditReport";
                ClaimEvidenceMap: "ClaimEvidenceMap";
                CriticalAppraisal: "CriticalAppraisal";
                EvidenceSet: "EvidenceSet";
                ExtractionTable: "ExtractionTable";
                LiteratureSet: "LiteratureSet";
                ManuscriptDraft: "ManuscriptDraft";
                MethodProtocol: "MethodProtocol";
                ResearchGapMap: "ResearchGapMap";
                ResearchQuestion: "ResearchQuestion";
                SearchManifest: "SearchManifest";
            }>;
            stage: z.ZodString;
            status: z.ZodUnion<readonly [z.ZodEnum<{
                active: "active";
                blocked: "blocked";
                complete: "complete";
                partial: "partial";
                skipped: "skipped";
                "waiting-user": "waiting-user";
            }>, z.ZodEnum<{
                conflict: "conflict";
                "needs-review": "needs-review";
            }>]>;
            heads: z.ZodArray<z.ZodCustomStringFormat<"sha256_hex">>;
            rowCount: z.ZodNumber;
            scope: z.ZodOptional<z.ZodEnum<{
                profile: "profile";
                session: "session";
                workspace: "workspace";
            }>>;
            originSessionId: z.ZodOptional<z.ZodString>;
            headOrigins: z.ZodOptional<z.ZodArray<z.ZodObject<{
                revision: z.ZodCustomStringFormat<"sha256_hex">;
                origin: z.ZodObject<{
                    sessionId: z.ZodString;
                    callId: z.ZodOptional<z.ZodString>;
                    event: z.ZodOptional<z.ZodObject<{
                        sessionId: z.ZodString;
                        callId: z.ZodString;
                        seq: z.ZodNumber;
                        callSeq: z.ZodOptional<z.ZodNumber>;
                        formatVersion: z.ZodNumber;
                        settledAt: z.ZodNumber;
                    }, z.core.$strict>>;
                    legacy: z.ZodOptional<z.ZodLiteral<true>>;
                }, z.core.$strict>;
            }, z.core.$strict>>>;
        }, z.core.$strict>>>;
        researchTotal: z.ZodOptional<z.ZodNumber>;
        researchHistory: z.ZodOptional<z.ZodArray<z.ZodObject<{
            revision: z.ZodCustomStringFormat<"sha256_hex">;
            parents: z.ZodArray<z.ZodCustomStringFormat<"sha256_hex">>;
            status: z.ZodEnum<{
                active: "active";
                blocked: "blocked";
                complete: "complete";
                partial: "partial";
                skipped: "skipped";
                "waiting-user": "waiting-user";
            }>;
            gaps: z.ZodArray<z.ZodString>;
            seq: z.ZodNumber;
            origin: z.ZodOptional<z.ZodObject<{
                sessionId: z.ZodString;
                callId: z.ZodOptional<z.ZodString>;
                event: z.ZodOptional<z.ZodObject<{
                    sessionId: z.ZodString;
                    callId: z.ZodString;
                    seq: z.ZodNumber;
                    callSeq: z.ZodOptional<z.ZodNumber>;
                    formatVersion: z.ZodNumber;
                    settledAt: z.ZodNumber;
                }, z.core.$strict>>;
                legacy: z.ZodOptional<z.ZodLiteral<true>>;
            }, z.core.$strict>>;
        }, z.core.$strict>>>;
        researchHeader: z.ZodOptional<z.ZodObject<{
            artifactId: z.ZodString;
            kind: z.ZodEnum<{
                AuditReport: "AuditReport";
                ClaimEvidenceMap: "ClaimEvidenceMap";
                CriticalAppraisal: "CriticalAppraisal";
                EvidenceSet: "EvidenceSet";
                ExtractionTable: "ExtractionTable";
                LiteratureSet: "LiteratureSet";
                ManuscriptDraft: "ManuscriptDraft";
                MethodProtocol: "MethodProtocol";
                ResearchGapMap: "ResearchGapMap";
                ResearchQuestion: "ResearchQuestion";
                SearchManifest: "SearchManifest";
            }>;
            parents: z.ZodArray<z.ZodCustomStringFormat<"sha256_hex">>;
            inputs: z.ZodArray<z.ZodObject<{
                artifactId: z.ZodString;
                revision: z.ZodCustomStringFormat<"sha256_hex">;
                rowIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
            }, z.core.$strict>>;
            stage: z.ZodString;
            status: z.ZodEnum<{
                active: "active";
                blocked: "blocked";
                complete: "complete";
                partial: "partial";
                skipped: "skipped";
                "waiting-user": "waiting-user";
            }>;
            gaps: z.ZodArray<z.ZodString>;
            workflowPlan: z.ZodOptional<z.ZodArray<z.ZodObject<{
                id: z.ZodString;
                sop: z.ZodString;
                requires: z.ZodArray<z.ZodString>;
                inputs: z.ZodOptional<z.ZodArray<z.ZodObject<{
                    stage: z.ZodString;
                    partial: z.ZodOptional<z.ZodBoolean>;
                    optional: z.ZodOptional<z.ZodBoolean>;
                }, z.core.$strict>>>;
                produces: z.ZodEnum<{
                    AuditReport: "AuditReport";
                    ClaimEvidenceMap: "ClaimEvidenceMap";
                    CriticalAppraisal: "CriticalAppraisal";
                    EvidenceSet: "EvidenceSet";
                    ExtractionTable: "ExtractionTable";
                    LiteratureSet: "LiteratureSet";
                    ManuscriptDraft: "ManuscriptDraft";
                    MethodProtocol: "MethodProtocol";
                    ResearchGapMap: "ResearchGapMap";
                    ResearchQuestion: "ResearchQuestion";
                    SearchManifest: "SearchManifest";
                }>;
                optional: z.ZodOptional<z.ZodBoolean>;
                gate: z.ZodOptional<z.ZodEnum<{
                    audit: "audit";
                    candidates: "candidates";
                    compare: "compare";
                    draft: "draft";
                    extraction: "extraction";
                    manifest: "manifest";
                    response: "response";
                    screen: "screen";
                    verification: "verification";
                }>>;
            }, z.core.$strict>>>;
            version: z.ZodLiteral<2>;
            revision: z.ZodCustomStringFormat<"sha256_hex">;
            origin: z.ZodOptional<z.ZodObject<{
                sessionId: z.ZodString;
                callId: z.ZodOptional<z.ZodString>;
                event: z.ZodOptional<z.ZodObject<{
                    sessionId: z.ZodString;
                    callId: z.ZodString;
                    seq: z.ZodNumber;
                    callSeq: z.ZodOptional<z.ZodNumber>;
                    formatVersion: z.ZodNumber;
                    settledAt: z.ZodNumber;
                }, z.core.$strict>>;
                legacy: z.ZodOptional<z.ZodLiteral<true>>;
            }, z.core.$strict>>;
        }, z.core.$strict>>;
        researchRows: z.ZodOptional<z.ZodArray<z.ZodObject<{
            text: z.ZodOptional<z.ZodString>;
            fields: z.ZodRecord<z.ZodString, z.ZodUnion<readonly [z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean, z.ZodNull]>, z.ZodArray<z.ZodUnion<readonly [z.ZodString, z.ZodNumber, z.ZodBoolean, z.ZodNull]>>]>>;
            sources: z.ZodOptional<z.ZodArray<z.ZodObject<{
                sourceId: z.ZodString;
                quote: z.ZodOptional<z.ZodString>;
                relation: z.ZodOptional<z.ZodEnum<{
                    limits: "limits";
                    refutes: "refutes";
                    supports: "supports";
                    uncertain: "uncertain";
                }>>;
            }, z.core.$strict>>>;
            origin: z.ZodOptional<z.ZodEnum<{
                "agent-inference": "agent-inference";
                "author-interpretation": "author-interpretation";
                "author-report": "author-report";
                hypothesis: "hypothesis";
                import: "import";
                "system-observation": "system-observation";
                user: "user";
            }>>;
            rowId: z.ZodString;
            observations: z.ZodArray<z.ZodObject<{
                id: z.ZodString;
                callId: z.ZodString;
                originSessionId: z.ZodOptional<z.ZodString>;
                originTool: z.ZodOptional<z.ZodString>;
                event: z.ZodOptional<z.ZodObject<{
                    sessionId: z.ZodString;
                    callId: z.ZodString;
                    seq: z.ZodNumber;
                    callSeq: z.ZodOptional<z.ZodNumber>;
                    formatVersion: z.ZodNumber;
                    settledAt: z.ZodNumber;
                }, z.core.$strict>>;
                producerEvent: z.ZodOptional<z.ZodObject<{
                    sessionId: z.ZodString;
                    callId: z.ZodString;
                    seq: z.ZodNumber;
                    callSeq: z.ZodOptional<z.ZodNumber>;
                    formatVersion: z.ZodNumber;
                    settledAt: z.ZodNumber;
                }, z.core.$strict>>;
                title: z.ZodOptional<z.ZodString>;
                serverId: z.ZodOptional<z.ZodString>;
                ref: z.ZodString;
                identityStatus: z.ZodOptional<z.ZodString>;
                kind: z.ZodEnum<{
                    abstract: "abstract";
                    annotation: "annotation";
                    check: "check";
                    citation: "citation";
                    comment: "comment";
                    fulltext: "fulltext";
                    metadata: "metadata";
                    note: "note";
                }>;
                text: z.ZodOptional<z.ZodString>;
                locator: z.ZodOptional<z.ZodString>;
                attachmentRef: z.ZodOptional<z.ZodString>;
                position: z.ZodOptional<z.ZodObject<{
                    pageIndex: z.ZodNumber;
                    rects: z.ZodArray<z.ZodObject<{
                        x: z.ZodNumber;
                        y: z.ZodNumber;
                        width: z.ZodNumber;
                        height: z.ZodNumber;
                    }, z.core.$strict>>;
                }, z.core.$strict>>;
                fingerprint: z.ZodOptional<z.ZodString>;
                artifactId: z.ZodOptional<z.ZodString>;
                provider: z.ZodOptional<z.ZodString>;
                identifiers: z.ZodOptional<z.ZodArray<z.ZodString>>;
                retraction: z.ZodOptional<z.ZodEnum<{
                    reported: "reported";
                    unknown: "unknown";
                }>>;
                previewEnd: z.ZodOptional<z.ZodNumber>;
                targetRef: z.ZodOptional<z.ZodString>;
                direction: z.ZodOptional<z.ZodEnum<{
                    citations: "citations";
                    references: "references";
                    related: "related";
                }>>;
                observedAt: z.ZodOptional<z.ZodNumber>;
                pageLabel: z.ZodOptional<z.ZodString>;
                truncated: z.ZodOptional<z.ZodBoolean>;
                start: z.ZodOptional<z.ZodNumber>;
                end: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strict>>;
        }, z.core.$strict>>>;
        detailsDeferred: z.ZodOptional<z.ZodLiteral<true>>;
        detailsRevision: z.ZodOptional<z.ZodNumber>;
        sources: z.ZodArray<z.ZodLazy<z.ZodObject<{
            key: z.ZodString;
            ref: z.ZodString;
            serverIds: z.ZodArray<z.ZodString>;
            evidenceMatch: z.ZodEnum<{
                mismatch: "mismatch";
                unknown: "unknown";
                verified: "verified";
            }>;
            title: z.ZodOptional<z.ZodString>;
            creators: z.ZodOptional<z.ZodString>;
            year: z.ZodOptional<z.ZodNumber>;
            venue: z.ZodOptional<z.ZodString>;
            facts: z.ZodObject<{
                reportedEvidenceCount: z.ZodNumber;
            }, z.core.$strict>;
            operations: z.ZodLazy<z.ZodObject<{
                running: z.ZodNumber;
                failed: z.ZodNumber;
                stopped: z.ZodNumber;
            }, z.core.$strict>>;
            searches: z.ZodArray<z.ZodLazy<z.ZodObject<{
                callId: z.ZodString;
                query: z.ZodOptional<z.ZodString>;
                mode: z.ZodEnum<{
                    everything: "everything";
                    metadata: "metadata";
                }>;
                itemLevel: z.ZodEnum<{
                    all: "all";
                    top: "top";
                }>;
                scope: z.ZodLazy<z.ZodUnion<readonly [z.ZodObject<{
                    kind: z.ZodLiteral<"library">;
                    library: z.ZodOptional<z.ZodLazy<z.ZodUnion<readonly [z.ZodObject<{
                        type: z.ZodLiteral<"user">;
                        id: z.ZodLiteral<0>;
                    }, z.core.$strict>, z.ZodObject<{
                        type: z.ZodLiteral<"group">;
                        id: z.ZodNumber;
                    }, z.core.$strict>]>>>;
                }, z.core.$strict>, z.ZodObject<{
                    kind: z.ZodLiteral<"publications">;
                    library: z.ZodOptional<z.ZodLazy<z.ZodUnion<readonly [z.ZodObject<{
                        type: z.ZodLiteral<"user">;
                        id: z.ZodLiteral<0>;
                    }, z.core.$strict>, z.ZodObject<{
                        type: z.ZodLiteral<"group">;
                        id: z.ZodNumber;
                    }, z.core.$strict>]>>>;
                }, z.core.$strict>, z.ZodObject<{
                    kind: z.ZodLiteral<"collection">;
                    ref: z.ZodOptional<z.ZodString>;
                    name: z.ZodOptional<z.ZodString>;
                }, z.core.$strict>, z.ZodObject<{
                    kind: z.ZodLiteral<"savedSearch">;
                    ref: z.ZodOptional<z.ZodString>;
                    name: z.ZodOptional<z.ZodString>;
                }, z.core.$strict>]>>;
                library: z.ZodOptional<z.ZodLazy<z.ZodUnion<readonly [z.ZodObject<{
                    type: z.ZodLiteral<"user">;
                    id: z.ZodLiteral<0>;
                }, z.core.$strict>, z.ZodObject<{
                    type: z.ZodLiteral<"group">;
                    id: z.ZodNumber;
                }, z.core.$strict>]>>>;
                itemTypes: z.ZodArray<z.ZodString>;
                tags: z.ZodArray<z.ZodString>;
                tagMatch: z.ZodOptional<z.ZodEnum<{
                    all: "all";
                    any: "any";
                }>>;
                excludeTags: z.ZodArray<z.ZodString>;
                returned: z.ZodNumber;
                total: z.ZodOptional<z.ZodNumber>;
                noteMatches: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strict>>>;
            searchesTotal: z.ZodNumber;
            evidence: z.ZodArray<z.ZodLazy<z.ZodObject<{
                source: z.ZodString;
                sourceRef: z.ZodString;
                text: z.ZodString;
                previewTruncated: z.ZodBoolean;
                commentPreview: z.ZodOptional<z.ZodString>;
                commentPreviewTruncated: z.ZodOptional<z.ZodBoolean>;
                noteVersion: z.ZodOptional<z.ZodNumber>;
                textFormat: z.ZodOptional<z.ZodEnum<{
                    markdown: "markdown";
                    text: "text";
                }>>;
                artifact: z.ZodOptional<z.ZodLazy<z.ZodObject<{
                    parser: z.ZodLiteral<"mineru">;
                    mode: z.ZodEnum<{
                        free: "free";
                        pro: "pro";
                    }>;
                    artifactId: z.ZodString;
                    fingerprint: z.ZodString;
                    sourceId: z.ZodString;
                    generation: z.ZodString;
                }, z.core.$strict>>>;
                start: z.ZodOptional<z.ZodNumber>;
                end: z.ZodOptional<z.ZodNumber>;
                pageLabel: z.ZodOptional<z.ZodString>;
                position: z.ZodOptional<z.ZodObject<{
                    pageIndex: z.ZodNumber;
                    rects: z.ZodArray<z.ZodObject<{
                        x: z.ZodNumber;
                        y: z.ZodNumber;
                        width: z.ZodNumber;
                        height: z.ZodNumber;
                    }, z.core.$strict>>;
                }, z.core.$strict>>;
                attachmentRef: z.ZodOptional<z.ZodString>;
                matchKind: z.ZodOptional<z.ZodEnum<{
                    hybrid: "hybrid";
                    lexical: "lexical";
                    semantic: "semantic";
                }>>;
                matchedFields: z.ZodOptional<z.ZodArray<z.ZodEnum<{
                    comment: "comment";
                    text: "text";
                }>>>;
                callIds: z.ZodArray<z.ZodString>;
            }, z.core.$strict>>>;
            evidenceTotal: z.ZodNumber;
            fulltextReads: z.ZodArray<z.ZodLazy<z.ZodObject<{
                sourceKind: z.ZodEnum<{
                    attachment: "attachment";
                    url: "url";
                }>;
                sourceLabel: z.ZodString;
                item: z.ZodOptional<z.ZodObject<{
                    ref: z.ZodString;
                    title: z.ZodString;
                    creatorSummary: z.ZodString;
                    year: z.ZodOptional<z.ZodNumber>;
                    venue: z.ZodOptional<z.ZodString>;
                }, z.core.$strict>>;
                attachmentContentType: z.ZodOptional<z.ZodString>;
                textFormat: z.ZodEnum<{
                    markdown: "markdown";
                    text: "text";
                }>;
                artifact: z.ZodOptional<z.ZodLazy<z.ZodObject<{
                    parser: z.ZodLiteral<"mineru">;
                    mode: z.ZodEnum<{
                        free: "free";
                        pro: "pro";
                    }>;
                    artifactId: z.ZodString;
                    fingerprint: z.ZodString;
                    sourceId: z.ZodString;
                    generation: z.ZodString;
                }, z.core.$strict>>>;
                coverage: z.ZodOptional<z.ZodLazy<z.ZodObject<{
                    indexedPages: z.ZodOptional<z.ZodNumber>;
                    totalPages: z.ZodOptional<z.ZodNumber>;
                    indexedChars: z.ZodOptional<z.ZodNumber>;
                    totalChars: z.ZodOptional<z.ZodNumber>;
                    complete: z.ZodBoolean;
                }, z.core.$strict>>>;
                totalChars: z.ZodNumber;
                inputTruncated: z.ZodBoolean;
                consistency: z.ZodOptional<z.ZodLiteral<"snapshot">>;
                start: z.ZodNumber;
                end: z.ZodNumber;
                isTruncated: z.ZodBoolean;
                spillAvailable: z.ZodBoolean;
                attachmentRef: z.ZodOptional<z.ZodString>;
                callIds: z.ZodArray<z.ZodString>;
            }, z.core.$strict>>>;
            fulltextReadsTotal: z.ZodNumber;
            bestAttachment: z.ZodOptional<z.ZodLazy<z.ZodObject<{
                ref: z.ZodOptional<z.ZodString>;
                contentType: z.ZodOptional<z.ZodString>;
            }, z.core.$strict>>>;
            readAttachment: z.ZodOptional<z.ZodLazy<z.ZodObject<{
                ref: z.ZodOptional<z.ZodString>;
                contentType: z.ZodOptional<z.ZodString>;
            }, z.core.$strict>>>;
            attachment: z.ZodOptional<z.ZodLazy<z.ZodObject<{
                ref: z.ZodOptional<z.ZodString>;
                kind: z.ZodEnum<{
                    file: "file";
                    url: "url";
                }>;
                contentType: z.ZodString;
                title: z.ZodString;
                location: z.ZodString;
            }, z.core.$strict>>>;
            retrievalFacts: z.ZodOptional<z.ZodLazy<z.ZodObject<{
                attachmentRef: z.ZodOptional<z.ZodString>;
                attachmentContentType: z.ZodOptional<z.ZodString>;
                coverage: z.ZodOptional<z.ZodLazy<z.ZodObject<{
                    indexedPages: z.ZodOptional<z.ZodNumber>;
                    totalPages: z.ZodOptional<z.ZodNumber>;
                    indexedChars: z.ZodOptional<z.ZodNumber>;
                    totalChars: z.ZodOptional<z.ZodNumber>;
                    complete: z.ZodBoolean;
                }, z.core.$strict>>>;
                truncated: z.ZodBoolean;
                sourceAvailability: z.ZodRecord<z.ZodString, z.ZodLazy<z.ZodObject<{
                    requested: z.ZodBoolean;
                    returnedPassages: z.ZodNumber;
                    unavailable: z.ZodBoolean;
                }, z.core.$strict>>>;
            }, z.core.$strict>>>;
            retrievalSummary: z.ZodOptional<z.ZodLazy<z.ZodObject<{
                runCount: z.ZodNumber;
                truncated: z.ZodBoolean;
            }, z.core.$strict>>>;
            exports: z.ZodArray<z.ZodLazy<z.ZodObject<{
                resultFile: z.ZodOptional<z.ZodObject<{
                    seq: z.ZodNumber;
                    index: z.ZodNumber;
                }, z.core.$strict>>;
                callId: z.ZodString;
                format: z.ZodString;
                style: z.ZodOptional<z.ZodString>;
                locale: z.ZodOptional<z.ZodString>;
                refs: z.ZodArray<z.ZodString>;
                refsOmitted: z.ZodNumber;
                settledAt: z.ZodOptional<z.ZodNumber>;
                items: z.ZodOptional<z.ZodArray<z.ZodLazy<z.ZodUnion<readonly [z.ZodObject<{
                    ref: z.ZodString;
                    exportKey: z.ZodOptional<z.ZodString>;
                    citationKey: z.ZodOptional<z.ZodString>;
                    citationKeySource: z.ZodOptional<z.ZodEnum<{
                        extra: "extra";
                        native: "native";
                    }>>;
                    citationKeyConflict: z.ZodOptional<z.ZodObject<{
                        native: z.ZodString;
                        extra: z.ZodString;
                    }, z.core.$strict>>;
                    title: z.ZodOptional<z.ZodString>;
                    entryIndex: z.ZodOptional<z.ZodNumber>;
                }, z.core.$strict>, z.ZodObject<{
                    ref: z.ZodString;
                    exportKey: z.ZodOptional<z.ZodString>;
                    citationKey: z.ZodOptional<z.ZodString>;
                    citationKeySource: z.ZodOptional<z.ZodEnum<{
                        extra: "extra";
                        native: "native";
                    }>>;
                    citationKeyConflict: z.ZodOptional<z.ZodObject<{
                        native: z.ZodString;
                        extra: z.ZodString;
                    }, z.core.$strict>>;
                    title: z.ZodOptional<z.ZodString>;
                    entryIndex: z.ZodOptional<z.ZodNumber>;
                    start: z.ZodNumber;
                    end: z.ZodNumber;
                }, z.core.$strict>]>>>>;
                text: z.ZodString;
            }, z.core.$strict>>>;
            exportsTotal: z.ZodNumber;
            firstSeenAt: z.ZodNumber;
            lastTouchedAt: z.ZodNumber;
        }, z.core.$strict>>>;
        sourceTotal: z.ZodNumber;
        exports: z.ZodArray<z.ZodLazy<z.ZodObject<{
            resultFile: z.ZodOptional<z.ZodObject<{
                seq: z.ZodNumber;
                index: z.ZodNumber;
            }, z.core.$strict>>;
            callId: z.ZodString;
            format: z.ZodString;
            style: z.ZodOptional<z.ZodString>;
            locale: z.ZodOptional<z.ZodString>;
            refs: z.ZodArray<z.ZodString>;
            refsOmitted: z.ZodNumber;
            settledAt: z.ZodOptional<z.ZodNumber>;
            items: z.ZodOptional<z.ZodArray<z.ZodLazy<z.ZodUnion<readonly [z.ZodObject<{
                ref: z.ZodString;
                exportKey: z.ZodOptional<z.ZodString>;
                citationKey: z.ZodOptional<z.ZodString>;
                citationKeySource: z.ZodOptional<z.ZodEnum<{
                    extra: "extra";
                    native: "native";
                }>>;
                citationKeyConflict: z.ZodOptional<z.ZodObject<{
                    native: z.ZodString;
                    extra: z.ZodString;
                }, z.core.$strict>>;
                title: z.ZodOptional<z.ZodString>;
                entryIndex: z.ZodOptional<z.ZodNumber>;
            }, z.core.$strict>, z.ZodObject<{
                ref: z.ZodString;
                exportKey: z.ZodOptional<z.ZodString>;
                citationKey: z.ZodOptional<z.ZodString>;
                citationKeySource: z.ZodOptional<z.ZodEnum<{
                    extra: "extra";
                    native: "native";
                }>>;
                citationKeyConflict: z.ZodOptional<z.ZodObject<{
                    native: z.ZodString;
                    extra: z.ZodString;
                }, z.core.$strict>>;
                title: z.ZodOptional<z.ZodString>;
                entryIndex: z.ZodOptional<z.ZodNumber>;
                start: z.ZodNumber;
                end: z.ZodNumber;
            }, z.core.$strict>]>>>>;
            text: z.ZodString;
        }, z.core.$strict>>>;
        exportTotal: z.ZodNumber;
        exportOperations: z.ZodLazy<z.ZodObject<{
            running: z.ZodNumber;
            failed: z.ZodNumber;
            stopped: z.ZodNumber;
        }, z.core.$strict>>;
        searchOperations: z.ZodLazy<z.ZodObject<{
            running: z.ZodNumber;
            failed: z.ZodNumber;
            stopped: z.ZodNumber;
        }, z.core.$strict>>;
        omittedRows: z.ZodNumber;
        filterCounts: z.ZodObject<{
            all: z.ZodNumber;
            pdf: z.ZodNumber;
            retrieved: z.ZodNumber;
            evidence: z.ZodNumber;
            exported: z.ZodNumber;
            issues: z.ZodNumber;
        }, z.core.$strict>;
        evidencePassageTotal: z.ZodNumber;
        exportedRefCount: z.ZodNumber;
    }, z.core.$strict>>;
}, z.core.$strict>>;
export declare const zoteroLocatePassageRequestSchema: z.ZodLazy<z.ZodObject<{
    sessionId: z.ZodString;
    scope: z.ZodEnum<{
        library: "library";
        session: "session";
    }>;
    text: z.ZodString;
    limit: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>>;
export declare const zoteroLocatePassageResultSchema: z.ZodLazy<z.ZodObject<{
    candidates: z.ZodArray<z.ZodLazy<z.ZodDiscriminatedUnion<[z.ZodObject<{
        ref: z.ZodString;
        sourceRef: z.ZodString;
        title: z.ZodOptional<z.ZodString>;
        text: z.ZodString;
        previewTruncated: z.ZodBoolean;
        matchKind: z.ZodOptional<z.ZodEnum<{
            hybrid: "hybrid";
            lexical: "lexical";
            semantic: "semantic";
        }>>;
        source: z.ZodLiteral<"annotation">;
        attachmentRef: z.ZodOptional<z.ZodString>;
        matchedField: z.ZodEnum<{
            comment: "comment";
            text: "text";
        }>;
        pageLabel: z.ZodOptional<z.ZodString>;
        position: z.ZodOptional<z.ZodObject<{
            pageIndex: z.ZodNumber;
            rects: z.ZodArray<z.ZodLazy<z.ZodReadonly<z.ZodObject<{
                x: z.ZodNumber;
                y: z.ZodNumber;
                width: z.ZodNumber;
                height: z.ZodNumber;
            }, z.core.$strict>>>>;
        }, z.core.$strict>>;
    }, z.core.$strict>, z.ZodObject<{
        start: z.ZodOptional<z.ZodNumber>;
        end: z.ZodOptional<z.ZodNumber>;
        ref: z.ZodString;
        sourceRef: z.ZodString;
        title: z.ZodOptional<z.ZodString>;
        text: z.ZodString;
        previewTruncated: z.ZodBoolean;
        matchKind: z.ZodOptional<z.ZodEnum<{
            hybrid: "hybrid";
            lexical: "lexical";
            semantic: "semantic";
        }>>;
        source: z.ZodLiteral<"note">;
        noteVersion: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>, z.ZodObject<{
        start: z.ZodOptional<z.ZodNumber>;
        end: z.ZodOptional<z.ZodNumber>;
        ref: z.ZodString;
        sourceRef: z.ZodString;
        title: z.ZodOptional<z.ZodString>;
        text: z.ZodString;
        previewTruncated: z.ZodBoolean;
        matchKind: z.ZodOptional<z.ZodEnum<{
            hybrid: "hybrid";
            lexical: "lexical";
            semantic: "semantic";
        }>>;
        source: z.ZodLiteral<"fulltext">;
        attachmentRef: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>, z.ZodObject<{
        ref: z.ZodString;
        sourceRef: z.ZodString;
        title: z.ZodOptional<z.ZodString>;
        text: z.ZodString;
        previewTruncated: z.ZodBoolean;
        matchKind: z.ZodOptional<z.ZodEnum<{
            hybrid: "hybrid";
            lexical: "lexical";
            semantic: "semantic";
        }>>;
        source: z.ZodLiteral<"abstract">;
    }, z.core.$strict>, z.ZodObject<{
        ref: z.ZodString;
        sourceRef: z.ZodString;
        title: z.ZodOptional<z.ZodString>;
        text: z.ZodString;
        previewTruncated: z.ZodBoolean;
        matchKind: z.ZodOptional<z.ZodEnum<{
            hybrid: "hybrid";
            lexical: "lexical";
            semantic: "semantic";
        }>>;
        source: z.ZodLiteral<"parsed">;
        attachmentRef: z.ZodOptional<z.ZodString>;
        artifactId: z.ZodString;
        fingerprint: z.ZodString;
        start: z.ZodNumber;
        end: z.ZodNumber;
    }, z.core.$strict>], "source">>>;
}, z.core.$strict>>;
/** Wire schema: one supported local library (canonical personal or a group). */
export declare const zoteroLibrarySchema: z.ZodLazy<z.ZodUnion<readonly [z.ZodLazy<z.ZodReadonly<z.ZodObject<{
    type: z.ZodLiteral<"user">;
    id: z.ZodLiteral<0>;
}, z.core.$strict>>>, z.ZodReadonly<z.ZodObject<{
    type: z.ZodLiteral<"group">;
    id: z.ZodNumber;
}, z.core.$strict>>]>>;
/**
 * The library panel's item-list filters: one schema for the wire request and
 * the panel's stored state, so the two cannot drift (a tag spelling the wire
 * refuses must not survive in localStorage either).
 */
export declare const zoteroLibraryFiltersSchema: z.ZodLazy<z.ZodObject<{
    itemTypes: z.ZodOptional<z.ZodReadonly<z.ZodArray<z.ZodString>>>;
    tags: z.ZodOptional<z.ZodReadonly<z.ZodArray<z.ZodString>>>;
    tagMatch: z.ZodOptional<z.ZodEnum<{
        all: "all";
        any: "any";
    }>>;
    yearFrom: z.ZodOptional<z.ZodNumber>;
    yearTo: z.ZodOptional<z.ZodNumber>;
    hasAttachment: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>>;
export declare const researchOriginRequestSchema: z.ZodLazy<z.ZodObject<{
    sessionId: z.ZodString;
    scope: z.ZodEnum<{
        profile: "profile";
        session: "session";
        workspace: "workspace";
    }>;
    artifactId: z.ZodString;
    revision: z.ZodCustomStringFormat<"sha256_hex">;
    rowId: z.ZodOptional<z.ZodString>;
    sourceId: z.ZodOptional<z.ZodString>;
    kind: z.ZodEnum<{
        producer: "producer";
        session: "session";
        settlement: "settlement";
    }>;
    offset: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>>;
/** Wire schema: search request (one item-list page over one scope). */
export declare const zoteroLibrarySearchRequestSchema: z.ZodLazy<z.ZodReadonly<z.ZodObject<{
    itemTypes: z.ZodOptional<z.ZodReadonly<z.ZodArray<z.ZodString>>>;
    tags: z.ZodOptional<z.ZodReadonly<z.ZodArray<z.ZodString>>>;
    tagMatch: z.ZodOptional<z.ZodEnum<{
        all: "all";
        any: "any";
    }>>;
    yearFrom: z.ZodOptional<z.ZodNumber>;
    yearTo: z.ZodOptional<z.ZodNumber>;
    hasAttachment: z.ZodOptional<z.ZodBoolean>;
    scope: z.ZodLazy<z.ZodDiscriminatedUnion<[z.ZodReadonly<z.ZodObject<{
        kind: z.ZodLiteral<"library">;
    }, z.core.$strict>>, z.ZodReadonly<z.ZodObject<{
        kind: z.ZodLiteral<"publications">;
    }, z.core.$strict>>, z.ZodReadonly<z.ZodObject<{
        kind: z.ZodLiteral<"collection">;
        refOrName: z.ZodString;
    }, z.core.$strict>>, z.ZodReadonly<z.ZodObject<{
        kind: z.ZodLiteral<"savedSearch">;
        refOrName: z.ZodString;
    }, z.core.$strict>>, z.ZodReadonly<z.ZodObject<{
        kind: z.ZodLiteral<"trash">;
    }, z.core.$strict>>], "kind">>;
    library: z.ZodOptional<z.ZodLazy<z.ZodUnion<readonly [z.ZodLazy<z.ZodReadonly<z.ZodObject<{
        type: z.ZodLiteral<"user">;
        id: z.ZodLiteral<0>;
    }, z.core.$strict>>>, z.ZodReadonly<z.ZodObject<{
        type: z.ZodLiteral<"group">;
        id: z.ZodNumber;
    }, z.core.$strict>>]>>>;
    q: z.ZodOptional<z.ZodString>;
    sort: z.ZodLazy<z.ZodEnum<{
        creator: "creator";
        date: "date";
        dateAdded: "dateAdded";
        dateModified: "dateModified";
        title: "title";
    }>>;
    direction: z.ZodEnum<{
        asc: "asc";
        desc: "desc";
    }>;
    offset: z.ZodNumber;
    limit: z.ZodNumber;
    itemLevel: z.ZodOptional<z.ZodEnum<{
        all: "all";
        top: "top";
    }>>;
    cacheGeneration: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>>>;
export declare const zoteroLibraryExportFormatSchema: z.ZodLazy<z.ZodEnum<{
    biblatex: "biblatex";
    bibliography: "bibliography";
    bibtex: "bibtex";
    citation: "citation";
    csljson: "csljson";
    csv: "csv";
    ris: "ris";
}>>;
export declare const zoteroLibraryItemizedExportFormatSchema: z.ZodLazy<z.ZodEnum<{
    biblatex: "biblatex";
    bibtex: "bibtex";
    csljson: "csljson";
    ris: "ris";
}>>;
/**
 * Wire schema: library export request. The live maxExportRefs policy belongs
 * to the host service; transport batches are an independent domain concern.
 */
export declare const zoteroLibraryExportRequestSchema: z.ZodLazy<z.ZodReadonly<z.ZodObject<{
    refs: z.ZodReadonly<z.ZodArray<z.ZodString>>;
    format: z.ZodLazy<z.ZodEnum<{
        biblatex: "biblatex";
        bibliography: "bibliography";
        bibtex: "bibtex";
        citation: "citation";
        csljson: "csljson";
        csv: "csv";
        ris: "ris";
    }>>;
    style: z.ZodOptional<z.ZodString>;
    locale: z.ZodOptional<z.ZodString>;
}, z.core.$strict>>>;
export declare const ZOTERO_STATUS_RESULT_CODEC: import("@deepseek-ai/dsh-typert-protocol").TypertRemoteValue<unknown> & {
    readonly mode: 'strict';
    readonly typeSymbol: string;
    readonly decode?: ((value: unknown) => unknown) | undefined;
    readonly encode?: ((value: unknown, writeBytes: (bytes: Uint8Array, path: readonly (string | number)[]) => null) => unknown) | undefined;
} & {
    create: () => z.ZodType;
};
export declare const zoteroJournalMetricsRequestSchema: z.ZodLazy<z.ZodObject<{
    publicationName: z.ZodString;
    priority: z.ZodEnum<{
        detail: "detail";
        list: "list";
    }>;
}, z.core.$strict>>;
export declare const zoteroJournalMetricsReadySchema: z.ZodLazy<z.ZodObject<{
    status: z.ZodLiteral<"ready">;
    fetchedAt: z.ZodNumber;
    official: z.ZodReadonly<z.ZodArray<z.ZodObject<{
        field: z.ZodString;
        value: z.ZodString;
    }, z.core.$strict>>>;
    custom: z.ZodReadonly<z.ZodArray<z.ZodObject<{
        id: z.ZodString;
        label: z.ZodString;
        value: z.ZodString;
    }, z.core.$strict>>>;
}, z.core.$strict>>;
export declare const zoteroReadUrlPdfRequestSchema: z.ZodLazy<z.ZodObject<{
    ref: z.ZodString;
}, z.core.$strict>>;
export declare const zoteroReleaseUrlPdfSchema: z.ZodLazy<z.ZodObject<{
    lease: z.ZodUUID;
}, z.core.$strict>>;
export declare const zoteroSemanticModelStatusRequestSchema: z.ZodLazy<z.ZodObject<{
    model: z.ZodOptional<z.ZodLazy<z.ZodEnum<{
        [x: string]: string;
    }>>>;
    modelDir: z.ZodOptional<z.ZodLazy<z.ZodString>>;
}, z.core.$strict>>;
export declare const zoteroSemanticModelDownloadRequestSchema: z.ZodLazy<z.ZodObject<{
    model: z.ZodOptional<z.ZodLazy<z.ZodEnum<{
        [x: string]: string;
    }>>>;
    source: z.ZodOptional<z.ZodLazy<z.ZodEnum<{
        [x: string]: string;
    }>>>;
    modelDir: z.ZodOptional<z.ZodLazy<z.ZodString>>;
    force: z.ZodOptional<z.ZodBoolean>;
}, z.core.$strict>>;
export declare const zoteroSemanticModelCancelRequestSchema: z.ZodLazy<z.ZodObject<{
    model: z.ZodOptional<z.ZodLazy<z.ZodEnum<{
        [x: string]: string;
    }>>>;
    modelDir: z.ZodOptional<z.ZodLazy<z.ZodString>>;
}, z.core.$strict>>;
export declare const zoteroSemanticModelDeleteRequestSchema: z.ZodLazy<z.ZodObject<{
    model: z.ZodOptional<z.ZodLazy<z.ZodEnum<{
        [x: string]: string;
    }>>>;
    modelDir: z.ZodOptional<z.ZodLazy<z.ZodString>>;
}, z.core.$strict>>;
export declare const zoteroSemanticModelVerifyRequestSchema: z.ZodLazy<z.ZodObject<{
    model: z.ZodOptional<z.ZodLazy<z.ZodEnum<{
        [x: string]: string;
    }>>>;
    modelDir: z.ZodOptional<z.ZodLazy<z.ZodString>>;
}, z.core.$strict>>;
export declare const zoteroParseTargetSchema: z.ZodLazy<z.ZodDiscriminatedUnion<[z.ZodObject<{
    kind: z.ZodLiteral<"attachment">;
    ref: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"url">;
    url: z.ZodURL;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"artifact">;
    artifactId: z.ZodPipe<z.ZodString, z.ZodTransform<Contract.ArtifactId, string>>;
}, z.core.$strict>], "kind">>;
export declare const zoteroStartDocumentParseRequestSchema: z.ZodLazy<z.ZodObject<{
    sessionId: z.ZodString;
    operationId: z.ZodUUID;
    target: z.ZodLazy<z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"attachment">;
        ref: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"url">;
        url: z.ZodURL;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"artifact">;
        artifactId: z.ZodPipe<z.ZodString, z.ZodTransform<Contract.ArtifactId, string>>;
    }, z.core.$strict>], "kind">>;
    action: z.ZodEnum<{
        parse: "parse";
        reparse: "reparse";
        retry: "retry";
    }>;
}, z.core.$strict>>;
export declare const zoteroParseReceiptSchema: z.ZodLazy<z.ZodObject<{
    operationId: z.ZodUUID;
    generation: z.ZodUUID;
    sourceId: z.ZodString;
    targetLabel: z.ZodString;
    mode: z.ZodEnum<{
        free: "free";
        pro: "pro";
    }>;
    cached: z.ZodBoolean;
    artifactId: z.ZodString;
    fingerprint: z.ZodString;
    format: z.ZodLiteral<"markdown">;
    characterCount: z.ZodNumber;
    preview: z.ZodString;
    pageCount: z.ZodOptional<z.ZodNumber>;
}, z.core.$strict>>;
export declare const zoteroStartDocumentParseResultSchema: z.ZodLazy<z.ZodObject<{
    operationId: z.ZodUUID;
    generation: z.ZodUUID;
    jobId: z.ZodString;
    status: z.ZodEnum<{
        completed: "completed";
        joined: "joined";
        started: "started";
    }>;
    receipt: z.ZodOptional<z.ZodLazy<z.ZodObject<{
        operationId: z.ZodUUID;
        generation: z.ZodUUID;
        sourceId: z.ZodString;
        targetLabel: z.ZodString;
        mode: z.ZodEnum<{
            free: "free";
            pro: "pro";
        }>;
        cached: z.ZodBoolean;
        artifactId: z.ZodString;
        fingerprint: z.ZodString;
        format: z.ZodLiteral<"markdown">;
        characterCount: z.ZodNumber;
        preview: z.ZodString;
        pageCount: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>>>;
}, z.core.$strict>>;
export declare const zoteroDocumentArtifactRequestSchema: z.ZodLazy<z.ZodDiscriminatedUnion<[z.ZodObject<{
    sessionId: z.ZodLazy<z.ZodString>;
    op: z.ZodLiteral<"inspect">;
    target: z.ZodLazy<z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"attachment">;
        ref: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"url">;
        url: z.ZodURL;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"artifact">;
        artifactId: z.ZodPipe<z.ZodString, z.ZodTransform<Contract.ArtifactId, string>>;
    }, z.core.$strict>], "kind">>;
    regionText: z.ZodOptional<z.ZodObject<{
        fingerprint: z.ZodString;
        regions: z.ZodArray<z.ZodObject<{
            pageIndex: z.ZodLazy<z.ZodNumber>;
            box: z.ZodLazy<z.ZodTuple<[z.ZodLazy<z.ZodNumber>, z.ZodLazy<z.ZodNumber>, z.ZodLazy<z.ZodNumber>, z.ZodLazy<z.ZodNumber>], null>>;
        }, z.core.$strict>>;
    }, z.core.$strict>>;
}, z.core.$strict>, z.ZodObject<{
    sessionId: z.ZodLazy<z.ZodString>;
    op: z.ZodLiteral<"open">;
    requestId: z.ZodUUID;
    target: z.ZodLazy<z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"attachment">;
        ref: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"url">;
        url: z.ZodURL;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"artifact">;
        artifactId: z.ZodPipe<z.ZodString, z.ZodTransform<Contract.ArtifactId, string>>;
    }, z.core.$strict>], "kind">>;
}, z.core.$strict>, z.ZodObject<{
    sessionId: z.ZodLazy<z.ZodString>;
    op: z.ZodLiteral<"page">;
    lease: z.ZodUUID;
    offset: z.ZodNumber;
}, z.core.$strict>, z.ZodObject<{
    sessionId: z.ZodLazy<z.ZodString>;
    op: z.ZodLiteral<"image">;
    lease: z.ZodUUID;
    name: z.ZodLazy<z.ZodString>;
}, z.core.$strict>, z.ZodObject<{
    sessionId: z.ZodLazy<z.ZodString>;
    op: z.ZodLiteral<"release">;
    requestId: z.ZodUUID;
}, z.core.$strict>, z.ZodObject<{
    sessionId: z.ZodLazy<z.ZodString>;
    op: z.ZodLiteral<"meta">;
    target: z.ZodLazy<z.ZodDiscriminatedUnion<[z.ZodObject<{
        kind: z.ZodLiteral<"attachment">;
        ref: z.ZodString;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"url">;
        url: z.ZodURL;
    }, z.core.$strict>, z.ZodObject<{
        kind: z.ZodLiteral<"artifact">;
        artifactId: z.ZodPipe<z.ZodString, z.ZodTransform<Contract.ArtifactId, string>>;
    }, z.core.$strict>], "kind">>;
}, z.core.$strict>, z.ZodObject<{
    sessionId: z.ZodLazy<z.ZodString>;
    op: z.ZodLiteral<"probe">;
    refs: z.ZodArray<z.ZodString>;
}, z.core.$strict>], "op">>;
export declare const zoteroDocumentArtifactResultSchema: z.ZodLazy<z.ZodUnion<readonly [z.ZodObject<{
    kind: z.ZodEnum<{
        expired: "expired";
        missing: "missing";
    }>;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"released">;
}, z.core.$strict>, z.ZodObject<{
    sourceId: z.ZodString;
    generation: z.ZodOptional<z.ZodString>;
    sourceRef: z.ZodOptional<z.ZodString>;
    targetLabel: z.ZodString;
    mode: z.ZodEnum<{
        free: "free";
        pro: "pro";
    }>;
    artifactId: z.ZodString;
    fingerprint: z.ZodString;
    characterCount: z.ZodNumber;
    pageCount: z.ZodOptional<z.ZodNumber>;
    images: z.ZodArray<z.ZodLazy<z.ZodObject<{
        name: z.ZodLazy<z.ZodString>;
        mediaType: z.ZodLazy<z.ZodEnum<{
            "image/bmp": "image/bmp";
            "image/gif": "image/gif";
            "image/jpeg": "image/jpeg";
            "image/png": "image/png";
            "image/webp": "image/webp";
        }>>;
        bytes: z.ZodNumber;
    }, z.core.$strict>>>;
    title: z.ZodOptional<z.ZodString>;
    kind: z.ZodLiteral<"ready">;
    regionText: z.ZodOptional<z.ZodObject<{
        text: z.ZodString;
        incomplete: z.ZodBoolean;
    }, z.core.$strict>>;
}, z.core.$strict>, z.ZodObject<{
    sourceId: z.ZodString;
    generation: z.ZodOptional<z.ZodString>;
    sourceRef: z.ZodOptional<z.ZodString>;
    targetLabel: z.ZodString;
    mode: z.ZodEnum<{
        free: "free";
        pro: "pro";
    }>;
    artifactId: z.ZodString;
    fingerprint: z.ZodString;
    characterCount: z.ZodNumber;
    pageCount: z.ZodOptional<z.ZodNumber>;
    images: z.ZodArray<z.ZodLazy<z.ZodObject<{
        name: z.ZodLazy<z.ZodString>;
        mediaType: z.ZodLazy<z.ZodEnum<{
            "image/bmp": "image/bmp";
            "image/gif": "image/gif";
            "image/jpeg": "image/jpeg";
            "image/png": "image/png";
            "image/webp": "image/webp";
        }>>;
        bytes: z.ZodNumber;
    }, z.core.$strict>>>;
    title: z.ZodOptional<z.ZodString>;
    kind: z.ZodLiteral<"meta">;
    currentArtifactId: z.ZodOptional<z.ZodString>;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"probed">;
    results: z.ZodArray<z.ZodObject<{
        ref: z.ZodString;
        state: z.ZodEnum<{
            expired: "expired";
            missing: "missing";
            ready: "ready";
        }>;
    }, z.core.$strict>>;
}, z.core.$strict>, z.ZodObject<{
    sourceId: z.ZodString;
    generation: z.ZodOptional<z.ZodString>;
    sourceRef: z.ZodOptional<z.ZodString>;
    targetLabel: z.ZodString;
    mode: z.ZodEnum<{
        free: "free";
        pro: "pro";
    }>;
    artifactId: z.ZodString;
    fingerprint: z.ZodString;
    characterCount: z.ZodNumber;
    pageCount: z.ZodOptional<z.ZodNumber>;
    images: z.ZodArray<z.ZodLazy<z.ZodObject<{
        name: z.ZodLazy<z.ZodString>;
        mediaType: z.ZodLazy<z.ZodEnum<{
            "image/bmp": "image/bmp";
            "image/gif": "image/gif";
            "image/jpeg": "image/jpeg";
            "image/png": "image/png";
            "image/webp": "image/webp";
        }>>;
        bytes: z.ZodNumber;
    }, z.core.$strict>>>;
    title: z.ZodOptional<z.ZodString>;
    kind: z.ZodLiteral<"opened">;
    lease: z.ZodUUID;
    expiresAt: z.ZodNumber;
    policy: z.ZodLazy<z.ZodObject<{
        maxOpen: z.ZodLazy<z.ZodNumber>;
        maxBytes: z.ZodLazy<z.ZodNumber>;
        preparedMaxBytes: z.ZodLazy<z.ZodNumber>;
        idleTimeoutMs: z.ZodLazy<z.ZodNumber>;
        maxLifetimeMs: z.ZodLazy<z.ZodNumber>;
        concurrency: z.ZodLazy<z.ZodNumber>;
        archiveConcurrency: z.ZodLazy<z.ZodNumber>;
        archiveQueueLimit: z.ZodLazy<z.ZodNumber>;
    }, z.core.$strict>>;
    page: z.ZodLazy<z.ZodObject<{
        offset: z.ZodNumber;
        text: z.ZodString;
        totalChars: z.ZodNumber;
    }, z.core.$strict>>;
    locations: z.ZodOptional<z.ZodArray<z.ZodLazy<z.ZodObject<{
        kind: z.ZodEnum<{
            chart: "chart";
            equation: "equation";
            heading: "heading";
            image: "image";
            table: "table";
            text: "text";
        }>;
        pageIndex: z.ZodLazy<z.ZodNumber>;
        box: z.ZodOptional<z.ZodLazy<z.ZodTuple<[z.ZodLazy<z.ZodNumber>, z.ZodLazy<z.ZodNumber>, z.ZodLazy<z.ZodNumber>, z.ZodLazy<z.ZodNumber>], null>>>;
        label: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>>>>;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"page">;
    lease: z.ZodUUID;
    artifactId: z.ZodString;
    page: z.ZodLazy<z.ZodObject<{
        offset: z.ZodNumber;
        text: z.ZodString;
        totalChars: z.ZodNumber;
    }, z.core.$strict>>;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"image">;
    lease: z.ZodUUID;
    artifactId: z.ZodString;
    name: z.ZodLazy<z.ZodString>;
    mediaType: z.ZodLazy<z.ZodEnum<{
        "image/bmp": "image/bmp";
        "image/gif": "image/gif";
        "image/jpeg": "image/jpeg";
        "image/png": "image/png";
        "image/webp": "image/webp";
    }>>;
    base64: z.ZodString;
}, z.core.$strict>]>>;
export declare const zoteroDocumentParseReceiptRequestSchema: z.ZodLazy<z.ZodObject<{
    sessionId: z.ZodString;
    operationId: z.ZodUUID;
}, z.core.$strict>>;
export declare const zoteroParseReceiptStateSchema: z.ZodLazy<z.ZodUnion<readonly [z.ZodObject<{
    kind: z.ZodLiteral<"pending">;
    jobId: z.ZodString;
    generation: z.ZodUUID;
}, z.core.$strict>, z.ZodLazy<z.ZodUnion<readonly [z.ZodObject<{
    kind: z.ZodLiteral<"completed">;
    receipt: z.ZodLazy<z.ZodObject<{
        operationId: z.ZodUUID;
        generation: z.ZodUUID;
        sourceId: z.ZodString;
        targetLabel: z.ZodString;
        mode: z.ZodEnum<{
            free: "free";
            pro: "pro";
        }>;
        cached: z.ZodBoolean;
        artifactId: z.ZodString;
        fingerprint: z.ZodString;
        format: z.ZodLiteral<"markdown">;
        characterCount: z.ZodNumber;
        preview: z.ZodString;
        pageCount: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>>;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodEnum<{
        cancelled: "cancelled";
        failed: "failed";
    }>;
    code: z.ZodString;
    message: z.ZodString;
}, z.core.$strict>]>>]>>;
export declare const zoteroDocumentParseReceiptResultSchema: z.ZodLazy<z.ZodUnion<readonly [z.ZodObject<{
    kind: z.ZodLiteral<"pending">;
    jobId: z.ZodString;
    generation: z.ZodUUID;
    phase: z.ZodOptional<z.ZodEnum<{
        acquiring: "acquiring";
        downloading: "downloading";
        uploading: "uploading";
        validating: "validating";
        waiting: "waiting";
        writing: "writing";
    }>>;
}, z.core.$strict>, z.ZodLazy<z.ZodUnion<readonly [z.ZodObject<{
    kind: z.ZodLiteral<"completed">;
    receipt: z.ZodLazy<z.ZodObject<{
        operationId: z.ZodUUID;
        generation: z.ZodUUID;
        sourceId: z.ZodString;
        targetLabel: z.ZodString;
        mode: z.ZodEnum<{
            free: "free";
            pro: "pro";
        }>;
        cached: z.ZodBoolean;
        artifactId: z.ZodString;
        fingerprint: z.ZodString;
        format: z.ZodLiteral<"markdown">;
        characterCount: z.ZodNumber;
        preview: z.ZodString;
        pageCount: z.ZodOptional<z.ZodNumber>;
    }, z.core.$strict>>;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodEnum<{
        cancelled: "cancelled";
        failed: "failed";
    }>;
    code: z.ZodString;
    message: z.ZodString;
}, z.core.$strict>]>>]>>;
export declare const zoteroListParsedDocumentsRequestSchema: z.ZodLazy<z.ZodObject<{
    sessionId: z.ZodString;
    offset: z.ZodNumber;
    limit: z.ZodNumber;
    state: z.ZodOptional<z.ZodEnum<{
        broken: "broken";
        indexed: "indexed";
        orphan: "orphan";
    }>>;
    query: z.ZodOptional<z.ZodString>;
}, z.core.$strict>>;
export declare const zoteroListParsedDocumentsResultSchema: z.ZodLazy<z.ZodObject<{
    rows: z.ZodArray<z.ZodLazy<z.ZodObject<{
        artifactId: z.ZodString;
        state: z.ZodEnum<{
            broken: "broken";
            indexed: "indexed";
            orphan: "orphan";
        }>;
        sourceKind: z.ZodEnum<{
            attachment: "attachment";
            url: "url";
        }>;
        title: z.ZodOptional<z.ZodString>;
        targetLabel: z.ZodString;
        mode: z.ZodEnum<{
            free: "free";
            pro: "pro";
        }>;
        generation: z.ZodUnion<[z.ZodUUID, z.ZodLiteral<"">]>;
        fingerprint: z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>;
        characterCount: z.ZodNumber;
        pageCount: z.ZodOptional<z.ZodNumber>;
        images: z.ZodArray<z.ZodLazy<z.ZodObject<{
            name: z.ZodLazy<z.ZodString>;
            mediaType: z.ZodLazy<z.ZodEnum<{
                "image/bmp": "image/bmp";
                "image/gif": "image/gif";
                "image/jpeg": "image/jpeg";
                "image/png": "image/png";
                "image/webp": "image/webp";
            }>>;
            bytes: z.ZodNumber;
        }, z.core.$strict>>>;
        markdownBytes: z.ZodNumber;
        committedAt: z.ZodNumber;
        aliases: z.ZodArray<z.ZodString>;
        broken: z.ZodOptional<z.ZodObject<{
            code: z.ZodEnum<{
                "missing-meta": "missing-meta";
                "unreadable-meta": "unreadable-meta";
            }>;
            detail: z.ZodOptional<z.ZodString>;
        }, z.core.$strict>>;
        actionable: z.ZodBoolean;
    }, z.core.$strict>>>;
    total: z.ZodNumber;
}, z.core.$strict>>;
export declare const zoteroDiscardParsedDocumentRequestSchema: z.ZodLazy<z.ZodObject<{
    sessionId: z.ZodString;
    artifactId: z.ZodString;
}, z.core.$strict>>;
export declare const zoteroDiscardParsedDocumentResultSchema: z.ZodLazy<z.ZodDiscriminatedUnion<[z.ZodObject<{
    kind: z.ZodLiteral<"missing">;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"discarded">;
    removedAliases: z.ZodNumber;
    removedReceipts: z.ZodNumber;
}, z.core.$strict>], "kind">>;
/** Exhaustive typed method registry; Host metadata and browser contributions consume it. */
export declare const ZOTERO_INVOCATION_BY_METHOD: Readonly<{
    libraryChanges: InvocationDescriptor;
    parsedIndexStatus: InvocationDescriptor;
    rebuildParsedIndex: InvocationDescriptor;
    batchPdfCatalog: InvocationDescriptor;
    startBatchParse: InvocationDescriptor;
    watchBatchParse: InvocationDescriptor;
    batchParseStatus: InvocationDescriptor;
    cancelBatchParse: InvocationDescriptor;
    startDocumentParse: InvocationDescriptor;
    documentArtifact: InvocationDescriptor;
    documentParseReceipt: InvocationDescriptor;
    listParsedDocuments: InvocationDescriptor;
    discardParsedDocument: InvocationDescriptor;
    discardParsedDocuments: InvocationDescriptor;
    semanticModelStatus: InvocationDescriptor;
    downloadSemanticModel: InvocationDescriptor;
    cancelSemanticModelDownload: InvocationDescriptor;
    deleteSemanticModel: InvocationDescriptor;
    verifySemanticModel: InvocationDescriptor;
    sourcePage: InvocationDescriptor;
    researchOrigin: InvocationDescriptor;
    locatePassage: InvocationDescriptor;
    releaseUrlPdf: InvocationDescriptor;
    readUrlPdf: InvocationDescriptor;
    journalMetrics: InvocationDescriptor;
    refreshJournalMetrics: InvocationDescriptor;
    status: InvocationDescriptor;
    resolveAttachment: InvocationDescriptor;
    diagnostics: InvocationDescriptor;
    reportClientError: InvocationDescriptor;
    openProtocol: InvocationDescriptor;
    revokeWriteGrant: InvocationDescriptor;
    collectionPath: InvocationDescriptor;
    browse: InvocationDescriptor;
    search: InvocationDescriptor;
    item: InvocationDescriptor;
    childPage: InvocationDescriptor;
    writeItem: InvocationDescriptor;
    writeItemTags: InvocationDescriptor;
    writeItemCollections: InvocationDescriptor;
    readerAnnotations: InvocationDescriptor;
    readerDetails: InvocationDescriptor;
    readerTitle: InvocationDescriptor;
    writeNote: InvocationDescriptor;
    restoreItem: InvocationDescriptor;
    createCollection: InvocationDescriptor;
    renameCollection: InvocationDescriptor;
    previewCollectionDelete: InvocationDescriptor;
    deleteCollection: InvocationDescriptor;
    previewItemTrash: InvocationDescriptor;
    trashItem: InvocationDescriptor;
    createItem: InvocationDescriptor;
    manageSavedSearch: InvocationDescriptor;
    readerPdfDigest: InvocationDescriptor;
    readerNote: InvocationDescriptor;
    readerTranslate: InvocationDescriptor;
    readerWriteNote: InvocationDescriptor;
    readerUpdateAnnotation: InvocationDescriptor;
    readerCreateAnnotations: InvocationDescriptor;
    readerDeleteAnnotation: InvocationDescriptor;
    export: InvocationDescriptor;
}>;
export declare const ZOTERO_COMMON_INVOCATIONS: readonly InvocationDescriptor[];
//# sourceMappingURL=wire-schemas.d.ts.map