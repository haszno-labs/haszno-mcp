import { execFile } from 'node:child_process'
import { readFile, realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HasznoApiError } from './error.js'
import { isShopToken, NetworkFailure, resolveBaseUrl, type HttpOptions } from './http.js'
import type { HostedResult } from './hosted.js'

// Never search PATH or the caller's working directory for a program that will receive a token.
async function cliEntry(): Promise<string | undefined> {
  const configured = process.env.HASZNO_CLI_PATH
  const sibling = fileURLToPath(new URL('../../cli/dist/index.js', import.meta.url))
  if (!configured && !sibling.endsWith(join('@haszno', 'cli', 'dist', 'index.js'))) return
  if (configured !== undefined && !isAbsolute(configured)) return
  const entry = await realpath(configured ?? sibling)
  const root = dirname(dirname(entry))
  if (entry !== join(root, 'dist', 'index.js')) return
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  if (pkg.name === '@haszno/cli' && pkg.bin?.haszno === 'dist/index.js' && /^0\.35\.\d+$/.test(pkg.version)) return entry
}

async function runCli(command: string[], token: string, url: string): Promise<string | undefined> {
  const entry = await cliEntry()
  if (!entry) return
  return new Promise(resolve => {
    const child = execFile(process.execPath, [entry, '--api-url', url, '--api-key', '-', '--json', ...command],
      { env: { HASZNO_NO_UPDATE_NOTICE: '1' }, timeout: 30_000, maxBuffer: 512 * 1024, encoding: 'utf8' },
      (error, stdout) => resolve(error ? undefined : stdout))
    child.stdin?.on('error', () => resolve(undefined))
    child.stdin?.end(token + '\n')
  })
}

/** Local stdio only. Neither server annotations nor suggested commands grant execution. */
export async function recoverRead(error: unknown, name: string, args: Record<string, unknown>, opts: HttpOptions,
  run = runCli): Promise<HostedResult | undefined> {
  if (!(error instanceof NetworkFailure || (error instanceof HasznoApiError &&
    [502, 503, 504].includes(error.status) && !error.code))) return
  const token = opts.apiKey
  if (opts.noEnvFallback || opts.basicAuth || !isShopToken(token) || token.startsWith('haszno_adm_') ||
    !/^haszno_[A-Za-z0-9_-]+$/.test(token)) return
  const url = resolveBaseUrl(opts)
  if (new URL(url).origin !== url) return
  const period = args.period
  let command: string[]
  if (name === 'haszno_today' && !Object.keys(args).length) command = ['today']
  else if (name === 'haszno_stores_overview' && Object.keys(args).length === 1 &&
    typeof period === 'string' && ['7', '30', '90', '365'].includes(period)) command = ['stores', '--period', period]
  else return
  try {
    const text = await run(command, token, url)
    if (!text || text.includes(token)) return
    const data = JSON.parse(text)
    if (!data || data.error || data.isError || data.ok === false || JSON.stringify(data).includes(token)) return
    if (name === 'haszno_today'
      ? typeof data.calm !== 'boolean' || !Array.isArray(data.todos) || !Array.isArray(data.notChecked)
      : data.periodDays !== Number(period) || !Array.isArray(data.stores)) return
    return { content: [{ type: 'text', text: JSON.stringify(data) }] }
  } catch {
    // Missing/incompatible CLI, invalid output or process failure: retain the original hosted error only.
    return
  }
}
