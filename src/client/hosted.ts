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

interface ToolPage {
  tools: Array<{ name: string; annotations?: { readOnlyHint?: boolean } }>
  nextCursor?: string
}

/** Request-local: never share a shop's catalogue with another connection. */
export async function listHostedTools(opts: HttpOptions): Promise<Map<string, boolean>> {
  const tools = new Map<string, boolean>()
  const seen = new Set<string>()
  const deadline = Date.now() + Math.min(opts.timeoutMs ?? 10_000, 10_000)
  let cursor: string | undefined
  for (let id = 1; id <= 20; id++) {
    const timeoutMs = deadline - Date.now()
    if (timeoutMs <= 0) break
    const answer: { jsonrpc: string; id: number; result?: ToolPage; error?: unknown } = await request(
      'POST', '/api/mcp',
      { jsonrpc: '2.0', id, method: 'tools/list', params: cursor ? { cursor } : {} },
      { ...opts, timeoutMs, maxRetries: 1 }, { read: true, accept: 'application/json, text/event-stream', rpcId: id },
    )
    if (answer?.jsonrpc !== '2.0' || answer.id !== id || 'method' in answer || 'error' in answer || !Array.isArray(answer.result?.tools)) {
      throw new Error('Invalid hosted tool list')
    }
    for (const tool of answer.result.tools) {
      if (typeof tool?.name !== 'string' || !tool.name) throw new Error('Invalid hosted tool entry')
      if (/^haszno_[a-z0-9_]+$/.test(tool.name)) tools.set(tool.name, tool.annotations?.readOnlyHint === true)
    }
    cursor = answer.result.nextCursor
    if (cursor === undefined) return tools
    if (typeof cursor !== 'string' || !cursor || seen.has(cursor)) break
    seen.add(cursor)
  }
  throw new Error('Incomplete hosted tool list')
}

type RpcAnswer = { jsonrpc?: string; id?: number; result?: HostedResult; error?: { code?: number; message?: string } } | undefined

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
    { read, accept: 'application/json, text/event-stream', rpcId: 1 },
  )
  if (answer && (answer.jsonrpc !== '2.0' || (answer.id !== 1 && !(read && answer.id === null && answer.error)))) {
    const message = 'Mismatched hosted MCP response'
    throw read ? new Error(message) : lostWriteError(message)
  }
  if (answer && ('method' in answer || ('error' in answer &&
      ('result' in answer || typeof answer.error?.message !== 'string')))) {
    if (read) throw new Error('Ambiguous hosted MCP response')
    throw lostWriteError('Ambiguous hosted MCP response')
  }
  const result = answer?.result
  if (!answer?.error && Array.isArray(result?.content) &&
      result.content.every(block => block?.type === 'text' && typeof block.text === 'string') &&
      (result.isError === undefined || typeof result.isError === 'boolean')) return result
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
