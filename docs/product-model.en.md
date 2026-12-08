<p align="right"><a href="product-model.md"><b>中文</b></a></p>

# Product Model

dsh-zotero works with the local Zotero library. Models use tools and readers use the interface. The five decoupled components support the Literature panel, Literature Trail, and the optional Document Reader.

## Product Mission and Design Principles

dsh-zotero aims to make AI agents research collaborators that researchers can supervise. The agent works with verifiable scholarly evidence across the research process, from framing a question and finding and reading papers to synthesizing evidence, writing, and citing sources. Researchers retain the authority to review the work and make decisions.

- **Agent-native**. Organize capabilities around research tasks so the agent can connect search, reading, comparison, and citation in a single workflow. Let it carry sources and intermediate results forward from one step to the next.
- **Evidence-grounded**. Make key claims traceable to the literature and, where possible, to specific passages. Distinguish what a paper reports, what the agent infers, and what the available evidence leaves unresolved.
- **Human-in-the-loop**. Researchers set the direction, check evidence, correct the agent's judgments, and decide whether to use its results. Agent writes to the library require researcher approval. Remote parsing requires the researcher to submit a specific document.
- **Local-first**. Use the researcher's local Zotero library as the starting point for search, reading, and citation. When broader coverage is needed, researchers can enable external scholarly search and assess new findings alongside their existing collection.

## Two Entry Points

The system provides independent entry points for the model and the user:

| Entry point        | User     | Interaction channel                             | Responsibilities                                                                                                                                                                                                          |
| :----------------- | :------- | :---------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Agent tools**    | AI model | Tool calls (Function Calling)                   | Search, read full texts, locate passages, and generate citations in conversation; modify the library under approval.                                                                                                      |
| **User interface** | User     | Browser interface (right sidebar & session tab) | Browse the library, filter items, read PDFs, and copy citations; restore trashed items, remove item tags, and change collection membership when user writes are enabled; verify papers and passages queried by the agent. |

### Separate Responsibilities

The two paths serve separate responsibilities:

- **Interface decoupled from tools**: "Ask" and "Add to chat" in the panel populate item details into the composer for the user to review and send.
- **Background calls preserve UI state**: When the agent calls tools to search or read papers, the active item selection, tree expansion, and scroll position in the literature panel remain unchanged.

## Two Surfaces

The local Zotero desktop app supplies the literature and item data; the Literature panel adds journal metrics from EasyScholar under a separate permission. The interface offers two views: one for finding literature, and one for checking what the agent did:

| Surface              | Location        | Role                                                                                                                                                                                                                                         | Data source                                                                         |
| :------------------- | :-------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------- |
| **Literature panel** | Right sidebar   | **Global library view**: for manual browsing and citing. Navigate collection trees, tags, and the Trash; inspect details and read PDFs. With user writes enabled, restore trashed items, remove item tags, and change collection membership. | Local API (`zoteroLibrary`) and EasyScholar (separately authorized journal metrics) |
| **Literature trail** | Session top tab | **Research audit view**: verifies the agent's work through search records, passages, research artifacts, and revisions, with session, workspace, and profile scope filters.                                                                  | Session projection and durable research records by scope                            |

The literature panel serves global library browsing and citation, while the literature trail audits session calls and cross-session research records. Sources retain their origin session, tool call, Zotero instance, and attachment fingerprint; when the current instance or fingerprint cannot be verified, the trail keeps the saved evidence visible and marks its source status. The literature panel also owns two derived tabs: a parsed-result page for one document and a parsed-document manager. The manager lists each artifact under its paper title, narrows the list by state and keyword, opens or reparses rows, discards rows in bulk, and houses the PDF URL parse entry.

In Literature Trail, a **claim** is a research statement entered by the reader. An **evidence link** connects it to a projected source passage. The link can describe support, refutation, a limitation, uncertainty, or an experimental result. The reader can mark the link unreviewed, verified, or disputed.

DSH's built-in "Trail" tab records tool-call execution times and raw parameters; the "Literature trail" focuses purely on literature, showing search conditions, source passages, and export records.

## Five Components

The plugin is split into five components with distinct roles:

| Component name              | Role                                                                      | Default state | Partition rationale                                                                                                                                         |
| :-------------------------- | :------------------------------------------------------------------------ | :------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`dsh-zotero` (core)**     | Local communication, base model tools, literature trail, settings         | Enabled       | Plugin foundation, providing core connections and baseline capabilities.                                                                                    |
| **`dsh-zotero/library`**    | Literature panel service (`zoteroLibrary`) and sidebar interface          | Enabled       | Decouples the library browsing UI so it can be disabled as a whole, with an independent settings namespace.                                                 |
| **`dsh-zotero/scholarly`**  | External scholarly retrieval, open-access full text, citation check       | Disabled      | Agent scholarly retrieval authorization boundary; requests to allowlisted indexes and the open-access PDF arm require this component.                       |
| **`dsh-zotero/enrichment`** | User-submitted MinerU parsing, artifact reuse, and local semantic ranking | Disabled      | Enabling accepts MinerU document egress and provides parsing and model management; each upload is explicitly submitted by the user for a specific document. |
| **`dsh-zotero/reader`**     | Attachment reading, Zotero annotations and notes, and evidence navigation | Disabled      | Loads PDF.js independently and owns reading state and Reader endpoints.                                                                                     |

### Component Roles

- **Core component**: The plugin body. Manages communication with the local Zotero API (`127.0.0.1:23119`), registers 9 read tools and 15 write tools, and maintains the literature trail and configuration options.
- **Literature panel component**: Exposes browsing endpoints (`browse`, `search`, `item`, etc.), Trash restoration, item tag removal, and collection membership changes. The core service authorizes user writes by the owner Remote principal and `userWriteEnabled`, then uses the shared write domain. Explicit user reading of URL PDFs has its own `allowUrlPdfRead` permission and public download boundary. The component can be unmounted when the sidebar is not needed.
- **Scholarly retrieval component**: Provides external academic retrieval for the agent. When disabled, no scholarly tools are registered; when enabled, it registers seven tools querying allowlisted academic platforms (HTTPS) and open-access PDF hosts (with public address validation; HTTPS PDF targets support fake-IP placeholders). The client displays an outbound disclosure while the component is enabled, outlining destination hosts; it discloses again after observing the component off and back on.
- **Document parsing component**: Provides explicit document parsing, artifact lookup, and local semantic model management. Enabling the component grants MinerU parsing access; an egress notice is shown while the component is enabled, and it discloses again after observing the component off and back on. Ordinary `zotero_retrieve` and `scholarly_read` calls query valid Markdown via the read-only `FulltextEnhancer.lookup` and `lookupArtifact` and prioritize it, falling back to Zotero fulltext or local PDF extraction on a miss. Local semantic ranking runs independently using local embedding models.
- **Document Reader** opens local PDFs, HTML snapshots, Markdown, plain text, and Zotero notes. Attachment identity and verification belong to the owning session and Zotero instance. User-submitted annotation and note mutations are authorized by the owner Remote principal and `userWriteEnabled`; agent mutations use core session approval.

`src/skills/` registers phased instructions through the Harness's optional `ctx.skills`, following each component's lifecycle. Core registers 14 professional SOPs, five composite workflows, and one workflow coordinator. Scholarly registers 4 professional SOPs. The model selects from a catalog of names and short descriptions, then loads the full Markdown body with the `skill` tool; bodies stay out of the standing system prompt. See the [research SOP skill reference](skills.en.md).

### Explicit Parsing Contract

Document parsing is explicitly submitted by the user from the literature panel for a specific Zotero PDF attachment or public PDF URL, displaying the selected mode and destination before submission.

Parsing jobs are managed by the session job system with progress tracking and cancellation. Successfully parsed Markdown is automatically reused in subsequent searches; if parsing is pending or missing, retrieval directly uses existing full-text indexes or local text extraction. Parsing and local semantic ranking are decoupled, allowing semantic search to be enabled independently.

## Data Flow

```mermaid
graph LR
    U[User] --> P[Literature panel]
    A[Agent] --> T[Model tools]
    P --> LS[zoteroLibrary service]
    T --> S[ctx.zotero core service]
    LS --> S
    S --> Z[Zotero local API]
    Z --> L[Local Zotero library]
    A -.->|session events| HP[Host session projection]
    HP --> TR[Literature trail]
    U --> TR
    A --> X[Scholarly retrieval component] --> E[External scholarly indexes]
    S -.->|read-only lookup| PA[Document parsing component]
    U -.->|explicit attachment or public URL submission| PA
    PA -.->|component authorization and explicit submission| M[MinerU external parsing service]
```

Both primary paths reach the local library through `ctx.zotero`. Agent external scholarly retrieval requires the scholarly component. Explicit user reading of URL attachments is authorized independently by the literature panel. The enrichment flow reuses existing artifacts for normal reads and initiates external requests only when the user explicitly submits a document.

## Four Boundaries

1. **Write safety**: Agent write tools are disabled by default and, when enabled, modify only the personal library (`zotero://user/0/`) after session approval and plan review. User entry points have a separate `userWriteEnabled` setting, and explicit owner Remote submissions from the panel or Reader enter the shared write domain directly.
2. **Network isolation**: Local communication connects to loopback addresses (`127.0.0.1`). Agent scholarly retrieval accesses allowlisted index platforms and public open-access PDF hosts; the literature panel supports downloading existing URL attachments via `allowUrlPdfRead`; both PDF download paths perform public address validation and DNS pinning. HTTPS scholarly open-access PDFs accept the proxy fake-IP placeholder; panel URL PDFs and plain-HTTP PDFs require real public addresses. MinerU document uploads occur only when enrichment is enabled and the user explicitly submits a document, with untrusted dynamic upload URLs verified identically.
3. **Trail scope**: The literature trail displays read tool calls and exports from the current session; writes are recorded on approval cards; external literature enters the trail after being saved to the library.
4. **Scope limits**: The Trash is accessible only in the literature panel; model search tools exclude the Trash. The panel handles local-library browsing and user-submitted Trash restoration, item tag removals, and collection membership changes; the agent handles external literature discovery.

## Typical Workflows

- **Research and verify in chat**: Ask questions in chat → the agent queries the local library and extracts passages with page numbers → switch to the **literature trail** at the top to check search terms and original sources.
- **Browse and cite in the sidebar**: Open the **literature panel** in the right sidebar to browse collections or filter items, and read PDFs; copy BibTeX or CSL citations from the action row, or click "Ask" to send the item into the composer.
- **Find and save external literature**: Have the agent search external indexes and read open-access full text via the scholarly component; save selected papers to the personal library upon confirmation, after which they appear in both the panel and the trail.

## Literature panel navigation rules

Collection pages accumulate within each prefix. Moving between collections and All items in one library preserves query and extra filters by default; panel settings can clear them. Switching libraries or opening Trash always clears them while preserving sorting. Re-selecting the current scope preserves the query. Expand controls only expand, names select, and Locate follows the real parent chain.

Explicit user reading of URL PDFs in the library requires the panel's independent permission. It resolves an existing attachment and downloads only after a click. Profile settings and browsing positions are separate: positions belong to the browser, Zotero instance and conversation.

Parsed result pages prepare the complete text and figures together, then replace the document after a successful refresh. The page shows preparation progress and errors.
