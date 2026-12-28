<p align="right"><a href="development.md"><b>中文</b></a></p>

# Development Guide

The dsh-zotero development workflow covers local build, testing, debugging, harness upgrades, and release checks.

## Installation and Build

Run `npm install` to build locally. Use `npm run` for the current [commands](../package.json). During iteration run focused specs and `npm run typecheck`; rebuild browser changes with `npm run build:client`. See [test design](../tests/README.md).

`@deepseek-ai/*` packages are installed from the registry at the pinned version by default, and type checking reads declarations shipped by those registry packages; after `npm run link:local-harness`, type checking and tests read the sibling `deepseek-harness` build artifacts instead (see the pin upgrade checklist for checkout alignment).

Released `@deepseek-ai/dsh-client-*` packages declare their third-party runtime dependencies in their own `devDependencies` (the shell provides them when bundling) and reference `.module.css` files directly from `lib/`. This repository therefore mirrors those third-party dependencies in `devDependencies` and lists `@deepseek-ai/dsh-client-*` as inlined in `vitest.config.ts`, so the client test lane also runs in an environment with only a registry install and no sibling checkout (CI).

`jsdom` is fixed at `31.0.1` instead of following `^31.0.0`: `vitest@5.1.2` reads jsdom's `lib/generated/idl/utils.js` for `implForWrapper`, jsdom 31.3.0 removed that module, and `URL.createObjectURL` in the jsdom environment then throws "Vitest cannot read the bytes of a jsdom Blob", failing the client Reader and export cases. Confirm the module still exists before upgrading jsdom.

### Upstream artifact freshness check

If `npm run harness:check` reports stale linked artifacts, rebuild the affected upstream layer:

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

For local upstream validation, check the sibling out at `dsh-v<pin>` before running `npm run link:local-harness`; after linking, run `node scripts/harness-state.mjs --strict` to confirm no artifacts are stale and review the sibling HEAD alignment note.

`engines.dsh` accepts the pin and every later version (`>=<pin>`, for example `>=0.4.0-rc.1`), so later dsh releases (including prereleases of the next minor) remain installable; `peerDependencies` uses the same range for package manager resolution. DSH evaluates the range with `includePrerelease: true`.

Also review the upstream semantics mirrored in this repository.

```sh
pin=$(node -p "require('./package.json').devDependencies['@deepseek-ai/dsh-agent']")
git -C ../deepseek-harness grep -n -E 'ClientBundleRegistration|ClientModuleMetaFactory' "dsh-v$pin" -- packages/client/modules/src/client
git -C ../deepseek-harness grep -n 'stylesheets' "dsh-v$pin" -- packages/client/ui-renderer/src/client/styles
git -C ../deepseek-harness show "dsh-v$pin:packages/client/ui-chat/src/client/contract/chat-nodes.ts" | rg -n 'export function isSettledTool' -A 3
git -C ../deepseek-harness show "dsh-v$pin:packages/client/ui-tool/src/client/tool/models/tool-call-model.ts" | rg -n 'export function resultText' -A 13
git -C ../deepseek-harness show "dsh-v$pin:packages/core/agent/src/index.ts" | rg -n '  register\(agent' -A 3
```

The client bundle hands its stylesheets over with the upstream `meta.stylesheets` shape; `build-client` fails when the stylesheets are missing or the shape changes. `isSettledTool` is publicly exported from `@deepseek-ai/dsh-client-ui-chat/client`; `resultText` has no public entry. Both mirrors are reused by the host half, so neither can become a value import. If an upstream implementation changes (especially the empty-content-with-error fallback and the `preparing` decision), update the degradation matrix in `tests/client/presenters.spec.ts` with it.

Test support calls `registerTestAgent(ctx, agent)` from `@deepseek-ai/dsh-agent-loop-testkit` in `tests/host/support/enrichment-parse-endpoints.ts` and `tests/host/support/enrichment-parse-jobs.ts`. The target pin removed `AgentRegistry.register`, so both call sites use the new API.

On each pin bump, review the client registration and renderer's `meta.stylesheets` contract: the build verifies the bundle metadata, and the browser smoke checks that the host renderer applies the settings stylesheet. The mounted credentials service resolves the credentials and must hold a value for each configured reference.

A harness upgrade can change the style recipes mirrored by this repository. `npm run recipes:check` fails if the baseline pin differs from the current pin, a host rule or mirror declaration changes, or a mirror no longer matches the host. After a pin bump, run `npm run recipes:write` to re-read the host rules; the check lists properties each mirror must reconcile. Update each mirror to match the host or record the reason for an intentional difference in its `differences`, then run `npm run recipes:accept` and confirm `recipes:check` passes. If a host selector changes, update the corresponding `host` entry in `tests/fixtures/host-recipes.json`.

## Integration Tests

### Structured disambiguation acceptance

Web, Desktop, and PTC use the published DSH question provider. In one isolated library, prepare two same-name collections, two same-name saved searches with different rules, an ambiguous reference, and two same-title PDFs. Verify choices, keyboard interaction, paging, skip, cancellation, configuration changes, and that the next read uses only the selected full ref. Check that ordinary reads and write preflights never open a selection card.

Run `npm run smoke:web-composition -- --structured-disambiguation --dsh /absolute/path/to/dsh/lib/bin.js` against a synthetic loopback model and library for the browser selection from the packed plugin.

```sh
npm run test:integration
```

Integration tests need a local Zotero running at `127.0.0.1:23119` with local API communication enabled.

Only with explicit authorization on a disposable personal library, run `ZOTERO_INTEGRATION=1 ZOTERO_WRITE_PROBE=1 npx vitest run tests/integration/write-probe.integration.spec.ts` and answer the desktop prompt. Record results separately for Zotero 10.0.10 on Windows and Zotero 11. The [metadata probe](../tests/integration/metadata-probe.ts) edits only two newly created records, checking six clears, batch refusal on a stale version, an unchanged row, a combined tag and URL edit, and verified moves to Trash. Reconcile interrupted or uncertain runs manually before another run.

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

### Live acceptance

Obtain permission for the specific documents first. Report untested cases; fixtures cannot establish model routing, research quality or live token use.

- **MinerU free / pro live uploads**: test each with a dedicated synthetic PDF of known content (attachments in an isolated library / test items); without pro credentials or a live service, mark it not accepted.
- **Browser end-to-end acceptance**: pack into a temporary Harness profile and actually operate attachment parsing, top-level attachments, URL parsing, reparse, cancel, reconnect, component switch, and model switch, verifying control permissions, progress, error recovery, narrow-screen/keyboard, and stale-response isolation.

## Release Checklist

Run `npm run release:check` before release. Keep measured results with the release, not in this guide. See [CI](../.github/workflows) for the exact jobs.

On the release machine, also run `npm run perf:check` with `TMPDIR` pointing at a canonical external scratch directory. It runs three synthetic benchmarks for parsed indexing, search, and ResearchStore and writes one wall-clock report. ResearchStore uses the real per-record `JsonStorage` domain and covers 10, 100, and 1,000 artifacts with 1 and 8 revisions each. Each workload runs in its own process and seeds each artifact by calling `ResearchStore.copyArtifact()` to persist its complete revision ancestry. It reopens the domain, warms up five times, then takes 30 full-scope load samples. It reports p50, p95, and process peak RSS. Timed load samples start after the storage domain has opened from disk, while RSS includes the loaded JSON records. The search benchmark's `--filtered-walk <output>` mode runs only the 1k/5k/10k/20k filtered-walk samples and reports that process's peak RSS (`rssMiB`, from `process.resourceUsage().maxRSS`); the full report separately samples `steadyHeapMiB` after the Local searches with two forced GC passes. CI does not compare these machine-dependent metrics. Pass `--baseline <path>` to compare against a same-machine report and fail when any `*Ms` or `*MiB` metric regresses by more than 25%.

`npm run copy:audit` is the deterministic copy check and runs inside `release:check`. `npm run verify:search` is a read-only manual check: it auto-discovers the installed Zotero archive (macOS checks `Zotero.app/Contents/Resources/app/omni.ja` first) or accepts `--source <file>` or `--archive <omni.ja>`. It uses no network, compares `src/search-text.ts` against Zotero's `normalizeForSearch` character by character, and requires Node 24.

### Versions, release notes and publication

The three-platform smoke matrix copies the manifest and lockfile from `tests/fixtures/dsh-cli-consumer/` to the runner's temporary directory and uses `npm ci` to install the pinned dsh CLI and pnpm there. Each browser job also installs the repository development dependencies from the lockfile. The npm cache key includes both lockfiles. The CLI install step prints npm phase timings and the job retains the timing files on failure.

`package.json` owns the version. Before a release, update the root manifest in `package-lock.json` and prepare that version's changes, validation and migration requirements. When a release contains an accepted alpha data reset — for example, clearing the legacy research store on first open — the tag annotation and release notes must state which data is discarded and what users must record again. An undeclared reset does not ship. Use `v<version>` for the tag on the main commit that passed every gate; the tag, manifest and release notes must agree. Prereleases use SemVer notation such as `1.3.0-alpha.1`. npm publication explicitly uses the first prerelease identifier as the dist-tag (`alpha` here; numeric or `latest` identifiers use `next`), and the GitHub Release is marked as a prerelease and excluded from Latest. Stable versions publish to `latest`.

CI's quality gate creates `release-artifact-<source SHA>`. All three installation platforms consume its exact tarball through the published, exactly pinned dsh CLI installed from the consumer lockfile, retain the host's default pnpm build-approval policy, and import all five host entries from the installed profile. Linux also verifies browser composition, settings saves and reloads. The publish job downloads that artifact, verifies its source and every file, then advances the tag channel branch `stable` under a CAS lease; `prebuilt.yml` updates the rolling channel branch `release` that follows main. Each channel records its own source: after an amend or force push rewrites main, the rolling channel reinitializes from current main on its next run, while `stable` only moves forward along main history. The publish job only downloads, verifies and publishes the artifact. A tag whose source predates the published source is refused.

npm publication and the GitHub Release are automated: pushing a `v<version>` tag triggers the `npm-release` job, which downloads the same verified artifact, re-checks its source and every file, and confirms that the tag, manifest and in-artifact version agree. Before publishing, the job queries `registry.npmjs.org`. An existing version must match the artifact's name, version and SHA-512 integrity. A 404 on the initial lookup permits OIDC submission of the original tarball named in `artifact.json`. Eligible public packages receive provenance automatically.

`verify-npm-release` downloads the public tarball and checks its bytes. After verification, it creates or updates the GitHub Release with the tag annotation, generated changelog, source SHA, artifactDigest and tarballSha256. The job uses verification scripts from the source commit. While the version is missing, it makes up to 12 lookups at 10-second intervals. If npm still returns 404, the run summary explains how to re-run after npm shows **Published**. The original release artifact is retained for seven days, and failed downloads or verification can be retried by running the workflow again. Changed bytes require a new version and fresh verification.

Before enabling delayed verification, set a **15-minute** wait timer for the `npm-publication` environment in the repository Settings → Environments, and merge the verification workflow into the default branch. GitHub starts the runner after the wait. The verification job has a 15-minute timeout.

Trusted publishing requires configuring a trusted publisher for `Vncntvx/dsh-zotero` on npmjs.com with the workflow filename set exactly to `release-branch.yml` (case-sensitive, including the extension) and `npm publish` allowed. The configuration binds the workflow filename, so renaming it breaks publication. The one-time setup and troubleshooting are in this section.

Use `npm run release:branch -- --dry-run --source-sha <HEAD SHA>` to inspect a local artifact from a clean worktree. A real push requires explicit `--push --artifact <checked artifact directory>` and targets the project's origin rolling `release` branch; add `--branch stable` to review or publish the tag channel.

For release and harness upgrades, run `npm run smoke:web-composition` after the complete `release:check` gate. Retain its temporary profile, browser report and error logs. The validation scope is the exact tested pin.

To include the Library-to-Reader browser flow, import a searchable PDF with at least two pages under a named item in an isolated Zotero profile. Run `npm run smoke:web-composition -- --reader-zotero-base-url http://127.0.0.1:24193/api --reader-fixture-title 'Synthetic Reader verification paper'` with the isolated port and exact parent title. The smoke enables Reader in its disposable Harness profile, opens the item through Library, quotes a selection and page excerpt in Composer, and restores page 2 after closing the tab. A loopback test model completes the synthetic chat turn. The smoke reloads the conversation, opens the historical citation on page 2, and disables Reader to verify native preview. Pass `--reader-native-pdf-limit` when the fixture exceeds the isolated Harness profile's full-file preview limit. The smoke checks the native preview's `workspace-file/too-large` response after Reader has rendered the same fixture. Compute the fixture digest with `shasum -a 256` and pass its hex value to `--reader-pdf-sha256` to check persisted fingerprint parity and Worker and canvas cleanup on close. The browser prints the action-to-canvas times for the fixture.

Pass `--reader-note-fixture-title` with the exact Library list title of a standalone note to include note opening. Pass `--reader-snapshot-fixture-title` with the exact parent title when the item contains one file attachment named `Synthetic saved snapshot` whose HTML has a heading named `Captured methods`. The snapshot smoke checks its heading and that images are inert.

Add `--reader-text-attachments` when the snapshot item also has `Synthetic attachment Markdown` with media type `text/markdown` and `Synthetic attachment plain text` with media type `text/plain`. The Markdown fixture contains `# Structured methods`, `**bounded result**`, and `![Source chart](https://example.invalid/chart.png)`. The UTF-8 text fixture contains `Synthetic sample: 𝒳 and β` and `Second line, literally **written**.` on separate lines. With the image note fixture and `--reader-result-note-preview`, the smoke also checks that closing and reopening the editor preserves selected formatting and that a forced storage quota error still leaves a draft recoverable.

Pass `--reader-parsed-fixture-dir` with an isolated artifact store containing a committed Markdown artifact for the PDF fixture. It must carry the qualified attachment ref and the exact PDF SHA-256. Include the fixture's second-page passage in its own Markdown paragraph. The browser acknowledges the enrichment notice and exercises navigation to the cached block and back to a PDF highlight. The same fixture verifies excerpt PNG creation, approved model translation, and exact text highlighting from the sent citation. Add `--reader-result-note-preview` to enable the write surface in the isolated composition and check the editable answer and attachment provenance. The preview smoke cancels both forms and verifies that the annotation list stays empty. Add `--reader-note-embedded-image` with `--reader-note-fixture-title` to verify a 32 × 12 PNG marked “Synthetic note figure” in the fixture note and an inert external image in the same note.

Pass `--reader-cached-region-text` to verify on-demand reads of MinerU text cached for the same fingerprint. Put a synthetic `text` block in a textless area in `content_list.json`. The browser captures that area in the fixture PDF, then quotes the cached text with its source in Composer.

Pass `--reader-non-pdf-history` with `--reader-note-fixture-title` and `--reader-snapshot-fixture-title`. The isolated note and HTML snapshot must contain the smoke test’s expected excerpt text. After reloading the completed turn, the browser reopens the note and checks the exact highlighted range in the snapshot.

With two PDFs under the fixture item, pass `--reader-sibling-pdf-title` naming the other copy. The smoke uses that title to pick the original in the PDF picker and then follows the single-attachment flow. The result-note fixture also sends a selected excerpt to the loopback model and displays the translation.

Pass `--reader-capture-image` to check that pasting the confirmed PNG into Composer reaches the loopback model with the source record. Pass `--reader-evidence-ref` with the qualified fixture item ref to verify retrieved evidence and a saved claim link in Reader. Add `--reader-semantic-model-dir` pointing to a directory with the pinned `lightweight` bundle to require an ONNX match. The installed-package check also exercises the semantic Worker with a missing model directory.

With `--reader-result-note-preview`, pass `--reader-write-probe-attachment` with the server-qualified ref of the isolated profile's clean `[dsh-zotero-reader-probe]` PDF. The browser matches the selected Reader tab to the uniquely named PDF under the designated parent before submitting a direct owner write. Be at the Zotero desktop to respond to the native Local API authorization prompt. The probe reads back the annotation after creation and editing, then checks its removal. Add `--reader-result-note-write` to submit a linked note for the designated PDF’s parent. Agent approval and plan review are covered by the Host tests. The smoke reads the saved note from the same server and checks the parent, answer, and exact attachment ref. Use a disposable profile for this run because the probe note remains in its fixture data. If the probe stops during a write, check the fixture in Zotero before another run.

After building, run `npm run smoke:reader-pdf` against Chromium by default. Set `READER_PDF_BROWSER=firefox` or `READER_PDF_BROWSER=webkit` to use another installed Playwright browser. Firefox receives isolated application-data and local-application-data directories under the configured temporary directory, which allows the bundled browser to launch on macOS 27 without accessing the user's Firefox data. The smoke removes these directories when it closes. The release workflow exercises the installed PDF runtime in all three engines on Linux and in Chromium on macOS and Windows. Fixtures include a formatted table excerpt and a two-column paper with an equation, table, and chart. [Playwright browser installation](https://playwright.dev/docs/browsers)

Set `READER_PDF_BENCHMARK=1` and run `npm run smoke:reader-pdf` to measure a concurrent text PDF and a 320-page synthetic raster PDF. The smoke includes a damaged PDF and reports first and last page canvas timings, retained canvases, the longest main-thread task, and Worker teardown.

Run `npm run smoke:reader-document` to verify isolated HTML snapshot styles and selection, Markdown rendering, and navigation to the final match in a long TXT document. Chromium is the default. Set `READER_DOCUMENT_BROWSER=firefox` or `READER_DOCUMENT_BROWSER=webkit` to select another engine.
