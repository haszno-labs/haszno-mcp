/**
 * AsyncLocalStorage-based tool name context for the MCP server.
 *
 * Usage:
 *   1. Call patchForToolContext(server) once after new McpServer() and before
 *      any register*Tools() calls.
 *   2. http.ts reads currentToolName() to populate the X-Haszno-Tool header.
 *
 * Works for both the stdio binary (src/index.ts) and the hosted library entry
 * (src/lib.ts) because the patch happens at the McpServer instance level.
 */
import { AsyncLocalStorage } from 'node:async_hooks'

/** Holds the MCP tool name for the duration of a tool invocation. */
export const toolNameStorage = new AsyncLocalStorage<string>()

/** Docs link of the latest API error raised during the current tool call. */
const apiErrorStorage = new AsyncLocalStorage<{ docs?: string }>()

/** Called by HasznoApiError, so no tool has to copy the link into its own error text. */
export function recordApiDocs(docs: string | undefined): void {
  const call = apiErrorStorage.getStore()
  if (call) call.docs = docs
}

type ErrorResult = { isError?: boolean; content?: Array<{ type: string; text?: string }> }

/**
 * The one place that shows the docs link: a failed tool call (error result or thrown error) gets
 * "Docs: <url>" as a separate content block, so JSON error texts stay parseable.
 */
async function withApiDocs(run: () => unknown): Promise<unknown> {
  const call: { docs?: string } = {}
  return apiErrorStorage.run(call, async () => {
    let result: ErrorResult
    try {
      result = (await run()) as ErrorResult
    } catch (error) {
      if (!call.docs) throw error
      result = { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }] }
    }
    const { docs } = call
    if (!docs || !result?.isError || result.content?.some((c) => c.text?.includes(docs))) return result
    return { ...result, content: [...(result.content ?? []), { type: 'text', text: `Docs: ${docs}` }] }
  })
}

/** Pattern from the API contract: /^[a-zA-Z0-9_.:\- ]{1,80}$/ */
const TOOL_HEADER_RE = /^[a-zA-Z0-9_.:\- ]{1,80}$/

/**
 * Returns the tool name stored in the current async context if it matches the
 * X-Haszno-Tool header contract, or undefined when outside a tool call.
 */
export function currentToolName(): string | undefined {
  const name = toolNameStorage.getStore()
  if (name !== undefined && TOOL_HEADER_RE.test(name)) return name
  return undefined
}

// Minimal interface — avoids a deep import of the SDK type while still being
// type-safe for patching.
interface ServerWithRegisterTool {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  registerTool(name: string, schema: any, handler: (...args: any[]) => any, ...rest: any[]): unknown
}

/**
 * Patches server.registerTool so every registered handler runs inside
 * toolNameStorage.run(toolName, handler), making the tool name available
 * anywhere down the async call chain (including http.ts).
 *
 * Call once right after `new McpServer(...)`, before registering any tools.
 * Safe to call multiple times — the patch is idempotent because it checks
 * for the __toolContextPatched marker.
 */
export function patchForToolContext(server: ServerWithRegisterTool): void {
  if ((server as { __toolContextPatched?: boolean }).__toolContextPatched) return

  const original = server.registerTool.bind(server)
  server.registerTool = function (
    name: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    schema: any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    handler: (...args: any[]) => any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ...rest: any[]
  ): unknown {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const wrapped = (...args: any[]) =>
      toolNameStorage.run(name, () => withApiDocs(() => handler(...args)))
    return original(name, schema, wrapped, ...rest)
  }
  // server.tool(name, ...variants, handler): the handler is always the last argument.
  const withTool = server as unknown as { tool?: (...args: unknown[]) => unknown }
  if (typeof withTool.tool === 'function') {
    const originalTool = withTool.tool.bind(server)
    withTool.tool = (...args: unknown[]): unknown => {
      const name = args[0]
      const handler = args[args.length - 1]
      if (typeof name === 'string' && typeof handler === 'function') {
        const fn = handler as (...a: unknown[]) => unknown
        args[args.length - 1] = (...a: unknown[]) => toolNameStorage.run(name, () => withApiDocs(() => fn(...a)))
      }
      return originalTool(...args)
    }
  }
  ;(server as { __toolContextPatched?: boolean }).__toolContextPatched = true
}
