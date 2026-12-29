import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { recoverRead } from '../client/cli-read.js'
import { registerHostedTools } from '../tools/hosted.js'
import { callHostedTool } from '../client/hosted.js'
import { UNCERTAIN_WRITE } from '../client/http.js'
import { HasznoApiError } from '../client/error.js'
import { NetworkFailure } from '../client/http.js'
import { registerCapabilityTools } from '../tools/capabilities.js'

const opts = { apiKey: 'haszno_test_fixture', baseUrl: 'https://shop.example' }

it('preserves valid mixed content returned by hosted writes', async () => {
  const result = { content: [{ type: 'text', text: 'ok' }, { type: 'image', data: 'AA==', mimeType: 'image/png' }] }
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json({ jsonrpc: '2.0', id: 1, result }))
  await expect(callHostedTool('haszno_api_call', {}, { ...opts, fetch }, { read: false })).resolves.toEqual(result)
})

it.each([[400, ''], [401, '<html>'], [403, '[]'], [408, 'null'], [409, 'lost']] as const)(
  'does not infer refusal from a bare HTTP %i', async (status, body) => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response(body, { status }))
    await expect(callHostedTool('haszno_api_call', {}, { ...opts, fetch }, { read: false })).rejects.toThrow(UNCERTAIN_WRITE)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

it.each([
  [503, { jsonrpc: '2.0', id: 1, result: { isError: true, content: [{ type: 'text', text: 'denied' }] } }],
  [429, { code: 'unknown_denial', error: 'refused' }],
  [503, { code: ['service_unavailable'] }],
] as const)('does not retry a hosted refusal on HTTP %i', async (status, body) => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(Response.json(body, { status }))
  await expect(callHostedTool('haszno_today', {}, { ...opts, fetch, maxRetries: 2, retryDelayMs: 0 }, { read: true })).rejects.toThrow()
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each([429, 503])('does not retry after losing an HTTP %i error body', async status => {
  const body = new ReadableStream<Uint8Array>({ start(controller) { controller.error(new Error('reset')) } })
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response(body, { status }))
  await expect(callHostedTool('haszno_today', {}, { ...opts, fetch, maxRetries: 2, retryDelayMs: 0 }, { read: true })).rejects.toThrow()
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each(['application/json', 'text/event-stream'])('does not retry an interrupted %s response', async type => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const partial = type === 'application/json' ? '{"jsonrpc":"2.0","id":1,"error":'
        : 'data: {"jsonrpc":"2.0","id":2,"error":{"code":403,"message":"denied"}}\n\n'
      controller.enqueue(new TextEncoder().encode(partial))
    },
    pull(controller) { controller.error(new Error('interrupted')) },
  })
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': type } }))
  await expect(callHostedTool('haszno_today', {}, { ...opts, fetch, maxRetries: 2, retryDelayMs: 0 }, { read: true })).rejects.toThrow('Interrupted MCP response')
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('waits for the requested SSE result after an unrelated answer', async () => {
  const result = { content: [{ type: 'text', text: 'matched' }] }
  const body = [{ jsonrpc: '2.0', id: 2, result: { content: [] } }, { jsonrpc: '2.0', id: 1, result }]
    .map(rpc => 'data: ' + JSON.stringify(rpc) + '\n\n').join('')
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }))
  await expect(callHostedTool('haszno_today', {}, { ...opts, fetch }, { read: true })).resolves.toEqual(result)
})

it.each(['application/json', 'text/event-stream'])('never treats ambiguous %s writes as refusals', async type => {
  const refusal = { jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'refused' } }
  const cases = [
    { status: 400, body: JSON.stringify({ ...refusal, id: 2 }) },
    { status: 400, body: JSON.stringify({ ...refusal, id: null }) },
    { status: 400, body: JSON.stringify({ error: refusal.error }) },
    { status: 400, body: JSON.stringify({ code: -32602, error: 'refused' }) },
    { status: 400, body: JSON.stringify({ ...refusal, error: { code: -32603, message: 'internal' } }) },
    { status: 400, body: JSON.stringify({ ...refusal, result: { content: [] } }) },
    { status: 400, body: JSON.stringify({ ...refusal, method: 'ping' }) },
    { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [null] } }) },
    { status: 200, body: JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [], isError: 'no' } }) },
    { status: 429, body: JSON.stringify({ ...refusal, id: 2 }) },
    { status: 429, body: JSON.stringify({ ...refusal, jsonrpc: '1.0' }) },
    { status: 429, body: '{broken' },
    { status: 429, body: JSON.stringify({ error: refusal.error }) },
    { status: 429, body: JSON.stringify({ ...refusal, error: { code: -32603, message: 'internal' } }) },
    { status: 429, body: JSON.stringify({ ...refusal, error: { code: 429, message: 'unknown' } }) },
    { status: 200, body: JSON.stringify({ ...refusal, method: 'ping' }) },
    { status: 429, body: JSON.stringify({ code: 'other', error: 'unknown' }) },
    { status: 200, body: JSON.stringify({ ...refusal, error: { code: -32602 } }) },
    ...[-32600, -32601, -32602].map(code => ({
      status: 200, body: JSON.stringify({ ...refusal, result: { content: [] }, error: { code, message: 'refused' } }),
    })),
  ]
  for (const { status, body } of cases) {
    const response = new Response(type === 'text/event-stream' ? 'data: ' + body + '\n\n' : body, {
      status, headers: { 'Content-Type': type },
    })
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(response)
    await expect(callHostedTool('haszno_api_call', {}, { ...opts, fetch }, { read: false })).rejects.toThrow(UNCERTAIN_WRITE)
    expect(fetch).toHaveBeenCalledTimes(1)
  }
})

it('retains the uncertain write warning on 5xx even if another RPC was refused', async () => {
  const body = { jsonrpc: '2.0', id: 2, error: { code: -32602, message: 'refused' } }
  for (const response of [Response.json({ ...body, id: null }),
    Response.json({ jsonrpc: '2.0', id: 1, result: { content: [] } }, { status: 429 }),
    Response.json(body, { status: 500 }), new Response('data: ' + JSON.stringify(body) + '\n\n', {
    status: 500, headers: { 'Content-Type': 'text/event-stream' },
  })]) {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(response)
    await expect(callHostedTool('haszno_api_call', {}, { ...opts, fetch }, { read: false })).rejects.toThrow(UNCERTAIN_WRITE)
    expect(fetch).toHaveBeenCalledTimes(1)
  }
})

it('intersects task matches with the paged hosted list and never executes a suggestion', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ matches: [
      { id: 'report', access: 'allowed', mcp: 'haszno_today', guidance: 'verbose' },
      { id: 'write', access: 'blocked', mcp: 'haszno_undo', cli: 'not allowed' },
    ] }))
    .mockResolvedValueOnce(Response.json({ jsonrpc: '2.0', id: 1, result: { tools: [{ name: 'haszno_undo' }], nextCursor: 'page2' } }))
    .mockResolvedValueOnce(Response.json({ jsonrpc: '2.0', id: 2, result: { tools: [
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
    const lookup = () => client.callTool({ name: 'haszno_capabilities', arguments: { query: 'context', compact: true, limit: 1 } })
    const map = { matches: [{ id: 'report', access: 'allowed', mcp: 'haszno_today' }] }
    const page = JSON.stringify({ jsonrpc: '2.0', id: 1, result: {
      tools: [{ name: 'haszno_today' }, { name: 'haszno_context' }],
    } })
    fetch.mockResolvedValueOnce(Response.json(map)).mockResolvedValueOnce(new Response(
      'data: {"jsonrpc":"2.0","id":1,"method":"ping"}\n\ndata: ' + page + '\n\n', { headers: { 'Content-Type': 'Text/Event-Stream' } }))
    expect(JSON.stringify((await lookup()).content)).toContain('haszno_context')
    fetch.mockResolvedValueOnce(Response.json(map))
    for (const id of [1, 2]) fetch.mockResolvedValueOnce(Response.json({ jsonrpc: '2.0', id, result: { tools: [], nextCursor: 'loop' } }))
    expect((await lookup()).content).toEqual([{ type: 'text', text: JSON.stringify({ ...map, hasMore: false, hostedTools: null }) }])
  } finally {
    await client.close()
    await server.close()
  }
})

it('recovers today through an explicitly trusted CLI with a pinned origin and stdin token', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'scoped-read-'))
  const root = join(dir, '@haszno', 'cli')
  const entry = join(root, 'dist', 'index.js')
  const server = new McpServer({ name: 's', version: '1' })
  const client = new Client({ name: 'c', version: '1' })
  try {
    await mkdir(join(root, 'dist'), { recursive: true })
    await writeFile(join(root, 'package.json'), JSON.stringify({
      name: '@haszno/cli', version: '0.35.0', bin: { haszno: 'dist/index.js' },
    }))
    await writeFile(entry, `
      const expected = ['--api-url', 'https://shop.example', '--api-key', '-', '--json', 'today']
      if (JSON.stringify(process.argv.slice(2)) !== JSON.stringify(expected) ||
          require('node:fs').readFileSync(0, 'utf8').trim() !== 'haszno_test_fixture' ||
          process.env.HASZNO_ADMIN_TOKEN) process.exit(1)
      console.log(JSON.stringify({ calm: true, todos: [], notChecked: [] }))
    `)
    vi.stubEnv('HASZNO_CLI_PATH', entry)
    vi.stubEnv('HASZNO_ADMIN_TOKEN', 'must-not-inherit')
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 503 }))
    registerHostedTools(server, { ...opts, fetch, maxRetries: 2, retryDelayMs: 0 })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await Promise.all([client.connect(a), server.connect(b)])
    const result = await client.callTool({ name: 'haszno_today', arguments: {} })
    expect(result.content).toEqual([{ type: 'text', text: JSON.stringify({ calm: true, todos: [], notChecked: [] }) }])
    expect(fetch).toHaveBeenCalledTimes(2)
    fetch.mockResolvedValueOnce(Response.json({ error: { code: -32602, message: 'refused' } }, { status: 503 }))
    expect((await client.callTool({ name: 'haszno_today', arguments: {} })).isError).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(3)
    fetch.mockResolvedValueOnce(new Response(null, { status: 429 }))
    expect((await client.callTool({ name: 'haszno_today', arguments: {} })).isError).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(5)
    const refusal = JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32602, message: 'refused' } })
    fetch.mockResolvedValueOnce(new Response('data: ' + refusal + '\r\r', { headers: { 'Content-Type': 'text/event-stream' } }))
    expect((await client.callTool({ name: 'haszno_today', arguments: {} })).isError).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(6)
    const denied = JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: 'token_store_forbidden', message: 'denied' } })
    fetch.mockResolvedValueOnce(new Response('data: ' + denied + '\n\n', { status: 503, headers: { 'Content-Type': 'text/event-stream' } }))
    expect((await client.callTool({ name: 'haszno_today', arguments: {} })).isError).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(7)
    fetch.mockResolvedValueOnce(new Response('data: {"jsonrpc":"2.0","id":9,"result":{}}\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    }))
    expect((await client.callTool({ name: 'haszno_today', arguments: {} })).isError).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(8)
    fetch.mockResolvedValueOnce(new Response('data: {"code":"token_area_forbidden"}\n\n', {
      status: 503, headers: { 'Content-Type': 'text/event-stream' },
    }))
    expect((await client.callTool({ name: 'haszno_today', arguments: {} })).isError).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(9)
    fetch.mockResolvedValueOnce(Response.json({ code: 'service_unavailable' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'retried' }] } }))
    expect((await client.callTool({ name: 'haszno_today', arguments: {} })).content).toEqual([{ type: 'text', text: 'retried' }])
  } finally {
    vi.unstubAllEnvs()
    await client.close()
    await server.close()
    await rm(dir, { recursive: true, force: true })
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
