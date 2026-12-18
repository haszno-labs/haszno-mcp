/**
 * Unit tests for the agent module tools in src/tools/modules.ts:
 * haszno_modules_manifest / haszno_modules_enable / haszno_modules_disable.
 * No live network calls are made.
 */
import { describe, expect, it, vi } from 'vitest'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { HasznoClient } from '../client/index.js'
import { createClient, LegacyKeyNotSupportedError } from '../client/index.js'
import { registerModulesTools } from '../tools/modules.js'

type ToolResult = { content: { type: string; text: string }[] }
type ToolHandler = (args: Record<string, unknown>, extra: unknown) => Promise<ToolResult>

function makeServer() {
  const tools = new Map<string, ToolHandler>()
  const server: Partial<McpServer> = {
    registerTool(name: string, _config: unknown, handler: unknown) {
      tools.set(name, handler as ToolHandler)
      return {} as ReturnType<McpServer['registerTool']>
    },
  }
  return { server: server as McpServer, tools }
}

const webshop = { id: 'webshop', label: 'Webshop', summary: 'x', home: '/app/webshop', menu: [], edit: { cli: [], mcpTools: [], api: [], firstSteps: [] }, on: true, subscription: null }

function setup() {
  const modules = {
    listPrices: vi.fn(), listMy: vi.fn(), activate: vi.fn(), cancel: vi.fn(), resume: vi.fn(),
    manifest: vi.fn().mockResolvedValue({ workspace: { mode: 'demo', modulesChosen: true, modules: ['webshop'] }, trialEndsAt: null, modules: [webshop], nextStep: 'go' }),
    enable: vi.fn().mockResolvedValue({ moduleId: 'webshop', status: 'active', on: true, message: 'ok' }),
    disable: vi.fn().mockResolvedValue({ moduleId: 'webshop', status: 'ended', on: false, message: 'ok' }),
  }
  const { server, tools } = makeServer()
  registerModulesTools(server, { modules } as unknown as HasznoClient)
  const call = (name: string, args: Record<string, unknown> = {}) => tools.get(name)!(args, {})
  return { modules, tools, call }
}

describe('agent module tools', () => {
  it('registers manifest, enable and disable', () => {
    const { tools } = setup()
    for (const name of ['haszno_modules_manifest', 'haszno_modules_enable', 'haszno_modules_disable']) expect(tools.has(name)).toBe(true)
  })

  it('manifest returns the whole view, or one module', async () => {
    const { call } = setup()
    expect(JSON.parse((await call('haszno_modules_manifest')).content[0]!.text)).toMatchObject({ nextStep: 'go' })
    expect(JSON.parse((await call('haszno_modules_manifest', { moduleId: 'webshop' })).content[0]!.text)).toMatchObject({ id: 'webshop', on: true })
    const missing = await call('haszno_modules_manifest', { moduleId: 'fitness' }) as ToolResult & { isError?: boolean }
    expect(missing.isError).toBe(true)
    expect(JSON.parse(missing.content[0]!.text)).toHaveProperty('error')
  })

  it('enable calls the agent API', async () => {
    const { call, modules } = setup()
    const out = JSON.parse((await call('haszno_modules_enable', { moduleId: 'webshop' })).content[0]!.text)
    expect(modules.enable).toHaveBeenCalledWith('webshop')
    expect(out).toMatchObject({ on: true })
  })

  it('disable without confirm makes no call', async () => {
    const { call, modules } = setup()
    const res = await call('haszno_modules_disable', { moduleId: 'webshop' })
    expect(res.content[0]!.text).toMatch(/Confirm required/)
    expect(modules.disable).not.toHaveBeenCalled()
    await call('haszno_modules_disable', { moduleId: 'webshop', confirm: true })
    expect(modules.disable).toHaveBeenCalledWith('webshop')
  })
})

describe('client routes', () => {
  it('a shop token sends enable/disable/manifest to /api/agent/modules', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => Response.json({ ok: true }))
    const client = createClient({ baseUrl: 'https://fixture.example', apiKey: 'haszno_fixture', fetch } as never)
    await client.modules.manifest()
    await client.modules.enable('webshop')
    await client.modules.disable('restaurant')
    const urls = fetch.mock.calls.map(([u]) => String(u))
    expect(urls).toEqual([
      'https://fixture.example/api/agent/modules',
      'https://fixture.example/api/agent/modules/webshop/enable',
      'https://fixture.example/api/agent/modules/restaurant/disable',
    ])
  })
})

describe('legacy key', () => {
  it('rejects the agent module methods without an HTTP call', async () => {
    const fn = vi.fn()
    const client = createClient({ apiKey: 'legacy-api-key-no-prefix', fetch: fn as unknown as typeof fetch })
    await expect(client.modules.manifest()).rejects.toBeInstanceOf(LegacyKeyNotSupportedError)
    await expect(client.modules.enable('webshop')).rejects.toBeInstanceOf(LegacyKeyNotSupportedError)
    await expect(client.modules.disable('webshop')).rejects.toBeInstanceOf(LegacyKeyNotSupportedError)
    expect(fn).not.toHaveBeenCalled()
  })
})
