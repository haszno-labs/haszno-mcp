import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { HasznoApiError } from '../client/error.js'
import { get, isShopToken, type HttpOptions } from '../client/http.js'
import { listHostedTools } from '../client/hosted.js'

const compactMap = z.object({
  matches: z.array(z.object({
    id: z.string(), risk: z.string().optional(), access: z.string(),
    mcp: z.string().nullable().optional(), cli: z.string().nullable().optional(),
  })),
  hasMore: z.boolean().optional(),
})

async function discover(payload: unknown, query: string, limit: number, opts: HttpOptions) {
  const map = compactMap.parse(payload)
  const matches = map.matches.slice(0, limit).map(({ id, risk, access, mcp, cli }) => ({
    id, risk, access, ...(access === 'allowed' && { mcp, cli }),
  }))
  // Match exact names too, including new hosted operations not yet in the capability map.
  const exact = 'haszno_' + query.toLowerCase().replace(/^haszno_/, '').replace(/\s+/g, '_')
  if (!isShopToken(opts.apiKey) || opts.apiKey.startsWith('haszno_adm_')) {
    return { matches, hasMore: map.hasMore || map.matches.length > limit }
  }
  const blocked = new Set(map.matches.filter(m => m.access !== 'allowed').flatMap(m =>
    [m.mcp, 'haszno_' + m.id.toLowerCase().replace(/^haszno_/, '').replace(/[.\s-]+/g, '_')]))
  const names = new Set([...(map.hasMore ? [] : [exact]), ...matches.map(m => m.mcp)])
  const hosted = await listHostedTools(opts).catch(() => null)
  const hostedTools = hosted && [...names].flatMap(name => name && !blocked.has(name) && hosted.has(name)
    ? [{ name, readOnlyHint: hosted.get(name) }] : [])
  const hasMore = map.hasMore || map.matches.length > limit || (hostedTools?.length ?? 0) > limit
  return { matches, hasMore, hostedTools: hostedTools?.slice(0, limit) ?? null,
    ...(map.hasMore && !names.has(exact) && { exactLookup: 'unverified' }) }
}

export function registerCapabilityTools(server: McpServer, httpOpts: HttpOptions): void {
  server.registerTool('haszno_capabilities', {
    description: 'Find up to five operations by Hungarian or English task. With compact:true and a query, check hosted tools/list for matching operations or an exact tool name. Listing is not permission to run. No query: API versions.',
    inputSchema: {
      query: z.string().trim().min(1).max(160).optional(),
      limit: z.number().int().min(1).max(5).optional(),
      compact: z.boolean().optional(),
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ query, limit, compact }) => {
    const params = new URLSearchParams()
    if (query) params.set('q', query)
    if (limit !== undefined) params.set('limit', String(limit))
    try {
      const payload = await get<unknown>(query ? `/api/agent/capabilities?${params}` : '/api/versions', httpOpts)
      const result = compact && query ? await discover(payload, query, limit ?? 5, httpOpts) : payload
      return { content: [{ type: 'text', text: JSON.stringify(result) }] }
    } catch (error) {
      const status = error instanceof HasznoApiError ? error.status : null
      const hint = status === 401 ? 'Ellenőrizd a Haszno bolt-token hitelesítését.'
        : status === 403 ? 'Ehhez a hitelesítéshez a képességkereső nem elérhető.'
          : status === 404 ? 'A szerver még nem támogatja a képességkeresőt. Használd a skill eszközkatalógusát.'
            : 'A képességjegyzék most nem érhető el.'
      const requestId = error instanceof HasznoApiError ? error.requestId : undefined
      const trace = requestId && /^[a-zA-Z0-9._-]{1,128}$/.test(requestId) ? ` (requestId: ${requestId})` : ''
      return { isError: true, content: [{ type: 'text', text: hint + trace }] }
    }
  })
}
