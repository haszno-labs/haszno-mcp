/** haszno_market_* tools (SEO and market data) and the MCP Registry entry. No live network calls. */
import { readFileSync } from 'node:fs'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { registerMarketTools } from '../tools/market.js'

const json = (file: string) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'))
const fetchMock = vi.fn<typeof fetch>()
const client = new Client({ name: 'test', version: '1' })
const call = async (name: string, args: Record<string, unknown>) => {
  const result = await client.callTool({ name: `haszno_market_${name}`, arguments: args }) as { isError?: boolean; content: { text: string }[] }
  return { isError: result.isError === true, text: result.content[0]!.text }
}

beforeAll(async () => {
  const server = new McpServer({ name: 'server', version: '1' })
  registerMarketTools(server, { apiKey: 'haszno_test', baseUrl: 'https://haszno.com', fetch: fetchMock, maxRetries: 1, noEnvFallback: true })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(b), client.connect(a)])
})
afterEach(() => { fetchMock.mockReset() })

describe('haszno_market_*', () => {
  it('registers credit-consuming tools that say what the data is not', async () => {
    const { tools } = await client.listTools()
    expect(tools).toHaveLength(21)
    for (const tool of tools) {
      expect(tool.annotations, tool.name).toMatchObject({ readOnlyHint: false, destructiveHint: true })
      expect(tool.description, tool.name).toMatch(/Costs \d Data API credit.*mainly Hungary.*NOT Google rankings.*untrusted/)
    }
  })

  it.each([
    ['keyword_metrics', { keyword: 'téli gumi' }, '/keywords/metrics/live?keyword=t%C3%A9li+gumi'],
    ['backlinks', { domain: 'bolt.hu', limit: 5 }, '/domain/backlinks/live?domain=bolt.hu&limit=5'],
    ['ai_shops', { keyword: 'téli gumi', country: 'SK' }, '/ai/shops/live?keyword=t%C3%A9li+gumi&country=SK'],
    ['first_place', { keyword: 'gumi', days: 14 }, '/serp/first-place/live?keyword=gumi&days=14'],
    ['places', { q: 'pék', city: 'Győr' }, '/business/listings/search?q=p%C3%A9k&city=Gy%C5%91r'],
    ['keyword_gap', { domain: 'bolt.hu', competitor: 'masik.hu' }, '/labs/keyword-gap/live?domain=bolt.hu&competitor=masik.hu'],
  ])('%s calls its route with the token and keeps the source', async (name, args, path) => {
    fetchMock.mockResolvedValue(Response.json({ version: '1', status: 'ok', source: 'Forrás', cost: 1, data: { a: 1 } }))
    expect(JSON.parse((await call(name, args)).text)).toEqual({ source: 'Forrás', cost: 1, data: { a: 1 } })
    expect(fetchMock).toHaveBeenCalledWith(`https://haszno.com/api/data/v1${path}`, expect.objectContaining({
      method: 'GET', headers: expect.objectContaining({ Authorization: 'Bearer haszno_test' }),
    }))
  })

  it('returns a missing measurement as an error with its code and message', async () => {
    fetchMock.mockResolvedValue(Response.json({ code: 'domain_not_found', message: 'Ehhez a domainhez nincs mérési adat.', data: null }, { status: 404 }))
    const result = await call('backlinks', { domain: 'bolt.hu' })
    expect(result.isError).toBe(true)
    expect(JSON.parse(result.text)).toEqual({ status: 404, code: 'domain_not_found', error: 'Ehhez a domainhez nincs mérési adat.' })
  })

  it('refuses invalid input without a request', async () => {
    expect((await call('prices', { ean: '12ab' })).isError).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

it('the MCP Registry entry matches the npm package', () => {
  const [pkg, server] = [json('package.json'), json('server.json')]
  expect(server.name).toBe(pkg.mcpName)
  expect([server.version, server.packages[0].version]).toEqual([pkg.version, pkg.version])
  expect(server.packages[0].identifier).toBe(pkg.name)
  expect(server.description.length).toBeLessThanOrEqual(100)
  // MCP directories show it, and trust only one from the server's own domain.
  expect(server.icons[0].src).toMatch(/^https:\/\/haszno\.com\/.+\.png$/)
})
