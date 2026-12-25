import { expect, it, vi } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerGoogleTools } from '../tools/google.js'

type Handler = (args: Record<string, unknown>) => Promise<{ isError?: boolean; content: Array<{ text: string }> }>

function setup(answer: () => Response) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => answer())
  const tools = new Map<string, Handler>()
  const server = { registerTool: (name: string, _config: unknown, handler: Handler) => { tools.set(name, handler) } }
  registerGoogleTools(server as unknown as McpServer, { baseUrl: 'https://haszno.example', apiKey: 'haszno_test_fixture', fetch })
  return { fetch, tools }
}

it('returns the guide as text', async () => {
  const { tools } = setup(() => Response.json({ guide: '# Guide' }))
  expect((await tools.get('haszno_google_growth_skill')!({})).content[0].text).toBe('# Guide')
})

it('checks one page with an encoded address', async () => {
  const { fetch, tools } = setup(() => Response.json({ problems: [] }))
  const result = await tools.get('haszno_google_page_check')!({ url: 'https://shop.hu/a?b=1&c=2', pageType: 'product' })
  const url = new URL(String(fetch.mock.calls[0]![0]))
  expect([url.pathname, url.searchParams.get('url'), url.searchParams.get('pageType')])
    .toEqual(['/api/agent/google-page-check', 'https://shop.hu/a?b=1&c=2', 'product'])
  expect(JSON.parse(result.content[0].text)).toEqual({ problems: [] })
})

it('reports a refused address as a tool error', async () => {
  const { tools } = setup(() => Response.json({ error: 'blocked', code: 'blocked_address' }, { status: 400 }))
  expect((await tools.get('haszno_google_page_check')!({ url: 'http://localhost/' })).isError).toBe(true)
})

it('asks for a page only once when it cannot be reached', async () => {
  const { fetch, tools } = setup(() => Response.json({ error: 'x', code: 'page_unreachable' }, { status: 502 }))
  expect((await tools.get('haszno_google_page_check')!({ url: 'https://shop.hu/a' })).isError).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(1)
})
