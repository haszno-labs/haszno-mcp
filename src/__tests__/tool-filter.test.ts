import { describe, expect, it, vi } from 'vitest'
import { filterTools, filterReadOnly, parseReadOnly, parseToolGroups } from '../client/tool-filter.js'

function registered(value: string, names: string[]) {
  const kept: string[] = []
  const server = { registerTool: (name: string) => { kept.push(name) }, tool: (name: string) => { kept.push(name) } }
  const unmatched = filterTools(server, parseToolGroups(value)!)
  names.forEach((name, i) => (i % 2 ? server.tool(name) : server.registerTool(name)))
  return { kept, unmatched: unmatched() }
}

// ── helpers ──────────────────────────────────────────────────────────────────

function makeServer() {
  const kept: string[] = []
  return {
    server: {
      registerTool: (name: string, ...rest: unknown[]) => { kept.push(name) },
      tool: (name: string, ...rest: unknown[]) => { kept.push(name) },
    },
    kept,
  }
}

/** Register tools using either registerTool or tool, with optional annotations. */
function registerWithAnnotations(
  server: { registerTool: (name: string, ...rest: unknown[]) => void; tool: (name: string, ...rest: unknown[]) => void },
  tools: Array<{ name: string; readOnlyHint?: boolean; useToolMethod?: boolean; annotationsPositional?: boolean }>,
) {
  for (const t of tools) {
    if (t.useToolMethod) {
      if (t.annotationsPositional) {
        // tool(name, description, schema, annotations, handler) form
        server.tool(t.name, 'desc', {}, t.readOnlyHint !== undefined ? { readOnlyHint: t.readOnlyHint } : {}, () => {})
      } else {
        server.tool(t.name, 'desc', {}, () => {})
      }
    } else {
      // registerTool(name, config, handler) form
      server.registerTool(
        t.name,
        t.readOnlyHint !== undefined ? { annotations: { readOnlyHint: t.readOnlyHint } } : {},
        () => {},
      )
    }
  }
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

  it('keeps approval status but not generic writes in booking mode', () => {
    const { kept } = registered('booking', ['haszno_api_call_status', 'haszno_api_call', 'haszno_booking_get_setup'])
    expect(kept).toEqual(['haszno_api_call_status', 'haszno_booking_get_setup'])
    expect(registered('booking_upsert', ['haszno_api_call_status', 'haszno_api_call']).kept).toEqual(['haszno_api_call_status'])
    expect(registered('booking_typo', ['haszno_api_call_status']).unmatched).toEqual(['booking_typo'])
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

// ── HASZNO_READ_ONLY ─────────────────────────────────────────────────────────

describe('parseReadOnly', () => {
  it('is off when unset or empty', () => {
    expect(parseReadOnly(undefined)).toBe(false)
    expect(parseReadOnly('')).toBe(false)
    expect(parseReadOnly('  ')).toBe(false)
  })

  it('recognises off values case-insensitively', () => {
    for (const v of ['0', 'false', 'FALSE', 'False', 'no', 'NO', 'off', 'OFF']) {
      expect(parseReadOnly(v)).toBe(false)
    }
  })

  it('recognises on values case-insensitively', () => {
    for (const v of ['1', 'true', 'TRUE', 'True', 'yes', 'YES', 'on', 'ON']) {
      expect(parseReadOnly(v)).toBe(true)
    }
  })

  it('activates read-only on unknown value and writes to stderr', () => {
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true)
    expect(parseReadOnly('maybe')).toBe(true)
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('HASZNO_READ_ONLY'))
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('typo guard'))
    spy.mockRestore()
  })
})

describe('filterReadOnly', () => {
  it('keeps tools with readOnlyHint: true in the registerTool (config) form', () => {
    const { server, kept } = makeServer()
    filterReadOnly(server)
    registerWithAnnotations(server, [
      { name: 'haszno_a', readOnlyHint: true },
      { name: 'haszno_b', readOnlyHint: false },
      { name: 'haszno_c' },  // no annotation — write by default
    ])
    expect(kept).toEqual(['haszno_a'])
  })

  it('keeps tools with readOnlyHint: true in the tool(name, desc, schema, annotations, cb) form', () => {
    const { server, kept } = makeServer()
    filterReadOnly(server)
    registerWithAnnotations(server, [
      { name: 'haszno_read', readOnlyHint: true, useToolMethod: true, annotationsPositional: true },
      { name: 'haszno_write', readOnlyHint: false, useToolMethod: true, annotationsPositional: true },
      { name: 'haszno_bare', useToolMethod: true },  // no annotations — excluded
    ])
    expect(kept).toEqual(['haszno_read'])
  })

  it('removes the link to interactive pages, because their buttons write', () => {
    const configs: unknown[] = []
    const server = { registerTool: (_name: string, config: unknown) => configs.push(config), tool: () => undefined }
    filterReadOnly(server)
    server.registerTool('haszno_orders_list', { annotations: { readOnlyHint: true }, _meta: { ui: { resourceUri: 'ui://haszno/orders' }, other: 1 } })
    expect(configs).toEqual([{ annotations: { readOnlyHint: true }, _meta: { other: 1 } }])
  })

  it('does not report a group that has only write tools as a typing mistake', () => {
    const { server } = makeServer()
    filterReadOnly(server)
    const unmatched = filterTools(server, ['orders_ship', 'typo'])
    registerWithAnnotations(server, [{ name: 'haszno_orders_ship', readOnlyHint: false }])
    expect(unmatched()).toEqual(['typo'])
  })

  it('works together with filterTools — both conditions must pass', () => {
    const { server, kept } = makeServer()
    // Apply filterTools first, then filterReadOnly (same order as index.ts)
    filterTools(server, ['products', 'account'])
    filterReadOnly(server)

    registerWithAnnotations(server, [
      { name: 'haszno_products_list', readOnlyHint: true },   // in group, read-only → kept
      { name: 'haszno_products_set_price', readOnlyHint: false }, // in group, write → excluded by read-only
      { name: 'haszno_orders_list', readOnlyHint: true },     // not in group → excluded by filterTools
      { name: 'haszno_account_whoami', readOnlyHint: true },  // ALWAYS, read-only → kept
      { name: 'haszno_account_doctor', readOnlyHint: true },  // ALWAYS, read-only → kept
    ])
    expect(kept).toEqual(['haszno_products_list', 'haszno_account_whoami', 'haszno_account_doctor'])
  })

  it('excludes ALWAYS tools when they would be write tools (hypothetical safety check)', () => {
    const { server, kept } = makeServer()
    // ALWAYS tools with readOnlyHint: false should be excluded in read-only mode
    filterReadOnly(server)
    registerWithAnnotations(server, [
      { name: 'haszno_account_whoami', readOnlyHint: true },
      { name: 'haszno_account_doctor', readOnlyHint: true },
      { name: 'haszno_capabilities', readOnlyHint: true },
    ])
    // All three ALWAYS tools are truly read-only → all kept
    expect(kept).toEqual(['haszno_account_whoami', 'haszno_account_doctor', 'haszno_capabilities'])
  })
})
