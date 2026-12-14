# AGENTS.md

dsh-zotero is a DeepSeek Harness plugin: agents search, read, cite, and, when enabled and approved, write a local Zotero library through the loopback Local API (`127.0.0.1:23119/api`). It ships five Cordis components: core, `dsh-zotero/library` (on), `dsh-zotero/scholarly` (off), `dsh-zotero/enrichment` (off), and `dsh-zotero/reader` (off). Consult `docs/product-model.md` before naming a component, surface, or scope.

## Sources of truth

- Product model, vocabulary, and component boundaries: `docs/product-model.md`.
- Architecture, data flow, and service layers: `docs/architecture.md` — read before changing services, jobs, the provider, or client surfaces.
- Tool contracts, schemas, and errors: `docs/tools.md` — read before changing a tool or adding a documented example.
- Configuration schemas and defaults: `docs/configuration.md`.
- Build, launch, debug, live acceptance, and release: `docs/development.md`.
- Regression-sensitive constraints, upstream workarounds, and upgrade migrations: `docs/development-notes.md` — read before changing a covered behavior, workaround, or harness pin.
- Test selection, fixtures, and live prerequisites: [tests/README.md](tests/README.md). Read before adding, moving, or refactoring tests or helpers.
- Documentation ownership and writing rules: `docs/AGENTS.md`. Read before adding, moving, or rewriting a document.
- Upstream harness contracts: this repo is usually developed beside `../deepseek-harness`. If the local source tree is ahead of the pin, use the docs and types from the pinned upstream tag.

Update `docs/x.md` and `docs/x.en.md` in the same commit. `docs/AGENTS.md` is the single-language exception. `tests/host/doc-structure.spec.ts` checks paired outlines, index links, and workaround entries; `tests/host/doc-coverage.spec.ts` checks fields, defaults, counts, and error codes; `tests/host/doc-examples.spec.ts` validates documented calls against tool schemas.

When a change creates a non-obvious constraint that future developers must preserve, route it to its owning page per `docs/AGENTS.md`: an upstream patch (a harness feature with a defect the plugin patches locally) goes to `docs/development-notes.md`, an internal invariant goes to `docs/architecture.md`, and a gate or release rule goes to `docs/development.md` or `tests/README.md`. Update the paired `.en.md` in the same change. A development-notes entry that is migrated or no longer needed is deleted outright; its number is never reused.

## Commands and validation

```sh
npm install                  # also builds lib/ through prepare
npx vitest run <spec>        # focused iteration
npm run typecheck            # harness pin/lock plus node, test, client, and script tsc
npm run build:client         # required after src/client changes
npm test                     # test-lint guards plus full vitest suite
npm run test:integration     # opt-in live reads against Zotero
npm run format               # prettier --write; verify with format:check
npm run harness:check        # pin, lockfile, and upstream artifact freshness
npm run style:check          # client CSS guards; refresh with tokens:write after harness upgrades
npm run deps:check           # direct dependencies behind the registry; harness-owned ones excluded
npm run assets:semantic      # download/verify pinned models into ~/.dsh/models
npm run release:check        # full gate: format, strict harness, lint, build, post-build typecheck, coverage, calibration, pack
```

- Iterating: focused spec + `npm run typecheck`; add `npm run build:client` for client changes.
- Behavior changes: `npm test`. Cross-cutting, test-infrastructure, or release-bound changes: `npm run release:check`.
- Docs-only changes: `npm run format:check` and `npm run lint:test`.
- See `docs/development.md` for interactive launches and [tests/README.md](tests/README.md) for live prerequisites. Get explicit permission for live access, uploads, and writes. Use disposable data. The separate [write probe](tests/integration/write-probe.integration.spec.ts) requires both `ZOTERO_INTEGRATION=1` and `ZOTERO_WRITE_PROBE=1`. Report live checks you did not run.
- Pull requests and `main` pushes run the security scanner and `npm run release:check`. Pull requests also check commit messages and changed paths. The release gate also runs on `v*` tag pushes and in the upstream health workflow. Treat `npm run release:check` as the local merge gate.

## Architecture and invariants

- **Harness pin**: `@deepseek-ai/dsh-*` versions in `dependencies`, `devDependencies`, and `overrides` are exact; `peerDependencies` use `>=<pin>` and `engines.dsh` uses `>=<pin> <next minor>`. Run `npm run harness:pin -- <ver>` and refresh both lockfiles using the pin upgrade checklist in `docs/development.md`; never hand-edit the pin. Vendored `cordis`, `cosmokit`, `schemastery`, and `cordis-plugin-*` floors and lock resolutions follow the pinned upstream tag, not an ahead working tree. Client runtime dependencies mirror the upstream pinned `packages/client/*`; `npm run deps:check` excludes them.
- **Component authorization**: mounting scholarly authorizes external retrieval and its 7 tools; mounting enrichment accepts MinerU document egress and enables parsing, artifact reuse, and model management. The client must disclose a newly served component until acknowledged, re-disclose after the client observes the component off, and carry acceptance/revocation in session state if storage fails. A parse still needs a user-submitted, specific PDF attachment or public URL plus remote-action and session checks. Ordinary reads, PDF opening, settings saves, and startup must never submit, resume, or upload a MinerU task. Semantic ranking needs no MinerU; parsing needs no semantic model. `library.allowUrlPdfRead` (default false) separately gates URL PDF reading.
- **Enrichment seam**: enrichment depends on core, never the reverse. Core's `FulltextEnhancer.lookup` may stat a local candidate or make one token-free URL HEAD; `lookupArtifact` resolves an opaque artifact id. Neither downloads a document, uploads anything, or contacts MinerU. `zotero_retrieve` reads full documents through these arms with bounded windows, continuation tokens, or a one-shot bounded read; a missing or stale artifact is a normal miss, while permission, I/O, and protocol failures stay explicit. Parsing stays private to enrichment. The panel-parse `ctx.jobs.wait` workaround and its exit condition are in `docs/development-notes.md`.
- **Semantic ranking fails closed**: tier `floor` and `margin` values are fixed in `src/enrichment/semantic/model-profiles.ts`; an unknown tier fails with `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE` rather than falling back. The default suite and calibration self-check require neither real models nor external services. `onnxruntime-web` is vendored into generated `assets/onnxruntime/`, never a runtime dependency. Rebuild with `npm run build` or `npm run assets:runtime`; `npm run verify:pack` checks assets and hashes.
- **Write seam**: Agent-initiated writes target the personal library (`zotero://user/0/`) and pass through `ctx.zotero`: `writeEnabled` and read-only preflight → `ctx.approval.request` → plan-review card. Never bypass; a stale `writeConfirm: false` does not opt out. Explicit owner submissions from the library panel and Reader use `userWriteEnabled` plus a host-verified owner principal. They skip Agent approval but still pass through the serialized write gate, conflict checks, and Local API authorization. Never retry a write with an uncertain outcome. Reconcile `committed-unverified` by key/ref. A failed transport apply or write-surface listener leaves the committed config intact but fails reads with `ZOTERO_TRANSPORT_UNAVAILABLE` and writes with `ZOTERO_WRITE_SURFACE_FAILED`; status exposes `transport` / `writeSurface`. `src/shell-write-denial.ts` denies recognized Local API shell writes at `tools/pre-execute`; runtime-assembled writes remain outside this static check.
- **Client graph**: browser code may value-import `src/client/**`, `src/sources/**`, and modules allowlisted by `scripts/client-graph-authority.mjs`. Keep `zod` external; host config, status-codec, Typert, and schemastery authority stay out. `src/client/index.ts` must `await ctx.remote.$mount` before injecting on `remote.zotero`.
- **Zotero wire**: `src/search-text.ts` must keep mirroring Zotero's `normalizeForSearch`. Annotations require `?itemType=annotation`. Server-paged lists require `Total-Results`; collection and saved-search pages also require `Last-Modified-Version`.
- **Surfaces**: 文献轨迹 reads only the required host session projection (`zoteroSources`); the client never folds `ChatSnapshot` or session events when a projection value is missing. 文献面板 reaches the library only through `ctx.zoteroLibrary` / `ctx.remote.zotero`; it never dispatches model tools, and `export` is read-only.
- **Client styling**: feature CSS consumes the host design system. `npm run style:check` enforces against `tests/fixtures/style-tokens.json`: token references resolve; font size stays on the host ladder or follows `--dsh-content-font-size*`, and font weight stays at or under 500; colours come from the palette and no declaration names a `--dsw-static-*` step; a full-round radius pairs with `corner-shape: round`; state borders are 1px and neutral borders 0.5px; hover is capability-gated and motion is reducible; no stylesheet or client script names the theme presenter's document attributes. Keep `className` and `style` layout-only on host controls and local button adapters. `scripts/shared/control-style-ownership.mjs` checks the button family and form controls including `Tag` and `Input`. Review control choice separately: use host primitives, `IconButton` for icon-only actions, and `src/client/components/link.module.css` for text links. A rule that mirrors a host treatment the host does not export is recorded in `tests/fixtures/host-recipes.json` and held by `npm run recipes:check`.
- **Host notice usage**: user-facing messages use four channels — transient outcomes through `notify`/`client.notifySurface` (host `Toast`), persistent state through the shared `notice.module.css` recipe with `StateDot`/`TextShimmer`, blocking decisions through host `Modal`/`RiskConfirmation`, and discoverability through the toolbar issue indicator plus `MenuSurface`/`Tooltip`. Feature CSS composes these host recipes instead of inventing notice chrome. Status, error, and warning text keeps the `state-*` palette, and its type follows the surface: status, error, and empty-state copy in a reading surface (library panel, reader, parsed document, trail, tool-card summary) takes `--dsh-content-font-size-secondary` at 1.6 leading through `notice.module.css`, while settings forms, control labels, row titles, and expanded card bodies keep their fixed host step. A filled warning is a warn-tinted panel with a real 1px state border. `role="alert"` marks a failure, whether a load or an operation failed; loading and standing cautions use `role="status"`. Reader surfaces (PDF, text, note) keep operation notices out of the document pane: issues go to the toolbar indicator, outcomes to toasts; only content loading/empty states, form validation, draft-loss warnings, and content descriptions stay inline. This rule is review-enforced alongside the `Button`/`className` rules.
- **Teardown**: no background polling daemons. Admit a foreground ranking scope before source I/O and release it in `finally`; recycle the resident model after `semanticIdleTimeoutMs`. Owned parsing, model-download, and URL PDF work abort and clean up on unmount.

## Development rules

- Follow [tests/README.md](tests/README.md): one behavior per spec, no `.only`/`.skip`/`.todo`, synchronize on owned promises, and use the shared fixtures.
- Commits: `<type>(<scope>): <emoji> <subject>`; lowercase type, imperative subject, one line.
- Use `chore` for internal refactoring that preserves behavior.
- Commit bodies: blank line after the subject, then a bullet list only. No introductory paragraph, prose block, heading, or restated subject; every body entry is a `- ` bullet stating what changed and why.
- For a commit that fixes a user-reported issue, add a final bullet thanking the reporter by GitHub handle and naming the issue number and reported problem.
- Never commit `dev.cordis.yml` or `dev-lib.cordis.yml`; edit the `.example` templates.

## Safety

- **Local API**: `resolveConfig` rejects non-loopback bases and the Local API client never follows redirects. Keep scholarly external traffic behind its HTTPS allowlist. User-initiated URL PDF reading, open-access PDFs, MinerU, and model downloads each use their own public-address checks; every redirect hop is re-validated. The `198.18.0.0/15` fake-IP exception applies only to reviewed allowlist hosts, scholarly open-access fulltext PDFs over HTTPS, and HTTPS MinerU; the panel's URL-PDF reader, plain HTTP, and model downloads keep the strict gate. Deterministic address/policy refusals are final; transient resolution failures may be retried.
- **MinerU boundary**: the API host is fixed to `mineru.net`. Attach the `Authorization` token only there; never attach it to signed uploads, result CDNs, or cache HEADs.
- **Model downloads**: `src/enrichment/model-download-client.ts` permits only the fixed seed hosts, per-revision URLs, re-gated redirects, a byte cap, and SHA-256 verification; egress follows the shared proxy route policy (`egressRouteFor`).
- **Credentials**: the Zotero write grant lives in `dsh-credentials`, never plugin config. Scholarly keys and the MinerU token are references resolved per call through `ctx.credentials`; unresolved references fail closed, especially MinerU's `ZOTERO_ENRICHMENT_CREDENTIAL_UNRESOLVED`.
- **Generated output**: `lib/`, `coverage/`, `assets/onnxruntime/`, and the ignored model files under `assets/semantic/models/` are generated; rebuild instead of editing.
