/**
 * Unit tests for src/tools/admin.ts
 *
 * Covers:
 *  - No admin token → no admin tools registered
 *  - Admin token + read scope → only read tools; write tools absent
 *  - Admin token + write scope → write tools require confirm: true
 *  - Correct paths / methods / headers on every tool
 *  - Admin token never appears in outputs or error messages (masked)
 *  - 401 at startup whoami → no tools registered
 *  - Path guards on haszno_admin_get and haszno_admin_request
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  registerAdminTools,
  fetchAdminWhoami,
  resolveAdminConnection,
  isAdminToken,
  ADMIN_TOKEN_PREFIX,
  type AdminHttpOptions,
  type AdminWhoami,
} from '../tools/admin.js'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

// ── Stub McpServer ────────────────────────────────────────────────────────────

type ToolCb = (args: Record<string, unknown>) => Promise<unknown>

function makeStubServer(): { server: McpServer; getToolCb: (name: string) => ToolCb; toolNames: () => string[] } {
  const tools = new Map<string, ToolCb>()
  const server = {
    registerTool: (_name: string, _cfg: unknown, cb: ToolCb) => {
      tools.set(_name, cb)
      return {}
    },
  } as unknown as McpServer
  return {
    server,
    getToolCb: (name) => {
      const cb = tools.get(name)
      if (!cb) throw new Error(`Tool "${name}" not registered`)
      return cb
    },
    toolNames: () => [...tools.keys()].sort(),
  }
}

// ── Mock fetch helpers ────────────────────────────────────────────────────────

type FetchCall = { url: string; method: string; body: unknown; headers: Record<string, string> }

function makeFetch(status: number, body: unknown): { fn: typeof fetch; calls: FetchCall[] } {
  const calls: FetchCall[] = []
  const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const rawBody = init?.body
    let parsedBody: unknown = undefined
    if (typeof rawBody === 'string') {
      try { parsedBody = JSON.parse(rawBody) } catch { parsedBody = rawBody }
    }
    calls.push({
      url: String(url),
      method: (init?.method ?? 'GET').toUpperCase(),
      body: parsedBody,
      headers: (init?.headers ?? {}) as Record<string, string>,
    })
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  }) as unknown as typeof fetch
  return { fn, calls }
}

function make401Fetch(): typeof fetch {
  return vi.fn(async () =>
    new Response(JSON.stringify({ error: 'Unauthorized', code: 'unauthenticated' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    }),
  ) as unknown as typeof fetch
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const FAKE_TOKEN = 'haszno_adm_test1234567890'
const BASE_URL = 'https://haszno.com'

function makeOpts(token = FAKE_TOKEN, fetchFn?: typeof fetch): AdminHttpOptions {
  return { adminToken: token, baseUrl: BASE_URL, fetch: fetchFn }
}

function makeWhoami(overrides: Partial<AdminWhoami> = {}): AdminWhoami {
  return { email: 'agent@haszno.com', name: 'Test Agent', readOnly: false, scope: 'admin', ...overrides }
}

async function call(
  getToolCb: (name: string) => ToolCb,
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ text: string; isError?: boolean }> {
  const cb = getToolCb(name)
  const result = await cb(args)
  const r = result as { content: Array<{ type: string; text: string }>; isError?: boolean }
  return { text: r.content[0]?.text ?? '', isError: r.isError }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('isAdminToken()', () => {
  it('returns true for tokens starting with haszno_adm_', () => {
    expect(isAdminToken('haszno_adm_abc123')).toBe(true)
  })
  it('returns false for regular shop tokens', () => {
    expect(isAdminToken('haszno_shop_abc123')).toBe(false)
  })
  it('returns false for undefined', () => {
    expect(isAdminToken(undefined)).toBe(false)
  })
  it('ADMIN_TOKEN_PREFIX is "haszno_adm_"', () => {
    expect(ADMIN_TOKEN_PREFIX).toBe('haszno_adm_')
  })
})

describe('fetchAdminWhoami()', () => {
  it('returns whoami result on success', async () => {
    const { fn } = makeFetch(200, { email: 'x@haszno.com', readOnly: false })
    const result = await fetchAdminWhoami(makeOpts(FAKE_TOKEN, fn))
    expect(result).toMatchObject({ email: 'x@haszno.com' })
  })

  it('returns null and writes to stderr on 401', async () => {
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const result = await fetchAdminWhoami(makeOpts(FAKE_TOKEN, make401Fetch()))
    expect(result).toBeNull()
    expect(stderrSpy).toHaveBeenCalledOnce()
    // stderr message must NOT contain the raw token
    const msg = String((stderrSpy.mock.calls[0] as string[])[0])
    expect(msg).not.toContain(FAKE_TOKEN)
    stderrSpy.mockRestore()
  })

  it('returns null and writes to stderr on network error', async () => {
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    const errorFetch = vi.fn(() => Promise.reject(new Error('connection refused'))) as unknown as typeof fetch
    const result = await fetchAdminWhoami(makeOpts(FAKE_TOKEN, errorFetch))
    expect(result).toBeNull()
    expect(stderrSpy).toHaveBeenCalledOnce()
    stderrSpy.mockRestore()
  })
})

describe('registerAdminTools() — read scope', () => {
  let getToolCb: (name: string) => ToolCb
  let toolNames: () => string[]
  let calls: FetchCall[]

  const READ_TOOLS = [
    'haszno_admin_whoami',
    'haszno_admin_summary',
    'haszno_admin_visits',
    'haszno_admin_insights',
    'haszno_admin_errors',
    'haszno_admin_activity',
    'haszno_admin_team',
    'haszno_admin_conversations',
    'haszno_admin_conversation',
    'haszno_admin_get',
    'haszno_admin_jobs',
    'haszno_admin_deploy_status',
  ]

  const WRITE_TOOLS = [
    'haszno_admin_run_job',
    'haszno_admin_deploy',
    'haszno_admin_request',
  ]

  beforeEach(() => {
    const { fn, calls: c } = makeFetch(200, {})
    calls = c
    const stub = makeStubServer()
    getToolCb = stub.getToolCb
    toolNames = stub.toolNames
    registerAdminTools(stub.server, makeOpts(FAKE_TOKEN, fn), makeWhoami({ readOnly: false }))
  })

  it('registers all read tools', () => {
    for (const name of READ_TOOLS) {
      expect(toolNames()).toContain(name)
    }
  })

  it('registers all write tools when not read-only', () => {
    for (const name of WRITE_TOOLS) {
      expect(toolNames()).toContain(name)
    }
  })

  it('total tool count is 15', () => {
    expect(toolNames()).toHaveLength(15)
  })

  it('haszno_admin_summary GETs /api/support/admin/visits/summary', async () => {
    await call(getToolCb, 'haszno_admin_summary', {})
    expect(calls[0]?.url).toBe(`${BASE_URL}/api/support/admin/visits/summary`)
    expect(calls[0]?.method).toBe('GET')
  })

  it('haszno_admin_summary passes days as query param', async () => {
    await call(getToolCb, 'haszno_admin_summary', { days: 7 })
    expect(calls[0]?.url).toBe(`${BASE_URL}/api/support/admin/visits/summary?days=7`)
  })

  it('haszno_admin_visits GETs /api/support/admin/visits with query params', async () => {
    await call(getToolCb, 'haszno_admin_visits', { who: 'human', limit: 10 })
    expect(calls[0]?.url).toContain('/api/support/admin/visits')
    expect(calls[0]?.url).toContain('who=human')
    expect(calls[0]?.url).toContain('limit=10')
    expect(calls[0]?.method).toBe('GET')
  })

  it('haszno_admin_conversations passes status query param', async () => {
    await call(getToolCb, 'haszno_admin_conversations', { status: 'open' })
    expect(calls[0]?.url).toContain('status=open')
  })

  it('haszno_admin_conversation encodes the id in the path', async () => {
    await call(getToolCb, 'haszno_admin_conversation', { id: 'conv-123' })
    expect(calls[0]?.url).toContain('/api/support/admin/conversations/conv-123')
  })

  it('haszno_admin_jobs GETs /api/support/admin/jobs', async () => {
    await call(getToolCb, 'haszno_admin_jobs', {})
    expect(calls[0]?.url).toBe(`${BASE_URL}/api/support/admin/jobs`)
  })

  it('haszno_admin_deploy_status GETs /api/support/admin/deploy/status', async () => {
    await call(getToolCb, 'haszno_admin_deploy_status', {})
    expect(calls[0]?.url).toBe(`${BASE_URL}/api/support/admin/deploy/status`)
  })

  it('every request carries Authorization: Bearer <token>', async () => {
    await call(getToolCb, 'haszno_admin_summary', {})
    expect(calls[0]?.headers['Authorization']).toBe(`Bearer ${FAKE_TOKEN}`)
  })

  it('token never appears in a successful response text', async () => {
    const { text } = await call(getToolCb, 'haszno_admin_whoami', {})
    expect(text).not.toContain(FAKE_TOKEN)
  })
})

describe('registerAdminTools() — read-only scope', () => {
  let toolNames: () => string[]

  beforeEach(() => {
    const { fn } = makeFetch(200, {})
    const stub = makeStubServer()
    toolNames = stub.toolNames
    // Provide read-only whoami result
    registerAdminTools(stub.server, makeOpts(FAKE_TOKEN, fn), makeWhoami({ readOnly: true }))
  })

  it('does NOT register write tools when readOnly is true', () => {
    expect(toolNames()).not.toContain('haszno_admin_run_job')
    expect(toolNames()).not.toContain('haszno_admin_deploy')
    expect(toolNames()).not.toContain('haszno_admin_deploy')
    expect(toolNames()).not.toContain('haszno_admin_request')
  })

  it('still registers all read tools', () => {
    expect(toolNames()).toContain('haszno_admin_whoami')
    expect(toolNames()).toContain('haszno_admin_summary')
    expect(toolNames()).toContain('haszno_admin_jobs')
    expect(toolNames()).toContain('haszno_admin_deploy_status')
  })

  it('registers exactly 12 tools (all read)', () => {
    expect(toolNames()).toHaveLength(12)
  })
})

describe('registerAdminTools() — scope: admin:read gating', () => {
  it('does NOT register write tools when scope is "admin:read"', () => {
    const { fn } = makeFetch(200, {})
    const stub = makeStubServer()
    registerAdminTools(stub.server, makeOpts(FAKE_TOKEN, fn), makeWhoami({ readOnly: false, scope: 'admin:read' }))
    expect(stub.toolNames()).not.toContain('haszno_admin_run_job')
    expect(stub.toolNames()).not.toContain('haszno_admin_request')
  })
})

describe('write tools — confirm gate', () => {
  let getToolCb: (name: string) => ToolCb
  let calls: FetchCall[]

  beforeEach(() => {
    const { fn, calls: c } = makeFetch(200, { ok: true })
    calls = c
    const stub = makeStubServer()
    getToolCb = stub.getToolCb
    registerAdminTools(stub.server, makeOpts(FAKE_TOKEN, fn), makeWhoami())
  })

  it('haszno_admin_run_job returns error without confirm', async () => {
    const { isError, text } = await call(getToolCb, 'haszno_admin_run_job', { slug: 'my-job' })
    expect(isError).toBe(true)
    expect(text.toLowerCase()).toContain('confirm')
    expect(calls).toHaveLength(0)
  })

  it('haszno_admin_run_job POSTs to /api/support/admin/jobs/:slug/run with confirm: true', async () => {
    await call(getToolCb, 'haszno_admin_run_job', { slug: 'my-job', confirm: true })
    expect(calls[0]?.url).toBe(`${BASE_URL}/api/support/admin/jobs/my-job/run`)
    expect(calls[0]?.method).toBe('POST')
  })

  it('haszno_admin_deploy returns error without confirm', async () => {
    const { isError } = await call(getToolCb, 'haszno_admin_deploy', { ref: 'main' })
    expect(isError).toBe(true)
    expect(calls).toHaveLength(0)
  })

  it('haszno_admin_deploy POSTs with ref when confirmed', async () => {
    await call(getToolCb, 'haszno_admin_deploy', { ref: 'main', confirm: true })
    expect(calls[0]?.url).toBe(`${BASE_URL}/api/support/admin/deploy`)
    expect(calls[0]?.method).toBe('POST')
    expect(calls[0]?.body).toMatchObject({ ref: 'main' })
  })

  it('haszno_admin_request requires confirm', async () => {
    const { isError } = await call(getToolCb, 'haszno_admin_request', {
      method: 'POST',
      path: '/api/support/admin/something',
    })
    expect(isError).toBe(true)
  })

  it('haszno_admin_request sends correct method and body when confirmed', async () => {
    await call(getToolCb, 'haszno_admin_request', {
      method: 'POST',
      path: '/api/support/admin/something',
      body: { key: 'value' },
      confirm: true,
    })
    expect(calls[0]?.url).toBe(`${BASE_URL}/api/support/admin/something`)
    expect(calls[0]?.method).toBe('POST')
    expect(calls[0]?.body).toMatchObject({ key: 'value' })
  })
})

describe('path guard — haszno_admin_get', () => {
  let getToolCb: (name: string) => ToolCb

  beforeEach(() => {
    const { fn } = makeFetch(200, {})
    const stub = makeStubServer()
    getToolCb = stub.getToolCb
    registerAdminTools(stub.server, makeOpts(FAKE_TOKEN, fn), makeWhoami())
  })

  it('allows /api/support/admin/ paths', async () => {
    const { isError } = await call(getToolCb, 'haszno_admin_get', { path: '/api/support/admin/team' })
    expect(isError).toBeUndefined()
  })

  it('allows /api/admin/ paths', async () => {
    const { isError } = await call(getToolCb, 'haszno_admin_get', { path: '/api/admin/something' })
    expect(isError).toBeUndefined()
  })

  it('rejects other paths', async () => {
    const { isError, text } = await call(getToolCb, 'haszno_admin_get', { path: '/api/v1/products' })
    expect(isError).toBe(true)
    expect(text).toContain('/api/support/admin/')
  })

  it.each(['/api/admin/../v1/products', '/api/support/admin/%2e%2e/%2E%2e/v1/products', '/api/admin\\..\\v1', '//evil.hu/api/admin/x'])(
    'rejects a path that leaves the admin base: %s', async (path) => {
      expect((await call(getToolCb, 'haszno_admin_get', { path })).isError).toBe(true)
    })
})

describe('path guard — haszno_admin_request', () => {
  let getToolCb: (name: string) => ToolCb

  beforeEach(() => {
    const { fn } = makeFetch(200, {})
    const stub = makeStubServer()
    getToolCb = stub.getToolCb
    registerAdminTools(stub.server, makeOpts(FAKE_TOKEN, fn), makeWhoami())
  })

  it('rejects paths outside admin namespace', async () => {
    const { isError } = await call(getToolCb, 'haszno_admin_request', {
      method: 'DELETE',
      path: '/api/v1/users/42',
      confirm: true,
    })
    expect(isError).toBe(true)
  })

  it('allows /api/admin/ paths', async () => {
    const { isError } = await call(getToolCb, 'haszno_admin_request', {
      method: 'POST',
      path: '/api/admin/flush',
      confirm: true,
    })
    expect(isError).toBeUndefined()
  })
})

describe('token masking in error output', () => {
  it('admin token is NOT present in a 401 error message from an API call', async () => {
    const errorFetch = vi.fn(async () =>
      new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as unknown as typeof fetch

    const stub = makeStubServer()
    registerAdminTools(stub.server, makeOpts(FAKE_TOKEN, errorFetch), makeWhoami())
    const cb = stub.getToolCb('haszno_admin_summary')
    const result = await cb({}) as { content: Array<{ text: string }>; isError: boolean }
    expect(result.isError).toBe(true)
    expect(result.content[0]?.text).not.toContain(FAKE_TOKEN)
  })
})

describe('admin requests — attempts, empty bodies and host', () => {
  const opts = (fn: unknown): AdminHttpOptions =>
    ({ adminToken: 'haszno_adm_test1234', baseUrl: 'https://api.test', fetch: fn as typeof fetch })
  const reg = (fn: unknown) => {
    const stub = makeStubServer()
    registerAdminTools(stub.server, opts(fn), { email: 'a@example.com', scope: 'admin:write' })
    return stub.getToolCb
  }

  it.each([
    ['haszno_admin_run_job', { slug: 'x' }],
    ['haszno_admin_deploy', {}],
    ['haszno_admin_request', { method: 'POST', path: '/api/admin/x' }],
  ])('%s is sent once even when the server answers 502', async (name, args) => {
    const { fn, calls } = makeFetch(502, { error: 'bad gateway' })
    const res = await reg(fn)(name)({ ...args, confirm: true }) as { isError?: boolean }
    expect(res.isError).toBe(true)
    expect(calls).toHaveLength(1)
  })

  it('an empty 204 answer counts as success', async () => {
    const fn = vi.fn(async () => new Response(null, { status: 204 }))
    const res = await reg(fn)('haszno_admin_request')({ method: 'DELETE', path: '/api/admin/x', confirm: true }) as { isError?: boolean }
    expect(res.isError).toBeUndefined()
  })

  it('the startup check is tried once', async () => {
    const { fn, calls } = makeFetch(503, {})
    expect(await fetchAdminWhoami(opts(fn))).toBeNull()
    expect(calls).toHaveLength(1)
  })

  it('a config token only goes to the apiUrl of the config file', () => {
    const config = { adminToken: 'haszno_adm_cfg', apiUrl: 'https://staging.test' }
    expect(resolveAdminConnection({}, config)).toEqual({ adminToken: 'haszno_adm_cfg', baseUrl: 'https://staging.test' })
    expect(resolveAdminConnection({}, { adminToken: 'haszno_adm_cfg\n', file: '/x/config.json' })).toEqual({ adminToken: 'haszno_adm_cfg', keySource: '/x/config.json' })
    expect(resolveAdminConnection({ apiUrl: 'https://staging.test/' }, config).adminToken).toBe('haszno_adm_cfg')
    expect(resolveAdminConnection({ apiUrl: 'https://env.test' }, config)).toEqual({ baseUrl: 'https://env.test' })
    expect(resolveAdminConnection({ adminToken: 'haszno_adm_env' }, config)).toEqual({ adminToken: 'haszno_adm_env', baseUrl: 'https://staging.test' })
  })
})

describe('the admin token is masked when an error quotes it', () => {
  const token = 'haszno_adm_quoted_secret'

  it('in an API error', async () => {
    const { fn } = makeFetch(400, { error: `bad header Bearer ${token}` })
    const stub = makeStubServer()
    registerAdminTools(stub.server, { adminToken: token, baseUrl: 'https://api.test', fetch: fn }, { email: 'a@example.com' })
    const res = await stub.getToolCb('haszno_admin_summary')({})
    expect(JSON.stringify(res)).toContain('bad header')
    expect(JSON.stringify(res)).not.toContain('quoted_secret')
  })

  it.each([
    [token, 'invalid header value', 1],
    ['haszno_adm_first\nquoted_secret', 'HASZNO_ADMIN_TOKEN', 0], // refused before it reaches fetch
    ['haszno_adm_first\nquoted_secret', '/x/config.json', 0, '/x/config.json'],
  ])('in a startup exception', async (adminToken, reason, requests, keySource?: string) => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    try {
      const fn = vi.fn(async () => { throw new Error(`invalid header value: Bearer ${adminToken}`) }) as unknown as typeof fetch
      expect(await fetchAdminWhoami({ adminToken, keySource, baseUrl: 'https://api.test', fetch: fn })).toBeNull()
      const out = write.mock.calls.map((c) => String(c[0])).join('')
      expect(out).toContain(reason)
      expect(fn).toHaveBeenCalledTimes(requests)
      expect(out).not.toContain('quoted_secret')
    } finally {
      write.mockRestore()
    }
  })
})
