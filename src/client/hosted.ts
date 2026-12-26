/**
 * Calls a tool of the hosted MCP server (POST /api/mcp) with this package's shop token.
 *
 * Most REST routes refuse a shop token (401 key_not_accepted_here), while the hosted server accepts the same token
 * and applies the same rules on every route: the scope and areas of the key, the owner's approval, the size limit
 * and the hiding of customer contacts. So the general API tools run there instead of being rebuilt here.
 */
import { HasznoApiError } from './error.js'
import { lostWriteError, request, type HttpOptions } from './http.js'

export type HostedResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean }

type RpcAnswer = { result?: HostedResult; error?: { code?: number; message?: string } } | undefined

/** JSON-RPC: invalid request, unknown method, invalid params. The tool was not run. */
const REFUSED = [-32600, -32601, -32602]

const TIMEOUT_MS = 120_000

/** `read` = the tool changes nothing, so a lost answer may be asked for again. */
export async function callHostedTool(
  name: string, args: Record<string, unknown>, opts: HttpOptions, { read }: { read: boolean },
): Promise<HostedResult> {
  const answer = await request<RpcAnswer>(
    'POST', '/api/mcp',
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
    { ...opts, timeoutMs: opts.timeoutMs ?? TIMEOUT_MS },
    { read, accept: 'application/json, text/event-stream' },
  )
  if (Array.isArray(answer?.result?.content)) return answer.result
  const message = answer?.error?.message ?? 'The hosted server gave no result.'
  throw read || REFUSED.includes(answer?.error?.code ?? 0) ? new Error(message) : lostWriteError(message)
}

export interface HostedRead<T> { data: T; truncated?: boolean; total?: number }

/** Reads one GET route through haszno_api_read. */
export async function readThroughHosted<T>(path: string, query: Record<string, string> | undefined, opts: HttpOptions): Promise<HostedRead<T>> {
  const result = await callHostedTool('haszno_api_read', { path, ...(query && { query }) }, opts, { read: true })
  const text = result.content[0]?.text ?? ''
  let answer: HostedRead<T> & { ok?: boolean; status?: number; error?: string }
  try {
    answer = JSON.parse(text) as typeof answer
  } catch {
    throw new Error(text || 'The hosted server gave no result.')
  }
  if (result.isError || answer.ok === false) {
    const error = answer.error ?? (answer.data as { error?: string } | undefined)?.error
    throw new HasznoApiError(answer.status ?? 500, error ?? `HTTP ${answer.status ?? 500}`)
  }
  return answer
}
