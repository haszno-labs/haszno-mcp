/**
 * Where the stdio server gets its API URL and user credentials from (same rule as the CLI).
 *
 * Environment variables win. The config file is used only when the environment supplies no credential,
 * and its credentials are sent only to the URL of that same file, never to another one named by
 * HASZNO_API_URL.
 */
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { DEFAULT_API_URL } from './http.js'

export interface HasznoConfig {
  apiUrl?: string
  apiKey?: string
  basicAuth?: string
  adminToken?: string
  /** The file these were read from. */
  file?: string
}

/** Without the line break or space that a pasted key often ends with. */
export function cleanKey(key: unknown): string | undefined {
  return typeof key === 'string' ? key.trim() || undefined : undefined
}

/** Read flat config from ~/.config/haszno/config.json with ~/.config/arfutar fallback. */
export function readHasznoConfig(): HasznoConfig {
  const candidates = [
    path.join(os.homedir(), '.config', 'haszno', 'config.json'),
    path.join(os.homedir(), '.config', 'arfutar', 'config.json'),
  ]
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        return { ...(JSON.parse(fs.readFileSync(file, 'utf8')) as HasznoConfig | null), file }
      }
    } catch {
      // ignore malformed config
    }
  }
  return {}
}

/** True when both name the same server; an unset URL means the default one. */
export function sameApiUrl(a: string | undefined, b: string | undefined): boolean {
  const normalize = (url: string | undefined) => (url || DEFAULT_API_URL).replace(/\/+$/, '')
  return normalize(a) === normalize(b)
}

export function resolveConnection(
  env: NodeJS.ProcessEnv,
  readConfig: () => HasznoConfig = readHasznoConfig,
): { apiKey?: string; basicAuth?: string; apiUrl?: string; withheld?: boolean; keySource?: string } {
  // HASZNO_API_TOKEN (per-shop token) wins over the older key variables, as documented in the README.
  const apiKey = [env['HASZNO_API_TOKEN'], env['HASZNO_API_KEY'], env['ARFUTAR_API_KEY']].map(cleanKey).find(Boolean)
  const basicAuth = env['HASZNO_BASIC'] || env['ARFUTAR_BASIC'] || undefined
  const envUrl = env['HASZNO_API_URL'] || env['ARFUTAR_API_URL'] || undefined
  if (apiKey || basicAuth) return { apiKey, basicAuth, apiUrl: envUrl }

  const config = readConfig()
  const apiUrl = envUrl ?? (config.apiUrl || undefined)
  if (!sameApiUrl(apiUrl, config.apiUrl)) return { apiUrl, withheld: !!(config.apiKey || config.basicAuth) }
  const savedKey = cleanKey(config.apiKey)
  return { apiKey: savedKey, basicAuth: config.basicAuth, apiUrl, keySource: savedKey && config.file }
}
