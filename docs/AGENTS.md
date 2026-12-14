# Documentation Writing and Routing

This file governs writing, splitting, and moving documents under `docs/**` and the root `README*`. Repository-wide engineering rules live in the root `AGENTS.md`; test lanes and fixtures live in `tests/README.md`. Rules fall into two groups: the items under "Gates" fail a check, and the rest are enforced in review.

## Scope

- Read this file before adding, rewriting, moving, or deleting a document under `docs/` or either root README.
- `docs/x.md` and `docs/x.en.md` are a pair; update both in the same commit. The same applies to `README.md` and `README.en.md`.
- This file is the single-language agent instruction for documentation. It has no `.en.md` and is excluded from the pair scan.
- The root `AGENTS.md` carries rules needed in every session. This file carries document ownership and writing rules. Neither copies the other.

## Fact Ownership

| Document               | Owns                                                                                                                                            | Does not own                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Root `README.md`       | Project overview, use cases, quick start, tool overview, documentation links, license                                                           | Full tool contracts, configuration tables, maintenance procedures                                  |
| `getting-started.md`   | Prerequisites, installation, connection checks, first task, opening the literature panel                                                        | Exhaustive feature lists, build and release steps                                                  |
| `product-model.md`     | Domain terms, components and user entry points, view responsibilities, system boundaries                                                        | Configuration field tables, tool parameters, build steps                                           |
| `features.md`          | What users can do, interface behavior, component enablement conditions                                                                          | Internal modules, algorithm constants, storage paths                                               |
| `architecture.md`      | Component topology, data flows, state and consistency, concurrency and resources, security boundaries, client-host contracts, design boundaries | Per-field configuration tables, tool parameter tables, pixel recipes, per-source-file walkthroughs |
| `reader.md`            | Document Reader, document formats, reading state, budgets, supported environments                                                               | Configuration field tables, cross-component topology, user workflows                               |
| `tools.md`             | Tool names, parameters, return shapes, error codes, call examples                                                                               | Internal implementation, client layout                                                             |
| `configuration.md`     | Namespaces, fields, defaults, hot reload, enablement and disclosure rules                                                                       | Tool semantics, architecture rationale                                                             |
| `development.md`       | Build, test, debug, harness upgrades, and release workflow                                                                                      | Runtime behavior detail                                                                            |
| `development-notes.md` | Local patches for upstream defects or missing capabilities, each with the upstream exit condition                                               | Already-adapted breaking changes, internal invariants, test or release gates                       |
| `skills.md`            | SOP names, workflows, budgets, evidence boundaries                                                                                              | Copies of tool schemas                                                                             |
| `troubleshooting.md`   | Symptoms, checks, fixes, error codes                                                                                                            | Design rationale                                                                                   |
| `tests/README.md`      | Test selection, fixtures, coverage policy, live prerequisites                                                                                   | Product behavior                                                                                   |
| `index.md`             | Reading order and navigation                                                                                                                    | Fact bodies                                                                                        |
| `plugin-detail.md`     | Marketplace overview illustration                                                                                                               | Component summaries, configuration fields, implementation detail                                   |
| `docs/AGENTS.md`       | Documentation ownership, writing rules, and gates                                                                                               | Product facts, runtime behavior                                                                    |
| Root `AGENTS.md`       | Standing repository rules                                                                                                                       | Document bodies                                                                                    |

`development-notes.md` records only upstream patches. Each entry states the upstream feature, the defect, the local patch, the compromise, and the upstream change that removes it. Give a review trigger, a way to verify the behavior, and the steps to remove the patch. Delete a migrated or no-longer-needed entry without keeping a tombstone or reusing its number.

## Writing Rules

- Lead with the actor, behavior, trigger, and result. A reader must be able to act or judge the outcome.
- Delete redundant negative tails. When the positive result already answers the question, drop `does not …`, `is not …`, and `does not mean …`; keep a security prohibition, API usage rule, or status distinction once in its owning reference.
- Current-state documents describe what happens now. Implementation history, WP numbers, commit hashes, debugging transcripts, and reasons for retiring a patch belong in commit messages.
- `plugin-detail.md` and `plugin-detail.en.md` are marketplace overview images, not summaries. Reference the packaged SVG by a path relative to `docs/` (`images/readme/project-overview.zh.svg` or `images/readme/project-overview.en.svg`); a `docs/images/...` path resolves to `docs/docs/images/...` and falls back to alt text.
- Drop sentences that carry no information, such as "first, it is important to clarify", "at its core", "completely", or "the highest".
- Copy identifiers, commands, paths, counts, defaults, error codes, and version strings from code or tests.
- Architecture is organized by runtime concern: topology, data flow, state and consistency, concurrency and resources, security, and client-host contracts. It does not walk through source files, and every invariant names its verification.
- Use one physical line per paragraph. Keep tables, lists, and code blocks in their existing format.
- `docs/x.md` and `docs/x.en.md` state the same facts, links, and counts. Write each language naturally; do not translate sentence by sentence.
- The ledger records upstream patches: upstream feature, defect, local patch, compromise, and upstream expectation. Internal invariants belong to `architecture.md`; build, test, and release gates belong to `development.md` and `tests/README.md`.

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
