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
import { NEXT_STEP, nextStep, type CallFailure } from './next-step.js'

/** Holds the MCP tool name for the duration of a tool invocation. */
export const toolNameStorage = new AsyncLocalStorage<string>()

/** The latest failed request of the current tool call, with its docs link. */
const apiErrorStorage = new AsyncLocalStorage<{ docs?: string; failure?: CallFailure }>()

/** Called where a request fails, so no tool has to copy the link or the advice into its own error text. */
export function recordFailure(failure: CallFailure, docs?: string): void {
  const call = apiErrorStorage.getStore()
  if (call) Object.assign(call, { failure, docs })
}

type ErrorResult = { isError?: boolean; content?: Array<{ type: string; text?: string }> }

/**
 * The one place that shows the docs link: a failed tool call (error result or thrown error) gets
 * "Docs: <url>" as a separate content block, so JSON error texts stay parseable. With `steps` it also says what to
 * do next (next-step.ts).
 */
async function withApiDocs(run: () => unknown, steps: boolean): Promise<unknown> {
  const call: { docs?: string; failure?: CallFailure } = {}
  return apiErrorStorage.run(call, async () => {
    let result: ErrorResult
    try {
      result = (await run()) as ErrorResult
    } catch (error) {
      if (!call.docs && !(steps && call.failure)) throw error
      result = { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }] }
    }
    if (!result?.isError) return result
    const { docs, failure } = call
    const has = (part: string) => result.content?.some((c) => c.text?.includes(part))
    const step = steps && failure && !has(NEXT_STEP) ? nextStep(failure) : undefined
    const extra = [docs && !has(docs) ? `Docs: ${docs}` : undefined, step].filter((text) => text !== undefined)
    return extra.length ? { ...result, content: [...(result.content ?? []), ...extra.map((text) => ({ type: 'text', text }))] } : result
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
 *
 * nextSteps: failed calls also say what to do next. Left off by the hosted server, which adds its own advice.
 */
export function patchForToolContext(server: ServerWithRegisterTool, { nextSteps = false } = {}): void {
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
      toolNameStorage.run(name, () => withApiDocs(() => handler(...args), nextSteps))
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
        args[args.length - 1] = (...a: unknown[]) => toolNameStorage.run(name, () => withApiDocs(() => fn(...a), nextSteps))
      }
      return originalTool(...args)
    }
  }
  ;(server as { __toolContextPatched?: boolean }).__toolContextPatched = true
}
