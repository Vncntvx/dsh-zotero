/**
 * Reject registry tarballs that a lockfile would fetch from a mirror.
 *
 * `npm ci` installs strictly by `resolved`: a mirror host makes the install
 * depend on that mirror's availability and byte supply, while `integrity` still
 * checks each tarball. Only `registry.npmjs.org` is canonical for this repository.
 * Both the package lockfile and the release-smoke consumer lockfile are checked.
 *
 * Usage:
 *   node scripts/lockfile-hosts.mjs   # 0 canonical, 2 mirror resolutions found
 */

import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { lockfileOffenders, REPOSITORY_LOCKFILES } from './shared/lockfile.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const offenders = lockfileOffenders(
  REPOSITORY_LOCKFILES.map((file) => ({
    file,
    lock: JSON.parse(readFileSync(join(root, file), 'utf8')),
  })),
)

if (offenders.length > 0) {
  for (const file of REPOSITORY_LOCKFILES) {
    const inFile = offenders.filter((offender) => offender.file === file)
    if (inFile.length === 0) continue
    const hosts = [...new Set(inFile.map(({ resolved }) => new URL(resolved).host))]
    console.error(
      `${file} resolves ${inFile.length} tarball(s) from ${hosts.join(', ')}; only https://registry.npmjs.org is canonical.`,
    )
    for (const { path, resolved } of inFile.slice(0, 20)) console.error(`  ${path}: ${resolved}`)
    if (inFile.length > 20) console.error(`  … ${inFile.length - 20} more`)
  }
  console.error(
    'Rewrite the lockfile without a mirror override: npm install --package-lock-only --registry=https://registry.npmjs.org',
  )
  console.error('For the consumer fixture add: --prefix tests/fixtures/dsh-cli-consumer')
  process.exit(2)
}

console.log(
  `lockfile hosts ok: ${REPOSITORY_LOCKFILES.length} lockfiles resolve every tarball from https://registry.npmjs.org`,
)
