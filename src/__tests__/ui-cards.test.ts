import { runInNewContext } from 'node:vm'
import { expect, it } from 'vitest'
import { MCP_APPS_PROTOCOL_JS } from '../ui/base.js'
import * as proposals from '../ui/proposals-html.js'

const page = Object.values(proposals).map((v) => (typeof v === 'function' ? (v as () => string)() : String(v))).join('\n')
const fn = (name: string) => {
  const from = page.indexOf(`function ${name}(`)
  expect(from, name).toBeGreaterThan(-1)
  const end = page.indexOf('\n}', from), line = page.indexOf('\n', from)
  return page.slice(from, page.slice(from, line).endsWith('}') ? line : end + 2)
}

it('tells the host that the card is ready, once it answered', () => {
  const sent: { method?: string }[] = []
  let hear: (ev: { data: unknown }) => void = () => {}
  const window = { parent: { postMessage: (m: { method?: string }) => sent.push(m) }, addEventListener: (_: string, f: typeof hear) => { hear = f } }
  runInNewContext(MCP_APPS_PROTOCOL_JS, { window, document: { readyState: 'complete' } })
  expect(sent.map((m) => m.method)).toEqual(['ui/initialize'])
  hear({ data: { jsonrpc: '2.0', id: 'mcp-init', result: {} } })
  expect(sent.map((m) => m.method)).toEqual(['ui/initialize', 'ui/notifications/initialized'])
})

it('a decided proposal is not sent by „approve all”, unless its own call failed', () => {
  const all = { dataset: { ids: '4,5,14' } as Record<string, string>, textContent: '', disabled: false, style: { display: '' } }
  const decided = runInNewContext(`${fn('decided')};decided`, { document: { getElementById: () => all } }) as (id: number, failed?: boolean) => void
  decided(4)
  expect([all.dataset.ids, all.textContent]).toEqual(['5,14', 'Összes jóváhagyása (2)'])
  decided(14); decided(5)
  expect([all.dataset.ids, all.style.display]).toEqual(['', 'none'])
  decided(5, true)
  expect([all.dataset.ids, all.style.display]).toEqual(['5', ''])
  // It leaves the list before the call, not after it.
  for (const tool of ['approve', 'reject']) expect(page).toMatch(new RegExp(`decided\\(id\\);\\s+window\\.__mcpCallTool\\('haszno_proposals_${tool}'`))
  // Back only after a failed call, never because redrawing the card failed after a successful one.
  expect(page.match(/\},function\(e\)\{decided\(id,true\);lockCard\(id,false\);/g)).toHaveLength(2)
  expect(page.match(/lockCard\(id,true\);\s+decided\(id\);/g)).toHaveLength(2)
  // „Approve all” locks the cards it sent, so none of them can be rejected meanwhile.
  expect(page).toMatch(/ids\.forEach\(function\(id\)\{lockCard\(id,true\)\}\);\s+window\.__mcpCallTool\('haszno_proposals_approve'/)
})

it('a button gets its label back after a failed call', () => {
  const setLoading = runInNewContext(`${fn('setLoading')};setLoading`) as (el: object, on: boolean) => void
  const button = { dataset: {}, textContent: 'Jóváhagyás', disabled: false }
  setLoading(button, true); expect(button).toMatchObject({ textContent: '…', disabled: true })
  setLoading(button, false); expect(button).toMatchObject({ textContent: 'Jóváhagyás', disabled: false })
})
