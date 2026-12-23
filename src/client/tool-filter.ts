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

const inGroup = (tool: string, group: string) => tool === `haszno_${group}` || tool.startsWith(`haszno_${group}_`)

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
      return matching.length || ALWAYS.includes(name) ? original(name, ...rest) : undefined
    }
  }
  return () => [...unmatched]
}
