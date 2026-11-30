import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { HasznoApiError } from '../client/error.js'
import { get, type HttpOptions } from '../client/http.js'

export function registerCapabilityTools(server: McpServer, httpOpts: HttpOptions): void {
  server.registerTool('haszno_capabilities', {
    description: 'Find up to five Haszno marketplace operations by Hungarian or English task. Returns scope, risk, and MCP/CLI choices without running them. With no query, show API versions (limit is ignored).',
    inputSchema: {
      query: z.string().trim().min(1).max(160).optional(),
      limit: z.number().int().min(1).max(5).optional(),
    },
    annotations: { readOnlyHint: true, destructiveHint: false },
  }, async ({ query, limit }) => {
    const params = new URLSearchParams()
    if (query) params.set('q', query)
    if (limit !== undefined) params.set('limit', String(limit))
    try {
      const payload = await get<unknown>(query ? `/api/agent/capabilities?${params}` : '/api/versions', httpOpts)
      return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] }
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
