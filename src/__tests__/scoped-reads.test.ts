import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { expect, it, vi } from 'vitest'
import { recoverRead } from '../client/cli-read.js'
import { HasznoApiError } from '../client/error.js'
import { NetworkFailure } from '../client/http.js'
import { registerCapabilityTools } from '../tools/capabilities.js'

const opts = { apiKey: 'haszno_test_fixture', baseUrl: 'https://shop.example' }

it('intersects task matches with the paged hosted list and never executes a suggestion', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ matches: [
      { id: 'report', access: 'allowed', mcp: 'haszno_today', guidance: 'verbose' },
      { id: 'write', access: 'blocked', mcp: 'haszno_undo', cli: 'not allowed' },
    ] }))
    .mockResolvedValueOnce(Response.json({ result: { tools: [{ name: 'haszno_undo' }], nextCursor: 'page2' } }))
    .mockResolvedValueOnce(Response.json({ result: { tools: [
      { name: 'haszno_today', annotations: { readOnlyHint: true } }, { name: 'haszno_unrelated' },
    ] } }))
  const server = new McpServer({ name: 's', version: '1' })
  const client = new Client({ name: 'c', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  registerCapabilityTools(server, { ...opts, fetch })
  await Promise.all([client.connect(a), server.connect(b)])
  try {
    const result = await client.callTool({ name: 'haszno_capabilities', arguments: { query: 'undo', compact: true } })
    expect(result.content).toEqual([{ type: 'text', text: JSON.stringify({
      matches: [{ id: 'report', access: 'allowed', mcp: 'haszno_today' }, { id: 'write', access: 'blocked' }],
      hasMore: false, hostedTools: [{ name: 'haszno_today', readOnlyHint: true }],
    }) }])
    expect(fetch.mock.calls.slice(1).map(([, init]) => JSON.parse(String(init?.body)))).toMatchObject([
      { method: 'tools/list', params: {} }, { method: 'tools/list', params: { cursor: 'page2' } },
    ])
  } finally {
    await client.close()
    await server.close()
  }
})

it('pins the CLI read to the same token, origin and period and rejects wrong or leaking answers', async () => {
  const error = new NetworkFailure()
  const data = { stores: [], periodDays: 7 }
  const run = vi.fn().mockResolvedValue(JSON.stringify(data))
  const read = () => recoverRead(error, 'haszno_stores_overview', { period: '7' }, opts, run)
  expect(await read()).toEqual({ content: [{ type: 'text', text: JSON.stringify(data) }] })
  expect(run).toHaveBeenCalledWith(['stores', '--period', '7'], opts.apiKey, opts.baseUrl)
  for (const response of [{ ...data, periodDays: 30 }, { ...data, token: opts.apiKey }, { ...data, ok: false }]) {
    run.mockResolvedValueOnce(JSON.stringify(response))
    expect(await read()).toBeUndefined()
  }
})

it('never falls back on a refusal, unknown failure, paid or generic tool, write or remote connection', async () => {
  const run = vi.fn()
  for (const status of [401, 403, 404, 429, 500]) {
    await recoverRead(new HasznoApiError(status, 'failure'), 'haszno_today', {}, opts, run)
  }
  await recoverRead(new HasznoApiError(503, 'failure', 'forbidden'), 'haszno_today', {}, opts, run)
  await recoverRead(new Error('Network error'), 'haszno_today', {}, opts, run)
  for (const name of ['haszno_api_call', 'haszno_api_read', 'haszno_market_prices', 'haszno_preview']) {
    await recoverRead(new NetworkFailure(), name, {}, opts, run)
  }
  await recoverRead(new NetworkFailure(), 'haszno_today', {}, { ...opts, noEnvFallback: true }, run)
  expect(run).not.toHaveBeenCalled()
})
