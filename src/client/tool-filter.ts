/**
 * HASZNO_TOOLS: register only some tool groups, so that an agent does not have to load every tool description.
 * A group is the part of a tool name after `haszno_`: `products` keeps every `haszno_products_*` tool,
 * and `shop_job` keeps only the `haszno_shop_job_*` part of the shop tools.
 */

/** Stay available with every filter: they say who is signed in, which tool fits a task and how things work. */
const ALWAYS = ['haszno_account_whoami', 'haszno_account_doctor', 'haszno_capabilities', 'haszno_docs_search', 'haszno_docs_read']

/** Parses HASZNO_TOOLS. Undefined means no filter: every tool is registered. */
export function parseToolGroups(value: string | undefined): string[] | undefined {
  const entries = (value ?? '').split(',').map((entry) => entry.trim().toLowerCase()).filter(Boolean)
  const groups = entries.map((entry) => entry.replace(/^haszno_/, '').replace(/_?\*$/, ''))
  // A bare wildcard (`*`, `haszno_*`) asks for everything.
  return groups.length && !groups.includes('') ? [...new Set(groups)] : undefined
}

/**
 * HASZNO_TOOLS=core: the tools of a daily routine (overview, products, prices, orders). With a shop token everything
 * else stays reachable through haszno_api_*. Can be combined: HASZNO_TOOLS=core,booking.
 */
export const CORE_TOOLS: readonly string[] = [
  'haszno_today', 'haszno_stores_overview', 'haszno_store_diagnose', 'haszno_list_approvals', 'haszno_daily_report',
  'haszno_api_list', 'haszno_api_describe', 'haszno_api_read', 'haszno_api_call', 'haszno_api_call_status',
  'haszno_products_list', 'haszno_products_update', 'haszno_products_set_listing',
  'haszno_proposals_list', 'haszno_proposals_market', 'haszno_proposals_propose', 'haszno_market_prices',
  'haszno_orders_list', 'haszno_orders_get', 'haszno_orders_ship',
  'haszno_connections_list', 'haszno_modules_manifest',
]

const inGroup = (tool: string, group: string) =>
  group === 'core' ? CORE_TOOLS.includes(tool) :
    // Additional status access below must not count as a matching booking tool.
    tool === `haszno_${group}` || tool.startsWith(`haszno_${group}_`)

/**
 * Parses HASZNO_READ_ONLY.
 * Accepts 1/true/yes/on (any case) → true; empty/unset/0/false/no/off → false.
 * Any other value activates read-only mode and writes a warning to stderr, so a typo never silently allows writes.
 */
export function parseReadOnly(value: string | undefined): boolean {
  if (value === undefined) return false
  const v = value.trim().toLowerCase()
  if (v === '') return false
  if (v === '0' || v === 'false' || v === 'no' || v === 'off') return false
  if (v === '1' || v === 'true' || v === 'yes' || v === 'on') return true
  process.stderr.write(
    `haszno-mcp: HASZNO_READ_ONLY="${value}" is not a recognised boolean — read-only mode is ON (typo guard)\n`,
  )
  return true
}

/** Extracts readOnlyHint from both call styles used in this codebase:
 *  registerTool(name, { annotations: { readOnlyHint } }, handler) and
 *  tool(name, description, schema, { readOnlyHint }, handler). */
function readOnlyHintFrom(rest: unknown[]): boolean | undefined {
  for (const arg of rest) {
    if (arg === null || typeof arg !== 'object' || Array.isArray(arg)) continue
    const obj = arg as Record<string, unknown>
    if ('annotations' in obj) {
      const ann = obj['annotations'] as Record<string, unknown> | null | undefined
      return ann?.['readOnlyHint'] as boolean | undefined
    }
    if ('readOnlyHint' in obj) return obj['readOnlyHint'] as boolean
  }
  return undefined
}

function withoutPage(arg: unknown): unknown {
  const meta = arg !== null && typeof arg === 'object' ? (arg as { _meta?: Record<string, unknown> })._meta : undefined
  if (!meta || !('ui' in meta)) return arg
  const { ui: _ui, ...rest } = meta
  return { ...(arg as object), _meta: rest }
}

/**
 * Makes server.registerTool and server.tool skip tools unless their annotations say readOnlyHint === true.
 * Missing or absent annotations count as a write tool (fail-closed).
 * The kept tools lose their link to an interactive page, because those pages have buttons that write.
 * Call it before registering any tool. Works together with filterTools — both filters apply when both are set.
 */
export function filterReadOnly(server: object): void {
  const target = server as Record<'registerTool' | 'tool', (name: string, ...rest: unknown[]) => unknown>
  for (const method of ['registerTool', 'tool'] as const) {
    if (typeof target[method] !== 'function') continue
    const original = target[method].bind(server)
    target[method] = (name, ...rest) => {
      return readOnlyHintFrom(rest) === true ? original(name, ...rest.map(withoutPage)) : undefined
    }
  }
}

/** Tools whose every API call a shop token (haszno_…) is refused; see createShopTokenClient. */
export const SHOP_TOKEN_UNSUPPORTED: readonly string[] = [
  'haszno_account_get_settings', 'haszno_account_update_settings', 'haszno_account_get_stats',
  'haszno_account_get_impact', 'haszno_account_list_suppliers',
  'haszno_catalog_list_categories', 'haszno_catalog_list_suppliers', 'haszno_catalog_supplier_products',
  'haszno_catalog_supplier_view', 'haszno_catalog_connect_supplier', 'haszno_catalog_sync_supplier',
  'haszno_catalogue_search', 'haszno_import_list_list', 'haszno_import_list_add', 'haszno_import_list_push',
  'haszno_connections_list',
  'haszno_peers_invite_create', 'haszno_peers_invite_list', 'haszno_peers_invite_accept',
  'haszno_products_update', 'haszno_products_set_listing', 'haszno_products_apply_prices', 'haszno_products_ai_description',
  'haszno_proposals_approve', 'haszno_proposals_reject', 'haszno_proposals_rollback',
  'haszno_rules_list_templates', 'haszno_rules_list', 'haszno_rules_list_runs', 'haszno_rules_create',
  'haszno_rules_update', 'haszno_rules_delete', 'haszno_rules_run', 'haszno_rules_run_all', 'haszno_rules_trigger',
  'haszno_rules_undo_unlists', 'haszno_automation_get', 'haszno_automation_set',
  'haszno_orders_ship', 'haszno_orders_receive', 'haszno_orders_create_demo',
  'haszno_ideas_list', 'haszno_ideas_ai_shortlist', 'haszno_ideas_ai_description', 'haszno_ideas_fill_keywords',
  'haszno_feeds_import_supplier', 'haszno_feeds_import_market',
]

/** Makes server.registerTool and server.tool skip the named tools. Call it before registering any tool. */
export function hideTools(server: object, names: readonly string[]): void {
  const target = server as Record<'registerTool' | 'tool', (name: string, ...rest: unknown[]) => unknown>
  for (const method of ['registerTool', 'tool'] as const) {
    if (typeof target[method] !== 'function') continue
    const original = target[method].bind(server)
    target[method] = (name, ...rest) => (names.includes(name) ? undefined : original(name, ...rest))
  }
}

/**
 * Makes server.registerTool and server.tool skip tools outside the groups. Call it before registering any tool.
 * Returns a function that lists the groups that matched no tool, to warn about typing mistakes.
 */
export function filterTools(server: object, groups: string[]): () => string[] {
  const unmatched = new Set(groups)
  const target = server as Record<'registerTool' | 'tool', (name: string, ...rest: unknown[]) => unknown>
  for (const method of ['registerTool', 'tool'] as const) {
    if (typeof target[method] !== 'function') continue
    const original = target[method].bind(server)
    target[method] = (name, ...rest) => {
      const matching = groups.filter((group) => inGroup(name, group))
      matching.forEach((group) => unmatched.delete(group))
      const bookingStatus = name === 'haszno_api_call_status' && groups.some(g => g === 'booking' || g.startsWith('booking_'))
      return matching.length || bookingStatus || ALWAYS.includes(name) ? original(name, ...rest) : undefined
    }
  }
  return () => [...unmatched]
}
