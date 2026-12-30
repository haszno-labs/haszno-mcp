import { describe, it, expect, vi } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { getBinary, MAX_BINARY_BYTES, request, sendBinary } from '../client/http.js'
import { resolveConnection } from '../client/config.js'
import { createClient } from '../client/index.js'
import { CORE_TOOLS, hideTools, SHOP_TOKEN_UNSUPPORTED } from '../client/tool-filter.js'
import { registerCatalogTools } from '../tools/catalog.js'
import { registerProductsTools } from '../tools/products.js'
import { registerProposalsTools } from '../tools/proposals.js'
import { registerRulesTools } from '../tools/rules.js'
import { registerOrdersTools } from '../tools/orders.js'
import { registerIdeasTools } from '../tools/ideas.js'
import { registerFeedsTools } from '../tools/feeds.js'
import { registerAccountTools } from '../tools/account.js'
import { registerCatalogueTools } from '../tools/catalogue.js'
import { registerConnectionsTools } from '../tools/connections.js'
import { registerPeersTools } from '../tools/peers.js'
import { registerBlogTools } from '../tools/blog.js'
import { registerManagerTools } from '../tools/manager.js'
import { registerShopTools } from '../tools/shop.js'
import { registerCapabilityTools } from '../tools/capabilities.js'
import { registerModulesTools } from '../tools/modules.js'
import { registerBookingTools } from '../tools/booking.js'
import { registerRepoTools } from '../tools/repos.js'
import { registerDocsTools } from '../tools/docs.js'
import { registerMarketTools } from '../tools/market.js'
import { registerGoogleTools } from '../tools/google.js'
import { registerPageLookTool } from '../tools/page-look.js'
import { registerHostedTools } from '../tools/hosted.js'

const okFetch = () => vi.fn<typeof fetch>().mockImplementation(async () => Response.json({ ok: true }))

describe('transport', () => {
  it.each(['http://haszno.com', 'http://192.168.1.5', 'http://localhost.evil.example', 'ftp://haszno.com'])(
    'sends nothing to %s', async (baseUrl) => {
      const fetch = okFetch()
      const opts = { baseUrl, apiKey: 'haszno_x', fetch, noEnvFallback: true }
      await expect(request('GET', '/api/health', undefined, opts)).rejects.toThrow(/https/)
      await expect(getBinary('/x', opts)).rejects.toThrow(/https/)
      await expect(sendBinary('PUT', '/x', Buffer.from('a'), 'application/pdf', {}, opts)).rejects.toThrow()
      expect(fetch).not.toHaveBeenCalled()
    })

  it.each(['https://haszno.com', 'http://localhost:3000', 'http://127.0.0.1', 'http://[::1]:8787', 'http://haszno.internal'])(
    'allows %s and never follows a redirect', async (baseUrl) => {
      const fetch = okFetch()
      await request('GET', '/api/health', undefined, { baseUrl, fetch, noEnvFallback: true })
      expect(fetch.mock.calls[0]![1]).toMatchObject({ redirect: 'error' })
    })

  it('binary requests carry a time limit', async () => {
    const fetch = okFetch()
    await sendBinary('POST', '/x', Buffer.from('a'), 'image/png', {}, { fetch, apiKey: 'k', noEnvFallback: true })
    expect(fetch.mock.calls[0]![1]).toMatchObject({ redirect: 'error', signal: expect.any(AbortSignal) })
  })

  it('refuses too large uploads and downloads', async () => {
    const big = Buffer.alloc(MAX_BINARY_BYTES + 1)
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => new Response(big))
    const opts = { fetch, noEnvFallback: true }
    await expect(getBinary('/x', opts)).rejects.toThrow(/larger/)
    fetch.mockClear()
    await expect(sendBinary('PUT', '/x', big, 'application/pdf', {}, opts)).rejects.toThrow(/larger/)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('resolveConnection', () => {
  const file = () => ({ apiUrl: 'http://localhost:3000', apiKey: 'saved' })

  it('uses the saved credential with the saved URL', () => {
    expect(resolveConnection({}, file)).toEqual({ apiKey: 'saved', basicAuth: undefined, apiUrl: 'http://localhost:3000' })
    expect(resolveConnection({ HASZNO_API_URL: 'http://localhost:3000/' }, file).apiKey).toBe('saved')
  })

  it('never sends a saved credential to HASZNO_API_URL', () => {
    expect(resolveConnection({ HASZNO_API_URL: 'https://other.example' }, file))
      .toEqual({ apiUrl: 'https://other.example', withheld: true })
    expect(resolveConnection({ ARFUTAR_API_URL: 'https://other.example' }, () => ({ basicAuth: 'a:b' })).basicAuth).toBeUndefined()
  })

  it('does not read the file when the environment has a credential', () => {
    const read = vi.fn(file)
    expect(resolveConnection({ HASZNO_API_KEY: 'env' }, read)).toEqual({ apiKey: 'env', basicAuth: undefined, apiUrl: undefined })
    expect(read).not.toHaveBeenCalled()
  })
})

describe('string values in URL paths', () => {
  it('are encoded, and dot segments are refused', async () => {
    const fetch = okFetch()
    const opts = { fetch, noEnvFallback: true, baseUrl: 'https://haszno.com' }
    const shop = createClient({ ...opts, apiKey: 'haszno_x' })
    const legacy = createClient({ ...opts, apiKey: 'k' })

    await shop.manager.getReport('../x?y')
    await legacy.peers.acceptInvite('a/b#c', { acceptorId: 'me' })
    expect(fetch.mock.calls.map((c) => c[0])).toEqual([
      'https://haszno.com/api/agent/daily-report/..%2Fx%3Fy',
      'https://haszno.com/api/peers/invites/a%2Fb%23c/accept',
    ])
    expect(() => legacy.peers.revokeInvite('..')).toThrow(/URL path/)
  })

  it('the invite code schema rejects path characters', () => {
    let code: { safeParse(value: string): { success: boolean } } | undefined
    registerPeersTools({
      registerTool: (name: string, config: { inputSchema?: { code?: typeof code } }) => {
        if (name === 'haszno_peers_invite_accept') code = config.inputSchema?.code
      },
    } as unknown as McpServer, createClient({}))
    expect(code!.safeParse('inv_abc-123').success).toBe(true)
    expect(code!.safeParse('../x').success).toBe(false)
  })
})

/** Names of the tools the stdio server registers for a user credential, in the order index.ts installs things. */
function toolNames(hidden: readonly string[] = []): string[] {
  const names: string[] = []
  const server = {
    registerTool: (name: string) => { names.push(name) },
    tool: (name: string) => { names.push(name) },
    registerResource: () => {},
    registerPrompt: () => {},
    prompt: () => {},
    resource: () => {},
  }
  hideTools(server, hidden)
  const s = server as unknown as McpServer
  const opts = { apiKey: 'haszno_x', noEnvFallback: true }
  const client = createClient(opts)
  for (const register of [
    registerCatalogTools, registerProductsTools, registerProposalsTools, registerRulesTools, registerOrdersTools,
    registerIdeasTools, registerFeedsTools, registerAccountTools, registerCatalogueTools, registerConnectionsTools,
    registerPeersTools, registerBlogTools, registerManagerTools, registerModulesTools, registerBookingTools, registerRepoTools,
  ]) register(s, client)
  registerShopTools(s, opts)
  registerCapabilityTools(s, opts)
  registerDocsTools(s)
  registerMarketTools(s, opts)
  registerGoogleTools(s, opts)
  registerHostedTools(s, opts)
  registerPageLookTool(s, opts)
  return names
}

describe('tool list for a shop token', () => {
  it('leaves out exactly the tools that such a token cannot use', () => {
    const all = toolNames()
    const shop = toolNames(SHOP_TOKEN_UNSUPPORTED)
    expect(all).toEqual(expect.arrayContaining([...SHOP_TOKEN_UNSUPPORTED]))
    // 186 without a shop token. With one, seventeen more: nine hosted tools, and the seven of the pages with haszno_page_look.
    expect(all).toHaveLength(186 + 9 + 7 + 1)
    expect(shop).toHaveLength(156)
    // A misspelled name would silently leave a tool out of HASZNO_TOOLS=core.
    expect(all).toEqual(expect.arrayContaining([...CORE_TOOLS]))
    expect(shop).toContain('haszno_feeds_outbound_info')
    expect(shop).toContain('haszno_proposals_market')
  })
})
