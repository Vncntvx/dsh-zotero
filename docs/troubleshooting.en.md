<p align="right"><a href="troubleshooting.md"><b>中文</b></a></p>

# Troubleshooting

Common issues, causes, and remedies are grouped by topic; item numbers stay unchanged for in-text references.

## Connection and local API

### 1. Cannot connect to Zotero

- Symptom: tool calls return the `ZOTERO_NOT_RUNNING` error.
- Cause: the Zotero desktop app is not running, or the local port is not listening.
- Fix: launch Zotero, then open Settings → Advanced and check "Allow other applications on this computer to communicate with Zotero".

### 2. Local API request refused (403)

- Symptom: tool calls return the `ZOTERO_API_DISABLED` error.
- Cause: Zotero is running, but local API communication is off.
- Fix: open Zotero Settings → Advanced and check "Allow other applications on this computer to communicate with Zotero".

### 3. Incompatible API version

- Symptom: tool calls return the `ZOTERO_API_VERSION` error.
- Cause: the Zotero local API version differs from the version the plugin supports.
- Fix: use the version number in the error message. If Zotero is too old, upgrade Zotero; if Zotero's local API moved ahead, update the dsh-zotero plugin.

### 11. Server ID or ref mismatch

- Symptom: a tool call returns the `ZOTERO_SERVER_MISMATCH` error.
- Cause: the ref comes from another Zotero instance (for example after a database path change or a sync to a new machine).
- Fix: run the search again to get fresh refs for the current instance, and do not reuse old refs across instances.

## Installation, configuration, and diagnostics

### 8. Installation says nothing installable

- Symptom: `dsh plugin --profile <profile> add` fails with `nothing installable: the plugin(s) need a build step`.
- Cause: installing from a GitHub source branch builds locally, and pnpm blocks dependency builds by default.
- Fix:
  - Recommended: install through the npm package name or a GitHub `#stable` / `#release` prebuilt branch.
  - To build from source: set `allowBuilds.dsh-zotero: true` in the current profile's `pnpm-workspace.yaml`, then retry.

### 12. Configuration file changes do not take effect

- Symptom: plugin behavior does not change after the configuration is edited.
- Cause: the wrong file or wrong place. User-level configuration lives under `config` on the matching entry (`zotero` / `library` / `scholarly` / `enrichment` / `reader`) in the current profile's `cordis.patch.yml`; the YAML key nesting may also be wrong, or the entry may be overridden by a home patch or command-line overlay.
- Fix: open the **dsh-zotero** configuration area in the plugin manager and save once (the write lands in the current profile's `cordis.patch.yml`), then hit refresh on the service status card at the bottom of the detail page to verify the state; make sure the file you edited belongs to the profile used for this launch.

### 18. How to collect diagnostics

When the error message alone is not enough to track an issue down (a feature fails silently, a card or tab renders wrongly, a result comes back odd), export a diagnostic log as follows:

1. Open the **dsh-zotero** detail page in the plugin manager, turn on "Diagnostic mode" in the "General → Diagnostics" group of the configuration area, and save.
2. Once it is on, a "Diagnostics log" card appears in the "Service status" section at the bottom of the detail page; reproduce the issue once, then click "Copy diagnostics" in that card and attach the content to your report.
3. The exported bundle contains the plugin version, the running Zotero endpoint and version, the debug toggle state, and log entries in reverse chronological order (frontend component render failures are also summarized there).

Note: diagnostic records stay in the current process memory and are cleared when the host restarts. If you need to keep them, copy the bundle before restarting the host.

### 27. Installing from the main source branch fails with ERR_PNPM_IGNORED_BUILDS

- Symptom: `dsh plugin --profile <profile> add github:Vncntvx/dsh-zotero` (without `#stable` or `#release`) fails with `[ERR_PNPM_IGNORED_BUILDS] Ignored build scripts: dsh-zotero@…` and exit code 1; the package links, but the command reports failure.
- Cause: the source branch carries no prebuilt `lib/`, so the plugin's own `prepare` script builds it during installation, and from pnpm 11 on a dependency build script with no explicit decision fails the whole install. The npm package, the `#stable` / `#release` branches, and a local tarball ship prebuilt artifacts and install without this error. The semantic-ranking WASM runtime also ships inside the package and needs no approval.
- Fix: approve that one script in the current profile's `pnpm-workspace.yaml`, then re-run the same `add`:

  ```yaml
  allowBuilds:
    dsh-zotero: true
  ```

  This authorizes the package to run its own build script at install time; do it only for a source you trust, and pin the source link to a commit. The desktop client can also use "Allow these scripts and retry" on the failed install page. Do not work around it by disabling pnpm's build-script policy.

## Components and feature switches

### 4. Scholarly tools do not appear

- Symptom: the model cannot see the seven scholarly tools such as `scholarly_search`, or the "Scholarly" tab of the settings page shows only a pointer and no field.
- Cause: the `dsh-zotero/scholarly` component is not mounted. The component ships with the package and is off by default; the row under "Included components" is its only switch, and enabling it registers the service, transport, and tools.
- Fix: turn on the `dsh-zotero/scholarly` row under "Included components" in the plugin manager; the tools and the settings page take effect without a restart. The authorization boundary for external retrieval is in [Product model](product-model.en.md).

### 5. Zotero tools missing from the current session after installation

- Symptom: the agent cannot recognize or call the Zotero tools.
- Cause: the current session was created before the plugin loaded.
- Fix: start a new conversation to pick up the newly installed tools.

### 23. Legacy key fields prevent mounting or emit a scholarly warning

- Symptom: the `dsh-zotero/scholarly` component fails to load with an error naming `s2Key` / `ncbiKey` / `openalexKey` and the migration steps; or the component mounts and emits one `scholarly.config.legacy-credential-fields` diagnostic warning.
- Cause: an older configuration stored API keys as literal values in `scholarly.config`; the current schema removes those three fields. Empty, whitespace-only, and `undefined` values are ignored on mount. A non-empty string no longer takes effect: the component mounts and warns once (field names only, no values). A non-string value refuses the mount.
- Fix: open the current profile's `cordis.patch.yml`, remove `s2Key` / `ncbiKey` / `openalexKey` from the `scholarly` entry's `config`, re-enter each key in the matching password control under "Scholarly Search" (saving writes the suggested reference `S2_API_KEY` / `NCBI_API_KEY` / `OPENALEX_API_KEY` into the configuration and the value into the host credentials store), and rotate the old key: it was stored as plaintext. Restart the profile and retry.

### 24. Scholarly calls fail with `ZOTERO_SCHOLARLY_CREDENTIAL_UNRESOLVED` / `ZOTERO_SCHOLARLY_CREDENTIALS_UNAVAILABLE`

- Symptom: a `scholarly_*` tool call fails with one of these codes.
- Cause: `UNRESOLVED` means the configured reference name is not a valid environment-variable name, or the credentials store holds no value for it; `UNAVAILABLE` means a reference is configured but no credentials service is mounted. Both cases fail closed.
- Fix: check the reference spelling and grammar in the profile configuration for Scholarly Search (a letter or underscore first, then letters, digits, or underscores); confirm the reference has a value in the host credentials store (saved through the settings password controls, or supplied by the credentials manager/environment layer); for anonymous access, clear the reference in the configuration and remove the key; for `UNAVAILABLE`, mount a credentials provider (for example `@deepseek-ai/dsh-credentials-local`).

### 26. Document enrichment component error codes

- Symptom: an explicit parse or a semantic read returns a `ZOTERO_ENRICHMENT_*` code.
- Cause and fix:
  - `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE`: semantic search is on but the selected model is missing or corrupted, the packaged runtime files are missing, or inference failed. The read returns an error. Download, repair, or verify the model; reinstall the plugin when runtime files are missing; or turn semantic search off to use the complete BM25 ranker.
  - `ZOTERO_ENRICHMENT_CREDENTIAL_UNRESOLVED`: the configured MinerU token credential reference cannot be resolved in `pro` precise mode; the read returns an error. Check the reference name and its value in the host credentials store.
  - `ZOTERO_ENRICHMENT_JOBS_UNAVAILABLE`: explicit parsing needs session-owned `ctx.jobs` and a live session controller, which are missing; submit from a usable session and host environment.
  - `ZOTERO_ENRICHMENT_OPERATION_CONFLICT`: an operation id was replayed with a different target or settings snapshot, or its parse generation was superseded by a newer submission; resubmit with a fresh operation id, reading the current generation first when upgrading.
  - `ZOTERO_ENRICHMENT_TASK_FAILED` / `ZOTERO_ENRICHMENT_ARCHIVE_INVALID` / `ZOTERO_ENRICHMENT_UNSUPPORTED_INPUT` / `ZOTERO_ENRICHMENT_OUTPUT_INVALID` / `ZOTERO_ENRICHMENT_MODEL_DOWNLOAD_FAILED`: respectively a MinerU task failure, an archive validation failure, input over the API limit or not a PDF, an output-directory validation failure, and a model download that failed on every mirror. A failed parse returns an error.
- The full error-code list is in the [tool reference · error codes](tools.en.md#error-codes); upload network and authorization boundaries are in the [product model](product-model.en.md).

### 28. Scholarly retrieval fails behind a local fake-IP proxy

- Symptom: every source in `scholarly_search` / `scholarly_get` reports `fetch failed`, or the message names a host resolved to `198.18.x.x`; a MinerU parse in the literature panel fails at submission; a browser or a plain `fetch` reaches the same site normally.
- Cause: with Clash/mihomo TUN in fake-IP mode, the local resolver turns domains into `198.18.0.0/15` placeholders. The plugin accepts that placeholder for allowlisted index hosts, HTTPS open-access PDFs, and HTTPS MinerU targets, with the peer identity bound by the reviewed hostname and the TLS certificate; plain-HTTP PDFs, literature-panel URL PDF reading, and model downloads still require a real public address. A failed parse carries its reason in the dialog, the receipt, and the persisted record (addresses and credentials reduced, length bounded).
- Fix (only when you want the allowlisted index hosts to use real public addresses again): exclude those hosts from fake-IP in Clash Verge's Merge/override config. `SCHOLARLY_HOSTS` in `src/scholarly/transport/hosts.ts` is the single source of the reviewed names; the suffix form for one of them is:

  ```yaml
  dns:
    fake-ip-filter:
      - '+.publisher.example'
  ```

  Add one `+.` entry per reviewed index host from that table. A publisher host, `mineru.net`, or a model-download seed host is not in that table: those are HTTPS targets that already accept the placeholder, or strict paths that need their own real public address. URL PDF reading and model downloads never use the placeholder, so a `fake-ip-filter` for an index host does not change them; to reach a publisher over plain HTTP, or to read a URL PDF, give that target a real public address (or switch the proxy to `redir-host`).

- Self-check: `node -e 'require("node:dns").lookup("api.openalex.org",{all:true},(e,a)=>console.log(e||a))'`; a real public address such as `104.20.x.x` means it took effect.
- Boundary: do not relax the plugin's address judgment to make this pass; `redir-host` also works but loses fake-IP's routing and leak-protection benefits.

## Reading, search, and export

### 6. Search finds items but retrieve returns no full-text passages

- Symptom: `zotero_retrieve` returns an empty passage list, or `sourcesSkipped` includes `"fulltext"`.
- Cause: the target PDF has no full-text index in Zotero yet.
- Fix: right-click the attachment in the Zotero client and choose "Rebuild Index"; or use `zotero_get(ref="zotero://user/0/item/ABCD1234", locations="best")` to get the local file path and read it directly.

### 7. PDF reading and locating an item in Zotero

- Native reading: clicking "Read PDF" in the literature panel, the literature trail, or a tool card opens a local attachment in the reader bar of the DeepSeek Harness right sidebar, with no jump to an external application; desktop and Web behave the same. The literature panel's reader bar anchors to the session that owns the panel, so with several sessions open it opens in the current one.
- URL attachments: when the attachment itself is an external URL rather than a local PDF file, "Read PDF" opens that address in a new browser tab.
- Open refused: when the host refuses to open the reader bar or a new tab, the action row shows an inline hint in place.
- Quick locating: to view the item in the local Zotero client, click "Copy title" and paste it into Zotero quick search (`Cmd+F` or `Ctrl+F`); or click "Copy Zotero link" and paste the canonical deep link (personal and group libraries supported) into an external note or the address bar.
- **Reader write refused**: with `userWriteEnabled` on, direct owner Remote writes from Reader run without an active conversation turn or Agent session approval. Agent-initiated writes still require `writeEnabled`, an active session, any required preflight, session approval and plan review; an Agent write from an idle session is refused. The draft stays in the tab, and you can also make the change in Zotero's own editor.

### 10. A single export exceeds the 50-item limit

- Symptom: a tool call returns the `ZOTERO_INVALID_ARGUMENT` error and says the ref count is over the limit.
- Cause: the six formats other than `citation` (`bibliography`, BibTeX, BibLaTeX, RIS, CSL JSON, and CSV) export at most 50 items per call, bounded by Zotero's `itemKey` request cap.
- Fix: call `zotero_export` in batches of at most 50 items; or switch to `citation`, which batches automatically in groups of 50, though the config-file field `maxExportRefs` must be raised above 50 first.

### 13. Tool cards do not expand in the conversation

- Symptom: the model calls tools, but the message stream shows only a summary bar (for example "Called tools · 2.1s").
- Cause: "Work details" in the DSH general settings defaults to standard mode, which folds process cards after execution.
- Fix: click the process summary bar above the message to expand the cards in place; to keep them expanded by default, open Settings → General → Work details and choose **Verbose** (`verbose`).

### 21. Citation copy fails

- Symptom: copying a format from the "Export citation" menu in the literature panel item inspector fails. The action row shows `Copy failed: <reason>`; during the request, the button shows "Formatting…" and no text reaches the clipboard.
- Cause: the `zotero/export` endpoint request failed (local API unreachable, timeout, export content over a limit, unsupported ref or format), or the browser refused the clipboard write (insecure context, no clipboard permission).
- Fix: confirm the Zotero connection is fine (see items 1 and 2), then click that format once more; a single-item copy is not affected by `maxExportRefs`, so if the error points at oversized export content, check `maxExportChars` and `maxExportRefs` in the profile configuration; when the clipboard is unavailable, copy the text from "Copy Zotero link" or "Read PDF" instead. If the failure persists, copy diagnostics as in item 18.

### 22. Literature trail is empty

- Symptom: the literature trail tab is there, but the "Literature" view says "No Zotero papers in this session yet."
- Cause: the session has not called any read tool yet (search, browse, detail, child objects, passages, attachment location, export); or the session was created before the plugin loaded, so the agent has no Zotero tools; or the session only wrote and did external scholarly retrieval. The literature trail records read tools and exports; writes are recorded by approval cards, and external papers appear once saved into the library.
- Fix: first ask the agent in the conversation to search or read the library (for example `zotero_search`, `zotero_get`); confirm the session was created after the plugin loaded and retry; confirm the core `webEnabled` is on. Scholarly results appear in the trail only after they are saved into the Zotero library; the trail reflects agent tool calls.

## Writes and approval

### 14. A write is refused with `ZOTERO_INVALID_ARGUMENT`

- Symptom: a write tool returns `ZOTERO_INVALID_ARGUMENT` right away, with messages such as `Unknown itemType "…"`, `A new item needs at least a title or a URL`, `add and remove must carry at least one entry between them`, or `tags must carry at least one item`.
- Cause: these checks run in the tool layer before any network request, so no plan card appears and Zotero receives no write.
- Fix: correct the arguments as the message says: use an `itemType` from the closed set (`webpage` / `journalArticle` / `book` / `conferencePaper` / `report` / `thesis` / `document` / `preprint`); keep list arguments non-empty; write only updatable fields in `set`.
- A second class of `ZOTERO_INVALID_ARGUMENT` can be decided only after a read, so it arrives after approval and those reads: `A collection named "…" already exists at that level`, `Field "…" is not valid for item type "…"`. Neither issues a write request, but the plan card has already appeared.

### 15. Delete plan card counts show unknown

- Symptom: in the `zotero_delete_collection` or `zotero_delete_library_tags` plan card, item, subcollection, or tag counts show `unknown`.
- Cause: the preview reads before a delete are best-effort, and a failed read does not block the plan; the delete itself still carries the library version of its preceding read.
- Fix: confirm the connection on the detail page's service status card first, then decline the plan card and run again to get exact counts.

### 16. A write returns ZOTERO_WRITE_CONFLICT (412)

- Symptom: the write submission is refused with `ZOTERO_WRITE_CONFLICT`.
- Cause: the object changed between the read and the commit, so the version precondition failed. This is the expected safety behavior.
- Fix: run the tool once more; the re-run reads the version again and redoes the merge.

### 17. The result is committed-unverified (write submitted but unverified)

- Symptom: a write tool returns `committed-unverified`, and the card shows a warning state.
- Cause: Zotero accepted the write, but the response cannot prove the final state (the commit is unknown or the saved state is unverified).
- Fix: do not retry; check by key/ref in Zotero whether the object was created or changed.

### 25. Revoke a saved write grant

- Action: open the dsh-zotero detail page in the plugin manager → "General" tab → "Writing" group → "Revoke saved write grant", acknowledge, and confirm.
- Effect: deletes the Zotero write key stored in the host credentials manager and clears the in-process grant. The next write opens Zotero's authorization dialog again.
- Boundary: only this plugin's record is removed; an Always-Allow key already issued by Zotero stays valid until you discard it in Zotero's own local authorization list.

### 29. Zotero writes are rejected before plan review in a Full access session

- Symptom: `writeEnabled` is on and the write tools are registered, but a call is declined without showing a plan-review card.
- Cause: `writeEnabled` registers Agent write tools, but the session approval policy controls whether a call reaches plan review. The Full access preset uses an unrestricted sandbox and sets `never` as its approval policy, so it rejects writes before showing a plan card. A `session-approval` stage means the session gate stopped the write, either because of policy or a user refusal. A `plan-review` stage means the plan was not approved. DSH returns `rejected` for both, so use `stage` to identify the gate.
- Fix: update the `permission` row in the current profile's `cordis.patch.yml`. The patch replaces that row's entire `config`, so preserve its existing presets and add a `zotero-full-access` preset whose `sandbox` matches the existing Full access preset and whose `approval` is `ask`. For example (replace the placeholder with the Full access preset's sandbox value and keep the other presets):

  ```yaml
  - id: permission
    name: '@deepseek-ai/dsh-permission-presets'
    config:
      presets:
        # keep the existing presets, including the Full access preset
        zotero-full-access:
          sandbox: '<Full access preset sandbox value>'
          approval: ask
  ```

  After saving, select `zotero-full-access` in the current session's Permissions options, or run `/permission zotero-full-access` from an entry point that supports permission commands, then retry the write. To make it the default for new sessions, select it in the Default session permission row under General settings. `approval: ask` retains Full access file permissions and enables session approval followed by Zotero plan review.

## Literature panel and trail

### 9. Literature trail does not appear

- Symptom: no "Literature trail" tab at the top of the conversation.
- Cause: the core `webEnabled` setting ("General → Literature trail → Show literature trail") is off; or the core `dsh-zotero` component row is not enabled and the plugin failed to load (a browser-half assembly failure ends in an entry rejection, and the harness marks the plugin as failed to load).
- Fix:
  1. In the plugin manager, confirm the `dsh-zotero` row is enabled and the detail page shows no load failure;
  2. On the **dsh-zotero** detail page, open "General → Literature trail" in the configuration area and confirm "Show literature trail" is on and saved; the toggle takes effect at once after saving, with no page refresh;
  3. The literature trail and the literature panel do not share one gate chain: the trail follows only the core component and `webEnabled`, while the panel needs two gates at once (`dsh-zotero/library` component row + `rightSidebarEnabled`), see item 19.

### 19. Literature panel does not appear

- Symptom: the right sidebar has no "Literature panel" tab or quick entry; the "Library" tab of the settings page shows only a pointer to "Included components".
- Cause: the literature panel needs two gates at once: the `dsh-zotero/library` component row is composed; the component's own `rightSidebarEnabled` ("Literature panel → Sidebar Display → Show in right sidebar") is on. Both gates must hold to register the panel surface and allow `zotero/browse|collectionPath|search|item|childPage|export` requests.
- Fix:
  1. Under "Included components" in the plugin manager, confirm the `dsh-zotero/library` row is enabled and reload the plugin;
  2. Open the "Library" tab of the settings page or the "Configure" button on the `dsh-zotero#library` row, confirm "Show in right sidebar" is on and saved; the toggle takes effect at once after saving;
  3. If both gates hold and the panel still does not appear, copy diagnostics as in item 18 and check whether the plugin failed to load.

### 20. Literature panel is offline

- Symptom: the status lamp at the top of the panel shows "Offline", everything below the toolbar is replaced by the offline note, and browse, search, and detail requests pause.
- Cause: local Zotero is not running, the local API is not enabled, `baseUrl` points at the wrong local port, or the current Zotero instance does not match the source the panel refers to (Server ID mismatch).
- Fix: launch Zotero and check "Allow other applications on this computer to communicate with Zotero" in Settings → Advanced; confirm `baseUrl` in the "Connection" group on the General tab of the configuration area matches the current instance; click "Refresh" in the panel to probe again, and the list and detail reload once the connection is back. The status lamp and the diagnosis text in the offline note tell "not running" apart from "local API disabled".

### 30. The panel does not refresh after a direct edit in the Zotero client

- Symptom: after adding a note, editing an item, or changing a collection in the Zotero client, an open literature panel still shows the old list or detail.
- Cause: the panel's change stream covers only writes this plugin submits (conversation write tools, panel writes, and Reader writes). Direct edits in the Zotero client have no push channel, so the panel cannot observe them.
- Fix: retry the current list or select the item again to reread it; when child paging shows `libraryErrorStale`, choose retry to reread the parent and load its children.
