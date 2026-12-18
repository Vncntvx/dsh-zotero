<p align="right"><a href="configuration.md"><b>中文</b></a></p>

# Configuration Reference

dsh-zotero organizes configuration into five settings namespaces. Each namespace gets its defaults from an independent Schemastery schema and is validated when loaded and saved; an invalid value blocks plugin loading or that namespace's configuration write.

- Core `zotero` namespace: `src/config.ts`, 42 fields, runtime validation by `resolveConfig`;
- Literature panel `library` namespace: `src/library/config.ts`, 14 fields;
- Scholarly search `scholarly` namespace: `src/scholarly/config.ts`, 9 fields;
- Document parsing `enrichment` namespace: `src/enrichment/config.ts`, 10 fields.
- Document Reader `reader` namespace: `src/reader/config.ts`, 12 fields.

The five groups total 87 fields. Every field is declared `volatile`, and a configuration write lands under `config` on the matching entry (`zotero` / `library` / `scholarly` / `enrichment` / `reader`) in the current profile's `cordis.patch.yml`.

The settings page directly renders 55 schema fields and 5 write-only secret controls, 60 visible field controls in total; the research skill selector renders 20 individual checkboxes. The other 32 schema fields are not shown as regular settings controls: 30 are configuration-file-only, and 2 internal credential references are used by write-only secret controls (see "Settings-page visibility" below).

## Settings tabs and visible controls

The configuration area of the plugin detail page is a 5-tab form, split by component, that edits all five namespaces at once. Tabs and visible controls line up as follows; visible controls include schema fields and the 5 write-only secret controls, while config-file-only fields are marked in the last column of each field table.

| Tab              | Settings namespace  | Visible controls | Groups and fields                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------- | ------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| General          | `zotero`            | 17               | Literature trail: `webEnabled`; Research workflows: `researchEnabled`, `researchSkills`; Writing: `userWriteEnabled`, `writeEnabled`, `writePersistKey`; Connection: `baseUrl`, `timeoutMs`; Search & browsing: `maxSearchResults`, `maxBrowseResults`; Passages & full-text reading: `maxEvidenceChars`, `maxEvidencePassages`, `maxFulltextChars`; Background tasks: `enableRunInBackground`, `promoteOnTimeout`; Diagnostics: `debug` |
| Library          | `library`, `zotero` | 16               | 13 panel preferences for display, details, browsing, PDF reading, citations and conversation, and journal metrics; one EasyScholar secret control; citation defaults: `defaultStyle`, `defaultLocale`                                                                                                                                                                                                                                    |
| Scholarly        | `scholarly`         | 8                | Identity and keys: `email` and 3 write-only secret controls; Search & full-text quotas: `maxResults`, `maxContentChars`; Scholarly background tasks: `enableRunInBackground`, `promoteOnTimeout`                                                                                                                                                                                                                                         |
| Enrichment       | `enrichment`        | 7                | Mode and output: `mode`, `ocrLanguage`, MinerU Token secret control, `outputDir`; Semantic ranking: `enableSemanticSearch`, `semanticModel`, `semanticDownloadSource`                                                                                                                                                                                                                                                                    |
| Document reading | `reader`            | 12               | Reading history: `historyLimit`, `persistReadingState`; Document view: `defaultFitMode`, `defaultPanel`; Annotations & captures: `annotationColor`, `captureWatermark`, `captureScale`; Selection translation: `defaultTranslationTarget`, `translationEngine`, `translationProvider`, `translationModel`, `translationConcurrency`                                                                                                      |

The visible controls total 60 (55 schema fields + 5 write-only secret controls). The Document reading tab stays visible. When the Reader namespace is served it renders every control under four groups (reading history, document view, annotations & captures, selection translation), and the tab reports when the component is unavailable. The Library tab keeps the sidebar panel title and Composer button name "Literature panel", and citation defaults live in that tab.

### Settings-page visibility

- The last column of each field table marks each field `Visible`, `Config file only`, or `Internal`. Config-file-only fields stay in the schema and controller state; the form submits modified fields only.
- `provider` only needs changing when an embedder registers another provider; the built-in value is `local`.
- Some hidden fields carry hard constraints: `writeListMaxItems` is 1–50; `fulltextWindowChars` above 64,000 is rejected; `maxExportRefs` is bounded by Zotero's 50 item-key batch limit, and non-citation formats above 50 are rejected outright.
- `maxBrowseResults` is under "General → Search & browsing".
- The "Internal" `mineruTokenRef` is used implicitly by the Document Enrichment MinerU Token secret control.

`webEnabled` sits under "General → Literature trail", and the toggle is named "Show literature trail"; it decides whether the literature trail tab appears at the top of the conversation. The literature panel also needs the `dsh-zotero/library` component row to be composed and this component's `rightSidebarEnabled` to be on, as described below in "Literature panel component configuration".

## Core fields (`zotero`, 42)

| Field                      | Default                      | Description                                                                                                                                                                                                                                | Settings page     |
| -------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| `baseUrl`                  | `http://127.0.0.1:23119/api` | Zotero Local API address; must be loopback HTTP with a `/api` path prefix (`localhost` resolves to `127.0.0.1` at runtime)                                                                                                                 | Visible           |
| `provider`                 | `local`                      | Selected provider identifier                                                                                                                                                                                                               | Config file only  |
| `timeoutMs`                | `5000`                       | Timeout for a single HTTP request (ms)                                                                                                                                                                                                     | Visible           |
| `maxInFlightRequests`      | `8`                          | Cap on concurrent in-flight requests to the Local API                                                                                                                                                                                      | Config file only  |
| `maxSearchResults`         | `20`                         | Cap on items returned by `zotero_search`; also clamps the literature panel's search page size (the response carries the effective `limit`)                                                                                                 | Visible           |
| `maxNoteScanRecords`       | `200`                        | Cap on note records scanned when searching note content                                                                                                                                                                                    | Config file only  |
| `searchConcurrency`        | `4`                          | Concurrency for parent attribution queries in `zotero_search`                                                                                                                                                                              | Config file only  |
| `maxEvidenceChars`         | `6000`                       | Total character budget for retrieved passages                                                                                                                                                                                              | Visible           |
| `maxEvidencePassages`      | `4`                          | Cap on the number of retrieved passages                                                                                                                                                                                                    | Visible           |
| `maxNoteChars`             | `2000`                       | Panel childPage preview budget; full tool bodies are unchanged                                                                                                                                                                             | Config file only  |
| `maxNoteRecords`           | `50`                         | Maximum notes per explicit page; full reads are uncapped                                                                                                                                                                                   | Config file only  |
| `maxAnnotationRecords`     | `100`                        | Maximum annotations per explicit page; full reads are uncapped                                                                                                                                                                             | Config file only  |
| `maxAttachmentRecords`     | `50`                         | Maximum attachments per explicit page; full reads are uncapped                                                                                                                                                                             | Config file only  |
| `fulltextChunkWords`       | `200`                        | Words per full-text chunk that enters the ranking                                                                                                                                                                                          | Config file only  |
| `maxFulltextChars`         | `250000`                     | Maximum full-text characters `zotero_retrieve` accepts: the ranking budget in evidence mode (split across attachments), the whole-document bound in fulltext mode                                                                          | Visible           |
| `fulltextWindowChars`      | `12000`                      | Characters per fulltext window; defaults fit inline, while larger windows or lower inline budgets can select complete file delivery                                                                                                        | Config file only  |
| `retrieveAttachmentCap`    | `16`                         | Cap on attachments that join full-text ranking in one `zotero_retrieve` call                                                                                                                                                               | Config file only  |
| `graphConcurrency`         | `4`                          | Concurrency for attachment reads in `zotero_retrieve`                                                                                                                                                                                      | Config file only  |
| `maxInlineResultTokens`    | `4000`                       | Official Harness token estimate limit for both canonical and rendered inline results; positive safe integer.                                                                                                                               | Config file only  |
| `maxInlineResultBytes`     | `65536`                      | Independent serialized inline byte limit; exceeding either budget requires durable file delivery.                                                                                                                                          | Config file only  |
| `maxResponseBytes`         | `16777216`                   | Streaming byte cap for a single API response (16 MiB)                                                                                                                                                                                      | Config file only  |
| `maxExportChars`           | `1000000`                    | Hard character cap on export output (1,000,000 characters)                                                                                                                                                                                 | Config file only  |
| `maxExportRefs`            | `50`                         | Ref cap for a single `zotero_export` call; the literature panel's `zotero/export` endpoint shares this cap                                                                                                                                 | Config file only  |
| `maxBrowseResults`         | `50`                         | Cap on items returned by a single `zotero_browse` call; also clamps the literature panel's browse page size (collection tree / tags / saved searches, the response carries the effective `limit`)                                          | Visible           |
| `maxChangesResults`        | `50`                         | Cap on model-visible rows per resource kind in `zotero_changes`; lists are truncated while `totals` retains the true counts                                                                                                                | Config file only  |
| `scopeListingTtlMs`        | `30000`                      | How long a collection or search scope listing is trusted before it is read again (ms)                                                                                                                                                      | Config file only  |
| `defaultStyle`             | `apa`                        | CSL citation style (must be built into Zotero); used by `citation` and `bibliography`, shared by tool exports and literature panel citation copying                                                                                        | Visible (Library) |
| `defaultLocale`            | `en-US`                      | CSL citation locale; used by `citation` and `bibliography`, shared by tool exports and literature panel citation copying                                                                                                                   | Visible (Library) |
| `writeEnabled`             | `false`                      | Whether to register and enable personal library write tools                                                                                                                                                                                | Visible           |
| `userWriteEnabled`         | `false`                      | Whether the host owner can save changes directly from the literature panel and Reader through owner Remote, without an active conversation or Agent-session approval                                                                       | Visible           |
| `writePersistKey`          | `true`                       | Whether Always-Allow write keys are stored in the host credentials manager; a stored grant can be revoked from the settings page's Writing group                                                                                           | Visible           |
| `writeFieldMaxChars`       | `16384`                      | Character cap for other write fields; requests also have a 1 MiB body cap                                                                                                                                                                  | Config file only  |
| `writeNoteMaxChars`        | `65536`                      | Character cap for one research note body                                                                                                                                                                                                   | Config file only  |
| `writeListMaxItems`        | `50`                         | Item cap (1–50) for list-shaped write arguments: `add`/`remove` on `update_item_tags`/`update_item_collections`, `tags` on `delete_library_tags`, and `collections`/`tags`/`sourceRefs` on `create_note`                                   | Config file only  |
| `writeAuthorizeDeadlineMs` | `120000`                     | Time limit for waiting on the Zotero authorization dialog during a write (ms)                                                                                                                                                              | Config file only  |
| `webEnabled`               | `true`                       | Whether to show the literature trail tab at the top of the conversation                                                                                                                                                                    | Visible           |
| `researchEnabled`          | `true`                       | Whether core research Skills are exposed to the agent; disabled Skills are withdrawn                                                                                                                                                       | Visible           |
| `researchSkills`           | 20 core Skill IDs            | Selectable core SOPs and composite workflows; workflow stage dependencies are included automatically, while Scholarly SOPs are registered separately by the Scholarly component and are not part of this field                             | Visible           |
| `enableRunInBackground`    | `true`                       | `zotero_export` and `zotero_changes` check the setting and the `jobs` service when `run_in_background: true` is requested.                                                                                                                 | Visible           |
| `promoteOnTimeout`         | `true`                       | Whether a foreground export or changes sync that times out is promoted to a background job                                                                                                                                                 | Visible           |
| `foregroundWaitMs`         | `4000`                       | Foreground wait limit (ms), after which the operation is promoted to a background Job                                                                                                                                                      | Config file only  |
| `debug`                    | `false`                      | Whether diagnostic mode is on; when on, it shows the diagnostics panel at the bottom of the plugin detail page and records request paths and tool-call details; logs stay in process memory only and are never written to disk or sent out | Visible           |

Note: `foregroundWaitMs` controls how long a foreground task waits before it is promoted to a background Job; `timeoutMs` controls the timeout of one Zotero HTTP request. The two are independent.

## Validation rules

`writeNoteMaxChars` constrains both the note creation and note update tools. Before approval, the original Markdown is checked by JavaScript string length; writes that exceed the limit are rejected.
`writeFieldMaxChars` constrains other write fields. Each write is checked before approval against the field and 1 MiB request-body limits; exceeding either limit rejects the write.

`resolveConfig` runs the following validation when the core component loads:

- `baseUrl` must be a string, must use the `http:` scheme (the Zotero Local API does not support HTTPS), and must carry no credentials, query string, or URL fragment;
- the `baseUrl` host must be a loopback address (`127.0.0.1`, `localhost`, `::1`, `[::1]`); `localhost` resolves to `127.0.0.1` at runtime;
- the `baseUrl` path must be `/api` or start with `/api/`;
- `timeoutMs` must be a positive finite number;
- every other numeric field (concurrency, the various caps, `scopeListingTtlMs`, `foregroundWaitMs`, `writeNoteMaxChars`, `writeFieldMaxChars`, `writeListMaxItems`, `writeAuthorizeDeadlineMs`) must be a positive integer;
- `writeEnabled`, `userWriteEnabled`, `writePersistKey`, `webEnabled`, `researchEnabled`, `enableRunInBackground`, `promoteOnTimeout`, and `debug` must be booleans; `researchSkills` must be a duplicate-free string array of known core Skill IDs;
- `provider`, `defaultStyle`, and `defaultLocale` must be non-empty strings.

The 14 literature panel fields are validated at mount and on every commit against the booleans, enums and unique section list below. The scholarly schema is validated by its component: `maxResults` must be an integer from 1 to 100; `maxContentChars` must be an integer from 1,000 to 50,000; `enableRunInBackground` and `promoteOnTimeout` must be booleans; `foregroundWaitMs` must be an integer from 1 to 240,000; the credential-reference fields must be strings, where an empty value disables that key and a non-empty value is resolved by `src/scholarly/credentials.ts` as an environment-variable name before every tool call.

## Configuration priority

```text
Schema defaults → Composition entry config → the current profile's Cordis patch layer
```

All five namespaces follow the same order. The override layer (`config` on the matching entry in the current profile's `cordis.patch.yml`) outranks schema defaults and entry config; a home patch or command-line overlay outranks it, and a form write that they would override is refused.

## Plugin configuration page

Open the **dsh-zotero** detail page in the plugin manager; its configuration area carries the full 5-tab form (through the harness's official `SettingsForm` and `SettingsFormModel`; each tab has one save control, and the Literature panel tab composes panel preferences and the CSL defaults into that single save) and edits the `zotero`, `library`, `scholarly`, `enrichment`, and `reader` namespaces in one place:

- Edits are written to the `config` override on the matching entry in the current profile's `cordis.patch.yml`;
- Saves take effect at once: transport configuration and write-gate changes rebuild the matching components inside the service instance, and pure limit fields are read live by the provider;
- Invalid configuration is refused before the write, and the configuration page keeps the valid draft;
- Fields explicitly set by the override layer show a marker and can be reset;
- Form writes are revision-fenced (a stale draft is refused); a write that a home patch or command-line overlay would override does not land either.

The same form state has two more entry points, and the three relate as follows:

1. Unified settings page tabs: the 5-tab form in the plugin detail page's configuration area;
2. Component row configuration: the "Configure" button on the `dsh-zotero#library`, `dsh-zotero#scholarly`, `dsh-zotero#enrichment`, and `dsh-zotero#reader` rows under "Included components", each editing its own namespace;
3. Configuration file: edit `config` on the matching entry in the current profile's `cordis.patch.yml` directly.

The first two are two views of one `ConfigForm` state, synced live over both channels; the third is the configuration override layer, which a form write takes as its highest priority. While a component row is not composed, the matching tab of the settings page shows only a disabled pointer to "Included components" and renders no field, and the component row configuration entry is not registered either.

## Hot reload behavior

- When transport configuration or a write gate changes, the HTTP client, local provider, and write tool set are rebuilt on the same `ZoteroService` instance;
- Limit configuration changes are read by the provider on the next call and take effect immediately;
- The `webEnabled` toggle shows or hides the literature trail tab immediately after saving;
- Saving `researchEnabled` or `researchSkills` immediately updates the registered core research Skills;
- The `rightSidebarEnabled` toggle shows or hides the right-sidebar literature panel immediately after saving;
- The `debug` toggle takes effect immediately after saving and controls the diagnostics panel at the bottom of the detail page and diagnostic log retention, with no component reinitialization;
- Every other configuration update applies on the next tool call.

## Environments without a settings service

In a headless environment with no settings service, the plugin runs on the entry configuration passed at composition time.

## Research workflow configuration

Core research Skills can be enabled as a group in General → Research workflows, choosing from 20 core SOPs and composite workflows. Composite workflows automatically register their required stage SOPs; all are enabled by default. The four Scholarly SOPs are registered separately by the Scholarly component and are not part of this selection field; other workflows adapt their source options to mounted components. The `zotero_research` artifact tool remains available for existing research records. See [research skills and protocol budgets](skills.en.md).

---

## Scholarly component configuration (`dsh-zotero/scholarly`)

The component ships with the package and is off by default. Its only switch is the `dsh-zotero/scholarly` row under "Included components" in the plugin manager: enabling that row mounts the component, registers its 7 model tools, and permits external requests — index searches go only to the explicitly allowlisted external academic indexes, and the open-access PDF fulltext arm is the single exception (any public HTTP(S) host under the two-gate public-address check; the local proxy's fake-IP placeholders are accepted only for allowlisted index hosts and HTTPS fulltext targets, identified by the reviewed hostname and TLS, while plain-HTTP targets still require a validated public address). While the component is not mounted, its service, transport, and tools do not exist; the equivalent hand edit is `- id: scholarly` plus `disabled: false` in the current profile's `cordis.patch.yml`. Once enabled, the client shows the external-retrieval disclosure while this browser has not acknowledged it; the disclosure lifecycle is described under "Acknowledgements" below. The authorization boundary for external retrieval is in the "four boundaries" section of [Product model](product-model.en.md).

Component fields have three entry points: the "Scholarly" tab of the unified settings page, the "Configure" button on the `dsh-zotero#scholarly` row in the plugin list, or `config` on that row in the current profile's `cordis.patch.yml`. The first two are two views of one form state, synced live over both channels; the third is the configuration override layer. The settings page renders 8 visible controls only: the email, 3 write-only key fields, 2 quotas, and 2 background toggles; the three reference names and `foregroundWaitMs` are set through the configuration file only. A field change applies on the next tool call, with no profile restart:

| Field                   | Default | Description                                                                                                                                       | Settings page    |
| ----------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `email`                 | none    | Contact email, attached to Crossref, OpenAlex, and NCBI/Europe PMC request headers (joins the Polite Pool for a better rate-limit quota)          | Visible          |
| `s2ApiKeyEnv`           | `''`    | Credential reference for the Semantic Scholar API key (suggested `S2_API_KEY`); empty disables the key and its shared-pool rate-limit relief      | Config file only |
| `ncbiApiKeyEnv`         | `''`    | Credential reference for the NCBI / PubMed API key (suggested `NCBI_API_KEY`); empty disables the key that raises the per-second cap from 3 to 10 | Config file only |
| `openalexApiKeyEnv`     | `''`    | Credential reference for the OpenAlex API key (suggested `OPENALEX_API_KEY`); empty disables the key that raises the per-second cap to 100        | Config file only |
| `maxResults`            | `20`    | Maximum number of papers one search returns (1-100)                                                                                               | Visible          |
| `maxContentChars`       | `12000` | Character cap for chunked full-text reading (1,000-50,000)                                                                                        | Visible          |
| `enableRunInBackground` | `true`  | Whether `scholarly_read` / `scholarly_search` / `scholarly_verify` may run as an explicit background job                                          | Visible          |
| `promoteOnTimeout`      | `true`  | Whether a foreground wait that exceeds the timeout is promoted to a background job                                                                | Visible          |
| `foregroundWaitMs`      | `30000` | Foreground wait in milliseconds before promotion (1-240,000)                                                                                      | Config file only |

When the component is off, the "Scholarly" tab points to "Included components" and shows no fields. Enabling the component turns the tab into an editable form and registers its component-row configuration entry. Full texts are cached under `$DSH_HOME/cache/zotero-scholarly/`, with one JSON body per key. Memory and disk entries expire seven days after fetching; each write removes expired entries, then evicts the oldest entries to keep disk storage within 128 MiB and 256 records. The system manages this cache without a separate setting.

Where key values live: configuration stores credential reference names, and the settings page shows three password controls in their place. Saving a key writes the suggested reference (`S2_API_KEY` / `NCBI_API_KEY` / `OPENALEX_API_KEY`) into the configuration, then writes the value to the host credentials store (the credentials seam). A custom reference set in the configuration file is kept. If the configuration write succeeds but the credential write fails, tools fail closed, the form keeps the key draft, and saving again retries. To return to anonymous access or use a custom reference name, clear or rewrite the matching reference field in the profile's `cordis.patch.yml`. An unresolved reference fails the tool call.

Upgrading from an older build: the literal fields `s2Key` / `ncbiKey` / `openalexKey` were removed from the schema. Empty, whitespace-only, and `undefined` values are ignored on mount. A non-empty string no longer takes effect: the component still mounts and emits one `scholarly.config.legacy-credential-fields` diagnostic warning naming the fields without their values. A non-string value refuses the mount with an error naming the fields and migration steps. Remove these fields from the profile's `cordis.patch.yml`, re-enter each key in the matching password control (saving writes the suggested reference `S2_API_KEY` / `NCBI_API_KEY` / `OPENALEX_API_KEY`), and rotate the old key: the old value was stored as plaintext configuration.

---

## Literature panel component configuration (`dsh-zotero/library`)

The literature panel is an independent DSH bundle subcomponent. It ships with the package and is enabled in the default profile (`cordis.patch.yml` includes `- id: library` / `name: dsh-zotero/library`). It offers whole-library browsing, search, item inspection, and citation copying, shown as a right-sidebar tab beside the conversation.

Component fields have three entry points:

1. Unified settings page, "Library" tab: switch to "Library" in the 5-tab form of the plugin detail page;
2. Included components row configuration: click the "Configure" button on the `dsh-zotero#library` row under "Included components";
3. Configuration file: declare it under `config` on the matching entry in the current profile's `cordis.patch.yml`.

The first two are two views of one form state, synced live over both channels; the third is the configuration override layer. The settings tab is named "Library"; the sidebar panel title, the panel entry beside the conversation, and the Composer button keep the name "Literature panel".

| Field                       | Default                                                                                                                                       | Values and behavior                                                                                                                             | Settings page |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| `rightSidebarEnabled`       | `true`                                                                                                                                        | Show the panel and shortcuts independently of the literature trail                                                                              | Visible       |
| `listDensity`               | `comfortable`                                                                                                                                 | `comfortable` / `compact`; drives the tree pitch, list row height, and detail spacing together                                                  | Visible       |
| `titleLines`                | `2`                                                                                                                                           | `1` / `2`; hover reveals the complete title                                                                                                     | Visible       |
| `detailExpandedSections`    | `[abstract, attachments]`                                                                                                                     | Unique subset of `abstract`, `attachments`, `notes`, `annotations`; an empty array collapses all                                                | Visible       |
| `localPdfOpenTarget`        | `sidebar`                                                                                                                                     | `sidebar` / `float` / `zotero`                                                                                                                  | Visible       |
| `urlPdfOpenTarget`          | `sidebar`                                                                                                                                     | `sidebar` / `float`, after host validation and download                                                                                         | Visible       |
| `allowUrlPdfRead`           | `false`                                                                                                                                       | Independent external reading permission, acknowledged before enabling; does not require scholarly                                               | Visible       |
| `journalMetricsEnabled`     | `false`                                                                                                                                       | Look up journal metrics by journal name while browsing the panel; enabling requires acknowledgment                                              | Visible       |
| `easyScholarSecretKeyRef`   | `"EASYSCHOLAR_SECRET_KEY"`                                                                                                                    | Host credential reference for the EasyScholar secret control                                                                                    | Internal      |
| `journalMetricListOrder`    | `{"international":["jcr","sciif","sciUp"],"chineseCore":["cssci","cscd","pku","zhongguokejihexin"],"dualPriority":"international","limit":3}` | Ordered candidates for international and Chinese core indexes, a dual-coverage preference, and a display limit                                  | Visible       |
| `journalMetricDetailFields` | `["sci", "sciif", "sciUp"]`                                                                                                                   | Metrics in the Information section. Selected official fields and `custom` ratings follow the order in settings. An empty array hides the group. | Visible       |
| `reopenBehavior`            | `restore`                                                                                                                                     | `restore` resumes the position; `allItems` starts at personal-library All items on a new tab or page reload                                     | Visible       |
| `scopeChangeBehavior`       | `preserve`                                                                                                                                    | `preserve` / `clear`; applies to query and extra filters between collections and All items in one library                                       | Visible       |
| `chatInsertContent`         | `reference`                                                                                                                                   | Ask adds metadata (`reference`) or also an abstract with missing/truncated markers (`referenceAndAbstract`).                                    | Visible       |

Both settings views share the same edit flow: stage changes, save, discard, or reset to inherited values. The panel reads saved configuration. Display, disclosure defaults, and actions take effect immediately without remounting; manual disclosure changes for the current item take precedence. CSL style and language use core `defaultStyle` / `defaultLocale`, with editors in the "Library" tab's Citation defaults group. This group saves independently and supports per-field resets; saving it submits only its own changes.

Browsing positions use v3 storage, isolated by browser, Zotero `serverId` and conversation. Records retain library, scope, query, mode, sorting, filters, page, expanded prefixes, selected item, narrow pane and scroll positions, without directory payloads. Temporary hiding, switching conversations and opening a reader preserve the current tab even under `allItems`. Clear a conversation's browsing position from the panel tab menu; resetting inherited configuration is separate. Storage failures show an inline error and reset action. Changing libraries, saved searches or Trash always clears query and extra filters while preserving mode and sorting.

URL PDF reading accepts only a qualified attachment ref belonging to the current local Zotero instance. The service resolves the URL itself and accepts no arbitrary URL input. Every host passes public-address and DNS checks, connections use the pinned answers, and every redirect is revalidated with HTTPS downgrade refused. Requests carry no browser cookies, credentials or Referer. Downloads are limited to 32 MiB, 60 seconds, 5 redirects and 2 concurrent reads; media type and PDF signature are checked. Failures never return partial files or retry automatically; revoking permission cancels active downloads. Complete PDFs are staged in private random temporary directories and opened through the public host file reader in the owning session's sidebar or floating panel. Closing the last reader or unloading the plugin releases its file; at most 16 reading files are retained. Saving settings and restoring tabs never initiates an external download. The browser retains the attachment source ref; a restored reader offers an explicit Reload PDF tab-menu action that revalidates permission and source before replacing the original session tab. Download URLs are never persisted. This permission enables no external index searches, Agent tools or scholarly prompt section.

The panel requires a composed component row and `rightSidebarEnabled`; `webEnabled` controls the literature trail.

---

An acknowledgement is kept per browser: while the component stays on, reloading the page or restarting the host keeps the acknowledged state. The client revokes the acknowledgement when it observes the component off, so a later enable discloses again; a toggle that happens entirely while no client is connected is not observed. Only the explicit acknowledgement button records acceptance; Escape and backdrop clicks do not. When storage refuses reads or writes, session state carries acceptance and revocation, and a reload discloses again.

In Library settings, enable journal metrics and save your EasyScholar key. Sign in to create or copy your key on the [Open API page](https://www.easyscholar.cc/console/user/open). The key lives in host credentials, and the configuration keeps its reference. Successful lookups are saved under `$DSH_HOME/cache/zotero-journal-metrics/` for reuse after restart. Disabling the feature hides metrics and cancels pending requests. Configure list candidates and detail fields separately; changes take effect on save, and updated display fields reuse existing results. `journalMetricListOrder` accepts only the object form documented here; the legacy field array is rejected by configuration validation and must be converted to the object form. The `jcr` candidate reads `sci`, then falls back to `ssci`.

Library settings show an external-sharing confirmation before enabling lookups. The server enables lookups only when `library.journalMetricsEnabled` is true and `library.easyScholarSecretKeyRef` resolves; the settings-page confirmation is a client disclosure.

## Document parsing component configuration (`dsh-zotero/enrichment`)

Content enrichment is a separate DSH bundle sub-component, shipped with the package and disabled by default (`cordis.patch.yml` contains `- id: enrichment` / `name: dsh-zotero/enrichment` / `disabled: true`). Enabling the component accepts MinerU document egress and provides three capabilities: user-submitted document parsing, read-only reuse of valid same-source artifacts, and local semantic ranking with model management. The client displays an egress disclosure while the component is enabled; it discloses again after observing the component off and back on. Ordinary reads reuse a valid artifact through the core's read-only `FulltextEnhancer` slot (`lookup` by source, `lookupArtifact` by artifact id); on a miss they use the Zotero fulltext index or authorized local PDF extraction.

Parsing tasks start when the user explicitly submits a specific PDF; ordinary retrieval reuses existing artifacts. Local semantic ranking operates independently of MinerU and requires no parsing credentials or semantic model. An old `allowDocumentUpload` value in a profile is ignored.

The component's fields have three entry points:

1. **Unified settings page "Enrichment" tab**: switch to it in the plugin detail page's 5-tab form;
2. **Included-components row configuration**: the "Configure" button on the `dsh-zotero#enrichment` row;
3. **Configuration file**: declare them under `config` on that entry in the current profile's `cordis.patch.yml`.

The settings page renders 7 visible controls only (parsing mode, OCR language, MinerU Token, output directory, semantic-search toggle, model tier, and download channel); the configuration file can still set all 10 fields.

| Field                    | Default              | Values and behavior                                                                                                                                                                                                                                                                                                                                                                                                                           | Settings page            |
| ------------------------ | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `mode`                   | `free`               | `free` uses the token-free Agent Lightweight Parse API (IP rate-limited, API-side ≤10 MB and ≤20 pages); `pro` uses the Precision Extract API (API-side ≤200 MB and ≤200 pages) and needs a token (5,000 free files/day, rate limits: 50 files/min submit, 1,000 req/min query). Page counts and API byte caps are enforced by MinerU; the client does not pre-check pages                                                                    | Visible                  |
| `ocrLanguage`            | `'ch'`               | Free-mode PDF OCR language code, such as `ch` (Chinese) or `en` (English). Defaults to MinerU’s published default; the service validates its supported language packs. Pro mode ignores this field. A language change changes the free-mode cache key; a new artifact requires explicit parse submission.                                                                                                                                     | Visible                  |
| `mineruTokenRef`         | `'MINERU_API_TOKEN'` | Credential reference name for the MinerU precise-API token (defaults to plugin-dedicated `MINERU_API_TOKEN`); resolved in `pro` mode from the credentials store (tokens are valid for 3 months). An internal reference used implicitly by the MinerU Token secret control; no manual entry is needed                                                                                                                                          | Internal (token control) |
| `outputDir`              | `''`                 | Absolute directory for parsed artifacts (or a `~/...` path); empty resolves the default `~/.dsh/zotero-parsed` at runtime. A relative path is refused by the schema/form                                                                                                                                                                                                                                                                      | Visible                  |
| `enableSemanticSearch`   | `false`              | Local semantic ranking uses full BM25 when disabled and returns an explicit error when enabled but the model is unavailable. Download the model manually; the WASM runtime ships in the package                                                                                                                                                                                                                                               | Visible                  |
| `semanticModel`          | `'balanced'`         | Selected local embedding model tier: `balanced` (general-purpose balanced, backed by Qwen3-0.6B), `lightweight` (ultra-lightweight, backed by Granite-97M), `bilingual` (Chinese-English, backed by KaLM-0.5B, instruction-tuned), `english` (English long-context, backed by Nomic-137M, 8K context), `hybrid` (multi-vector dense/sparse, backed by BGE-M3), `academic` (classic multilingual baseline, backed by GTE-Base, 768 dimensions) | Visible                  |
| `semanticDownloadSource` | `'hf-mirror'`        | Download channel / mirror: `hf-mirror` (hf-mirror.com, recommended in China), `huggingface` (huggingface.co)                                                                                                                                                                                                                                                                                                                                  | Visible                  |
| `semanticModelDir`       | `''`                 | Custom absolute directory for downloaded models (or a `~/...` path); empty uses the default `~/.dsh/models/`                                                                                                                                                                                                                                                                                                                                  | Config file only         |
| `semanticIdleTimeoutMs`  | `600000`             | Idle milliseconds before a resident embedding model is released; the next ranking re-opens it from disk. `0` keeps it resident until unmount                                                                                                                                                                                                                                                                                                  | Config file only         |
| `artifactReader`         | See below            | Deployment limits for complete document preparation, read snapshots and ZIP workers; configured in the profile                                                                                                                                                                                                                                                                                                                                | Config file only         |

Each `artifactReader` value must be a positive integer. New limits apply to subsequent admissions; an admitted snapshot retains its policy.

| Field                | Default     | Behavior                                                          |
| -------------------- | ----------- | ----------------------------------------------------------------- |
| `maxOpen`            | `8`         | Concurrent Host read snapshots                                    |
| `maxBytes`           | `268435456` | Host snapshot budget, 256 MiB                                     |
| `preparedMaxBytes`   | `536870912` | Browser complete documents and refresh candidates, 512 MiB        |
| `idleTimeoutMs`      | `120000`    | Snapshot idle deadline                                            |
| `maxLifetimeMs`      | `600000`    | Maximum snapshot lifetime                                         |
| `concurrency`        | `4`         | Browser page and figure request concurrency                       |
| `archiveConcurrency` | `2`         | Concurrent result download, extraction and persistence operations |
| `archiveQueueLimit`  | `8`         | Waiting archive operations                                        |

When capacity is exhausted, the UI shows a retryable error. A complete document holds its browser budget until its parsed tab closes, and a failed refresh keeps the previous complete result.

`mode` is its own field and the host dispatches on it; `free` does not resolve the token credential, so a user who configured one can switch back to the free API. When `mode` is `pro` and `mineruTokenRef` does not resolve, the call fails closed with `ZOTERO_ENRICHMENT_CREDENTIAL_UNRESOLVED`.

### Local Semantic Search & Model Download

ONNX embedding models require manual download before enabling; the WASM inference runtime ships inside the plugin (`assets/onnxruntime/<version>/`, with its source and SHA-256 recorded), so nothing is installed on demand and the release-checked runtime closure has no install scripts requiring approval. Direct runtime dependencies use exact versions. The host still checks newly resolved transitive dependencies under its installation policy; release-time evidence does not replace that later check. With the model missing, semantic search fails closed. Models are addressed through semantic tier keys, decoupled from physical model versions so configurations stay valid across upgrades:

- **Model Tiers**:
  - `balanced` (General & Balanced · currently backed by `Qwen3-Embedding-0.6B` · ~625 MB, 1024 dimensions, 32K max tokens, Apache 2.0): Open-source embedding model, 100+ languages, 32K context, for Chinese-primary or mixed Chinese-English libraries.
  - `lightweight` (Ultra-Lightweight · currently backed by `IBM Granite 97M ModernBERT` · ~123 MB, 384 dimensions, 32K max tokens, Apache 2.0): Uses multilingual ModernBERT; the model download is about 123 MB.
  - `bilingual` (Bilingual Literature · currently backed by `KaLM-Embedding-multilingual-mini-instruct-v2.5` · ~574 MB, 896 dimensions, 32K max tokens, Apache 2.0): Instruction-tuned for English/Chinese mixed retrieval and literature search.
  - `english` (English Long-Context · currently backed by `nomic-embed-text-v1.5` · ~141 MB, 768 dimensions, 8192 max tokens, Apache 2.0): Open weights and data, 8K context with dynamic Matryoshka dimension truncation, for English and academic text.
  - `hybrid` (Multi-Vector Hybrid · currently backed by `BAAI BGE-M3` · ~585 MB, 1024 dimensions, 8192 max tokens, Apache 2.0): Academic benchmark for multi-lingual literature and review-paper recall.
  - `academic` (Classic Academic · currently backed by `gte-multilingual-base` · ~357 MB, 768 dimensions, 8192 max tokens, Apache 2.0): Multilingual academic baseline across 75+ languages.
- **Hardware and architecture**:
  - On 16GB RAM CPU-only machines, the OS and environment use 6~8GB, leaving 1.5GB~2.5GB for computation. Models are limited to 97M~600M parameters.
  - A cold open includes reading, verifying, and loading the pinned model. Peak RSS also includes WASM working memory. Query encoding depends on the number of query variants. Document inference depends on the number and token lengths of passages whose vectors are uncached. Idle recycling exits the model process.
  - **4B and 8B models are excluded**: a pure-CPU single inference run takes long, and the memory footprint risks swap thrashing or OOM termination.
  - Retrieval uses Reciprocal Rank Fusion (RRF, k=60) to combine BM25 lexical ranking and dense vector similarity, without a Cross-Encoder reranker.
- **Multiple Download Channels**:
  - `hf-mirror` (`https://hf-mirror.com`): Mirror for direct downloads in mainland China;
  - `huggingface` (`https://huggingface.co`): Official Hugging Face repository for direct international access or configured proxies.
- **Download Command (CLI)**:
  Run in terminal:
  ```sh
  npm run assets:semantic -- --model=<key> --source=<source>
  ```
  The script verifies SHA-256 and byte counts for every file. After download, enable "Enable local semantic search" in settings. With semantic search off, ranking uses complete BM25; with it on but the model missing, corrupt, or its runtime unavailable, the read fails closed with `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE`.
- **Interactive Configuration Guidance**:
  - **Semantic search enabled without downloaded model**: When the selected model is not ready (including after settings are saved), the form shows a persistent warning stating that reads fail with `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE`. The user can select a model and click "Download model", or turn semantic search off to use BM25. The warning clears once the model is ready.
  - **Deleting a local model**: When a model is installed or fails verification, the model status row shows "Delete model". Confirming removes the local model files; semantic search stays unavailable until the model is downloaded again.
  - **Precision Extract selected without Token**: When "Precision Extract" is selected without a configured MinerU API Token, the credential section shows a notice. Switch to the token-free "Agent Lightweight Parse" mode, or paste a token created on `mineru.net`. The website link stays visible; a configured token appears as asterisks, and entering a new value and saving replaces it.

Parsed artifacts are written to `<outputDir>/<sha256>/` keyed by a content fingerprint (source, mode, and the SHA-256 of the PDF bytes): `full.md`, `meta.json` (source, mode, task ID, file list, plus pages only when `pro` returned `total_pages`), and `content_list.json` for the precise API. `meta.json` is written last and acts as the completeness marker.

The parsed full-text index lives in `<outputDir>/index.db`. Updating the output directory selects the index in that directory. Existing Markdown can refill the index through search or the rebuild action in the manager.

The cache has two levels: fingerprinted artifacts and source records under `<outputDir>/sources/records/`, keyed by the canonical source's SHA-256. Alias and batch publication details are in the [architecture guide](architecture.en.md). `mode` lives in artifact metadata and the content cache key. Local files compare size and mtime. URL sources receive a token-free HEAD and require a matching ETag or matching Last-Modified plus Content-Length, with no contradictory shared validators. A source without useful validators is fetched and checked by its byte fingerprint; probe failures are explicit errors. A valid hit reads local artifacts without downloading a PDF or contacting MinerU. URL provenance metadata retains only the origin.

Private task receipts at `<outputDir>/tasks/<sha256>.json` use mode `0600`. Upload completion removes signed URLs. Explicit parsing may resume a still-valid task. Uploaded and not-yet-uploaded tasks expire after 24 hours; that explicit parse removes the expired task and submits afresh. Poll exhaustion, terminal task failure and successful persistence clear task records. Corrupt JSON or an invalid task schema is removed before resubmission; storage read/delete failures remain explicit. POST submissions are not retried; GET/HEAD/PUT retry transient failures at most twice, honoring `Retry-After` and phase/total deadlines.

Session operation receipts and source-generation pointers live independently at `$DSH_HOME/zotero-receipts/parse-jobs/` (`DSH_HOME` defaults to `~/.dsh`), with directory mode `0700` and file mode `0600`. After changing artifact `outputDir` and restarting, the original session and operationId still retrieve completed receipts. Starting that operationId under different configuration remains an explicit conflict.

The output directory is validated on first use: the schema/form refuses a relative path; a missing, unwritable, sensitive system path (including macOS `/private/etc` and `/private/var`, and `~/.ssh`/`~/.gnupg`), or a symlink escape fails with `ZOTERO_ENRICHMENT_OUTPUT_INVALID`. An input over the free API's size cap (>10 MiB) fails with `ZOTERO_ENRICHMENT_UNSUPPORTED_INPUT`, without truncation.

The default parse budget is 30 minutes with 900 polls (one every 2 seconds); submit and one poll get 60 seconds, the signed upload 20 minutes, the result download 10 minutes, a source PDF transfer 20 minutes, and a cache HEAD 15 seconds. Valid short documents retain their parsed content; empty text, HTML/XML error pages, invalid UTF-8, and malformed content lists fail with an error. Identical bytes are parsed once per `EnrichmentService`; one caller's cancellation does not cancel the other waiters.

Error classification:

| Code                                      | Class | Behavior                                                                                                                                                             |
| ----------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ZOTERO_ENRICHMENT_CREDENTIAL_UNRESOLVED` | fatal | The pro token reference does not resolve; the read fails                                                                                                             |
| `ZOTERO_ENRICHMENT_OUTPUT_INVALID`        | fatal | The output directory is unusable; the read fails and no document bytes are sent                                                                                      |
| `ZOTERO_ENRICHMENT_TASK_FAILED`           | fatal | Submit/task/poll failure or timeout; read fails                                                                                                                      |
| `ZOTERO_ENRICHMENT_ARCHIVE_INVALID`       | fatal | Malformed or unsafe result zip; read fails                                                                                                                           |
| `ZOTERO_ENRICHMENT_UNSUPPORTED_INPUT`     | fatal | Over the selected API's byte cap or not a PDF; read fails with its code preserved                                                                                    |
| `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE`  | fatal | Semantic ranking on but the model is missing, corrupted, or inference failed; read fails, no lexical degrade                                                         |
| `ZOTERO_ENRICHMENT_MODEL_DOWNLOAD_FAILED` | fatal | The model download failed on every mirror; the settings page shows the reason                                                                                        |
| `ZOTERO_ENRICHMENT_MODEL_DELETE_FAILED`   | fatal | Model removal failed or hit an unsafe path; local files may remain and the error is explicit                                                                         |
| `ZOTERO_ENRICHMENT_JOBS_UNAVAILABLE`      | fatal | No session-owned jobs controller or live session; a submitted parse cannot start and the read fails explicitly                                                       |
| `ZOTERO_ENRICHMENT_OPERATION_CONFLICT`    | fatal | An operation id was replayed against a different target or settings snapshot, or its parse generation was superseded by a newer submission; the operation is refused |

All parsing failures propagate directly to the caller as an explicit error.

The [official MinerU API documentation](https://mineru.net/apiManage/docs) defines language support. Local validation checks the code shape; a remote refusal remains explicit. Editing this setting does not submit a background task.

## Document Reader component configuration (`dsh-zotero/reader`)

`dsh-zotero/reader` is disabled by default. When enabled, the Document reading tab offers these settings under four groups: reading history, document view, annotations & captures, and selection translation. The "Configure" button on the `dsh-zotero#reader` row under "Included components" opens the same settings form.

| Field                      | Default   | Purpose                                                                                        | Settings-page group    |
| -------------------------- | --------- | ---------------------------------------------------------------------------------------------- | ---------------------- |
| `historyLimit`             | `50`      | Browser reading history entry limit, from 1 to 500                                             | Reading history        |
| `persistReadingState`      | `true`    | Save attachment reading position and view preferences and publish reading history              | Reading history        |
| `defaultFitMode`           | `width`   | Initial width or page fit for PDFs without saved history                                       | Document view          |
| `defaultPanel`             | `none`    | Initial side panel for PDFs without saved history                                              | Document view          |
| `annotationColor`          | `#ffd400` | Default colour for new PDF annotations                                                         | Annotations & captures |
| `captureScale`             | `2`       | Pixel-scale cap for PDF captures, from 1 to 3                                                  | Annotations & captures |
| `captureWatermark`         | `false`   | Include the title and page labels in the PDF capture footer by default                         | Annotations & captures |
| `defaultTranslationTarget` | `auto`    | Choose Chinese or English from the browser locale, or select a specific language from Settings | Selection translation  |
| `translationEngine`        | `browser` | Preferred translation engine, `browser` or `model`                                             | Selection translation  |
| `translationProvider`      | Unset     | Registered provider for the pinned route                                                       | Selection translation  |
| `translationModel`         | Unset     | Model ID on that provider                                                                      | Selection translation  |
| `translationConcurrency`   | `4`       | Concurrent model-translation chunks, from 1 to 8                                               | Selection translation  |

Set both `translationProvider` and `translationModel` to pin the route for model translation. Leave both blank to follow the current Session model. With only one set, Settings asks you to complete or clear the pair and model calls return `zotero/invalid-argument`. Model translation concurrency affects only whole-Markdown translation; higher values process more chunks at once and may trigger provider rate limits. A pinned route requires session access and works without a live Session Agent. An unregistered provider returns `zotero/capability-unavailable`. Entering Document reading settings loads the model catalog. You can also refresh it manually. [Document Reader](reader.en.md#budgets-and-limits) defines translation and storage budgets.
