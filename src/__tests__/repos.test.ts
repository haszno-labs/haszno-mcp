import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LegacyKeyNotSupportedError } from '../client/index.js'
import { createClient, registerRepoTools } from '../lib.js'

const baseUrl = 'https://repos.example'
const response = { fixture: true }
const fetch = vi.fn<typeof globalThis.fetch>()
const files = [
  { path: 'src/nézet.ts', content: '' },
  { path: 'src/regi.ts', delete: true as const },
]
const proposal = {
  title: 'Nézet frissítése',
  body: 'A változtatás leírása',
  branch: 'nezet',
  baseBranch: 'main',
  commitMessage: 'Nézet cseréje',
  draft: true,
  files,
}
const commit = { message: 'Ellenőrzés javítása', files }
const comment = { body: 'Az ellenőrzés lefutott.' }

const requests: {
  name: string
  args: Record<string, unknown>
  path: string
  query?: Record<string, string>
  body?: unknown
}[] = [
  { name: 'list', args: {}, path: '' },
  { name: 'tree', args: { repoId: 7 }, path: '/7/tree' },
  {
    name: 'tree',
    args: { repoId: 7, ref: 'haszno/nezet', path: 'src/új mappa' },
    path: '/7/tree',
    query: { ref: 'haszno/nezet', path: 'src/új mappa' },
  },
  {
    name: 'read_file',
    args: { repoId: 7, path: 'src/kód & mérés.ts' },
    path: '/7/file',
    query: { path: 'src/kód & mérés.ts' },
  },
  {
    name: 'read_file',
    args: { repoId: 7, path: 'src/kód.ts', ref: 'haszno/nezet' },
    path: '/7/file',
    query: { path: 'src/kód.ts', ref: 'haszno/nezet' },
  },
  {
    name: 'search',
    args: { repoId: 7, q: 'nézet + szűrő & teszt' },
    path: '/7/search',
    query: { q: 'nézet + szűrő & teszt' },
  },
  { name: 'list_runs', args: { repoId: 7 }, path: '/7/runs' },
  { name: 'list_changes', args: { repoId: 7 }, path: '/7/changes' },
  { name: 'get_change', args: { repoId: 7, changeId: 13 }, path: '/7/changes/13' },
  { name: 'propose_change', args: { repoId: 7, ...proposal }, path: '/7/changes', body: proposal },
  {
    name: 'add_commit',
    args: { repoId: 7, changeId: 13, ...commit },
    path: '/7/changes/13/commits',
    body: commit,
  },
  {
    name: 'comment',
    args: { repoId: 7, changeId: 13, ...comment },
    path: '/7/changes/13/comment',
    body: comment,
  },
]

let server: McpServer
let client: Client

beforeEach(async () => {
  fetch.mockReset()
  fetch.mockImplementation(async () => Response.json(response))
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  server = new McpServer({ name: 'repo-server', version: '1' })
  client = new Client({ name: 'repo-fixture', version: '1' })
  registerRepoTools(server, createClient({ baseUrl, apiKey: 'haszno_test_fixture', fetch, noEnvFallback: true }))
  await server.connect(serverTransport)
  await client.connect(clientTransport)
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await client.close()
  await server.close()
})

it.each(requests)('haszno_repo_$name sends the contracted HTTP request ($path)', async ({ name, args, path, query, body }) => {
  const result = await client.callTool({ name: `haszno_repo_${name}`, arguments: args })
  expect(result.content).toEqual([{ type: 'text', text: JSON.stringify(response, null, 2) }])
  expect(fetch).toHaveBeenCalledTimes(1)
  const [url, init] = fetch.mock.calls[0]!
  const request = new URL(String(url))
  expect(request.origin).toBe(baseUrl)
  expect(request.pathname).toBe(`/api/agent/repos${path}`)
  expect(Object.fromEntries(request.searchParams)).toEqual(query ?? {})
  expect(new Headers(init?.headers).get('authorization')).toBe('Bearer haszno_test_fixture')
  expect(init?.method).toBe(body === undefined ? 'GET' : 'POST')
  expect(init?.body === undefined ? undefined : JSON.parse(String(init.body))).toEqual(body)
})

it('advertises exactly the repository tool set and the human merge policy', async () => {
  const { tools } = await client.listTools()
  expect(tools.map((tool) => tool.name).sort()).toEqual(
    [...new Set([...requests.map(({ name }) => `haszno_repo_${name}`), 'haszno_repo_skill'])].sort(),
  )
  for (const tool of tools) {
    expect(tool.description).toMatch(/kizárólag ember vonhatja össze a GitHubon/)
  }
  for (const name of ['haszno_repo_propose_change', 'haszno_repo_add_commit']) {
    expect(tools.find((tool) => tool.name === name)?.description).toMatch(/Időtúllépés.*haszno_repo_list_changes/)
  }
})

it('returns the local skill without an HTTP request', async () => {
  const result = await client.callTool({ name: 'haszno_repo_skill', arguments: {} })
  expect(result.content).toEqual([{
    type: 'text',
    text: expect.stringMatching(/haszno\/ előtagú ágon[\s\S]*ember vonhatja össze a GitHubon/),
  }])
  expect(fetch).not.toHaveBeenCalled()
})

it.each([
  { path: 'src/nézet.ts', content: 'új tartalom', delete: true },
  { path: 'src/nézet.ts', delete: false },
  { path: '../nézet.ts', content: 'új tartalom' },
  { path: '.github/workflows/deploy.yml', content: 'új tartalom' },
  { path: 'config/.envrc', content: 'új tartalom' },
  { path: ' src/nézet.ts', content: 'új tartalom' },
  { path: 'src/nézet.ts\n', delete: true },
])('rejects invalid file changes before calling the API ($path)', async (file) => {
  const result = await client.callTool({
    name: 'haszno_repo_propose_change',
    arguments: { repoId: 7, title: proposal.title, files: [file] },
  })
  expect(result.isError).toBe(true)
  expect(fetch).not.toHaveBeenCalled()
})

it('rejects whitespace around paths when reading files', async () => {
  const result = await client.callTool({
    name: 'haszno_repo_read_file',
    arguments: { repoId: 7, path: 'src/nézet.ts ' },
  })
  expect(result.isError).toBe(true)
  expect(fetch).not.toHaveBeenCalled()
})

const maxFile = 'é'.repeat(500_000)
const maxChange = ['a', 'b', 'c'].map((path) => ({ path, content: maxFile }))
const jsonBoundary = [
  { path: 'a', content: '\n'.repeat(1_000_000) },
  { path: 'b', content: '\n'.repeat(1_000_000) },
]

it.each([
  { limit: '1 000 000', files: [{ path: 'a', content: maxFile + 'a' }] },
  { limit: '3 000 000', files: [...maxChange, { path: 'd', content: 'a' }] },
  { limit: '4 000 000', files: jsonBoundary },
])('rejects the $limit byte limit with split guidance before sending the write', async ({ limit, files }) => {
  const result = await client.callTool({
    name: 'haszno_repo_add_commit',
    arguments: { repoId: 7, changeId: 13, message: commit.message, files },
  })
  expect(result.isError).toBe(true)
  expect(result.content).toEqual([{ type: 'text', text: expect.stringContaining(limit) }])
  expect(result.content).toEqual([{ type: 'text', text: expect.stringContaining('több commitra') }])
  expect(fetch).not.toHaveBeenCalled()
})

it('accepts 1,000,000 bytes per file and 3,000,000 bytes in total', async () => {
  const result = await client.callTool({
    name: 'haszno_repo_propose_change',
    arguments: { repoId: 7, title: proposal.title, files: maxChange },
  })
  expect(result.isError).toBeFalsy()
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('accepts exactly 4,000,000 serialized JSON bytes', async () => {
  const body = { message: commit.message, files: [
    jsonBoundary[0]!,
    { path: 'b', content: '' },
  ] }
  const remaining = 4_000_000 - Buffer.byteLength(JSON.stringify(body))
  body.files[1]!.content = '\n'.repeat(Math.floor(remaining / 2)) + 'a'.repeat(remaining % 2)
  const result = await client.callTool({
    name: 'haszno_repo_add_commit',
    arguments: { repoId: 7, changeId: 13, ...body },
  })
  expect(result.isError).toBeFalsy()
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(Buffer.byteLength(String(fetch.mock.calls[0]?.[1]?.body))).toBe(4_000_000)
})

it('explains unavailable GitHub checks while preserving the JSON detail', async () => {
  const detail = { checks: [], checksUnavailable: true }
  fetch.mockResolvedValueOnce(Response.json(detail))
  const result = await client.callTool({
    name: 'haszno_repo_get_change', arguments: { repoId: 7, changeId: 13 },
  })
  expect(result.content).toEqual([
    { type: 'text', text: JSON.stringify(detail, null, 2) },
    { type: 'text', text: expect.stringMatching(/GitHub-ellenőrzések nem érhetők el/) },
  ])
})

it('allows 150 seconds for both commit writes and does not retry timed-out writes', async () => {
  vi.useFakeTimers()
  try {
    fetch.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
    }))
    const api = createClient({ baseUrl, apiKey: 'haszno_test_fixture', fetch, noEnvFallback: true })
    const writes = [
      expect(api.repos.proposeChange(7, proposal)).rejects.toThrow(/abort/i),
      expect(api.repos.addCommit(7, 13, commit)).rejects.toThrow(/abort/i),
    ]
    await vi.advanceTimersByTimeAsync(149_999)
    expect(fetch.mock.calls.map(([, init]) => init?.signal?.aborted)).toEqual([false, false])
    await vi.advanceTimersByTimeAsync(1)
    await Promise.all(writes)
    expect(fetch).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

it.each(['github_token_invalid', 'github_not_connected'])('preserves the 409 %s API error', async (code) => {
  const error = 'Csatlakoztasd a GitHub-fiókodat.'
  fetch.mockResolvedValueOnce(Response.json({ error, code }, { status: 409 }))
  const api = createClient({ baseUrl, apiKey: 'haszno_test_fixture', fetch, noEnvFallback: true })
  await expect(api.repos.getChange(7, 13)).rejects.toMatchObject({ status: 409, code, message: error })
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('does not retry a PR write when the response is ambiguous', async () => {
  fetch.mockResolvedValueOnce(Response.json({ error: 'Átmeneti szerverhiba' }, { status: 500 }))
  const result = await client.callTool({ name: 'haszno_repo_comment', arguments: { repoId: 7, changeId: 13, ...comment } })
  expect(result.isError).toBe(true)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('rejects legacy keys and does not fall back to a host token when disabled', async () => {
  vi.stubEnv('HASZNO_API_TOKEN', 'haszno_host_fixture')
  for (const apiKey of ['legacy_fixture', undefined]) {
    const api = createClient({ baseUrl, apiKey, fetch, noEnvFallback: true })
    await expect(api.repos.list()).rejects.toBeInstanceOf(LegacyKeyNotSupportedError)
  }
  expect(fetch).not.toHaveBeenCalled()
})
