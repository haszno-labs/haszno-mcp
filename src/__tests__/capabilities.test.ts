import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { expect, it, vi } from 'vitest'
import { registerCapabilityTools } from '../tools/capabilities.js'

it('proxies matching through the shared read-only endpoint and preserves the server response', async () => {
  const data = { schemaVersion: 1, matches: [{ id: 'shop.draft.prepare', access: 'allowed' }] }
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json(data))
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = new McpServer({ name: 'stub', version: '1' })
  const client = new Client({ name: 'fixture', version: '1' })
  registerCapabilityTools(server, { baseUrl: 'https://catalogue.example', apiKey: 'haszno_test_fixture', fetch })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  try {
    const result = await client.callTool({ name: 'haszno_capabilities', arguments: { query: 'mentés nélkül', limit: 3 } })
    expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(data, null, 2) }])
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]!
    const request = new URL(String(url))
    expect(request.pathname).toBe('/api/agent/capabilities')
    expect(request.searchParams.get('q')).toBe('mentés nélkül')
    expect(request.searchParams.get('limit')).toBe('3')
    expect(init?.method).toBe('GET')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer haszno_test_fixture')

    fetch.mockResolvedValueOnce(Response.json({ version: '1' }))
    const legacy = await client.callTool({ name: 'haszno_capabilities', arguments: {} })
    expect(legacy.content).toEqual([{ type: 'text', text: JSON.stringify({ version: '1' }, null, 2) }])
    expect(new URL(String(fetch.mock.lastCall?.[0])).pathname).toBe('/api/versions')

    for (const [status, message] of [
      [401, 'bolt-token'], [403, 'nem elérhető'], [404, 'skill eszközkatalógusát'], [500, 'most nem érhető el'],
    ] as const) {
      fetch.mockResolvedValueOnce(Response.json({ error: 'private error text' }, { status }))
      const failure = await client.callTool({ name: 'haszno_capabilities', arguments: { query: 'kerékpár' } })
      expect(failure).toMatchObject({ isError: true, content: [{ type: 'text', text: expect.stringContaining(message) }] })
      expect(JSON.stringify(failure)).not.toContain('private error text')
    }
  } finally {
    await client.close()
    await server.close()
  }
})
