/**
 * Low-level fetch wrapper — the ONLY place HTTP calls happen in the client.
 *
 * Authentication is dual-mode:
 *   - Shop API token (starts with "haszno_"): Authorization: Bearer <token>
 *     Accepted from HASZNO_API_TOKEN (preferred), HASZNO_API_KEY, ARFUTAR_API_KEY, or opts.apiKey.
 *   - Non-prefixed API key: x-api-key header (unchanged legacy behaviour).
 *   - HTTP Basic ("user:password"): Authorization: Basic <base64> (unchanged).
 *
 * The haszno_ prefix is the token's shape, not a scope selection — any key that
 * starts with "haszno_" is a shop Bearer token; everything else is a legacy key.
 *
 * Never logs or exposes credentials.
 *
 * Retries (max 3 attempts, exponential back-off):
 *   - GET/HEAD: network error, timeout, 5xx and 429.
 *   - Writes: 429 only (the server refused the request). A lost answer or a 5xx may mean the write
 *     already ran, so it is never repeated; the error says the outcome has to be checked first.
 *   - A Retry-After of at most 10 s replaces the back-off delay.
 */
import { HasznoApiError, docsUrl } from './error.js'
import { currentToolName } from './tool-context.js'
import { USER_AGENT } from '../version.js'

/** Prefix that server-issued shop API tokens always carry. */
export const SHOP_TOKEN_PREFIX = 'haszno_'

/** Returns true when `key` is a server-issued shop API token. */
export function isShopToken(key: string | undefined): key is string {
  return !!key?.startsWith(SHOP_TOKEN_PREFIX)
}

export interface HttpOptions {
  baseUrl?: string
  apiKey?: string
  basicAuth?: string
  /** fetch implementation; defaults to global fetch */
  fetch?: typeof fetch
  /** initial retry delay ms (doubles each attempt) */
  retryDelayMs?: number
  /** max retry attempts */
  maxRetries?: number
  /** request timeout ms */
  timeoutMs?: number
  /**
   * When true, disables ALL process.env fallbacks for auth credentials and baseUrl.
   * Required for hosted/remote MCP endpoints where every credential must be supplied
   * explicitly in opts — never read from the host server's environment.
   */
  noEnvFallback?: boolean
}

function buildAuthHeader(opts: HttpOptions): Record<string, string> {
  // Priority: explicit opts.apiKey > HASZNO_API_TOKEN (new, preferred for shop tokens) >
  //           HASZNO_API_KEY > ARFUTAR_API_KEY (legacy).
  // When noEnvFallback is true only opts.apiKey is used — env vars are never read.
  // Never print credentials.
  const key = opts.noEnvFallback
    ? opts.apiKey
    : (opts.apiKey ??
       process.env['HASZNO_API_TOKEN'] ??
       process.env['HASZNO_API_KEY'] ??
       process.env['ARFUTAR_API_KEY'])

  if (key) {
    // Shop API token → Bearer; any other key → x-api-key (legacy behaviour unchanged).
    if (isShopToken(key)) return { Authorization: `Bearer ${key}` }
    return { 'x-api-key': key }
  }

  const basic = opts.noEnvFallback
    ? opts.basicAuth
    : (opts.basicAuth ?? process.env['HASZNO_BASIC'] ?? process.env['ARFUTAR_BASIC'])
  if (basic) {
    const encoded = Buffer.from(basic).toString('base64')
    return { Authorization: `Basic ${encoded}` }
  }
  return {}
}

async function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

const MAX_RETRY_AFTER_MS = 10_000

export const UNCERTAIN_WRITE =
  'A művelet eredménye bizonytalan: lehet, hogy a szerveren lefutott. Ismétlés előtt ellenőrizd egy olvasó művelettel.'

function isRead(method: string): boolean {
  return method === 'GET' || method === 'HEAD'
}

/** The error of a write whose answer never arrived. */
export function lostWriteError(cause: unknown): Error {
  return new Error(`Network error: ${String(cause)} — ${UNCERTAIN_WRITE}`)
}

/** Builds the error of a >= 400 answer from the API error envelope. */
export function apiError(method: string, response: Response, body: string): HasznoApiError {
  let json: { error?: string; message?: string; code?: string; requestId?: string; docs?: unknown } = {}
  try {
    json = (JSON.parse(body) as typeof json | null) ?? {}
  } catch {
    // not JSON — keep the generic message
  }
  // The Data API (/api/data/v1) answers with `message`, every other route with `error`.
  let message = json.error || json.message || `HTTP ${response.status}`
  if (!isRead(method) && response.status >= 500) message += ` — ${UNCERTAIN_WRITE}`
  return new HasznoApiError(
    response.status,
    message,
    json.code || undefined,
    json.requestId || (response.headers.get('x-request-id') ?? undefined),
    docsUrl(json.docs),
  )
}

/** Retry-After (seconds or HTTP date) in ms, only when it is short enough to wait for. */
function retryAfterMs(response: Response): number | undefined {
  const value = response.headers.get('retry-after')?.trim()
  if (!value) return undefined
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Math.max(0, Date.parse(value) - Date.now())
  return ms <= MAX_RETRY_AFTER_MS ? ms : undefined
}

export async function request<T>(
  method: string,
  path: string,
  body: unknown,
  opts: HttpOptions,
): Promise<T> {
  const baseUrl = (
    opts.baseUrl ??
    (opts.noEnvFallback ? undefined : (process.env['HASZNO_API_URL'] ?? process.env['ARFUTAR_API_URL'])) ??
    'https://haszno.com'
  ).replace(/\/$/, '')
  const url = `${baseUrl}${path}`
  const fetchFn = opts.fetch ?? fetch

  const maxRetries = opts.maxRetries ?? 3
  const retryDelayMs = opts.retryDelayMs ?? 500
  const timeoutMs = opts.timeoutMs ?? 30_000

  const toolName = currentToolName()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'User-Agent': USER_AGENT,
    ...buildAuthHeader(opts),
    ...(toolName ? { 'X-Haszno-Tool': toolName } : {}),
  }

  const read = isRead(method)
  let lastError: unknown
  let retryAfter: number | undefined
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    if (attempt > 0) await sleep(retryAfter ?? retryDelayMs * Math.pow(2, attempt - 1))
    retryAfter = undefined

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    let response: Response | undefined
    let text = ''
    let failure: unknown
    try {
      response = await fetchFn(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      })
      text = await response.text()
    } catch (err) {
      failure = err
    } finally {
      clearTimeout(timer)
    }

    // No answer, or a successful one whose body was lost. A refusal keeps its status even without a body.
    if (!response || (failure !== undefined && response.ok)) {
      if (!read) throw lostWriteError(failure)
      lastError = failure
      continue
    }

    if ((response.status === 429 || (read && response.status >= 500)) && attempt < maxRetries - 1) {
      retryAfter = retryAfterMs(response)
      continue
    }

    if (!response.ok) throw apiError(method, response, text)

    // 204 or empty body
    if (!text) return undefined as unknown as T
    try {
      return JSON.parse(text) as T
    } catch (err) {
      // The write was accepted; only its answer is unreadable.
      throw read ? err : lostWriteError(err)
    }
  }

  throw new Error(`Network error after ${maxRetries} attempts: ${String(lastError)}`)
}

export function get<T>(path: string, opts: HttpOptions): Promise<T> {
  return request<T>('GET', path, undefined, opts)
}

export function post<T>(path: string, body: unknown, opts: HttpOptions): Promise<T> {
  return request<T>('POST', path, body, opts)
}

export function put<T>(path: string, body: unknown, opts: HttpOptions): Promise<T> {
  return request<T>('PUT', path, body, opts)
}

export function patch<T>(path: string, body: unknown, opts: HttpOptions): Promise<T> {
  return request<T>('PATCH', path, body, opts)
}

export function del<T>(path: string, opts: HttpOptions): Promise<T> {
  return request<T>('DELETE', path, undefined, opts)
}
