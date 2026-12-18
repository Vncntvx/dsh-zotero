/** Release branch guard and workflow dependency contracts. */

import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { load } from 'js-yaml'
import { expect, it } from 'vitest'
import { withTempDir } from '../../helpers/temp-dir.js'
import {
  assertReleaseAdvance,
  assertReleaseSource,
  assertReleaseTarget,
  isMergeBaseNonAncestor,
} from '../../../scripts/release-branch-guard.mjs'

function readReleaseWorkflow() {
  return readFileSync(
    new URL('../../../.github/workflows/release-branch.yml', import.meta.url),
    'utf8',
  )
}

function readPrebuiltWorkflow() {
  return readFileSync(new URL('../../../.github/workflows/prebuilt.yml', import.meta.url), 'utf8')
}

function installMatrixSteps() {
  const workflow = load(readReleaseWorkflow()) as {
    jobs: Record<
      string,
      { steps: { uses?: string; with?: Record<string, string>; run?: string; if?: string }[] }
    >
  }
  return workflow.jobs['web-composition']!.steps
}

it('treats only merge-base exit status 1 as an expected non-ancestor result', () => {
  expect(isMergeBaseNonAncestor({ status: 1 })).toBe(true)
  expect(isMergeBaseNonAncestor({ status: 0 })).toBe(false)
  expect(isMergeBaseNonAncestor({ status: 128 })).toBe(false)
  expect(isMergeBaseNonAncestor(new Error('git unavailable'))).toBe(false)
})

it('rejects a source SHA drift before a release ref can move', () => {
  expect(() =>
    assertReleaseSource({ actualSha: 'actual', expectedSha: 'checked', status: '' }),
  ).toThrow('does not match checked source')
})

it('rejects tracked worktree changes before a release ref can move', () => {
  expect(() =>
    assertReleaseSource({
      actualSha: 'checked',
      expectedSha: 'checked',
      status: ' M src/index.ts',
    }),
  ).toThrow('dirty worktree')
})

it('starts the release workflow only on version tag pushes', () => {
  expect(load(readReleaseWorkflow())).toHaveProperty('on', { push: { tags: ['v*'] } })
})

it('runs the install discovery smoke for every PR and main push without path filters', () => {
  const text = readFileSync(
    new URL('../../../.github/workflows/scanner.yml', import.meta.url),
    'utf8',
  )
  const workflow = load(text) as {
    on: unknown
    jobs: Record<string, { needs?: string; 'timeout-minutes'?: number; 'runs-on'?: string }>
  }
  expect(workflow.on).toEqual({ pull_request: null, push: { branches: ['main'] } })
  expect(text).not.toContain('paths:')
  const discovery = workflow.jobs['discovery']!
  expect(discovery.needs).toBe('contracts')
  expect(discovery['runs-on']).toBe('ubuntu-latest')
  expect(discovery['timeout-minutes']).toBe(15)
  expect(text).toContain('node scripts/harness-toolchain.mjs')
  expect(text).toContain('smoke:discovery -- --install-only')
  expect(text).toContain('persist-credentials: false')
})

it('builds the prebuilt release branch on main pushes and manual dispatches only', () => {
  expect(load(readPrebuiltWorkflow())).toHaveProperty('on', {
    push: { branches: ['main'] },
    workflow_dispatch: null,
  })
})

it('publishes the verified prebuilt artifact with the release push token', () => {
  const workflow = load(readPrebuiltWorkflow()) as {
    jobs: Record<
      string,
      {
        permissions?: Record<string, string>
        steps: { run?: string; env?: Record<string, string> }[]
      }
    >
  }
  const job = workflow.jobs['prebuilt']!
  expect(job.permissions).toEqual({ contents: 'write' })
  const runs = job.steps.map((step) => step.run ?? '')
  expect(runs).toContain('npm run build')
  expect(runs.some((run) => run.includes('scripts/release-artifact.mjs --out'))).toBe(true)
  const publish = job.steps.find((step) =>
    step.run?.includes('scripts/publish-release-branch.mjs --push'),
  )
  expect(publish?.run).toContain('--branch release')
  expect(publish?.run).toContain('--artifact "$RUNNER_TEMP/release-artifact"')
  expect(publish?.env).toEqual({ RELEASE_PUSH_TOKEN: '${{ github.token }}' })
})

it('keeps publishing behind both mandatory release jobs', () => {
  const workflow = readReleaseWorkflow()
  expect(workflow).toContain('quality-gate:')
  expect(workflow).toContain('web-composition:')
  expect(workflow).toMatch(/publish:[\s\S]*needs:\n\s+- quality-gate\n\s+- web-composition/)
  expect(workflow).toContain('npm run release:check')
  expect(workflow).toContain('npm run smoke:web-composition')
  // The smoke needs a dsh CLI; CI has no sibling checkout, so the job installs
  // the published CLI from an isolated consumer lockfile at the pinned version.
  expect(workflow).toContain('node scripts/harness-toolchain.mjs')
  const publish = workflow.slice(workflow.indexOf('  publish:'))
  expect(publish).not.toMatch(/npm (?:ci|install|run build)/)
  expect(publish).toContain('--branch stable')
  expect(publish).toContain('--artifact "$RUNNER_TEMP/release-artifact"')
  expect(publish).toContain('RELEASE_PUSH_TOKEN: ${{ github.token }}')
  expect(workflow).toContain('persist-credentials: false')
  expect(workflow).toContain('needs: quality-gate')
  expect(workflow).toContain('--tarball "$tarball"')
})

it('gates npm publication on a version tag with OIDC and the verified artifact', () => {
  const workflow = readReleaseWorkflow()
  const start = workflow.indexOf('  npm-release:')
  expect(start).toBeGreaterThanOrEqual(0)
  const job = workflow.slice(start, workflow.indexOf('  publish:', start))
  expect(job).toContain("if: github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')")
  expect(job).toContain('id-token: write')
  expect(job).toContain('contents: read')
  expect(job).toContain('needs:\n      - quality-gate\n      - web-composition')
  // OIDC mints short-lived publish tokens instead of stored credentials.
  expect(job).not.toMatch(/NPM_TOKEN|NODE_AUTH_TOKEN|secrets\./)
  expect(job).toContain('registry-url:')
  expect(job).toContain('package-manager-cache: false')
  expect(job).toContain('--verify')
  expect(job).toContain('npm publish "$TARBALL" --access public --tag "$NPM_DIST_TAG"')
  expect(job).toContain("if: env.PUBLISH_NEEDED == 'true'")
  expect(job).toContain('scripts/npm-registry.mjs --check')
  expect(job).not.toContain('scripts/npm-registry.mjs --verify')
  expect(job).not.toMatch(/npm (?:ci|install|run build)/)
})

it('delays public verification after a successful tag release and reuses its verified artifact', () => {
  const workflow = readFileSync(
    new URL('../../../.github/workflows/verify-npm-release.yml', import.meta.url),
    'utf8',
  )
  expect(load(workflow)).toHaveProperty('on.workflow_run', {
    workflows: ['Update Release Branch'],
    types: ['completed'],
  })
  const job = workflow.slice(workflow.indexOf('  verify-npm-release:'))
  expect(job).toContain("github.event.workflow_run.conclusion == 'success'")
  expect(job).toContain("github.event.workflow_run.event == 'push'")
  expect(job).toContain('github.event.workflow_run.head_repository.full_name == github.repository')
  expect(job).toContain("github.event.workflow_run.path == '.github/workflows/release-branch.yml'")
  expect(job).toContain('environment: npm-publication')
  expect(job).toContain('timeout-minutes: 15')
  expect(job).toContain('contents: write')
  expect(job).toContain('actions: read')
  expect(job).toContain("name: release-artifact-${{ github.event.workflow_run['head_sha'] }}")
  expect(job).toContain('run-id: ${{ github.event.workflow_run.id }}')
  expect(job).toContain("RELEASE_SOURCE: ${{ github.event.workflow_run['head_sha'] }}")
  expect(job).toContain("RELEASE_TAG: ${{ github.event.workflow_run['head_branch'] }}")
  // The verification scripts must come from the tag's own commit, not from
  // whatever the default branch carries when the delayed run fires.
  expect(job).toContain("ref: ${{ github.event.workflow_run['head_sha'] }}")
  expect(job).toContain('git rev-parse "refs/tags/$tag^{commit}"')
  expect(job).toContain('release_flags+=(--prerelease --latest=false)')
  expect(job).toContain('"${release_flags[@]}"')
  expect(job).toContain('scripts/npm-registry.mjs --verify')
  expect(job.indexOf('scripts/npm-registry.mjs --verify')).toBeLessThan(
    job.indexOf('gh release create'),
  )
  expect(job).toContain('gh release create')
  expect(job).not.toMatch(/id-token:|npm (?:publish|ci|install|run build)/)
})

it.each([
  ['1.3.0', 'latest'],
  ['1.3.0-alpha.1', 'alpha'],
  ['1.3.0-beta.2', 'beta'],
  ['1.3.0-rc.1', 'rc'],
  ['1.3.0-1', 'next'],
  ['1.3.0-latest.1', 'next'],
])('selects the publication channel for %s', async (version, distTag) => {
  const workflow = load(readReleaseWorkflow()) as {
    jobs: Record<string, { steps: { name?: string; run?: string }[] }>
  }
  const script = workflow.jobs['npm-release']!.steps.find(
    (step) => step.name === 'Select publication channel',
  )!.run!
  await withTempDir(async (root) => {
    const envFile = join(root, 'github-env')
    execFileSync('bash', ['-e', '-o', 'pipefail', '-c', script], {
      env: { ...process.env, VERSION: version, GITHUB_ENV: envFile },
    })
    expect(readFileSync(envFile, 'utf8')).toBe(`NPM_DIST_TAG=${distTag}\n`)
  })
})

it('installs the same artifact on all desktop platforms before publication', () => {
  const workflow = readReleaseWorkflow()
  const job = workflow.slice(
    workflow.indexOf('  web-composition:'),
    workflow.indexOf('  npm-release:'),
  )
  expect(job).toContain('os: [ubuntu-latest, macos-latest, windows-latest]')
  expect(job).toContain('fail-fast: false')
  expect(job).toContain('node scripts/harness-toolchain.mjs')
  expect(job).toContain('--install-only --tarball "$tarball"')
  expect(job).toContain('DSH_CLI: ${{ steps.harness-toolchain.outputs.dsh-cli }}')
  expect(job).toContain('--dsh "$DSH_CLI"')
  expect(job).toContain('if: failure()')
  expect(job).not.toContain('--ignore-scripts --tarball')
})

it('keys the install matrix npm cache on both dependency locks', () => {
  const setup = installMatrixSteps().find((step) => step.uses?.startsWith('actions/setup-node@'))
  expect(setup?.with).toMatchObject({
    cache: 'npm',
    'cache-dependency-path':
      'package-lock.json\ntests/fixtures/dsh-cli-consumer/package-lock.json\n',
  })
})

it('tests the installed Reader PDF runtime on all desktop platforms', () => {
  const steps = installMatrixSteps()
  const install = steps.find((step) => step.run === 'npm ci --ignore-scripts')
  const browsers = steps.find((step) => step.run?.includes('npx playwright install'))
  const smoke = steps.find((step) => step.run?.includes('lib/client.reader-pdf.js'))
  expect(install).toEqual(expect.objectContaining({ run: 'npm ci --ignore-scripts' }))
  expect(install?.if).toBeUndefined()
  expect(browsers?.run).toContain('npx playwright install --with-deps chromium firefox webkit')
  expect(browsers?.run).toContain('npx playwright install chromium')
  expect(smoke?.if).toBeUndefined()
  expect(smoke?.run).toContain('profiles/web/node_modules/dsh-zotero/lib/client.reader-pdf.js')
  for (const browser of ['chromium', 'firefox', 'webkit'])
    expect(smoke?.run).toContain(
      `READER_PDF_BROWSER=${browser} npm run smoke:reader-pdf -- "$reader_chunk"`,
    )
})

it.each([
  { branch: 'release', remote: 'origin', remoteUrl: 'https://github.com/Vncntvx/dsh-zotero' },
  { branch: 'release', remote: 'origin', remoteUrl: 'https://github.com/Vncntvx/dsh-zotero.git' },
  { branch: 'release', remote: 'origin', remoteUrl: 'https://github.com/Vncntvx/dsh-zotero/' },
  { branch: 'release', remote: 'origin', remoteUrl: 'https://github.com/Vncntvx/dsh-zotero.git/' },
  { branch: 'release', remote: 'origin', remoteUrl: 'git@github.com:Vncntvx/dsh-zotero' },
  { branch: 'release', remote: 'origin', remoteUrl: 'git@github.com:Vncntvx/dsh-zotero.git' },
  { branch: 'release', remote: 'origin', remoteUrl: 'ssh://git@github.com/Vncntvx/dsh-zotero' },
  { branch: 'release', remote: 'origin', remoteUrl: 'ssh://git@github.com/Vncntvx/dsh-zotero.git' },
  { branch: 'stable', remote: 'origin', remoteUrl: 'https://github.com/Vncntvx/dsh-zotero' },
  { branch: 'stable', remote: 'origin', remoteUrl: 'git@github.com:Vncntvx/dsh-zotero.git' },
  { branch: 'stable', remote: 'origin', remoteUrl: 'ssh://git@github.com/Vncntvx/dsh-zotero' },
])('accepts a reviewed canonical release target: $branch $remote $remoteUrl', (target) => {
  expect(() => assertReleaseTarget(target)).not.toThrow()
})

it.each([
  { branch: 'main', remote: 'origin', remoteUrl: 'https://github.com/Vncntvx/dsh-zotero.git' },
  {
    branch: 'release-tag',
    remote: 'origin',
    remoteUrl: 'https://github.com/Vncntvx/dsh-zotero.git',
  },
  { branch: 'stable', remote: 'fork', remoteUrl: 'https://github.com/Vncntvx/dsh-zotero.git' },
  { branch: 'release', remote: 'fork', remoteUrl: 'https://github.com/Vncntvx/dsh-zotero.git' },
  { branch: 'release', remote: 'origin', remoteUrl: 'https://github.com/attacker/dsh-zotero.git' },
])('refuses an unreviewed release target: $branch $remote $remoteUrl', (target) => {
  expect(() => assertReleaseTarget(target)).toThrow()
})

it('accepts a forward source change but refuses history rollback and rebuilt source bytes', () => {
  const previous = { sourceSha: 'old', artifactDigest: 'old-bytes' }
  const request = {
    branch: 'release',
    sourceSha: 'new',
    mainSha: 'new',
    previous,
    sourceDescendsFromPrevious: true,
    mainDescendsFromSource: true,
    artifactDigest: 'new-bytes',
  }
  expect(() => assertReleaseAdvance(request)).not.toThrow()
  expect(() =>
    assertReleaseAdvance({
      ...request,
      sourceSha: 'side',
      sourceDescendsFromPrevious: false,
      mainDescendsFromSource: false,
    }),
  ).toThrow('backwards')
  expect(() => assertReleaseAdvance({ ...request, sourceSha: 'old' })).toThrow(
    'different release bytes',
  )
  expect(() =>
    assertReleaseAdvance({ ...request, previous: undefined, sourceSha: 'stale' }),
  ).toThrow('current main')
})

it('reinitializes the rolling channel from rewritten main but keeps stable monotonic', () => {
  const rewritten = {
    branch: 'release',
    sourceSha: 'rewritten',
    mainSha: 'rewritten',
    previous: { sourceSha: 'old', artifactDigest: 'old-bytes' },
    sourceDescendsFromPrevious: false,
    mainDescendsFromSource: true,
    artifactDigest: 'new-bytes',
  }
  expect(() => assertReleaseAdvance(rewritten)).not.toThrow()
  expect(() => assertReleaseAdvance({ ...rewritten, branch: 'stable' })).toThrow('backwards')
  expect(() =>
    assertReleaseAdvance({ ...rewritten, sourceSha: 'side', mainSha: 'rewritten' }),
  ).toThrow('backwards')
})

it('initializes the stable channel from main history and the rolling channel from main tip', () => {
  const first = {
    branch: 'stable',
    sourceSha: 'tag',
    mainSha: 'tip',
    previous: undefined,
    sourceDescendsFromPrevious: false,
    mainDescendsFromSource: true,
    artifactDigest: 'bytes',
  }
  expect(() => assertReleaseAdvance(first)).not.toThrow()
  expect(() => assertReleaseAdvance({ ...first, mainDescendsFromSource: false })).toThrow(
    'main history',
  )
  expect(() => assertReleaseAdvance({ ...first, branch: 'release' })).toThrow('current main')
  expect(() => assertReleaseAdvance({ ...first, branch: 'nightly' })).toThrow('Unknown')
})

it('keeps the upstream-health workflow resilient to direct dependency drift', () => {
  const workflow = readFileSync(
    new URL('../../../.github/workflows/upstream-health.yml', import.meta.url),
    'utf8',
  )
  const dependencyStep = workflow.slice(
    workflow.indexOf('- name: Check direct dependency releases'),
    workflow.indexOf('- name: Check upstream registry updates'),
  )
  const registryStep = workflow.slice(workflow.indexOf('- name: Check upstream registry updates'))
  // Dependency drift is informational; the registry comparison must still run
  // after it so a failing deps:check cannot leave the weekly report silent.
  expect(dependencyStep).toContain('continue-on-error: true')
  expect(registryStep).toContain('if: always()')
  expect(registryStep).not.toContain('continue-on-error')
})
