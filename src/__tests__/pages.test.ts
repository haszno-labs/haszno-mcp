import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { describe, expect, it, vi } from 'vitest'
import { filterReadOnly } from '../client/tool-filter.js'
import { registerHostedTools } from '../tools/hosted.js'

const REVISION = '3f0c1f5e-6a53-4f7e-9a51-0d2b7a1c9e10'
const ok = () => vi.fn<typeof globalThis.fetch>(async () =>
  Response.json({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{}' }] } }))

async function connect(fetch: typeof globalThis.fetch, readOnly = false) {
  const server = new McpServer({ name: 's', version: '1' })
  if (readOnly) filterReadOnly(server)
  registerHostedTools(server, { fetch, apiKey: 'haszno_test', baseUrl: 'https://api.example', retryDelayMs: 0, noEnvFallback: true })
  const client = new Client({ name: 't', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  return client
}

const pageTools = async (client: Client) => (await client.listTools()).tools.filter(tool => tool.name.startsWith('haszno_page_'))

describe('Haszno Artifacts', () => {
  it('only deleting a page is marked destructive', async () => {
    const tools = await pageTools(await connect(ok()))
    expect(tools).toHaveLength(7)
    expect(tools.filter(tool => tool.annotations?.destructiveHint).map(tool => tool.name)).toEqual(['haszno_page_delete'])
  })

  it('read-only mode keeps the three reads', async () => {
    const names = (await pageTools(await connect(ok(), true))).map(tool => tool.name)
    expect(names.sort()).toEqual(['haszno_page_get', 'haszno_page_list', 'haszno_page_versions'])
  })

  it('has no tool that shares a page', async () => {
    const names = (await (await connect(ok())).listTools()).tools.map(tool => tool.name)
    expect(names.filter(name => /share|invite/.test(name))).toEqual([])
  })

  it('sends an edit as it is, for the workspace by default', async () => {
    const fetch = ok()
    const edits = [{ old: 'a', new: '$&' }]
    await (await connect(fetch)).callTool({ name: 'haszno_page_edit', arguments: { slug: 'riport', revision: REVISION, edits } })
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body)).params)
      .toEqual({ name: 'haszno_page_edit', arguments: { slug: 'riport', project: 'workspace', revision: REVISION, edits } })
  })

  it('never adds confirm to a delete by itself', async () => {
    const fetch = ok()
    await (await connect(fetch)).callTool({ name: 'haszno_page_delete', arguments: { slug: 'riport', revision: REVISION } })
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body)).params.arguments).not.toHaveProperty('confirm')
  })

  it('requires a boolean confirmation and never retries a confirmed deletion', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error('reset'))
    const client = await connect(fetch)
    const remove = (confirm: unknown) => client.callTool({ name: 'haszno_page_delete', arguments: { slug: 'riport', revision: REVISION, confirm } })
    expect((await remove('true')).isError).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
    expect((await remove(true)).isError).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body)).params.arguments.confirm).toBe(true)
  })

  it('never repeats a save after a lost answer', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error('reset'))
    const result = await (await connect(fetch)).callTool({ name: 'haszno_page_save', arguments: { title: 'Riport', html: '<p>x</p>' } })
    expect(result.isError).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
