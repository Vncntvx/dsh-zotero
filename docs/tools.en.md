<p align="right"><a href="tools.md"><b>中文</b></a></p>

# Tool Reference

dsh-zotero registers 25 local tools (10 read tools and 15 write tools). The research tool works on session and durable research records. Library tools use the local Zotero HTTP API. The 15 write tools are off by default; enabling `writeEnabled` registers them, and they operate only on the personal library (`zotero://user/0/`). The current session's approval policy determines whether each call proceeds. The separately enabled Scholarly component adds 7 scholarly retrieval tools. Enrichment provides `zotero_search_parsed`. Item refs use `zotero://user/0/item/<KEY>` for the personal library and `zotero://group/<ID>/item/<KEY>` for group libraries.

Read tools return their declared domain result and describe page completeness. When Native output exceeds the inline budget, it returns a bounded receipt and a Harness FileBlock; retrieve a completed background result with `job_output`.

When argument validation fails (for example `refs` sent as `ref`), all dsh-zotero tools attach a parameter-correction hint after the `invalid arguments` error, indicating the rejected parameter and the intended name. Matching ignores case and `_`/`-`, and an adjacent character transposition counts as one edit. The hint appears only for a unique near-match.

Constraints the parameter schema cannot express and tool bodies hand-check (empty query, empty identifier, empty batch, a contract cap, an unknown section) fail with `ToolArgsError` / `INVALID_ARGS`, so the host treats them as argument refusals and enables the correction hint. Domain layers, endpoints, and shared builders that serve both the tool and the wire keep `ZOTERO_INVALID_ARGUMENT`, so a failure crossing the wire retains its domain identity.

All registered tools have closed root parameters: any undeclared name fails with `INVALID_ARGS` before execution, network access or approval.

Every write tool’s `{kind:"declined"}` result can include `stage` and `feedback`. `session-approval` means the plan-review card was not shown; `plan-review` means it was shown but not approved. Older results without `stage` use neutral decline wording. The complete custom plan-review response is returned to the model and shown as separate user feedback. Free-text feedback always declines the current plan, so the model must revise it and request approval again.

Oversized and managed background results require host storage that supports files. Save, indexing, cancellation, and integrity failures are reported; a backend without file support returns `ZOTERO_OUTPUT_TOO_LARGE`, so configure file-capable storage before repeating the read. Saved background results remain available after a session restart; running jobs are not resumed. Attachments follow the host lifecycle and may remain on disk after a session ends.

---

## zotero_research

Output fields by result arm: `result`, `commit`, `activation`, `provenance`.
Read, record, or share structured research handoffs across scopes. A standalone SOP defaults to the current session, and composite workflows to the current Workspace. `promote` copies an artifact and its full input ancestry to Profile; `import` copies it to the current Workspace.

### Parameters

Each parameter is accepted only for the actions and targets named in its Use cell; any other field combination is rejected with `INVALID_ARGS`.

| Parameter      | Type    | Use                                                                                                                                                                                                                 |
| -------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `action`       | string  | Required. `guide`, `list`, `read`, `record`, `promote`, or `import`.                                                                                                                                                |
| `sop`          | string  | Required for `guide` only: skill name, including `zotero-research-workflow`.                                                                                                                                        |
| `profile`      | string  | Optional for `guide` only: profile (`general`, `natural-sciences`, `materials-chemistry`, `biomedicine`, `computing`, `engineering` or `social-sciences`); overrides the protocol profile.                          |
| `protocol`     | string  | Optional for `guide` only: ResearchQuestion id for workflow guidance.                                                                                                                                               |
| `activate`     | boolean | Optional for `guide` only: requires `protocol` and activates the saved protocol in the current turn after guide succeeds.                                                                                           |
| `scope`        | string  | Optional scope for `guide`/`list`/`read`, or destination for `record`; one of `session`, `workspace`, or `profile`, but `record` accepts only `session` or `workspace` (`profile` is rejected with `INVALID_ARGS`). |
| `sourceScope`  | string  | Optional for `promote` (only `session` or `workspace`; `profile` is rejected) or `import` (`session`, `workspace`, or `profile`).                                                                                   |
| `target`       | string  | Required for `list`/`read`: `list` accepts only `artifacts` or `sources` (`history` is rejected), while `read` accepts `artifacts`, `sources`, or `history`.                                                        |
| `id`           | string  | Required for `read`/`promote`/`import`: artifact or source id.                                                                                                                                                      |
| `revision`     | string  | Optional exact revision for `read` with `target="artifacts"` only, `promote`, or `import`; rejected for `read` with `history`/`sources`.                                                                            |
| `kind`         | string  | Optional for `guide`, optional filter for `list` with `target="artifacts"` only, and required artifact kind for `record`.                                                                                           |
| `status`       | string  | Required stage state for `record` only, or optional filter for `list` with `target="artifacts"` only.                                                                                                               |
| `stage`        | string  | Required SOP or workflow stage for `record` only, or optional filter for `list` with `target="artifacts"` only.                                                                                                     |
| `cursor`       | string  | Optional continuation cursor from the same query for `list` (`artifacts` or `sources`) or `read` (`artifacts` or `history`), omitted on the first page.                                                             |
| `limit`        | integer | Optional page size, 1-50 and 20 by default, for `list` (`artifacts` or `sources`) or `read` (`artifacts` or `history`).                                                                                             |
| `artifactId`   | string  | Required for `record` only: stable id to record.                                                                                                                                                                    |
| `parents`      | array   | Required for `record` only: prior revisions; empty for a new artifact.                                                                                                                                              |
| `inputs`       | array   | Required for `record` only: exact upstream revisions and optional row ids.                                                                                                                                          |
| `changes`      | array   | Required for `record` only: up to 50 row upserts or removals.                                                                                                                                                       |
| `gaps`         | array   | Required for `record` only: missing requirements or skip reasons.                                                                                                                                                   |
| `workflowPlan` | array   | Optional for `record` only: custom `ResearchQuestion` graph with up to 20 leaf-SOP stages.                                                                                                                          |
| `ref`          | string  | Optional for `list` with `target="sources"` only: source-list filter for an observed reference.                                                                                                                     |
| `sourceKind`   | string  | Optional for `list` with `target="sources"` only: source-list filter for the evidence kind.                                                                                                                         |
| `callId`       | string  | Optional for `list` with `target="sources"` only: source-list filter for the producing call ID.                                                                                                                     |

`guide` returns `domainProfile`, suggested fields, reading priorities and appraisal criteria. It resolves the explicit `profile` argument first, then `profile` stored on the ResearchQuestion `protocol` row, then `general`. The protocol row may also store `discipline`, `researchParadigm`, `appraisalCriteria` and `outputRequirements`. A guide with a protocol returns `capability`; composite guides attach capability to each stage. A coordinator guide without a protocol returns `availableComponents`. Capability results list component conditions, tools to check in the current agent scope, local fallbacks and write gates. Statuses are `not-checked`, `available`, `limited`, `unavailable` or `unknown`.

Use `list` with `target="artifacts"` to filter by kind, status or stage, or with `target="sources"` to filter by `ref`, `sourceKind` or `callId`. Use `read` with `target="history"` and an artifact ID to page older revisions. Parameter-only combinations (for example `list` with `target="history"`, `read` with `history`/`sources` and an inapplicable `revision`/`limit`/`cursor`, `record` with `scope="profile"`, `guide` with `activate` but no `protocol`, or a field that does not belong to the requested action or target) are rejected with `INVALID_ARGS` before any research state or durable store is accessed. Cursors bind scope, query shape and index revision; a stale or mismatched cursor is rejected with `INVALID_ARGS` after research state is read. Records are limited to 32 KiB and 50 changes. Large lists may return fewer rows than the requested maximum. Read a source by observed ID before quoting it. `promote` and `import` preserve revision relationships, full input ancestry and source records. For a manually reconstructed handoff, store `originalArtifactId`, `originalRevision` and `originalRowId` under a row with `origin="import"`. Workspace and Profile operations fail when the current Workspace or persistence service is unavailable.

### Example

```text
zotero_research(action="list", target="sources")
```

```text
zotero_research(action="promote", id="protocol-id", sourceScope="workspace")
```

## zotero_search

Output fields by result arm: `items`, `maximum`, `nextActions`, `nextOffset`, `normalizedQuery`, `offset`, `queryWasEmpty`, `returned`, `scope`, `supplemental`, `total`.
Search for items in the library. Supports metadata matching and full-text search.

### Parameters

| Parameter     | Type                           | Default             | Description                                                                                                                                                                             |
| ------------- | ------------------------------ | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `query`       | string                         | none                | Free-text query; omit it to browse all items                                                                                                                                            |
| `mode`        | `"metadata"` \| `"everything"` | `"metadata"`        | Search mode: `metadata` matches title/author/year; `everything` also searches the full-text index                                                                                       |
| `scope`       | object                         | `{kind: "library"}` | Search scope: `{kind:"library"}`, `{kind:"collection", refOrName}`, `{kind:"savedSearch", refOrName}`, or `{kind:"publications"}` (`publications` is personal library only)             |
| `library`     | object                         | none                | Target library: `{type:"user", id:0}` or `{type:"group", id}`; sets the context when `scope` is given a name                                                                            |
| `itemTypes`   | string[]                       | none                | Zotero item types (such as `journalArticle`), combined with OR                                                                                                                          |
| `tags`        | string[]                       | none                | Tag list; `tagMatch` decides how they combine                                                                                                                                           |
| `tagMatch`    | `"all"` \| `"any"`             | `"all"`             | Multi-tag matching: `all` is AND, `any` is OR (used with `tags`)                                                                                                                        |
| `excludeTags` | string[]                       | none                | Tags to exclude (NOT)                                                                                                                                                                   |
| `itemLevel`   | `"top"` \| `"all"`             | `"top"`             | Item level: `top` searches top-level items only; `all` also searches child items and attachments (`library`/`collection` scopes only; `publications` and saved searches serve one list) |
| `sort`        | string                         | `"dateModified"`    | Sort field: `dateModified`, `dateAdded`, `date`, `title`, `creator`                                                                                                                     |
| `direction`   | `"asc"` \| `"desc"`            | `"desc"`            | Sort direction                                                                                                                                                                          |
| `offset`      | integer                        | `0`                 | Pagination offset                                                                                                                                                                       |
| `limit`       | integer                        | `10`                | Page size: 1..`maxSearchResults` (default cap 20); larger values fail                                                                                                                   |

### Output

The returned object contains `normalizedQuery`, `queryWasEmpty`, `maximum`, `scope`, `items` (with ref, title, creatorSummary, authors, venue, year, itemType, parentRef, bestAttachmentRef, bestAttachmentType, attachmentSize, extra, citationKey, citationKeySource, citationKeyConflict, doi), `total`, `offset`, `returned`, `nextOffset`, and optional `nextActions` and `supplemental` (with note hits `{kind:"noteBody", items, scanned, truncated}`). The model search surface cannot access the trash; the library panel owns that scope. Native `citationKey` wins over a citekey in `extra`, and conflicts are explicit.

### Notes

On the initial query (offset 0) with a `library`, `publications`, or `collection` scope, the plugin scans note bodies and lists matching items in `supplemental.items`. `items` and `total` count primary result items only.

### Example

```text
zotero_search(query="transformer attention", mode="everything", tags=["deep-learning"], limit=5)
```

---

## zotero_get

Output fields by result arm: `abstract`, `abstractTruncated`, `annotations`, `attachments`, `bestAttachment`, `children`, `citationKey`, `citationKeyConflict`, `citationKeySource`, `collections`, `contentType`, `creators`, `date`, `doi`, `extra`, `extraFields`, `itemType`, `location`, `noteBody`, `notes`, `path`, `ref`, `relations`, `serverId`, `tags`, `title`, `url`, `venue`, `version`, `year`.
Read detailed metadata and related child content; resolve locations explicitly of a single paper or attachment.
`ref` is one string; pass multiple known items as `refs[]` to `zotero_get_batch`.

### Parameters

| Parameter    | Type                                        | Required | Description                                                                                                                                                                                                                 |
| ------------ | ------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ref`        | string                                      | ✓        | Item ref or attachment ref (`zotero://user/0/item/<KEY>` or `zotero://user/0/attachment/<KEY>`)                                                                                                                             |
| `include`    | `("notes"\|"annotations"\|"attachments")[]` | none     | Child content types to include (items include direct and annotations; attachments include their annotations)                                                                                                                |
| `fields`     | `"standard"` \| `"all"`                     | none     | Field scope: `standard` (default) returns the normalized field model; `all` adds `extraFields`                                                                                                                              |
| `locations`  | `"none"` \| `"best"` \| `"included"`        | none     | Default `none`: metadata only. `best` resolves the target attachment or item’s best attachment. `included` resolves returned attachments and requires `include:["attachments"]`; attachment refs accept only `none`/`best`. |
| `childPages` | object                                      | none     | Independent `{offset,limit}` windows for notes/annotations/attachments. Omitted kinds read all requested rows and full normalized bodies.                                                                                   |

### Output

Returns a detailed item or attachment object:

- `ref`, `itemType`, `title`;
- `creators`: list of creator objects (each with `creatorType`, plus optional `name`, `firstName`, `lastName`);
- `citationKey`: a separate first-class field, from Zotero's native value or parsed from `extra`; `citationKeySource` identifies its source and `citationKeyConflict` preserves both values when they disagree;
- `extra`: extra metadata (such as arXiv ID or PMID);
- `date`, `year`, `venue`, `doi`, `url`, `abstract`, `abstractTruncated`;
- `tags`, `collections`, `children`, `bestAttachment`, `relations`;
- `path` (a verified local disk path) and `contentType`; explicit location requests add `location` (`file`, `url`, or `unavailable` with a reason);
- the native extra fields `extraFields` when `fields="all"`;
- the requested child sets: `notes`, `annotations`, `attachments` (each with total, returned, items, completeness and, for explicit pages, offset/limit/nextOffset).

### Example

```text
zotero_get(ref="zotero://user/0/item/ABCD1234", include=["notes", "annotations", "attachments"])
```

---

## zotero_get_batch

Output fields by result arm: `counts`, `items`.
Read known item or attachment refs in input order. Each result reports success or failure independently; batches accept up to 50 unique refs with concurrency `max(1, min(8, graphConcurrency, maxInFlightRequests - 1))`, reserving an interactive-read slot when transport capacity permits. Use `zotero_get` for one ref and this tool for multiple refs.

### Parameters

| Parameter | Type     | Default      | Description                                                                                                                                                                                   |
| --------- | -------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `refs`    | string[] | none         | 1–50 unique item or attachment refs, returned in this order                                                                                                                                   |
| `fields`  | string   | `"standard"` | `standard` or `all`; the latter preserves unconsumed Zotero data fields                                                                                                                       |
| `include` | object   | none         | `children` includes notes, annotations, and attachments; `attachments` includes attachments only; `relations:true` includes relations; `bestAttachment` resolves the best attachment location |

For attachment refs, leave `include.children` and `include.attachments` false or omit them. The request is rejected before any network call when either option is enabled; send item and attachment refs in separate calls.

### Output

`{items, counts}`. `items` follows the input order; each result is `{ref, status:"ok", item}` or `{ref, status:"error", code, message, next?}`. `counts` contains `requested`, `succeeded`, and `failed`.

### Example

```text
zotero_get_batch(refs=["zotero://user/0/item/ABCD1234", "zotero://user/0/item/EFGH5678"], fields="standard")
```

---

## zotero_match_references

Output fields by result arm: `items`.
Reconcile BibTeX, DOI, or reference fields against the local Zotero library, using only the local library. Exact DOI matching pages through top-level item metadata once per call because Zotero quick search does not index DOI fields. Each call accepts up to 50 references. Only a unique high-confidence result is `matched`; weak or competing candidates are `ambiguous`, and citekey-source disagreements are `conflict`.

### Parameters

| Parameter          | Type     | Default | Description                                                                                                                 |
| ------------------ | -------- | ------- | --------------------------------------------------------------------------------------------------------------------------- |
| `references`       | object[] | none    | 1–50 entries with unique `inputId`; each needs a `doi` or `title`, and may include `bibKey`, `authors`, `year`, and `venue` |
| `includeFieldDiff` | boolean  | `false` | Include comparable title, DOI, year, author, and venue differences for unique matches                                       |

### Output

`{items}` follows the input order. Each row has `inputId` and `status`; incomplete search pages include `reason` and leave the row unmatched. Where available, `issues` identifies tied, low-confidence, incomplete, or citekey-conflicting results, and `candidateCount` counts discovered candidates, even when more exist than the preview returns. Matches and candidates include `ref`, `citationKey`, optional `citationKeySource`, title, authors, year, DOI, venue, match method, and confidence. `citationKeyConflict` shows both keys. `fieldDiff` reports comparable differences for reviewing Bib/TeX changes.

### Example

```text
zotero_match_references(references=[{inputId:"ref-1", bibKey:"doe2024", doi:"10.1000/example", title:"A Paper"}, {inputId:"ref-2", title:"Another Paper", authors:["Jane Doe"], year:2023}, {inputId:"ref-3", doi:"10.1000/third"}], includeFieldDiff=true)
```

---

## zotero_resolve_ambiguity

Output fields by result arm: `kind`, `items`.

When a local Zotero target needs a human decision, the plugin opens the host's choice card in the current root session. All candidates are reachable, with up to 5 options per page. A reference batch accepts 1–50 inputs and presents up to 5 single-choice questions together. Zotero supplies the candidates; the card shows collection paths, saved-search rules, bibliographic details, or PDF metadata. A unique verified target needs no answer.

### Parameters

| Parameter    | Type   | Use                                                                                                              |
| ------------ | ------ | ---------------------------------------------------------------------------------------------------------------- |
| `kind`       | string | Required: `collection`, `savedSearch`, `references`, or `pdfAttachment`.                                         |
| `name`       | string | Required only for `collection` or `savedSearch`: the target name.                                                |
| `library`    | object | Optional only for `collection` or `savedSearch`: personal or explicit group library; defaults to personal.       |
| `references` | array  | Required only for `references`: 1–50 fingerprints with unique `inputId` values, as in `zotero_match_references`. |
| `parentRef`  | string | Required only for `pdfAttachment`: the parent item ref.                                                          |
| `purpose`    | string | Optional only for `pdfAttachment`: context for choosing a version, up to 512 characters.                         |

`items` is returned in input order. Each `status` is `selected`, `notFound`, `needsEvidence`, `skipped`, `cancelled`, or `stale`. A success includes `ref` and `selection` (`unique` or `user`); an unresolved row can include `reason`. Reference rows can also include `inputId`, `matchStatus`, `confidence`, `issues`, and `citationKey` (`source`, `value`, `native`, `extra`). A user designation preserves the machine match verdict. For references, Other accepts one `DOI:`, `Title:`, `Authors:` (semicolon-separated), `Year:`, or `Venue:` field per line. This reruns discovery; it cannot supply a selected ref.

Use the complete `ref` in the original operation. PDF selection reads local Zotero and local files; it never downloads a link or submits parsing. Unverified page counts or byte sizes have an explicit reason. A selection grants no write permission. Missing answerers, invalid responses, expiry, and transport faults are structured errors. Delegated agents return decisions that need a human to the root session.

### Examples

```text
zotero_resolve_ambiguity(kind="collection", name="Reviews")
zotero_resolve_ambiguity(kind="savedSearch", name="To read")
zotero_resolve_ambiguity(kind="references", references=[{inputId:"r1", title:"A Paper"}])
zotero_resolve_ambiguity(kind="pdfAttachment", parentRef="zotero://user/0/item/ABCD1234", purpose="Published version")
```

## zotero_retrieve

Output fields by result arm: `artifact`, `attachmentContentType`, `attachmentRef`, `attachments`, `coverage`, `evidence`, `fulltext`, `mode`, `noMatch`, `queryTerms`, `rankedRoutes`, `ref`, `sourcesSkipped`, `textFormat`, `truncated`.
Two mutually exclusive modes. `evidence`: extract query-relevant passages from one paper's multiple sources and rank them (lexical BM25; with the enrichment component's local semantic ranking on, a lexical and a semantic route fuse by RRF, each passage labeled with `matchKind`). `fulltext`: read one document (bounded by `maxFulltextChars`) in character windows; parsed Markdown is preferred and Zotero index text is the fallback. `complete=true` reads the whole bounded document in one call and returns its text or a whole-document spill handle; otherwise the read proceeds in source-order character windows.

### Parameters

| Parameter          | Type     | Default    | Description                                                                                                                                                                                                                                                                                         |
| ------------------ | -------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`             | string   | `evidence` | Read mode; omitted means `evidence`. `evidence` ranks passages against the query. `fulltext` reads one document in paged character windows; each window rereads the source, so expect about `ceil(totalChars/maxChars)` source reads. The first window may include a whole-document spill reference |
| `ref`              | string   | none       | `evidence` mode: item ref                                                                                                                                                                                                                                                                           |
| `query`            | string   | none       | `evidence` mode: ranking keywords, limited to 2,000 characters; longer input is refused before reading.                                                                                                                                                                                             |
| `queryVariants`    | string[] | none       | `evidence` mode: up to 4 alternative phrasings (synonyms or field terminology), each limited to 2,000 characters; each is ranked separately and a passage keeps its best score.                                                                                                                     |
| `sources`          | string[] | all 4      | `evidence` mode: retrieval sources `annotation`, `note`, `abstract`, `fulltext`                                                                                                                                                                                                                     |
| `passages`         | integer  | `4`        | Passage count: 1..`maxEvidencePassages`; larger values fail                                                                                                                                                                                                                                         |
| `attachmentPolicy` | string   | `"best"`   | `evidence` mode: full-text attachment policy `best`, `allIndexed`, `specified`                                                                                                                                                                                                                      |
| `attachmentRefs`   | string[] | none       | `evidence` mode, for `attachmentPolicy="specified"`: attachment refs                                                                                                                                                                                                                                |
| `source`           | object   | none       | `fulltext` mode: exactly one source. `kind="ref"` selects a Zotero attachment by `ref`; `kind="artifactId"` selects a stored parsed artifact by its 64-character lowercase hex id (a malformed id is an invalid-argument error)                                                                     |
| `complete`         | boolean  | none       | `fulltext` mode: read the whole bounded document in one call; the result is the complete text or a whole-document `spillRef` handle. Mutually exclusive with `start`, `maxChars`, `continuation`, and `consistency`                                                                                 |
| `start`            | integer  | `0`        | `fulltext` mode: character offset of this window                                                                                                                                                                                                                                                    |
| `maxChars`         | integer  | none       | `fulltext` mode: characters per window, defaulting to and bounded by `fulltextWindowChars`                                                                                                                                                                                                          |
| `continuation`     | string   | none       | `fulltext` mode: the token the previous window returned; required when `start > 0`. A changed source or parse generation is refused                                                                                                                                                                 |
| `consistency`      | string   | none       | `fulltext` windows only. Pass `"snapshot"` on the first and every subsequent window to reuse the first authorized text in this session.                                                                                                                                                             |

### Output

The returned structure contains `mode`. `evidence` mode carries `ref`, `attachmentRef`, `attachmentContentType`, `coverage`, `attachments`, `evidence` (passage list, each with source, sourceRef, attachmentRef, text, chunkIndex, chunkCount, comment, pageLabel, `matchKind`, matchedFields), `truncated`, `sourcesSkipped`, `queryTerms`, `rankedRoutes`, and `noMatch`. `fulltext` mode carries only `mode` and `fulltext` (`sourceKind`, `sourceLabel`, `item`, `attachmentContentType`, `textFormat`, `artifact`, `coverage`, `totalChars`, `inputTruncated`, `start`, `end`, `text`, `isTruncated`, `nextStart`, `continuation`, `consistency`, `attachmentRef`, `spillRef`, `spillAvailable`).

### Notes

- `matchKind` gives the reason a passage returned: `lexical` (the passage text carries the query's words and may be quoted as such), `semantic` (meaning only, not quoted as containing the query's terms), `hybrid` (both);
- In the default current-source mode, each local attachment window verifies attachment metadata and, for a child attachment, its parent (1–2 metadata reads per window). Use `complete=true` to avoid paging. If the source, text, or artifact generation changes during continuation, restart after `ZOTERO_SOURCE_PAGE_STALE`.
- A snapshot preserves the first bounded document, its UTF-16 offsets, and its provenance for up to ten minutes. Continue in the same tool session with `consistency: "snapshot"`, `start: nextStart`, and `continuation`. Expired, evicted, and revoked tokens return `ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED`. Start a new read at `start=0`.
- Only `annotation` sources carry a page label (`pageLabel`); full-text passages give no page numbers;
- Unavailable or unindexed sources are recorded in `sourcesSkipped`; `noMatch` is `no-overlap` (no passage among the read sources matched the query) or `no-sources` (the item offered no rankable passage); it describes this query against the sources this call read;
- Annotation content ranks the highlighted text and the user comment together, and `matchedFields` marks whether the match came from `text` or `comment`; a semantic hit names no field (the wording does not overlap);
- Under the multi-attachment policies, unindexed attachments are marked `unindexed` and attachments that were not read are marked `unread`;
- `complete=true` reads the whole bounded document in one call: a document within the delivery budget returns its complete text; a larger one returns a whole-document `spillRef` handle from the host spill store, with `text` empty and `spillAvailable: true`. Without `complete`, start at `start=0` and follow `nextStart` with the `continuation` token the previous window returned until `isTruncated` is false; `start > 0` requires the token, and changes to source identity, character length, or text digest refuse continuation to ensure generation consistency. `totalChars`, `start`, `end`, and `nextStart` count UTF-16 code units, with window boundaries preserving surrogate pairs. A one-unit request starting at a pair returns its two units. Concatenating windows in order yields the complete document. `textFormat` `markdown` comes from a parsed artifact, while `text` comes from Zotero's index. `inputTruncated: true` means the document was cut to `maxFulltextChars`, so the windows cover that bounded portion. When a `source.kind="ref"` read misses a parsed artifact, it uses Zotero index text; a `source.kind="artifactId"` miss fails explicitly. A parsed-artifact window carries no `coverage`; an index-text window carries Zotero's own indexing coverage. For a long document with more windows, the first window includes `spillRef` (`locator`, `bytes`, `retrievalHint`) and `spillAvailable: true` when the host provides spill storage. The handle exposes the complete bounded text once. The default window and delivery budgets fit inline; larger windows or lower inline budgets can select file delivery, preserving the complete window and continuation position. Reads use the selected source; parsing and file transfers are separate operations.

### Example

```text
zotero_retrieve(mode="evidence", ref="zotero://user/0/item/ABCD1234", query="attention mechanism", sources=["annotation", "fulltext"], passages=6)
zotero_retrieve(mode="fulltext", source={kind: "ref", ref: "zotero://user/0/attachment/EFGH5678"}, start=0)
zotero_retrieve(mode="fulltext", source={kind: "ref", ref: "zotero://user/0/attachment/EFGH5678"}, consistency="snapshot", start=0)
zotero_retrieve(mode="fulltext", source={kind: "ref", ref: "zotero://user/0/attachment/EFGH5678"}, complete=true)
```

---

## zotero_search_parsed

When the optional `dsh-zotero/enrichment` component is enabled, search committed MinerU Markdown for lexical evidence passages.

### Parameters

| Parameter       | Type     | Default | Description                                                                                                                                      |
| --------------- | -------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `query`         | string   | none    | Evidence question, up to 2,000 characters (required)                                                                                             |
| `queryVariants` | string[] | none    | Up to three alternate phrasings of the same question                                                                                             |
| `scope`         | object   | none    | `library` takes a personal or group `library`, `collection` takes a collection `ref`, and `artifacts` takes 1–60 opaque `artifactIds` (required) |
| `limit`         | integer  | `20`    | 1–60 total passages, up to three per source                                                                                                      |

### Output

Output fields by result arm: `query`, `queryTerms`, `coverage`, `passages`.

Coverage describes the stored parsed artifacts in scope. Its `status` is `complete`, `partial`, or `unavailable`. Complete coverage can yield zero matches. Passages carry verbatim text, heading path, half-open UTF-16 offsets, artifact ID, fingerprint, parser generation and Zotero refs where available. Use `zotero_retrieve` with the artifact ID to read the surrounding text. Search verifies the local attachment state and streams a SHA-256 check of the local PDF when binding a legacy ref without an instance qualifier. A linked attachment is checked with a credential-free HEAD request, and a hit reads the stored artifact.

### Example

```text
zotero_search_parsed(query="flood risk", scope={kind: "library", library: {type: "user", id: 0}})
```

---

## zotero_export

Output fields by result arm: `citations`, `format`, `items`, `jobId`, `kind`, `locale`, `message`, `outputFile`, `outputFileDiff`, `outputFileOperation`, `resultSessionId`, `style`, `text`, `timeoutMs`.
Pass a non-empty `outputFile` to write bibliography, translator, or `csv` text (`citation` rejects it). The Harness filesystem resolves the path against the calling session’s current directory and writes it under that session’s sandbox policy. Before writing, the target passes the mounted host `fs/write-intent` policy; a read-before-write or version-observation policy, for example, refuses to overwrite an unread or changed file. A successful write emits an `fs/observed` observation, letting the host capture the workspace change. Write failures fail the tool or job. The result also reports `outputFileOperation` (`create`/`update`) and, when a before-image is available, `outputFileDiff` with line-level `added`/`removed` counts (omitted when the provider supplies no before-image). When the calling Session uses a remote execution host (`workingDirectory.host(session)` is non-empty), `outputFile` is checked before queueing and again before writing, and fails with `TOOL_CONTEXT_UNAVAILABLE` because the local filesystem cannot write that host's workspace. Foreground, background, and promoted jobs finish after writing and required internal persistence when oversized or background. Writing the file is not a session delivery: when the file should join the session’s declared deliverables, the model calls the Harness `present` tool with that path.

Generate formatted citations or export data files.

Every export format requires unique item identities. The same library and key is a duplicate even when one ref carries server qualification and the other does not; duplicates are refused before any request.

### Parameters

| Parameter           | Type     | Default                          | Description                                                                                                     |
| ------------------- | -------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `refs`              | string[] | none                             | Item ref list (required; one call is bounded by the config-file field `maxExportRefs`, default 50)              |
| `format`            | string   | none                             | Export format: `citation`, `bibliography`, `bibtex`, `biblatex`, `ris`, `csljson`, `csv` (required)             |
| `style`             | string   | config value                     | CSL style identifier (citation and bibliography only)                                                           |
| `locale`            | string   | config value (default `"en-US"`) | CSL locale (citation and bibliography only; defaults to the configured `defaultLocale`)                         |
| `outputFile`        | string   | none                             | Optional session-workspace path that receives the bibliography, translator, or CSV text (`citation` rejects it) |
| `run_in_background` | boolean  | `false`                          | Start a background job when enabled and a jobs service is mounted                                               |

`run_in_background: true` returns `INVALID_ARGS` when the deployment setting disables background execution and `TOOL_CONTEXT_UNAVAILABLE` when the host lacks a jobs service.

### Output

When the foreground call finishes synchronously:

- `citation`: `{citations: [{ref, text}]}`;
- `bibliography`: `{text}`;
- `bibtex` / `biblatex` / `ris` / `csljson`: `{text, items: [{ref, citationKey, exportKey, title, entryIndex, start, end}]}`; `citationKey` is Zotero's native/extra citekey, while `exportKey` is the translator-generated entry key;
- `csv`: `{text}` (Zotero's own whole-table export, with no per-document entries).

`start` and `end` define a nonempty span in UTF-16 code units and appear together. CSL JSON uses `entryIndex`; an unlocated item retains its ref.

When it runs in the background (or is promoted automatically after the foreground wait times out):
Returns `{kind: "background", jobId}` or `{kind: "promoted", jobId, timeoutMs, message}`. Job progress shows in the Web session header and the logs, and the result is written to the job artifact when done.

### Notes

- Total refs are bounded by the config-file field `maxExportRefs` (default 50). The six formats other than `citation` (`bibliography`, `bibtex`, `biblatex`, `ris`, `csljson`, `csv`) take at most 50 items per call; exceeding this returns an error;
- `citation` is the only format that batches: above 50 refs it sends requests in groups of 50. The config-file field `maxExportRefs` also defaults to 50, so batching only happens after that field is raised above 50 in the configuration file;
- `bibtex`, `biblatex`, and `ris` make one translator request and one bounded metadata request, locating entries by item key or metadata fingerprint. `csljson` fetches item metadata and per-item translations in one bounded request and assembles the requested records in Zotero response order. An item that exists but yields no translation keeps a `ref`-only entry. A failed verification request, a missing requested item, or cancellation fails the export;
- A single export only accepts refs from the same library; mixed cross-library exports are not supported.

### Example

```text
zotero_export(refs=["zotero://user/0/item/ABCD1234", "zotero://user/0/item/EFGH5678"], format="bibtex")
zotero_export(refs=["zotero://user/0/item/ABCD1234", "zotero://user/0/item/EFGH5678"], format="bibtex", run_in_background=true)
```

---

## zotero_browse

Output fields by result arm: `items`, `kind`, `library`, `libraryVersion`, `maximum`, `nextOffset`, `offset`, `returned`, `serverId`, `total`.
Browse library structure and taxonomy metadata. Supports paged queries.

### Parameters

| Parameter       | Type    | Default                 | Description                                                                                                                     |
| --------------- | ------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `kind`          | string  | none                    | Browse category: `libraries`, `collections`, `savedSearches`, `tags`, `itemTypes`, `itemFields` (required)                      |
| `library`       | object  | `{type: "user", id: 0}` | Target library (for collections, savedSearches, tags)                                                                           |
| `parentRef`     | string  | none                    | `collections` only: parent collection ref; omit it to list top-level collections                                                |
| `tagScope`      | string  | none                    | `tags` only: counting scope, supporting `library`, `collection`, `publications` (`publications` personal library only)          |
| `tagCollection` | string  | none                    | `tags` with `tagScope="collection"`: collection ref or exact name                                                               |
| `itemLevel`     | string  | `"top"`                 | Scoped `tags` only: `top` counts paper items only; `all` also counts child items (`library`/`collection` scopes only)           |
| `itemQuery`     | string  | none                    | Scoped `tags` only: count tags only on items matching this query                                                                |
| `itemQueryMode` | string  | `"titleCreatorYear"`    | Scoped `tags` only: item query mode for `itemQuery`, supporting `titleCreatorYear` or `everything` (default `titleCreatorYear`) |
| `itemType`      | string  | none                    | `itemFields` only: item type name for querying fields and creator types                                                         |
| `q`             | string  | none                    | Substring filter for tag names                                                                                                  |
| `match`         | string  | `"contains"`            | Tag filter match mode: `contains` or `startsWith`                                                                               |
| `offset`        | integer | `0`                     | Pagination offset                                                                                                               |
| `limit`         | integer | `20`                    | Page size: 1..`maxBrowseResults` (default cap 50); larger values fail                                                           |

### Output

Every browse result contains `kind`, `items`, `total`, `offset`, `returned` and configured `maximum`, plus `nextOffset` when another page exists. Collections and saved searches also include `libraryVersion`. The card displays a prefix of complete rows within its row and byte budgets and reports omitted rows; this does not trim the canonical page delivered to the model.

Each `kind` returns the matching structured array:

- `libraries`: `{library, name}`
- `collections`: `{ref, name, parentRef?, path, depth, childCount?, itemCount?}` (`childCount` and `itemCount` are Zotero's own counts of direct sub-collections and direct items; omitted when unreported, and `childCount: 0` confirms a childless collection)
- `savedSearches`: `{ref, name, conditions?}`
- `tags`: `{tag, count?}`
- `itemTypes`: `{itemType, localized?}`
- `itemFields`: `{field, localized?}` or `{creatorType, localized?}`

Collection and saved-search results also carry a top-level `libraryVersion` taken from a valid `Last-Modified-Version` response header; a missing or malformed version fails the call.

### Example

```text
zotero_browse(kind="collections", library={type:"group", id:42}, limit=20)
zotero_browse(kind="tags", q="review", match="contains")
```

---

## zotero_changes

Output fields by result arm: `changed`, `cursor`, `deleted`, `fromVersion`, `jobId`, `kind`, `library`, `libraryChanged`, `message`, `resultSessionId`, `serverId`, `timeoutMs`, `totals`, `truncated`, `unobservable`, `versionUnavailable`.
Read incremental update and deletion records of the library based on local transaction versions.

### Parameters

| Parameter           | Type     | Default                 | Description                                                                                            |
| ------------------- | -------- | ----------------------- | ------------------------------------------------------------------------------------------------------ |
| `library`           | object   | `{type: "user", id: 0}` | Target library identifier                                                                              |
| `since`             | object   | none                    | Starting cursor `{serverId, library, version, include, unserved}`; omit it to get the initial baseline |
| `include`           | string[] | all except fulltext     | Monitored kinds: `items`, `collections`, `savedSearches`, `fulltext`, `deleted`                        |
| `run_in_background` | boolean  | `false`                 | Start a background job when enabled and a jobs service is mounted                                      |

`run_in_background: true` returns `INVALID_ARGS` when the deployment setting disables background execution and `TOOL_CONTEXT_UNAVAILABLE` when the host lacks a jobs service.

### Output

When the foreground wait budget expires, execution continues in the background and returns `kind="promoted"`, `jobId`, `message` and `timeoutMs`. Read the final result through `job_output`. Explicit background submission returns `kind="background"`; neither receipt contains the completed business result.

A synchronous foreground call returns:
`{library, serverId?, fromVersion?, cursor?, libraryChanged?, versionUnavailable?, changed, deleted?, totals?, unobservable?, truncated?}`.

- `changed`: changed objects by resource type (`items`, `childItems`, `trashedItems`, `collections`, `savedSearches`, `fulltextAttachments`);
- `include:["fulltext"]` reads the current fulltext index listing (`/fulltext?since=0`) and returns each attachment's index version. It is independent of the library transaction cursor and does not identify when an attachment was reindexed.
- `deleted`: keys or tag names of deleted entries;
- `cursor`: returned only when the current batch was read completely and no concurrent write happened during the read; use it for later incremental requests. `cursor.include` contains only the resource classes the active Zotero build actually supports tracking; classes with no matching endpoint (such as older builds lacking the `/deleted` route) are recorded in `cursor.unserved`, are not counted toward coverage claims, and can still be passed back as-is in later incremental requests;
- `unobservable`: names the resource classes that cannot be observed because of version or endpoint limits, plus the reason. A missing endpoint (`not-served`) does not stop cursor generation; an unsupported key range (`range-not-covered`) or a read failure (`unreadable`) suppresses the cursor for the current batch, so advancing the cursor never skips change rows that were not read successfully.

Each `changed` / `deleted` resource list returns at most the config-file field `maxChangesResults` rows (default 50), including in the canonical result the model receives. `totals` retains true counts and `truncated` marks a capped list. A cursor is issued only after the complete upstream version map is read; the row cap bounds the model-visible list only and does not affect cursor issuance.

A large version range can exceed the config-file field `maxResponseBytes` and fail with `ZOTERO_RESPONSE_TOO_LARGE`, without returning a new cursor. To retain that range, increase the response-byte budget in the configuration file and retry the original `since`. Omitting `since` only creates a current baseline and does not recover intervening changes; complete a full resynchronization before using that new baseline for later increments.

### Example

```text
zotero_changes()
zotero_changes(since={serverId: "server1", library: {type: "user", id: 0}, version: 1234, include: ["items", "deleted"], unserved: []}, include=["items", "deleted"])
```

---

## zotero_create_note

Output fields by result arm: `collections`, `committed`, `completedRefs`, `feedback`, `key`, `kind`, `libraryVersion`, `parentItem`, `parentRef`, `reason`, `ref`, `retryable`, `serverId`, `stage`, `sourceRefs`, `tags`, `version`.
Create a standalone research note or a child note under a given item.

### Supported Markdown syntax

The input `markdown` is converted before writing into the restricted HTML whitelist that Zotero 7+ supports natively (unknown syntax degrades safely to literal text):

- Paragraphs and headings: blank lines separate paragraphs, and soft-wrapped lines join with spaces; ATX `#` to `####` headings are supported (five or more hashes stay literal text);
- Emphasis and highlights: `**bold**`, `*italic*` (underscores `_` stay literal to protect variable names); `==highlight==` becomes `<mark>`;
- Math: single-line or multi-line `$$...$$` blocks become `<math-display>`, inline `$formula$` becomes `<math-inline>` (rendered by native KaTeX; formula internals are protected from emphasis markup, and currency amounts such as `$100` are skipped automatically);
- Lists and task lists: `-`/`*` unordered lists and `1.`/`1)` ordered lists; `- [ ]` unchecked and `- [x]` checked task lists (rendered as native lists with checkbox controls and a `task-list` class name, with nesting support);
- Code: inline `` `code` `` and ``` fenced code blocks (special characters escaped inside, with no formatting applied);
- Quotes and tables: `>` quote paragraphs; pipe tables with a `---` separator row (the row follows GFM rules for header alignment: missing cells are padded, extra cells are dropped, and the column count follows the header);
- Links and rules: `[text](url)` (limited to the `https://`, `http://`, and `zotero://` schemes); `---` and `***` horizontal rules.

### Parameters

| Parameter     | Type     | Required | Description                                                                                                                                                             |
| ------------- | -------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `parentItem`  | string   | none     | Parent item ref; omit it for a standalone note. During streaming generation, metadata fields should come before `markdown`                                              |
| `collections` | string[] | none     | Collection refs or names (standalone notes only; child notes inherit the parent item's collections)                                                                     |
| `tags`        | string[] | none     | Tags to attach to the note                                                                                                                                              |
| `sourceRefs`  | string[] | none     | Source item refs to relate, written as `dc:relation` links (personal and group library items supported; group items map to `http://zotero.org/groups/<id>/items/<key>`) |
| `markdown`    | string   | ✓        | Note body in Markdown (character cap from `writeNoteMaxChars`, default 65536)                                                                                           |

### Output

- Created: `{kind: "applied", ref, key, version, parentItem?, collections, tags, sourceRefs, libraryVersion, serverId?}`;
- Declined by the user on the plan card: `{kind: "declined"}`;
- Write submitted but state unverified: `{kind: "committed-unverified", committed: true, retryable: false, reason}`.

### Example

```text
zotero_create_note(parentItem="zotero://user/0/item/ABCD1234", tags=["review"], markdown="## Methodology\n- Key point 1\n- Key point 2")
```

---

`committed-unverified` means the write may already have committed. Do not retry it; first reconcile Zotero’s final state using the receipt’s ref, key or server facts.

## zotero_update_item_tags

Output fields by result arm: `added`, `committed`, `completedRefs`, `feedback`, `key`, `kind`, `libraryVersion`, `parentRef`, `reason`, `ref`, `removed`, `retryable`, `serverId`, `stage`, `tags`, `unchanged`, `version`.
Add and remove an item's tags in one call. Read, merge, write: `add` and `remove` both take effect, existing tags keep their type (colored or automatic), and `remove` wins for an existing tag named in both lists.

### Parameters

| Parameter | Type     | Required | Description                                                          |
| --------- | -------- | -------- | -------------------------------------------------------------------- |
| `ref`     | string   | ✓        | Target item ref (`zotero://user/0/item/<KEY>`)                       |
| `add`     | string[] | none     | Tags to add; they merge with existing tags, and duplicates collapse  |
| `remove`  | string[] | none     | Tags to remove, matched exactly; names that do not exist are ignored |

`add` and `remove` together need at least one entry (bounded by `writeListMaxItems`, default 50), otherwise the call is refused.

### Output

- Something changed: `{kind: "applied", ref, version, tags, added, removed, unchanged: false, libraryVersion, serverId?}`;
- Nothing changed: `{kind: "applied", ..., unchanged: true}`, with no PATCH sent and `version` being the version that was read;
- Declined on the plan card: `{kind: "declined"}`.

An unverifiable submitted write returns `{kind: "committed-unverified", committed: true, retryable: false, reason, key?, ref?, version?, libraryVersion?, serverId}`. Treat it as committed and reconcile it in Zotero; do not retry.

### Example

```text
zotero_update_item_tags(ref="zotero://user/0/item/ABCD1234", add=["deep-learning", "close-reading"], remove=["to-read"])
```

---

## zotero_update_item_collections

Output fields by result arm: `added`, `collections`, `committed`, `completedRefs`, `feedback`, `key`, `kind`, `libraryVersion`, `parentRef`, `reason`, `ref`, `removed`, `retryable`, `serverId`, `stage`, `unchanged`, `version`.
Join and leave collections for an item in one call. Collection arguments may be `zotero://user/0/collection/<KEY>` refs or exact names (`zotero_browse` lists them); a name that fails to resolve fails before any write.

Before approval, reads the target and refuses child items, which inherit their parent’s collections. Execution reads again after approval and writes under the current version.

### Parameters

| Parameter | Type     | Required | Description                                                              |
| --------- | -------- | -------- | ------------------------------------------------------------------------ |
| `ref`     | string   | ✓        | Target item ref                                                          |
| `add`     | string[] | none     | Collection refs or exact names to join                                   |
| `remove`  | string[] | none     | Collection refs or exact names to leave; missing memberships are ignored |

`add` and `remove` together need at least one entry (bounded by `writeListMaxItems`), otherwise the call is refused.

### Output

- Something changed: `{kind: "applied", ref, version, collections, added, removed, unchanged: false, libraryVersion, serverId?}`;
- Membership already matched: `{kind: "applied", ..., unchanged: true}`, with no PATCH sent;
- Declined on the plan card: `{kind: "declined"}`.

An unverifiable submitted write returns `{kind: "committed-unverified", committed: true, retryable: false, reason, key?, ref?, version?, libraryVersion?, serverId}`. Treat it as committed and reconcile it in Zotero; do not retry.

### Example

```text
zotero_update_item_collections(ref="zotero://user/0/item/ABCD1234", add=["Methodology"], remove=["Old collection"])
```

---

## zotero_create_collection

Output fields by result arm: `committed`, `completedRefs`, `feedback`, `key`, `kind`, `libraryVersion`, `name`, `parentRef`, `reason`, `ref`, `retryable`, `serverId`, `stage`, `version`.
Create a collection, either top-level or under a parent collection.

Before approval, reads the parent and complete sibling listing and refuses an existing name. Execution checks again after approval to catch a sibling created during review.

### Parameters

| Parameter | Type   | Required | Description                                                                                                      |
| --------- | ------ | -------- | ---------------------------------------------------------------------------------------------------------------- |
| `name`    | string | ✓        | New collection name (non-blank); a same-name sibling refuses this write                                          |
| `parent`  | string | none     | Parent collection: a `zotero://user/0/collection/<KEY>` ref or an exact name; omit it for a top-level collection |

### Output

- Created: `{kind: "applied", ref, key, version, name, parentRef?, libraryVersion, serverId?}`;
- Creation committed but the saved state cannot be verified: `{kind: "committed-unverified", committed: true, retryable: false, reason: "saved-state-unverified" | "commit-unknown" | "receipt-unknown", ...}`, **not retryable**; check by key/ref in Zotero;
- Declined on the plan card: `{kind: "declined"}`.

### Example

```text
zotero_create_collection(name="Field notes", parent="Methodology")
```

---

## zotero_delete_collection

Output fields by result arm: `committed`, `completedRefs`, `deleted`, `feedback`, `key`, `kind`, `libraryVersion`, `parentRef`, `reason`, `ref`, `retryable`, `serverId`, `stage`, `version`.
Delete a collection. **Irreversible**: the collection's organization is removed, the items stay in the library, and child collections are deleted along with the parent. The plan card first lists the collection's direct item count and its descendant collection total across every level (a failed read at any level stops preflight before deletion approval), and the delete carries the library version read before it.

### Parameters

| Parameter    | Type   | Required | Description                                                                     |
| ------------ | ------ | -------- | ------------------------------------------------------------------------------- |
| `collection` | string | ✓        | Collection to delete: a `zotero://user/0/collection/<KEY>` ref or an exact name |

### Output

- Deleted: `{kind: "deleted", ref, key, deleted: true, libraryVersion, serverId?}`;
- Declined on the plan card: `{kind: "declined"}`.

An unverifiable submitted write returns `{kind: "committed-unverified", committed: true, retryable: false, reason, key?, ref?, version?, libraryVersion?, serverId}`. Treat it as committed and reconcile it in Zotero; do not retry.

### Example

```text
zotero_delete_collection(collection="Field notes")
```

---

## zotero_create_item

Output fields by result arm: `collections`, `committed`, `completedRefs`, `feedback`, `itemType`, `key`, `kind`, `libraryVersion`, `parentRef`, `reason`, `ref`, `retryable`, `serverId`, `stage`, `tags`, `title`, `version`.
Create a paper item from a closed field set. Zotero's `POST /items` only accepts Zotero item JSON, so there is no BibTeX/CSL-JSON intake: fields are assembled one by one.

### Parameters

| Parameter          | Type     | Required | Description                                                                                                   |
| ------------------ | -------- | -------- | ------------------------------------------------------------------------------------------------------------- |
| `itemType`         | string   | ✓        | Item type: `webpage`, `journalArticle`, `book`, `conferencePaper`, `report`, `thesis`, `document`, `preprint` |
| `title`            | string   | none     | Title; at least one of `title` and `url` must be given                                                        |
| `url`              | string   | none     | Link; at least one of `title` and `url` must be given                                                         |
| `date`             | string   | none     | Publication date (in Zotero's stored form)                                                                    |
| `doi`              | string   | none     | DOI (written to the `DOI` field)                                                                              |
| `abstractNote`     | string   | none     | Abstract                                                                                                      |
| `publicationTitle` | string   | none     | Journal / proceedings / site name                                                                             |
| `creators`         | object[] | none     | Each entry has `creatorType`, plus `name` or a `firstName`/`lastName` pair                                    |
| `tags`             | string[] | none     | Tags written right after creation                                                                             |
| `collections`      | string[] | none     | Collection refs or exact names to join                                                                        |

### Output

- Created: `{kind: "applied", ref, key, version, itemType, title?, tags, collections, libraryVersion, serverId?}`;
- Committed but state unverified: `{kind: "committed-unverified", committed: true, retryable: false, reason: "saved-state-unverified" | "commit-unknown" | "receipt-unknown", ...}`, **not retryable**;
- Declined on the plan card: `{kind: "declined"}`.

### Example

```text
zotero_create_item(itemType="journalArticle", title="Attention Is All You Need", date="2017", doi="10.48550/arXiv.1706.03762", creators=[{"creatorType": "author", "name": "Vaswani, Ashish"}])
```

---

## zotero_update_note

Output fields by result arm: `committed`, `completedRefs`, `feedback`, `key`, `kind`, `libraryVersion`, `parentRef`, `reason`, `ref`, `retryable`, `serverId`, `stage`, `version`.
Replace an existing Zotero note body with Markdown. The domain reads the note version before writing and converts the Markdown to Zotero-safe HTML in the PATCH; the target must have `itemType="note"`.

Standalone notes and child notes are both supported, and reading a version does not require the child object to carry collection fields. Both create and update check the original Markdown against `writeNoteMaxChars` before approval, counted by JavaScript string length including whitespace and markup, without automatic truncation.

Before approval, reads the target and verifies its type, refusing non-notes. Execution reads again after approval and checks the type and version.

### Parameters and output

| Parameter  | Type   | Required | Description       |
| ---------- | ------ | -------- | ----------------- |
| `ref`      | string | ✓        | Note item ref     |
| `markdown` | string | ✓        | New Markdown body |

Success returns `{kind: "applied", ref, version, libraryVersion, serverId?}`; a declined plan card returns `{kind: "declined"}`, and a version conflict returns `ZOTERO_WRITE_CONFLICT`.

An unverifiable submitted write returns `{kind: "committed-unverified", committed: true, retryable: false, reason, key?, ref?, version?, libraryVersion?, serverId}`. Treat it as committed and reconcile it in Zotero; do not retry.

### Example

```text
zotero_update_note(ref="zotero://user/0/item/NOTE1234", markdown="## Summary\n- first point")
```

---

## zotero_update_collection

Output fields by result arm: `committed`, `completedRefs`, `feedback`, `key`, `kind`, `libraryVersion`, `name`, `parentRef`, `reason`, `ref`, `retryable`, `serverId`, `stage`, `version`.
Update a collection's name or parent collection. The write is refused when neither `name` nor `parent` is given, when the name is blank, when the target does not exist, when the parent does not belong to the personal library, or when the version precondition fails; omitting `parent` keeps the current parent, and a native caller may pass `null` to move it to the top level.

### Parameters and output

| Parameter    | Type   | Required | Description               |
| ------------ | ------ | -------- | ------------------------- |
| `collection` | string | ✓        | Collection ref            |
| `name`       | string | none     | New name                  |
| `parent`     | string | none     | New parent collection ref |

Success returns `{kind: "applied", ref, version, libraryVersion, serverId?}`; a declined plan card returns `{kind: "declined"}`.

An unverifiable submitted write returns `{kind: "committed-unverified", committed: true, retryable: false, reason, key?, ref?, version?, libraryVersion?, serverId}`. Treat it as committed and reconcile it in Zotero; do not retry.

### Example

```text
zotero_update_collection(collection="zotero://user/0/collection/COLL0001", name="Field notes (2026)")
```

---

## zotero_restore_items

Output fields by result arm: `failed`, `feedback`, `kind`, `restored`, `serverId`, `stage`, `unverified`.
Restore selected items from the personal library Trash. Each object's version is read and written to `deleted: 0` in dependency-ordered native batches (PATCH for a single object), success or failure is settled item by item, and one call takes at most 50 items.

### Parameters and output

| Parameter | Type     | Required | Description          |
| --------- | -------- | -------- | -------------------- |
| `refs`    | string[] | ✓        | Item refs to restore |

Output is `{kind: "restored" | "partial" | "failed", restored, unverified, failed, serverId?}`. `kind: "restored"` means every graph is restored or already live; `kind: "partial"` includes failed or unverified outcomes; `kind: "failed"` means every operation was explicitly refused. Version conflicts are recorded in `failed`, and unknown receipts in `unverified`.

Child notes, child attachments, and annotations are supported. The result body lists every restored object's ref, version, and library version, plus every failed or unverified object's ref and error details; the card reports restored, unverified, and failed counts. An unverified receipt must be reconciled by ref/key before any further action and is never retried.

An unapproved request returns `{kind: "declined"}` without writing.

### Example

```text
zotero_restore_items(refs=["zotero://user/0/item/ABCD1234", "zotero://user/0/item/EFGH5678"])
```

---

## zotero_create_saved_search

Output fields by result arm: `committed`, `completedRefs`, `conditions`, `feedback`, `key`, `kind`, `libraryVersion`, `name`, `parentRef`, `reason`, `ref`, `retryable`, `serverId`, `stage`, `version`.
Create a Zotero saved search with explicit conditions in the personal library. Creation requires at least one condition; when the create response is lost or its saved state cannot be verified, the result is `committed-unverified` (`retryable: false`), which must be reconciled by search ref/key before any retry.

### Parameters

| Parameter    | Type     | Required | Description                                                                             |
| ------------ | -------- | -------- | --------------------------------------------------------------------------------------- |
| `name`       | string   | ✓        | Name of the saved search (non-blank text)                                               |
| `conditions` | object[] | ✓        | List of condition objects, each containing `condition` (field), `operator`, and `value` |

### Output

- Successfully created: `{kind: "applied", ref, key, version, name, conditions, libraryVersion, serverId?}`;
- Unverified commit: `{kind: "committed-unverified", reason, key?, ref?, version?, libraryVersion?, serverId?}`;
- Declined on plan card: `{kind: "declined"}`.

### Example

```text
zotero_create_saved_search(name="Recent ML Papers", conditions=[{"condition": "itemType", "operator": "is", "value": "journalArticle"}])
```

---

`committed-unverified` means the write may already have committed. Do not retry it; first reconcile Zotero’s final state using the receipt’s ref, key or server facts.

## zotero_update_saved_search

Output fields by result arm: `committed`, `completedRefs`, `conditions`, `feedback`, `key`, `kind`, `libraryVersion`, `name`, `parentRef`, `reason`, `ref`, `retryable`, `serverId`, `stage`, `version`.
Update the name or search conditions of an existing saved search in the personal library. Updates use an object-version precondition. A supplied `conditions` array must contain at least one condition.

### Parameters

| Parameter    | Type     | Required | Description                                                                                 |
| ------------ | -------- | -------- | ------------------------------------------------------------------------------------------- |
| `search`     | string   | ✓        | Target saved search ref (`zotero://user/0/search/<KEY>`)                                    |
| `name`       | string   | —        | New name (optional; non-blank text when provided)                                           |
| `conditions` | object[] | —        | New condition objects list (optional; each containing `condition`, `operator`, and `value`) |

At least one of `name` or `conditions` must be provided.

### Output

- Successfully updated: `{kind: "applied", ref, key, version, name?, conditions?, libraryVersion, serverId?}`;
- Unverified commit: `{kind: "committed-unverified", reason, key?, ref?, version?, libraryVersion?, serverId?}`;
- Declined on plan card: `{kind: "declined"}`.

### Example

```text
zotero_update_saved_search(search="zotero://user/0/search/SRCH1234", name="Updated ML Papers")
```

---

`committed-unverified` means the write may already have committed. Do not retry it; first reconcile Zotero’s final state using the receipt’s ref, key or server facts.

## zotero_delete_saved_search

Output fields by result arm: `committed`, `completedRefs`, `deleted`, `feedback`, `key`, `kind`, `libraryVersion`, `parentRef`, `reason`, `ref`, `retryable`, `serverId`, `stage`, `version`.
Delete a saved search from the personal library. **Irreversible**: removes the saved-search definition only; library items are not affected. Deletion uses a library-version precondition.

### Parameters

| Parameter | Type   | Required | Description                                              |
| --------- | ------ | -------- | -------------------------------------------------------- |
| `search`  | string | ✓        | Target saved search ref (`zotero://user/0/search/<KEY>`) |

### Output

- Successfully deleted: `{kind: "deleted", ref, key, deleted: true, libraryVersion, serverId?}`;
- Unverified commit: `{kind: "committed-unverified", reason, key?, ref?, version?, libraryVersion?, serverId?}`;
- Declined on plan card: `{kind: "declined"}`.

### Example

```text
zotero_delete_saved_search(search="zotero://user/0/search/SRCH1234")
```

`committed-unverified` means the write may already have committed. Do not retry it; first reconcile Zotero’s final state using the receipt’s ref, key or server facts.

## scholarly_save_to_zotero

Output fields by result arm: `collections`, `committed`, `completedRefs`, `feedback`, `itemType`, `key`, `kind`, `libraryVersion`, `papers`, `parentRef`, `reason`, `ref`, `retryable`, `serverId`, `stage`, `tags`, `title`, `version`.

### Parameters

| Parameter          | Type     | Required | Description                                                             |
| ------------------ | -------- | -------- | ----------------------------------------------------------------------- |
| `itemType`         | string   | —        | Defaults to `journalArticle`; accepts the core create tool's item types |
| `title`            | string   | ✓        | Paper title                                                             |
| `authors`          | string[] | —        | Author names                                                            |
| `year`             | integer  | —        | Publication year                                                        |
| `doi`              | string   | —        | DOI                                                                     |
| `url`              | string   | —        | Publication URL                                                         |
| `abstract`         | string   | —        | Abstract (core batch create uses `abstractNote` instead)                |
| `publicationTitle` | string   | —        | Journal or conference name                                              |
| `tags`             | string[] | —        | Tags to add on creation                                                 |
| `collections`      | string[] | —        | Destination collection refs or exact names                              |

The tool enters the model's tool set only while the local Zotero component is mounted and `writeEnabled=true`.

Save scholarly search results into the personal library through the local write approval flow. The output is a union of `declined`, `applied`, and `committed-unverified`. Only `applied` carries the successfully saved `papers`, with the created items' ref, key, version, tags, collections, and library version; unverified results keep their original identity and reason and must not be retried. The card and conversation replay tell the three outcomes apart from the persisted content and state metadata.

#### Example

```text
scholarly_save_to_zotero(itemType="journalArticle", title="Attention Is All You Need", doi="10.48550/arXiv.1706.03762")
```

---

`committed-unverified` means the write may already have committed. Do not retry it; first reconcile Zotero’s final state using the receipt’s ref, key or server facts.

## zotero_update_item

Output fields by result arm: `changed`, `cleared`, `committed`, `completedRefs`, `feedback`, `key`, `kind`, `libraryVersion`, `parentRef`, `reason`, `ref`, `retryable`, `serverId`, `stage`, `unchanged`, `version`.
Correct a live regular item in the personal library. Read with `zotero_get` or `zotero_get_batch` first. Use `version` or `items[].item.version` as `expectedVersion`; stop if missing. The write carries the item's version precondition (`If-Unmodified-Since-Version`).

`set` accepts nonblank text for `title`, `date`, `url`, `doi`, `abstractNote`, `publicationTitle`, and `extra`. `clear` removes any of those except `title`. Supply at least one operation; neither may be empty when supplied. Fields must apply to the item type. Set a title in the same edit when removing an untitled item's existing URL. Annotations do not accept `clear`. Clearing `extra` removes its entire contents, including embedded citation keys and external identifiers. Resolve potential migrations from Extra into absent native fields before writing.

The plan shows each version and before/after field values. Annotation cards mark unchanged submitted fields with `(unchanged)` and list the Zotero instance and canonical ref on that instance. URL credentials, queries and fragments are hidden with a digest. Reduce the scope if the plan exceeds 64 KiB. Only differences are PATCHed and the tool reads back the saved state. `changed` lists actual changes; `cleared` is the subset removed. A satisfied request returns `{kind: "applied", unchanged: true, changed: [], cleared: []}` with the observed item version, no new library version and no write key request. Capability and both approval gates still apply. When the Zotero instance changes after the plan was approved, the write is refused with `ZOTERO_WRITE_CONFLICT`: object keys are unique per instance, so the same key and version name a different object elsewhere.

For a native highlight or underline, use its annotation ref and observed version to edit the comment, color, page label, or highlight/underline type. An empty comment or page label clears that field. Add or remove tags by name in the same versioned PATCH.

### Parameters

| Parameter         | Type    | Required        | Description                                                                                                                                                                    |
| ----------------- | ------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ref`             | string  | ✓               | Target item ref (`zotero://user/0/item/<KEY>`)                                                                                                                                 |
| `set`             | object  | for annotations | Nonblank metadata values. For annotations use `annotationComment`, `annotationColor` (six-digit hex), `annotationPageLabel`, or `annotationType` (`highlight` or `underline`). |
| `clear`           | array   |                 | Distinct fields to remove, separate from `set`. Do not clear the title or the only URL of an untitled item.                                                                    |
| `expectedVersion` | integer | ✓               | Observed item or annotation version, not the library version.                                                                                                                  |
| `tagChanges`      | object  |                 | Annotation tags to `add` or `remove`, each a list of names. Use `set={}` for tag-only changes.                                                                                 |

### Output

- Something changed: `{kind: "applied", ref, version, changed, libraryVersion, serverId?}` (`changed` lists the submitted field names in lexical order);
- Unchanged: `{kind: "applied", unchanged: true, changed: []}`;
- Declined on the plan card: `{kind: "declined"}`;
- Version precondition lost: `ZOTERO_WRITE_CONFLICT`. Read the current version and review the edit again before submitting a fresh plan.

An unverifiable submitted write returns `{kind: "committed-unverified", committed: true, retryable: false, reason, key?, ref?, version?, libraryVersion?, serverId}`. Treat it as committed and reconcile it in Zotero; do not retry.

### Example

```text
zotero_update_item(ref="zotero://user/0/item/ABCD1234", expectedVersion=12, set={"title": "Attention Is All You Need (2017)", "doi": "10.48550/arXiv.1706.03762"})
```

Remove only a confirmed URL:

```text
zotero_update_item(ref="zotero://user/0/item/ABCD1234", expectedVersion=12, clear=["url"])
```

---

## zotero_delete_library_tags

Output fields by result arm: `absentTags`, `committed`, `completedRefs`, `deletedTags`, `feedback`, `key`, `kind`, `libraryVersion`, `parentRef`, `reason`, `ref`, `retryable`, `serverId`, `stage`, `version`.
Delete tags by name across the whole library. **Irreversible**: the tags come off every item in the library. The plan card queries each name through the tag prefix listing, including child items, with at most two pages per name. It shows counts for exact matches. An uncounted tag or a query with unread pages remains unknown; only an exhausted filtered listing can prove a name absent. Before deletion, the domain scans the tags again under one library version and refuses a changing snapshot. Only confirmed present names are submitted. Unverified outcomes require reconciliation and must not be retried.

### Parameters

| Parameter | Type     | Required | Description                                                                    |
| --------- | -------- | -------- | ------------------------------------------------------------------------------ |
| `tags`    | string[] | ✓        | Tag names to delete (1..`writeListMaxItems`, with a server cap of 50 per call) |

### Output

- Deleted: `{kind: "deleted", deletedTags, absentTags?, libraryVersion, serverId?}` (`deletedTags` contains only names confirmed present and submitted for deletion, sorted by name; `absentTags` reports proven no-ops separately. An all-absent selection sends neither a write nor an authorization request);
- Declined on the plan card: `{kind: "declined"}`.

An unverifiable submitted write returns `{kind: "committed-unverified", committed: true, retryable: false, reason, key?, ref?, version?, libraryVersion?, serverId}`. Treat it as committed and reconcile it in Zotero; do not retry.

### Example

```text
zotero_delete_library_tags(tags=["stale", "obsolete"])
```

---

## zotero_batch_items

Output fields by result arm: `created`, `deleted`, `failed`, `feedback`, `kind`, `libraryVersion`, `serverId`, `stage`, `total`, `unverified`, `updated`.
Create items, update tags and collection membership, or move items with their child notes, attachments, and annotations to the trash in one call. Item deletion writes each dependency layer with per-object versions in native batches (PATCH for a single object), then reads the graph back to verify it; when part of the graph fails, `failed.completedRefs` lists acknowledged objects. Trashed items can be restored from the Zotero trash. Operations merge into one plan review card listing all requested fields and collection memberships. Each operation runs independently, so a batch may complete only partly. Reconcile the result item by item from the receipts.

The total number of operations in one call (create, update, and delete combined) is bounded by `writeListMaxItems` (default 50). Each created item's receipt lists its saved ref, key, version, and available title/URL by input index. When an item's commit or saved state cannot be verified, it appears in `unverified` with `retryable: false` and should be reconciled by ref/key. Malformed or out-of-bounds batch indexes report as unverified results. A single-item version conflict (HTTP 412) is recorded in `failed` without affecting other items.

### Parameters

| Parameter | Type     | Required | Description                                                                                                                             |
| --------- | -------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `create`  | object[] | none     | Items to create. Each has `itemType` (required), `title` or `url`, and optionally `tags`, `collections`, `creators`, and similar fields |
| `update`  | object[] | none     | Each requires `ref` and accepts `set`, `clear`, `expectedVersion`, `addTags`, `removeTags`, `addCollections`, `removeCollections`       |
| `delete`  | string[] | none     | Item refs to move to the trash (`zotero://user/0/item/<KEY>`)                                                                           |

At least one of `create`, `update`, or `delete` must be given, and the total count must not exceed the cap.

Any `set` or `clear` makes the entire batch update-only, with distinct items. Each scalar edit requires `expectedVersion` and follows `zotero_update_item` rules. Tags and memberships can change alongside metadata. All targets are checked again after approval; any version or content conflict before submission stops the whole batch. A single native POST sends only changed rows with library and per-item preconditions. After dispatch the batch is not atomic. Reconcile by original `update` index and ref. Stop subsequent batches on failure or uncertainty; do not resend.

### Output

- Batch result: `{kind: "applied" | "partial" | "failed", total, created: [...], updated: [...], deleted: [...], unverified: [...], failed: [...], libraryVersion?, serverId?}`;
  - `kind: "partial"` means some operations completed while the rest failed or remain unverified; `kind: "failed"` means every operation failed.
  - `created`: `[{index, ref, key, version, itemType, title?, url?}]`, with fields taken from the object Zotero saved;
  - `updated`: `[{index?, ref, version, unchanged, changed?, cleared?, addedTags, removedTags, addedCollections, removedCollections}]`; batches containing scalar edits always include `index`, `changed`, and `cleared`;
  - `deleted`: `[{ref, key, deleted: true, version, children: [ref...]}]`, listing the root items verified into the trash together with all descendants;
  - `unverified`: `[{op: "create" | "update" | "delete", index, committed: true, retryable: false, reason, key?, ref?, version?, libraryVersion?, serverId}]`;
  - `failed`: `[{op, index?, ref?, code, message, completedRefs?}]`, recording an item-level failure; when a deletion completes only partly, `completedRefs` lists the objects confirmed in the trash;
- Declined on the plan card: `{kind: "declined"}`.

### Example

```text
zotero_batch_items(update=[
  {"ref": "zotero://user/0/item/ABCD1234", "expectedVersion": 12, "clear": ["url"]},
  {"ref": "zotero://user/0/item/EFGH5678", "expectedVersion": 19, "clear": ["url"], "set": {"title": "Revised title"}}
])
```

Without scalar edits, operations may be combined:

```text
zotero_batch_items(
  create=[
    {"itemType": "journalArticle", "title": "Attention Is All You Need", "tags": ["Transformer"]}
  ],
  update=[
    {"ref": "zotero://user/0/item/ABCD1234", "addTags": ["LLM", "Survey"], "removeTags": ["ToRead"]}
  ],
  delete=["zotero://user/0/item/OLD00001"]
)
```

---

## Write boundaries and safety

Write tools are off by default. Enable `writeEnabled` to register them; they operate only on the personal library (`zotero://user/0/`). The current session's approval policy determines whether each call proceeds.

1. Two-tier confirmation:
   - Session approval policy (`ctx.approval.request`): follows the current session policy; `never` rejects before plan review. `{kind: "declined", stage: "session-approval"}` means session approval did not pass, so no plan card appeared. DSH returns `rejected` for both policy and interactive refusals; `stage` identifies the approval gate. The prompt distinguishes the operation's impact: an ordinary add or change, a recoverable move to the trash, or an irreversible deletion;
   - Plan review card: shows every submitted field and the complete note body. Authored values appear as literal text or fenced payloads, keeping their Markdown separate from plan instructions. Execution starts after confirmation; an unapproved request returns `{kind: "declined", stage: "plan-review"}`. Plan-review content uses only the Markdown subset supported by the host renderer.
2. Local API authentication:
   - A write must carry an API key issued by local Zotero;
   - Without a reusable grant, each request needs confirmation in Zotero's local authorization dialog (Allow once, Always Allow, or Decline). Multiple independent item updates share native batches of at most 50; Trash and restore batches follow child-to-parent dependencies. A single-use grant belongs exclusively to one request. Prompts share a rolling budget of five per minute and wait cancellably for capacity;
   - With `writePersistKey` on, the persistent key issued by Always Allow is stored safely in the host credentials manager; the settings page's "General → Writing" group can revoke it, and the next write asks again.
   - An approved operation has one 15-minute deadline, including the operation queue, authorization, writes and verification. The full read-modify-write cycle is serialized across transport rebuilds. Revocation atomically removes the stored secret; commit-unknown results retain their reconciliation status on cancellation.
3. Shell write detection (denies on a recognized command shape):
   - `tools/pre-execute` denies shell commands whose static text matches a recognized write shape, so Zotero itself requests no approval; the final `ctx.tools.guard()` for the same detector ensures a recognized call never enters its tool body after every earlier policy and host approval, including when an earlier policy ends the waterfall, rewrites the denial to allow, or the configured address changes after the first scan. Another host policy may still request generic approval before the final guard; approving it still leads to refusal. Detection reads command text only; these paths escape it:
   - writing a request into a script file and then running it (`bash build.sh`), or any call inside a script file or binary;
   - an interpreter or dynamic program call that assembles the endpoint or method at runtime without a recognized shape, such as `python -c '...'` or `node -e '...'`; text that places a local API address next to a write call such as `.post(` or a `method: 'patch'` / `method: "DELETE"` assignment is recognized;
   - a URL hidden in an environment variable, a heredoc, or an encoding;
   - a loopback port other than the configured one (exception: write requests to `/api/users/` and authorize calls are detected on any loopback port);
   - a `run_code` program that constructs a request at runtime, outside shell-text inspection;
   - any binary of the user's own.

   The system prompt keeps the model on the write tools; shell writes matching the command shapes above are denied. Another host policy may request generic approval first, so the user can see that prompt; after approval, the final guard still returns `ZOTERO_SHELL_WRITE_DENIED`. To make the library entirely unreachable from the shell, run the session without an unconstrained shell: use `tools.restrict({ deny: ["bash"] })` per agent, or a preset without a shell.

---

## Error codes

Remote interfaces also expose `zotero/*` reasons grouped by failure class for the host and external clients. `details.code` retains the specific domain code in this table. Reasons are a public wire contract; the plugin UI may display their messages without branching on every reason.

| Error code                                 | Description                                                                                                                                                                |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ZOTERO_NOT_RUNNING`                       | Zotero is not running or the local port is unreachable                                                                                                                     |
| `ZOTERO_API_DISABLED`                      | Zotero is running but the local API is not enabled in advanced settings (403)                                                                                              |
| `ZOTERO_API_VERSION`                       | Unsupported local API version                                                                                                                                              |
| `ZOTERO_NOT_IMPLEMENTED`                   | The local API explicitly returns 501; endpoint or format unimplemented in this version                                                                                     |
| `ZOTERO_SERVER_MISMATCH`                   | Referenced Server ID does not match the running Zotero instance                                                                                                            |
| `ZOTERO_NOT_FOUND`                         | Referenced item, collection, or saved search does not exist                                                                                                                |
| `ZOTERO_RANGE_UNSUPPORTED`                 | The server does not keep change history back to the requested version (409)                                                                                                |
| `ZOTERO_NO_ATTACHMENT`                     | No attachment of the requested type exists under the item                                                                                                                  |
| `ZOTERO_NO_FULLTEXT`                       | The attachment has no full-text index                                                                                                                                      |
| `ZOTERO_FULLTEXT_SNAPSHOT_EXPIRED`         | The fulltext snapshot expired, was evicted, or is unavailable to this session. Restart at `start=0`.                                                                       |
| `ZOTERO_SOURCE_PAGE_STALE`                 | The literature trail changed while paging; the page coordinates (offset + revision) are stale (refresh and page again)                                                     |
| `ZOTERO_URL_PDF_DISABLED`                  | URL PDF reading is not authorized in the literature panel settings                                                                                                         |
| `ZOTERO_URL_PDF_BUSY`                      | Two URL PDF downloads are already running (literature panel endpoint)                                                                                                      |
| `ZOTERO_URL_PDF_NOT_URL`                   | The attachment is not a URL PDF (literature panel endpoint)                                                                                                                |
| `ZOTERO_URL_PDF_REDIRECT`                  | PDF redirect limit exceeded, Location missing, or an HTTPS downgrade (literature panel endpoint)                                                                           |
| `ZOTERO_URL_PDF_HTTP`                      | The PDF source returned a non-success status (literature panel endpoint)                                                                                                   |
| `ZOTERO_URL_PDF_NOT_PDF`                   | The response is not a PDF: media type or file signature mismatch (literature panel endpoint)                                                                               |
| `ZOTERO_URL_PDF_TIMEOUT`                   | The PDF download exceeded 60 seconds (literature panel endpoint)                                                                                                           |
| `ZOTERO_URL_PDF_FORBIDDEN_TARGET`          | The PDF address failed the public-address check (loopback, private, or reserved) (literature panel endpoint)                                                               |
| `ZOTERO_URL_PDF_TOO_LARGE`                 | The PDF exceeds the 32 MiB reading limit (literature panel endpoint)                                                                                                       |
| `ZOTERO_URL_PDF_NETWORK`                   | The PDF download failed at the transport layer; the raw URL is never surfaced (literature panel endpoint)                                                                  |
| `ZOTERO_FILE_MISSING`                      | The recorded local attachment file does not exist on disk                                                                                                                  |
| `ZOTERO_FILE_UNREADABLE`                   | The local attachment path cannot be resolved or the file is unreadable (`zotero_get` with `locations` reports it as `location.reason`)                                     |
| `ZOTERO_INVALID_REF`                       | Ref format violates the `zotero://` grammar or targets an unsupported library                                                                                              |
| `ZOTERO_INVALID_ARGUMENT`                  | Argument violates domain constraints (domain layers, endpoints, and shared builders; tool hand checks use `INVALID_ARGS`)                                                  |
| `ZOTERO_SCOPE_AMBIGUOUS`                   | A collection or saved-search name matches several same-name objects                                                                                                        |
| `ZOTERO_QUESTION_UNAVAILABLE`              | No structured answerer can answer for the current root session                                                                                                             |
| `ZOTERO_QUESTION_INVALID_ANSWER`           | The answer batch, label, or selection count does not match the question                                                                                                    |
| `ZOTERO_QUESTION_TIMEOUT`                  | The structured question expired                                                                                                                                            |
| `ZOTERO_QUESTION_FAILED`                   | The structured answerer failed                                                                                                                                             |
| `ZOTERO_QUESTION_BUSY`                     | A Zotero choice is already active in this session                                                                                                                          |
| `ZOTERO_TIMEOUT`                           | Provider request timed out                                                                                                                                                 |
| `ZOTERO_TRANSPORT_UNAVAILABLE`             | A committed transport configuration cannot be built; status and later reads fail until the next successful application                                                     |
| `ZOTERO_RESPONSE_TOO_LARGE`                | API response stream exceeds the read cap                                                                                                                                   |
| `ZOTERO_OUTPUT_TOO_LARGE`                  | Export content exceeds its character cap, or a read-result receipt exceeds the inline budget                                                                               |
| `ZOTERO_CAPABILITY_UNAVAILABLE`            | The provider or current read/write surface does not offer this capability; read the message for provider vs writeEnabled vs tool admission vs component disabled           |
| `ZOTERO_SCHOLARLY_NO_FULLTEXT`             | Scholarly full-text resolution found no readable copy, with route failure details in the error message                                                                     |
| `ZOTERO_SCHOLARLY_CREDENTIALS_UNAVAILABLE` | A scholarly credential reference is configured but no credentials service is mounted                                                                                       |
| `ZOTERO_SCHOLARLY_CREDENTIAL_UNRESOLVED`   | A configured scholarly credential reference is invalid or has no value                                                                                                     |
| `ZOTERO_ENRICHMENT_CREDENTIAL_UNRESOLVED`  | The configured MinerU token reference cannot be resolved                                                                                                                   |
| `ZOTERO_ENRICHMENT_JOBS_UNAVAILABLE`       | Explicit parsing needs session-owned `ctx.jobs` and a live session controller, which are unavailable                                                                       |
| `ZOTERO_ENRICHMENT_OPERATION_CONFLICT`     | An operation id was replayed with a different target or settings snapshot, or superseded by a newer parse generation (normal termination; do not retry the old generation) |
| `ZOTERO_ENRICHMENT_TASK_FAILED`            | MinerU reported the parsing task as failed, with its own stated reason                                                                                                     |
| `ZOTERO_ENRICHMENT_OUTPUT_INVALID`         | The parsed-artifact output directory failed validation                                                                                                                     |
| `ZOTERO_ENRICHMENT_ARCHIVE_INVALID`        | The MinerU archive failed structural or zip-safety validation                                                                                                              |
| `ZOTERO_ENRICHMENT_UNSUPPORTED_INPUT`      | The document exceeded the selected API's size limit or is not a PDF                                                                                                        |
| `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE`   | Semantic search is enabled but the model is missing, corrupt, or runtime inference failed                                                                                  |
| `ZOTERO_ENRICHMENT_MODEL_DOWNLOAD_FAILED`  | The local semantic model download failed after every source was tried                                                                                                      |
| `ZOTERO_ENRICHMENT_MODEL_DOWNLOAD_TIMEOUT` | The local semantic model download exceeded its overall deadline                                                                                                            |
| `ZOTERO_ENRICHMENT_MODEL_DELETE_FAILED`    | The local semantic model could not be removed, or its path failed the safety checks                                                                                        |
| `ZOTERO_ENRICHMENT_ARTIFACT_NOT_FOUND`     | The parsed artifact id names no committed artifact                                                                                                                         |
| `ZOTERO_ENRICHMENT_ARTIFACT_DELETE_FAILED` | The parsed artifact cleanup failed, or its path failed the safety checks                                                                                                   |
| `ZOTERO_JOBS_LIMIT_REACHED`                | Parse endpoint: the session already holds its maximum background parse jobs; collect or cancel one before retrying                                                         |
| `ZOTERO_PROVIDER_UNAVAILABLE`              | The configured provider is not registered or the method is unimplemented                                                                                                   |
| `ZOTERO_UNEXPECTED`                        | Abnormal response payload or unexpected behavior                                                                                                                           |
| `ZOTERO_WRITE_UNAUTHORIZED`                | Write not authorized: key missing, expired, or rejected in the authorization dialog                                                                                        |
| `ZOTERO_WRITE_APPROVAL_UNAVAILABLE`        | The plan review card cannot start interaction (no interactive channel or a system-level failure)                                                                           |
| `ZOTERO_WRITE_CONFLICT`                    | Write version precondition conflict (412); the object was modified externally                                                                                              |
| `ZOTERO_WRITE_RATE_LIMITED`                | Zotero authorization or data write request rate limited (429)                                                                                                              |
| `ZOTERO_WRITE_SURFACE_FAILED`              | Write tools registered, but a write-surface listener failed; write entry points refuse until the next successful application                                               |
| `ZOTERO_SUBAGENT_WRITE_DENIED`             | A restricted subagent called a write tool; the refusal precedes execution and `info.name` is `zotero-subagent-guard`                                                       |
| `ZOTERO_SHELL_WRITE_DENIED`                | A shell write matched a known direct-write shape and was denied before execution; `info.name` is `ZoteroError`                                                             |
| `ZOTERO_RESEARCH_BUDGET_EXHAUSTED`         | The research workflow exhausted its discovery or read budget; the refusal precedes execution and `info.name` is `zotero-research`                                          |

---

## Status codes

These values are warnings in status views, not tool errors:

| Status code                       | Meaning                                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `ZOTERO_SOURCE_PROJECTION_FAILED` | The full literature-trail projection failed to register; the panel degrades and local reads remain available. |
| `ZOTERO_TRANSPORT_FAILED`         | The write transport surface failed to start or became unavailable; local reads remain available.              |

## Scholarly literature retrieval component tools (`dsh-zotero/scholarly`)

The bundle component `dsh-zotero/scholarly` ships with the package and is off by default. Enabling it under "Included components" in the plugin manager mounts it and provides 7 model tools: the first 6 are retrieval, reading, and verification tools (detailed below), and the 7th is the library write tool [`scholarly_save_to_zotero`](#scholarly_save_to_zotero) (detailed above under [write tools](#scholarly_save_to_zotero)):

`scholarly_search`, `scholarly_read`, and `scholarly_verify` also declare `run_in_background`: a result is either plain text or one of the two job arms `{ kind: "background", jobId }` / `{ kind: "promoted", jobId, timeoutMs, message }`; collect it with `job_output` and cancel it with `job_kill`. An explicit background request is refused with a structured error while `enableRunInBackground=false` or when no `jobs` service is mounted; a foreground wait that exceeds `foregroundWaitMs` is promoted when `promoteOnTimeout=true`, and the job result text is served from `JobOutcome.result`.

The six read-only tools share structured result fields: `cardFacts` records operation counts, coverage, or mode; `indexCoverage` records each index response; `anchor` identifies the source work in citation traversal; and `skipped` lists original reference positions omitted from verification. Tools return the fields they produce. `checks[].inputIndex` and `skipped` are zero-based.

Search and citation listings clamp `limit` to 1 through the configured `maxResults`. Full-text reads reject an out-of-range `max_chars`. When the result reports `is_truncated`, pass `next_start` as the next call's `start`.

### scholarly_search

When the foreground wait budget expires, execution continues in the background and returns `kind="promoted"`, `jobId`, `message` and `timeoutMs`. Read the final result through `job_output`. Explicit background submission returns `kind="background"`; neither receipt contains the completed business result.
Output fields by result arm: `anchor`, `cardFacts`, `checks`, `citations`, `document`, `indexCoverage`, `issues`, `jobId`, `kind`, `message`, `papers`, `resultSessionId`, `skipped`, `spill`, `text`, `timeoutMs`.
Multi-source literature retrieval across arXiv, OpenAlex, Crossref, Semantic Scholar, PubMed, Europe PMC, and DBLP. It supports phrase-based topic routing, multi-source RRF fusion, and automatic local-library status checks. Fusion merges records that share a published DOI, PMID, PMCID, or arXiv ID. A verified version relationship, such as a preprint and its published version, becomes one entry whose variants keep their own metadata in `versions`; title-based matching requires the same token set, first author, and publication years within one year.

#### Parameters

| Parameter           | Type     | Default       | Description                                                                                                                                                                                                                                                         |
| ------------------- | -------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `query`             | string   | required      | Topic words, paper title, or author name                                                                                                                                                                                                                            |
| `sources`           | string[] | none          | Optional source filter (`arxiv`, `openalex`, `crossref`, `semanticscholar`, `pubmed`, `europepmc`, `dblp`); by default routed automatically by the topic phrase table                                                                                               |
| `year_from`         | integer  | none          | Start publication year; with `sort="date"` and this omitted, only the previous year is used by default                                                                                                                                                              |
| `year_to`           | integer  | none          | End publication year                                                                                                                                                                                                                                                |
| `open_access`       | boolean  | none          | Whether to return only papers with free open-access full text                                                                                                                                                                                                       |
| `sort`              | string   | `"relevance"` | Sort order: `relevance`, `date` (date order over retrieved candidates: arXiv retrieves by submission date; other sources retrieve the top `min(50, 3×limit)` by relevance; starts in the previous year when `year_from` is omitted), `citations` (most cited first) |
| `categories`        | string[] | none          | arXiv category filter (such as `cs.CL`, `stat.ML`)                                                                                                                                                                                                                  |
| `limit`             | integer  | `8`           | Paper cap                                                                                                                                                                                                                                                           |
| `abstract`          | string   | `"snippet"`   | Abstract verbosity: `none`, `snippet`, `full`                                                                                                                                                                                                                       |
| `run_in_background` | boolean  | `false`       | Whether to start as a background job (managed by the Harness `ctx.jobs` under the `scholarly` job kind; declared only while `enableRunInBackground=true` and the host mounts `jobs`, and passing `true` otherwise returns a structured refusal)                     |

#### Example

```text
scholarly_search(query="transformer attention", limit=5)
```

---

### scholarly_get

Output fields by result arm: `anchor`, `cardFacts`, `checks`, `citations`, `document`, `indexCoverage`, `issues`, `papers`, `skipped`, `spill`, `text`.
Aggregate the complete scholarly graph metadata of one paper by DOI, arXiv ID, PMID, PMCID, a URL containing one of those identifiers, or an exact title (authors, venue, abstract, citation count, open-access full-text link, and local Zotero library match status). Preprint/published version relationships are retained in `versions`, with each variant's title, year, venue, DOI, abstract, and retraction state.

#### Parameters

| Parameter | Type   | Default  | Description                                                                                                                                    |
| --------- | ------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`      | string | required | DOI (such as `10.1038/nature1234`), arXiv ID (such as `2301.07041`), PMID, PMCID, a URL containing one of those identifiers, or an exact title |

#### Example

```text
scholarly_get(id="10.1038/nature1234")
```

#### Failure semantics

When an index cannot answer (rate limited, timed out, service error), the result lists it as `Unanswered sources: <index> (<reason>)`, and successful hits carry `Notice: <index> (<reason>)`. The reason carries the underlying transport code (such as `fetch failed (UND_ERR_INVALID_ARG)` or `fetch failed (ECONNRESET)`), so a local composition error is distinguishable from a network failure. Only when every index answered and none matched does the tool ask the caller to check the identifier; unanswered indexes mean the search was partial.

---

### scholarly_citations

Output fields by result arm: `anchor`, `cardFacts`, `checks`, `citations`, `document`, `indexCoverage`, `issues`, `papers`, `skipped`, `spill`, `text`.
Trace a paper's citation graph: the list of papers citing this work (citations), this paper's reference list (references), or semantically related papers (related).

#### Parameters

| Parameter   | Type    | Default  | Description                                                                                                                              |
| ----------- | ------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `id`        | string  | required | DOI, arXiv ID, or PMID                                                                                                                   |
| `direction` | string  | required | Trace direction: `citations` (papers citing this paper), `references` (papers this paper cites), `related` (semantically related papers) |
| `limit`     | integer | `10`     | Paper cap                                                                                                                                |

#### Example

```text
scholarly_citations(id="2301.07041", direction="citations", limit=5)
```

---

### scholarly_read

When the foreground wait budget expires, execution continues in the background and returns `kind="promoted"`, `jobId`, `message` and `timeoutMs`. Read the final result through `job_output`. Explicit background submission returns `kind="background"`; neither receipt contains the completed business result.
Output fields by result arm: `anchor`, `cardFacts`, `checks`, `citations`, `document`, `indexCoverage`, `issues`, `jobId`, `kind`, `message`, `papers`, `resultSessionId`, `skipped`, `spill`, `text`, `timeoutMs`.
Tiered reading of lawful open-access full text with passage-level evidence location. Supports outline extraction (`outline`), section-targeted reading (`section`), and evidence-passage matching from a natural-language question (`query`).

#### Parameters

| Parameter           | Type     | Default    | Description                                                                                                                                                                                                                                     |
| ------------------- | -------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                | string   | required   | arXiv ID, DOI, PMID, PMCID, or a direct PDF link                                                                                                                                                                                                |
| `outline`           | boolean  | none       | Set to `true` to return only the multi-level outline and character spans                                                                                                                                                                        |
| `section`           | string   | none       | Section number or title to read closely (such as `"2"` or `"Methodology"`)                                                                                                                                                                      |
| `query`             | string   | none       | Natural-language question; passages are ranked over the full text with the same strategy and the same chunk boundaries as `zotero_retrieve` Each query is limited to 2,000 characters; longer input is refused before reading.                  |
| `queryVariants`     | string[] | none       | Other phrasings of the same question (synonyms, field terminology), at most 4; each is limited to 2,000 characters. Each is ranked separately and a passage keeps its best score.                                                               |
| `passages`          | integer  | `5`        | Number of top passages returned in `query` mode (1-12)                                                                                                                                                                                          |
| `start`             | integer  | `0`        | Starting character offset for chunked reading                                                                                                                                                                                                   |
| `max_chars`         | integer  | config cap | Maximum characters read per call, from 1 through the configured cap; out-of-range values are refused                                                                                                                                            |
| `run_in_background` | boolean  | `false`    | Whether to start as a background job (managed by the Harness `ctx.jobs` under the `scholarly` job kind; declared only while `enableRunInBackground=true` and the host mounts `jobs`, and passing `true` otherwise returns a structured refusal) |

#### Example

```text
scholarly_read(id="2301.07041", query="attention mechanism")
```

#### Network boundary

The retrieval tools (`scholarly_search` / `scholarly_get` / `scholarly_citations` / `scholarly_verify`) reach only the fixed scholarly-index host allowlist (`src/scholarly/transport/hosts.ts`). Index requests use HTTPS and apply the two-gate public-address check at every hop (lexical gate plus connect-time resolution and pinning), refusing loopback, private, and other non-public addresses. Open-access PDFs may be hosted on publisher domains outside the allowlist; downloads still validate public addresses at every hop and follow at most 5 redirects. Behind a local fake-IP proxy, allowlisted index hosts and HTTPS fulltext targets accept the `198.18.0.0/15` placeholder (identity bound by the reviewed hostname and TLS); a plain-HTTP fulltext target requires a real public address. The URL passed as `id`, and any PDF address it resolves to, may be any public host; use literature links from sources you trust.

---

### scholarly_cite

Output fields by result arm: `anchor`, `cardFacts`, `checks`, `citations`, `document`, `indexCoverage`, `issues`, `papers`, `skipped`, `spill`, `text`.
Fetch standard citation formats from doi.org through content negotiation (answered by the DOI registration agencies). The response must parse as the requested format and carry the requested DOI before it becomes a citation value.

#### Parameters

| Parameter | Type     | Default  | Description                                                                                                           |
| --------- | -------- | -------- | --------------------------------------------------------------------------------------------------------------------- |
| `ids`     | string[] | required | DOI, arXiv ID, or PMID list (at most 30 papers per call; exceeding this returns an error)                             |
| `format`  | string   | required | Citation format: `bibtex`, `ris`, `csljson`, `text` (formatted reference)                                             |
| `style`   | string   | `"apa"`  | CSL style ID when `format="text"` (such as `apa`, `ieee`, `nature`, `china-national-standard-gb-t-7714-2015-numeric`) |
| `locale`  | string   | none     | Language code (such as `zh-CN`, `en-US`)                                                                              |

#### Validation and output

- `csljson`: must be one parseable CSL record (or a one-element array) with a non-empty title and the requested DOI.
- `bibtex`: must have an `@type{...}` structure with balanced braces and a matching `doi` field.
- `ris`: must start with `TY`, end with `ER`, and carry a matching `DO` field.
- `text`: rejects an empty body, HTML, and obvious error pages; a formatted reference has no DOI to verify, so its identity is the requested identifier.
- `citations` is the same length as `ids` and keeps input order; each item is `{inputIndex, requestedId, status, resolvedDoi?, value?, reason?}`, and only items that pass validation have `status="resolved"`. `issues` uses `#<1-based index> <requestedId>: <reason>` so a failure points at its input position.

#### Example

```text
scholarly_cite(ids=["10.1038/nature1234"], format="bibtex")
```

---

### scholarly_verify

When the foreground wait budget expires, execution continues in the background and returns `kind="promoted"`, `jobId`, `message` and `timeoutMs`. Read the final result through `job_output`. Explicit background submission returns `kind="background"`; neither receipt contains the completed business result.
Output fields by result arm: `anchor`, `cardFacts`, `checks`, `citations`, `document`, `indexCoverage`, `issues`, `jobId`, `kind`, `message`, `papers`, `resultSessionId`, `skipped`, `spill`, `text`, `timeoutMs`.
Reference truthfulness and accuracy verification. Each entry may be a full bibliographic reference or a bare DOI / `doi.org` URL. Full references compare the supplied title, year, and first author; bare DOIs check identifier resolution and retraction state, with title/authors/year reported as `not-compared`. The tool compares registry facts against Crossref and reports fabricated references, mismatched DOIs, wrong years, and retraction status. It does not assess whether a paper supports a claim.

#### Parameters

| Parameter           | Type     | Default  | Description                                                                                                                                                                                                                                     |
| ------------------- | -------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `references`        | string[] | required | References or bare DOIs to verify (at most 40 entries per call; exceeding this returns an error)                                                                                                                                                |
| `run_in_background` | boolean  | `false`  | Whether to start as a background job (managed by the Harness `ctx.jobs` under the `scholarly` job kind; declared only while `enableRunInBackground=true` and the host mounts `jobs`, and passing `true` otherwise returns a structured refusal) |

#### Input shapes and comparison rules

- Bare DOI / `doi.org` URL: `VERIFIED` when it resolves and the record is not retracted; `NOT FOUND` on a registry 404; `UNVERIFIED` on other transport failures.
- DOI + title: only the title is compared; authors and year stay `not-compared`.
- Full reference: the title uses the DOI bar (a clear mismatch means the DOI was misquoted) or the search bar (closest match); years within one count as agreeing; the first author supports institutional names, CJK names, compound surnames, and initials-first forms.
- Each `checks` entry carries `inputKind` (`doi`/`reference`), `verdict`, `doi`, `foundPaper`, `retracted`, `fields` (`title`/`authors`/`year`, each `match`, `mismatch`, or `not-compared`), and `notes`.

#### Verdicts

Each entry returns one of four verdicts: `VERIFIED` (the registry record exists and every supplied field agrees), `CHECK` (the record exists but a supplied field differs, or the work is retracted), `NOT FOUND` (the registry answered and holds no such record), `UNVERIFIED` (the registry was unreachable).

#### Example

```text
scholarly_verify(references=["Vaswani et al. 2017, Attention Is All You Need"])
```

Every non-citation export, including panel text export and CSV, independently reads and verifies the complete requested key set. Missing keys return `ZOTERO_NOT_FOUND`; metadata transport, protocol and cancellation failures remain explicit, and no unverified body is delivered. If a translator omits a verified existing item, its mapping remains ref-only. CSV retains Zotero’s whole-table output semantics.

A local fulltext attachment is checked through Local API metadata together with its parent item. `fulltext.item` carries the verified parent ref, title, creator summary and available year/venue; `attachmentContentType` comes from the attachment record. Standalone attachments have no invented parent, and URL artifacts read no local item metadata. Metadata and protocol failures remain explicit. The trail merges local reads under the parent and retains the exact attachment action; URL artifacts without Zotero identity use an `artifact:<id>` key.
