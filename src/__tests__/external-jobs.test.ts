import { describe, expect, it, vi } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerExternalJobTools } from '../tools/external-jobs.js'
import { registerJobTools } from '../tools/jobs.js'
import type { HttpOptions } from '../client/http.js'

type ToolCb = (args: Record<string, unknown>) => Promise<unknown>
type Call = { url: string; method: string; body: unknown }

function setup(status = 200, body: unknown = { ok: true }) {
  const tools = new Map<string, ToolCb>()
  const server = { registerTool: (name: string, _cfg: unknown, cb: ToolCb) => { tools.set(name, cb); return {} } } as unknown as McpServer
  const calls: Call[] = []
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), method: (init?.method ?? 'GET').toUpperCase(), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
    return new Response(JSON.stringify(body), { status })
  }) as unknown as typeof fetch
  const opts: HttpOptions = { baseUrl: 'https://test.haszno.com', apiKey: 'haszno_testtoken', fetch: fetchFn }
  registerExternalJobTools(server, opts)
  const tool = (name: string) => { const cb = tools.get(name); if (!cb) throw new Error(`missing ${name}`); return cb }
  return { tools, tool, calls }
}

const text = (r: unknown) => (r as { content: Array<{ text: string }> }).content[0].text
const isError = (r: unknown) => !!(r as { isError?: boolean }).isError

describe('external job tools', () => {
  it('registers all eight tools, also through registerJobTools', () => {
    const { tools } = setup()
    expect([...tools.keys()].sort()).toEqual([
      'haszno_job_apply_packet', 'haszno_job_chance', 'haszno_job_external_applications', 'haszno_job_form_answers', 'haszno_job_get',
      'haszno_job_report_application', 'haszno_jobs_best', 'haszno_jobs_search',
    ])
    const names: string[] = []
    registerJobTools({ registerTool: (n: string) => { names.push(n); return {} } } as unknown as McpServer, { baseUrl: 'https://x', apiKey: 'haszno_t' })
    expect(names).toContain('haszno_jobs_search')
    expect(names).toContain('haszno_shop_job_apply')
  })

  it('haszno_jobs_search maps filters to the query string', async () => {
    const { tool, calls } = setup(200, { items: [], total: 0 })
    await tool('haszno_jobs_search')({ q: 'react', country: 'sk', remote: true, withSalary: true, trust: 'high', minTrust: 70, sort: 'salary_desc', pageSize: 10 })
    const u = new URL(calls[0].url)
    expect(u.pathname).toBe('/api/v1/shop/agent/jobs')
    expect(Object.fromEntries(u.searchParams)).toEqual({ q: 'react', country: 'SK', remote: '1', salary: '1', trust: 'high', minTrust: '70', sort: 'salary_desc', pageSize: '10' })
    await tool('haszno_jobs_search')({})
    expect(calls[1].url).toBe('https://test.haszno.com/api/v1/shop/agent/jobs')
  })

  it('a town goes into place and km', async () => {
    const { tool, calls } = setup(200, { items: [], total: 0 })
    await tool('haszno_jobs_search')({ q: 'raktáros', place: 'Békéscsaba', km: 0 })
    expect(Object.fromEntries(new URL(calls[0].url).searchParams)).toEqual({ q: 'raktáros', place: 'Békéscsaba', km: '0' })
  })

  it('warns when the server did not use the town', async () => {
    const old = await setup(200, { items: [], total: 0 }).tool('haszno_jobs_search')({ place: 'Gyula' })
    expect(text(old)).toContain('bárhol lehetnek')
    const now = await setup(200, { items: [], total: 0, understood: { q: null, place: 'Gyula', km: 30 } }).tool('haszno_jobs_search')({ place: 'Gyula' })
    expect(text(now)).not.toContain('warning')
  })

  it('haszno_jobs_best and haszno_job_chance read the two routes', async () => {
    const { tool, calls } = setup(200, { items: [] })
    await tool('haszno_jobs_best')({ place: 'Szeged', km: 50, country: 'hu', remote: true, limit: 5 })
    await tool('haszno_job_chance')({ id: 7 })
    const best = new URL(calls[0].url)
    expect(best.pathname).toBe('/api/v1/shop/agent/jobs/best')
    expect(Object.fromEntries(best.searchParams)).toEqual({ place: 'Szeged', km: '50', country: 'HU', remote: '1', limit: '5' })
    expect(calls[1]).toMatchObject({ url: 'https://test.haszno.com/api/v1/shop/agent/jobs/7/chance', method: 'GET' })
  })

  it('tells a missing job, a missing CV and a server without these routes apart', async () => {
    const said = async (name: string, status: number, body: unknown) => {
      const r = await setup(status, body).tool(name)({ id: 7 })
      expect(isError(r)).toBe(true)
      return text(r)
    }
    expect(await said('haszno_job_chance', 404, { error: 'Nem található', code: 'not_found' })).toContain('még nem ismeri')
    expect(await said('haszno_jobs_best', 400, { error: 'Érvénytelen állás.' })).toContain('még nem ismeri')
    const gone = await said('haszno_job_chance', 404, { error: 'Állás nem található.' })
    expect(gone).toContain('Állás nem található')
    expect(gone).not.toContain('még nem ismeri')
    expect(await said('haszno_job_chance', 400, { error: 'Érvénytelen állás.' })).not.toContain('még nem ismeri')
    expect(await said('haszno_job_chance', 404, { error: 'x', code: 'no_profile' })).not.toContain('még nem ismeri')
    expect(await said('haszno_jobs_best', 409, { error: 'x', code: 'no_cv' })).toContain('haszno.com/oneletrajzom')
  })

  it('haszno_job_get calls the detail route; 410 gets a hint', async () => {
    const ok = setup(200, { id: 7 })
    await ok.tool('haszno_job_get')({ id: 7 })
    expect(ok.calls[0].url).toContain('/api/v1/shop/agent/jobs/7')
    const gone = setup(410, { error: 'Ez az állás már lejárt.' })
    const r = await gone.tool('haszno_job_get')({ id: 7 })
    expect(isError(r)).toBe(true)
    expect(text(r)).toContain('410')
  })

  it('haszno_job_apply_packet needs an id or url', async () => {
    const { tool, calls } = setup(200, { job: null })
    expect(isError(await tool('haszno_job_apply_packet')({}))).toBe(true)
    expect(calls).toHaveLength(0)
    await tool('haszno_job_apply_packet')({ externalJobId: 5 })
    expect(calls[0].url).toContain('/api/v1/shop/jobs/autofill/packet?externalJobId=5')
  })

  it('haszno_job_report_application posts via=kozvetlen; 403 explains the write scope', async () => {
    const ok = setup(200, { id: 1 })
    await ok.tool('haszno_job_report_application')({ externalJobId: 5, url: 'https://e.com/j/5', status: 'bekuldve' })
    expect(ok.calls[0]).toMatchObject({ method: 'POST', body: { externalJobId: 5, url: 'https://e.com/j/5', status: 'bekuldve', via: 'kozvetlen' } })
    expect(ok.calls[0].url).toContain('/api/v1/shop/jobs/autofill/applications')
    const denied = setup(403, { error: 'read token' })
    expect(text(await denied.tool('haszno_job_report_application')({ url: 'https://e.com', status: 'kitoltve' }))).toContain('írási jogú')
    const readDenied = setup(403, { error: 'Nincs hozzájárulás.', code: 'no_consent' })
    const rt = text(await readDenied.tool('haszno_job_get')({ id: 1 }))
    expect(rt).not.toContain('írási jogú')
    expect(rt).toContain('code: no_consent')
    const flaky = setup(503, { error: 'down' })
    await flaky.tool('haszno_job_report_application')({ url: 'https://e.com', status: 'kitoltve' })
    expect(flaky.calls).toHaveLength(1)
    const noProfile = setup(404, { error: 'Előbb hozd létre a Haszno állásprofilodat.', code: 'no_profile' })
    expect(text(await noProfile.tool('haszno_job_apply_packet')({ externalJobId: 1 }))).toContain('haszno_shop_job_profile_save')
  })

  it('form answers and the applications list hit their routes', async () => {
    const { tool, calls } = setup(200, { answers: [], items: [] })
    await tool('haszno_job_form_answers')({ url: 'https://e.com', fields: [{ id: 'a', label: 'Név', type: 'text' }] })
    await tool('haszno_job_external_applications')({})
    expect(calls.map((c) => [c.method, new URL(c.url).pathname])).toEqual([
      ['POST', '/api/v1/shop/jobs/autofill/answers'],
      ['GET', '/api/v1/shop/my/external-applications'],
    ])
  })
})
