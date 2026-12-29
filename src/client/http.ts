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
 * Every request goes through safeFetch: https only (http for loopback), no redirects.
 *
 * Retries (max 3 attempts, exponential back-off):
 *   - GET/HEAD: network error, timeout, 5xx and 429.
 *   - Writes: 429 only (the server refused the request). A lost answer or a 5xx may mean the write
 *     already ran, so it is never repeated; the error says the outcome has to be checked first.
 *   - A Retry-After of at most 10 s replaces the back-off delay.
 */
import { HasznoApiError, docsUrl } from './error.js'
import { currentToolName, recordFailure } from './tool-context.js'
import { USER_AGENT } from '../version.js'

/** Prefix that server-issued shop API tokens always carry. */
export const SHOP_TOKEN_PREFIX = 'haszno_'

/** Transport failure, distinct from an HTTP refusal or a malformed RPC answer. */
export class NetworkFailure extends Error {}
export class EmptyGatewayFailure extends HasznoApiError {}
class InvalidResponse extends Error {}

/** Returns true when `key` is a server-issued shop API token. */
export function isShopToken(key: string | undefined): key is string {
  return !!key?.startsWith(SHOP_TOKEN_PREFIX)
}

export interface HttpOptions {
  baseUrl?: string
  apiKey?: string
  basicAuth?: string
  /** Where apiKey came from, named in the error when it cannot be sent. Default: HASZNO_API_TOKEN. */
  keySource?: string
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

export const DEFAULT_API_URL = 'https://haszno.com'
/** Base URL host of the hosted server; only reachable through its own fetch. */
const HOSTED_HOST = 'haszno.internal'
/** Largest binary body that is sent or accepted. */
export const MAX_BINARY_BYTES = 10 * 1024 * 1024
const BINARY_TIMEOUT_MS = 120_000

export function resolveBaseUrl(opts: HttpOptions): string {
  return (
    opts.baseUrl ??
    (opts.noEnvFallback ? undefined : (process.env['HASZNO_API_URL'] ?? process.env['ARFUTAR_API_URL'])) ??
    DEFAULT_API_URL
  ).replace(/\/$/, '')
}

/** `hostname` as the URL parser returns it (IPv6 in brackets). */
export function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(hostname)
}

/** Refuses plain http to another machine. */
function assertSafeUrl(url: string, customFetch?: typeof fetch): void {
  const { protocol, hostname, host } = new URL(url)
  const allowed = protocol === 'https:' ||
    (protocol === 'http:' && (isLoopback(hostname) || (customFetch !== undefined && hostname === HOSTED_HOST)))
  if (!allowed) throw new Error(`Refusing ${protocol}//${host}: use https (http is allowed for loopback only).`)
}

/** fetch for API traffic: safe URL only, and never follows a redirect. */
export async function safeFetch(url: string, init: RequestInit, customFetch?: typeof fetch): Promise<Response> {
  assertSafeUrl(url, customFetch)
  return (customFetch ?? fetch)(url, { ...init, redirect: 'error' })
}

/** Reads a response body and stops as soon as it is larger than `maxBytes`. */
export async function readCapped(response: Response, maxBytes = MAX_BINARY_BYTES): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength
    if (size > maxBytes) throw new InvalidResponse(`The answer is larger than ${maxBytes} bytes`)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/** What is wrong with a credential, without quoting it; fetch would print it in its own error. */
export function credentialProblem(key: string | undefined, source = 'HASZNO_API_TOKEN'): string | undefined {
  return key === undefined || /^[\t\x20-\x7e\x80-\xff]*$/.test(key)
    ? undefined
    : `The API key has a line break or another character that cannot be sent, so nothing was sent. Copy it again on one line into ${source}.`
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
    const problem = credentialProblem(key, opts.keySource)
    if (problem) throw new Error(problem)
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
  const message = `Network error: ${String(cause)} — ${UNCERTAIN_WRITE}`
  recordFailure({ message, write: true })
  return new Error(message)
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

/** An MCP stream can remain open after its answer. Ignore notifications and other IDs. */
async function rpcEvent(response: Response, id: number): Promise<string> {
  if (!response.body) {
    if (!response.ok) return ''
    throw new InvalidResponse('Missing MCP stream')
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let pending = ''
  let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done && !response.ok && !bytes) return ''
      if (done) throw new InvalidResponse('MCP stream ended before its response')
      if ((bytes += value.byteLength) > MAX_BINARY_BYTES) throw new InvalidResponse('MCP stream exceeded the size limit')
      const boundary = /(?:\r\n|\n|\r(?!\n)){2}/g
      boundary.lastIndex = Math.max(0, pending.length - 3)
      pending += decoder.decode(value, { stream: true })
      let start = 0
      let match
      while ((match = boundary.exec(pending))) {
        const event = pending.slice(start, match.index)
        start = boundary.lastIndex
        const data = event.split(/\r\n|\r|\n/).filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n')
        if (data) {
          let rpc
          try { rpc = JSON.parse(data) } catch { throw new InvalidResponse('Malformed MCP event') }
          if (rpc && typeof rpc === 'object' && 'method' in rpc) {
            if (rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string' || !rpc.method ||
                'result' in rpc || 'error' in rpc) throw new InvalidResponse('Malformed MCP notification')
            continue
          }
          if (!response.ok && rpc && !('jsonrpc' in Object(rpc)) && !('id' in Object(rpc)) &&
            (rpc.code !== undefined || typeof rpc.error === 'string')) return data
          if (rpc?.jsonrpc === '2.0' && (rpc.id === id || (rpc.id === null && rpc.error))) return data
          if (rpc?.jsonrpc === '2.0' && (typeof rpc.id === 'string' || Number.isSafeInteger(rpc.id)) &&
              ('result' in rpc) !== ('error' in rpc)) continue
          throw new InvalidResponse('Uncorrelated MCP event')
        }
      }
      pending = pending.slice(start)
    }
  } catch (error) {
    // Once events have arrived, losing the stream before the matching answer
    // is a protocol failure, not evidence that the remote service was down.
    if (bytes && !(error instanceof InvalidResponse)) throw new InvalidResponse('Interrupted MCP stream')
    throw error
  } finally {
    void reader.cancel().catch(() => {})
  }
}

export async function request<T>(
  method: string,
  path: string,
  body: unknown,
  opts: HttpOptions,
  // read: a POST that changes nothing, so it is retried like a GET.
  { read = isRead(method), accept = 'application/json', rpcId }: { read?: boolean; accept?: string; rpcId?: number } = {},
): Promise<T> {
  const url = `${resolveBaseUrl(opts)}${path}`
  // Before the attempts: a refused URL is not a lost write.
  assertSafeUrl(url, opts.fetch)

  const maxRetries = opts.maxRetries ?? 3
  const retryDelayMs = opts.retryDelayMs ?? 500
  const timeoutMs = opts.timeoutMs ?? 30_000

  const toolName = currentToolName()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Accept': accept,
    'User-Agent': USER_AGENT,
    ...buildAuthHeader(opts),
    ...(toolName ? { 'X-Haszno-Tool': toolName } : {}),
  }

  let lastError: unknown
  let canRecover = read && path === '/api/mcp'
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
      response = await safeFetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      }, opts.fetch)
      if (rpcId !== undefined) {
        text = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() === 'text/event-stream'
          ? await rpcEvent(response, rpcId) : new TextDecoder().decode(await readCapped(response))
      } else text = await response.text()
    } catch (err) {
      failure = err ?? new InvalidResponse('Missing response body')
    } finally {
      clearTimeout(timer)
    }

    // No HTTP status alone establishes that this particular hosted write was refused.
    if (!read && rpcId !== undefined && !response?.ok && !text.trimStart().startsWith('{')) {
      throw lostWriteError('Uncertain RPC response')
    }
    if (!read && rpcId !== undefined && failure !== undefined) throw lostWriteError(failure)
    if (failure !== undefined && response && !response.ok && rpcId !== undefined) {
      throw apiError(read ? 'GET' : method, response, text)
    }
    if (failure instanceof InvalidResponse && response?.ok) {
      throw read ? failure : lostWriteError(failure)
    }
    // No answer, or a successful one whose body was lost. A refusal keeps its status even without a body.
    if (!response || (failure !== undefined && response.ok)) {
      if (!read) throw lostWriteError(failure)
      lastError = failure
      continue
    }

    // Keep ordinary HTTP backoff separate from CLI eligibility across the entire attempt history.
    if (!response.ok && (failure || text.trim() || ![502, 503, 504].includes(response.status))) {
      canRecover = false
      // Never downgrade an uncertain 5xx write to a definite refusal based on an error body.
      if (path === '/api/mcp' && text.trimStart().startsWith('{')) {
        let rpc
        try { rpc = JSON.parse(text) } catch {
          if (!read) throw lostWriteError('Malformed RPC response')
        }
        if (!read && rpc && typeof rpc === 'object' && ('result' in rpc || 'method' in rpc)) {
          throw lostWriteError('Uncertain RPC response')
        }
        if (rpc && typeof rpc === 'object' && ('id' in rpc || 'jsonrpc' in rpc) &&
          (rpc.jsonrpc !== '2.0' || (rpc.id !== rpcId && !(read && rpc.id === null && rpc.error)))) {
          if (!read) throw lostWriteError('Mismatched hosted MCP response')
          throw apiError('GET', response, '')
        }
        const refused = ['-32600', '-32601', '-32602', '401', '403', 'unauthenticated', 'unauthorized', 'forbidden',
          'token_area_forbidden', 'token_store_forbidden', 'write_scope_required', 'key_not_accepted_here',
          'token_daily_cap']
        if (!read && rpcId !== undefined) {
          // A protocol error only proves refusal for this exact request. Plain
          // gateway denials have string errors and no JSON-RPC envelope.
          const rpcRefusal = rpc.jsonrpc === '2.0' && rpc.id === rpcId &&
            [-32600, -32601, -32602].includes(rpc.error?.code) && typeof rpc.error.message === 'string'
          const gatewayRefusal = !('jsonrpc' in rpc) && !('id' in rpc) && typeof rpc.error === 'string' &&
            (response.status === 401 || response.status === 403 ||
              (response.status === 429 && ['token_daily_cap', 'rate_limited'].includes(rpc.code)))
          if (!rpcRefusal && !gatewayRefusal) throw lostWriteError('Uncertain RPC response')
        }
        const codes = [rpc?.code, rpc?.error?.data?.code, rpc?.error?.code]
          .filter(code => typeof code === 'string' || typeof code === 'number')
        const denial = codes.find(code => refused.includes(String(code)))
        const code = denial ?? codes[0]
        if (rpc?.error && typeof rpc.error === 'object') {
          text = JSON.stringify({ code: code == null ? undefined : String(code), message: rpc.error.message, requestId: rpc.requestId, docs: rpc.docs })
        }
        if (!read && response.status >= 500) throw apiError(method, response, text)
        if (response.status === 401 || response.status === 403) throw apiError(read ? 'GET' : method, response, text)
        if (denial !== undefined) {
          const status = denial === 'token_daily_cap' ? 429
            : String(denial).startsWith('-326') ? 400
              : ['401', 'unauthorized', 'unauthenticated', 'key_not_accepted_here'].includes(String(denial)) ? 401 : 403
          throw apiError(read ? 'GET' : method, new Response(null, { status, headers: response.headers }), text)
        }
        if (read && rpcId !== undefined && text.trim()) {
          // Only a plain, recognized gateway backoff can be retried. Never repeat an RPC result.
          const backoff = rpc && !('id' in rpc || 'jsonrpc' in rpc || 'result' in rpc || 'method' in rpc) &&
            (rpc.error === undefined || typeof rpc.error === 'string') &&
            ((response.status === 429 && rpc.code === 'rate_limited') ||
              (response.status === 503 && rpc.code === 'service_unavailable'))
          if (!backoff) throw apiError('GET', response, text)
        }
      } else if (read && rpcId !== undefined && text.trim()) {
        throw apiError('GET', response, text)
      }
    }
    if (((response.status === 429 && (read || path !== '/api/mcp')) || (read && response.status >= 500)) && attempt < maxRetries - 1) {
      retryAfter = retryAfterMs(response)
      continue
    }

    if (!response.ok && canRecover) {
      throw new EmptyGatewayFailure(response.status, `HTTP ${response.status}`, undefined, response.headers.get('x-request-id') ?? undefined)
    }
    if (!response.ok) throw apiError(read ? 'GET' : method, response, text)

    // 204 or empty body
    if (!text) return undefined as unknown as T
    try {
      return JSON.parse(text) as T
    } catch (err) {
      // The write was accepted; only its answer is unreadable.
      throw read ? err : lostWriteError(err)
    }
  }

  const message = `Network error after ${maxRetries} attempts: ${String(lastError)}`
  recordFailure({ message })
  throw canRecover ? new NetworkFailure(message) : new Error(message)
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

function binaryHeaders(opts: HttpOptions): Record<string, string> {
  return { Accept: 'application/json', 'User-Agent': USER_AGENT, ...buildAuthHeader(opts) }
}

/** Sends a raw binary body (image, CV). One attempt only; a lost answer means the outcome is uncertain. */
export async function sendBinary<T>(
  method: 'POST' | 'PUT',
  path: string,
  bytes: Buffer,
  mimeType: string,
  extraHeaders: Record<string, string>,
  opts: HttpOptions,
): Promise<T> {
  if (bytes.length > MAX_BINARY_BYTES) throw new Error(`The file is larger than ${MAX_BINARY_BYTES} bytes`)
  const url = `${resolveBaseUrl(opts)}${path}`
  assertSafeUrl(url, opts.fetch)
  // Before the try: a refused key means that nothing was sent.
  const headers = { ...binaryHeaders(opts), 'Content-Type': mimeType, ...extraHeaders }
  let response: Response
  try {
    response = await safeFetch(url, {
      method,
      headers,
      body: bytes,
      signal: AbortSignal.timeout(opts.timeoutMs ?? BINARY_TIMEOUT_MS),
    }, opts.fetch)
  } catch (e) {
    throw lostWriteError(e)
  }

  if (!response.ok) throw apiError(method, response, await response.text().catch(() => ''))

  try {
    const text = (await readCapped(response)).toString('utf8')
    return (text ? JSON.parse(text) : undefined) as T
  } catch (e) {
    throw lostWriteError(e)
  }
}

/** Downloads a binary file, bounded in time and size. */
export async function getBinary(path: string, opts: HttpOptions): Promise<Buffer> {
  const response = await safeFetch(`${resolveBaseUrl(opts)}${path}`, {
    method: 'GET',
    headers: binaryHeaders(opts),
    signal: AbortSignal.timeout(opts.timeoutMs ?? BINARY_TIMEOUT_MS),
  }, opts.fetch)

  if (!response.ok) throw apiError('GET', response, await response.text().catch(() => ''))

  return readCapped(response)
}
