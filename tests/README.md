# The test suite

This suite is written for the person who has to change it at 2am. Everything
below exists to keep that possible: where a spec lives, where a fixture comes
from, what an assertion is allowed to say, and what the guards will refuse.

These rules apply to new and changed specs, helpers, fixtures, and test setup.
The Guards section distinguishes automated checks from review requirements;
a rule does not become optional because lint cannot check it yet.

## Layout: a spec's location is decided by what it tests

| Lane                 | Mirrors               | Holds                                                                                                                                                                                                                                                                                       |
| -------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/`        | `src/*.ts`, tooling   | pure modules: refs, normalize, search-text, evidence, attachments, export mapping, presentation meta, config, errors; build, pack, and test guard contracts belong under `unit/tooling/`                                                                                                    |
| `tests/local/`       | `src/local/`          | the provider contract against the mocked Local API, one file per mechanism (search, the note scan, retrieve sources/ranking/notes/tolerance, browse, changes, get, export, identity, the scope directory) plus the write domain (notes, tags, membership, collections, items, library tags) |
| `tests/tools/`       | `src/tools/`          | a file per tool that carries its own behaviour (the write tools share `write-tools`, `write-presentation`, `write-item-presentation`, and `write-approval-policy`; `update-note` also covers collection updates), plus `validation`, `presentation`, `registry-integration`                 |
| `tests/host/`        | the composition seams | lifecycle, composition, settings, remote, entry, provider gate, concurrency, doc examples, the HTTP client, and the write seams (auth, gate, HTTP, shell-write approval, prompt policy)                                                                                                     |
| `tests/client/`      | `src/client/`         | the browser half, including one file per render surface                                                                                                                                                                                                                                     |
| `tests/scholarly/`   | `src/scholarly/`      | the external scholarly literature search, fusion ranking, fulltext retrieval, and citation verification subsystem                                                                                                                                                                           |
| `tests/integration/` | live Zotero           | `npm run test:integration` runs the opt-in read spec. The write spec additionally requires `ZOTERO_WRITE_PROBE=1`. The Reader probe also requires a pinned fixture attachment ref.                                                                                                          |

Scripted scholarly hosts used across lanes live in `tests/helpers/scholarly-runtime.ts`; retrieve payloads and fulltext hits live in `tests/helpers/retrieve-fixtures.ts`. Specs must not import another lane's runtime fixtures.

`tests/host` boots the real plugin graph, which imports `node:sqlite`, so host specs run in Node even when they import `src/client/**` for cross-host behavior. `npm run lint:test` rejects `// @vitest-environment jsdom` directives in this lane. Put the React/DOM half of a behavior in `tests/client`.

`npm run smoke:reader-pdf` loads the built Reader runtime and Worker in a real browser rather than through Vitest. It reads `tests/fixtures/reader-locked.pdf`, and runs on Chromium by default; `READER_PDF_BROWSER` selects Firefox or WebKit.

`npm run smoke:reader-document` exercises HTML snapshot styles and shadow selection, Markdown rendering and literal UTF-8 text. It checks that a second query reuses the search session and that the last of 20,000 matches remains reachable. Set `READER_DOCUMENT_BROWSER=firefox` or `READER_DOCUMENT_BROWSER=webkit` to use another Playwright engine. Firefox uses isolated application-data directories under the configured temporary directory.

Cross-cutting behaviour goes in the lane of the module it belongs to, as a
file named for the behaviour (`presentation.spec.ts`, `validation.spec.ts`),
never in a file named after a number or a function.

### Module ownership and splitting

- Keep the seven root lanes. A lane identifies ownership, not test cost or
  level: a client reducer can be pure, while a tool execution spec can mount
  the host. Apply the verification levels below within each lane.
- Within a lane, group related specs by module, then name files for behaviours.
  Use `local/search/search.spec.ts`, `local/write/batch-verdicts.spec.ts`,
  `client/library/list-request-ownership.spec.tsx`, or
  `scholarly/sources/sources-parsing.spec.ts`. A small module may keep one
  spec directly in its lane; create a directory when it needs several
  behaviour specs or dedicated support. Do not create empty scaffolding.
- A production file may have several specs. Split along independent behaviour
  or resource boundaries, not by line ranges or individual functions. For
  example, separate write presentation from approval execution, and fulltext
  markup from disk storage. Avoid `extra`, `misc`, `part2`, and `coverage` names.
- Group scholarly adapter tests by source. Keep routing, source-registry
  completeness, and fusion contracts in their own modules rather than mixing
  them into files spanning every adapter's parsing and requests.
- Library tests retain their ownership across lanes: pure view mapping under
  `unit/library-views.spec.ts`, host composition under `host/library/`, and
  browser behaviour under `client/library/`. Do not duplicate a suite to make
  a feature appear under one directory.
- Enrichment tests keep their ownership across the existing lanes rather than
  adding an eighth root lane: pure preferences, host table, output-dir safety,
  zip safety, and config resolution under `unit/enrichment-*`; the transport,
  service enhancer, source bytes, artifact store, and parse orchestration under
  `host/enrichment-*`; the core read-chain slot under
  `local/enrichment-enhancer.spec.ts`; the scholarly PDF boundary under
  `scholarly/enrichment-read-enhancer.spec.ts` and
  `scholarly/enrichment-credentials.spec.ts`; the settings surface under
  `client/enrichment/`.
- For a new or substantially reorganized module, record its production scope,
  test locations, primary verification levels, and relevant acceptance packs
  in a short module README or the change description. Update that record when
  ownership changes; do not maintain a second inventory of every test case.
- The `deliverables.file.actions` turn-data reader is verified at contract
  level by `client/deliverables/turn-data-contract.spec.ts` and at
  browser-behaviour level by
  `client/deliverables/DeliverableZoteroAction.spec.tsx`. Both consume the one
  `client/deliverables/support/turn-projection.ts` fixture, which builds a
  typed `ChatSnapshot` from public harness types rather than importing the
  upstream package's unpublished source tree.
- The harness approval-refusal boundary lives in
  `src/library-write-denial.ts` and is verified at contract level by
  `host/write/library-write-denial.spec.ts`, which consumes the one
  `host/support/tool-batch.ts` fixture; `host/write/reader-annotations.spec.ts`
  covers the gateway-level decline. The refusal sentences and their matchers
  have a single home in the production module.
- The host protocol endpoint's `RemoteError` shape is read by
  `host/support/open-protocol.ts`, shared by `host/remote.spec.ts` (injected
  launcher cases) and `host/protocol-launcher.spec.ts` (real process cases).
  The default Linux platform lives in that support module, not in either spec.
- Current split-module ownership: `src/local/item-schema-directory.ts` is
  verified by `local/item-schema-directory.spec.ts` at module-behaviour level,
  with browse and item-write suites covering its consumers; collection writes
  live in `src/local/write-collections.ts` and are covered by the write
  lifecycle/verdict specs; saved-search writes live in
  `src/local/write-saved-searches.ts` and are covered by
  `local/write/saved-searches.spec.ts`; shared commit proof lives in
  `src/local/write-verdicts.ts` and is exercised by write verdict and batch
  verdict specs; multi-operation item writes live in `src/local/write-batch.ts`
  and are verified by `local/write/batch.spec.ts`, `batch-verdicts.spec.ts`,
  and the trash/child-write consumer specs; note writes live in
  `src/local/write-notes.ts` and are verified by child-write, tags, and verdict
  specs; the write collaborators and per-read item state shared by all of them
  live in `src/local/write-deps.ts`, and the specs pass that contract through
  `tests/helpers/write-domain-fixtures.ts`; tag and collection membership
  writes live in `src/local/write-item-lists.ts` and are verified by the tags,
  collections, and child-write specs; trash restoration and library-wide tag
  deletion live in `src/local/write-library-maintenance.ts` and are verified by
  child-write and lifecycle specs. Scope and saved-search normalization live in
  `src/normalize-scope.ts` and `src/normalize-saved-search.ts`, with pure
  normalization checks under `unit/normalize/` and browse/write consumer
  checks in their owning lanes. Behavioral acceptance remains in the matching
  local browse, write, and library test suites.
- The subagent write policy in `src/subagent-guard.ts` is split by public
  surface: `host/subagent-view.spec.ts` owns the scoped tool view and the
  one-time restriction lifecycle, `host/subagent-guard.spec.ts` owns
  late-registered write tools and execution-time denial, and both share the
  lane fixture in `host/support/subagent-guard.ts`. The injected restriction
  failure at `agent/created` is pinned by the guard spec.
- Sources write receipts and export projections live in
  `src/client/sources/write-decoder.ts` and `src/sources/export-decoder.ts`;
  their pure behavior is covered by `client/sources/decoders-write.spec.ts` and
  the export section of `client/sources/decoders.spec.ts`, with tool cards and
  the shared ledger (`src/sources/ledger.ts`) exercising those projections in
  client behavior tests.
- Sources diff and background-job projections live in
  `src/client/sources/sync-decoder.ts`; pure behavior is covered by
  `client/sources/decoders-sync.spec.ts`, and the browse/export cards verify
  their rendered use.
- Zotero search, detail, and child normalization live in
  `src/normalize-search.ts`, `normalize-item-detail.ts`, and
  `normalize-children.ts`, with shared identity/text rules in
  `normalize-context.ts`; pure behavior is owned by the matching specs under
  `unit/normalize/`, while local search/detail/retrieve specs verify assembly.
- Library inspector child pagination is owned by `useLibraryChildFeed.ts`;
  `client/library/library-child-feed.spec.tsx` owns writeback, first-page retry,
  same-kind race, cross-kind reply error, failed-page error/retry, the
  late-rejection drop, and the no-selection and child-before-detail guards.
  `library-feed.spec.tsx` and `library-feed.seams.spec.tsx` keep parent-feed and
  instance behavior; `library-inspector.spec.tsx` owns rendered paging behavior.
- Service config commit validation and volatile-update handling live in
  `src/service-lifecycle.ts`; composition and transport rebuild behavior stay
  covered by `host/lifecycle.spec.ts` and `host/settings.spec.ts`.
- Research artifact revisions and scope persistence live in
  `src/research-store.ts`; `host/research-store.spec.ts` uses the official disk
  storage backend for reopen, ancestry copy, evidence provenance, conflicts,
  and interrupted-write recovery. `host/research-store-integrity.spec.ts`
  covers rejected domain openings, closed-store reads, record-hash mismatches,
  and incomplete ancestry. `host/research-tool-scopes.spec.ts` covers session
  isolation, default scope, explicit promotion/import, and unavailable
  capabilities through the shared `helpers/research-storage.ts` fixture.
  Stage-row validation is split
  between `host/research-stage-validation.spec.ts` and
  `host/research-verification-validation.spec.ts`; standalone SOP output
  contracts are covered by `host/research-sop-validation.spec.ts`, backed by
  `host/support/research-validation.ts`. Workflow graph and budget behavior
  stay under `host/research-stages.spec.ts`, `host/research-flows.spec.ts`,
  `host/research-flow-search.spec.ts`, `host/research-tool.spec.ts`, and
  `host/research-budget.spec.ts`; `host/support/research-flows.ts` shares the
  registered-tool fixture. Literature Trail scope paging lives in
  `host/source-page-research-scopes.spec.ts`, with shared endpoint setup in
  `host/support/source-page.ts`; source status rendering stays under
  `client/workspace/ResearchArtifacts.spec.tsx`.

- Complete result delivery is owned by `src/result-delivery.ts` and
  `src/result-route.ts`. The host result-delivery, result-jobs, result-pipeline,
  result-route, and result-persistence specs cover their service boundaries;
  the persistence spec uses official disk attachment and storage backends and
  Session ZIP export. Client loading and export behavior live in
  `src/client/result-reader.ts`, `FileResultView.tsx`, and `ExportCard.tsx`,
  with behavior specs in `client/toolviews/` and `client/sources/file-results.spec.tsx`.

### Navigation module verification

`src/client/components/library/useLibraryNavigation.ts` owns continuous collection
and saved-search prefixes, restoration, library-version fences and location.
The `client/library/navigation-*` specs use the real feed and controlled remote
boundaries; tree and panel specs verify rendering, keyboard focus and controls.
`local/collection-path.spec.ts` owns fresh parent-chain protocol behavior,
`host/library-path.spec.ts` proves the core-service route, and
`client/library/remote-contract-path.spec.ts` verifies both strict codecs.
Live acceptance includes `test:integration` and manual panel checks; mocked
passes do not establish browser QA.

### Verification levels and behaviour ownership

Use the smallest real assembly that can establish the behaviour. Keep real
module internals and substitute external boundaries; do not rebuild the
production algorithm inside a mock.

| Level                           | Establishes                                                              | Assembly and substitutions                                                           |
| ------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Pure logic                      | refs, normalization, ranking, reducers, parameter encoding, presentation | Direct calls; no host, HTTP server, or unrelated temporary directory                 |
| Module behaviour                | domain pipelines, feeds, resolvers, state machines                       | Real collaborating modules; controlled HTTP, clock, or filesystem boundary as needed |
| Contract                        | wire shapes, stable errors, remote parity, source formats                | Real codecs/validators and independently specified valid and invalid samples         |
| Composition                     | registration, injection, entry routing, approval, disposal               | Minimal necessary host services; scripted Zotero or scholarly boundary               |
| Live integration and acceptance | actual protocol assumptions, browser behaviour, model tool use           | Explicitly enabled real Zotero/Harness sessions and live integration tests           |

Each behaviour has a primary verification level. Exhaustive query encoding
and pagination cases belong to local/transport tests; tool tests prove input
mapping and a representative execution path. Exhaustive write merging and
conflict cases belong to the write domain; entry tests prove routing and
settlement. Feed tests own stale-response rules; panel tests retain a
representative visible interaction. Common HTTP error matrices are not
repeated for every tool unless the tool has distinct error behaviour.

Preserve entry-specific approval checks for tools, the library panel, and
scholarly save: each must prove it reaches the `ctx.zotero` policy seam and
cannot write after approval refusal. Shared write rules may use a named
contract runner, but operation-specific semantics remain in dedicated specs.
Use registry/parity checks for completeness over declared capabilities.

The integration lane deliberately re-asserts behaviour the mocked specs
already cover. That is not redundancy to prune: a mock can only encode what
its author believed Zotero serves, and the live lane is what checks those
beliefs. Where an assertion exists in both places, the mock's copy specifies
the behaviour and the live copy keeps the mock honest. Delete the live one and
a fixture that drifted from reality would still pass every gate.

Default tests use controlled dependencies and make no real external service
requests. Live tests remain opt-in; real writes keep the separate write-probe
gate and use a disposable test library. Record live checks that were not run
instead of reporting a mocked pass as live verification.

## The shared layer

- `tests/helpers/server/keys.ts`: one canonical identity per object role
  (`ITEM_KEY`, `ATTACHMENT_KEY`, …) and the refs built from them.
- `tests/helpers/server/objects.ts`: wire-object builders (`item`, `paperItem`,
  `searchHit`, `attachment`, `noteRow`, `annotationRow`, `collectionRow`,
  `savedSearchRow`, `citationRow`, `versionHeaders`). Defaults are minimal: a
  field a test did not ask for is not on the wire.
- `tests/helpers/server/serve.ts`: route installers. Absent field = canonical
  default; `null` = serve nothing there.
- `tests/helpers/server/assert.ts`: `expectRequestPaths`,
  `expectRequestPathsAnyOrder`, `expectRequestLines`,
  `expectRequestLinesAnyOrder`, `expectRequestCount`,
  `expectHeaderOnEveryRequest`, `zoteroError`.
- `tests/helpers/lanes/host-lane.ts`: the one boot for the tool and host
  specs, plus `commitLive` (the loader-shaped live config commit the settings
  and diagnostics specs share) and `expectValue` (the success-arm settle).
- `tests/helpers/error-expectations.ts`: `expectZoteroError`, the one
  stable-code rejection assertion the transport specs share.
- `tests/helpers/recording-sink.ts`: `recordingSink`, the line-capturing
  `DiagnosticSink` the transport diagnostics specs assert against.
- `tests/helpers/provider-harness.ts`: the provider lane's single import
  surface: mock + provider boot, request builders, and `PROVIDER_LIMITS`, the
  one `LocalApiLimits` base every spec overrides.
- `tests/client/helpers/zotero-client.ts`: the browser lane's one
  `ZoteroClientFace` stub. `zoteroClientStub(overrides)` satisfies the complete
  five-member face, so a spec overrides only the members it drives instead of
  restating a partial face behind a double cast; `inputActionsStub()` is the
  matching session-composer face.
- `tests/client/helpers/credential-port.ts`: the shared credential-port stub
  (`emptyCredentialPort`) and the `remoteCredentialsStub`/`remoteEventStub`
  helpers the apply world composes; specs that assert credential behavior use
  their own recording port.
- `tests/client/helpers/remote-stubs.ts`: the browser-lane Remote surface stubs
  (`createRemoteAccessStub`, `createRemoteZoteroStub`) extracted from
  `apply-world.ts` to keep that helper inside its frozen size budget.
- `tests/helpers/test-clients.ts`: `testHttpClient` / `testWriteClient`, the
  suite's standard transport bounds; a spec passes only what it varies.
- `tests/helpers/approval-stub.ts`: the one `approval` seam the write lanes
  compose (`StubApproval`, its request ledger, and the scripted outcome).
- `tests/helpers/write-domain-fixtures.ts`: the write-domain specs' one home
  for mock shape and constants. It carries `itemJson`, `batchBody`/`batchHeaders`,
  `writeDeps` (the full domain seam over a mock), `serveItemRead` (one item
  read, parameterizable by key/data/body/serverId/version), `grantAuthorize`
  and `startWriteDomainMock` for the authorize dialog and the baseline routes,
  and `expectApplied`.
- `tests/helpers/sync.ts`: `deferred()` / `progress()` for tests that need to
  wait on the code rather than on a duration.
- `tests/helpers/tool-set.ts`: `admittedStep`, one step admission over real
  definitions that honours the registry's scope rule, shared by the host and
  scholarly prompt specs.
- `tests/helpers/fixtures-dir.ts`: the captured response bodies under
  `tests/fixtures/`, resolved from the helper so a spec can move.
- `tests/host/support/tool-batch.ts`: the host write specs' one
  `ToolBatchResult` fixture. `toolBatchResult()` and `toolExecutionResult()`
  assemble the real `ToolExecutionSuccess | ToolExecutionFailure` union with a
  branded `ToolCallId`, so a spec states only the arm it varies instead of
  restating the batch shape behind `as never`. `nonTextContent()` supplies a
  legal non-text block.

### Support ownership and dependencies

- Keep a helper local when only one spec uses it. Put module-shared setup and
  fixtures in that module's `support/`; promote to `tests/helpers/` only when
  independent modules share the same contract. When a helper outgrows its
  module, move its definition instead of copying it.
- Dependencies flow from specs to module support to public shared helpers.
  Shared helpers never import module support; support modules never import
  specs; specs never import other specs. Keep the helper graph acyclic.
  Browser support must preserve the client graph boundary and must not import
  host runtime code to manufacture client views.
- Keep wire objects, domain objects, and client views as separate typed
  builders. Defaults stay minimal and each spec states the variation it
  depends on. Deliberately malformed wire samples may be literal objects:
  a builder must not silently repair the invalid input being tested.
- Helpers provide objects, resource ownership, synchronization, and explicitly
  named common assertions. Keep case-specific expected results in the spec;
  do not hide them in a generic scenario runner or add mode flags for unrelated
  workflows. A mount helper and a fixture catalogue have separate duties.
- Captured JSON/XML and other protocol samples have adjacent provenance
  documentation: source, format/API version when known, capture date, and
  sanitization. Label synthetic samples as synthetic. Never store credentials
  or personal-library content in a fixture.

## Four rules

1. **A fixture has one home.** Wire objects come from the builders above. A
   spec may pass overrides; it may not restate an object. The suite once held
   seven different objects named `ABCD1234`, including two with different
   `numChildren` for the same key, so a reader could not tell a deliberate
   variation from an accident.
2. **Model-facing text is a constant, not a copy.** A message the model or the
   user reads is exported by the module that produces it and asserted by
   identity (`toContain(TAGS_LITERAL_MESSAGE)`), so a wording change edits one
   place. Each `render` keeps exactly one full-output test as its format pin;
   every other assertion checks a structural fact.
3. **Every test names a behaviour.** If you cannot finish the sentence "this
   test establishes that …", it is not a test. Two spec files once existed
   only to raise a coverage number; deleting them cost 0.26pp of branch
   coverage, which is the measurement of how little they specified.
4. **Wait on a promise you own.** A test synchronizes on something it created
   (`deferred()`, an `AbortController`, the service call under test), not on a
   duration it guessed. Exceptions are where the timing _is_ the subject: a
   deadline's placement, an unbounded-burst peak, a TTL expiry. Those use the
   mock's own `delayJson` and say so.

### Case writing and resource ownership

- Name a case for its condition and observable result, such as "keeps the
  newer page when an older request settles last". One case establishes one
  behaviour; several assertions may establish that behaviour's outcome,
  audit record, and absence of side effects.
- Use `.spec.ts` or `.spec.tsx`. Prefer behaviour names within module
  directories; component-specific specs may retain the component's name.
  Existing names change as their module is reorganized, not in bulk for style.
- Use table-driven cases only when the execution flow is the same and inputs
  and expected results vary. Give rows diagnostic names. Different approval
  or recovery flows stay explicit instead of sharing a branching runner.
- Scope setup to the cases that need it. A pure render or encoding test must
  not start a host or server because a neighbouring execution test needs one.
  Use existing service/provider seams; do not add test-only exports, production
  flags, or private-state access to avoid real composition.
- Assert business results at the domain boundary, requests at the protocol
  boundary, and visible behaviour at the UI boundary. Assert complete request
  order only when order is part of the contract. Exported message constants
  prove selection, not wording correctness: keep independent expectations for
  stable codes, approval meaning, evidence provenance, and the format pin.
- Keep unsafe casts local to deliberately invalid-input or external-stub
  boundaries and explain them. Ordinary fixtures must satisfy their types;
  do not silence contract drift with `as never` or double casts.
- A harness declares and releases every resource it creates: service/context
  registrations, HTTP servers, temporary files, DOM trees, timers, and global
  stubs. Make disposal ownership explicit and await asynchronous cleanup;
  settle owned in-flight operations according to the production deadline
  contract rather than assuming plugin disposal aborts them.
- Scope DOM shims and browser setup to browser tests. When changing shared
  setup, keep Node tests free of client compatibility mocks. Any upstream API
  fallback must state the affected version and removal condition, and retain
  a real-package composition or build check that can expose upstream drift.
- Restore fake clocks, mocks, and globals after use. No test may depend on
  execution order, another test's mutable fixture, credentials, or a personal
  library. Do not enable retries to hide an unexplained failure.

### Complexity budgets

- A new spec stays at or below 400 lines and a new helper or module support
  file at or below 300 lines. Lint enforces all three budgets.
  Count the complete file, including setup and
  comments. First split by responsibility; moving the same complexity into one
  oversized helper does not satisfy the rule.
- Existing files above these budgets are grandfathered at their pre-change
  size and must not grow. Lower the baseline when a file shrinks, and remove
  its entry when it reaches the standard budget or is removed. All specs must
  still respect the global hard limit.
- Review module-wide cost as well as file size: required support imports,
  repeated error matrices, setup cost, and files changed for one behaviour.
  Do not cap test counts or total module lines merely because a feature grew.
- Measure per-module runtime and variability before adding performance gates.
  Establish budgets from repeatable runs; do not invent timing limits or use
  retries to make a budget pass.

## Guards

`npm run lint:test` (also the first step of `npm test`) enforces ten
mechanical rules; each one exists because this repository hit it:

- no raw control bytes in source or prose. The SourcesTab spec (since split
  into `SourcesTab.*.spec.tsx`) once carried NUL bytes, which made the file
  binary to `grep`, the Read tool and `file(1)`;
- no spec over the size ratchet. `tests/tools.spec.ts` reached 2534 lines one
  review round at a time before it became `tests/tools/*`;
- every spec inside a declared lane;
- no `.only`, `.skip` or `.todo` (gate a suite with `.runIf` instead);
- no file extension under the text roots that is neither a declared text
  extension nor a declared binary one, so an asset type is skipped only after
  someone decided it should be;
- helpers and module support modules (`tests/**/helpers/`, `tests/**/support/`)
  stay at or below 300 lines; files over the limit are frozen in a
  path-specific baseline that must equal its current measured line count: shrink it in the same change that shrinks a helper; new files may never enter it;
- no `src/**` or `tests/**` import may reach into an upstream
  `@deepseek-ai/*` package's private source subtree. Those packages advertise
  a `./src/*` export but ship only `lib/**` and `locale/*.json`, so such an
  import resolves against a sibling checkout and breaks both typecheck and
  Vite resolution in the registry-only client lane CI runs. The explicitly published `dsh-client-test-runtime/src/translate.ts` fixture is the one checked exception. Only import
  syntax is scanned: the `/src/` string fixtures in the artifact-audit spec
  and in the guard's own positive/negative cases, plus commented-out
  examples, are not dependencies.
- fetch ownership stays with `src/transport/connections.ts`: no second undici
  import site, no runtime `fetch` on an external-egress path, and no global
  `fetch` stub on those paths. Browser-platform tests may stub global `fetch`
  through their platform seam and restore it after each test. Loopback failure
  injection remains owned by the Local API client. External-egress specs stub
  the connection seam or use `importOriginal`, keeping the pinned dispatcher
  and production `publicFetch` exercised;
- no wholesale client-primitives mock. A spec imports the real
  `@deepseek-ai/dsh-client-ui-primitives` (or a narrow `importOriginal`
  partial); replacing the module hides primitive regressions the client lane
  exists to catch;
- the fake-IP exception stays in its reviewed arms. An AST scan of the
  egress sites pins exactly which HTTPS targets may pass `acceptFakeIp`
  (scholarly open-access fulltext, the MinerU API host) and which keep the
  strict public-address gate (panel URL-PDF reads, model downloads), so a
  new egress arm cannot widen the exception without touching the guard.

The helper import graph — specs → module support → shared helpers, with no
cross-module support references, no support importing specs, and no shared
helper importing module support — remains review-enforced; the lint pass does
not parse it.

Two test-construction constraints are also review-enforced. Import-scanner
syntax and traversal cases use isolated temporary directories and never rescan
the growing repository from a unit test; the full typecheck and test guards
keep their real scope. A `..` normalization test constructs the raw input with
explicit path separators because `path.join` erases `..`; `realpath` supplies
the already-normalized path, and neither path depends on macOS's `/var` alias.
`tests/unit/tooling/harness-artifacts.spec.ts` and
`tests/unit/semantic-loader-lifecycle.spec.ts` hold the current cases.

`vitest.config.ts` holds coverage ratchets per layer, each set just under
what that layer measures today. They are not aspirations: a layer earns a
higher floor by specifying more behaviour, never by touching branches to
satisfy a number. `src/local` once measured 94.82% branches while the global
read 96.43% — under the 95% the global gate carried at the time, hidden by
layers far above it — so it gained its own floor of 93, named in the open
rather than averaged away. The global branches floor now sits at 92.6 after
the Reader and parsed-document surfaces added optional client mass below the
global branch average; `vitest.config.ts` is the single home for the current
numbers.

One deliberate deviation from the upstream harness contract, recorded here so
nobody "completes" it by accident: upstream enforces per-file 100% coverage
as the gate. This repository enforces the layered ratchets instead —
`vitest.config.ts` calls per-file 100% the aspiration, not the enforced bar —
because a per-file bar rewards branches touched only by the test that covers
them, and types-only modules can never meet it. The layered floors defend the
same dilution the upstream bar defends; the trade-off is recorded, and the
floors spec (`tests/unit/tooling/test-lint-boundaries.spec.ts`) pins every
value so a change is a reviewable diff.

Both ratchets only move in one direction, and they move in the same commit that
makes the new value true: lower the size limit when splitting reduces the
suite's actual maximum; deleting redundant tests does not lower a coverage
floor. New module coverage floors require measured evidence, and directory
moves must preserve the coverage include/exclude and threshold scope.

The one exception is a structural recalibration: when a change removes or moves
whole modules (a deduplication, a layer leaving the graph, a deleted feature),
the surviving code's measured value is the only honest floor, so the affected
ratchets re-site just under it — never on it, which would fail its own gate by
rounding. The recalibration and its before/after evidence are recorded in the
`vitest.config.ts` threshold comment; re-siting a floor whose own measurement
still holds it is not a recalibration.

The module layout, behaviour ownership, helper import graph, and
resource-ownership rules above remain review-enforced: lint proves spec and
helper size, not that a spec names one behaviour or releases the resources it
creates. When adding
automation, extend the existing test lint entry point and test the checks
themselves; a baseline for oversized files may only shrink and must never
silently exempt new violations.

## Validation

Run focused specs and `npm run typecheck` during iteration; add
`npm run build:client` for browser changes. Behaviour changes also require
`npm test`. Shared
test infrastructure or other cross-cutting changes require
`npm run release:check`. Report unexecuted live acceptance checks.

Documentation-only rule changes need focused formatting and test-lint checks.
They do not require running the behavioural suite when no executable files
change.

The quality gate runs on `v*` tag pushes and in the weekly upstream-health
workflow; pushes to `main` and pull requests run only the security scanner.
When changing CI, aim for the complete deterministic quality gate on every
source commit: affected-module selection is a development shortcut, not the
merge gate, and scheduled or live checks do not substitute for it.

## Not here, on purpose

- No snapshot tests: they replace one brittle assertion with a file nobody
  reads.
- No test-only shims in `src/`: a production module exports behavior, and the
  message constants above are a contract's single source rather than a
  test convenience.
- No spec written to reach a branch. If a branch is unreachable, say so in the
  code; if it is reachable but untested, that is a finding to report, not a
  test to add in a hurry.

The live read lane requires a populated fixture library: ordinary items, two
parent-owned PDF attachments, annotations, tags, collections, a searchable
child note under a collected parent, saved searches, versioned child objects,
and a readable group library. An unavailable prerequisite fails with its setup
reason. The lane never creates data and never records an unexercised branch as
a passing check.
