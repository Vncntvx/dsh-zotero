<p align="right"><a href="getting-started.md"><b>中文</b></a></p>

# Getting Started

dsh-zotero connects your local Zotero library to DeepSeek Harness: the agent searches and studies literature in conversation, you browse the full library in the literature panel, and the literature trail lets you verify the references and source passages used in the session.

## Prerequisites

- Zotero ≥ 7 desktop installed (reads require Zotero ≥ 7; writes require Zotero 10).
- Local API enabled: **Settings → Advanced → check "Allow other applications on this computer to communicate with Zotero"**.
- Node.js `^24.22.3 || >=26.13.1`.
- Host dsh `>=0.2.3-alpha.3 <0.3.0`; for the mapping of earlier versions, see GitHub Releases.

## Installing the Plugin

### Desktop app (Plugin Manager)

In the DeepSeek Harness desktop app under **Plugins** (or **Settings → Plugins**), click **Install Plugin** and enter the package identifier:

- Latest version (recommended): `dsh-zotero`
- Specific version: `dsh-zotero@<version>` (e.g. `dsh-zotero@1.6.0-alpha.1`)
- GitHub stable prebuilt branch (latest tagged release): `github:Vncntvx/dsh-zotero#stable`
- GitHub rolling prebuilt branch (follows main): `github:Vncntvx/dsh-zotero#release`
- GitHub specific tag or commit: `github:Vncntvx/dsh-zotero#v1.6.0-alpha.1` or `github:Vncntvx/dsh-zotero#<commit-hash>`

### Command line

From npm (recommended):

```sh
dsh plugin --profile <profile-name> add dsh-zotero
```

Install a specific version:

```sh
dsh plugin --profile <profile-name> add dsh-zotero@<version>
```

From the GitHub stable prebuilt branch (latest tagged release):

```sh
dsh plugin --profile <profile-name> add github:Vncntvx/dsh-zotero#stable
```

From the GitHub rolling prebuilt branch (follows main):

```sh
dsh plugin --profile <profile-name> add github:Vncntvx/dsh-zotero#release
```

From a local tarball:

```sh
cd dsh-zotero && npm pack
dsh plugin --profile <profile-name> add ./dsh-zotero-*.tgz
```

### Build-script approval at install time

The npm package, the GitHub `#stable` / `#release` branches, and a local tarball install without build approval on pnpm 10 or pnpm 11. An install from the `main` source branch runs a `prepare` build and needs this entry in the profile's `~/.dsh/profiles/<profile-name>/pnpm-workspace.yaml`:

```yaml
allowBuilds:
  dsh-zotero: true # needed only when installing from the GitHub main source branch
```

### The runtime for local semantic search

The WASM runtime behind local semantic search ships inside the plugin (`assets/onnxruntime/<version>/`, MIT-licensed, with its source and SHA-256 recorded in `provenance.json`). Before enabling the feature, download the embedding model in settings. A read without a model fails with `ZOTERO_ENRICHMENT_SEMANTIC_UNAVAILABLE`; turn semantic search off to use BM25.

After installation the plugin mounts under the identifier `zotero`. It takes effect the next time dsh starts; if the current session was created before the plugin loaded, start a new session.

## Verifying Connection

When you enable the plugin, the system probes the local connection automatically. To check it manually, open the **dsh-zotero** detail page in the Harness plugin manager; the service status card at the bottom of the page shows:

- The connection state (connected / unavailable);
- The Zotero version that answered;
- The concrete diagnosis and suggestions while offline.

The refresh button on the status card re-probes at any time. `API version` is the local API version the plugin pins on every request (3); a Zotero build that does not support that version answers with 501.

If the connection fails, check:

1. The Zotero desktop app is running;
2. "Allow other applications on this computer to communicate with Zotero" is checked in Zotero's Advanced preferences panel.

## First task: search and check

Ask in a conversation:

> Find papers about FlashAttention

The agent calls `zotero_search` to query the library and returns matching items. If it needs the content, it goes on to call `zotero_get` for metadata and notes, or `zotero_retrieve` to extract passages for the question.

Then switch to the literature trail tab at the top of the session and check item by item:

- whether the search criteria on the first screen (query, scope, mode, filters) and the hit counts match what you asked;
- whether the passages the agent cited, in the inspector's "Passages", come from annotations, notes, the abstract, or the full-text index, and whether annotations carry page numbers;
- whether the "Exports" section holds the citation text you requested in the conversation.

The literature trail is a read-only view that records completed tool calls and source passages in the current session.

## Opening the literature panel

The literature panel lives in the right sidebar. Make sure both are on:

1. The `dsh-zotero/library` row under "Included components" in the plugin list is enabled (on by default);
2. "Show in right sidebar" (`rightSidebarEnabled`) on the "Library" tab of the settings page is on (on by default).

`webEnabled` in General settings controls the literature trail at the top of the session; `rightSidebarEnabled` controls the literature panel.

Once the panel is open, start with the search box at the top; select an item to see its details in the inspector, and use the action row to copy a citation or read the PDF.

Next: the [product model](product-model.en.md) explores interaction patterns, UI surfaces, and system boundaries, and the [features overview](features.en.md) walks through each capability.
