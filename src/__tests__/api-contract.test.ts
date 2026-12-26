/**
 * Inputs and requests that did not match the API (validation of the haszno.com routes). Every case here was seen
 * failing, or answered with something else than asked, against the real route handlers.
 */
import { describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createClient, type HasznoClient } from '../client/index.js'
import type { HttpOptions } from '../client/http.js'
import { SHOP_TOKEN_UNSUPPORTED } from '../client/tool-filter.js'
import { registerBlogTools } from '../tools/blog.js'
import { registerManagerTools } from '../tools/manager.js'
import { registerMarketTools } from '../tools/market.js'
import { registerModulesTools } from '../tools/modules.js'
import { registerProposalsTools } from '../tools/proposals.js'
import { registerRulesTools } from '../tools/rules.js'
import { registerShopTools } from '../tools/shop.js'

type Sent = { method: string; path: string; body: any }

async function connect(
  register: (server: McpServer, client: HasznoClient, opts: HttpOptions) => void,
  answer: (sent: Sent) => unknown = () => ({ ok: true }),
  apiKey = 'haszno_test',
) {
  const sent: Sent[] = []
  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const { pathname, search } = new URL(String(url))
    const request = { method: init?.method ?? 'GET', path: pathname + search, body: init?.body ? JSON.parse(String(init.body)) : undefined }
    sent.push(request)
    return Response.json(answer(request) ?? null)
  }) as typeof globalThis.fetch
  const opts = { apiKey, baseUrl: 'https://api.example', fetch, noEnvFallback: true }
  const server = new McpServer({ name: 't', version: '1' })
  register(server, createClient(opts), opts)
  const client = new Client({ name: 't', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name: `haszno_${name}`, arguments: args })
    return { isError: result.isError === true, text: (result.content as Array<{ text: string }>)[0]!.text }
  }
  return { sent, call, client }
}

const shop = (server: McpServer, _client: HasznoClient, opts: HttpOptions) => registerShopTools(server, opts)

/** What POST /api/mcp answers for haszno_api_read. */
const relayed = (data: unknown, more: object = {}) =>
  ({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: JSON.stringify({ status: 200, ok: true, data, ...more }) }], isError: false } })

describe('marketplace', () => {
  const ad = {
    id: 1, category: 'elektronika', subcategory: null, title: 'Régi telefon', description: 'x', priceGross: 1000, negotiable: false,
    condition: 'hasznalt', county: 'Budapest', city: 'Budapest', images: [], attrs: {}, contactName: 'A', contactPhone: null,
    contactEmail: 'a@example.com', showPhone: false, resellable: false, partnerCommissionPct: 0,
    defects: 'Karcos a kijelzője', hasOriginalPackaging: true, hasInvoice: true, hasWarranty: false,
  }

  it('update_ad keeps the defects and the papers of the ad, which the API clears when they are left out', async () => {
    const { sent, call } = await connect(shop, () => ad)
    await call('shop_update_ad', { id: 1, title: 'Új telefoncím' })
    expect(sent[1]!.body).toMatchObject({ title: 'Új telefoncím', defects: 'Karcos a kijelzője', hasOriginalPackaging: true, hasInvoice: true, hasWarranty: false })
  })

  it('update_ad and create_ad take the defects and the papers', async () => {
    const { sent, call } = await connect(shop, () => ad)
    await call('shop_update_ad', { id: 1, defects: 'Már a hátlapja is karcos', hasInvoice: false, condition: 'kozepes' })
    expect(sent[1]!.body).toMatchObject({ defects: 'Már a hátlapja is karcos', hasInvoice: false, hasWarranty: false, condition: 'kozepes' })
  })

  it.each(['felujitott', 'kozepes'])('knows the condition %s everywhere', async (condition) => {
    const { sent, call } = await connect(shop)
    expect((await call('shop_search_ads', { cond: condition })).isError).toBe(false)
    expect((await call('shop_save_search', { name: 'x', filters: { cond: condition } })).isError).toBe(false)
    expect(sent[0]!.path).toContain(`cond=${condition}`)
    expect(sent[1]!.body.filters.cond).toBe(condition)
  })

  it('a trader profile has the registration number the API requires, and the tax data needed for posting', async () => {
    const { sent, call } = await connect(shop)
    const company = { sellerType: 'kereskedo', companyName: 'Teszt Kft.', companyAddress: '1111 Budapest, Fő utca 1.' }
    const missing = await call('shop_set_seller_profile', company)
    expect(missing.isError).toBe(true)
    expect(missing.text).toContain('companyRegNumber')
    expect(sent).toHaveLength(0)
    const full = { ...company, companyRegNumber: '01-09-123456', taxNumber: '12345676-1-42', taxAddress: '1111 Budapest, Fő utca 1.' }
    await call('shop_set_seller_profile', full)
    expect(sent[0]!.body).toEqual(full)
  })

  it('list_reservations filters by status itself, because the API returns every status', async () => {
    const { call } = await connect(shop, () => ({ items: [{ id: 1, status: 'fuggoben' }, { id: 2, status: 'lejart' }] }))
    expect(JSON.parse((await call('shop_list_reservations', { status: 'lejart' })).text)).toEqual({ items: [{ id: 2, status: 'lejart' }] })
  })
})

describe('price proposals', () => {
  const row = (id: number, status: string) => ({ id, productId: 1, productName: 'T', productSku: 'S', oldPriceGross: 100, proposedPriceGross: 120, status })

  it('with a shop token decided proposals are read with their status, never answered with the pending ones', async () => {
    const { sent, call } = await connect(registerProposalsTools, ({ path }) =>
      path === '/api/mcp' ? relayed([row(2, 'approved')], { truncated: true, total: 31 }) : [row(1, 'pending')])
    const approved = JSON.parse((await call('proposals_list', { status: 'approved' })).text)
    expect(approved.proposals.map((p: { status: string }) => p.status)).toEqual(['approved'])
    expect(approved._meta).toMatchObject({ total: 31, hasMore: true })
    expect(sent[0]).toMatchObject({ method: 'POST', path: '/api/mcp', body: { params: { name: 'haszno_api_read', arguments: { path: '/api/proposals', query: { status: 'approved' } } } } })
    const pending = JSON.parse((await call('proposals_list', { status: 'pending' })).text)
    expect(pending.proposals.map((p: { status: string }) => p.status)).toEqual(['pending'])
    expect(sent[1]!.path).toBe('/api/agent/proposals')
  })

  it('approving everything says so, which the API requires', async () => {
    const { sent, call } = await connect(registerProposalsTools, () => ({ batchId: 'b', applied: 2 }), 'legacy')
    await call('proposals_approve', { confirm: true })
    await call('proposals_approve', { confirm: true, ids: [4] })
    expect(sent.map((r) => r.body)).toEqual([{ approveAll: true, confirm: true }, { ids: [4] }])
  })

  it('proposing with a legacy key says that a shop token is needed', async () => {
    const { sent, call } = await connect(registerProposalsTools, undefined, 'legacy')
    const result = await call('proposals_propose', { productId: 1, proposedPriceGross: 100, reason: 'x' })
    expect(result.isError).toBe(true)
    expect(result.text).toContain('csak bolt API-tokennel')
    expect(sent).toHaveLength(0)
  })
})

describe('the rest', () => {
  it('daily_report lists the days with a shop token', async () => {
    const { sent, call } = await connect(registerManagerTools, () => relayed([{ day: '2026-12-26' }]))
    expect(JSON.parse((await call('daily_report', { list: true })).text)).toEqual({ reports: [{ day: '2026-12-26' }] })
    expect(sent[0]!.body.params.arguments.path).toBe('/api/daily-reports')
  })

  it('the blog is public, so a shop token reads it too', async () => {
    const { sent, call } = await connect(registerBlogTools, () => ({ posts: [{ id: 1 }], total: 1 }))
    expect((await call('blog_latest', { period: 'het' })).isError).toBe(false)
    expect(sent[0]!.path).toBe('/api/blog?period=het&page=1&perPage=1')
    expect(SHOP_TOKEN_UNSUPPORTED).not.toContain('haszno_blog_latest')
  })

  it('rules take what the API takes, and refuse what it refuses', async () => {
    const { sent, call } = await connect(registerRulesTools, undefined, 'legacy')
    const rule = {
      confirm: true, name: 'Kereslet', trigger: 'watch',
      conditions: [{ field: 'orderCount', op: 'gte', value: 5, windowHours: 24 }],
      actions: [{ type: 'propose_price', params: { strategy: 'raise_pct', pct: 5 } }],
    }
    await call('rules_create', rule)
    expect(sent[0]!.body).toMatchObject({ trigger: 'watch', conditions: rule.conditions, actions: rule.actions })
    for (const wrong of [{ trigger: 'every_day' }, { actions: [] }, { actions: [{ type: 'email' }] }]) {
      expect((await call('rules_create', { ...rule, ...wrong })).isError).toBe(true)
    }
    expect(sent).toHaveLength(1)
  })

  it('the trends module can be switched on and off, but has no subscription', async () => {
    const { sent, call } = await connect(registerModulesTools)
    expect((await call('modules_enable', { moduleId: 'trends' })).isError).toBe(false)
    expect(sent[0]!.path).toBe('/api/agent/modules/trends/enable')
    expect((await call('modules_activate', { moduleId: 'trends', confirm: true })).isError).toBe(true)
  })

  it('market tools state the price and the paging the API has', async () => {
    const { client, call } = await connect((server, _client, opts) => registerMarketTools(server, opts))
    const audit = (await client.listTools()).tools.find((t) => t.name === 'haszno_market_site_audit')!
    expect(audit.description).toContain('Costs 1 Data API credit.')
    expect((await call('market_shops_by_technology', { technology: 'x', offset: 2001 })).isError).toBe(true)
  })
})

it('tools that delete, publish, message people or overwrite say so', async () => {
  const { client } = await connect((server, api, opts) => {
    registerShopTools(server, opts); registerModulesTools(server, api); registerProposalsTools(server, api); registerRulesTools(server, api)
  })
  const { tools } = await client.listTools()
  const hint = (name: string) => tools.find((t) => t.name === `haszno_${name}`)?.annotations?.destructiveHint
  for (const name of [
    'shop_set_ad_status', 'shop_send_inquiry', 'shop_respond_reservation', 'shop_counter_offer', 'shop_accept_counter', 'shop_send_message',
    'shop_reply_inquiry', 'shop_partner_syndication_remove', 'shop_job_profile_save', 'shop_job_apply', 'shop_job_withdraw',
    'shop_job_applicant_update', 'modules_activate', 'modules_cancel', 'modules_resume', 'proposals_approve', 'rules_update', 'rules_run_all',
  ]) expect([name, hint(name)]).toEqual([name, true])
  expect(hint('modules_enable')).toBe(false)
  expect(hint('shop_save_search')).toBe(false)
})
