<p align="right"><a href="development-notes.md"><b>中文</b></a></p>

# Development Notes

<!-- harness-reviewed: 0.3.0-rc.1 -->

Current host contract review: 2026-12-14, pin `0.3.0-rc.1`. This page keeps upstream patches only; every entry has been checked against the current implementation and tests.

## Upgrade Review

On every harness pin bump, check each entry's "upstream expectation": if it is now provided, migrate and delete the entry in the same change; if not, update only the pin and review date. Do not add an entry for a breaking change that is already adapted.

`0.3.0-rc.1` review evidence: the pin moves from `dsh-v0.2.3-alpha.4` to `dsh-v0.3.0-rc.1`. None of the five breaking commits in that window touches this plugin: `3b13fbfb3b` removes `@deepseek-ai/dsh-client-ui-rewind` (not a dependency here), `c79555ed73` changes the subagent provider API (the plugin creates no subagents), `e98d408df1` removes the declarative agents config (the plugin declares none), and `838adce48d`/`c753c36ca1` change exec-host naming and bootstrap (the plugin uses neither `ctx.host`, `execHost`, nor `sessionData`). That window spans the whole 0.3.0 line: 41 of the 85 `@deepseek-ai/dsh-*` packages in `devDependencies` changed, and those adaptations are covered by the 0.3.0 migration, typecheck, and tests. This section reviews upstream patches only, so it keeps the previous review baseline `dsh-v0.3.0-alpha.1`: across the same 85 packages, 82 are byte-identical, and the three that changed are `@deepseek-ai/dsh-client-ui-plugin-manager` (tests only), `@deepseek-ai/dsh-client-ui-primitives` (`HoverCard.tsx` and its test), and `@deepseek-ai/dsh-client-ui-session-panel` (a new activity item actions slot and an ActivitySection refactor); the newly declared `dsh-fs`, `dsh-sandbox`, `dsh-working-directory`, and `dsh-workspace` are also byte-identical in that baseline window. Only DN-60 concerns a changed package: `MarkdownText` still has no `remoteImages` policy, `render.tsx`'s `imageSource` is unchanged, `/client` still exports neither `parseGfmWithMath` nor `texParses`, and the vendored grammar's source hashes are unchanged, so the patch is still required. No upstream expectation is provided, so this round migrates and deletes no entry.

## DN-1: Suppressing panel parse completion notices

- **Upstream**: `@deepseek-ai/dsh-jobs` and `dsh-tool-jobs` (pin `0.3.0-rc.1`).
- **Upstream feature**: a panel parse job runs through `ctx.jobs`, and settlement posts a background-job status notice to the owning session.
- **Upstream defect**: the notice only asks the model to read the job output; a parse job's output is a receipt (artifactId, character count, bounded preview) with no body or readable path. An idle session is woken by `followup`, the model searches the host filesystem, and it produces an unsolicited report.
- **Local patch**: `EnrichmentParseJobs` in `src/enrichment/parse-jobs.ts` registers the job with `owner`, leaves `toolCall` empty, and holds overlapping `ctx.jobs.wait` successors (`holdNotice`, `PARSE_NOTICE_WAIT_MS`, `PARSE_NOTICE_REARM_MS`); settlement is marked `awaited`, so the tool-jobs delivery condition skips it. The waiters consume no output, cancel no job, and remove no settlement record.
- **Why this is a compromise**: `awaited` means "some caller received the terminal projection", not "the model should not know about this job"; any consumer that treats `awaited` as "the model consumed it" receives a false signal. The successor chain relies on Node timer ordering and microtask draining.
- **Upstream expectation**: add `notify?: false` (or `modelFacing?: false`) to `JobSpec` and carry it to `JobSettledData`; or let tool-jobs read `toolCall` from `JobSpec`/`JobSettledData` and notify only tool-created jobs. Either one deletes this patch.
- **Review trigger**: after every `npm run harness:pin`; search `notify`/`silent`/`modelFacing`/`toolCall` in `node_modules/@deepseek-ai/dsh-jobs/src/types.ts`, and check whether the tool-jobs settlement condition still skips only `awaited`.
- **Verification**: `tests/host/enrichment-parse-jobs-notice.spec.ts` covers completed, failed, killed, and cross-window cases, all `awaited === true`; deleting `holdNotice` must make them fail.
- **Follow-up**: use the new declaration or provenance inference; delete `holdNotice` and the two constants; replace the spec assertions with "a panel parse produces no notice, while a model-started background job still notifies"; sync `architecture.md` and `AGENTS.md`.

## DN-5: Package smoke must escape the parent npm dry-run mode

- **Upstream**: the npm 11 lifecycle (Node 24.22.3 bundles npm 11.19.1).
- **Upstream feature**: `npm publish --dry-run` runs `prepublishOnly`, and the smoke nests `npm pack`.
- **Upstream defect**: `npm_config_dry_run=true` is inherited, the nested pack produces zero tarballs, and `verify:pack` fails.
- **Local patch**: `scripts/smoke-archive-worker.mjs` removes the variable from the child environment; other npm settings still inherit.
- **Why this is a compromise**: it covers this smoke chain only; a new nested npm call must be re-checked.
- **Upstream expectation**: npm stops passing dry-run to lifecycle children or offers an explicit opt-out.
- **Review trigger**: release script chain, npm major, or a new child process; rerun `npm publish --dry-run`.
- **Verification**: the dry-run log contains `archive-worker pack smoke ok` and `verify-pack ok`; `release:check` passes.
- **Follow-up**: delete the environment scrub and keep the "smoke produces one real tarball" assertion.

## DN-7: Vendoring the semantic runtime into the package

- **Upstream**: pnpm 11 `strictDepBuilds`; `onnxruntime-web` transitively depends on `protobufjs`, which ships an empty `postinstall`.
- **Upstream feature**: local semantic ranking uses onnxruntime-web.
- **Upstream defect**: an undecided dependency build script makes the whole pnpm install exit non-zero (`ERR_PNPM_IGNORED_BUILDS`), and desktop plugin installation rolls back.
- **Local patch**: the runtime is not a dependency but a packaged asset: `scripts/vendor-onnxruntime.mjs` copies the Node entry, wasm glue, and binary into `assets/onnxruntime/<version>/`, writes `provenance.json` (source, bytes, SHA-256) and the MIT license; `semantic/runtime.ts` loads the entry by absolute URL and sets `env.wasm.wasmPaths` to that directory as a `file:` URL ending in `/`; the value reaches a dynamic `import()`, which rejects a drive-letter path; `verify:pack` checks hashes, the license, and that the three files are in the package.
- **Why this is a compromise**: the assets are generated and must be rebuilt on upgrades; `onnxruntime-common` remains a normal dependency; the package is 7.0 MB packed / 27.4 MB unpacked (`npm pack --dry-run`, 2026-11-21, including the vendored 14.8 MB wasm).
- **Upstream expectation**: pnpm allows or exempts the build script, or `protobufjs` 8.x ships no `postinstall`.
- **Review trigger**: onnxruntime-web upgrade (also update `SEMANTIC_RUNTIME_VERSION` and the exact devDependency), pnpm major, a new runtime dependency, or a change to how `wasmPaths` is resolved (a directory URL).
- **Verification**: `vendor-onnxruntime.spec.ts`, `enrichment-semantic-runtime.spec.ts`, `build-approvals.spec.ts`, `verify-pack.spec.ts`; install the packed artifact into a clean profile with pnpm 11 and expect zero approvals.
- **Follow-up**: move the runtime back to dependencies and delete the vendor script, packaged assets, and related guards.

## DN-9: The upstream "no session surface" refusal is prose only

- **Upstream**: `@deepseek-ai/dsh-client-ui-sidebar-right` (pin `0.3.0-rc.1`).
- **Upstream feature**: the panel opens a local PDF through `openResource`.
- **Upstream defect**: when the session has no mounted surface, upstream throws `new Error('sidebarRight: no session surface is mounted')` with no error code or distinguishable type.
- **Local patch**: a `NO_SESSION_SURFACE_REFUSAL` substring constant, matched with `includes` because upstream prefixes `sidebarRight: `; other failures keep their original message.
- **Why this is a compromise**: the message text is the only discriminator, so an upstream wording change breaks it.
- **Upstream expectation**: an error code or error type for this branch.
- **Review trigger**: every pin; run `rg "no session surface is mounted" ../deepseek-harness/packages/client/ui-sidebar-right/src`.
- **Verification**: `tests/client/library/library-panel.reader.spec.tsx` (the refusal becomes a panel message; a foreign refusal keeps its message).
- **Follow-up**: branch on the code and delete the substring constant.

## DN-10: Tool result text mirror

- **Upstream**: tool-card text in the pinned client UI.
- **Upstream feature**: the tool card formats text and non-text result blocks.
- **Upstream defect**: the result formatter is internal to the client package. The host also needs the text for presentation.
- **Local patch**: `resultTextOf` mirrors the default formatter: blocks meet at newline boundaries, a block already ending in a newline does not gain a second one, and content-less results with an error use the error name and code.
- **Why this is a compromise**: a change in the pinned formatter requires updating the local mirror.
- **Upstream expectation**: expose the default formatter from a host-safe public entry.
- **Review trigger**: compare the formatter at the release tag on every pin bump.
- **Verification**: `tests/client/presenters.spec.ts`.
- **Follow-up**: replace the mirror with the public formatter.

## DN-17: Style-token pin sources

- **Upstream**: the host theme and token sources at the pin.
- **Upstream feature**: client CSS consumes host tokens and `style:check` verifies it.
- **Upstream defect**: there is no complete public token manifest; sources are the theme sheets and runtime seams.
- **Local patch**: `scripts/style-tokens.mjs` reads the lockfile-installed exact theme in CI and the sibling pin tag for linked development; `RUNTIME_SEAMS`/`verifyRuntimeSeams` map each seam to a setting, CSS definition, or `setProperty` call; the source table and snapshot stay closed.
- **Why this is a compromise**: it depends on pinned internals, so a moved definition fails the gate.
- **Upstream expectation**: a complete public token manifest.
- **Review trigger**: pin, new token, or a moved upstream definition.
- **Verification**: `tokens:check` (inside `release:check`) and `style-tokens.spec.ts`.
- **Follow-up**: replace the source table with the public manifest and keep the exact pin and deletion checks.

## DN-24: Upstream mirrors, static lists, and search folding

- **Upstream**: Cordis enums, the Typert generator, tool-step declarations, and Zotero search internals.
- **Upstream feature**: service state/log enums, Typert RPC, step-level tool declarations, and search folding.
- **Upstream defect**: const enums have no runtime object; the Typert generator requires a monorepo layout; Zotero's `normalizeForSearch` is an internal implementation.
- **Local patch**: type-anchored numeric mirrors and exhaustive tables in `src/fiber-state.ts`; a strict descriptor table in `src/typert.ts` that derives host and browser members; dynamic write-tool registration; a `src/search-text.ts` mirror plus `scripts/verify-zotero-search.mjs`.
- **Why this is a compromise**: the mirrors must be reviewed on every pin/Zotero upgrade; the verifier treats the real source as authority and never generates expectations from the mirror.
- **Upstream expectation**: runtime enum exports; a Typert generator usable outside a monorepo; a stable Zotero search contract.
- **Review trigger**: pin, enum/log changes, tool-step declarations, generator layout, Zotero upgrade, or `search-text.ts` changes.
- **Verification**: `npm run typecheck`, `typert-parity`, remote contract and write-policy tests, `verify-zotero-search.mjs`.
- **Follow-up**: delete a mirror when runtime exports appear; migrate when the generator supports a standalone repository; on a search-equivalence failure, check the real source version first.

## DN-27: Tool parameter names are closed before execution

- **Upstream**: the tool parameter DSL (pin `0.3.0-rc.1`).
- **Upstream feature**: tool registration and parameter validation.
- **Upstream defect**: the DSL produces an open root object, so unknown root parameters are accepted.
- **Local patch**: the shared constructor marks the public schema `additionalProperties: false` and, on an unknown root parameter, calls the host `validateJsonSchemaValue` and throws `ToolArgsError` before any tool executes; declared fields still go through `defineTool`; unique approximate matches cover missing required/optional names without guessing ambiguous ones.
- **Why this is a compromise**: the local closure layer duplicates part of the host contract; dynamic background parameters are available only while registered.
- **Upstream expectation**: the host exposes a DSL for closed parameter roots.
- **Review trigger**: tool DSL, execution pipeline, argument error type, or new tools/dynamic parameters.
- **Verification**: `tool-parameter-closure` (all 30 real registrations and a zero-side-effect refusal), `parameter-correction`, and local/scholarly behavior tests.
- **Follow-up**: use the host capability and delete the local root-name refusal branch.

## DN-29: Public test support and registry entry differences

- **Upstream**: test-support packages (pin `0.3.0-rc.1`).
- **Upstream feature**: host-lane `executeModelToolFixture`, `TestClient`/`SlotTestRuntime`, and published entries.
- **Upstream defect**: the complete runtime root entry depends on loader-form `/client` artifacts; a package-internal Vitest 4 and the repository's Vitest 5 can split.
- **Local patch**: an exact published-entry list in the test-support source gate; `client-test-platform.mjs` maps declared type paths to explicitly published production sources and fails on a missing contract or file; a single Vitest instance; real `TestClient`/`SlotTestRuntime`; the pin script fills harness overrides.
- **Why this is a compromise**: the source map is a maintained list; a missing file fails the gate.
- **Upstream expectation**: `/client` entries published as directly executable ESM.
- **Review trigger**: test-support packages, client loader, test runner, or pin writer.
- **Verification**: host/tool real calls, `harness-state`, `test-lint`, locale/client DOM/release checks.
- **Follow-up**: delete the published-source map and entry exceptions.

## DN-40: Host deliverable button private-route adapter

- **Upstream**: `deliverables.file.actions` at the pin.
- **Upstream feature**: the deliverable-file action.
- **Upstream defect**: owner props provide no file path.
- **Local patch**: accept only `api/present.open` with one `sessionId`, a positive integer `seq`, and a nonnegative integer `index`, then locate the file through ChatSnapshot; log unknown routes or coordinates; keep the file context menu.
- **Why this is a compromise**: the private route is not a public contract; a change in the coordinate shape breaks it.
- **Upstream expectation**: a public path or file identity.
- **Review trigger**: pin, present-open route, or slot owner props.
- **Verification**: `tests/client/deliverables/`, `smoke:web-composition`.
- **Follow-up**: use the public field and delete the parser.

## DN-42: Button style ownership and content-row layout

- **Upstream**: the host `Button` at the pin.
- **Upstream feature**: every control uses the host Button.
- **Upstream defect**: only fixed block sizes `md`/`sm` exist; there is no intrinsic-content-height option.
- **Local patch**: `ContentButton` uses native `style.height="auto"` as its only host override; the title, metadata, and padding determine row height; shared IconButton adapter styles own icon geometry and narrow-pane icon seats; business styles override neither host colours nor geometry.
- **Why this is a compromise**: it is a restricted exception; type, horizontal padding, corners, hover, and focus still come from the host.
- **Upstream expectation**: a content-height or icon-button API.
- **Review trigger**: Button content-height/icon API, size ladder, or a new wrapper.
- **Verification**: the `control-style-ownership` gate (JSX imports to CSS; only `height:auto` and icon dimensions/radius are allowed); real browser acceptance.
- **Follow-up**: replace the adapter with the host API and keep the ownership gate.

## DN-49: Interface-language injection for explain answers

- **Upstream**: client `ctx.locale` and model requests at the pin.
- **Upstream feature**: explain and ask answers follow the interface language.
- **Upstream defect**: the active interface language exists only in the browser; host and model requests do not carry it.
- **Local patch**: `src/client/answer-language.ts` writes the language name (for example, `Simplified Chinese (简体中文, zh)`) into `parsedExplainPrompt` and `libraryAskFulltextPrompt`.
- **Why this is a compromise**: the prompt carries a display name; a new locale must first be nameable through `Intl.DisplayNames`.
- **Upstream expectation**: the host exposes the interface language to the model.
- **Review trigger**: `ctx.locale` service, prompt shape, or a new locale.
- **Verification**: `tests/client/answer-language.spec.ts`, `tests/client/library/parsed-document-*.spec.tsx`, `library-inspector.spec.tsx`.
- **Follow-up**: delete the client injection when the host exposes the language; keep the explain/ask behavior constraints.

## DN-50: Separate session approval and Zotero plan review

- **Upstream**: `conversation.approval.detail` and the host approval command (pin `0.3.0-rc.1`).
- **Upstream feature**: the host shows session approval and invocation details in the conversation.
- **Upstream defect**: the host approval command owns the single `conversation.approval.detail` slot, and its response lacks a field for full plan feedback.
- **Local patch**: after session approval, a separate Zotero plan card collects confirmation or complete revision feedback.
- **Why this is a compromise**: Agent write tools receive session authorization before presenting the specific write plan for review; `userWriteEnabled` directly authorizes Reader owner Remote writes.
- **Upstream expectation**: composable approval details and structured plan feedback in the approval response.
- **Review trigger**: check the approval detail slot and response types on each host pin upgrade.
- **Verification**: `tests/client/apply-gating.spec.ts`, `tests/client/apply.spec.ts`, and the plan-review and write specs.
- **Follow-up**: present the plan through composable host approval details and preserve complete revision feedback.

## DN-51: Scope Local API exports to requested items

- **Upstream**: the Zotero desktop Local API (`127.0.0.1:23119/api`, observed on `11.0-beta.6`).
- **Upstream feature**: `GET /users/0/items?itemKey=KEY` returns items by key and includes a parent's children in the response. `include=data,csljson` attaches each object's own CSL JSON export to its JSON row.
- **Upstream defect**: the extra child rows make exact-set verification fail for bibliography, BibTeX, and similar formats; a direct `format=csljson` request also writes expanded attachments or notes into the export body.
- **Local patch**: `fetchRawItemBatch` in `src/local/export-domain.ts` keeps only the requested keys and requires each one exactly once. The CSL JSON body is assembled from each verified row's `csljson` field in response order, with `entryIndex` marking each entry; citation keys come from the same rows.
- **Why this is a compromise**: the Local API still generates CSL JSON for expanded children, and the plugin can only select the requested records from the response. Other batch formats keep Zotero's returned bodies.
- **Upstream expectation**: a query option that disables child expansion for both the raw response and the export body.
- **Review trigger**: after Zotero changes item scopes or CSL JSON serialization, recheck the raw response and the export body with a parent that has an attachment and a note.
- **Verification**: `tests/local/export-item-scope.spec.ts` covers scope expansion, duplicate keys, explicitly requested children, and CSL JSON entry alignment.
- **Follow-up**: remove the adaptation when Zotero offers exact batch reads and batch exports with entry identities.

## DN-52: Search whole-library tags by name

- **Upstream**: the Zotero desktop Local API's personal and group library `/tags` endpoints (observed on `11.0-beta.6`).
- **Upstream feature**: `/tags` pages the whole library's tags, and the item-scoped `/items/.../tags` endpoints support name queries.
- **Upstream defect**: whole-library `/tags` ignores `q` and `qmode` and returns the unfiltered tags and total.
- **Local patch**: whole-library tag search reads the complete paged listing, matches names case-insensitively, then returns the filtered page and total.
- **Why this is a compromise**: each whole-library tag search scans the tag listing.
- **Upstream expectation**: the whole-library endpoint supports tag name matching and reports the filtered total.
- **Review trigger**: after a Zotero upgrade, query whole-library `/tags` for a subset of tags and check the results and total.
- **Verification**: `tests/local/browse.spec.ts` simulates the endpoint ignoring the query and checks matches on later pages, prefix matching, and empty results.
- **Follow-up**: once upstream supports whole-library search, check case and paging semantics before removing local filtering.

## DN-53: PDF.js canvas selection rendering fails inside a shadow root

- **Upstream**: `PDFViewer` in `pdfjs-dist` 6.3.289.
- **Upstream feature**: `enableSelectionRendering` paints the selection onto the page canvas, on by default when the browser supports `backdrop-filter`, and marks the text layer `selectionRendering` to make the native `::selection` transparent.
- **Upstream defect**: the canvas renderer reads `document.getSelection()`, whose range retargets to the shadow host in the main document, so `intersectsNode` never matches the text layer and nothing is painted; the native highlight is already off, so the reader shows no selection at all and only the toolbar actions reveal that anything was selected.
- **Local patch**: `mountPdf` passes `enableSelectionRendering: false` to the viewer, so the selection returns to native `::selection`, coloured by `--dsw-alias-bg-document-selection` in the shadow theme.
- **Why this is a compromise**: the sharper high-DPI outline of the canvas renderer and its speed are lost; native selection still works on scaled pages.
- **Upstream expectation**: selection reads go through `getComposedRanges` and match text layers inside the shadow root, or the canvas renderer stays off for shadow containers.
- **Review trigger**: after a `pdfjs-dist` upgrade, drag-select text on a shadow page and check that the highlight appears, while reading the `enableSelectionRendering` default and the selection API it uses.
- **Verification**: `tests/client/reader/pdf-runtime.spec.ts` asserts the viewer option; `scripts/smoke-reader-pdf.mjs` checks rendering and selection in a browser.
- **Follow-up**: once upstream handles shadow selections, drop the option and let the shadow theme go back to colours only.

## DN-55: The deliverables turn-data augmentation is not exported publicly

- **Upstream**: `@deepseek-ai/dsh-client-ui-deliverables` (pin `0.3.0-rc.1`).
- **Upstream feature**: the deliverables card reads this turn's produced paths, changes, and delivery coordinates through `ConversationTurnDataMap['deliverables']`.
- **Upstream defect**: the augmentation is declared only inside the package's `src/client/turn-deliverables.ts`; the public `/client` entry does not re-export it, and this repository forbids importing upstream `src/*` subpaths, so the client cannot type that key.
- **Local patch**: `src/client/deliverables-turn-data.d.ts` restates `ProducedPath`, `PresentedPath`, `ChangesTurnData`, `DeliverablesTurnData`, and the `deliverables` key against the public `PresentedFile` from `@deepseek-ai/dsh-tool-present/types`; `tests/client/deliverables/turn-data-contract.spec.ts` pins the shape to the production reader.
- **Why this is a compromise**: the shape exists twice, and upstream field changes surface only through the contract test.
- **Upstream expectation**: the public `/client` entry exports the augmentation, or the package provides a separate public types entry.
- **Review trigger**: on a pin bump, check the exports of `packages/client/ui-deliverables/src/client/index.ts` and the `declare module` in `turn-deliverables.ts`.
- **Verification**: `tests/client/deliverables/turn-data-contract.spec.ts`, `tests/client/deliverables/DeliverableZoteroAction.spec.tsx`.
- **Follow-up**: delete the local declaration and reference the public entry once upstream exports it.

## DN-56: Cap coalesced PDF.js byte ranges

- **Upstream**: `ChunkedStreamManager.groupChunks` in the PDF.js `6.3.289` Worker.
- **Upstream feature**: PDF reads coalesce consecutive missing chunks. Cross-reference recovery can request every chunk.
- **Upstream defect**: Coalesced ranges have no byte ceiling. Recovery can exceed the host RPC budget with one callback.
- **Local patch**: `scripts/build-reader-pdf.mjs` verifies the Worker digest and the unique expression, then caps coalesced ranges at 1 MiB.
- **Why this is a compromise**: The patch replaces an internal expression in the pinned release; upgrades must verify the replacement target and digest.
- **Upstream expectation**: PDF.js honors a configurable maximum transport range in normal reads and cross-reference recovery.
- **Review trigger**: A `pdfjs-dist` upgrade or a change to the host range limit.
- **Verification**: `READER_PDF_LARGE_RANGES=1 npm run smoke:reader-pdf` checks the range cap, full fingerprint, and Worker shutdown.
- **Follow-up**: Use the upstream limit and delete the build-time replacement. Keep the range checks.

## DN-57: Restored sidebar tabs drop their navigation params

- **Upstream**: `@deepseek-ai/dsh-client-ui-sidebar-right` (pin `0.3.0-rc.1`).
- **Upstream feature**: Resource tabs carry `params` through `sidebarRight.openResourceIn`; the `sidebar.right.pane.tab.title` seat renders the chip from `tab.navigation.params`, and the layout record captures `title(address)` once, at open time.
- **Upstream defect**: After a browser reload `TabDomain.sync` rebuilds the occurrence with `params: undefined` (`tab-domain.ts`, the `hold` branch) while the layout record keeps the open-time `title(address)`. A Reader tab therefore falls back from the file name to "Reader", and the document name used by captures, citations, and the saved visit is lost with it.
- **Local patch**: `src/client/reader/tab-title.ts` keeps up to 64 in-memory titles on open, note open, and Reader attachment switches so the host can call `title(address)` while creating the first `TabRecord`; title seats and document bodies read `params.title`, then the remembered title, then `tab.title`.
- **Why this is a compromise**: The in-memory title covers only the open that creates the record; the host's persisted `TabRecord.title` restores the name after a reload. The remaining Reader params (`position`, `evidenceQuote`, `artifactEvidence`, `expectedFingerprint`, `textCitation`, `noteVersion`) carry navigation intent: after a reload the tab opens the same document at its saved reading position, without replaying that jump or its verification.
- **Upstream expectation**: Restored tabs keep their navigation params, or `openResourceIn` lets the opener supply the tab title, so `title(address)` no longer needs local memory.
- **Review trigger**: On every pin bump, check whether `sync`/`hold` in `packages/client/ui-sidebar-right/src/client/tab-domain.ts` still rebuilds with `params: undefined`, and whether `tab-registry.ts` gained a restore hook.
- **Verification**: `tests/client/reader/tab-title.spec.ts` covers in-memory title memory and bounds; `tests/client/reader/register.title.spec.tsx` covers the open-time layout title, reading chip and body title from `tab.title` after restore, and the localized fallback when no title is provided.
- **Follow-up**: Delete `tab-title.ts` and both title fallbacks once upstream restores params or accepts an opener title; the title seat then reads `params.title` or the upstream title alone.

## DN-58: Recursive source-ledger validation hits the host schema depth limit

- **Upstream**: `@deepseek-ai/dsh-session-projection` (pin `0.3.0-rc.1`) and `@deepseek-ai/dsh-chunked-list` (pin `0.3.0-rc.1`).
- **Upstream feature**: Source projection stores and validates ordered source checkpoint records as a chunked-list chain.
- **Upstream defect**: The recursively composed checkpoint schema reaches the host schema nesting limit on a sufficiently long valid chain and rejects a readable session projection.
- **Local patch**: `src/session-projection/source-ledger.ts` walks each `previous` link iteratively, validates node shape with the Harness chunk schema, and rejects cycles; `tests/host/source-ledger-cache.spec.ts` covers a 100,000-block chain through schema replay, a malformed predecessor, and a cycle.
- **Why this is a compromise**: Iterative parsing preserves full chain length and node validation, while requiring local maintenance of the upstream chain representation's validation rules.
- **Upstream expectation**: Provide incremental or iterative checkpoint validation that accepts valid chains of any supported length, without exhausting schema recursion depth, and preserves the same node constraints.
- **Review trigger**: Upgrade the session-projection or chunked-list pin, or an upstream change to checkpoint schemas, chain nodes, or read APIs.
- **Verification**: `tests/host/source-ledger-cache.spec.ts` checks the 100,000-block replay, a malformed predecessor, and cycle detection; `npm run harness:check` verifies the pinned upstream version.
- **Follow-up**: Delete the local iterative validation and this entry once upstream iterative validation covers the full chain contract; keep the regression cases.

## DN-59: ui-conversation keeps file-reference in devDependencies

- **Upstream**: `@deepseek-ai/dsh-client-ui-conversation` (pin `0.3.0-rc.1`).
- **Upstream feature**: The Client assembly loads the file-reference capability as a module dependency.
- **Upstream defect**: `dsh-client-ui-conversation` imports `@deepseek-ai/dsh-file-reference` from `apply.ts`, but its published manifest still places the package in `devDependencies`; registry consumers do not install it from that field, so the plugin's client bundle needs it in the local manifest closure.
- **Local patch**: The root `devDependencies` declares the exact `@deepseek-ai/dsh-file-reference: 0.3.0-rc.1` so the build and client tests resolve the package at the pin; plugin source does not import it directly.
- **Why this is a compromise**: The host bundle references the package while leaving ownership to consumers in its published manifest; the plugin supplies the build input in devDependencies.
- **Upstream expectation**: `dsh-client-ui-conversation` declares `@deepseek-ai/dsh-file-reference` in its published `dependencies`.
- **Review trigger**: After a pin upgrade, check `packages/client/ui-conversation/package.json` at the target tag and the `apply.ts` import; remove this devDependency and entry once upstream moves it to `dependencies`.
- **Verification**: `npm run build:client` and `tests/host/development-notes.spec.ts` pass; remove the patch once the upstream manifest moves the package to `dependencies`.
- **Follow-up**: Remove the devDependency once upstream declares the runtime dependency; keep the client build and tests as the regression.

## DN-60: MarkdownText has no remote-image gate and does not expose the math grammar

- **Upstream**: `@deepseek-ai/dsh-client-ui-primitives` (pin `0.3.0-rc.1`).
- **Upstream feature**: Parsed documents render GFM and math through `MarkdownText`; `imageSource` in `render.tsx` emits remote images as `<img src>`, while `math.ts` treats a span as math only when `texParses` succeeds.
- **Upstream defect**: The pinned `MarkdownText` has no `remoteImages: 'allow' | 'block'` policy, and `imageSource` lets remote URLs through. Neither `parseGfmWithMath` nor `texParses` is exported from `/client`. The trigger is an image inside a span the host rejects as TeX, not an arbitrary `.png`: most image syntax is valid TeX. `&` (alignment tab), `#` (macro parameter), an unmatched `{`, or an undefined control sequence makes `texParses` fail, so the host falls back to GFM and emits `<img src>`; for example, `$![x](https://tracker.example/a?x=1&y=2)$` fails on `&`. The plugin previously pre-parsed with `micromark-extension-math`, which recognizes only `$...$`/`$$...$$` and does not validate KaTeX, so it missed this path and rewrote `\(...\)` as plain text, splitting formula semantics from the renderer.
- **Local patch**: `src/sources/vendor/host-math.ts` and `host-tex-parses.ts` are generated from the pinned host source and hash-locked by `src/sources/vendor/host-math.lock.json`; `src/client/remote-image-links.ts` and `src/enrichment/markdown-images.ts` both pre-parse with that grammar. Invalid TeX is no longer a math node, so its image nodes are walked and rewritten to explicit links; valid formulas stay math nodes. Every Markdown path in `ParsedDocumentTab.tsx` and `ReaderTextDocument.tsx` passes through this gate. P0 is closed.
- **Why this is a compromise**: The pin cannot accept `remoteImages`, and `/client` does not export the shared parser, so the plugin uses generated vendoring plus a pin hash instead of deep-importing host `src`. `scripts/sync-host-math.mjs --check` is part of `harness:check` and `release:check`: a pin or host-source change fails until the files are regenerated and the parity test passes.
- **Upstream expectation**: `MarkdownText` exposes a remote-image policy (`remoteImages: 'allow' | 'block'`, with block rendering alt text) and exports `parseGfmWithMath` from `/client`. After a new pin, the plugin passes `block`, replaces the vendored grammar with the shared parser, and deletes the sync script and local grammar.
- **Review trigger**: After every `npm run harness:pin`, check whether `packages/client/ui-primitives/src/client/markdown/MarkdownText.tsx` accepts `remoteImages`, whether `imageSource` in `render.tsx` enforces it, and whether `packages/client/ui-primitives/src/client/index.ts` exports the shared parser; `npm run harness:check` verifies the vendored files against the pin hash.
- **Verification**: `tests/client/remote-image-render.spec.tsx` proves both that the pinned host emits a remote `<img>` for invalid TeX without the gate and that the gated path has zero remote `<img>` and zero `fetch`/`Image` calls. `tests/client/host-math-parity.spec.ts` locks the source hashes and covers KaTeX fallback for `$...$`, `$$...$$`, `\(...\)`, and `\[...\]`. `tests/client/remote-image-links.spec.ts` and `tests/host/enrichment-image-contract.spec.ts` cover the render gate and the image manifest with the same grammar.
- **Follow-up**: After the upstream tag, run `npm run harness:pin`, pass `remoteImages="block"` in `ParsedDocumentTab`/`ReaderTextDocument`, delete `src/sources/vendor`, `sync-host-math.mjs`, and the lock, keep the "never fall back to allow" test, then delete this entry.

## DN-61: The plan-review intent has no localized display

- **Upstream**: `@deepseek-ai/dsh-user-questions` (pin `0.3.0-rc.1`).
- **Upstream feature**: The `plan-review` intent carries only `kind`, `approve`, and an optional `callId`; the `approval` intent is the one with `display: { question, detail, approve }`.
- **Upstream defect**: The question and Apply/Cancel options in `src/write-approval.ts` can only send English wire copy; they cannot localize to the browser locale.
- **Local patch**: None. The plugin adds no locale split or second answer value; `ctx.locale` is client-only, so the host-side `askPlanApproval` cannot read the browser locale. Writing Chinese into `option.label` would change the `approve` answer value and break `selected[0] === APPROVE_LABEL`.
- **Why this is a compromise**: This is a protocol gap in the host `plan-review` intent; the plugin cannot close it without changing the answer contract, and fake localization would create a second protocol branch.
- **Upstream expectation**: The `plan-review` intent adds an optional `display`; the client plan card renders that display while answers keep the stable label.
- **Review trigger**: After every `@deepseek-ai/dsh-user-questions` upgrade, check whether `packages/interaction/user-questions/src/types.ts` gives `plan-review` a `display`; adapt and test separately once it does.
- **Verification**: The wire labels in `src/write-approval.ts` stay unchanged; this gap introduces no runtime branch or compatibility layer.
- **Follow-up**: After upstream publishes `display`, the plugin passes localized copy, adds tests, and deletes this entry.

## DN-62: PTC root prompt surface omits program bindings

- **Upstream**: `@deepseek-ai/dsh-tools` and `@deepseek-ai/dsh-tool-registry-ptc` (pin `0.3.0-rc.1`).
- **Upstream feature**: A PTC root becomes the selected root through `ctx.tools.setRoot()`; `ToolStep.declarations` lists only the directly callable root entry `run_code`, while `PtcToolRegistry.bindings(agent, step)` renders the program bindings into `tools:sdk` and fixes them for the model step on first query.
- **Upstream defect**: `ToolsService` exposes no public way to select the root or read program bindings for a `ToolStep`. `PtcToolRegistry.declaredBy()` and `bindings()` are public, but the instance lives only in `ToolsService`'s private `roots`. The plugin prompt read only `step.declarations`, so under a PTC root it treated visible Zotero, parsed-search, and scholarly tools as absent.
- **Local patch**: When a step declares `run_code`, `src/step-tools.ts` reads `ToolsService.selectBaseRoot(step.agent)` through a structured adapter, verifies that the selected root exposes `declaredBy` and `bindings` and reports `declaredBy(step) === true`, then merges the names from `bindings(step.agent, step)` into the step's tool-name set. A missing contract or undeclared step throws explicitly instead of falling back to declarations alone.
- **Why this is a compromise**: It depends on the TypeScript-private method `selectBaseRoot` and the PTC root's internal method shape. An upstream change fails loudly in the real-package tests and pin review instead of silently producing a false empty or full tool prompt.
- **Upstream expectation**: `ToolsService` exposes a public API for the selected root, visible tools, or program bindings of a step, or `ToolStep` carries the step's fixed binding names.
- **Review trigger**: After every `npm run harness:pin`, check `ToolsService.selectBaseRoot` in `node_modules/@deepseek-ai/dsh-tools/src/index.ts`, and `PtcToolRegistry.bindings`, `declaredBy`, and the step-pinning semantics in `node_modules/@deepseek-ai/dsh-tool-registry-ptc/src/index.ts`; `npm run harness:check` verifies the pinned version.
- **Verification**: `tests/unit/step-tools.spec.ts` covers the adapter shape, guards, caching, and missing/mismatched errors. `tests/host/write/prompt-ptc.spec.ts` and `tests/scholarly/prompt-ptc.spec.ts` use the real pinned PTC root to verify that policy sections and `tools:sdk` agree on the tool surface across full read/write, read-only, restricted agents and subagents, step pinning, parsed-search, zero-tool, and cross-component write cases.
- **Follow-up**: When upstream exposes a public step visibility or program-binding API, switch to that contract, delete the `selectBaseRoot` structured adapter and DN-62, and keep the PTC regression cases.
