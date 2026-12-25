# Documentation Writing and Routing

This file governs writing, splitting, and moving documents under `docs/**` and the root `README*`. Repository-wide engineering rules live in the root `AGENTS.md`; test lanes and fixtures live in `tests/README.md`. Rules fall into two groups: the items under "Gates" fail a check, and the rest are enforced in review.

## Scope

- Read this file before adding, rewriting, moving, or deleting a document under `docs/` or either root README.
- `docs/x.md` and `docs/x.en.md` are a pair; update both in the same commit. The same applies to `README.md` and `README.en.md`.
- This file is the single-language agent instruction for documentation. It has no `.en.md` and is excluded from the pair scan.
- The root `AGENTS.md` carries rules needed in every session. This file carries document ownership and writing rules. Neither copies the other.

## Fact Ownership

| Document               | Owns                                                                                                                                            | Does not own                                                                                                                               |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Root `README.md`       | Project overview, use cases, quick start, tool overview, documentation links, license                                                           | Full tool contracts, configuration tables, maintenance procedures                                                                          |
| `getting-started.md`   | Prerequisites, installation, connection checks, first task, opening the literature panel                                                        | Exhaustive feature lists, build and release steps                                                                                          |
| `product-model.md`     | Domain terms, components and user entry points, view responsibilities, system boundaries                                                        | Configuration field tables, tool parameters, build steps                                                                                   |
| `features.md`          | What users can do, interface behavior, component enablement conditions                                                                          | Internal modules, algorithm constants, storage paths                                                                                       |
| `architecture.md`      | Component topology, data flows, state and consistency, concurrency and resources, security boundaries, client-host contracts, design boundaries | Per-field configuration tables, tool parameter tables, pixel recipes, per-source-file walkthroughs                                         |
| `reader.md`            | Document Reader, document formats, reading state, budgets, supported environments                                                               | Configuration field tables, cross-component topology, user workflows                                                                       |
| `tools.md`             | Tool names, parameters, return shapes, error codes, call examples                                                                               | Internal implementation, client layout, storage or runtime-flow mechanics                                                                  |
| `configuration.md`     | Namespaces, fields, defaults, hot reload, enablement and disclosure rules                                                                       | Tool semantics, architecture rationale, storage layout, cache internals, download-transfer policy, error-code tables, migration procedures |
| `development.md`       | Build, test, debug, harness upgrades, and release workflow                                                                                      | Runtime behavior detail, benchmark reports                                                                                                 |
| `evaluation.md`        | Parsed-search benchmarks, semantic admission tiers, and live semantic-model acceptance results                                                  | Build or release steps, runtime budgets, product behavior                                                                                  |
| `development-notes.md` | Local patches for upstream defects or missing capabilities, each with the upstream exit condition                                               | Already-adapted breaking changes, internal invariants, test or release gates                                                               |
| `skills.md`            | SOP names, workflows, budgets, evidence boundaries                                                                                              | Copies of tool schemas                                                                                                                     |
| `troubleshooting.md`   | Symptoms, checks, fixes, error codes                                                                                                            | Design rationale                                                                                                                           |
| `tests/README.md`      | Test selection, fixtures, coverage policy, live prerequisites                                                                                   | Product behavior                                                                                                                           |
| `index.md`             | Reading order and navigation                                                                                                                    | Fact bodies                                                                                                                                |
| `plugin-detail.md`     | Marketplace overview illustration                                                                                                               | Component summaries, configuration fields, implementation detail                                                                           |
| `docs/AGENTS.md`       | Documentation ownership, writing rules, and gates                                                                                               | Product facts, runtime behavior                                                                                                            |
| Root `AGENTS.md`       | Standing repository rules                                                                                                                       | Document bodies                                                                                                                            |

`development-notes.md` records only upstream patches. Each entry states the upstream feature, the defect, the local patch, the compromise, and the upstream change that removes it. Give a review trigger, a way to verify the behavior, and the steps to remove the patch. Delete a migrated or no-longer-needed entry without keeping a tombstone or reusing its number.

## Writing Rules

- Lead with the actor, behavior, trigger, and result. A reader must be able to act or judge the outcome.
- Delete redundant negative tails. When the positive result already answers the question, delete `does not …`, `is not …`, `does not mean …`, and defensive afterthoughts instead of rewording them. Keep a negative only for a security prohibition, API usage rule, error or status distinction, or compatibility constraint, and state it once in its owning reference. Prefer affirmative wording: name the allowed values, range, composition, or precondition.
- Keep only operative contracts when tightening prose: identifiers, commands, paths, defaults, limits, error codes, retryability, permissions, compatibility, and quoted messages stay exact. Lead with behavior, condition, and result; cut implementation history, imagined alternatives, and self-defensive rationale.
- Use direct prose instead of meta framing. Drop lead-ins such as `说明：`, `Note:`, `需要注意`, or `密钥值写在哪里`, document narration (`本文…`) beyond a real cross-reference, and build or release self-defense; build gates and transitive dependency checks belong to `development.md` or `tests/README.md`.
- State shared contracts once. Read-helper delivery, write approval, and retry semantics belong in the shared sections (`调用约定`, `写入边界`, `错误码`) or the owning page; per-tool sections keep only tool-specific behavior and phrases a gate requires. Do not repeat the same lifecycle or retry warning in every entry.
- Keep a detail budget. A sentence stays in a reference only when it changes the reader's next action or judgment: parameters, defaults, limits, permissions, retryability, errors, compatibility, or user-visible output. Move implementation rationale, internal symbols, test inventories, gate mechanics, benchmark methodology, and migration history to `architecture.md`, `development.md`, `development-notes.md`, `evaluation.md`, or `tests/README.md` and link there. Overview pages state capability, condition, and visible result; reference pages do not narrate every internal step.
- Current-state documents describe what happens now. Implementation history, WP numbers, commit hashes, debugging transcripts, and reasons for retiring a patch belong in commit messages.
- `plugin-detail.md` and `plugin-detail.en.md` are marketplace overview images, not summaries. Reference the packaged SVG by a path relative to `docs/` (`images/readme/project-overview.zh.svg` or `images/readme/project-overview.en.svg`); a `docs/images/...` path resolves to `docs/docs/images/...` and falls back to alt text.
- Drop sentences that carry no information, such as "first, it is important to clarify", "at its core", "completely", or "the highest".
- Copy identifiers, commands, paths, counts, defaults, error codes, and version strings from code or tests.
- Architecture is organized by runtime concern: topology, data flow, state and consistency, concurrency and resources, security, and client-host contracts. It does not walk through source files, and every invariant names its verification.
- Use one physical line per paragraph. Keep tables, lists, and code blocks in their existing format.
- `docs/x.md` and `docs/x.en.md` state the same facts, links, and counts. Write each language naturally; do not translate sentence by sentence.
- The ledger records upstream patches: upstream feature, defect, local patch, compromise, and upstream expectation. Internal invariants belong to `architecture.md`; build, test, and release gates belong to `development.md` and `tests/README.md`.

## Structure Rules

- **Own before writing.** Find the single owning page and section for a fact before editing. Never append to the nearest plausible section or list: if the owner is another page, change it there and link from the other page. A new tool, field, component, or endpoint updates its owning section, not a local walkthrough elsewhere.
- **One topic per section.** If an H2 already mixes several distinct subjects, split them under H3 headings before adding another paragraph. One paragraph states one concern; a test list follows the concern it verifies. Do not use catch-all headings such as "其他", "杂项", or "Misc" to collect unrelated rules; the fixed `说明` / `Notes` tool slot holds only that tool's behavior and caveats.
- **Uniform peer entries.** Every peer entry uses the same heading depth, subsection names, and order. `tools.md` groups tools under H2 by component or capability (core read, core write, parsed search, scholarly retrieval). Each tool is H3 with the output-field inventory line first, then a short summary, then `参数` / `Parameters`, optional `输出` / `Output`, optional `说明` / `Notes`, and `示例` / `Example`. Every tool has `参数` and `示例`, and never adds a new subheading label when an existing slot fits; put behavior and caveats under `说明` and return shape or enum semantics under `输出`.
- **Configuration owns config only.** `configuration.md` has one H2 per namespace plus global sections for tabs/visibility/acknowledgements/entry points, validation, priority, hot reload, headless mode, and research workflow. Each component namespace states enablement and entry behavior, then its field table with field, default, behavior, and settings-page visibility, then namespace-only notes; the core namespace is its schema table plus validation notes. Storage layout, cache internals, download-transfer policy, error-code tables, and migration procedures belong to `architecture.md`, `features.md`, `tools.md`, or `troubleshooting.md`; link to the owning heading.
- **Link instead of repeating.** Before adding a sentence, search both languages for the fact. If it already exists, keep the owning copy and add a link; do not paste the same sentence, table, or example into another page. Repeated enablement, gating, counts, and storage paths are drift, not emphasis.
- **No append residue.** Duplicate sentences, duplicate sections separated by a rule, trailing misc sections after a summary table, and one-line stub sections that only say "see X" are defects; move the content to its owner and delete the residue. Keep at most one `---` between sections, and check that moved prose still belongs to its new heading.
- **Scannable outline.** Before committing, read only the file's headings: each heading names one subject, no H2 contains three or more unrelated topics, and peer entries have matching shape. Dated measurements, experiment logs, and implementation history belong in `tests/README.md`, commit messages, or an owning reference page, not appended to a reference or workflow page.
- **Moves update links.** Splitting, moving, or renaming a heading updates every inbound anchor in both languages; adding, removing, or moving a reader page also updates `docs/index.md` and `docs/index.en.md`.
- **Paired tightening.** Style edits keep both members of a document pair technically equivalent and structurally aligned, preserve the same protected tokens and negative obligations, and rerun the documentation gates after editing.

## Gates

- `scripts/check-commits.mjs`: changes to a top-level `docs/*.md` file other than this one, or either root README, must include its translation in the changed paths.
- `tests/host/doc-structure.spec.ts`: both languages of each document pair and the root README match in heading levels and top-level list lengths. Each index links to every reader page in its own language. The marketplace pages resolve their respective SVGs.
- `tests/host/doc-coverage.spec.ts`: configuration fields and defaults, tool and SOP totals, and error-code tables match the corresponding schemas and registries.
- `tests/host/doc-examples.spec.ts`: example calls parse, parameters are declared, refs are valid, and tool sections include an output-field inventory.
- `tests/host/doc-structure.spec.ts` and `tests/host/development-notes.spec.ts`: both ledgers use the same ordered `DN-` identifiers and required fields. References outside the ledger must resolve to an entry.
- `npm run harness:check`: the `harness-reviewed` marker in both development notes matches the harness pin.
- `npm run format:check`: Prettier checks document formatting.
- `npm run lint:test`: a new spec may contain at most 400 lines. When a frozen spec shrinks, lower or remove its size baseline in the same commit.

A new top-level `docs/*.md` enters the pair and example scans automatically. This file is exempt only from pairing. Create each new reader page in both languages and link it once from each language's index. The index itself and the image-only `plugin-detail` pair are excluded from the reader-page list.

## Moving One Fact

1. Find its single owner under "Fact Ownership". If none fits, decide the owner first; do not copy the fact into several documents.
2. Check what the target already says and identify the test, command, or gate that verifies the constraint.
3. Write it once in the target; replace duplicate explanations in other documents with links to that path.
4. Update `.en.md` in the same commit, except for this file. When adding, moving, or removing a reader page, update `docs/index.md` and `docs/index.en.md`.
5. An upstream patch that is no longer needed is deleted, not tombstoned. A migrated internal constraint lives in its owning page; a test or release rule lives in `tests/README.md` or `development.md`.
