#!/usr/bin/env node
/**
 * Builds the one-click bundle for Claude Desktop: haszno-<version>.mcpb.
 * Usage: node scripts/pack-desktop.mjs
 *
 * The server and its dependencies go into one file, because Claude Desktop installs no packages. The bundled server is
 * started once without a key and must list its tools; only then is it packed.
 */
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'tsup'

const MCPB = '@anthropic-ai/mcpb@2.1.2'
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const dir = mkdtempSync(join(tmpdir(), 'haszno-mcpb-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))

const manifest = {
  manifest_version: '0.3',
  name: 'haszno',
  display_name: 'Haszno',
  version: pkg.version,
  description: 'SEO and market data for Hungary, and the products, prices and orders of your Haszno shop.',
  author: { name: 'Haszno', url: 'https://haszno.com', email: 'support@haszno.com' },
  repository: { type: 'git', url: 'https://github.com/haszno-labs/haszno-mcp.git' },
  homepage: 'https://haszno.com/en/ai-agent',
  support: 'https://github.com/haszno-labs/haszno-mcp/issues',
  privacy_policies: ['https://haszno.com/en/privacy-policy'],
  icon: 'icon.png',
  license: pkg.license,
  keywords: pkg.keywords,
  server: {
    type: 'node',
    entry_point: 'server/index.cjs',
    mcp_config: {
      command: 'node',
      args: ['${__dirname}/server/index.cjs'],
      env: { HASZNO_API_TOKEN: '${user_config.api_token}' },
    },
  },
  tools_generated: true,
  user_config: {
    api_token: {
      type: 'string',
      title: 'Haszno API token',
      description: 'Create it at https://haszno.com/app/api-kulcsok. Read access is enough for SEO data and for looking at your shop.',
      sensitive: true,
      required: true,
    },
  },
  compatibility: { platforms: ['darwin', 'win32', 'linux'], runtimes: { node: '>=20' } },
}

/** Starts the bundled server with an empty home folder and no key, and returns its version and number of tools. */
function start(entry) {
  return new Promise((done, failed) => {
    const child = spawn(process.execPath, [entry], { env: { PATH: process.env.PATH, HOME: dir, USERPROFILE: dir }, stdio: ['pipe', 'pipe', 'inherit'] })
    const timer = setTimeout(() => { child.kill('SIGKILL'); failed(new Error('the bundled server did not answer in 20 s')) }, 20_000)
    child.on('error', failed)
    child.on('exit', (code) => failed(new Error(`the bundled server stopped with exit code ${code}`)))
    const send = (message) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
    let buffer = ''
    let version
    child.stdout.on('data', (chunk) => {
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        const { id, result } = JSON.parse(line)
        if (id === 1) {
          version = result.serverInfo.version
          send({ method: 'notifications/initialized' })
          send({ id: 2, method: 'tools/list', params: {} })
        } else if (id === 2) {
          clearTimeout(timer)
          child.removeAllListeners('exit')
          child.kill()
          done({ version, tools: result.tools.length })
        }
      }
    })
    send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'pack', version: '1' } } })
  })
}

mkdirSync(join(dir, 'server'))
await build({
  config: false, entry: { index: 'src/index.ts' }, format: ['cjs'], outDir: join(dir, 'server'),
  noExternal: [/.*/], platform: 'node', target: 'node20', dts: false, sourcemap: false, silent: true,
})
const { version, tools } = await start(join(dir, 'server', 'index.cjs'))
if (version !== pkg.version || tools === 0) throw new Error(`the bundled server says version ${version} and ${tools} tools`)

writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`)
copyFileSync('desktop/icon.png', join(dir, 'icon.png'))
copyFileSync('LICENSE', join(dir, 'LICENSE'))
const out = resolve(`haszno-${pkg.version}.mcpb`)
const mcpb = (...args) => execFileSync('npx', ['--yes', MCPB, ...args], { stdio: 'inherit' })
mcpb('validate', join(dir, 'manifest.json'))
mcpb('pack', dir, out)
console.log(`${out}: ${tools} tools`)
