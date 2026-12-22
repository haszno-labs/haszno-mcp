import { describe, expect, it } from 'vitest'
import { filterTools, parseToolGroups } from '../client/tool-filter.js'

function registered(value: string, names: string[]) {
  const kept: string[] = []
  const server = { registerTool: (name: string) => { kept.push(name) }, tool: (name: string) => { kept.push(name) } }
  const unmatched = filterTools(server, parseToolGroups(value)!)
  names.forEach((name, i) => (i % 2 ? server.tool(name) : server.registerTool(name)))
  return { kept, unmatched: unmatched() }
}

describe('HASZNO_TOOLS', () => {
  it('means no filter when unset or empty', () => {
    expect(parseToolGroups(undefined)).toBeUndefined()
    expect(parseToolGroups(' , ')).toBeUndefined()
    expect(parseToolGroups('products,*')).toBeUndefined()
    expect(parseToolGroups('haszno_*')).toBeUndefined()
  })

  it('accepts group names, full prefixes and wildcards', () => {
    expect(parseToolGroups(' Products, haszno_orders_*,shop_job,products')).toEqual(['products', 'orders', 'shop_job'])
  })

  it('keeps whole groups only, on both registration methods', () => {
    const { kept, unmatched } = registered('shop_job,blog,catalog', [
      'haszno_shop_job_apply', 'haszno_shop_job_matches', 'haszno_shop_search', 'haszno_shop_jobs',
      'haszno_blog', 'haszno_catalogue_search', 'haszno_catalog_list_suppliers',
    ])
    expect(kept).toEqual(['haszno_shop_job_apply', 'haszno_shop_job_matches', 'haszno_blog', 'haszno_catalog_list_suppliers'])
    expect(unmatched).toEqual([])
  })

  it('always keeps the sign-in and capability tools, and reports unknown groups', () => {
    const { kept, unmatched } = registered('prodcuts', [
      'haszno_account_whoami', 'haszno_account_doctor', 'haszno_capabilities', 'haszno_account_settings', 'haszno_products_list',
    ])
    expect(kept).toEqual(['haszno_account_whoami', 'haszno_account_doctor', 'haszno_capabilities'])
    expect(unmatched).toEqual(['prodcuts'])
  })
})
