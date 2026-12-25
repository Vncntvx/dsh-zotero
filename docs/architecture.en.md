<p align="right"><a href="architecture.md"><b>中文</b></a></p>

# System Architecture

## Component Topology and Lifecycle

### Topology and dependencies

dsh-zotero consists of the core component and four subcomponents: Library provides the literature panel, Reader provides the document reader, Scholarly provides external scholarly retrieval, and Enrichment provides document parsing and local semantic ranking. Defaults are in [component defaults](../cordis.patch.yml), and the [loader test](../tests/host/composition.spec.ts) covers loading behavior; the panel calls Library through Remote, never a model tool, and the [Reader](reader.en.md) also works without Library.

The core holds the data plane and agent capabilities. Library and Reader hard-depend on core through `inject`; scholarly and enrichment read core optionally through `ctx.get('zotero')`/`ctx.inject(['zotero'])`, degrading and failing closed when core is absent. The package root exports the service class for shipped bundle rows; `dsh-zotero/cordis` is an explicit function entry (with `name` stable at `dsh-zotero`) for function-plugin rows or third-party Cordis compositions. Library forwards local-library requests to core, Reader reuses core reads and writes, scholarly authorizes external retrieval, and enrichment, the document parsing component, provides read-only artifact lookup and explicit parsing. Core reaches enhancement through the `FulltextEnhancer`, `EvidenceRanker`, and `PassageLocator` slots. `FulltextEnhancer` exposes read-only `lookup` for source Markdown and `lookupArtifact` for opaque artifact IDs. `PassageLocator` locates `locatePassage` candidates in the parsed index; without it, core falls back to Zotero fulltext search.

### Unmount and cleanup

Unmount withdraws slots, stops new admission, terminates the parse and download jobs the component started, and waits for cleanup; admitted foreground read scopes drain and then release. Local terminal children use the upstream `scrubbedParentEnv()`: after removing credential-shaped values and `DSH_*`, it restores the host proxy variables so a child uses the same network path as the host. An explicitly supplied environment table follows the same rule but receives no proxy variables. Unload and draining of in-flight requests are covered by `tests/host/lifecycle.spec.ts`.

## Data Flow

### Reading and parsing

Read and parse are separate decisions. [Lookup](../tests/local/enrichment-enhancer.spec.ts) reuses existing evidence; document submission starts from a separate user action in the UI. A stale artifact is a miss; an access or I/O failure must remain visible. Commitment follows from the write receipt: an [approved change](../tests/tools/write/write-approval-policy.spec.ts) is still reconciled under the `committed-unverified` semantics.

### Search and fulltext reads

Filtered saved searches and fulltext queries verify the complete ordered candidate keys before publishing or reusing an index. Relative dates and fulltext indexing can change those keys at the same library version. The probe reads up to 1,000,000 keys. It continues with key pages when the server returns a shorter page or a response reaches `maxResponseBytes`, checking instance, library version, total count, and unique keys. `tests/local/search/search-persistence.spec.ts` covers reuse, same-version changes, and the response cap.

A fulltext read first looks for valid same-source Markdown; on a miss, local reads use Zotero `/fulltext`, and scholarly reads download an authorized PDF and extract its text. `complete=true` returns the whole bounded document or a spill handle; a window chain continues losslessly with `nextStart`/`continuation`. Each continuation verifies the source stamp before using its offset; a changed source or generation invalidates it. Complete-content hashes use the original UTF-16 code units. An absent artifact or changed source stamp is a normal miss; permission, I/O, and corrupt-protocol failures are reported explicitly. Bounded windows, continuation, and stale-source refusal are covered by `tests/local/retrieve/retrieve-fulltext.spec.ts` and `retrieve-fulltext-continuation.spec.ts`.

### Writes and approval

The Reader creates linked notes through core’s Markdown note pipeline after an explicit user submission. Agent writes still require session approval. Edits verify the form-observed version on the pinned Zotero instance. The writer applies escaped text and optional bold, italic, or code formatting only at parsed source offsets in ordinary note blocks. A formatted subrange uses half-open UTF-16 offsets within the submitted run. The writer checks both boundaries before escaping and wrapping selected text. This preserves surrounding Zotero HTML, citation attributes, annotation links, and images. The domain reads the saved note to verify its version and contents. Permanent deletion uses the same version check and a single-item DELETE. The editor checkpoints drafts in browser session storage by DSH session and server-qualified item. When storage denies a write, the open browser tab holds up to 16 fallback records, including clear markers that shadow older stored drafts. A draft from another Zotero version or an unverified submission opens read-only so the user can recover its text. A verified save clears the draft. `tests/local/write/reader-notes.spec.ts` verifies markup and read-back. Host and client note tests cover owner writes, Agent approval, conflict handling, and draft recovery.

Every write goes through the unified `ctx.zotero` seam. Agent writes require `writeEnabled`, read-only preflight, `ctx.approval.request`, and plan review. Owner submissions from the library panel and Reader are authorized by `userWriteEnabled` and a host-verified owner Remote principal; they use the same domain layer, serialized write gate, and Local API authorization through a path independent of Agent-session approval. Zotero consumes a one-time key during authorization, so the key is held exclusively from authorization through send; the whole read-modify-write cycle has a 15-minute budget covering queueing and authorization. The transport rechecks the configuration generation immediately before each request and will not send a request under a replaced configuration. A batch carries at most 50 objects and writes children before parents according to dependency layers; every receipt must prove index, identity, version, and all submitted fields. A missing or contradictory receipt returns `committed-unverified` and is never retried. The write gate and its rebuild are covered by `tests/host/write/write-gate.spec.ts` and `tests/host/write/write-gate-rebuild.spec.ts`.

`src/shell-write-denial.ts` refuses recognized Local API write commands from one static detector: `tools/pre-execute` denies a match immediately so Zotero itself initiates no approval, and the final `ctx.tools.guard()` ensures a recognized call never enters its body after every earlier policy and host approval, including when an earlier policy ends the waterfall, rewrites the denial to allow, or the configured address changes after the first scan. Another host policy may still request generic approval before the guard; approving it does not permit the call. A miss is reused while the configured address is unchanged, a hit is latched for that call, and the call emits at most one diagnostic. A request assembled at runtime is outside this static check. Denying rather than asking for approval is deliberate: approving one shell write would bypass the plan card and the version checks the write tools perform, and approval belongs only on the write tools' plan card. Listener order, approval, configuration, and lifecycle regressions are covered by `tests/host/write/shell-write-denial.spec.ts`, `shell-write-denial-order.spec.ts`, and `shell-write-denial-ptc.spec.ts`.

### Scholarly Retrieval

Mounting the component is the authorization. Index searches reach only `SCHOLARLY_HOSTS`; the open-access PDF arm that leaves the allowlist also passes the public-address gate. Fusion prefers strong identifiers (formal DOI, PMID, PMCID, arXiv ID); without a shared identifier, records merge only when the title token set is identical, the first author's surname and initials match, and both years are within one. Version relations merge into one record, the primary record prefers the formal version, version metadata stays in `ScholarlyPaper.versions`, and retraction propagates only within the same record. The allowlist and open-access gate are covered by `tests/scholarly/fulltext-source-routes.spec.ts`; fusion and version merging by `tests/scholarly/fusion.spec.ts` and `fusion-identity.spec.ts`.

### Document Parsing

A parse target is either `{kind:'attachment',ref}` or `{kind:'url',url}`: a specific child or top-level PDF attachment, or a public PDF URL. Host paths, session files, raw bytes, and unknown fields are rejected. A request carries the session and a per-operation idempotency key, and the mode is fixed to the committed configuration snapshot. The enrichment endpoint runs only after user confirmation; upload requires the component to be enabled, a specific target, a remote-action grant, and a session check. Scholarly authorization or `allowUrlPdfRead` never grants upload. Target shapes and rejected fields are covered by `tests/host/enrichment-parse-jobs-target.spec.ts`.

Parse jobs use real `ctx.jobs` and share a `ParseFlight` by source, mode, and generation; each session can read or cancel only its own job. Cancellation is synchronous and idempotent, and `done` settles only after real cleanup. Closing the interface releases only the observer; explicit cancellation, session close, or unmount withdraws the waiter, and the shared parse aborts when the last waiter leaves. A reparse uses a new generation and switches the source pointer atomically only after the new artifact is complete; failure or cancellation keeps the previous valid artifact. Sharing, cancellation, and last-waiter abort are covered by `tests/host/enrichment-parse-flight.spec.ts` and `tests/host/enrichment-parse-jobs-lifetime.spec.ts`.

The Harness roster and Agent tools read the original English labels for parsing and index rebuild jobs. A roster update for the owned job tells the parsing dialog to read the active receipt's phase from `documentParseReceipt` and display it in the current interface language. A waiter joining a shared parse starts at its current phase; disk receipts store lifecycle state only. `tests/host/enrichment-parse-phase.spec.ts` and `tests/client/enrichment/parse-dialog-locale.spec.tsx` cover live phase delivery and switching languages during a parse.

Regular-item metadata review binds the instance, item identity and version, original snapshot, normalized edits, and resolved collections. Execution recomputes the preflight diff and checks each fingerprint to catch changes during approval. An annotation edit's approval binds the instance, the version, and the canonical ref on that instance; execution compares the instance first and refuses with `ZOTERO_WRITE_CONFLICT` when it changed, because object keys are unique per instance. A single PATCH requires read-back. A batch POST permits one grouped read for missing content evidence only; it cannot override contradictory receipts. See the [approval and bulk cleanup tests](../tests/tools/write/metadata-cleanup.spec.ts) and [receipt checks](../tests/local/write/metadata.spec.ts).

## State, Storage, and Consistency

### Transport state and model artifacts

If a committed transport configuration cannot be built, the service keeps the committed state, marks `transport` as `failed`, and retires write-tool registrations; the status probe stops dialing the provider, and later provider calls fail with `ZOTERO_TRANSPORT_UNAVAILABLE`. If write tools registered but a `zotero/write-enabled` listener failed, `writeSurface` is marked `degraded` and write entry points fail with `ZOTERO_WRITE_SURFACE_FAILED`; both clear after the next successful application. Degradation, retry, and diagnostics are covered by `tests/host/settings.spec.ts` and `tests/host/diagnostics.spec.ts`.

Semantic models are stored by physical model key under `<modelDir>/releases/r-<uuid>/`. The installer downloads and verifies every file in an isolated release, then atomically replaces `<modelDir>/active.json` as the sole activation commit point. Readers resolve only the complete release selected by that pointer. A failed forced reinstall preserves the old pointer, and the old release is cleaned only after the new release is active. Removal revokes the pointer and removes catalog-owned release files under the same model lock. `tests/unit/enrichment-model-installation.spec.ts` covers the preserved pointer and cleanup settlement; `tests/host/enrichment/model-removal-safety.spec.ts` covers removal.

### Artifact storage and delivery receipts

The active `ParsedArtifactStore` instance represents one canonical output directory. Every write attempt, including a failed one, advances its generation and invalidates the inventory. The generation remains unstable until all active writes finish. Complete source snapshots are cached by journal/revision; cold reads run at a maximum concurrency of 8, require a matching revision before and after the read, and retry up to 3 times before failing explicitly. A single-source lookup still reads the journal and target record and surfaces I/O failures. `tests/host/enrichment-source-snapshot.spec.ts` verifies revision caching, immutable snapshots, and coalesced cold reads.

Before saving an over-budget result, delivery checks that a bounded receipt containing the planned content-addressed file reference fits the inline budget. It then stores the complete result as an attachment and returns the receipt; storage errors are reported explicitly. Receipts retain the latest 128 deliveries per session and 1,024 globally by publication time, evicted by the call/job pair; deleting a receipt does not delete the host-owned session file. A corrupt receipt is backed up in isolation. Inline budgeting and receipt retention are covered by `tests/host/result-delivery.spec.ts` and `tests/host/result-retention.spec.ts`.

### Trail Persistent State

Conversation cards read bounded presentation summaries from settled events. Scholarly read tools preserve model-facing text; complete data above the presentation budget is saved as an attachment and served through recorded event coordinates. A background card matches the call, job ID, owner, and settlement visible in the current Session. A fork can read only jobs settled by its fork point. The background card index is retained separately from the recent-delivery receipts used by `job_output`. `tests/host/result-route.spec.ts` covers authorized reads and the fork boundary.

The [client](../tests/client/workspace/SourcesTab.projection.spec.tsx) shows the state of `zoteroSources` instead of rebuilding a missing projection from chat events. Only the host has the full branch history.

Projection version 9 persists PTC deduplication markers and verified event coordinates in settled facts. The host restores older checkpoints by replaying session events. Each active branch derives its own dispatch ID set and applies only newly settled facts to its index. Paging uses the same index, slices by offset, and reuses filtered positions while the view stays current. The host checks session permission before and after reading a page. `tests/host/source-page.spec.ts` covers paging and permission.

### Research revisions

Provenance belongs to an artifact revision and follows that revision across scopes. Storage ordering and session event coordinates are independent. Reviewing a source accepts a saved research-record selection; the host checks both the trail session and actual source session before and after a read and verifies the event against the record. If verified coordinates are absent, the host searches authorized candidate sessions within a bounded read and declines ambiguous matches. A transient sidebar tab presents the result while the main trail stays mounted. `tests/host/research-origin.spec.ts` covers older records, PTC child calls, and both session grants.

The source projection reads session research artifacts from successful Harness tool settlements. Cross-session records are versioned, append-only, hash-checked revisions stored through `ctx.storageDomain`. Workspace identity comes from the host's stable identifier; standalone SOPs default to the session, composite workflows to the current workspace, and profile records arrive through an explicit `promote` or `import`. Imports copy the complete input ancestry and its source records, preserving the origin session, call, tool, Zotero instance, and attachment fingerprint. Each commit carries exact upstream revisions, and concurrent updates retain separate heads until an explicit merge. A changed workflow plan leaves downstream artifacts that cite its old revision needing review. Forks replay the inherited log independently, and provenance lookup uses settled call IDs. Workspace and profile pages use the session-authorized endpoint; missing persistence or workspace capabilities return unavailable states. Restoring or opening a source checks the current Zotero instance and attachment fingerprint, while unmatched sources retain their saved evidence for review. Settlement, replay, and forks are covered by `tests/host/research-tool.spec.ts`, `research-workflow.spec.ts`, and `research-workflow-fold.spec.ts`; ancestry copy, concurrent revisions, and paging by `tests/host/research-store-copy.spec.ts`, `research-store-concurrency.spec.ts`, and `research-page.spec.ts`.

The durable research store maintains scope state, artifact directory pages, artifact indexes, revision history pages, a mutation journal, and a journal index. Every write lands the journal index first, then the journal pages, then the pending marker, and only then applies the index updates. Recovery replays an incomplete mutation from its pending marker; an orphan journal with no pending marker is located through the index and discarded whole. Cleanup selects pages by mutation id and never enumerates a table. A full `load()` walks every artifact and revision in the scope, verifies index identity, record hashes, revision heads, and ancestry, then rebuilds the in-memory index. `summaryPage()` reads only the needed directory pages and current revisions for those artifacts; `historyPage()` reads only history pages for the requested artifact; `loadArtifactPage()` reads the target revision and its input and parent ancestry. Opening a new store clears records, batches, and heads in the legacy v2 domain (`legacyResearchDomain`, whose `batches` table uses the `legacyBatch` shape) before setting the global `resetComplete` marker; a failure during cleanup or marker persistence closes the new domain so initialization can be retried. This cleanup is an accepted alpha-stage data reset with no compatibility reads of the old format, and release notes must declare it as `development.md` requires. `tests/host/research-store-migration.spec.ts` verifies legacy cleanup; `research-store-journal.spec.ts` verifies orphan-journal cleanup, pending replay, and retryable incomplete journals; `research-store-pages.spec.ts` and `research-store-performance.spec.ts` verify bounded page reads; `research-store-integrity.spec.ts`, `research-store-restore.spec.ts`, and `research-store-copy.spec.ts` verify corruption rejection, restoration, and copying.

### Library Panel Consistency and Change Stream

After a write succeeds, the host publishes the `writeEffects` result to the `zotero.libraryChanges` stream through the single write seam: committed writes emit a `committed` frame, committed-but-unverified writes emit an `uncertain` frame, and declines and failures publish nothing. A frame carries `sequence`, `source`, `library`, `serverId`, and `refs` when the affected objects can be enumerated; a child-object write includes the parent ref alongside the child, and a missing ref degrades to a library-level frame that omits `refs`. A frame lists at most 256 refs and omits them above that count or across libraries; the pending queue holds 64 frames, and overflow or a transport configuration change publishes `resync`. The host's `changedSince(ref, revision)` reports whether an item was affected after a given revision; library-level frames and `resync` invalidate every item. `tests/unit/library-changes.spec.ts` and `tests/host/write-publish.spec.ts` cover frame construction and publication boundaries.

The change stream covers writes this plugin submits (Agent writes and owner writes from the panel and Reader). It does not cover edits made directly in the Zotero client; after such edits, retry the list or reopen the item to read the latest content. `followLibraryChanges` in `src/client/components/library/library-changes.ts` starts when the plugin UI mounts and `zotero/libraryChanges` is granted. It keeps one stream per Connection generation, rejects a missing baseline or a regressing sequence, and emits a `resync` plus a report on a sequence gap or stream error; losing the generation emits `resync` immediately and closes the stream, and a restored generation reconnects from a new baseline. `tests/client/library/library-changes-follow.spec.ts` covers these paths.

The client registers an `item` resource provider under the `dsh-resource://zotero-item/v1/<scope>/<ref>` protocol, deriving a minimum revision from the item detail and recent changes (64 retained frames). An affecting change or `resync` aborts the current read and reads again. The item resource releases its change and access subscriptions when its pin is revoked, reports `denied` without access, `zotero/item-address` for an invalid address, and `zotero/item-read` when a read fails. `tests/client/item-resources.spec.ts` and `tests/client/item-resources-provider.spec.ts` cover this provider.

When `zoteroLibrary.item` returns an item detail without children, the host mints a `parentProof` for the calling peer. The proof binds the peer, ref, and revision at the time of the read; it expires after 5 minutes, keeps at most 256 entries, and is cleared when the peer disconnects or the service unmounts. A reusable proof spares repeated parent existence checks for the same parent until it expires or is revoked: `childPage` accepts a proof only from the same peer, for the same ref, and when no change has touched the parent since it was minted, and then skips the parent existence check. If the parent changes while its children load, the call throws `zotero/item-stale`. On `zotero/item-stale`, the client rereads the parent for a fresh proof and retries child paging a bounded number of times (at most 2 detail loads, 1 per child page), then shows a retryable `libraryErrorStale` error. `tests/unit/parent-proofs.spec.ts`, `tests/host/library-parent-proof.spec.ts`, `tests/client/library/library-feed-stale.spec.tsx`, and `library-child-feed.spec.tsx` cover this behavior.

### Browser and Component Cache State

The literature panel's browsing positions use v3 storage, isolated by browser, Zotero `serverId` and conversation. Records retain library, scope, query, mode, sorting, filters, page, expanded prefixes, selected item, narrow pane and scroll positions, without directory payloads. Temporary hiding, switching conversations and opening a reader preserve the current tab even under `allItems`. Clear a conversation's browsing position from the panel tab menu; resetting inherited configuration is separate. Storage failures show an inline error and reset action. Changing libraries, saved searches or Trash always clears query and extra filters while preserving mode and sorting.

Successful journal-metric lookups are saved under `$DSH_HOME/cache/zotero-journal-metrics/` for reuse after restart. Disabling the feature hides metrics and cancels pending requests.

Scholarly full texts are cached under `$DSH_HOME/cache/zotero-scholarly/`, with one JSON body per key. Memory and disk entries expire seven days after fetching; each write removes expired entries, then evicts the oldest entries to keep disk storage within 128 MiB and 256 records. The system manages this cache without a separate setting.

### Parsed Artifacts and Task Receipts

When capacity is exhausted, the UI shows a retryable error. A complete document holds its browser budget until its parsed tab closes, and a failed refresh keeps the previous complete result.

Parsed artifacts are written to `<outputDir>/<sha256>/` keyed by a content fingerprint (source, mode, and the SHA-256 of the PDF bytes): `full.md`, `meta.json` (source, mode, task ID, file list, plus pages only when `pro` returned `total_pages`), and `content_list.json` for the precise API. `meta.json` is written last and acts as the completeness marker.

The parsed full-text index lives in `<outputDir>/index.db`. Updating the output directory selects the index in that directory. Existing Markdown can refill the index through search or the rebuild action in the manager.

The cache has two levels: fingerprinted artifacts and source records under `<outputDir>/sources/records/`, keyed by the canonical source's SHA-256. Alias and batch publication details are in this page. `mode` lives in artifact metadata and the content cache key. Local files compare size and mtime. URL sources receive a token-free HEAD and require a matching ETag or matching Last-Modified plus Content-Length, with no contradictory shared validators. A source without useful validators is fetched and checked by its byte fingerprint; probe failures are explicit errors. A valid hit reads local artifacts without downloading a PDF or contacting MinerU. URL provenance metadata retains only the origin.

Private task receipts at `<outputDir>/tasks/<sha256>.json` use mode `0600`. Upload completion removes signed URLs. Explicit parsing may resume a still-valid task. Uploaded and not-yet-uploaded tasks expire after 24 hours; that explicit parse removes the expired task and submits afresh. Poll exhaustion, terminal task failure and successful persistence clear task records. Corrupt JSON or an invalid task schema is removed before resubmission; storage read/delete failures remain explicit. POST submissions are not retried; GET/HEAD/PUT retry transient failures at most twice, honoring `Retry-After` and phase/total deadlines.

Session operation receipts and source-generation pointers live independently at `$DSH_HOME/zotero-receipts/parse-jobs/` (`DSH_HOME` defaults to `~/.dsh`), with directory mode `0700` and file mode `0600`. After changing artifact `outputDir` and restarting, the original session and operationId still retrieve completed receipts. Starting that operationId under different configuration remains an explicit conflict.

The output directory is validated on first use: the schema/form refuses a relative path; a missing, unwritable, sensitive system path (including macOS `/private/etc` and `/private/var`, and `~/.ssh`/`~/.gnupg`), or a symlink escape fails with `ZOTERO_ENRICHMENT_OUTPUT_INVALID`. An input over the free API's size cap (>10 MiB) fails with `ZOTERO_ENRICHMENT_UNSUPPORTED_INPUT`, without truncation.

The default parse budget is 30 minutes with 900 polls (one every 2 seconds); submit and one poll get 60 seconds, the signed upload 20 minutes, the result download 10 minutes, a source PDF transfer 20 minutes, and a cache HEAD 15 seconds. Valid short documents retain their parsed content; empty text, HTML/XML error pages, invalid UTF-8, and malformed content lists fail with an error. Identical bytes are parsed once per `EnrichmentService`; one caller's cancellation does not cancel the other waiters.

Parse receipts and artifact source pointers are separate commits. A source pointer proves the generation, source, and artifact ID. After a restart, when the host reads a pending receipt, it checks that pointer with the receipt's source and generation plus its recorded parse mode under the configured output directory, then verifies the artifact. If the primary artifact committed, the host atomically writes a completed receipt and returns the same artifact receipt. With no matching committed artifact, it marks the job cancelled. Recovery reads the committed artifact without contacting MinerU. `tests/host/enrichment-parse-jobs-persistence.spec.ts` verifies recovery across the receipt-write gap.

## Concurrency, Resources, and Isolation

### Interaction serialization

Structured disambiguation asks from the Agent tool layer. Ordinary reads, the panel, and write preflights use domain candidate facts. Each root session owns one interaction at a time; waiting consumes no Zotero request slot. Turn cancellation or plugin removal withdraws unanswered questions. The plugin maps the host answer by the current question ID and exact option label, then checks the server, object, and candidate facts again. Research records distinguish user designations from machine matches. `tests/tools/resolve-ambiguity.spec.ts` verifies pagination, host answers, and drift.

### Rebuild and concurrency quotas

Rebuilding the transport must not grant a second concurrency allowance while old requests drain. Share only bounded derived values or resources tied to a window or session. For mutable state, identify the owner and invalidation event before choosing a cache. The post-rebuild concurrency allowance is covered by `tests/host/read-gate-rebuild.spec.ts`.

### Resource Boundaries

These limits are fixed by code constants; each test names the spec that covers the mechanism.

| Boundary                   | Limit                                                              | Implementation                                          | Verification                                      |
| -------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------- |
| Whole-document cache       | 2 documents, 64 MiB, 120 seconds                                   | `src/enrichment/service.ts`                             | `tests/host/enrichment-publication-reads.spec.ts` |
| Semantic vector cache      | 16,384 items, 64 MiB                                               | `src/enrichment/semantic/vector-cache.ts`               | `tests/unit/semantic-vector-cache.spec.ts`        |
| Persistent vector database | 128 artifacts, 2,048 texts per artifact, 96 MiB, 16 KiB per vector | `src/enrichment/semantic/persistent-vector-database.ts` | `tests/unit/semantic-vector-persistence.spec.ts`  |
| PDF evidence scan          | 256 pages, 5 seconds, 2,000-character quote, 4 concurrent pages    | `src/client/reader/pdf-evidence.ts`                     | `tests/client/reader/pdf-evidence.spec.ts`        |
| Evidence ranking input     | 500,000 characters                                                 | `src/local/retrieve.ts`                                 | `tests/local/retrieve/retrieve-ranking.spec.ts`   |

The 1 MiB write-request payload limit is in the [configuration reference](configuration.en.md).

### Semantic read lifecycle

Local semantics: a ranking scope calls `admit()` before any source I/O, fixing the committed configuration, model target, and service generation, and releases in `finally`. Loading starts on that scope immediately, so a model switch after admission cannot move the read to another model. A model switch commits only after the new model loads, and the old instance is released after the last scope and actual inference end. Persistent vector stores are leased by output root. After a root switch, the old database closes when its active rankings release, and teardown drains and closes every root. A resident model is recycled after `semanticIdleTimeoutMs` (default ten minutes) without requests. `tests/host/enrichment-vector-store-lifecycle.spec.ts` verifies closure ordering on root switches and teardown.

### Job cancellation chain

The job cancellation chain is `registry.kill`, the registry calling that job's `cancel` hook, the hook aborting the producer's signal, the producer settling, and only then the registry record being removed. Awaiting the producer is the upstream `dsh-jobs` contract ("owner and service disposal cancel live work and await compliant producers"), so this step has no timeout: the registry record survives until the producer settles, and component disposal waits the same way. Every producer must honour the abort it is handed, or disposal blocks on that wait. `tests/unit/job-runner-cancel.spec.ts` pins the kill-to-abort link.

## Security and Trust Boundaries

### Trust scopes

Keep document transfer distinct from index lookup, model installation and URL viewing. A site trusted for one purpose is not automatically trusted for another. See [route policy](../scripts/fake-ip-guard.mjs), [MinerU credential isolation](../tests/host/enrichment-transport.spec.ts) and [security policy](../SECURITY.md).

### Prompt tool surface

Model-step prompt tool surfaces must match the tools the step can actually call. A native root reads `ToolStep.declarations`; a PTC root declaring `run_code` merges that step's fixed program bindings. Restricted agents and subagents are filtered through the host scope, so `tools:sdk`, `zotero:policy`, and `scholarly:policy` share one source. See [development notes](development-notes.en.md) DN-62 for the private compatibility access and review trigger; `tests/unit/step-tools.spec.ts`, `tests/host/write/prompt-ptc.spec.ts`, and `tests/scholarly/prompt-ptc.spec.ts` cover the regression.

Tool definitions read committed configuration limits during prompt assembly for both the native schema and PTC SDK. Cross-tool routing requires all named tools in the step; previews and mismatched scopes show standing policy only. The prompt distinguishes writes disabled in settings, a failed write surface, and a step without a write entry. The write gate and host guards check authorization during execution. `tests/host/write/prompt-policy.spec.ts` covers withdrawing routes from an existing session while keeping the trust rules.

### Batch operations and archives

Each batch binds to the original Agent and confirmed PDF selection. Workspace archive admission reports the entire batch as one item, including gaps before a child job appears. “Stop and archive” closes admission to later PDFs and lets the current operation settle without canceling another caller's shared parse. `tests/host/enrichment-batch-archive.spec.ts` checks archive and cancellation ordering.

### URL PDF reading

URL PDF reading accepts only a qualified attachment ref belonging to the current local Zotero instance. The service resolves the URL itself and accepts no arbitrary URL input. Every host passes public-address and DNS checks, connections use the pinned answers, and every redirect is revalidated with HTTPS downgrade refused. Requests carry no browser cookies, credentials or Referer. Downloads are limited to 32 MiB, 60 seconds, 5 redirects and 2 concurrent reads; media type and PDF signature are checked. Failures never return partial files or retry automatically; revoking permission cancels active downloads. Complete PDFs are staged in private random temporary directories and opened through the public host file reader in the owning session's sidebar or floating panel. Closing the last reader or unloading the plugin releases its file; at most 16 reading files are retained. Saving settings and restoring tabs never initiates an external download. The browser retains the attachment source ref; a restored reader offers an explicit Reload PDF tab-menu action that revalidates permission and source before replacing the original session tab. Download URLs are never persisted. This permission enables no external index searches, Agent tools or scholarly prompt section.

## Client-Host Contracts and Surfaces

### Call and transport contracts

The manager and Session activities share a `zotero/watchBatchParse` snapshot stream per Session. `zotero/batchParseStatus` reads failure pages on demand and rejects a replacement batch when given an `operationId`. Restricted clients receive separate grants for observation, details, and stopping. Each browser plugin composition owns its own full-document translation runs, scoped to their Sessions; saved translations remain addressable by document version and revision. `tests/host/enrichment-maintenance-endpoints.spec.ts`, `tests/client/enrichment/batch-parse-source.spec.ts`, and `tests/client/library/parsed-translation-jobs.spec.ts` cover these contracts.

The [wire registry](../src/wire-schemas.ts) owns the method inventory. [Reader parity](../tests/host/reader-wire.spec.ts) compares the implementation directly. Only `gateway/service-unavailable` establishes component absence.

Typert dispatches service methods through Cordis traceable Proxies. A method that accesses an ECMAScript `#` private member fails its brand check before the method body. `tests/host/reader-translation.spec.ts` verifies the Reader model route.

### Component disclosures

The shared disclosure arbiter presents scholarly and enrichment notices in registration order. The [configuration reference](configuration.en.md) documents acknowledgement state.

## Design Boundaries

### Notices and retries

Use host controls and the `IconButton` adapter for icon actions. Route outcomes to toasts, decisions to a modal, persistent state to [shared notices](../src/client/components/notice.module.css), and Reader issues to the toolbar. Keep document state, validation, and draft-loss warnings inline. Announce failures as alerts and loading or standing cautions as status.

Recoverable read failures use the host `FailureNotice` with `useRetryNotice`; remote-option menus use `useRetryMenu` for retry actions.

### Tooltip Convention

`aria-label` provides the accessible name; tooltips follow the control's shape to supplement visible text.

| Control shape                                                                    | Tooltip handling                                                                                                | Verification                                                                             |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Icon-only button                                                                 | Requires a tooltip carrying the same text as `aria-label`                                                       | `tests/client/components/MoreActionsMenu.spec.tsx`                                       |
| Icon plus text, tooltip repeats the visible words verbatim                       | No tooltip                                                                                                      | `tests/client/components/copy-and-read-states.spec.tsx`                                  |
| Icon plus text, tooltip adds a full name, destination, or reason for disablement | Keep the tooltip                                                                                                | `tests/client/open/BlockedReadAction.spec.tsx`                                           |
| Text truncated by an ellipsis                                                    | Use `Tooltip onlyWhenClipped`; native `title` only where no primitive is available                              | `tests/client/enrichment/parsed-manager-actions.spec.tsx`                                |
| Button collapses to an icon as its container narrows                             | Keep the tooltip mounted and gate it with the shared visibility hook's `disabled`; breakpoints stay in CSS only | `tests/client/reader/ReaderToolbar.spec.tsx`, `tests/unit/tooling/reader-layout.spec.ts` |
| Disabled button                                                                  | Tooltip explains why it is unavailable; wrap the anchor in `.seat` from `tip.module.css` to keep it hoverable   | `tests/client/components/copy-and-read-states.spec.tsx`                                  |
| Non-button control with complete ARIA semantics (e.g. `role="separator"`)        | No tooltip                                                                                                      | `tests/client/reader/ReaderPanel.spec.tsx`                                               |

A disabled reason also appears in visible text or an accessible description. The host `Tooltip`'s `disabled` suppresses the bubble without remounting its anchor; width changes preserve focus and transitions.
