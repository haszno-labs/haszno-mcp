/**
 * Unit tests for account domain MCP tools.
 * Uses a stub McpServer that captures registerTool calls, and a fully mocked
 * HasznoClient — no network required.
 *
 * The configure tool writes to the filesystem; we intercept those calls via a
 * vitest module mock on 'node:fs' using vi.hoisted() so the shared state is
 * available inside the hoisted mock factory.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

// ─── Shared state for the node:fs mock ───────────────────────────────────────
// vi.hoisted ensures this is evaluated before the vi.mock factory runs.
const fsState = vi.hoisted(() => ({
  existingContent: null as string | null,
  writtenContent: null as string | null,
  mkdirCalled: false,
  chmod: null as number | null,
}))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    mkdirSync: vi.fn().mockImplementation(() => { fsState.mkdirCalled = true }),
    writeFileSync: vi.fn().mockImplementation((_p: unknown, data: unknown) => {
      fsState.writtenContent = String(data)
    }),
    chmodSync: vi.fn().mockImplementation((_p: unknown, mode: number) => { fsState.chmod = mode }),
    readFileSync: vi.fn().mockImplementation(() => {
      if (fsState.existingContent !== null) return fsState.existingContent
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    }),
  }
})
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { HasznoClient, Settings, Stats, Impact, Supplier, WhoAmI } from '../client/index.js'
import { createClient, HasznoApiError } from '../client/index.js'
import { registerAccountTools } from '../tools/account.js'

// ─── Stub server that captures tool registrations ────────────────────────────

type ToolCallback = (args: Record<string, unknown>) => Promise<unknown>
type ToolConfig = {
  title?: string
  description?: string
  annotations?: Record<string, unknown>
  inputSchema?: unknown
}

function makeStubServer(): { server: McpServer; getToolCb: (name: string) => ToolCallback } {
  const tools = new Map<string, ToolCallback>()
  const server = {
    registerTool: (_name: string, _config: ToolConfig, cb: ToolCallback) => {
      tools.set(_name, cb)
      return {} // RegisteredTool stub
    },
  } as unknown as McpServer
  return {
    server,
    getToolCb: (name: string) => {
      const cb = tools.get(name)
      if (!cb) throw new Error(`Tool "${name}" was not registered`)
      return cb
    },
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function parseResult(result: unknown): unknown {
  const r = result as { content: Array<{ type: string; text: string }>; isError?: boolean }
  expect(r.content[0].type).toBe('text')
  return JSON.parse(r.content[0].text)
}

function isError(result: unknown): boolean {
  return !!(result as { isError?: boolean }).isError
}

// ─── Mock client fixtures ─────────────────────────────────────────────────────

const mockSettings: Settings = {
  id: 1,
  undercutPct: 5,
  minMarginPct: 10,
  vatPct: 27,
  automationPaused: false,
}

const mockStats: Stats = {
  products: 100,
  losing: 3,
  overMarket: 12,
  toFix: 15,
  orders: 42,
}

const mockImpact: Impact = {
  days: 30,
  extraProfit: 50000,
  baseline: 500000,
  pctGain: 10,
  orders: 42,
  autoForwardedOrders: 20,
}

const mockSuppliers: Supplier[] = [
  {
    id: 1,
    name: 'Test Supplier',
    orderMode: 'email',
    email: 'supplier@example.com',
    network: false,
    category: 'electronics',
    country: 'HU',
    description: null,
    shopUrl: null,
    createdAt: '2024-01-01T00:00:00.000Z',
  },
]

const mockWhoAmI: WhoAmI = {
  id: 1,
  email: 'bolt@example.com',
  name: 'Teszt Bolt',
  shopId: 42,
  shopName: 'Teszt Bolt Kft.',
  founderSince: '2024-01-01',
  role: 'owner',
  tokenScope: 'write',
}

function makeClient(overrides: Partial<HasznoClient> = {}): HasznoClient {
  return {
    health: { check: vi.fn().mockResolvedValue({ ok: true }) },
    auth: {
      me: vi.fn().mockResolvedValue(mockWhoAmI),
      revokeCurrentToken: vi.fn().mockResolvedValue({ ok: true }),
    },
    settings: {
      get: vi.fn().mockResolvedValue(mockSettings),
      update: vi.fn().mockResolvedValue(mockSettings),
    },
    stats: {
      get: vi.fn().mockResolvedValue(mockStats),
      getImpact: vi.fn().mockResolvedValue(mockImpact),
    },
    suppliers: { list: vi.fn().mockResolvedValue(mockSuppliers) },
    // Remaining domains not used in account tests — provide empty stubs
    products: {} as never,
    feeds: {} as never,
    orders: {} as never,
    recommendations: {} as never,
    rules: {} as never,
    proposals: {} as never,
    automation: {} as never,
    network: {} as never,
    ...overrides,
  } as unknown as HasznoClient
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('registerAccountTools', () => {
  let stub: ReturnType<typeof makeStubServer>
  let client: HasznoClient

  beforeEach(() => {
    stub = makeStubServer()
    client = makeClient()
    registerAccountTools(stub.server, client)
  })

  describe('haszno_account_doctor', () => {
    it.each(['read', 'write', 'mcp:read', 'mcp:write', 'mcp:read mcp:write', 'mcp:write mcp:read', null])('reports only verified scope %s, without identity data', async (tokenScope) => {
      vi.mocked(client.auth.me).mockResolvedValueOnce({ ...mockWhoAmI, tokenScope })
      const result = await stub.getToolCb('haszno_account_doctor')({})
      expect(isError(result)).toBe(false)
      expect(parseResult(result)).toEqual({ ok: true, health: 'ok', auth: 'verified', tokenScope })
      expect(client.health.check).toHaveBeenCalledTimes(1)
      expect(client.auth.me).toHaveBeenCalledTimes(1)
    })

    it.each([
      [401, 'unauthorized', 'sign in again'],
      [403, 'forbidden', 'Do not switch credentials'],
      [404, 'unknown', 'API version'],
      [405, 'unknown', 'API version'],
      [408, 'unknown', 'retry later'],
      [429, 'unknown', 'retry later'],
      [500, 'unknown', 'retry later'],
    ] as const)('distinguishes auth HTTP %i without exposing upstream details', async (status, auth, next) => {
      vi.mocked(client.auth.me).mockRejectedValueOnce(new HasznoApiError(status, 'secret'))
      const result = await stub.getToolCb('haszno_account_doctor')({})
      expect(isError(result)).toBe(true)
      expect(parseResult(result)).toMatchObject({
        ok: false, health: 'ok', auth, next: expect.stringContaining(next),
      })
      expect(JSON.stringify(result)).not.toContain('secret')
    })

    it.each([new Error('secret'), new HasznoApiError(408, 'secret'), new HasznoApiError(429, 'secret'), new HasznoApiError(503, 'secret')])('suggests retry for transient health failures', async (error) => {
      vi.mocked(client.health.check).mockRejectedValueOnce(error)
      const result = await stub.getToolCb('haszno_account_doctor')({})
      expect(client.auth.me).not.toHaveBeenCalled()
      expect(isError(result)).toBe(true)
      expect(parseResult(result)).toMatchObject({ auth: 'skipped', next: expect.stringContaining('retry later') })
      expect(JSON.stringify(result)).not.toContain('secret')
    })

    it.each([Response.json({ ok: false }), new Response('secret')])('stops before identity on invalid health', async (response) => {
      const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(response)
      registerAccountTools(stub.server, createClient({ baseUrl: 'https://fixture.example', fetch, noEnvFallback: true }))
      const result = await stub.getToolCb('haszno_account_doctor')({})
      expect(fetch).toHaveBeenCalledTimes(1)
      expect(isError(result)).toBe(true)
      expect(parseResult(result)).toMatchObject({
        ok: false, health: 'failed', auth: 'skipped', next: expect.stringContaining('HASZNO_API_URL'),
      })
      expect(JSON.stringify(result)).not.toContain('retry later')
      expect(JSON.stringify(result)).not.toContain('secret')
    })

    it.each([{}, { ...mockWhoAmI, tokenScope: 'secret' }, { ...mockWhoAmI, id: 0 }])('rejects malformed identity', async (identity) => {
      vi.mocked(client.auth.me).mockResolvedValueOnce(identity as WhoAmI)
      const result = await stub.getToolCb('haszno_account_doctor')({})
      expect(isError(result)).toBe(true)
      expect(parseResult(result)).toMatchObject({
        ok: false, health: 'ok', auth: 'unknown', next: expect.stringContaining('Unexpected identity'),
      })
      expect(JSON.stringify(result)).not.toContain('secret')
    })
  })

  // ── haszno_ping ────────────────────────────────────────────────────────────

  describe('haszno_ping', () => {
    it('calls client.health.check and returns { ok: true }', async () => {
      const result = await stub.getToolCb('haszno_ping')({})
      expect(isError(result)).toBe(false)
      expect(parseResult(result)).toEqual({ ok: true })
      expect(client.health.check).toHaveBeenCalledTimes(1)
    })

    it('returns an error result when health.check rejects', async () => {
      vi.mocked(client.health.check).mockRejectedValueOnce(new Error('connection refused'))
      const result = await stub.getToolCb('haszno_ping')({})
      expect(isError(result)).toBe(true)
      const { content } = result as { content: Array<{ text: string }> }
      expect(content[0].text).toContain('Ping failed')
    })

    it.each([
      ['unrelated JSON', () => Response.json({ message: 'private upstream detail' })],
      ['unhealthy response', () => Response.json({ ok: false })],
      ['HTML response', () => new Response('<html>private upstream detail</html>')],
      ['missing endpoint', () => Response.json({ error: 'private upstream detail' }, { status: 404 })],
    ] as const)('reports %s as a failed health check without exposing upstream details', async (_label, respond) => {
      const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => respond())
      registerAccountTools(stub.server, createClient({ baseUrl: 'https://fixture.example', fetch, noEnvFallback: true }))

      const result = await stub.getToolCb('haszno_ping')({})
      expect(result).toMatchObject({
        isError: true,
        content: [{ type: 'text', text: expect.stringContaining('HASZNO_API_URL') }],
      })
      expect(JSON.stringify(result)).not.toContain('private upstream detail')
      expect(fetch).toHaveBeenCalledWith('https://fixture.example/api/health', expect.objectContaining({ method: 'GET' }))
    })
  })

  // ── haszno_account_get_settings ────────────────────────────────────────────

  describe('haszno_account_get_settings', () => {
    it('returns the full settings object', async () => {
      const result = await stub.getToolCb('haszno_account_get_settings')({})
      expect(isError(result)).toBe(false)
      expect(parseResult(result)).toMatchObject({
        undercutPct: 5,
        minMarginPct: 10,
        vatPct: 27,
        automationPaused: false,
      })
      expect(client.settings.get).toHaveBeenCalledTimes(1)
    })

    it('returns an error result when settings.get rejects', async () => {
      vi.mocked(client.settings.get).mockRejectedValueOnce(new Error('500'))
      const result = await stub.getToolCb('haszno_account_get_settings')({})
      expect(isError(result)).toBe(true)
    })
  })

  // ── haszno_account_update_settings ─────────────────────────────────────────

  describe('haszno_account_update_settings', () => {
    it('calls client.settings.update with the provided values', async () => {
      const result = await stub.getToolCb('haszno_account_update_settings')({
        undercutPct: 3,
        minMarginPct: 8,
        vatPct: 27,
        confirm: true,
      })
      expect(isError(result)).toBe(false)
      expect(client.settings.update).toHaveBeenCalledWith({
        undercutPct: 3,
        minMarginPct: 8,
        vatPct: 27,
      })
    })

    it('returns an error result when settings.update rejects', async () => {
      vi.mocked(client.settings.update).mockRejectedValueOnce(new Error('422'))
      const result = await stub.getToolCb('haszno_account_update_settings')({
        undercutPct: 3,
        minMarginPct: 8,
        vatPct: 27,
        confirm: true,
      })
      expect(isError(result)).toBe(true)
    })
  })

  // ── haszno_account_get_stats ────────────────────────────────────────────────

  describe('haszno_account_get_stats', () => {
    it('returns all stat fields', async () => {
      const result = await stub.getToolCb('haszno_account_get_stats')({})
      expect(isError(result)).toBe(false)
      expect(parseResult(result)).toMatchObject({
        products: 100,
        losing: 3,
        overMarket: 12,
        toFix: 15,
        orders: 42,
      })
      expect(client.stats.get).toHaveBeenCalledTimes(1)
    })

    it('returns an error result when stats.get rejects', async () => {
      vi.mocked(client.stats.get).mockRejectedValueOnce(new Error('503'))
      const result = await stub.getToolCb('haszno_account_get_stats')({})
      expect(isError(result)).toBe(true)
    })
  })

  // ── haszno_account_get_impact ───────────────────────────────────────────────

  describe('haszno_account_get_impact', () => {
    it('calls stats.getImpact with no days when omitted', async () => {
      const result = await stub.getToolCb('haszno_account_get_impact')({})
      expect(isError(result)).toBe(false)
      expect(client.stats.getImpact).toHaveBeenCalledWith({ days: undefined })
      expect(parseResult(result)).toMatchObject({ days: 30, extraProfit: 50000 })
    })

    it('passes the days parameter through', async () => {
      await stub.getToolCb('haszno_account_get_impact')({ days: 7 })
      expect(client.stats.getImpact).toHaveBeenCalledWith({ days: 7 })
    })

    it('returns an error result when stats.getImpact rejects', async () => {
      vi.mocked(client.stats.getImpact).mockRejectedValueOnce(new Error('500'))
      const result = await stub.getToolCb('haszno_account_get_impact')({})
      expect(isError(result)).toBe(true)
    })
  })

  // ── haszno_account_list_suppliers ───────────────────────────────────────────

  describe('haszno_account_list_suppliers', () => {
    it('returns the list of suppliers', async () => {
      const result = await stub.getToolCb('haszno_account_list_suppliers')({})
      expect(isError(result)).toBe(false)
      const data = parseResult(result) as typeof mockSuppliers
      expect(Array.isArray(data)).toBe(true)
      expect(data[0].name).toBe('Test Supplier')
      expect(client.suppliers.list).toHaveBeenCalledTimes(1)
    })

    it('returns an error result when suppliers.list rejects', async () => {
      vi.mocked(client.suppliers.list).mockRejectedValueOnce(new Error('500'))
      const result = await stub.getToolCb('haszno_account_list_suppliers')({})
      expect(isError(result)).toBe(true)
    })
  })

  // ── haszno_account_configure ────────────────────────────────────────────────
  // The node:fs module is mocked at the top of this file via vi.mock / vi.hoisted.
  // Each test resets fsState.writtenContent / existingContent in beforeEach.

  describe('haszno_account_configure', () => {
    beforeEach(() => {
      fsState.existingContent = null
      fsState.writtenContent = null
      fsState.mkdirCalled = false
      fsState.chmod = null
    })

    it('writes config.json with apiKey (Bearer mode) in flat format', async () => {
      const result = await stub.getToolCb('haszno_account_configure')({
        apiUrl: 'https://haszno.com',
        apiKey: 'secret-key',
        confirm: true,
      })
      expect(isError(result)).toBe(false)
      const data = parseResult(result) as Record<string, unknown>
      expect(data.saved).toBe(true)
      expect(data.authMethod).toBe('apiKey')
      expect(fsState.mkdirCalled).toBe(true)

      expect(fsState.writtenContent).not.toBeNull()
      const written = JSON.parse(fsState.writtenContent!) as Record<string, string>
      expect(written['apiUrl']).toBe('https://haszno.com')
      expect(written['apiKey']).toBe('secret-key')
      expect(written['basicAuth']).toBeUndefined()
    })

    it('writes config.json with basicAuth fallback in flat format', async () => {
      const result = await stub.getToolCb('haszno_account_configure')({
        apiUrl: 'https://haszno.com',
        basicAuth: 'user:pass',
        confirm: true,
      })
      expect(isError(result)).toBe(false)
      const written = JSON.parse(fsState.writtenContent!) as Record<string, string>
      expect(written['basicAuth']).toBe('user:pass')
      expect(written['apiKey']).toBeUndefined()
    })

    it('merges with existing flat config, preserving existing keys', async () => {
      fsState.existingContent = JSON.stringify({
        apiUrl: 'https://haszno.com',
        apiKey: 'old-key',
      })
      await stub.getToolCb('haszno_account_configure')({
        apiUrl: 'https://haszno.com',
        apiKey: 'new-key',
        confirm: true,
      })
      const written = JSON.parse(fsState.writtenContent!) as Record<string, string>
      expect(written['apiUrl']).toBe('https://haszno.com')
      expect(written['apiKey']).toBe('new-key')
    })

    it('returns an error when neither apiKey nor basicAuth is supplied', async () => {
      const result = await stub.getToolCb('haszno_account_configure')({
        apiUrl: 'https://haszno.com',
        confirm: true,
      })
      expect(isError(result)).toBe(true)
      const { content } = result as { content: Array<{ text: string }> }
      expect(content[0].text).toMatch(/apiKey or basicAuth/)
    })

    it('returns an error when both apiKey and basicAuth are supplied', async () => {
      const result = await stub.getToolCb('haszno_account_configure')({
        apiUrl: 'https://haszno.com',
        apiKey: 'k',
        basicAuth: 'u:p',
        confirm: true,
      })
      expect(isError(result)).toBe(true)
    })

    const configure = (args: Record<string, unknown>) =>
      stub.getToolCb('haszno_account_configure')({ confirm: true, ...args })
    const written = () => JSON.parse(fsState.writtenContent!) as Record<string, string>

    it.each(['https://shop.haszno.com', 'http://haszno.com', 'https://haszno.com.evil.example', 'https://u:p@haszno.com', 'https://haszno.com/x', 'http://192.168.1.5'])(
      'refuses %s and writes nothing', async (apiUrl) => {
        expect(isError(await configure({ apiUrl, apiKey: 'k' }))).toBe(true)
        expect(fsState.writtenContent).toBeNull()
      })

    it.each(['https://haszno.com/', 'http://localhost:3000', 'http://127.0.0.1:8787', 'http://[::1]:3000'])(
      'accepts %s', async (apiUrl) => {
        expect(isError(await configure({ apiUrl, apiKey: 'k' }))).toBe(false)
      })

    it('drops every old credential when the origin changes', async () => {
      fsState.existingContent = JSON.stringify({
        apiUrl: 'http://localhost:3000', apiKey: 'old', basicAuth: 'a:b', adminToken: 'haszno_adm_old', other: 'kept',
      })
      await configure({ apiUrl: 'https://haszno.com', basicAuth: 'u:p' })
      expect(written()).toEqual({ apiUrl: 'https://haszno.com', basicAuth: 'u:p', other: 'kept' })
    })

    it('removes the other auth method and keeps the admin token on the same origin', async () => {
      fsState.existingContent = JSON.stringify({ apiUrl: 'https://haszno.com', basicAuth: 'a:b', adminToken: 'haszno_adm_x' })
      await configure({ apiUrl: 'https://haszno.com', apiKey: 'new' })
      expect(written()).toEqual({ apiUrl: 'https://haszno.com', apiKey: 'new', adminToken: 'haszno_adm_x' })
    })

    it('makes the file owner-only, also when it already existed', async () => {
      fsState.existingContent = '{}'
      await configure({ apiUrl: 'https://haszno.com', apiKey: 'k' })
      expect(fsState.chmod).toBe(0o600)
    })
  })

  // ── haszno_account_whoami ───────────────────────────────────────────────────

  describe('haszno_account_whoami', () => {
    it('returns identity including tokenScope', async () => {
      const result = await stub.getToolCb('haszno_account_whoami')({})
      expect(isError(result)).toBe(false)
      const data = parseResult(result) as WhoAmI
      expect(data.email).toBe('bolt@example.com')
      expect(data.shopName).toBe('Teszt Bolt Kft.')
      expect(data.tokenScope).toBe('write')
      expect(client.auth.me).toHaveBeenCalledTimes(1)
    })

    it('returns an error result with 401 hint on auth failure', async () => {
      const err401 = new HasznoApiError(401, 'Érvényes Bearer token szükséges')
      vi.mocked(client.auth.me).mockRejectedValueOnce(err401)
      const result = await stub.getToolCb('haszno_account_whoami')({})
      expect(isError(result)).toBe(true)
      const { content } = result as { content: Array<{ text: string }> }
      // The 401 hint in account.ts embeds "token érvénytelen" into the message
      expect(content[0].text).toContain('token érvénytelen')
    })

    it('returns an error result when auth.me throws a generic error', async () => {
      vi.mocked(client.auth.me).mockRejectedValueOnce(new Error('network error'))
      const result = await stub.getToolCb('haszno_account_whoami')({})
      expect(isError(result)).toBe(true)
      const { content } = result as { content: Array<{ text: string }> }
      expect(content[0].text).toContain('sikertelen')
    })
  })

  // ── haszno_auth_revoke_token ────────────────────────────────────────────────

  describe('haszno_auth_revoke_token', () => {
    it('calls revokeCurrentToken and returns ok: true', async () => {
      const result = await stub.getToolCb('haszno_auth_revoke_token')({ confirm: true })
      expect(isError(result)).toBe(false)
      const data = parseResult(result) as Record<string, unknown>
      expect(data.ok).toBe(true)
      expect(client.auth.revokeCurrentToken).toHaveBeenCalledTimes(1)
    })

    it('returns an error result when revokeCurrentToken rejects', async () => {
      vi.mocked(client.auth.revokeCurrentToken).mockRejectedValueOnce(
        new HasznoApiError(400, 'Csak Bearer tokennel hívható'),
      )
      const result = await stub.getToolCb('haszno_auth_revoke_token')({ confirm: true })
      expect(isError(result)).toBe(true)
      const { content } = result as { content: Array<{ text: string }> }
      expect(content[0].text).toContain('sikertelen')
    })
  })
})
