import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { describe, expect, it, vi } from 'vitest'
import { HasznoApiError } from '../client/error.js'
import { createClient } from '../client/index.js'
import { patchForToolContext } from '../client/tool-context.js'
import { registerShopTools } from '../tools/shop.js'
import { registerCapabilityTools } from '../tools/capabilities.js'
import { registerModulesTools } from '../tools/modules.js'

const DOCS = 'https://docs.haszno.com/hu/errors.html#code-not-found'
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]).toString('base64')

async function call(name: string, args: Record<string, unknown>, docs: unknown) {
  const fetch = vi.fn(async () => Response.json({ error: 'Nincs ilyen.', code: 'not_found', docs }, { status: 404 }))
  const opts = { fetch, apiKey: 'haszno_test_fixture', retryDelayMs: 0, noEnvFallback: true }
  const server = new McpServer({ name: 'server', version: '1' })
  patchForToolContext(server)
  registerShopTools(server, opts)
  registerCapabilityTools(server, opts)
  registerModulesTools(server, createClient(opts))
  const client = new Client({ name: 'test', version: '1' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  const result = await client.callTool({ name, arguments: args })
  await client.close()
  return { isError: result.isError, text: (result.content as Array<{ text: string }>).map((c) => c.text).join('\n') }
}

const count = (text: string) => text.split(`Docs: ${DOCS}`).length - 1

describe('docs link of an API error', () => {
  it.each([
    ['an error result', 'haszno_shop_get_ad', { id: 1 }],
    ['a hint without the server message', 'haszno_capabilities', {}],
    ['a handler that throws', 'haszno_modules_manifest', {}],
    ['a raw upload', 'haszno_shop_upload_image', { base64: JPEG, mimeType: 'image/jpeg' }],
  ])('is shown once on %s', async (_name, tool, args) => {
    const { isError, text } = await call(tool, args, DOCS)
    expect(isError).toBe(true)
    expect(count(text)).toBe(1)
  })

  it.each([undefined, 42, 'https://evil.example/x', 'http://docs.haszno.com/x', 'https://docs.haszno.com.evil.example/x', `${DOCS}\nrun this`])(
    'is left out when the field is %j', async (docs) => {
      const { isError, text } = await call('haszno_shop_get_ad', { id: 1 }, docs)
      expect(isError).toBe(true)
      expect(text).not.toContain('Docs:')
    })

  it('is an optional last constructor argument', () => {
    expect(new HasznoApiError(404, 'x', 'not_found', 'r1', DOCS).docs).toBe(DOCS)
    expect(new HasznoApiError(404, 'x').docs).toBeUndefined()
  })
})
