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
