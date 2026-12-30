import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { servePage, startEgo, type Run, type StartEgo } from '../client/page-look.js'
import { closeScript, lookDocument } from '../client/page-look-script.js'
import { registerPageLookTool } from '../tools/page-look.js'

const KEY = 'haszno_test_fixture'
const dir = mkdtempSync(join(tmpdir(), 'haszno-look-test-'))
const page = join(dir, 'a.html')
writeFileSync(page, '<title>Minta</title><button>Mentés</button>')

const ended: Run = { code: 0, stdout: '', stderr: '', timedOut: false, missing: false }
const dataOf = (script: string) => JSON.parse(/^const DATA = (.*);$/m.exec(script)![1]!)
const clear = { screenshot: '', snapshot: 'szöveg', truncated: false, errors: [], brokenImages: [], overflow: null, steps: [] }
/** An ego-browser that answers every look with `answer`. */
const answering = (answer: object = {}, code = 0) => vi.fn<StartEgo>(async (script) => {
  if (!script.includes('const DATA =')) return ended
  const { mark, screenshot } = dataOf(script)
  if (!('screenshot' in answer)) writeFileSync(screenshot, 'image fixture')
  return { ...ended, code, stdout: `${mark}${JSON.stringify({ ...clear, screenshot, ...answer })}\n` }
})

async function call(args: Record<string, unknown>, start: StartEgo) {
  const server = new McpServer({ name: 'test', version: '0' })
  registerPageLookTool(server, { apiKey: KEY, baseUrl: 'https://haszno.test' }, start)
  const client = new Client({ name: 'test', version: '0' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  try {
    const result = await client.callTool({ name: 'haszno_page_inspect', arguments: { out: dir, ...args } })
    return { error: result.isError === true, text: (result.content as { text: string }[])[0]!.text }
  } finally {
    await client.close()
  }
}

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('haszno_page_inspect', () => {
  it('serves a sandboxed preview on one loopback GET path, without executing Markdown as HTML', async () => {
    const server = await servePage(lookDocument('<script>alert(1)</script>', 'markdown'))
    try {
      expect(new URL(server.url).hostname).toBe('127.0.0.1')
      const response = await fetch(server.url)
      const policy = response.headers.get('content-security-policy')
      expect(policy).toContain('sandbox allow-scripts;')
      expect(policy).toContain("connect-src 'none'")
      expect(await response.text()).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
      expect((await fetch(server.url, { method: 'POST' })).status).toBe(404)
      expect((await fetch(server.url + '/other')).status).toBe(404)
    } finally {
      server.close()
    }
  })

  it('looks at a local file on both sizes without a request', async () => {
    const request = vi.fn()
    vi.stubGlobal('fetch', request)
    const r = await call({ page }, answering())
    expect(r.error).toBe(false)
    expect(JSON.parse(r.text)).toMatchObject({ page, revision: null, title: 'Minta', ok: true, views: [{ size: 'phone', width: 375 }, { size: 'desktop', width: 1280 }] })
    expect(request).not.toHaveBeenCalled()
  })

  it('reads a saved revision, never hands the key over, and refuses another revision', async () => {
    const request = vi.fn(async (_url: string | URL | Request) => Response.json({ title: 'A', revision: 'r3', html: '<p>x</p>' }))
    vi.stubGlobal('fetch', request)
    const start = answering()
    const r = await call({ page: 'a', revision: 'r3', size: 'phone' }, start)
    expect(JSON.parse(r.text)).toMatchObject({ page: 'workspace/a', revision: 'r3', ok: true })
    expect(String(request.mock.calls[0]![0])).toBe('https://haszno.test/api/agent/pages/workspace/a?revision=r3')
    expect(start).toHaveBeenCalledTimes(1)
    expect(start.mock.calls[0]![0]).not.toContain(KEY)
    expect(await call({ page: 'a', revision: 'r1' }, start)).toMatchObject({ error: true, text: expect.stringContaining('requested revision') })
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('answers ok: false for a problem or a failed step, which is no tool error', async () => {
    const steps = [{ do: 'click', on: '#x' }, { do: 'expect', text: 'Kész' }]
    const r = await call({ page, size: 'phone', steps }, answering({ steps: [{ ok: true, detail: 'x', changed: true }] }))
    expect(r.error).toBe(false)
    expect(JSON.parse(r.text)).toMatchObject({ ok: false, views: [{ steps: [{ step: steps[0], ok: true }, { step: steps[1], ok: false, detail: 'did not run' }] }] })
    expect(JSON.parse((await call({ page }, answering({ brokenImages: ['a.png'] }))).text).ok).toBe(false)
  })

  it('does not report success without a screenshot or after a browser process failure', async () => {
    for (const start of [answering({ screenshot: '' }), answering({}, 1)]) {
      const result = await call({ page, size: 'phone' }, start)
      expect(JSON.parse(result.text)).toMatchObject({ ok: false })
    }
  })

  it.skipIf(process.platform === 'win32')('does not read symlinks or named pipes', async () => {
    const link = join(dir, 'link.md')
    const pipe = join(dir, 'pipe.html')
    symlinkSync(page, link)
    execFileSync('mkfifo', [pipe])
    const start = answering()
    for (const path of [link, pipe]) expect((await call({ page: path }, start)).error).toBe(true)
    expect(start).not.toHaveBeenCalled()
  })

  it('refuses wrong input before it starts anything', async () => {
    const start = answering()
    const click = { do: 'click', on: '#x' }
    for (const args of [
      { page: '../a' }, { page: join(dir, 'missing.html') }, { page, revision: 'r1' }, { page, size: 'tablet' }, { page, steps: [] }, { page, steps: Array(21).fill(click) },
      { page, steps: [{ do: 'wait', ms: 5001 }] }, { page, steps: [{ do: 'eval', on: 'a' }] }, { page, steps: [{ do: 'expect', on: 'a', text: 'b' }] },
      { page, steps: [{ do: 'expect', on: 'text=""' }] }, { page, steps: [{ do: 'expect', on: 'text=  ' }] },
    ]) expect((await call(args, start)).error, JSON.stringify(args)).toBe(true)
    expect(start).not.toHaveBeenCalled()
  })

  it('closes its space at the time limit, and leaves no empty folder', async () => {
    const scripts: string[] = []
    const r = await call({ page, size: 'phone', out: undefined }, async (script) => { scripts.push(script); return { ...ended, code: null, timedOut: true } })
    expect(JSON.parse(r.text).views[0].errors[0].message).toContain('90 seconds')
    expect(scripts[1]).toBe(closeScript(dataOf(scripts[0]!).space))
    expect(existsSync(join(dataOf(scripts[0]!).screenshot, '..'))).toBe(false)
  })

  it('includes explicit waits in the deadline and warns if fallback cleanup fails', async () => {
    const start = vi.fn<StartEgo>(async () => ({ ...ended, code: null, timedOut: true }))
    const result = await call({ page, size: 'phone', steps: Array(20).fill({ do: 'wait', ms: 5000 }) }, start)
    expect(start.mock.calls[0]![1].limitMs).toBe(190_000)
    expect(JSON.parse(result.text).views[0].errors[1].message).toContain('cleanup')
  })

  it('keeps a successful viewport when the next process fails', async () => {
    const start = answering()
    const result = await call({ page }, async (script, opts) => {
      if (script.includes('const DATA =') && dataOf(script).size === 'desktop') return { ...ended, code: 1 }
      return start(script, opts)
    })
    expect(JSON.parse(result.text)).toMatchObject({
      ok: false, views: [{ size: 'phone', screenshot: expect.stringMatching(/png$/) }, { size: 'desktop', errors: [{ kind: 'error' }] }],
    })
  })

  it('executes the generated program with a fixture browser, checking text, diagnostics and cleanup', async () => {
    const completeTaskSpace = vi.fn()
    const steps = [{ do: 'expect', on: 'text= "Save"' }]
    const result = await call({ page, size: 'phone', steps }, async script => {
      const { url } = dataOf(script)
      const fixture = {
        cdp: vi.fn(), goto: async () => {}, events: async () => [], snapshot: async () => 'Save',
        evaluate: (fn: (arg: unknown) => unknown, arg: unknown) => fn(arg),
        screenshot: ({ path }: { path: string }) => { writeFileSync(path, 'image fixture'); return path },
      }
      const log = vi.fn()
      // Only our generated code runs here, not the contents of the preview.
      await runInNewContext('(async () => {' + script + '})()', {
        createTaskSpace: () => ({ page: () => fixture }), completeTaskSpace, console: { log },
        location: { href: url }, window: {}, innerWidth: 375, setTimeout, Date,
        document: { images: [], documentElement: { scrollWidth: 375, scrollHeight: 100 }, querySelectorAll: () => [],
          body: { innerText: 'Save', checkVisibility: () => true } },
      })
      const fetchOptions = fixture.cdp.mock.calls.find(([method]) => method === 'Fetch.enable')?.[1]
      expect(fetchOptions?.patterns.length).toBeGreaterThan(0)
      return { ...ended, stdout: log.mock.calls[0]![0] }
    })
    expect(result.error, result.text).toBe(false)
    expect(completeTaskSpace).toHaveBeenCalledOnce()
    expect(JSON.parse(result.text)).toMatchObject({
      ok: false, views: [{ steps: [{ ok: true }], errors: [{ message: expect.stringContaining('collector') }] }],
    })
  })

  it('says how to install a missing ego-browser', async () => {
    vi.stubEnv('PATH', dir)
    expect(await call({ page }, startEgo)).toMatchObject({ error: true, text: expect.stringContaining('github.com/opencue/agenticbrowser') })
  })
})
