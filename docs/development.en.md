<p align="right"><a href="development.md"><b>中文</b></a></p>

# Development Guide

## Repository Structure

```text
src/
  index.ts              # Plugin entry (pure re-export)
  service.ts            # ZoteroService (Cordis service: tool wiring and provider lifecycle)
  service-config.ts     # Transport-rebuild config keys and the LocalApiLimits mapping
  service-lifecycle.ts  # Config commit validation and volatile-update handling
  shell-write-approval.ts # Approval seam for shell commands that write to the local API directly
  subagent-guard.ts     # Subagent write policy: installs a deny set once per session lineage, masks late-registered write tools, and keeps an execution-time guard
  tool-diagnostics.ts   # Tool execution diagnostics recording
  tool-registration.ts  # Read/write tool registration lists
  skills/               # Host-only research SOP definitions, recipes and component-scoped registration; see skills.en.md for maintenance and verification
  library/              # Literature panel subcomponent (ZoteroLibraryService, config schema)
  library-views.ts      # Bidirectional mapping between the literature panel's wire views and domain requests (including export)
  library-write.ts      # Session write entry: enters the registered tool pipeline and approval seam
  local/provider.ts     # LocalApiProvider (Zotero Local API adapter)
  local/*-domain.ts     # Domain pipelines (search, export, changes, browse, write, and so on)
  local/                # Helper modules: detail, retrieve, retrieve-fulltext, attachment-location, scope-directory, scope-paths, search-index, search-query, item-schema-directory, changes-cursor, item-batch, and so on
  local/write-*.ts      # Write modules: write-domain plus batch, collections, item-lists, library-maintenance, notes, refs, saved-searches, verdicts, deps
  http-client.ts        # HTTP transport (loopback fetch, streaming, and concurrency slot control)
  config.ts             # Configuration schema and validation
  types.ts              # Domain DTOs and type definitions
  contract.ts           # Remote wire protocol surface and constants
  wire-schemas.ts       # Wire boundary zod schemas shared by both halves
  creators.ts           # Creator display formatting (shared by both halves)
  media-types.ts        # Media type constants (shared by both halves)
  diagnostics.ts        # In-process diagnostics ring buffer, entry model, and sink
  wire-schemas.ts       # Strict wire schemas shared by Host and client (zod)
  abort.ts              # The single spelling of the caller-cancellation error (harness TOOL_ABORTED)
  errors.ts             # Error classes and error codes
  json.ts               # Lossless JSON read helpers
  evidence-item.ts      # Passage item projection definitions (shared by both halves)
  browse-rows.ts        # Browse row classification (shared by both halves)
  changes-contract.ts   # Shared wire descriptors for the changes projection
  transport-bounds.ts      # Response-body limits shared by the local and scholarly transports
  transport-diagnostics.ts # Transport-layer diagnostic line recording (request lines, cancellation, and degradation)
  constants.ts             # Constant definitions
  concurrency.ts        # Bounded concurrency controller
  job-runner.ts         # ctx.jobs background-job adapter for the heavy tools
  evidence.ts           # BM25 ranking algorithm
  search-text.ts        # Search folding identical to Zotero normalizeForSearch
  attachments.ts        # Attachment selection and priority logic
  normalize-children.ts # Normalization of note, annotation, and attachment child rows
  normalize-context.ts  # Shared identity and text rules for normalization
  normalize-item-detail.ts # Normalization of item detail and its child listings
  normalize-saved-search.ts # Normalization of saved-search conditions
  normalize-scope.ts    # Normalization of collection/saved-search identity entries
  normalize-search.ts   # Normalization of search hits and shared item facts
  presentation-meta.ts  # Presentation projection for tool results
  refs.ts               # Zotero ref syntax parsing and formatting
  ref-grammar.ts        # Reference syntax validation patterns
  export-items.ts       # BibTeX entry key grammar and field extraction
  export-mapping.ts     # Citation and batch item mapping
  export-limits.ts      # Ref count cap shared by zotero_export and the literature panel export endpoint
  prompt.ts             # Model-facing system prompt
  write-approval.ts     # Two-tier write confirmation (approval policy and plan review card)
  write-auth.ts         # Zotero local write key acquisition and persistence
  write-http.ts         # Local write HTTP request handling
  write-item-rules.ts   # Write fields and update rules (shared by tools and the write domain)
  shell-write-detector.ts # Detection for shell commands that write to the local API directly (a hit becomes one approval; best-effort)
  remote.ts             # Web-side Remote service
  typert.ts             # Typert manifest
  settings-namespace.ts # Settings namespace constants
  tools/                # 24 local model tool definitions (9 read + 15 write)
  tools/degradable.ts   # Degrade rule for write-tool plan previews (degrade only when unreachable or ambiguous)
  client/               # Browser side (settings page, literature trail, literature panel, tool card views)
tests/                  # Unit tests and end-to-end test cases
```

## Documentation assets

Maintain the 13 zh/en doc pairs under `docs/` together. Terms and boundaries follow the [product model](product-model.en.md).

| Document                                       | Contents                                                                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [Getting started](getting-started.en.md)       | Installation, prerequisites, and connection verification                                                                  |
| [Product model](product-model.en.md)           | Two entry points, two UI surfaces, component division, and system boundaries: the single source for naming and boundaries |
| [Features](features.en.md)                     | Conversation capabilities, literature trail, literature panel, writing, and scholarly search                              |
| [Research SOP skills](skills.en.md)            | 18 professional SOPs and five composite workflows, batch budgets, and evidence boundaries                                 |
| [Tool reference](tools.en.md)                  | 24 local tools (9 read + 15 write) and 7 scholarly retrieval tools                                                        |
| [Configuration reference](configuration.en.md) | Five settings namespaces, 87 fields, and the hot-reload mechanism                                                         |
| [Troubleshooting](troubleshooting.en.md)       | Common issues, causes, and diagnostic steps                                                                               |
| [Architecture](architecture.en.md)             | Data flow, layer responsibilities, and design boundaries                                                                  |
| [Document Reader](reader.en.md)                | Document Reader component, document formats, reading state, budgets, and compatibility baseline                           |
| [Development guide](development.en.md)         | Build, test, debug, and release flows                                                                                     |
| [Development notes](development-notes.en.md)   | Constraints, behavior boundaries, and migrations to revisit during future development                                     |
| [Docs index](index.en.md)                      | Entry point for the reader docs                                                                                           |

Product structure and terminology live in [Product model](product-model.en.md); agent and contributor rules are in `AGENTS.md` at the repository root.

## Installation and Build

```sh
npm install                  # Install dependencies (as a sibling of deepseek-harness)
npm test                     # Unit tests and test specification checks
npm run typecheck            # Type check (Node, host-test, browser, browser-test, browser-host test, and CLI projects)
npm run build                # Compile all artifacts (tsc → lib/, esbuild → lib/client.js)
npm run build:client         # Build the browser artifact only
npm run test:coverage        # Coverage gate check
npm run test:calibration     # Semantic calibration self-check (offline protocol, no model loading)
npm run harness:check        # Check the upstream Harness version pin and artifact consistency
npm run harness:pin -- <ver> # Update every Harness dependency pin together
npm run deps:check           # Query the registry for direct dependencies behind their latest release
npm run verify:pack          # Validate the packed tarball, including the packaged runtime's and PDF.js runtime's hashes and license
npm run assets:semantic      # Download and verify the pinned local semantic models into ~/.dsh/models
npm run assets:runtime       # Regenerate the packaged semantic runtime from its dev dependency
npm run assets:readme        # Regenerate the bilingual README SVGs (requires python3)
npm run assets:readme:check  # Verify the committed SVGs match the generator; release:check runs it
npm run assets:market        # Regenerate the plugin-market PNGs (also requires rsvg-convert)
npm run smoke -- --profile-dir <profile-dir> # Installed profile + dsh runtime; execute all eight read arms against real Zotero
npm run smoke:scholarly      # Manual online scholarly_get acceptance through production DNS/undici/TLS
npm run smoke:discovery      # Packed artifact → temporary profile (no build approval needed) → dsh web boot probe
npm run smoke:web-composition # Add the browser composition acceptance on top of smoke:discovery
npm run smoke:reader-document # Verify the HTML, Markdown and TXT reader runtime in a real browser
npm run release:branch       # Cut the publishable release branch (manifest-driven)
npm run release:check        # Release gate: format, README assets, strict pin, tests/hooks, tokens, host recipes, styles, build, types, coverage, calibration, pack
npm run link:local-harness   # Link the @deepseek-ai/dsh-* dependencies to the sibling checkout
npm run dev                  # Watch Node-side sources and compile incrementally
npm run dev:client           # Watch browser-side sources and bundle incrementally
npm run lint:hooks           # React hook order and dependencies; warnings fail the gate
npm run lint:test            # Run the test specification guards only
npm run style:check          # Client stylesheet guard against the host design token snapshot
npm run tokens:write         # Refresh the style token snapshot after a harness upgrade
npm run recipes:check        # Host recipe baseline: neither half drifted, and each mirror still matches the host
npm run recipes:write        # Re-read the host rules at the new pin after a pin bump
npm run recipes:accept       # Re-read the properties the mirrors take, after a deliberate mirror change
npm run test:watch           # vitest watch mode
npm run test:integration     # Read-only integration tests against real Zotero on 127.0.0.1:23119
npm run format               # Run Prettier formatting
npm run format:check         # Check code formatting
```

`prepare` (triggered by `npm install`) builds `lib/` from source; `prepublishOnly` runs `release:check` before a publish can go out.

The parsed reader's snapshots, file reads and Worker behavior are covered by `tests/host/enrichment-read-*`, `enrichment-artifact-*` and `enrichment-archive-worker`; browser resource ownership, complete document publication and interactions are covered by `tests/client/library/parsed-document-*` and `parsed-resource-composition`. `verify:pack` executes the emitted JS Worker from an actual npm tarball. After building, run `node scripts/smoke-parsed-ui.mjs` to check real components in Chromium across light/dark and narrow/wide layouts, selection menus and complete refreshes; remote responses are controlled. Point `TMPDIR` at a dedicated external scratch directory before running `node scripts/measure-parsed-archive.mjs`; it compares Host event-loop delay for synchronous and Worker extraction of the same synthetic archive containing 128 MiB of figures, writing `$TMPDIR/dsh-zotero-archive-performance.json`. Neither check calls Zotero or MinerU; live uploads still require separate acceptance.

Note: this repository is usually developed next to `deepseek-harness` as a sibling directory. Type declarations are read from the upstream build artifacts through symlinks. When upstream code changes, build upstream first to synchronize the declaration files.

Released `@deepseek-ai/dsh-client-*` packages declare their third-party runtime dependencies in their own `devDependencies` (the shell provides them when bundling) and reference `.module.css` files directly from `lib/`. This repository therefore mirrors those third-party dependencies in `devDependencies` and lists `@deepseek-ai/dsh-client-*` as inlined in `vitest.config.ts`, so the client test lane also runs in an environment with only a registry install and no sibling checkout (CI).

### Upstream artifact freshness check

`npm run harness:check` first checks the running Node.js against `engines.node` in `package.json`, then checks upstream artifact freshness and the version pin independently.

1. Declarations versus source: checks that `lib/types/*.d.ts` is newer than the corresponding upstream source, so type checking never reads an interface compiled from outdated source. The remedy is to rebuild the declarations and the Node-side artifacts.
2. Browser runtime versus declarations: checks that a client package's `lib/client.js` is newer than its own client declarations, so the runtime the page loads never lags the declarations the compiler read. The remedy is to rebuild the browser artifacts only.

```sh
pnpm --dir ../deepseek-harness run build             # check 1: rebuild declarations and Node-side artifacts
pnpm --dir ../deepseek-harness run build:lib:client   # check 2: rebuild browser artifacts only
```

Without `--strict`, both checks print a note. With `--strict` (the mode `release:check` uses), both become problems that block the run. A missing declaration file is a problem in both modes, because type checking cannot resolve it at all.

The same script also validates the vendored framework packages: the lower bound of every `cordis`, `cosmokit`, `schemastery`, and `cordis-plugin-*` range in `dependencies` / `devDependencies` / `peerDependencies` must equal the version in the sibling's `vendor/<pkg>/package.json`, and a mismatch fails outright in both modes. These packages do not follow the Harness version pin, and a `^X.Y.Z-alpha.N` lower bound leaves two copies of `cordis` in one profile.

### Pin upgrade checklist

`npm run harness:pin -- <ver>` updates the toolchain snapshot and consumer manifest from the target upstream tag. Refresh both lockfiles, then run `harness:check`. When the upstream tag is available, the check also verifies the source commit and `packageManager`.

```sh
npm install --package-lock-only
npm install --package-lock-only --prefix tests/fixtures/dsh-cli-consumer
npm run harness:check
```

Also review the upstream semantics mirrored in this repository.

```sh
pin=$(node -p "require('./package.json').devDependencies['@deepseek-ai/dsh-agent']")
git -C ../deepseek-harness grep -n -E 'ClientBundleRegistration|ClientModuleMetaFactory' "dsh-v$pin" -- packages/client/modules/src/client
git -C ../deepseek-harness grep -n 'stylesheets' "dsh-v$pin" -- packages/client/ui-renderer/src/client/styles
git -C ../deepseek-harness show "dsh-v$pin:packages/client/ui-chat/src/client/contract/chat-nodes.ts" | rg -n 'export function isSettledTool' -A 3
git -C ../deepseek-harness show "dsh-v$pin:packages/client/ui-tool/src/client/tool/models/tool-call-model.ts" | rg -n 'export function resultText' -A 13
```

The client bundle hands its stylesheets over with the upstream `meta.stylesheets` shape; `build-client` fails when the stylesheets are missing or the shape changes. `isSettledTool` is publicly exported from `@deepseek-ai/dsh-client-ui-chat/client`; `resultText` has no public entry. Both mirrors are reused by the host half, so neither can become a value import. If an upstream implementation changes (especially the empty-content-with-error fallback and the `preparing` decision), update the degradation matrix in `tests/client/presenters.spec.ts` with it.

On each pin bump, review the client registration and renderer's `meta.stylesheets` contract: the build verifies the bundle metadata, and the browser smoke checks that the host renderer applies the settings stylesheet. The mounted credentials service resolves the credentials and must hold a value for each configured reference.

A harness upgrade can change the style recipes mirrored by this repository. `npm run recipes:check` fails if the baseline pin differs from the current pin, a host rule or mirror declaration changes, or a mirror no longer matches the host. After a pin bump, run `npm run recipes:write` to re-read the host rules; the check lists properties each mirror must reconcile. Update each mirror to match the host or record the reason for an intentional difference in its `differences`, then run `npm run recipes:accept` and confirm `recipes:check` passes. If a host selector changes, update the corresponding `host` entry in `tests/fixtures/host-recipes.json`.

## Integration Tests

```sh
npm run test:integration
```

Integration tests need a local Zotero running at `127.0.0.1:23119` with local API communication enabled.

## Parsed Search Benchmark

The 2026-11-21 run used an Apple M4 Pro with 24 GiB of RAM, macOS arm64, and Node 24.20.0. The corpus contains the English titles and abstracts of 5,183 public papers. The run kept the 300 queries with test judgments in dataset order and selected 120 at indices `floor(i * 300 / 120)`. All methods used the same document-level relevance judgments. The FTS5 index held 8,836 passages. A `deepseek-flash` request reordered each FTS5 top-20 list of distinct documents using their public titles and abstracts. [SciFact corpus](https://huggingface.co/datasets/BeIR/scifact) · [Test judgments](https://huggingface.co/datasets/BeIR/scifact-qrels)

| Method                                         | Recall@20 | MRR@20 | nDCG@10 |                          p95 |
| ---------------------------------------------- | --------: | -----: | ------: | ---------------------------: |
| In-memory BM25 (prepared index)                |    0.8208 | 0.6328 |  0.6690 |                      5.36 ms |
| SQLite FTS5 (full corpus)                      |    0.8208 | 0.6333 |  0.6692 |                     23.59 ms |
| KaLM reranking of FTS5 candidates (native CPU) |    0.8208 | 0.7009 |  0.7249 |            22.69 ms (rerank) |
| Remote model reranking of FTS5 candidates      |    0.8208 | 0.7410 |  0.7581 | 1,266.52 ms (rerank request) |
| Granite-97M (production WASM)                  |    0.8167 | 0.6343 |  0.6572 |                     49.72 ms |
| Granite-97M (native CPU)                       |    0.8625 | 0.6752 |  0.7026 |                      7.70 ms |
| KaLM-0.5B (native CPU)                         |    0.8958 | 0.7166 |  0.7478 |                     30.38 ms |

Rebuilding the in-memory BM25 index per query measured 363.46 ms at p95 across 12 queries. The SQLite build took 2.40 seconds and the main database occupied 26.1 MiB. The scale run used 5,000 expanded synthetic documents and 107,289 passages. It took 12.67 seconds to build, occupied 284.9 MiB, and reached 198.65 ms at p95 with `PRAGMA quick_check` returning `ok`. SQLite latency includes the worker round trip, writing the allowed-document list, and ranking. The library and collection entry points also verify Zotero sources and Markdown bytes. These are full-corpus timings. Restricted scopes compute their own term statistics and need separate timing.

On the fixed set of FTS5 candidates, KaLM reranked using the cached document vectors and their cosine similarity to the query vector. It improved nDCG@10 by 0.0557, and the remote model improved it by 0.0889. Recall@20 was 0.8208 for both. The 120 remote rerank requests used 837,954 tokens. Reranking timings start after candidate retrieval.

ONNX encodes one normalized vector per title and abstract. Query latency includes query encoding, cosine scoring, and sorting. The production Granite-97M WASM run took 70.64 minutes to encode the corpus and increased RSS by about 1.40 GiB from startup. The native experiment uses a separate ONNX Runtime Node 1.31.1 installation with six intra-op CPU threads and the same production tokenization, pooling, and normalization. Granite and KaLM took 4.55 and 31.07 minutes, respectively, to encode the corpus. Their peak process RSS was 5.41 and 7.44 GiB, and their raw vectors occupied 7.59 and 17.72 MiB.

KaLM found evidence for 12 queries where FTS5 returned no judged relevant document, and FTS5 found evidence for three queries KaLM missed. The union of both top-20 lists reached 0.9250 recall with up to 40 candidates. Equal-weight reciprocal rank fusion (RRF, `k=60`) with a 20-document limit reached 0.9083 Recall@20 and 0.7415 nDCG@10 for FTS5 plus KaLM, and 0.8917 and 0.7231 for FTS5 plus Granite. The plugin persists FTS5 for cross-document search and uses prepared in-memory BM25 with optional local ONNX for single-paper evidence. The fusion, corpus-wide vector search, and reranking results come from the public abstract experiment.

The `bilingual` tier uses pinned KaLM-0.5B INT8 weights. The model file is 562,341,284 bytes and produces 896-dimensional vectors. A spot check of the production worker used 24 SciFact abstracts in batches of eight and 12 queries. The worker encoded the abstracts in 240.88 seconds after model load, and query encoding reached 754.18 ms at p95. Across the 36 inputs, the lowest cosine between the native and WASM vectors for the same input was 0.91495. The spot check overlapped the native corpus build, so the timings include contention on a shared machine. [Pinned KaLM INT8 release](https://huggingface.co/thomasht86/KaLM-embedding-multilingual-mini-instruct-v2.5-ONNX/tree/1ef826ab24cfcf52243ea16fefaf239b8c7fa285/onnx)

## Semantic admission tiers

Each tier's `floor` (absolute cosine gate) and `margin` (tolerance below the best cosine) live in `src/enrichment/semantic/model-profiles.ts`. An installed bundle works immediately; unknown tiers fail explicitly with `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE`.

On 2026-11-17, all six pinned ONNX bundles were encoded through the production worker. Raw vectors and the complete report are archived in `tests/fixtures/semantic-admission/`. The authored regression dataset in `tests/helpers/semantic-recall-fixtures.ts` has 24 cases: 20 paraphrases, two lexical and two duplicate controls. Each has eight passages and one labeled answer. The English tier uses 12 English cases, including ten paraphrases. Removing each answer produces a seven-passage unrelated control corpus. This is separate from the five-feature logistic protocol under `semantic-calibration/`.

| Tier        |    floor | margin | Paraphrase cases | Paraphrase recall@4 | Paraphrase MRR | Control corpus hits |
| ----------- | -------: | -----: | ---------------: | ------------------: | -------------: | ------------------: |
| balanced    |    0.427 |   0.12 |               20 |                 90% |            0.9 |                0/24 |
| lightweight |    0.797 |   0.02 |               20 |                 55% |           0.55 |                0/24 |
| bilingual   |    0.515 |   0.12 |               20 |                 90% |            0.9 |                0/24 |
| english     |    0.593 |   0.12 |               10 |                 80% |            0.8 |                0/12 |
| hybrid      | 0.509118 |   0.12 |               20 |                 90% |            0.9 |                0/24 |
| academic    |    0.584 |   0.12 |               20 |                 95% |           0.95 |                0/24 |

BM25 answer recall@4 is 0% on those paraphrase questions. The full regression dataset includes lexical controls, so its BM25 recall@4 is 4/24 (2/12 for English); keep the two denominators separate. Margins are fixed policy limits; this run does not claim independently fitted optimal margins. Every current floor exceeds the strongest measured answer-removed cosine. Hybrid's 0.509118 floor is its measured maximum 0.508117562 plus a 0.001 safety distance, rounded upward to six decimals, replacing the old 0.461 that admitted two controls; paraphrase recall on this set is unchanged.

On 2026-11-21, the run downloaded and verified all five pinned KaLM files. The production WASM worker encoded all 66 unique inputs and reproduced the archived admission results. KaLM retrieved the labeled passage in 18/20 paraphrase cases, with 10/10 in English and 8/10 in Chinese, and returned zero hits across 24 unrelated controls. The archived Granite results were 6/10 in English and 5/10 in Chinese. Each tier used its fixed `floor` and `margin` from the table.

These are checks on the same regression set, not external annotation, real PDF extraction, heldout effectiveness or production false-positive guarantees. Tiers still miss answers. The report records model identity, input digests, vector-file SHA-256, per-case cosines and semantic/BM25 rankings. Automated tests only recompute archived vectors; they never load models or use the network.

Re-measure through this complete workflow. Encoding is explicit manual model execution; the other steps read local data:

In fish, point `TMPDIR` at an existing, non-symlink external scratch directory first; the benchmark scripts write only under that directory.

```fish
set -gx TMPDIR /path/to/external-scratch
npm run build
npm run assets:semantic -- --model=<key> --dir=<model-root>
node scripts/semantic-calibration/prepare-admission.mjs > "$TMPDIR/admission-input.json"
node scripts/semantic-calibration/encode-admission.mjs --request "$TMPDIR/admission-input.json" --model <key> --dir <model-root> --out "$TMPDIR/<key>-vectors.json"
node scripts/semantic-calibration/measure-admission.mjs --embeddings "$TMPDIR/<key>-vectors.json" > "$TMPDIR/<key>-report.json"
```

The encoder creates its output exclusively; choose a new path for each rerun. Measurement reports include explicit floor/margin proposals and their support limits. Review the per-case evidence before changing policies and updating archived vectors/reports. The logistic threshold from `fit.mjs` does not generate cosine floors. `self-check.mjs` and `validate.mjs` still verify the separate offline fitting protocol.

## Build Artifacts

Local builds generate source maps and `lib/.build-state.json` for debugging and build freshness checks. The release tarball includes JavaScript, TypeScript declarations, and the PDF Reader license and notice from `lib/`.

- Node artifact (`lib/`): compiled by `tsc`, containing service logic, tool definitions, the provider, and the transport layer;
- Browser artifact (`lib/client.js`): bundled by `esbuild`, containing the settings page, the literature trail, the literature panel, and session cards.

## Engineering Constraints

- **Build and release identity**: `scripts/build-state.mjs` records digests of source files, scripts, configuration, lockfile, toolchain, and every artifact after a complete build/prepare; the release artifact is one tarball with scripts, devDependencies, and development-only overrides removed. `release-artifact.mjs`, `release-tar.mjs`, and `publish-release-branch.mjs` bind the source SHA, file closure, per-file digests, tarball digest, and package contents; the publish job uses the read old ref as a CAS lease and rejects stable-channel source rollback or byte changes, while the rolling channel reinitializes from current main after a history rewrite. Verified by `build-state.spec.ts`, `release-artifact.spec.ts`, `release-branch.spec.ts`, and `release:check`.
- **Style-token sources**: CI reads the exact lockfile-installed theme sources for dsw/ds, while linked development reads the sibling pin tag; `RUNTIME_SEAMS` in `scripts/style-tokens.mjs` maps each seam to the current pin's setting, CSS definition, or `setProperty` call, and the source table stays closed with the snapshot. Verified by `tokens:check` (inside `release:check`) and `style-tokens.spec.ts`.
- **Client platform manifest**: when the sibling is present, `scripts/client-graph-authority.mjs` reads the pin tag's `PLATFORM_MODULES` through the TypeScript AST and rejects every external the host does not provide; registry-only checks use fixed-input gate tests. Manual UI acceptance reuses `pinnedHarness`/`pinThemeSheets` and records the DOM, console errors, and screenshots. Verified by the `client-graph-authority` mutation tests, `harness:check`, and `smoke-parsed-ui.mjs`.
- **React Hooks and script types**: client sources and browser tests run `rules-of-hooks` and `exhaustive-deps`, and any warning fails `lint:hooks`; Babel parses TS/JSX while `.ts` stays JSX-free; `tsconfig.scripts.json` checks every `.mjs` file under `scripts/` with `checkJs`, and `typecheck:after-build` runs after the build to type-check the remaining five projects. Verified by `react-hooks.spec.ts`, `harness-artifacts.spec.ts`, `npm run lint:hooks`, and `npm run typecheck`.
- **Style gate**: `scripts/shared/css-syntax.mjs` parses rules, declarations, selectors, and media conditions with CSSTree; token references must resolve in the snapshot, font literals must come from the host ladder (`--dsw-font-*`) or follow the content size axis (`--dsh-content-font-size*`), font weight stays at or under 500, colours include named colours, modern functions, and variable fallbacks, no declaration names a `--dsw-static-*` palette step, a full-round radius pairs with `corner-shape: round`, state borders are 1px and neutral borders 0.5px, hover and touch type-size conditions must not match under the opposite capability, and reduced motion must actually set transition/animation to none. No stylesheet or client script under `src` reads or writes the theme presenter's document attributes (`data-ds-dark-theme`, `data-ds-theme-source`), and a `className` or `style` handed to the host `Button` or to the local `IconButton`, `ContentButton`, and `ResponsiveActionButton` carries no control design (padding, size, background, colour, type, border, outline, shadow). Two rules stay review-enforced: every control is a host primitive or a text-link/reset button, and `className` stays layout-only on host controls outside the `Button` family such as `Tag` and `Input`. Verified by `style-guard*.spec.ts`, `control-style-ownership.spec.ts`, `style-syntax.spec.ts`, and `npm run style:check`.
- **Host recipe baseline**: three host treatments have no shared recipe to import — the document pane's status line, the clickable text link, and the settings caution panel — and this repository's stylesheets mirror them. `tests/fixtures/host-recipes.json` records each host rule's complete declarations at the pin, and the properties each mirrored rule takes from it. `scripts/host-recipes.mjs` checks that the baseline describes the pin, that neither the host rules nor the mirrored declarations drifted, and that every taken property matches the host; a difference kept on purpose is recorded in that mirror's `differences` and must still hold. Host sources come from the registry package installed at the pin, or from the sibling checkout's pin tag; when neither has the file, the check names the rules it could not verify instead of passing them. Verified by `recipes:check` (inside `release:check`) and `host-recipes.spec.ts`.
- **Dependency and runtime identity**: ONNX 1.31.1's independent anchor is the tarball SHA-512 from official npm metadata; after the archive passes SRI, the three assets' SHA-256 values are extracted, and the license digest is fixed. Vendored harness versions come from the immutable pin tag and the lockfile resolution must equal the declared floor; every static import/export/import type in a packaged declaration needs a consumer dependency, optionalDependency, or peer. Verified by `vendor-onnxruntime` tampering cases, `harness-vendor-state`, `published-declarations`, and `verify:pack`.
- **Scholarly fusion identity semantics**: `src/scholarly/fusion.ts` uses `identityRelationOf` to evaluate candidates, prefers exact published DOI matches, and keeps multiple candidates for conflicting keys; any change to the identity gate, the strong-identifier set, or the arbitration order must update `tests/scholarly/fusion-bridges.spec.ts` cases in the same change. Verified by `fusion-bridges.spec.ts`, `fusion.spec.ts`, and `fusion-identity.spec.ts`.
- **Filtered-search first scan**. Filtered searches scan candidate pages on a cache miss. Active-library and collection scopes use validated attachment links and child counts, then fetch attachments for uncertain parent keys. Scopes without sufficient evidence use the full versioned attachment inventory even in small libraries. Inventory updates page through the version listing and fetch new and changed attachments by key. Manual refreshes can reuse revision-verified SQLite snapshots. Verify with `tests/local/search/search-persistence.spec.ts`, `tests/local/search/search-attachment-inventory.spec.ts`, and `node scripts/measure-search-performance.mjs "$TMPDIR/search-performance.json"`.
- **Hot-path measurement archive** (2026-11-21, Node 24, production sources loaded directly, scripts in the review workspace): `normalizeForSearch` 0.61µs per call (30k mixed-corpus calls); semantic admission `admittedIndexes` 7.2µs at n=500, 45.8µs at n=4096 ordered / 88.3µs unordered; the inline result arm (`estimateContent` O(1) density heuristic plus `jsonBytes` single-pass encoding) stays under 0.5ms per tool call at the default 64KiB budget. None of these often-suspected hotspots is a bottleneck; re-measure before optimizing.

## Local Debugging

### Full Plugin Debugging (with Web UI)

```fish
set -gx DSH_HOME "$TMPDIR/dsh-zotero-dev"
mkdir -p -m 700 "$DSH_HOME"
cp ~/.dsh/.credentials.yaml "$DSH_HOME/"   # seeds write credentials only; see the note after the block
chmod 600 "$DSH_HOME/.credentials.yaml"
npm run build
dsh plugin --profile web add .
npm run dev &        # Watch Node-side changes
npm run dev:client & # Watch browser-side changes
cd ../deepseek-harness && env DSH_HOME="$DSH_HOME" \
  node --import tsx/esm apps/cli/src/bin.ts web --port 3307
```

> Note: plugin configuration persists in the current profile's `cordis.patch.yml` (the `zotero` entry). Fill the Zotero connection and similar settings once in the temporary instance's plugin manager, under the **dsh-zotero** configuration area (or copy the `zotero` entry's `config` in from an existing profile's `cordis.patch.yml`).

> Scholarly component: the `dsh-zotero/scholarly` row ships with the package and is off by default, and that row is its only switch. Both local overlay templates (`dev.cordis.yml.example` / `dev-lib.cordis.yml.example`) mount the scholarly component, so local debugging needs no plugin-manager toggle; when debugging in a real profile, enable the row under "Included components" and the tools and settings page take effect without a restart.

### Host-Only Debugging (with HMR)

```sh
npm run build                                    # Initial build of lib/
npm run dev &                                    # Watch and incrementally compile to lib/
cp dev-lib.cordis.yml.example dev-lib.cordis.yml # Copy the template and fill in the real absolute paths
dsh web --patch ./dev-lib.cordis.yml --port 3307
```

> Note: the `dev-lib.cordis.yml` overlay loads the plugin through its built entry's absolute path (`<absolute-path-to-dsh-zotero>/lib/index.js`), which gives the host half (model tools) restart-free hot reload under the Loader's watch. The Harness client module loader resolves only registered bare package names, so this mode does not load browser-side frontend components (settings page, literature trail, and literature panel). To debug the frontend UI, use the "Full Plugin Debugging" flow above (`dsh plugin --profile web add .` and `npm run dev:client`).

### Diagnostics Panel and Diagnostics Bundle

When investigating plugin runtime issues, turn on "Diagnostic mode" in the configuration area, then read the connection state and the "Diagnostics log" card in the "Service status" section at the bottom of the plugin detail page:

- Log collection and filtering: with diagnostics on, matching entries are collected and kept, with severity filtering available ("Problems" selects warn and error). Entries run newest first, and consecutive duplicate records collapse into one with a repeat count;
- Diagnostic mode: turn on "Diagnostic mode" in the "General → Diagnostics" group of the dsh-zotero configuration area and save, and the "Diagnostics log" card appears in the "Service status" section and records detailed troubleshooting logs;
- Frontend crash capture: when a frontend surface (literature trail, literature panel, tool cards, and so on) hits a render crash, the error boundary records the error and names the failing location in the `surface` field (for example `sources` or `tool:zotero_search`);
- Exporting a diagnostics bundle: clicking "Copy diagnostics" produces a text bundle with the plugin version, the Zotero endpoint and version, the debug state, and every buffered record, ready to paste into an issue report.

## Work-Package Number → Test → Acceptance Traceability (WP0 Baseline)

This table is the number → test → acceptance-results mapping required by WP0 item 5, recorded from the current working tree. "Implemented" means the package's protocol/source and behaviour tests exist, without live or effect acceptance. Claims rest on test files present on this machine and checks that were run; live, browser, and model-matrix checks that were not run are marked "Not accepted".

| WP   | Topic                                                          | Behaviour test evidence (specs that exist)                                                                                                                                                                                                                                                                                                                                                                                               | Acceptance result                                                                                                                                                                                                                                  |
| ---- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WP0  | Freeze product, protocol, and reproduction standard            | `tests/host/enrichment-api-contract.spec.ts`, `tests/unit/enrichment-preferences.spec.ts`, `tests/unit/enrichment-parse-wire.spec.ts`, `tests/host/doc-examples.spec.ts`                                                                                                                                                                                                                                                                 | Implemented (closed protocol, two-end types, component enablement authorizes document egress, domain codes preserved across the gateway, legacy parsing aliases removed); this table is the number→test→acceptance record                          |
| WP1  | Ordinary reads only reuse parsed artifacts                     | `tests/local/enrichment-enhancer.spec.ts`, `tests/local/retrieve/retrieve-sources.spec.ts`, `tests/scholarly/enrichment-read-enhancer.spec.ts`                                                                                                                                                                                                                                                                                           | Implemented (read-only `lookup` seam, hit priority / normal miss, negative assertions that startup, PDF opening, and settings saves trigger no MinerU)                                                                                             |
| WP2  | Two explicit parsing entry points and job lifecycle            | `tests/host/enrichment-parse-document.spec.ts`, `tests/host/enrichment-parse-jobs-lifetime.spec.ts`, `tests/host/enrichment-parse-jobs-admission.spec.ts`, `tests/client/enrichment/parse-integration-operations.spec.tsx`                                                                                                                                                                                                               | Implemented (closed-union target, session-owned `ctx.jobs`, cancellation/unmount cleanup, Gateway error classification)                                                                                                                            |
| WP3  | Source identity, parse priority, and Markdown structure        | `tests/host/enrichment-artifact-format.spec.ts`, `tests/scholarly/read/read-artifact-format.spec.ts`, `tests/host/enrichment-source-publication.spec.ts`                                                                                                                                                                                                                                                                                 | Implemented (unified identity / source stamp, Markdown `format`, outline/section, cache invalidation, old plain text no longer shadowing a new artifact)                                                                                           |
| WP4  | Download, installation, directory, and CLI                     | `tests/host/enrichment/model-cli-coordination.spec.ts`, `tests/host/enrichment/model-installation-safety.spec.ts`, `tests/unit/model-download-client.spec.ts`, `tests/unit/enrichment-safe-directory-preflight.spec.ts`                                                                                                                                                                                                                  | Implemented (real stream / lock / symlink and cancellation safety, single bundle verification rule, CLI parity)                                                                                                                                    |
| WP5  | Ranking identity, variants baseline, and output interpretation | `tests/local/retrieve/evidence-ranker.spec.ts`, `tests/tools/retrieve-render.spec.ts`, `tests/unit/evidence.spec.ts`                                                                                                                                                                                                                                                                                                                     | Implemented (caller index preservation, duplicate handle rejection, semantic dedup maps back to every source, monotone variant union, empty-result claims only on explicit `noMatch`)                                                              |
| WP6  | Reject unrelated corpora in semantic admission                 | `tests/unit/semantic-admission.spec.ts`, `tests/unit/semantic-ranker.spec.ts`, `scripts/semantic-calibration/self-check.mjs`                                                                                                                                                                                                                                                                                                             | Actual vectors archived for all six tiers; 20 paraphrases (ten English-only) yield 55–95% recall@4 and zero answer-removed control hits. Manual encoding; automated offline recomputation.                                                         |
| WP7  | Read scopes, transactional model switch, and draining          | `tests/unit/semantic-loader-lifecycle.spec.ts`, `tests/local/retrieve/retrieve-sources.spec.ts`, `tests/scholarly/fulltext.spec.ts`                                                                                                                                                                                                                                                                                                      | Implemented (foreground scope admitted before source I/O and released in `finally`, transactional resident/pending/retired loader, a failed B keeps A, teardown drains)                                                                            |
| WP8  | Inference cancellation, validation, and bounded vector cache   | `tests/unit/semantic-session.spec.ts`, `tests/unit/semantic-tensor.spec.ts`, `tests/unit/semantic-vector-cache.spec.ts`                                                                                                                                                                                                                                                                                                                  | Implemented (single `TokenizedBatch`, signal throughout, output tensor validation, ownership-transfer release, bounded `lru-cache@11.5.3` cross-request cache); measured green on all six real tiers (see "Semantic admission tiers")              |
| WP9  | End-to-end model settings state machine                        | `tests/client/enrichment/enrichment-model-controller.spec.ts`, `tests/client/enrichment/enrichment-model-form.spec.tsx`                                                                                                                                                                                                                                                                                                                  | Implemented (full `RemoteResult` code/details preserved, only `gateway/service-unavailable` means absent, target generations, invalid draft sends no RPC, serial refresh and signal cleanup, zh/en wording in lockstep)                            |
| WP10 | Clean up docs, legacy semantics, and package contract          | `tests/host/doc-examples.spec.ts`, `tests/unit/tooling/client-graph-authority.spec.ts`                                                                                                                                                                                                                                                                                                                                                   | Implemented (12 zh/en doc pairs, legacy semantics removed, error-code tables, semantic admission tiers and this table); source/prebuilt double-install check not run                                                                               |
| WP11 | Layered and real acceptance, issue-by-issue closure            | `npm run test:integration`, `npm run smoke:web-composition`                                                                                                                                                                                                                                                                                                                                                                              | Not accepted (overall acceptance gate; does not replace the live checks below)                                                                                                                                                                     |
| WP12 | Unified parsed-document management                             | `tests/host/enrichment-artifact-management.spec.ts`, `tests/host/enrichment-artifact-target.spec.ts`, `tests/unit/enrichment-parsed-manager-wire.spec.ts`, `tests/client/enrichment/parsed-manager-tab.spec.tsx`, `tests/client/library/library-panel-header.spec.tsx`, `tests/host/enrichment-artifact-metadata.spec.ts`, `tests/client/enrichment/parsed-manager-actions.spec.tsx`, `tests/client/library/parsed-badge-probe.spec.tsx` | Implemented (index/directory union and dedup, orphan/dangling/broken states, discard clears every alias and receipt, complete URLs never enter the wire, artifact addressing, header order and mount gating)                                       |
| WP13 | Whole-document window reads                                    | `tests/local/retrieve/retrieve-fulltext.spec.ts`, `tests/tools/retrieve-fulltext.spec.ts`, `tests/host/source-ledger-fulltext.spec.ts`                                                                                                                                                                                                                                                                                                   | Implemented (refs reuse parsed Markdown first, otherwise index text; artifactId reads URL artifacts; no parsing/download/upload, lossless UTF-16 continuation, complete file delivery above inline budgets, fulltext facts in cards and the trail) |

### Live acceptance not run (needs separate user authorization)

The following were not run this round and are marked "Not accepted". Before running them, obtain the user's authorization for the specific documents under test; simulated component tests do not replace browser acceptance:

- **MinerU free / pro live uploads**: test each with a dedicated synthetic PDF of known content (attachments in an isolated library / test items); without pro credentials or a live service, mark it not accepted.
- **Browser end-to-end acceptance**: pack into a temporary Harness profile and actually operate attachment parsing, top-level attachments, URL parsing, reparse, cancel, reconnect, component switch, and model switch, verifying control permissions, progress, error recovery, narrow-screen/keyboard, and stale-response isolation.

### Gates actually run (real results)

- `npm test` passed 875 of 877 spec files. Of 8,402 tests, 8,373 passed and 29 were skipped, including live Zotero and the write probe. The default suite uses local or simulated fixtures. Rerun these gates after the final batch of commits and record the counts (release checklist step 9).
- `npm run release:check` exited with code 0. Formatting, the Harness pin, developer guards, styles, build, post-build type checking, coverage, the semantic calibration self-check, and package verification all passed. Global coverage reached 95.68% statements, 91.73% branches, 96.68% functions, and 97.33% lines. Research execution modules have dedicated coverage thresholds.
- The packaged `discovery-smoke.mjs --browser` passed component installation, the Literature Panel, settings persistence across reload, and the Reader's ranged PDF reading and fingerprint verification with a synthetic fixture in a temporary Harness profile.
- `npm run test:integration` ran 22 read-only checks against local Zotero. Twenty passed. The saved-search and group-library checks failed because the library lacked those fixtures. The live write probe was not run.

### Research workflow verification scope

Host tests exercise handoffs for all five composite workflows through the registered Harness tools. Fixtures cover replay, artifact conflicts, evidence validation, budgets, and unavailable components. PTC and background completion use synthetic session events, and client tests cover research artifacts in Literature Trail. Intent tests exercise skill contracts and routing guidance for representative tasks. This run has no live acceptance data for model intent selection, generated research quality, server-side token usage, or external Scholarly retrieval.

### Issue-by-issue closure (A1–X4)

| ID  | Fix location                                                                                             | Behaviour test                                                                                                                                      | Result                                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| A1  | read-only `lookup` seam in `local/fulltext-enhancer.ts`, private parse domain in `enrichment/service.ts` | `tests/local/enrichment-enhancer.spec.ts`, `tests/scholarly/enrichment-read-enhancer.spec.ts`, `tests/host/enrichment-parse-jobs-admission.spec.ts` | Ordinary reads no longer call `enhance`/upload; negative assertions pass                                                                   |
| A2  | `enrichment/parse-{target,document,jobs}.ts`, client dialog                                              | `tests/host/enrichment-parse-*.spec.ts`, `tests/client/enrichment/parse-integration-*.spec.tsx`                                                     | Child/top-level attachment + URL entries, cancellation, idempotency, cross-session isolation pass                                          |
| A3  | `scholarly/fulltext/{resolve,store}.ts`, `enrichment/artifact-store.ts`                                  | `tests/scholarly/fulltext-cache.spec.ts`, `tests/scholarly/enrichment-read-enhancer.spec.ts`                                                        | New artifact wins; stale cache invalidated by revision                                                                                     |
| A4  | `src/scholarly/tools/read.ts`, `artifact-schema.ts`                                                      | `tests/scholarly/read/read-artifact-format.spec.ts`                                                                                                 | `format:'markdown'\|'text'`, outline/section, offset provenance pass                                                                       |
| S1  | `enrichment/semantic/admission.ts`, `model-profiles.ts`, `ranker.ts` (`routeBest-0.02` removed)          | `tests/unit/semantic-admission.spec.ts`, `tests/unit/semantic-ranker.spec.ts`                                                                       | Fixed cosine policies validated against archived real vectors; the report records both the old hybrid false hits and the corrected result. |
| S2  | per-phrasing independent admission + union in `local/evidence-ranker.ts`                                 | `tests/unit/semantic-ranker.spec.ts`, `tests/local/retrieve/evidence-ranker.spec.ts`                                                                | A new variant never removes an existing member                                                                                             |
| S3  | caller `indexes` in `src/evidence.ts`, dedup maps back to every source in `ranker.ts`                    | `tests/local/retrieve/evidence-ranker.spec.ts`, `tests/unit/semantic-ranker.spec.ts`                                                                | Sparse/reordered handles, duplicate text, duplicate handle rejection pass                                                                  |
| S4  | transactional resident/pending/retired loader                                                            | `tests/unit/semantic-loader-lifecycle.spec.ts`                                                                                                      | Failed B keeps A, A→B→A, draining, once-only release pass                                                                                  |
| S5  | `enrichment/semantic/vector-cache.ts`, `session.ts`                                                      | `tests/unit/semantic-vector-cache.spec.ts`, `tests/unit/semantic-session.spec.ts`                                                                   | Bounded cross-request cache, single `TokenizedBatch`, signal plumbing pass                                                                 |
| S6  | rendering in `src/tools/retrieve.ts`, `local/retrieve.ts`                                                | `tests/tools/retrieve-render.spec.ts`                                                                                                               | Explicit `noMatch` classification, budget omission never contradicts "no match"                                                            |
| D1  | response-consumption scope in `enrichment/model-download-client.ts`                                      | `tests/host/enrichment/model-response-scope.spec.ts`                                                                                                | 16 MiB real undici body, redirect/error body release pass                                                                                  |
| D2  | synchronous reservation + cancel/dispose draining in `model-downloader.ts`                               | `tests/host/enrichment/model-task-ownership.spec.ts`                                                                                                | Concurrency, cancellation, unmount, already-aborted caller pass                                                                            |
| D3  | `model-bundle-inspector.ts`, read-only status/verify                                                     | `tests/host/enrichment/model-installation-state.spec.ts`                                                                                            | Missing marker / same-size corruption / different revision = not-ready; zero status writes                                                 |
| D4  | `model-installation.ts`, `model-download-client.ts`                                                      | `tests/host/enrichment/model-installation-safety.spec.ts`, `model-cli-coordination.spec.ts`                                                         | Private staging, catalog whitelist, symlink sentinels, force preserves user files                                                          |
| D5  | `enrichment/safe-directory-path.ts`                                                                      | `tests/unit/enrichment-safe-directory-preflight.spec.ts`, `tests/unit/safe-directory.spec.ts`                                                       | Full candidate checked before creation; ENOENT vs I/O distinguished                                                                        |
| C1  | `client/index.ts`, `enrichment-form-controller.ts`                                                       | `tests/client/enrichment/model-error-codes.spec.ts`, `enrichment-model-controller.spec.ts`                                                          | Full `RemoteResult` code/details preserved; only `gateway/service-unavailable` means absent                                                |
| C2  | `{model,normalizedDir,generation}` binding                                                               | `tests/client/enrichment/model-generation-invalidation.spec.ts`                                                                                     | Late replies, drafts, external updates invalidate stale state                                                                              |
| C3  | `client/locales.ts`, `docs/configuration.*`, `docs/features.*`                                           | client specs + zh/en lockstep review                                                                                                                | "off → BM25; on but model unready → explicit failure" consistent in both languages                                                         |
| X1  | `enrichment/semantic/{session,tensor}.ts`                                                                | `tests/unit/semantic-session.spec.ts`, `semantic-tensor.spec.ts`                                                                                    | Ownership-transfer release, tensor rank/width/finite checks, cosine no longer truncates                                                    |
| X2  | `scripts/fetch-semantic-model.mjs`                                                                       | `tests/host/enrichment/model-cli-installer.spec.ts`, `model-cli-coordination.spec.ts`                                                               | Real cross-process lock, cancellation, private staging, `finally` dispatcher close                                                         |
| X3  | `semantic/model-profiles.ts`, `scripts/semantic-calibration/*`, `tests/fixtures/semantic-admission/*`    | Actual-vector admission report and six raw vector files; `semantic-admission-measurement.spec.ts` recomputes all observations.                      | No model/network in automated tests; historical logistic diagnostics have a separate metadata guard.                                       |
| X4  | repo-wide removal of `allowParsingUpload` / `dsh-zotero/parsing` / old two-slot wording                  | `tests/host/enrichment-parse-aliases.spec.ts`, doc grep                                                                                             | No legacy aliases, migrations, or compat branches                                                                                          |

"Pass" above means the corresponding behaviour tests and local gates pass; effect, live, and browser acceptance status is in the previous section.

## Testing Standards

- Unit tests run against a mock Zotero HTTP service (`MockZotero`);
- Browser configuration page tests use JSDOM and `@testing-library/react`;
- Coverage thresholds live in `vitest.config.ts`, with a gate metric for each core layer;
- Integration tests validate wire protocols and real data against a running Zotero instance.
- Any test lane that calls `ctx.tools.*` directly must install `NativeToolRegistry` after `ToolRuntime`; without a native root, `getAll`/`get` return no tools.

### Client test doubles

Tool tests use public `@deepseek-ai/dsh-tool-testkit` fixtures to execute the real single-call pipeline. Locale fixtures use the pinned `@deepseek-ai/dsh-client-test-runtime/src/translate.ts`: the package explicitly exports `./src/*` and actually publishes `src`. This pure entry removes the local translation algorithm. Both test-support packages are devDependencies with exact harness overrides.

The full Slot runtime now assembles through explicitly published production-source contracts and is used for slot creation/disposal and resource composition. Only loader-only `/client` entries use this mapping; ordinary ESM entries retain their compiled path, and a separate test executes the physical resource bundle. Vitest dependencies resolve to one runner instance. The entry-composition test also runs the production `bootClient` through the public `TestClient`, renders the five settings tabs, and verifies saves, reload, and full unmount; local recording doubles serve explicit fault injection only and do not stand in for assembly acceptance. Recheck source-mapping counterexamples, slot lifecycle and compiled-bundle execution when the runtime, browser exports or runner changes.

## CI Workflows

Five workflows live under `.github/workflows/`:

- `release-branch.yml` creates one artifact in a read-only quality job when a `v*` tag is pushed. Linux, macOS and Windows install it with pnpm 11 in fresh profiles, import all five host entries, and test the installed Reader PDF runtime and Worker. Linux also runs Web composition smoke. Failed jobs retain the profile and installation logs. Once all three platforms pass, `npm-release` submits the tarball to npm through OIDC, and `publish` verifies the artifact and updates the tag channel branch `stable`.
- `prebuilt.yml`: on a `main` push or a manual dispatch, builds and verifies the prebuilt package and updates the rolling channel branch `release`; `v*` tag pushes do not trigger it. It shares the `release-branch` concurrency group with `release-branch.yml`, so the two workflows never move their branches at the same time;
- `verify-npm-release.yml`: starts after a successful release run and uses the `npm-publication` environment to delay execution. It reuses the original run artifact, verifies the public tarball, and creates the GitHub Release;
- `upstream-health.yml`: runs `npm run release:check` every Monday at 02:00 UTC and compares the pinned version against the upstream harness mainline;
- `scanner.yml`: runs the HOL Guard scanner on pull requests and pushes to `main`, failing when the normalized score drops below 75.

Supply-chain rules:

- Every third-party GitHub Action is pinned to an immutable commit SHA, with the matching version kept in a trailing comment, so a mutable tag cannot silently change the executed code;
- npm publication uses OIDC trusted publishing: `id-token: write` mints short-lived credentials (npm CLI ≥ 11.5.1 and Node ≥ 22.14; this repo's pinned Node 24.22.3 ships npm 11.19.1), and public repositories publishing public packages include provenance by default. Publication still relies on the trusted-publisher configuration on npmjs.com;
- `npm run deps:check` queries the registry directly and compares against `package-lock.json` to list eligible direct dependency updates. Node types follow the minimum major in `engines.node`, and Undici follows the pinned Harness proxy. Constrained releases are reported separately. Exit code 1 signals eligible updates and 2 signals a failed check. Upgrades stay manual, and Dependabot opens no version-update pull requests;
- Dependabot alerts serve as CVE reminders only, with security updates disabled;
- The browser bundle mirrors the third-party runtime dependencies the sibling harness declares in its own `packages/client/*` manifests (lexical, katex, react, zod, …); those versions move with the harness, and the `deps:check` exclusion set keeps them out of the report;
- The scanner workflow is granted only `contents: read` and keeps no checkout credentials, so a pull request from a fork runs it under the same constraints.

## Release Checklist

Run the following checks in order before a release, and stop at the first failure:

On the release machine, also run `npm run perf:check` with `TMPDIR` pointing at a canonical external scratch directory. It runs both synthetic benchmarks and writes one wall-clock report; CI never compares milliseconds. Pass `--baseline <path>` to compare against a same-machine report and fail when any `*Ms` metric regresses by more than 25%.

`npm run copy:audit` is the deterministic copy check and runs inside `release:check`. `npm run verify:search` is a read-only manual check: it auto-discovers the installed Zotero archive (macOS checks `Zotero.app/Contents/Resources/app/omni.ja` first) or accepts `--source <file>` or `--archive <omni.ja>`. It uses no network, compares `src/search-text.ts` against Zotero's `normalizeForSearch` character by character, and requires Node 24.

1. `npm run typecheck`: type checks for the Node, host-test, browser, browser-test, browser-host test, and CLI projects;
2. `npm run build:client`: the browser artifact builds on its own;
3. `npm test`: test specification guards (lanes, `.only`/`.skip`, spec line ratchet) plus the full vitest run;
4. `npm run format:check`: Prettier formatting check;
5. `npm run release:check`: the release gate, running `format:check`, `assets:readme:check`, `harness-state.mjs --strict`, `sync-host-math.mjs --check`, `copy:audit`, `lint:test`, `lint:hooks`, `lint:deprecated`, `tokens:check`, `recipes:check`, `style:check`, `build`, `typecheck:after-build`, `test:coverage`, `test:calibration`, and `verify:pack` in order. Start from `npm ci --ignore-scripts` without a preliminary build;
6. Pack review: step 5's `verify:pack` already validated the tarball's required files. The PDF.js `cmaps`, `wasm`, and `standard_fonts` assets are embedded in `lib/client.reader-pdf.js`; `readerPdfPackPaths` checks the chunk, `lib/reader-pdf.LICENSE`, and `lib/reader-pdf.NOTICE` as individual files, so a missing file fails the gate. To confirm by hand, run `npm pack --dry-run` and check that the artifact contains `lib/`, `cordis.patch.yml`, `locale/`, `README`, and `docs/plugin-detail.md`;
7. Walk through acceptance workflows: G1 through G8 are mandatory; add P cases when the change touches the panel or the trail, and add W cases in a separate session with writes enabled when the change touches writing;
8. The README workflow overview and examples use bilingual SVGs in `docs/images/readme/`, generated by `scripts/draw-readme-illustrations.py`. `assets:readme` requires python3; `assets:market` also requires `rsvg-convert`. After changing interface wording, illustration data, or the generator, run `npm run assets:readme` and commit the SVG diff; `release:check` runs `assets:readme:check` after `format:check`, so stale assets fail the gate. `verify:pack` checks that the release package includes the illustrations. The plugin market reads the PNGs in `docs/images/market/` in the order declared by the root `screenshots.json`. Take any release-note images from the current Web UI and check the wording against the interface.
9. Count write-back: after the final batch of commits lands, re-run `npm test` and update the "recorded gates" section of `docs/development.en.md` with the real spec-file and test counts of that run.

`npm test` and the release gate are not the same thing: `npm test` runs `node scripts/test-lint.mjs` plus `vitest run` without the coverage gate, which is the day-to-day regression command; the release path hands those two jobs to steps 3 and 5.

### Versions, release notes and publication

The three-platform smoke matrix copies the manifest and lockfile from `tests/fixtures/dsh-cli-consumer/` to the runner's temporary directory and uses `npm ci` to install the pinned dsh CLI and pnpm there. Each browser job also installs the repository development dependencies from the lockfile. The npm cache key includes both lockfiles. The CLI install step prints npm phase timings and the job retains the timing files on failure.

`package.json` owns the version. Before a release, update the root manifest in `package-lock.json` and prepare that version's changes, validation and migration requirements. Use `v<version>` for the tag on the main commit that passed every gate; the tag, manifest and release notes must agree. Prereleases use SemVer notation such as `1.3.0-alpha.1`. npm publication explicitly uses the first prerelease identifier as the dist-tag (`alpha` here; numeric or `latest` identifiers use `next`), and the GitHub Release is marked as a prerelease and excluded from Latest. Stable versions publish to `latest`.

CI's quality gate creates `release-artifact-<source SHA>`. All three installation platforms consume its exact tarball through the published, exactly pinned dsh CLI installed from the consumer lockfile, retain the host's default pnpm build-approval policy, and import all five host entries from the installed profile. Linux also verifies browser composition, settings saves and reloads. The publish job downloads that artifact, verifies its source and every file, then advances the tag channel branch `stable` under a CAS lease; `prebuilt.yml` updates the rolling channel branch `release` that follows main. Each channel records its own source: after an amend or force push rewrites main, the rolling channel reinitializes from current main on its next run, while `stable` only moves forward along main history. The publish job only downloads, verifies and publishes the artifact. A tag whose source predates the published source is refused.

npm publication and the GitHub Release are automated: pushing a `v<version>` tag triggers the `npm-release` job, which downloads the same verified artifact, re-checks its source and every file, and confirms that the tag, manifest and in-artifact version agree. Before publishing, the job queries `registry.npmjs.org`. An existing version must match the artifact's name, version and SHA-512 integrity. A 404 on the initial lookup permits OIDC submission of the original tarball named in `artifact.json`. Eligible public packages receive provenance automatically.

`verify-npm-release` downloads the public tarball and checks its bytes. After verification, it creates or updates the GitHub Release with the tag annotation, generated changelog, source SHA, artifactDigest and tarballSha256. The job uses verification scripts from the source commit. While the version is missing, it makes up to 12 lookups at 10-second intervals. If npm still returns 404, the run summary explains how to re-run after npm shows **Published**. The original release artifact is retained for seven days, and failed downloads or verification can be retried by running the workflow again. Changed bytes require a new version and fresh verification.

Before enabling delayed verification, set a **15-minute** wait timer for the `npm-publication` environment in the repository Settings → Environments, and merge the verification workflow into the default branch. GitHub starts the runner after the wait. The verification job has a 15-minute timeout.

Trusted publishing requires configuring a trusted publisher for `Vncntvx/dsh-zotero` on npmjs.com with the workflow filename set exactly to `release-branch.yml` (case-sensitive, including the extension) and `npm publish` allowed. The configuration binds the workflow filename, so renaming it breaks publication. The one-time setup and troubleshooting are in this section.

Use `npm run release:branch -- --dry-run --source-sha <HEAD SHA>` to inspect a local artifact from a clean worktree. A real push requires explicit `--push --artifact <checked artifact directory>` and targets the project's origin rolling `release` branch; add `--branch stable` to review or publish the tag channel.

For release and harness upgrades, run `npm run smoke:web-composition` after the complete `release:check` gate. Retain its temporary profile, browser report and error logs. The validation scope is the exact tested pin.

`build:client` checks UTF-8 output sizes. The startup bundle `client.js` has an 804 KiB ceiling. The on-demand Reader interface `client.reader-ui.js` has a separate 1,200 KiB ceiling. CSS Modules derive class identifiers from paths relative to the package root, so scratch builds and working-tree builds use the same identifiers and byte count for the same sources and build metadata.

To include the Library-to-Reader browser flow, import a searchable PDF with at least two pages under a named item in an isolated Zotero profile. Run `npm run smoke:web-composition -- --reader-zotero-base-url http://127.0.0.1:24193/api --reader-fixture-title 'Synthetic Reader verification paper'` with the isolated port and exact parent title. The smoke enables Reader in its disposable Harness profile, opens the item through Library, quotes a selection and page excerpt in Composer, and restores page 2 after closing the tab. A loopback test model completes the synthetic chat turn. The smoke reloads the conversation, opens the historical citation on page 2, and disables Reader to verify native preview. Pass `--reader-native-pdf-limit` when the fixture exceeds the isolated Harness profile's full-file preview limit. The smoke checks the native preview's `workspace-file/too-large` response after Reader has rendered the same fixture. Compute the fixture digest with `shasum -a 256` and pass its hex value to `--reader-pdf-sha256` to check persisted fingerprint parity and Worker and canvas cleanup on close. The browser prints the action-to-canvas times for the fixture.

Pass `--reader-note-fixture-title` with the exact Library list title of a standalone note to include note opening. Pass `--reader-snapshot-fixture-title` with the exact parent title when the item contains one file attachment named `Synthetic saved snapshot` whose HTML has a heading named `Captured methods`. The snapshot smoke checks its heading and that images are inert.

Add `--reader-text-attachments` when the snapshot item also has `Synthetic attachment Markdown` with media type `text/markdown` and `Synthetic attachment plain text` with media type `text/plain`. The Markdown fixture contains `# Structured methods`, `**bounded result**`, and `![Source chart](https://example.invalid/chart.png)`. The UTF-8 text fixture contains `Synthetic sample: 𝒳 and β` and `Second line, literally **written**.` on separate lines. With the image note fixture and `--reader-result-note-preview`, the smoke also checks that an idle write refusal preserves selected formatting and that a forced storage quota error still leaves a draft recoverable.

Pass `--reader-parsed-fixture-dir` with an isolated artifact store containing a committed Markdown artifact for the PDF fixture. It must carry the qualified attachment ref and the exact PDF SHA-256. Include the fixture's second-page passage in its own Markdown paragraph. The browser acknowledges the enrichment notice and exercises navigation to the cached block and back to a PDF highlight. The same fixture verifies excerpt PNG creation, approved model translation, and exact text highlighting from the sent citation. Add `--reader-result-note-preview` to enable the write surface in the isolated composition and check the editable answer and attachment provenance. The preview smoke cancels at the note form. It also keeps a synthetic model turn open, accepts the annotation session approval, and declines the Zotero plan review before checking that the annotation list remains empty. Add `--reader-note-embedded-image` with `--reader-note-fixture-title` to verify a 32 × 12 PNG marked “Synthetic note figure” in the fixture note and an inert external image in the same note.

Pass `--reader-cached-region-text` to verify on-demand reads of MinerU text cached for the same fingerprint. Put a synthetic `text` block in a textless area in `content_list.json`. The browser captures that area in the fixture PDF, then quotes the cached text with its source in Composer.

Pass `--reader-non-pdf-history` with `--reader-note-fixture-title` and `--reader-snapshot-fixture-title`. The isolated note and HTML snapshot must contain the smoke test’s expected excerpt text. After reloading the completed turn, the browser reopens the note and checks the exact highlighted range in the snapshot.

With two PDFs under the fixture item, pass `--reader-sibling-pdf-title` naming the other copy. The smoke uses that title to pick the original in the PDF picker and then follows the single-attachment flow. The result-note fixture also sends a selected excerpt to the loopback model and displays the translation.

Pass `--reader-capture-image` to check that pasting the confirmed PNG into Composer reaches the loopback model with the source record. Pass `--reader-evidence-ref` with the qualified fixture item ref to verify retrieved evidence and a saved claim link in Reader. Add `--reader-semantic-model-dir` pointing to a directory with the pinned `lightweight` bundle to require an ONNX match. The installed-package check also exercises the semantic Worker with a missing model directory.

With `--reader-result-note-preview`, pass `--reader-write-probe-attachment` with the server-qualified ref of the isolated profile's clean `[dsh-zotero-reader-probe]` PDF. The browser verifies the rendered target in each Harness plan before accepting it. Be at the Zotero desktop to respond to the native Local API authorization prompt. The probe reads back the annotation after creation and editing, then checks its removal. Add `--reader-result-note-write` to approve the linked note plan for the designated PDF’s parent. The smoke reads the saved note from the same server and checks the parent, answer, and exact attachment ref. Use a disposable profile for this run because the probe note remains in its fixture data. If the probe stops during a write, check the fixture in Zotero before another run.

After building, run `npm run smoke:reader-pdf` against Chromium by default. Set `READER_PDF_BROWSER=firefox` or `READER_PDF_BROWSER=webkit` to use another installed Playwright browser. Firefox receives isolated application-data and local-application-data directories under the configured temporary directory, which allows the bundled browser to launch on macOS 27 without accessing the user's Firefox data. The smoke removes these directories when it closes. The release workflow exercises the installed PDF runtime in all three engines on Linux and in Chromium on macOS and Windows. Fixtures include a formatted table excerpt and a two-column paper with an equation, table, and chart. [Playwright browser installation](https://playwright.dev/docs/browsers)

Set `READER_PDF_BENCHMARK=1` and run `npm run smoke:reader-pdf` to measure a concurrent text PDF and a 320-page synthetic raster PDF. The smoke includes a damaged PDF and reports first and last page canvas timings, retained canvases, the longest main-thread task, and Worker teardown.

Run `npm run smoke:reader-document` to verify isolated HTML snapshot styles and selection, Markdown rendering, and navigation to the final match in a long TXT document. Chromium is the default. Set `READER_DOCUMENT_BROWSER=firefox` or `READER_DOCUMENT_BROWSER=webkit` to select another engine.
