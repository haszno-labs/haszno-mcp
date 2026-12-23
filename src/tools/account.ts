/**
 * MCP tools — Fiók / beállítások (account & settings).
 *
 * Domain: account
 * Tools:
 *   haszno_ping                     — health check (read-only)
 *   haszno_account_doctor           — health + authentication, without account details
 *   haszno_account_get_settings     — GET /api/settings (read-only)
 *   haszno_account_update_settings  — PUT /api/settings (write, confirm required)
 *   haszno_account_get_stats        — GET /api/stats (read-only)
 *   haszno_account_get_impact       — GET /api/impact[?days=N] (read-only)
 *   haszno_account_list_suppliers   — GET /api/suppliers (read-only)
 *   haszno_account_configure        — save credentials to ~/.config/haszno/config.json (write, confirm required)
 */
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { HasznoApiError } from '../client/error.js'
import type { HasznoClient } from '../client/index.js'
import { DEFAULT_API_URL, isLoopback } from '../client/http.js'

/** Wraps any value as a compact JSON text content block. */
function json(value: unknown): { content: Array<{ type: 'text'; text: string }> } {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] }
}

/** Returns an error result without throwing. */
function mkErr(message: string): { content: Array<{ type: 'text'; text: string }>; isError: true } {
  return { content: [{ type: 'text' as const, text: message }], isError: true }
}

/** Credentials are saved only for Haszno itself or for a server on this machine. */
function isAllowedApiUrl(value: string): boolean {
  try {
    const url = new URL(value)
    if (url.username || url.password || url.search || url.hash) return false
    if (url.origin === DEFAULT_API_URL) return url.pathname === '/'
    return (url.protocol === 'http:' || url.protocol === 'https:') && isLoopback(url.hostname)
  } catch {
    return false
  }
}

function originOf(value: string): string | undefined {
  try {
    return new URL(value).origin
  } catch {
    return undefined
  }
}

export function registerAccountTools(server: McpServer, client: HasznoClient): void {
  const urlHint = 'Check that HASZNO_API_URL or the configured base URL points to the Haszno server, without an /api suffix.'

  // ─── haszno_ping ────────────────────────────────────────────────────────────
  server.registerTool(
    'haszno_ping',
    {
      title: 'Ping / health check',
      description:
        'Checks whether the Haszno health endpoint is reachable. Does not verify credentials.',
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      try {
        const result = await client.health.check()
        return result?.ok === true ? json(result) : mkErr(`Ping failed: unexpected health response. ${urlHint}`)
      } catch (e) {
        const detail = e instanceof HasznoApiError ? ` (HTTP ${e.status})`
          : e instanceof SyntaxError ? ' (invalid health response)' : ''
        return mkErr(`Ping failed${detail}. ${urlHint}`)
      }
    },
  )

  server.registerTool(
    'haszno_account_doctor',
    {
      title: 'Diagnose the Haszno connection',
      description: 'Read-only health and authentication checks. Returns status and token scope, not account details. ' +
        'Use haszno_account_whoami if you need to identify the shop. Never ask for secrets in chat.',
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      const failed = (health: 'failed' | 'ok', auth: 'skipped' | 'unauthorized' | 'forbidden' | 'unknown', next: string) =>
        ({ ...json({ ok: false, health, auth, next }), isError: true as const })
      const retryable = (error: unknown) => error instanceof HasznoApiError
        ? error.status === 408 || error.status === 429 || error.status >= 500
        : !(error instanceof SyntaxError || error instanceof z.ZodError)
      try {
        if ((await client.health.check())?.ok !== true) return failed('failed', 'skipped', urlHint)
      } catch (error) {
        return failed('failed', 'skipped', retryable(error) ? 'Check connectivity and retry later. ' + urlHint : urlHint)
      }

      // Only return allowlisted fields, never server messages or identity data.
      try {
        const identity = z.object({
          id: z.number().int().positive(),
          shopId: z.number().int().positive(),
          tokenScope: z.enum(['read', 'write', 'mcp:read', 'mcp:write', 'mcp:read mcp:write', 'mcp:write mcp:read']).nullish(),
        }).parse(await client.auth.me())
        return json({ ok: true, health: 'ok', auth: 'verified', tokenScope: identity.tokenScope ?? null })
      } catch (error) {
        if (error instanceof HasznoApiError && error.status === 401)
          return failed('ok', 'unauthorized', 'Check local credentials or sign in again. Do not paste credentials into chat.')
        if (error instanceof HasznoApiError && error.status === 403)
          return failed('ok', 'forbidden', 'Stop and ask the shop owner to check access. Do not switch credentials.')
        if (!retryable(error))
          return failed('ok', 'unknown', 'Unexpected identity response. Check the API version and configured base URL.')
        return failed('ok', 'unknown', 'Identity check unavailable. Check connectivity and retry later.')
      }
    },
  )

  // ─── haszno_account_get_settings ────────────────────────────────────────────
  server.registerTool(
    'haszno_account_get_settings',
    {
      title: 'Get pricing rule settings',
      description:
          "Returns the shop's pricing config: undercutPct (% below market min), minMarginPct (min margin %), " +
        'vatPct (ÁFA rate), automationPaused. All prices are gross HUF. Read before proposing pricing changes.',
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      try {
        const settings = await client.settings.get()
        return json(settings)
      } catch (e) {
        return mkErr(`Failed to fetch settings: ${String(e)}`)
      }
    },
  )

  // ─── haszno_account_update_settings ─────────────────────────────────────────
  server.registerTool(
    'haszno_account_update_settings',
    {
      title: 'Update pricing rule settings',
      description:
        "Updates the shop's pricing rule parameters: undercutPct, minMarginPct, vatPct. " +
        'Read current values with haszno_account_get_settings first. All prices gross HUF. Requires confirm: true.',
      inputSchema: {
        undercutPct: z.number().min(0).max(100).describe(
          'Percentage to undercut the cheapest market price (0–100). E.g. 5 = price 5% below the market minimum.',
        ),
        minMarginPct: z.number().min(0).max(100).describe(
          'Minimum net profit margin percentage (0–100). The rule will never go below this.',
        ),
        vatPct: z.number().min(0).max(100).describe(
          'VAT rate used for gross ↔ net conversions (e.g. 27 for Hungarian ÁFA).',
        ),
        confirm: z.literal(true).describe(
          'Must be exactly true. This is a safeguard — always pass true explicitly.',
        ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) => {
      try {
        const updated = await client.settings.update({
          undercutPct: args.undercutPct,
          minMarginPct: args.minMarginPct,
          vatPct: args.vatPct,
        })
        return json(updated)
      } catch (e) {
        return mkErr(`Failed to update settings: ${String(e)}`)
      }
    },
  )

  // ─── haszno_account_get_stats ───────────────────────────────────────────────
  server.registerTool(
    'haszno_account_get_stats',
    {
      title: 'Get account statistics',
      description:
        "Returns a shop health snapshot: products count, losing (priced below cost), overMarket, toFix, orders. " +
        "Use to quickly assess what needs investigation.",
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      try {
        const stats = await client.stats.get()
        return json(stats)
      } catch (e) {
        return mkErr(`Failed to fetch stats: ${String(e)}`)
      }
    },
  )

  // ─── haszno_account_get_impact ──────────────────────────────────────────────
  server.registerTool(
    'haszno_account_get_impact',
    {
      title: 'Get profit impact report',
      description:
        "Returns the financial impact of Haszno's pricing over the last N days (default 30). " +
        'Fields: extraProfit, baseline, pctGain, orders, autoForwardedOrders. All money gross HUF.',
      inputSchema: {
        days: z.number().int().min(1).max(365).optional().describe(
          'Look-back window in days (1–365). Defaults to 30 when omitted.',
        ),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => {
      try {
        const impact = await client.stats.getImpact({ days: args.days })
        return json(impact)
      } catch (e) {
        return mkErr(`Failed to fetch impact report: ${String(e)}`)
      }
    },
  )

  // ─── haszno_account_list_suppliers ──────────────────────────────────────────
  server.registerTool(
    'haszno_account_list_suppliers',
    {
      title: 'List active supplier integrations',
      description:
        "Returns the shop's own active supplier integrations (not the full marketplace catalog). " +
        'Use to identify which supplier a product belongs to.',
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      try {
        const suppliers = await client.suppliers.list()
        return json(suppliers)
      } catch (e) {
        return mkErr(`Failed to list suppliers: ${String(e)}`)
      }
    },
  )

  // ─── haszno_account_configure ───────────────────────────────────────────────
  server.registerTool(
    'haszno_account_configure',
    {
      title: 'Save API credentials to local config',
      description:
        'Saves API credentials to ~/.config/haszno/config.json (chmod 600). ' +
        'Provide apiUrl (https://haszno.com or a loopback URL) and either apiKey or basicAuth. Credentials never logged. ' +
        'A new apiUrl origin drops every saved credential. ' +
        'Requires confirm: true. WARNING: overwrites previously saved credentials.',
      inputSchema: {
        apiUrl: z.string().url().describe(
          'Base URL of the Haszno API, default https://haszno.com',
        ),
        apiKey: z.string().min(1).optional().describe(
          'API key, sent as the x-api-key header (preferred). Provide this OR basicAuth, not both.',
        ),
        basicAuth: z.string().regex(/^[^:]+:[^:]+$/).optional().describe(
          'HTTP Basic credentials in "user:pass" format. Fallback when API keys are not yet available.',
        ),
        confirm: z.literal(true).describe(
          'Must be exactly true. This is a safeguard — always pass true explicitly.',
        ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) => {
      if (!args.apiKey && !args.basicAuth) {
        return mkErr('Provide either apiKey or basicAuth (not both omitted).')
      }
      if (args.apiKey && args.basicAuth) {
        return mkErr('Provide either apiKey or basicAuth — not both.')
      }

      if (!isAllowedApiUrl(args.apiUrl)) {
        return mkErr('apiUrl must be https://haszno.com or a loopback URL (http://localhost, http://127.0.0.1).')
      }

      const configDir = path.join(os.homedir(), '.config', 'haszno')
      const configFile = path.join(configDir, 'config.json')

      try {
        // Read existing flat config (or start fresh)
        let existing: Record<string, string> = {}
        try {
          const raw = fs.readFileSync(configFile, 'utf8')
          existing = JSON.parse(raw) as Record<string, string>
        } catch {
          // File does not exist or is not valid JSON — start fresh
        }

        const written: Record<string, string> = {
          ...existing,
          apiUrl: args.apiUrl,
        }
        // Credentials of another server must not reach the new one, and only one user credential is kept.
        if (originOf(existing['apiUrl'] || DEFAULT_API_URL) !== originOf(args.apiUrl)) delete written['adminToken']
        delete written['apiKey']
        delete written['basicAuth']
        if (args.apiKey) {
          written['apiKey'] = args.apiKey
        } else if (args.basicAuth) {
          written['basicAuth'] = args.basicAuth
        }

        fs.mkdirSync(configDir, { recursive: true, mode: 0o700 })
        fs.writeFileSync(configFile, JSON.stringify(written, null, 2), { mode: 0o600 })
        // `mode` only applies to a new file.
        fs.chmodSync(configFile, 0o600)

        return json({
          saved: true,
          configFile,
          apiUrl: args.apiUrl,
          authMethod: args.apiKey ? 'apiKey' : 'basicAuth',
        })
      } catch (e) {
        return mkErr(`Failed to save config: ${String(e)}`)
      }
    },
  )

  // ─── haszno_account_whoami ──────────────────────────────────────────────────
  server.registerTool(
    'haszno_account_whoami',
    {
      title: 'Who am I (identity check)',
      description:
        'Returns the authenticated shop identity: id, email, name, shopId, shopName, role, tokenScope. ' +
        'tokenScope: "read" = GET-only; "write" = full agent access; null = legacy/session key. ' +
        'Recommended first call to verify credentials.',
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      try {
        const identity = await client.auth.me()
        return json(identity)
      } catch (e) {
        if (e instanceof Error) {
          const hint =
            (e as { status?: number }).status === 401
              ? ' (token érvénytelen, lejárt vagy visszavont — ellenőrizd a HASZNO_API_TOKEN értékét)'
              : ''
          return mkErr(`haszno_account_whoami sikertelen: ${e.message}${hint}`)
        }
        return mkErr(`haszno_account_whoami: ${String(e)}`)
      }
    },
  )

  // ─── haszno_auth_revoke_token ───────────────────────────────────────────────
  server.registerTool(
    'haszno_auth_revoke_token',
    {
      title: 'Revoke current Bearer token',
      description:
        'Revokes the current Bearer shop API token immediately. ' +
        'Only works with Bearer (haszno_) tokens. Use when decommissioning or rotating credentials. Requires confirm: true.',
      inputSchema: {
        confirm: z.literal(true).describe('Must be exactly true (safety gate — this is irreversible).'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async () => {
      try {
        const result = await client.auth.revokeCurrentToken()
        return json({ ...result, note: 'Token visszavonva. A kapcsolat ezentúl 401-gyel fog visszatérni.' })
      } catch (e) {
        if (e instanceof Error) {
          return mkErr(`haszno_auth_revoke_token sikertelen: ${e.message}`)
        }
        return mkErr(`haszno_auth_revoke_token: ${String(e)}`)
      }
    },
  )
}
