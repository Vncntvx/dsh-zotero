# Choosing a test

Use the smallest real assembly that can establish the behavior. Name the condition and observable result. Split by responsibility, not by file length. Parameterize only cases that follow the same path.

- Put pure logic in `unit`, wire behavior in `local` or `scholarly`, input mapping in `tools`, service composition in `host` and visible interactions in `client`. Test a shared failure matrix once. Keep an approval refusal case at every write entry.
- Substitute the external boundary, not the algorithm. Prefer real codecs and public harness types. Use independent expectations for codes, authorization, evidence and format; assert message selection by exported constant elsewhere. Check request order only when it matters.
- Keep setup local until another case needs it. Share minimal typed builders through module `support` or the closest common `helpers`. Start with [server fixtures](helpers/server), [host boot](helpers/lanes/host-lane.ts) and [browser stubs](client/helpers). Keep invalid samples deliberately malformed. Record [provenance](fixtures/README.md); never capture secrets or personal data.
- Wait on [owned promises](helpers/sync.ts), not guessed durations, unless timing is the subject. Restore clocks and globals, settle in-flight work and await disposal of every resource the harness creates. Keep browser shims out of Node tests.
- `npm run lint:hooks` ignores inline ESLint overrides in client code and tests. Fix the dependency or request lifetime instead of suppressing the warning.

Use [layered coverage](../vitest.config.ts) to find missing behaviors, not as a reason to exercise branches. Tighten size baselines when splitting. Recalibrate a coverage floor only for structural changes, recording before/after measurements and preserving scope. Don't retry a flaky test to make it pass.

## Live acceptance

The [600-item cleanup regression](tools/write/metadata-cleanup.spec.ts) uses a mock Local API. The [metadata probe](integration/metadata-probe.ts) runs only inside the double-gated live write suite; follow the [isolated profile procedure](../docs/development.en.md#integration-tests).

Mocks specify expectations; live tests check whether Zotero agrees. Keep both. `npm run test:integration` needs items, two parent-owned PDFs, annotations, tags, collections, a searchable child note under a collected parent, saved searches, versioned children and a readable group library. Use a disposable library for the separate `ZOTERO_WRITE_PROBE=1` write probe. Reader probes need a pinned fixture attachment. See [development](../docs/development.en.md) for browser and release acceptance.
