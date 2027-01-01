import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { describe, expect, it, vi } from 'vitest'
import { resolveConnection } from '../client/config.js'
import { credentialProblem, sendBinary, UNCERTAIN_WRITE } from '../client/http.js'
import { createClient } from '../client/index.js'
import { patchForToolContext } from '../client/tool-context.js'
import { CORE_TOOLS, filterReadOnly, filterTools, parseToolGroups } from '../client/tool-filter.js'
import { registerHostedTools } from '../tools/hosted.js'
import { registerModulesTools } from '../tools/modules.js'

const answer = (text: string, isError = false) =>
  Response.json({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text }], isError } })

async function connect(fetch: typeof globalThis.fetch, { nextSteps = true, before = (_server: McpServer) => {} } = {}) {
  const opts = { fetch, apiKey: 'haszno_test', baseUrl: 'https://api.example', retryDelayMs: 0, noEnvFallback: true }
  const server = new McpServer({ name: 's', version: '1' })
  before(server)
  patchForToolContext(server, { nextSteps })
  registerHostedTools(server, opts)
  registerModulesTools(server, createClient(opts))
  const client = new Client({ name: 't', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args })
    return { isError: result.isError === true, text: (result.content as Array<{ text: string }>).map((c) => c.text).join('\n') }
  }
  return { call, client }
}

describe('tools that run on the hosted server', () => {
  it('sends the same tool and arguments with the token, and gives the answer back as it is', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => answer('{"status":200}'))
    const { call } = await connect(fetch)
    expect(await call('haszno_api_read', { path: '/api/orders', query: { limit: '5' } })).toEqual({ isError: false, text: '{"status":200}' })
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://api.example/api/mcp')
    expect(init!.headers).toMatchObject({ Authorization: 'Bearer haszno_test', Accept: 'application/json, text/event-stream' })
    expect(JSON.parse(String(init!.body))).toMatchObject({ method: 'tools/call', params: { name: 'haszno_api_read', arguments: { path: '/api/orders', query: { limit: '5' } } } })
  })

  it('repeats a read after a lost answer or a server error', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockRejectedValueOnce(new Error('reset')).mockResolvedValueOnce(new Response('', { status: 502 })).mockResolvedValueOnce(answer('ok'))
    const { call } = await connect(fetch)
    expect(await call('haszno_today')).toEqual({ isError: false, text: 'ok' })
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it('asks a paid market report once: a second call may charge again', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error('timeout'))
    const { call, client } = await connect(fetch)
    expect((await call('haszno_market_shop_report', { domain: 'peldabolt.hu', sections: ['prices'] })).isError).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
    const { tools } = await client.listTools()
    const hint = (name: string) => tools.find((tool) => tool.name === name)?.annotations?.readOnlyHint
    expect([hint('haszno_market_shop_report'), hint('haszno_store_market_picture')]).toEqual([false, true])
  })

  it('refuses an unknown section before the request', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    const { call } = await connect(fetch)
    expect((await call('haszno_market_shop_report', { domain: 'peldabolt.hu', sections: ['costs'] })).isError).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('never repeats haszno_api_call after a lost answer, and says to look first', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error('timeout'))
    const { call } = await connect(fetch)
    const result = await call('haszno_api_call', { method: 'POST', path: '/api/coupons', body: {} })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(result.isError).toBe(true)
    expect(result.text).toContain('Next step: no answer arrived, so the change may have been made. Do not repeat it')
  })

  it('says a write may have run when the answer has no result, but not when the request was refused', async () => {
    for (const body of ['', '{}', '{"jsonrpc":"2.0","id":1,"error":{"code":-32603,"message":"Internal error"}}']) {
      const { call } = await connect(vi.fn(async () => new Response(body, { status: 200 })))
      const result = await call('haszno_api_call', { method: 'POST', path: '/api/x' })
      expect(result.isError).toBe(true)
      expect(result.text).toContain('the change may have been made')
    }
    const { call } = await connect(vi.fn(async () => Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'Invalid params' } })))
    expect((await call('haszno_api_call', { method: 'POST', path: '/api/x' })).text).toBe('Invalid params')
  })

  it('passes a status it does not know through, with its next step', async () => {
    const text = JSON.stringify({ status: 'running', result: null, next: 'Check again in about 10 seconds.' })
    const { call } = await connect(vi.fn(async () => answer(text)))
    expect(await call('haszno_api_call_status', { actionId: 1 })).toEqual({ isError: false, text })
  })

  it('leaves the advice of the hosted server alone', async () => {
    const { call } = await connect(vi.fn(async () => answer('refused\nNext step: ask the owner.', true)))
    expect((await call('haszno_api_call', { method: 'POST', path: '/api/x' })).text).toBe('refused\nNext step: ask the owner.')
  })

  it('only haszno_api_call counts as a write', async () => {
    const { client } = await connect(vi.fn(), { before: filterReadOnly })
    const names = (await client.listTools()).tools.map((t) => t.name)
    expect(names).toContain('haszno_api_read')
    expect(names).toContain('haszno_api_call_status')
    expect(names).not.toContain('haszno_api_call')
  })
})

describe('next step of a failed call', () => {
  const failing = (status: number, code: string, error = 'x') =>
    vi.fn(async () => Response.json({ error, code }, { status })) as unknown as typeof globalThis.fetch

  it.each([
    [401, 'key_not_accepted_here', 'haszno_api_read'],
    [401, 'unauthenticated', 'haszno_account_doctor'],
    [403, 'write_scope_required', 'write scope'],
    [403, 'token_area_forbidden', 'areas'],
    [403, 'token_store_forbidden', 'one connected store'],
    [403, 'other', 'do not repeat'],
    [429, 'token_daily_cap', 'midnight UTC'],
    [429, 'rate_limited', 'at least a minute'],
  ])('%i %s', async (status, code, part) => {
    const { call } = await connect(failing(status, code))
    const { isError, text } = await call('haszno_modules_enable', { moduleId: 'webshop' })
    expect(isError).toBe(true)
    expect(text.split('Next step:')).toHaveLength(2)
    expect(text.split('Next step:')[1]).toContain(part)
  })

  it('recognises a read-only key by the message of the agent routes, which has no code of its own', async () => {
    const { call } = await connect(failing(403, 'forbidden', 'Ehhez a művelethez írás (write) jogosultság szükséges'))
    expect((await call('haszno_modules_enable', { moduleId: 'webshop' })).text).toContain('this API key is read-only')
  })

  it('says a read without an answer changed nothing', async () => {
    const { call } = await connect(vi.fn(async () => { throw new Error('aborted') }))
    expect((await call('haszno_modules_manifest')).text).toContain('Next step: no answer arrived. Nothing was changed')
  })

  it('is left out of other errors, and on the hosted server', async () => {
    expect((await (await connect(failing(404, 'not_found'))).call('haszno_modules_manifest')).text).not.toContain('Next step:')
    expect((await (await connect(failing(401, 'unauthenticated'), { nextSteps: false })).call('haszno_modules_manifest')).text).not.toContain('Next step:')
  })
})

describe('HASZNO_TOOLS=core', () => {
  it('keeps the core tools, can be combined with groups, and is no typing mistake', () => {
    const kept: string[] = []
    const server = { registerTool: (name: string) => { kept.push(name) }, tool: () => undefined }
    const unmatched = filterTools(server, parseToolGroups('core,booking')!)
    for (const name of ['haszno_today', 'haszno_rules_list', 'haszno_booking_publish', 'haszno_account_doctor']) server.registerTool(name)
    expect(kept).toEqual(['haszno_today', 'haszno_booking_publish', 'haszno_account_doctor'])
    expect(unmatched()).toEqual([])
    expect(new Set(CORE_TOOLS).size).toBe(CORE_TOOLS.length)
  })
})

describe('a credential with characters that no header can carry', () => {
  it.each(['haszno_secret\nvalue', 'legacy\rsecret', 'haszno_sőcret'])('is never sent and never shown', async (apiKey) => {
    expect(credentialProblem(apiKey)).toBeTruthy()
    const fetch = vi.fn<typeof globalThis.fetch>()
    for (const run of [
      () => createClient({ apiKey, fetch, noEnvFallback: true }).products.list(),
      () => sendBinary('POST', '/x', Buffer.from('x'), 'image/png', {}, { apiKey, fetch, noEnvFallback: true }),
    ]) {
      const message = await run().then(() => '', String)
      expect(message).toContain('HASZNO_API_TOKEN')
      expect(message).not.toMatch(/s.cret/)
      expect(message).not.toContain('value')
      expect(message).not.toContain(UNCERTAIN_WRITE) // nothing was sent, also for an upload
    }
    expect(fetch).not.toHaveBeenCalled()
  })

  it('does not mind a line break at the end, as from a file', () => {
    expect(resolveConnection({ HASZNO_API_TOKEN: ' haszno_abc\n' }).apiKey).toBe('haszno_abc')
    expect(resolveConnection({}, () => ({ apiKey: 'haszno_abc\n' })).apiKey).toBe('haszno_abc')
    expect(credentialProblem('haszno_abc')).toBeUndefined()
    expect(credentialProblem('a legacy key with spaces')).toBeUndefined()
    expect(credentialProblem(undefined)).toBeUndefined()
  })

  it('names the config file when the key came from there', async () => {
    const file = '/home/x/.config/haszno/config.json'
    const connection = resolveConnection({}, () => ({ apiKey: 'haszno_a\nb', file }))
    expect(connection.keySource).toBe(file)
    const message = await createClient({ ...connection, noEnvFallback: true }).products.list().then(() => '', String)
    expect(message).toContain(file)
    expect(message).not.toContain('HASZNO_API_TOKEN')
    expect(resolveConnection({ HASZNO_API_TOKEN: 'haszno_a\nb' }, () => ({ file })).keySource).toBeUndefined()
  })
})
