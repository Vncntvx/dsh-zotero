<div align="center">

# dsh-zotero

<img
  src="docs/images/readme/project-overview.en.svg"
  alt="dsh-zotero research workbench from Zotero tool calls to the session Literature Trail, with the Literature panel and an optional Document Reader for opening attachments and verifying passages"
/>
<p align="center">
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&amp;logo=deepseek&amp;logoColor=white" alt="powered by dsh" style="max-width:100%;"></a>
  <a href="https://www.npmjs.com/package/dsh-zotero"><img src="https://img.shields.io/npm/v/dsh-zotero" alt="npm version" style="max-width:100%;"></a>
  <a href="https://www.npmjs.com/package/dsh-zotero"><img src="https://img.shields.io/npm/dm/dsh-zotero" alt="npm downloads" style="max-width:100%;"></a>
  <a href="https://www.npmjs.com/package/dsh-zotero"><img src="https://img.shields.io/npm/l/dsh-zotero" alt="license" style="max-width:100%;"></a>
  <a href="https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.4.0-alpha.1"><img src="https://img.shields.io/badge/dsh-0.4.0--alpha.1-blue" alt="dsh version" style="max-width:100%;"></a>
  <a href="https://awesome-dsh-plugin.com"><img src="https://awesome-dsh-plugin.com/badge.svg" alt="Awesome DSH Plugin"></a>
  <a href="https://github.com/hashgraph-online/hol-guard"><img src="https://img.shields.io/badge/HOL%20Guard-passing-00a67e" alt="HOL Guard Scanner"></a>
</p>
</div>

<p align="center">
  <a href="README.md"><b>中文</b></a> · <b>English</b>
</p>

<p align="center">
  <a href="#the-research-workbench-in-practice">The research workbench in practice</a> ·
  <a href="#features">Features</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#tools">Tools</a> ·
  <a href="#documentation">Documentation</a> ·
  <a href="#license">License</a>
</p>

**dsh-zotero is a research workbench plugin for DeepSeek Harness that aims to make AI agents research collaborators.** The agent starts with your local Zotero library and helps you find and read papers, synthesize evidence, and cite sources you can verify. You can review the evidence and the agent's work, and decide how to use the results.

Use the literature trail to check the search scope, passages, and skipped sources. In the literature panel, browse collections, read PDFs, and copy citations.

The agent selects and loads research SOPs during the session for single-paper digests, evidence synthesis, manuscript reference audits, and library governance. With scholarly retrieval enabled, it can also survey a topic across indexes, trace citation networks, and verify references.

## The research workbench in practice

**Find papers for a research question.** Given a question about the origins of the Transformer, the agent searches the local library and traces each paper's contribution over time using the retrieved evidence. Passages taken from abstracts are labelled as such.

| Question and search                                                                                    | Evidence and conclusion                                                                          |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| ![Agent searches the local Zotero library and shows hit counts](docs/images/readme/chat-search.en.svg) | ![Abstract evidence and a timeline of Transformer papers](docs/images/readme/chat-answer.en.svg) |

**Locate original passages and equations.** In a follow-up on attention, the agent retrieves definitions and equations from the PDF and cites the section and chunk where they appear. Passages from Zotero annotations keep their page labels.

| Question and provenance                                                                              | Definitions and formulas                                                                                                   |
| ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| ![Multi-head attention question with PDF provenance](docs/images/readme/chat-formulas-prompt.en.svg) | ![Quoted attention definitions and the scaled dot-product attention equation](docs/images/readme/chat-formulas-def.en.svg) |

**Check the evidence and export citations.** Open the literature trail at the top of the session to review the passages, annotations, search origins, full-text coverage, and skipped sources. The export view groups the session's BibTeX and citations by format, deduplicates them, and offers copy and download.

| Trail item inspector                                                                                            | Export summary                                                                          |
| --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![GPT-3 evidence and search origins in the session literature trail](docs/images/readme/trail-inspector.en.svg) | ![Three BibTeX exports in the literature trail](docs/images/readme/trail-export.en.svg) |

**Continue reading in the literature panel.** Browse Zotero collections, items, and details alongside the conversation. Open an attachment, copy a citation or BibTeX, or insert a reference to a selected item into the chat draft.

![Collections, items, and details in the right-hand literature panel](docs/images/readme/panel-full.en.svg)

**Filter the library and open a local PDF.** Filter by title, author, or year, then open a local PDF in its own tab.

| Panel search                                                                                | PDF reading                                                                                  |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| ![One result for diffusion in the literature panel](docs/images/readme/panel-search.en.svg) | ![Attention Is All You Need open in a separate PDF tab](docs/images/readme/panel-pdf.en.svg) |

**Extend a search to scholarly indexes** (optional component). The agent searches arXiv, OpenAlex, Crossref, Semantic Scholar, PubMed, Europe PMC, and DBLP, merging results for the same paper by relevance. It can read open-access full text, trace citation networks, or verify references. An index that did not answer is listed with its reason. Selected papers can be saved to the personal library with approval.

| Question and tool calls                                                                         | Search parameters and results                                                                                           |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| ![Agent scholarly tool calls and index rate limits](docs/images/readme/scholarly-search.en.svg) | ![Reported scholarly search criteria, sources, and representative results](docs/images/readme/scholarly-results.en.svg) |

**Bring a parsed passage into the conversation** (optional component). Before a PDF is submitted, a confirmation card explains that the document will be sent to MinerU. Once parsing finishes, the Markdown full text is available in a tab named after the paper. Select a passage and choose "Explain"; the passage, paper details, and a request to check the quotation go into the conversation draft. Manage parsed docs supports filtering, reparsing, and batch deletion.

| Before submitting                                                                                                             | Reading Markdown                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| ![External service, file limits, and parsing notice in the MinerU submission dialog](docs/images/readme/parse-confirm.en.svg) | ![Parsed full text and abstract in the right-hand tab](docs/images/readme/parsed-markdown.en.svg) |

| Selection Q&A                                                                               | Manage parsed docs                                                                                         |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| ![Selected abstract passage with the Explain menu](docs/images/readme/parsed-select.en.svg) | ![Status filters, full-text index, and item in parse management](docs/images/readme/parsed-manager.en.svg) |

## Features

- **Agent research tools and SOPs**
  - **Search and browsing**: Search by title, author, year, tag, or full text, scoped to the whole library, My Publications, a collection, or a saved search. Browse collection trees, tags, and saved searches, and batch-read known refs.
  - **Passage location**: Pull passages from full text, notes, and annotations for a question, or read a whole document; passages carry their source, annotations keep Zotero page numbers, and the result reports full-text coverage and skipped sources.
  - **Citations and export**: Generate in-text citations or a merged bibliography in CSL styles, and export BibTeX, BibLaTeX, RIS, or CSL-JSON; style and locale follow the configured defaults.
  - **Reconciliation and changes**: Reconcile DOIs, BibTeX keys, or bibliographic fields against the library and get refs, citation keys, confidence, and a field diff; report additions, modifications, and deletions from the library version, with the Trash counted separately.
  - **Research Workflows**: Load one of 18 professional SOPs or five composite workflows according to the task; save artifacts and their evidence locations in the conversation when a handoff is needed.
- **Literature trail (session header)**
  - **Search conditions**: Every call lists its query, scope, mode (metadata or full text), filters, and hit count, with the total and note hits counted separately, so you can check the agent's scope and filters against your intent.
  - **Passage review**: Passages and annotations are grouped by item with source, page number, and coverage, so quotations in the answer can be checked against the original; refused or cancelled calls are recorded too.
  - **Export summary**: Citations and BibTeX from the session are collected across items, split by format, and deduplicated, ready to copy or download for writing; failed exports are listed separately.
- **Literature panel (right sidebar)**
  - **Browsing and filtering**: Switch libraries, expand the collection tree on demand, and open My Publications and the Trash. The item list searches metadata or full text, sorts by several fields, and filters by type, tag, year, and attachment presence.
  - **Details and reading**: View metadata, collections, and tags; attachments, notes, and annotations page independently. With the Document Reader enabled, local PDFs open in its tab, otherwise in the native preview. With `allowUrlPdfRead`, URL attachments already in the library also open.
  - **Journal metrics**: Enable lookups in panel settings and save an EasyScholar key to see metrics such as JCR quartiles, impact factors, CAS quartiles, and Chinese core indexes; list candidates and detail fields are configured separately.
  - **Citations and handoff**: Copy a citation, bibliography, or BibTeX from the action row, or insert references to selected items into the chat draft. The composer's Zotero button and bibliography deliverables open the panel directly.
  - **State restoration**: Per Zotero instance, the panel remembers the selected item, active section, expanded collection branches, scroll position, and child pagination.
  - **Parsed reading**: With the document parsing component enabled, the action row opens a tab named after the paper (full text, figures, selection actions); Manage parsed docs lists every artifact with filters, per-row open or reparse, and batch discard.
- **Optional capabilities (off by default)**
  - **Library writes**: Enabling `writeEnabled` registers 15 Agent write tools for the personal library, covering notes, tags and collection membership, collections, items, saved searches, Trash restore, library-wide tags, and batch operations.
  - **Scholarly retrieval** (`dsh-zotero/scholarly`): The full tool surface has seven tools covering arXiv, OpenAlex, Crossref, Semantic Scholar, PubMed, Europe PMC, and DBLP; `scholarly_save_to_zotero` also requires `writeEnabled`. The tools fuse and deduplicate results, mark what the library already holds, read open-access full text, follow citation networks, fetch authoritative citations from the DOI registry, verify references and retraction status, and save results into the personal library when you ask.
  - **Document parsing** (`dsh-zotero/enrichment`): Enabling the component accepts MinerU document egress for documents you explicitly submit; a parse needs one specific Zotero PDF attachment or public PDF URL, and afterwards ordinary and scholarly full-text reads reuse the Markdown artifact with its figures.
  - **Semantic ranking** (`dsh-zotero/enrichment`): Local semantic ranking runs six CPU-only embedding tiers, fused with BM25 through RRF, and labels each passage lexical, semantic, or hybrid; the tiers can be downloaded, verified, and deleted in settings.
  - **Document Reader** (`dsh-zotero/reader`): Opens local PDFs, HTML snapshots, Markdown, plain text, and Zotero notes in a right-sidebar tab, displays and edits native annotations and notes, and supports selection translation, region capture, citations, and evidence navigation. With `userWriteEnabled` on, Reader can save user-submitted annotations and notes for personal-library attachments directly to Zotero.

For details on interaction patterns, UI roles, and runtime boundaries, see the [product model](docs/product-model.en.md).

## Quick start

### Prerequisites

1. Zotero 7 or newer desktop app installed (writes require Zotero 10).
2. Enable the local API in Zotero: **Settings → Advanced → check "Allow other applications on this computer to communicate with Zotero"**.
3. Install and run a DeepSeek Harness desktop app that matches the plugin. The plugin supports dsh `>=0.4.0-alpha.1 <0.5.0-0`. If the in-app updater has not offered a compatible version, download the installer directly and replace the version in the link as needed:
   - macOS (Apple Silicon): `https://download.deepseek.com/dsh-desk/bin/mac-arm64/deepseek-harness-0.4.0-alpha.1-mac-arm64.dmg`
   - Windows (x64): `https://download.deepseek.com/dsh-desk/bin/win-x64/deepseek-harness-0.4.0-alpha.1-win-x64.exe`

### Desktop app (Plugin Manager)

In the DeepSeek Harness desktop app, open **Plugins** in the sidebar, click **Install Plugin**, and enter the package identifier:

- Latest version (recommended): `dsh-zotero`
- Specific version: `dsh-zotero@1.6.1`
- GitHub stable prebuilt branch (latest tagged release): `github:Vncntvx/dsh-zotero#stable`
- GitHub rolling prebuilt branch (follows main): `github:Vncntvx/dsh-zotero#release`

### Command line

```sh
# Install latest from npm (recommended)
dsh plugin --profile <name> add dsh-zotero

# Install a specific version
dsh plugin --profile <name> add dsh-zotero@<version>

# Install from the GitHub stable prebuilt branch (latest tagged release)
dsh plugin --profile <name> add github:Vncntvx/dsh-zotero#stable

# Install from the GitHub rolling prebuilt branch (follows main)
dsh plugin --profile <name> add github:Vncntvx/dsh-zotero#release
```

Open the **dsh-zotero** details page in the plugin manager to adjust its settings.

> Note: installing directly from the `main` source branch needs a local `prepare` build plus an `allowBuilds` entry for `dsh-zotero` in the profile's `pnpm-workspace.yaml`; the `#stable` / `#release` branches or the npm package skip that step. The WASM runtime behind local semantic search ships inside the plugin, so nothing is installed on demand; download a model in settings — see [Getting Started](docs/getting-started.en.md).

### Your first research task

After installation, open a new conversation and replace `[research topic]` in the prompt with a topic already in your Zotero library. After the agent replies, open the **Literature trail** at the top of the session to check the search scope, passage sources, and exports.

> Find papers on [research topic] in my Zotero library, quote relevant passages with their sources, and export BibTeX.

## Tools

The plugin registers 25 local tools (10 read + 15 write) and 7 scholarly retrieval tools; enabling `dsh-zotero/enrichment` adds 1 parsed-search tool. Agent writes and `userWriteEnabled` owner writes are off by default; both target only the personal library, and each Agent write-tool call needs approval. Scholarly tools follow the `dsh-zotero/scholarly` component.

### Local read tools (10)

| Tool                       | Purpose                                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------------------------- |
| `zotero_search`            | Search papers by title, author, year, tag, or full text, with collection and tag filters                  |
| `zotero_browse`            | Browse the library structure, including the collection tree, tag list, and saved searches                 |
| `zotero_get`               | Read the metadata detail, abstract, attachments, and note list of a single paper                          |
| `zotero_get_batch`         | Read known paper refs in order and report each result independently                                       |
| `zotero_match_references`  | Reconcile DOI, BibTeX, and reference fields against local items                                           |
| `zotero_resolve_ambiguity` | Choose a collection, saved search, reference, or PDF in the host question card                            |
| `zotero_retrieve`          | Find passages relevant to a question in full text, notes, and annotations (annotations keep page numbers) |
| `zotero_changes`           | Check recent additions, modifications, and deletions in the library                                       |
| `zotero_export`            | Generate formatted citations or a bibliography, or export BibTeX, RIS, or CSL JSON                        |
| `zotero_research`          | Record and read research artifacts, sources, and revision history in the session                          |

### Scholarly retrieval tools (7, optional component `dsh-zotero/scholarly`)

| Tool                       | Purpose                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------- |
| `scholarly_search`         | Search across arXiv, OpenAlex, Crossref, S2, PubMed, Europe PMC, and DBLP with RRF fusion         |
| `scholarly_get`            | Retrieve full bibliographic metadata and open-access PDF links for external papers                |
| `scholarly_citations`      | Follow forward citation and backward reference networks                                           |
| `scholarly_read`           | Open-access PDF reading and passage extraction (supports outline, section, and query modes)       |
| `scholarly_cite`           | Fetch authoritative BibTeX, RIS, or formatted citations directly from DOI registration agencies   |
| `scholarly_verify`         | Verify reference list authenticity, DOI matches, and retraction notices against Crossref          |
| `scholarly_save_to_zotero` | Save externally retrieved papers to the personal Zotero library (write operation, needs approval) |

### Parsed-search tool (1, optional component `dsh-zotero/enrichment`)

| Tool                   | Purpose                                                            |
| ---------------------- | ------------------------------------------------------------------ |
| `zotero_search_parsed` | Search parsed Markdown passages and return their source locations. |

The 15 write tools are part of those 25 local tools and cover notes, tags and collection membership, collections, items, saved searches, Trash restore, library-wide tags, and batch operations; see the [tool reference](docs/tools.en.md).

## Documentation

Online documentation: <https://vncntvx.github.io/dsh-zotero/>

### Usage

| Document                                      | Covers                                                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| [Getting started](docs/getting-started.en.md) | Installation, connection verification, and the first task                                                                |
| [Product model](docs/product-model.en.md)     | Two entry points, two UI surfaces, component division, and system boundaries                                             |
| [Features](docs/features.en.md)               | Conversation capabilities, the literature trail, the literature panel, writes, scholarly retrieval, and document parsing |
| [Research skills](docs/skills.en.md)          | 18 professional SOPs and five composite workflows, batching budgets and evidence boundaries                              |
| [Troubleshooting](docs/troubleshooting.en.md) | Common issues, diagnostic steps, and remedies                                                                            |

### Maintenance

| Document                                               | Covers                                                                                  |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| [Architecture](docs/architecture.en.md)                | Data flow, layer responsibilities, component boundaries, and design boundaries          |
| [Tool reference](docs/tools.en.md)                     | Parameters, return values, and error codes for the 25 local tools and 7 scholarly tools |
| [Configuration reference](docs/configuration.en.md)    | Fields, defaults, and hot-reload behavior of each settings namespace                    |
| [Development guide](docs/development.en.md)            | Build, test, debug, and release workflow                                                |
| [Evaluation and admission data](docs/evaluation.en.md) | Parsed-search benchmarks, semantic admission tiers, and live model acceptance results   |

## License

This project is released under the [MIT License](./LICENSE). The bundled onnxruntime Web runtime is MIT-licensed (`assets/onnxruntime/LICENSE`); semantic models download from Hugging Face or its mirror on demand, under the terms on each model page.
