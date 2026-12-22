import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const script = resolve('scripts/check-version.mjs')
let repo: string

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: repo })
function commit(version: string, code: string, extra: object = {}) {
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ version, type: 'module', ...extra }, null, 2))
  writeFileSync(join(repo, 'dist/index.js'), code)
  git('add', '-A')
  git('commit', '-q', '--allow-empty', '-m', version)
}
const check = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { cwd: repo }).status

describe('check-version', () => {
  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'check-version-'))
    mkdirSync(join(repo, 'dist'))
    git('init', '-q')
    commit('0.9.0', 'a')
  })
  afterEach(() => rmSync(repo, { recursive: true, force: true }))

  it.each([
    ['changed code, same version', '0.9.0', 'b', {}, 1],
    ['changed dependency, same version', '0.9.0', 'a', { dependencies: { zod: '4' } }, 1],
    ['changed code, older version', '0.8.9', 'b', {}, 1],
    ['changed code, patch', '0.9.1', 'b', {}, 0],
    ['changed code, minor', '0.10.0', 'b', {}, 0],
    ['no published change', '0.9.0', 'a', { scripts: { x: 'y' } }, 0],
  ])('pull request: %s', (_name, version, code, extra, status) => {
    commit(version, code, extra)
    expect(check('HEAD^1')).toBe(status)
  })

  it('main: keeps failing while code was merged under an already used version', () => {
    commit('0.9.1', 'b')
    expect(check()).toBe(0)
    commit('0.9.1', 'c')
    expect(check()).toBe(1)
    commit('0.9.1', 'c', { scripts: { x: 'y' } })
    expect(check()).toBe(1)
    commit('0.9.2', 'c')
    expect(check()).toBe(0)
  })
})
