// Fails when the published code changed but the version did not, so that every such merge releases itself.
// Usage: node scripts/check-version.mjs <base commit>
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const base = process.argv[2]
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const before = JSON.parse(git('show', `${base}:package.json`))
const now = JSON.parse(readFileSync('package.json', 'utf8'))

const published = git('diff', '--name-only', base, '--', 'dist').trim() !== ''
  || ['dependencies', 'bin', 'exports', 'engines'].some((key) => JSON.stringify(before[key]) !== JSON.stringify(now[key]))
const parts = (version) => version.split('.').map(Number)
const [a, b] = [parts(before.version), parts(now.version)]
const first = b.findIndex((part, i) => part !== a[i])
const newer = first >= 0 && b[first] > a[first]

if (now.version !== before.version && !newer) {
  console.error(`::error::The version went back from ${before.version} to ${now.version}.`)
  process.exitCode = 1
} else if (published && !newer) {
  console.error(`::error::The published code changed, but the version is still ${now.version}. `
    + 'Run `npm run bump` (fix) or `npm run bump:minor` (new command, tool or option) and commit the result.')
  process.exitCode = 1
} else {
  console.log(newer ? `${before.version} -> ${now.version}: the merge publishes it.` : 'No published code changed; no release needed.')
}
