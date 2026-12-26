import { z } from 'zod';
export declare const RESEARCH_PAGE_SIZE = 20;
export declare const RESEARCH_MAX_ROWS = 50;
export declare const RESEARCH_MAX_BYTES: number;
export declare const RESEARCH_DOMAIN_PROFILES: readonly ['general', 'natural-sciences', 'materials-chemistry', 'biomedicine', 'computing', 'engineering', 'social-sciences'];
export declare const researchKind: z.ZodEnum<{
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
export declare const researchStatus: z.ZodEnum<{
    active: "active";
    blocked: "blocked";
    complete: "complete";
    partial: "partial";
    skipped: "skipped";
    "waiting-user": "waiting-user";
}>;
export declare const researchEvent: z.ZodObject<{
    sessionId: z.ZodString;
    callId: z.ZodString;
    seq: z.ZodNumber;
    callSeq: z.ZodOptional<z.ZodNumber>;
    formatVersion: z.ZodNumber;
    settledAt: z.ZodNumber;
}, z.core.$strict>;
export type ResearchEvent = z.infer<typeof researchEvent>;
export declare const researchRevisionOrigin: z.ZodObject<{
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
export type ResearchRevisionOrigin = z.infer<typeof researchRevisionOrigin>;
export declare const researchSource: z.ZodObject<{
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
}, z.core.$strict>;
declare const researchRow: z.ZodObject<{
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
}, z.core.$strict>;
export declare const researchSubmission: z.ZodObject<{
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
    changes: z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
        op: z.ZodLiteral<"upsert">;
        rowId: z.ZodString;
        row: z.ZodObject<{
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
        }, z.core.$strict>;
    }, z.core.$strict>, z.ZodObject<{
        op: z.ZodLiteral<"remove">;
        rowId: z.ZodString;
    }, z.core.$strict>], "op">>;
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
}, z.core.$strict>;
export declare const researchCommit: z.ZodObject<{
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
    changes: z.ZodArray<z.ZodDiscriminatedUnion<[z.ZodObject<{
        op: z.ZodLiteral<"upsert">;
        rowId: z.ZodString;
        row: z.ZodObject<{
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
        }, z.core.$strict>;
    }, z.core.$strict>, z.ZodObject<{
        op: z.ZodLiteral<"remove">;
        rowId: z.ZodString;
    }, z.core.$strict>], "op">>;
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
}, z.core.$strict>;
export declare const researchSummary: z.ZodObject<{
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
}, z.core.$strict>;
export type ResearchSubmission = z.infer<typeof researchSubmission>;
export type ResearchCommit = z.infer<typeof researchCommit>;
export type ResearchSource = z.infer<typeof researchSource>;
export declare const researchSearchAttempt: z.ZodObject<{
    id: z.ZodString;
    callId: z.ZodString;
    sessionId: z.ZodOptional<z.ZodString>;
    tool: z.ZodString;
    query: z.ZodOptional<z.ZodString>;
    returned: z.ZodOptional<z.ZodNumber>;
    failed: z.ZodBoolean;
    observedAt: z.ZodNumber;
}, z.core.$strict>;
export type ResearchSearchAttempt = z.infer<typeof researchSearchAttempt>;
export type ResearchSummary = z.infer<typeof researchSummary>;
export declare const researchHistory: z.ZodObject<{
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
}, z.core.$strict>;
export type ResearchHistory = z.infer<typeof researchHistory>;
export declare const researchHeader: z.ZodObject<{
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
}, z.core.$strict>;
export type ResearchHeader = z.infer<typeof researchHeader>;
export type ResearchRow = z.infer<typeof researchRow>;
export declare const researchDetail: z.ZodObject<{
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
}, z.core.$strict>;
export type ResearchDetail = z.infer<typeof researchDetail>;
export {};
//# sourceMappingURL=research-model.d.ts.map