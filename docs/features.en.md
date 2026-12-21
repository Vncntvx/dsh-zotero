<p align="right"><a href="features.md"><b>中文</b></a></p>

# Features

dsh-zotero connects the Zotero library to DSH. The agent searches, reads, and cites literature in conversation, and can write when needed. You browse the whole library and copy citations in the literature panel. The literature trail gathers the papers, extracted passages, and exports from the session for review. See the [product model](product-model.en.md) for how the three divide the work.

## Searching and Reading in Conversation

The agent has ten read-only tools. Parameters and error codes are in the [tool reference](tools.en.md).

- `zotero_search` matches title, author, and year by default, and `everything` mode searches the full-text index as well. The scope can be the whole library, My Publications, a collection, or a saved search. The first page also scans note bodies; matching items are listed separately in `supplemental` and do not count toward the pagination total.
- `zotero_browse` reads the collection tree, tag list, and saved searches; the page size is bounded by `maxBrowseResults`, and the response carries the total and paging cursor.
- `zotero_get` returns title, authors, year, journal, DOI, URL, abstract, and a separate `citationKey`; citekey-source conflicts are explicit. Add `include` to load child note bodies, PDF annotations, and the attachment list.
- `zotero_get_batch` reads up to 50 known refs in input order and reports each result independently; use `zotero_get` for one ref.
- `zotero_match_references` reconciles DOI, BibTeX keys, and reference fingerprints with the local library, returning refs, citekeys, confidence, and reviewable field differences; citekey conflicts are explicitly flagged.
- `zotero_retrieve` finds passages in annotations, notes, the abstract, and the full-text index and ranks them by BM25 term frequency by default; with local semantic ranking enabled, it fuses lexical and semantic routes with RRF. Each passage carries its source and a page label; only annotations have page numbers, taken from Zotero. The result marks whether a hit landed in body text or an annotation comment. Full-text coverage is in `coverage`, sources that are unindexed or unreadable go into `sourcesSkipped`, and attachment status is `indexed`, `unindexed`, or `unread`. Whole-document reading uses `mode="fulltext"`: source-order character windows by default, with `complete=true` reading the whole bounded document in one call and returning the complete text or a whole-document spill handle.
- `zotero_export` supports seven formats. Every format except `citation` takes at most 50 items per call, the request limit of Zotero's `itemKey`; `citation` batches in groups of 50.

  | Format                | Output                                                              |
  | --------------------- | ------------------------------------------------------------------- |
  | `citation`            | HTML citations, one per item, in input order                        |
  | `bibliography`        | A merged bibliography in CSL order                                  |
  | `bibtex` / `biblatex` | BibTeX / BibLaTeX entries, with each entry's citation key available |
  | `ris` / `csljson`     | RIS text / CSL-JSON                                                 |
  | `csv`                 | Zotero's whole-table export, without per-item entries               |

  Style and language default to `defaultStyle` and `defaultLocale` from configuration and can be overridden with `style` and `locale`.

- `zotero_changes` starts from the local library version and reports additions, modifications, and deletions; the Trash counts as a separate block.

Tool results appear as read-only cards in the conversation: collapsed cards show a one-line summary, while expanded cards show items, passages, export text, or a receipt according to the tool type, with copy actions and "Read PDF".

Select text in an answer, open the native context menu, and choose “Locate source” to search literature recorded in this session. With library access, explicitly choose “Search Zotero library” to query the local Zotero instance and committed parse cache. Results show the title, excerpt, and available page labels or annotation comments. Choose a result to locate it in the relevant PDF, archived text, note, or abstract. Lookup uses local data. Opening a linked PDF separately checks download access and the Literature Panel’s URL PDF setting.

Research Workflows provide 18 professional SOPs and five composite workflows; the model loads a matching Skill on demand. A standalone SOP saves its artifacts to the session, a composite workflow to the current workspace, and `promote` or `import` moves them across scopes. The Literature Trail pages artifacts, revision history, upstream inputs, gaps and observed evidence, with session, workspace, and profile filters; a source whose Zotero instance or attachment fingerprint cannot be verified stays visible and is marked unverified. See the [skill reference](skills.en.md).

## Checking the Literature Trail

The literature trail sits at the top of the conversation and groups literature found and read in the current session by item, with filters for session, workspace, and profile research artifacts. Tool-call data comes from a host projection folded over the full session log, so a long session preserves early items. The trail shows the corresponding status when the projection is missing, loading, or failed. Revisions and individual evidence observations name their own sources. Evidence remains visible with a status when its Zotero instance or attachment fingerprint cannot be verified.

Expand a research artifact to see its revision history, observed evidence, and recording time. Choose **Open original session** to view an accessible conversation in the right sidebar, or **View submission call** or **View evidence call** to inspect the corresponding tool record. Closing the review returns to the trail. If the original record cannot be read or matched uniquely, the saved quotation remains available.

The literature trail records the results of read tools and exports. Agent writes are recorded on approval cards, while owner Remote writes return through the direct operation path; scholarly retrieval results appear after being saved to the library.

The criteria of each search sit on the first screen: query, scope (library, My Publications, collection, saved search), mode (metadata or full text), filters (item type, tags, Trash), and the returned count against the total. When the note scan ran, the note hit count gets its own line. The technical ref identifier is displayed directly at the bottom of the audit panel and can be copied.

The item inspector has three parts. Overview gives the source and action; passages are grouped by source with page labels and coverage; exports list the citation text this paper produced. The session also has an exports summary page, segmented by format and deduplicated across items. Failed export calls are listed in operations.

The status bar at the top shows whether the local Zotero is connected. When offline it offers troubleshooting hints and an in-place refresh. When the session lacks access to `zotero/status`, the status bar displays a permission notice; local items in the trail remain readable.

DSH's built-in "Trail" tab tracks tool-call execution, while the literature trail focuses specifically on literature-related searches, passages, and exports.

## Using the Literature Panel

The literature panel appears in the right sidebar when both of these are on:

- the `dsh-zotero/library` row under "Included components" is enabled;
- the component's `rightSidebarEnabled` is on.

The Session panel's Literature section shows the connected Zotero instance, the write mode, and the session's proved source and evidence counts, with an Open Literature Panel button.

`webEnabled` governs the literature trail at the top of the conversation; `rightSidebarEnabled` controls the literature panel.

The navigation area supports multi-library switching (personal and group libraries), a collection tree expanded on demand, and three fixed scopes: "Recently read", "My Publications", and "Trash". "Recently read" sits above All items and lists the current library's recently opened documents in reading order, each with its title, format, PDF page, and read age. Each collection row ends with the number of items Zotero counts directly in it; an unreported count shows nothing. The toolbar offers a "Manage parsed docs" button after the library selector. It opens a session-scoped manager that names each row with the paper title captured at parse time and shows its attachment or source, parse time, size, and counts. Users can narrow the list by state or keyword, open or reparse a row, and discard loaded rows in bulk; deletion sends one request per row and keeps failed rows selected. The list loads incrementally, and metadata collapses in narrow layouts. The enrichment component must be served to expose the button and page. The PDF URL parse entry lives in the manager.

The manager shows how many parsed documents are available for full-text search and flags unreadable documents or stale entries. The icon beside the search status rebuilds the index from local Markdown. The manager shows progress and lets users cancel, with a brief notification when the operation finishes.

“Batch parse PDFs” can find PDFs in a personal or group library by bibliographic title, author, or publication. The list uses the Zotero parent item for the title, authors, publication, and year when available. Select across pages or select the whole library and exclude individual attachments. Review the library, count, and what goes to MinerU before submitting. The host reuses valid results and processes the remaining PDFs one at a time. The manager and the owning Session panel show the processed count, including parsed, reused, and failed PDFs. The Session island counts active tasks. After closing the manager, use the Session panel to open batch details or stop the entire batch. Stopping prevents submission of the next PDF. The plugin cannot withdraw tasks already submitted to MinerU, and saved results remain readable. “Stop and archive” also stops the Session's entire batch. The PDF listing requires a stable instance identifier from the Zotero Local API, available since Zotero 10.

The item list pages through results and can switch between metadata and full-text search modes, sort by five fields in either direction, and filter by item type, year range, and attachment presence. Below the collection tree, a resizable tag pane searches tags by name and supports multi-select. Choose whether items must match all or any selected tags; drag the divider above the tag list to resize the pane. In narrow layouts, open **Tree / tags** to reach it. After the year, each row names its item type, venue, and authors: the type label follows the panel's language, with Zotero's localized name used for a custom type the panel does not know, and the authors come from the structured creator list. The selected row is highlighted. A PDF badge marks items whose best attachment is a PDF.

In narrow lists, the journal or venue keeps its width and the authors take the space that remains. Right-click a row and choose “Add to chat” to add references one at a time to the current conversation draft. Each item appears as a removable DSH quote capsule carrying bibliographic metadata and its Zotero item reference.

The inspector header shows the item type, title, authors, venue, and year. Its action row offers PDF reading, Ask, and Zotero-link copying, plus an **Export citation** menu with citation, bibliography, BibTeX, BibLaTeX, RIS, CSL-JSON, and item-info options. Abstracts longer than six lines collapse to six lines with an expand/collapse control; shorter abstracts have no control. The abstract and standalone note body appear when available, followed by attachments, the Information table, collections, tags, notes, and annotations. Attachments, notes, and annotations page independently. In a narrow inspector, annotation actions show as icons. The Trash header offers Restore from Trash and Open in Zotero.

Once you enable journal metrics and save your EasyScholar key, metrics appear for journal articles on the current page as each lookup completes. Library settings offer separate ordered candidates for international indexes and Chinese core journals. The list uses the returned metrics to pick a preset and follows the setting for journals covered by both. The list shows up to three metrics, or two in compact mode. A metrics line appears only when the journal has metrics. Item details show metrics as badges below the journal name and year. The JCR quartile, impact factor, and CAS upgraded quartile are enabled by default. Every selected metric with a value appears, wrapping as needed to fit the available width. Hover over a badge or focus it with the keyboard to see its full name and value. After saving new display fields, the panel reads them from available results and looks up journals in view that still lack results. **Refresh all cached journals** updates every saved journal for the active key and reports how many were refreshed. Credential and quota problems raise a toast. Actual errors show their cause in Information, with a retry action at the end of the row when applicable. Previously saved metrics remain available.

Citation copying uses the same data source and configured default style and language as `zotero_export`. BibTeX can be used directly in LaTeX, with the citation key included in the entry. Copy failures show their reason in the action row.

The panel belongs to the current tab's conversation. Local attachments open in its right reader, while URL attachments open in a new browser tab. If the host refuses an open request, the panel shows an inline hint.

The panel loads data once the connection is confirmed. When offline, the area below the toolbar displays troubleshooting guidance until the connection is restored.

After a write this plugin submits (a conversation write tool, or a write from the panel or Reader) finishes, an open literature panel refreshes its list, collections, tags, and open item detail from the change stream; item details reread through the shared resource provider when affected. Edits made directly in the Zotero client are not pushed; retry the list or reopen the item to read the latest content.

Wide screens show two columns (navigation, list) until an item is selected, which opens the detail column beside them; narrow screens switch to segmented navigation. The panel remembers the selected item and current segment per Zotero instance.

The panel browses and searches the local library. With `userWriteEnabled` on, users can restore trashed items, remove existing tags, and change an item's membership in the currently browsed collection. The agent finds external literature through scholarly retrieval; saved items then appear in the panel and trail.

## Reading attachments in the Document Reader

Enable `dsh-zotero/reader` under **Plugins**, then open an attachment from the Literature panel, Literature Trail, or a conversation citation. Reader can open local PDFs, HTML snapshots, Markdown, plain text, and Zotero notes. PDF tabs restore the last verified reading position and provide search, outline navigation, and zoom. With Reader disabled, PDFs open in the Harness preview.

- Right-click selected PDF text to open the selection menu: copy it, prepare a question or quotation in Composer, translate it, or draft a Zotero highlight or underline. When the selection is too large or lacks page geometry, the menu says why an annotation cannot be created. Browser translation requires language support, and Reader shows download progress when the browser needs a language model. Settings chooses the preferred translation engine. Model translation uses one model route. It can follow the current Session model or pin a configured provider and model. A pinned call requires session access and works without a live Session Agent. When you submit a selection, its text goes to the chosen translation engine.
- Click a Zotero annotation in the PDF to select its sidebar card. Click the card or its page button to scroll the PDF to the original passage and outline the annotation.
- Open **Capture region**, optionally choose to print the title and page labels below the image, and drag over one or more pages. Review the PNG, then download or copy it. Paste the PNG into Composer and use **Quote source and text in chat** to include the attachment, coordinates, and available text in the draft. Choose an image-capable model before sending the draft.
- For a PDF with no or incomplete text layer, choose **Read cached region text** in the capture preview. Reader reads only the local MinerU cache for the same PDF version, shows blocks wholly inside the selected area, marks cross-boundary or missing pages incomplete, and can include the result with the source in a draft.
- In an HTML snapshot, Markdown or plain-text attachment, or Zotero note, select text and open the selection menu with a right-click, Shift+F10, or the Menu key. Choose **Create excerpt image**. The preview preserves the nearby text layout when the selected region fits the capture limits. Embedded images appear as their text alternatives. For larger excerpts or unavailable rendering, Reader offers a standard text layout and labels it in the preview.
- Use **Cite PDF** to preview pages, bookmark sections, character ranges, or annotations. Pages and character ranges share one page-window read, and switching between them keeps the extracted text. **Add this scope to review** keeps one excerpt or reference per attachment. Open another PDF and add it to prepare a single comparison draft. Sent citations reopen the attachment against its current version.
- Open **Document details** to switch attachments by their Zotero titles, page through associated notes and open, edit, or quote each one, or copy an abstract into a draft. With `userWriteEnabled` on, user-submitted notes or annotations for personal-library attachments in Reader write directly through the owner Remote principal, without an active conversation turn or Agent session approval; agent-generated writes still require session approval and plan review. A completed answer can open a new note draft from its PDF citations.
- The toolbar **Recently read** button opens a separate rail scoped to the current library. Each visit shows its parent item title and page; selecting one opens the attachment in a new tab.
- In a note, choose **Show note image** to display a locally stored Zotero image up to 2 MiB. **Edit text** opens one Markdown box for the whole note and saves by replacing the note content; readers type Markdown symbols for formatting themselves. Draft edits are kept in the current browser session and can be reopened after closing Reader. If browser storage is unavailable, the draft shows when closing or reloading the browser tab will clear it.
- Open a source in Literature Trail to verify a retrieved passage in Reader or connect it to a claim. With a cached MinerU result, use **Locate in parsed document** from a PDF selection or capture.
- Select text in a cached parsed document to translate the excerpt or create a PNG. **Translate document** opens a picker: the input language is detected, the target language is selectable and starts from the Reader's preferred target, and the engine can be browser or model. Document translation starts with the model; browser translation needs the language pair installed. The whole Markdown is split by section and paragraph, code fences and standalone formulas are kept out of the request, and every model request carries the document title, outline, and current section so a long paper keeps one vocabulary across chunks. Once complete, switch between Original, Translation, Side by side, and Stacked. Side-by-side aligns each translation unit; stacked uses two fixed-height panes whose scroll positions follow each other proportionally. Translated headings keep their source level and prose keeps its paragraph styling, while emphasis the model adds to whole blocks is removed. Failed model chunks are retried. The same tab can reuse successful chunks when retrying with the same language and engine. While a translation runs, its toolbar action shows the progress, with a cancel action beside it. The translation runs as a background task: closing the document tab does not cancel it, and the parsed manager shows its progress with a cancel action. Completed translations are stored in browser storage by document fingerprint, restored when the same document is reopened, and the toolbar action then reads **Translate again**. With a translation open, selecting new text replaces the current excerpt, and the context menu still offers **Translate excerpt**. Use the preview to quote the passage in Composer. **Reader citations** in the completed turn reopens the cached artifact and highlights the selected text.

Runtime budgets, read paths, and compatibility baselines are in [Document Reader](reader.en.md).

## Writing to the Library (Optional)

Agent write tools and `userWriteEnabled` owner writes are off by default. Turning on `writeEnabled` in settings registers fifteen tools that write only to the personal library (`zotero://user/0/`):

| Category            | Tools                                                                                    | Notes                                                                                                                                    |
| ------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Notes               | `zotero_create_note`, `zotero_update_note`                                               | Create standalone notes or child notes, with tags, collections, and `dc:relation`; updates replace the body under a version precondition |
| Tags and membership | `zotero_update_item_tags`, `zotero_update_item_collections`                              | Read, merge, and write back within one call, preserving existing tag types; name resolution fails before any write                       |
| Collections         | `zotero_create_collection`, `zotero_update_collection`, `zotero_delete_collection`       | Same-name siblings are refused; deletion is irreversible, and the plan card states the item and child-collection counts first            |
| Items               | `zotero_create_item`, `zotero_update_item`, `zotero_restore_items`                       | Create items, correct scalar metadata, restore from the Trash                                                                            |
| Saved searches      | `zotero_create_saved_search`, `zotero_update_saved_search`, `zotero_delete_saved_search` | Manage saved-search definitions                                                                                                          |
| Library-wide tags   | `zotero_delete_library_tags`                                                             | Delete tags library-wide by name (irreversible); unmatched names are ignored, so a retry is idempotent                                   |
| Batch               | `zotero_batch_items`                                                                     | Create, retag, recollect, or trash items in one call, merged under one plan card                                                         |

Each Agent write-tool call passes a capability check, session approval, and a plan review card. Irreversible operations declare their impact on the plan card first. When a commit result is unverified, the status reads "submitted, unconfirmed".

## Scholarly Retrieval (Optional Component)

Expand a scholarly tool card in conversation to inspect paper versions, index coverage, citation direction, full-text windows, reference checks, or registry citations. Copy or download resolved citations in the requested format. For a background call, the original card shows the job status and opens the recorded result when available.

Scholarly retrieval is provided by the `dsh-zotero/scholarly` component, shipped with the package and off by default. The full surface has seven external tools: six cover index retrieval, open-access full text, and citation checks, while `scholarly_save_to_zotero` also requires `writeEnabled`. Index searches query allowlisted academic platforms, and open-access PDF retrieval accesses public HTTP(S) hosts (with support for local proxy fake-IP mappings, while plain HTTP requires a verified public address). While the component is enabled, the client displays an outbound notice listing the destination hosts; it discloses again after observing the component off and back on.

- Search covers arXiv, OpenAlex, Crossref, Semantic Scholar, PubMed, Europe PMC, and DBLP. Results are fused by relevance when they share a DOI, PMID, PMCID, or arXiv ID, or when their title tokens, first author, and publication year match. Preprint and published variants retain their own metadata, and each result is annotated with its local-library status.
- It can read open-access full text by DOI, arXiv ID, PMID, or PMCID and locate passages, and it can follow citation networks.
- Citation formats come from DOI registration agencies; each returned value is parsed against the requested format and checked for the matching DOI first. Reference verification returns one of "verified", "needs manual confirmation", "the registry says it does not exist", or "unable to verify". A bare DOI checks the identifier and retraction state; supplied bibliographic fields are compared when present.
- When the user explicitly asks, it saves an external result to the local personal library. Only after saving does the result enter the Zotero library and the literature trail.

External retrieval runs through agent tool calls. The literature panel supports downloading PDFs from existing URL attachments when `allowUrlPdfRead` is enabled.

## Document Enrichment (Optional Component)

The parsed-document search card reports coverage of the stored artifacts in the requested scope. Expand it to read or copy recorded passages, or open their exact positions in the matching parsed artifact.

Document parsing is provided by the `dsh-zotero/enrichment` component, shipped with the package and off by default. The component supports user-submitted PDF parsing, read-only reuse of existing Markdown artifacts, and local semantic ranking with model management. Users can submit a specific Zotero PDF attachment or public PDF URL from the literature panel; the client displays an egress disclosure while the component is enabled; it discloses again after observing the component off and back on.

- `free` uses the lightweight API (≤10 MB, ≤20 pages, token-free); `pro` uses the precise API (≤200 MB, ≤200 pages, requires a token). Mode selection and token configuration are independent. Failed parses return an explicit error.
- `zotero_retrieve` and `scholarly_read` prioritize valid parsed Markdown. On a miss or when the source has changed, they use Zotero `/fulltext` and local extraction from scholarly PDFs, respectively.
- When a valid artifact exists, "Parse this PDF" becomes "Read Markdown". Clicking it opens a right-sidebar result tab named after the paper, shows preparation progress, and presents the complete Markdown and all artifact figures with copy and download actions. A failed refresh keeps the previous complete result. For items with several PDFs, "Read PDF" and parsing share a chooser that labels each attachment: existing artifacts open in their result tab, while the others submit that attachment for parsing. Right-click a selected passage to open its menu: "Explain" writes the passage, the paper metadata, and the item ref into the current session draft and asks the model to read the complete parsed document once (through its spill handle when one exists), then explain the passage in the interface language in clearly separated blocks, verifying quotations and reference details first; "Copy selection" puts it on the clipboard. The menu also offers **Create excerpt image**, plus **Locate in PDF** and **Translate excerpt** when available.
- The output directory accepts an absolute path or `~/`; relative paths are rejected at save time, and unavailable directories fail with `ZOTERO_ENRICHMENT_OUTPUT_INVALID`.
- Choose and download a local embedding model in settings for semantic ranking. When semantic ranking is off, retrieval uses BM25. If ranking is enabled before its model is ready, retrieval returns `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE` and prompts for a download. See the [Development guide](development.en.md) for model tiers and evaluation data.

## Capabilities and Tools at a Glance

| Capability                                | Conversation (agent tools)                           | Literature panel (human)                                                                       | Literature trail                                |
| ----------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Whole-library browsing and structure      | `zotero_browse`                                      | Collection tree, Trash                                                                         | Records only the structure the agent read       |
| Search                                    | `zotero_search`                                      | Item-list search and filters                                                                   | Records criteria and hits                       |
| Details and notes/attachments/annotations | `zotero_get`                                         | Item inspection and child sets                                                                 | Records the items and passages read             |
| Passages                                  | `zotero_retrieve`                                    | Not offered                                                                                    | Records passages and sources                    |
| Higher-quality full text (optional)       | `zotero_retrieve` / `scholarly_read` use parsed text | Parsed result tab (ask about a selection)                                                      | Records the read                                |
| Locate PDF                                | `zotero_get` (`locations="best"`)                    | Read PDF                                                                                       | Records the location result                     |
| Citations and exports                     | `zotero_export`                                      | Copy citation, BibTeX, and other formats                                                       | Records export output                           |
| Writes                                    | Fifteen write tools (optional, each approved)        | Restore trashed items, remove item tags, and change collection membership (`userWriteEnabled`) | Not recorded                                    |
| Out-of-library literature                 | Seven scholarly retrieval tools (optional component) | Not offered                                                                                    | Appears only after being saved into the library |

## Collection navigation and state restoration

The literature panel collection directory loads incrementally by level, with each branch expanding and retrying independently, while item lists use standard pagination. Expanding nodes with sub-collections allows navigation through deeper categories. When the panel is reopened, previously expanded branches and loading states are restored automatically, with the current collection name and hierarchy re-resolved. Selecting a different collection or updating filter criteria refreshes the list immediately to match the active scope.
