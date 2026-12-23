import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { afterEach, expect, it, vi } from 'vitest'
import { MAX_DOCS_BYTES, registerDocsTools } from '../tools/docs.js'

const section = (id: string, title: string, depth = 2) => ({ id, title, depth, url: `https://docs.haszno.com/en/errors.html#${id}` })
const page = { slug: 'errors', title: 'Errors', html: 'https://docs.haszno.com/en/errors.html', sections: [section('codes', 'Error codes'), section('retry', 'Retry')] }
const index = { languages: { en: [page] } }
const markdown = ['# Errors', '## Error codes', 'A table.', '```bash', '## not a heading', '```', '## Retry', 'Wait and try again.'].join('\n\n')

afterEach(() => vi.unstubAllEnvs())

async function connect(fetchFn: typeof fetch) {
  const server = new McpServer({ name: 'server', version: '1' })
  registerDocsTools(server, fetchFn)
  const client = new Client({ name: 'test', version: '1' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  return async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args })
    return { isError: result.isError === true, text: (result.content as Array<{ text: string }>)[0]!.text }
  }
}

const site = () => vi.fn(async (url: string | URL | Request, _init?: RequestInit) =>
  String(url).endsWith('docs-index.json') ? Response.json(index) : new Response(markdown))

it('searches and reads from the fixed host, cached and without credentials', async () => {
  vi.stubEnv('HASZNO_API_TOKEN', 'haszno_secret_fixture')
  const fetchFn = site()
  const call = await connect(fetchFn)

  const found = JSON.parse((await call('haszno_docs_search', { query: 'retry', lang: 'xx' })).text)
  expect(found).toMatchObject({ lang: 'en', total: 1, results: [{ page: 'errors', section: 'retry', title: 'Errors › Retry' }] })
  const read = await call('haszno_docs_read', { page: 'errors', section: '#retry' })
  expect(read.text).toBe('URL: https://docs.haszno.com/en/errors.html#retry\n\n## Retry\n\nWait and try again.')

  expect(fetchFn.mock.calls.map(([url]) => url)).toEqual([
    'https://docs.haszno.com/docs-index.json', 'https://docs.haszno.com/en/errors.md',
  ])
  for (const [, init] of fetchFn.mock.calls) {
    expect(Object.keys(init!.headers as object)).toEqual(['User-Agent'])
    expect(init).toMatchObject({ redirect: 'error', credentials: 'omit' })
    expect(init!.signal).toBeInstanceOf(AbortSignal)
  }
})

it('never turns a page or section argument into a URL', async () => {
  const fetchFn = site()
  const call = await connect(fetchFn)
  for (const name of ['../secret', 'https://evil.example', 'en/errors']) {
    const result = await call('haszno_docs_read', { page: name })
    expect(result).toMatchObject({ isError: true })
    expect(result.text).toContain('Valid pages: errors')
  }
  expect((await call('haszno_docs_read', { page: 'errors', section: 'nope' })).text).toContain('Valid sections: codes, retry')
  for (const [url] of fetchFn.mock.calls) {
    expect(String(url)).toMatch(/^https:\/\/docs\.haszno\.com\/(docs-index\.json|en\/errors\.md)$/)
  }
})

it.each([
  ['the site is down', () => Promise.reject(new TypeError('fetch failed')), 'fetch failed'],
  ['the index is not published yet', async () => new Response('not found', { status: 404 }), 'HTTP 404'],
  ['the answer is too large', async () => new Response('x'.repeat(MAX_DOCS_BYTES + 1)), 'larger than'],
  ['the index names an unsafe slug', async () => Response.json({ languages: { en: [{ ...page, slug: '../x' }] } }), 'invalid docs index'],
])('returns a clear error when %s, and does not cache it', async (_name, answer, reason) => {
  const fetchFn = vi.fn(answer)
  const call = await connect(fetchFn)
  for (let i = 0; i < 2; i++) {
    const result = await call('haszno_docs_search', { query: 'x' })
    expect(result).toMatchObject({ isError: true })
    expect(result.text).toContain('not reachable')
    expect(result.text).toContain(reason)
  }
  expect(fetchFn).toHaveBeenCalledTimes(2)
})
