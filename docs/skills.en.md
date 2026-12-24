<p align="right"><a href="skills.md"><b>中文</b></a></p>

# Research SOP skill reference

Skills are phased instructions. The model selects a skill from a short catalog and loads the full Markdown SOP with the Harness `skill` tool. Full bodies stay out of the standing system prompt; names and short descriptions remain in the catalog, which still uses some tokens.

The catalog uses English names and descriptions. The model selects a skill by the requested deliverable.

Every research SOP and composite workflow is model-invocable only: registration fixes `modelInvocable: true` and `userInvocable: false`, so users cannot pick one explicitly from the `/` skill list. `tests/host/skills.spec.ts` asserts the invocation policy for every catalog entry.

## Selecting a skill

| Skill                               | Component | Input → output                                                                              | Boundary                                                                                                      |
| ----------------------------------- | --------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `zotero-research-landscape`         | Scholarly | Research question → search log, topic clusters, anchors and tentative gaps                  | Proposal/scoping discovery, not seed-paper citation tracing                                                   |
| `zotero-citation-lineage`           | Scholarly | Seed DOI/arXiv/PMID → directed citation edges and uncovered branches                        | Citations do not establish support or causation; similarity edges stay separate                               |
| `zotero-paper-digest`               | Core      | Single paper → metadata, located core evidence and BibTeX brief                             | Single-paper rapid reading; no cross-paper synthesis or topic discovery                                       |
| `zotero-evidence-synthesis`         | Core      | Fixed 2–12 papers → located experiment/method comparison matrix                             | Compares research evidence, not individual draft claims                                                       |
| `zotero-manuscript-reference-audit` | Core      | Supplied draft/bibliography → claim/citation/record/passage audit                           | Does not edit manuscript files or discover new topics                                                         |
| `zotero-library-governance`         | Core      | Explicit existing-library scope → field/tag/collection differences and reviewed corrections | No outside intake, automatic duplicate merging or deletion                                                    |
| `zotero-publication-integrity`      | Scholarly | Suspect publications → identity, field and source-reported retraction checks                | Investigates specific concerns rather than repeating routine whole-draft verification                         |
| `zotero-literature-intake`          | Scholarly | User-selected outside works → verification, deduplication, approval and receipts            | Saves metadata for selected literature to the local library                                                   |
| `zotero-targeted-search`            | Core      | Question and limits → search manifest and candidates                                        | Matches papers against constraints; use landscape for field coverage and screening for an existing corpus     |
| `zotero-literature-screening`       | Core      | Candidate set and criteria → decisions with reasons                                         | Judges eligibility against rules; use targeted search to find new candidates                                  |
| `zotero-deep-reading`               | Core      | Paper → argument and evidence map                                                           | Traces how an argument holds; use digest for a brief and appraisal for reliability                            |
| `zotero-method-reconstruction`      | Core      | Reported method → ordered steps and gaps                                                    | Rebuilds a repeatable procedure; use extraction for a table of reported quantities                            |
| `zotero-data-extraction`            | Core      | Papers and fields → values, conditions and locations                                        | Extracts reported quantities; use method reconstruction for steps and comparison for synthesis                |
| `zotero-scientific-qa`              | Core      | Bounded question → answer and counterevidence                                               | Answers a bounded scientific question; use comparison for a fixed evidence matrix                             |
| `zotero-contradictory-evidence`     | Core      | Disagreement → comparable conditions and explanations                                       | Explains a specific disagreement; use comparison for general alignment                                        |
| `zotero-research-gap-hypothesis`    | Core      | Scoped evidence → gaps and testable hypotheses                                              | Bounds current knowledge and proposes testable hypotheses; use the research proposal workflow for a field map |
| `zotero-critical-appraisal`         | Core      | Study design → judgments with reasons                                                       | Assesses a study design's reliability; use publication integrity for bibliographic facts                      |
| `zotero-review-synthesis`           | Core      | Claim evidence map → grounded draft                                                         | Writes a review from available evidence; use the systematic-review workflow for a reproducible protocol       |

Scholarly means the `dsh-zotero/scholarly` component. Its four skills are absent while it is disabled. Core skills use conditional external verification/fulltext recipes when those tools are available, and return local results with evidence gaps otherwise.

## Composite workflows and coordination

- `zotero-systematic-review` records a protocol, screening decisions, appraisal, extraction, comparison, synthesis and citation audit.
- `zotero-research-proposal` connects a field map and evidence gaps to rival explanations, predictions and verification designs.
- `zotero-manuscript-writing` connects claims to evidence before drafting and audits the completed draft.
- `zotero-peer-review` tracks manuscript and reviewer issues through appraisal, checks and draft replies.
- `zotero-cross-study-analysis` records screening, methods, extracted values, comparable groups and remaining disagreements.

`zotero-research-workflow` is the workflow coordinator. It routes complex requests and defines a custom graph using leaf SOPs when none of the five templates fits.

Composite workflows save automatically to the current Workspace. A standalone SOP defaults to the session; `promote` copies an artifact to Profile and `import` copies it to the current Workspace. Save a `ResearchQuestion` with a `protocol` row containing `workflow`, `question`, `scope`, the discipline profile and research constraints. Custom workflows attach a `workflowPlan` of up to 20 stages to the protocol; each stage uses one registered leaf SOP, and stages neither nest composite workflows nor form cycles. Systematic-review and cross-study protocols also define `eligibility` and `extractionFields`. Peer-review protocols assign each issue a stable `issueId`. In each turn that performs workflow research, call `guide` with the protocol ID and `activate=true` and wait for it to settle. The guide lists exact current inputs, saved outputs, workflow status and cumulative budget. Default scope is three discovery calls with at most eight results each and 24 distinct read targets across turns, with at most 12 unique works per active turn. Batch reads count unique works, and rereading a work does not consume the cumulative allowance again. Set `searchLimit` (1–100) and `readLimit` (1–500) after the user approves a scope change. Ordinary single-turn queries run outside this budget.

Each stage references the whole current protocol and its required upstream inputs. For systematic and cross-study work, either attach a recorded search manifest to the candidate set or record the user-supplied corpus. Screening preserves every candidate and the rule revision. Extraction distinguishes reported, unavailable, not reported and not applicable. Comparison keeps incompatible endpoints in separate groups. Complete research proposals give every hypothesis an executable `verificationDesign`. Drafts link to a claim map, and audits cover the draft’s claim IDs. Optional stages can be skipped with reasons. Downstream stages accepting partial inputs carry their limitations into the handoff.

The record contract validates required fields by SOP and artifact kind. Evidence rows label their origin. Author reports and interpretations link to located source text, while inferences and hypotheses link to supporting or limiting sources. Search manifests link to observed calls. Unknown values use an explicit missing state rather than an estimate. A stage's declared output kind must be supported by its SOP, and handoffs retain exact protocol and upstream revisions.

Profiles are `general`, `natural-sciences`, `materials-chemistry`, `biomedicine`, `computing`, `engineering` and `social-sciences`. Ask `guide` for an artifact kind and profile to load suggested fields, reading priorities and appraisal criteria. Profile selection uses the explicit `profile` argument, then the protocol row's `profile`, then `general`. The protocol may also record `discipline`, `researchParadigm`, `appraisalCriteria` and `outputRequirements`. The guide reports mounted components, tools to check in the current agent scope, and available local fallbacks. Use direct, restrained scholarly prose whose scope and strength match the evidence, and distinguish author reports, author interpretations, agent inferences and hypotheses.

## Phases, batching, and exit criteria

SOPs provide ordered phases, recipe examples, failure rules, and output contracts; shared contract rules govern batching and evidence location. For saved work, use `zotero_research` to record a stage and its exact upstream revisions, and Literature Trail shows those revisions with their sources.

| Workflow         | Order                                                            | Default budgets and exit criteria                                                                                                                                                                                                                                                     |
| ---------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Landscape        | Frame → search → anchors → themes/gaps                           | Up to 3 searches, 8 results per search and 5 detailed anchors per theme. Use one theme for a quick map. For a broader review, set theme and anchor budgets before discovery. Close a theme at adequate coverage, after two searches with no new work, or when the budget is spent.    |
| Lineage          | Seed → first hop → selected frontier → directed relations        | Default to two hops, 5 graph calls, 3 expanded first-hop nodes and 10 results per call. An explicit broader request sets a finite depth and call budget. Stop when the path is found or the frontier is empty.                                                                        |
| Digest           | Metadata/attachments → focused evidence → citation → brief       | Bounded to single paper; at most 4 passages; abstract-only fallback if unindexed; stop on brief output                                                                                                                                                                                |
| Synthesis        | Corpus/axes → locate → BM25 → compare                            | At most two BM25 calls per paper, including one reformulation; up to 6 local passages subject to smaller live limits, 5 external; final fallback is one targeted section/chunk up to 4000 characters                                                                                  |
| Manuscript audit | Inventory → identity → support → differences                     | Batch independent sections by claim ID and share evidence across claims about the same ref. Use at most two BM25 calls per unique claim/ref, four passages each. Rematch once for changed fingerprints. Give every input an outcome.                                                  |
| Governance       | Bound → inspect → proposal → approve/reconcile                   | Default 5 pages and 100 top-level items; user may explicitly expand scope once before execution; incomplete directories block writes; no standing scan                                                                                                                                |
| Integrity        | Suspects → registry → cross-index → report                       | Verification batches of 40; one cross-index check each for at most 10 suspects; index failure never means the paper does not exist                                                                                                                                                    |
| Intake           | Selection → verify/deduplicate → field mapping → approval/settle | Verify in batches of 40, match in batches of 50 and rejoin by input ID. Run independent verification batches concurrently where supported. Use at most 50 write operations per reviewed batch, subject to configuration. Reconcile any partial or uncertain commit before proceeding. |

Prefer batch metadata for known local refs: up to 50 unique refs, standard fields. Match external fingerprints in batches, each with a unique `inputId` and DOI or title; avoid repeating a full-library DOI scan per paper. Correct a parameter name once against the schema rather than guessing repeatedly.

For resolver cleanup, page through the entire authorized scope or verified saved search before writing. Read actual URLs with `zotero_get_batch`. Match the parsed hostname and path, for example `go.exlibris.link` with one eight-character code, not keyword hits. Deduplicate by instance, library and key; record old values, versions and intended values. Stop on incomplete reads. Review [metadata updates](tools.en.md#zotero_batch_items) batch by batch. Stop and report remaining scope on conflict, refusal, partial completion or uncertainty.

## Evidence and safety boundaries

- Locate sections from attachment metadata and annotations, retrieve relevant BM25 passages, and quote source text with verified locators.
- Native Zotero annotations provide `pageLabel`; when page numbers are absent in local full text or Scholarly passages, locate by section, character offset, or chunk index. User comments and paper text are labeled distinctly.
- `UNVERIFIED` indicates an unreachable registry, while `NOT FOUND` indicates no record matched; similar titles require identifier checks to confirm identity. Retraction reports must state the check date, queried indexes, and missing sources.
- Root agents execute explicitly requested writes only through the `ctx.zotero` capability gate, `ctx.approval.request` and plan-review card. Subagents return proposals only. `committed-unverified` and unverified batch entries are reconciled, not retried.
- Child identity follows durable session `origin`/`delegationDepth`, including resumed derived sessions that are runtime roots. All 15 core writes and the Scholarly save entry are hidden; an execution guard also refuses calls supplied by name. Root approval remains intact.

## Registration and maintenance

The Harness base composition supplies the `dsh-skill` registry and `dsh-tool-skill` consumer. Custom compositions need both. Versions are generated with `npm run harness:pin -- 0.4.0-alpha.1`, and npm updates the lockfile.
