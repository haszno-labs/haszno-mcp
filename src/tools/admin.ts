/**
 * MCP tools — Admin (Haszno team only).
 *
 * These tools expose data from the Haszno admin console that is not available
 * to regular shop users: visit analytics, error logs, team accounts, support
 * conversations, background jobs, and deployments.
 *
 * REGISTRATION GUARD: tools in this file are registered ONLY when an admin
 * token is present (starts with "haszno_adm_") AND the startup whoami call
 * confirms the token is valid.  Write tools are additionally gated behind a
 * whoami scope check: if the token is read-only the write tools are not
 * registered at all.
 *
 * AUTH: every request uses `Authorization: Bearer <adminToken>`.  The token
 * is NEVER mixed with the regular user key and NEVER logged or echoed in
 * output / error messages (masked as haszno_adm_…last4).
 *
 * API base: /api/support/admin
 */
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { request } from '../client/http.js'
import { HasznoApiError } from '../client/error.js'

// ── Types ────────────────────────────────────────────────────────────────────

export interface AdminHttpOptions {
  adminToken: string
  baseUrl?: string
  /** fetch implementation; defaults to global fetch */
  fetch?: typeof fetch
}

export interface AdminWhoami {
  email: string
  name?: string
  readOnly?: boolean
  scope?: string
  via?: string
  tokenExpiresAt?: string
}

// ── Constants ────────────────────────────────────────────────────────────────

export const ADMIN_TOKEN_PREFIX = 'haszno_adm_'
const ADMIN_BASE = '/api/support/admin'

/** Maximum chars we echo verbatim from an admin API response (keeps context budget sensible). */
const MAX_RESPONSE_CHARS = 8_000

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Returns true if the value looks like an admin token. */
export function isAdminToken(key: string | undefined): key is string {
  return !!key?.startsWith(ADMIN_TOKEN_PREFIX)
}

/** Masks the token for safe error messages: haszno_adm_…abcd */
function maskToken(token: string): string {
  return `haszno_adm_…${token.slice(-4)}`
}

/** Convert value to compact JSON text, capping at MAX_RESPONSE_CHARS. */
function toText(value: unknown): string {
  const s = JSON.stringify(value, null, 2)
  if (s.length <= MAX_RESPONSE_CHARS) return s
  return s.slice(0, MAX_RESPONSE_CHARS) + `\n… (truncated; ${s.length - MAX_RESPONSE_CHARS} more chars)`
}

function json(value: unknown): { content: Array<{ type: 'text'; text: string }> } {
  return { content: [{ type: 'text' as const, text: toText(value) }] }
}

function mkErr(message: string): { content: Array<{ type: 'text'; text: string }>; isError: true } {
  return { content: [{ type: 'text' as const, text: message }], isError: true as const }
}

function mapError(e: unknown, context: string): { content: Array<{ type: 'text'; text: string }>; isError: true } {
  if (e instanceof HasznoApiError) {
    const extra =
      e.status === 401 ? ' (admin token invalid or expired)' :
      e.status === 403 ? ' (token does not have permission for this operation)' :
      e.status === 404 ? ' (not found)' :
      e.status === 429 ? ' (rate limited — retry later)' : ''
    const reqId = e.requestId ? ` [requestId: ${e.requestId}]` : ''
    return mkErr(`${context}: [${e.status}] ${e.message}${extra}${reqId}`)
  }
  // Strip any token-shaped string from error message just in case
  const msg = String(e).replace(/haszno_adm_\S+/g, 'haszno_adm_…[masked]')
  return mkErr(`${context}: ${msg}`)
}

/** Build http options for admin requests (always Bearer, never env fallback). */
function adminOpts(opts: AdminHttpOptions) {
  return {
    apiKey: opts.adminToken,
    baseUrl: opts.baseUrl,
    noEnvFallback: true as const,
    fetch: opts.fetch,
  }
}

/** Perform a GET to an admin path. */
async function adminGet<T>(path: string, opts: AdminHttpOptions): Promise<T> {
  return request<T>('GET', path, undefined, adminOpts(opts))
}

/** Perform a POST to an admin path. */
async function adminPost<T>(path: string, body: unknown, opts: AdminHttpOptions): Promise<T> {
  return request<T>('POST', path, body, adminOpts(opts))
}

/** Confirm-gate: returns an error result if `confirm` is not true. */
function requireConfirm(
  confirm: boolean | undefined,
  description: string,
): { content: Array<{ type: 'text'; text: string }>; isError: true } | null {
  if (confirm === true) return null
  return mkErr(
    `Confirmation required. This action would: ${description}\n` +
    'Pass confirm: true to proceed.',
  )
}

/** Build a query string from a map of optional params. */
function qs(params: Record<string, string | number | boolean | undefined>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== false && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
  return parts.length ? '?' + parts.join('&') : ''
}

// ── Startup whoami ───────────────────────────────────────────────────────────

/**
 * Calls GET /api/support/admin/whoami to validate the admin token.
 * Returns null and logs to stderr when the token is invalid.
 */
export async function fetchAdminWhoami(opts: AdminHttpOptions): Promise<AdminWhoami | null> {
  try {
    return await adminGet<AdminWhoami>(`${ADMIN_BASE}/whoami`, opts)
  } catch (e) {
    if (e instanceof HasznoApiError && e.status === 401) {
      process.stderr.write(
        `haszno-mcp: admin token ${maskToken(opts.adminToken)} failed whoami (401) — admin tools will NOT be registered\n`,
      )
      return null
    }
    // Other errors (network, 5xx) — log and skip
    process.stderr.write(
      `haszno-mcp: admin whoami check failed (${e instanceof Error ? e.message : String(e)}) — admin tools will NOT be registered\n`,
    )
    return null
  }
}

// ── Tool registration ────────────────────────────────────────────────────────

/**
 * Register admin MCP tools.
 *
 * @param server    The MCP server instance.
 * @param opts      Admin HTTP options (token + optional baseUrl + optional fetch).
 * @param whoami    Result of the startup whoami call; used to gate write tools.
 */
export function registerAdminTools(
  server: McpServer,
  opts: AdminHttpOptions,
  whoami: AdminWhoami,
): void {
  const isReadOnly = !!(whoami.readOnly || whoami.scope === 'admin:read')

  // ── haszno_admin_whoami ──────────────────────────────────────────────────

  server.registerTool(
    'haszno_admin_whoami',
    {
      title: 'Admin identity check',
      description:
        'Returns the identity and permission scope of the active admin token. ' +
        'Team-internal: do not share with shop users.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const data = await adminGet<AdminWhoami>(`${ADMIN_BASE}/whoami`, opts)
        return json(data)
      } catch (e) {
        return mapError(e, 'admin_whoami')
      }
    },
  )

  // ── haszno_admin_summary ─────────────────────────────────────────────────

  server.registerTool(
    'haszno_admin_summary',
    {
      title: 'Visit summary',
      description:
        'Team-internal visit analytics summary: visits grouped by audience verdict ' +
        '(sure human, human, suspect, unknown, agent, team). ' +
        'Do not share with shop users.',
      inputSchema: {
        days: z.number().int().min(1).max(365).optional()
          .describe('Look-back window in days (default: server default, typically 30).'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ days }) => {
      try {
        const data = await adminGet(`${ADMIN_BASE}/visits/summary${qs({ days })}`, opts)
        return json(data)
      } catch (e) {
        return mapError(e, 'admin_summary')
      }
    },
  )

  // ── haszno_admin_visits ──────────────────────────────────────────────────

  server.registerTool(
    'haszno_admin_visits',
    {
      title: 'Visit list',
      description:
        'Team-internal detailed visit log. Supports filtering by audience type, ' +
        'minimum human score, free-text query, and pagination. ' +
        'Do not share with shop users.',
      inputSchema: {
        days: z.number().int().min(1).max(365).optional()
          .describe('Look-back window in days.'),
        who: z.enum(['user', 'visitor', 'agent', 'human', 'team', 'noteam', 'errors']).optional()
          .describe('Filter by audience type.'),
        min: z.number().int().min(0).max(100).optional()
          .describe('Minimum human-probability score (0–100).'),
        team: z.boolean().optional()
          .describe('When true, include team visits.'),
        q: z.string().optional()
          .describe('Free-text search.'),
        limit: z.number().int().min(1).max(200).optional()
          .describe('Maximum rows to return.'),
        before: z.string().optional()
          .describe('ISO datetime — return visits before this timestamp (pagination cursor).'),
        steps: z.boolean().optional()
          .describe('Include per-visit page/click trail.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ days, who, min, team, q, limit, before, steps }) => {
      try {
        const data = await adminGet(
          `${ADMIN_BASE}/visits${qs({ days, who, min, team: team ? 1 : undefined, q, limit, before, steps: steps ? 1 : undefined })}`,
          opts,
        )
        return json(data)
      } catch (e) {
        return mapError(e, 'admin_visits')
      }
    },
  )

  // ── haszno_admin_insights ────────────────────────────────────────────────

  server.registerTool(
    'haszno_admin_insights',
    {
      title: 'Site insights',
      description:
        'Team-internal analytics: pages, geography, paths, bots (the console Statistics view). ' +
        'Use section to drill into one part (e.g. "pages", "geo"). ' +
        'Do not share with shop users.',
      inputSchema: {
        days: z.number().int().min(1).max(365).optional()
          .describe('Look-back window in days.'),
        section: z.string().optional()
          .describe('Dot-separated path to a sub-section of the response (e.g. "pages").'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ days, section }) => {
      try {
        const data = await adminGet(`${ADMIN_BASE}/insights${qs({ days })}`, opts)
        const result = section ? pickSection(data, section) : data
        return json(result)
      } catch (e) {
        return mapError(e, 'admin_insights')
      }
    },
  )

  // ── haszno_admin_errors ──────────────────────────────────────────────────

  server.registerTool(
    'haszno_admin_errors',
    {
      title: 'Error log',
      description:
        'Team-internal recorded errors grouped by failure type. ' +
        'Use section to drill into one part. ' +
        'Do not share with shop users.',
      inputSchema: {
        days: z.number().int().min(1).max(365).optional()
          .describe('Look-back window in days.'),
        section: z.string().optional()
          .describe('Dot-separated path to a sub-section of the response.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ days, section }) => {
      try {
        const data = await adminGet(`${ADMIN_BASE}/errors${qs({ days })}`, opts)
        const result = section ? pickSection(data, section) : data
        return json(result)
      } catch (e) {
        return mapError(e, 'admin_errors')
      }
    },
  )

  // ── haszno_admin_activity ────────────────────────────────────────────────

  server.registerTool(
    'haszno_admin_activity',
    {
      title: 'Activity log',
      description:
        'Team-internal latest activity events (audit log). ' +
        'Do not share with shop users.',
      inputSchema: {
        limit: z.number().int().min(1).max(200).optional()
          .describe('Maximum events to return (default: server default).'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ limit }) => {
      try {
        const data = await adminGet(`${ADMIN_BASE}/activity${qs({ limit })}`, opts)
        return json(data)
      } catch (e) {
        return mapError(e, 'admin_activity')
      }
    },
  )

  // ── haszno_admin_team ────────────────────────────────────────────────────

  server.registerTool(
    'haszno_admin_team',
    {
      title: 'Team accounts',
      description:
        'Team-internal list of admin accounts and their status. ' +
        'Do not share with shop users.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const data = await adminGet(`${ADMIN_BASE}/team`, opts)
        return json(data)
      } catch (e) {
        return mapError(e, 'admin_team')
      }
    },
  )

  // ── haszno_admin_conversations ───────────────────────────────────────────

  server.registerTool(
    'haszno_admin_conversations',
    {
      title: 'Support conversations list',
      description:
        'Team-internal support inbox. Optionally filter by status. ' +
        'Do not share with shop users.',
      inputSchema: {
        status: z.enum(['open', 'closed', 'pending', 'resolved']).optional()
          .describe('Filter by conversation status.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ status }) => {
      try {
        const data = await adminGet(`${ADMIN_BASE}/conversations${qs({ status })}`, opts)
        return json(data)
      } catch (e) {
        return mapError(e, 'admin_conversations')
      }
    },
  )

  // ── haszno_admin_conversation ────────────────────────────────────────────

  server.registerTool(
    'haszno_admin_conversation',
    {
      title: 'Support conversation detail',
      description:
        'Team-internal full conversation with messages by ID. ' +
        'Do not share with shop users.',
      inputSchema: {
        id: z.string().min(1)
          .describe('Conversation ID (from haszno_admin_conversations).'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => {
      try {
        const data = await adminGet(`${ADMIN_BASE}/conversations/${encodeURIComponent(id)}`, opts)
        return json(data)
      } catch (e) {
        return mapError(e, 'admin_conversation')
      }
    },
  )

  // ── haszno_admin_get (generic read) ─────────────────────────────────────

  server.registerTool(
    'haszno_admin_get',
    {
      title: 'Generic admin GET',
      description:
        'Perform an arbitrary GET request to an admin API path. ' +
        'Path must start with /api/support/admin/ or /api/admin/. ' +
        'Team-internal: do not share with shop users.',
      inputSchema: {
        path: z.string().min(1)
          .describe('API path — must start with /api/support/admin/ or /api/admin/.'),
        section: z.string().optional()
          .describe('Dot-separated path to a sub-section of the response.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ path: apiPath, section }) => {
      if (!apiPath.startsWith('/api/support/admin/') && !apiPath.startsWith('/api/admin/')) {
        return mkErr(
          'admin_get: path must start with /api/support/admin/ or /api/admin/. ' +
          `Got: ${apiPath}`,
        )
      }
      try {
        const data = await adminGet(apiPath, opts)
        const result = section ? pickSection(data, section) : data
        return json(result)
      } catch (e) {
        return mapError(e, 'admin_get')
      }
    },
  )

  // ── haszno_admin_jobs ────────────────────────────────────────────────────

  server.registerTool(
    'haszno_admin_jobs',
    {
      title: 'Background job list',
      description:
        'Team-internal list of available background jobs (slug, path, description). ' +
        'Use haszno_admin_run_job to trigger one. ' +
        'Do not share with shop users.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const data = await adminGet(`${ADMIN_BASE}/jobs`, opts)
        return json(data)
      } catch (e) {
        return mapError(e, 'admin_jobs')
      }
    },
  )

  // ── haszno_admin_deploy_status ───────────────────────────────────────────

  server.registerTool(
    'haszno_admin_deploy_status',
    {
      title: 'Deployment status',
      description:
        'Team-internal release status: live deployment, recent deployments and the latest release requests. ' +
        'Do not share with shop users.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const data = await adminGet(`${ADMIN_BASE}/deploy/status`, opts)
        return json(data)
      } catch (e) {
        return mapError(e, 'admin_deploy_status')
      }
    },
  )

  // ── Write tools — only when token is not read-only ───────────────────────

  if (!isReadOnly) {
    // ── haszno_admin_run_job ───────────────────────────────────────────────

    server.registerTool(
      'haszno_admin_run_job',
      {
        title: 'Run background job',
        description:
          'Team-internal: trigger a background job by slug. ' +
          'Get the slug from haszno_admin_jobs. ' +
          'Requires confirm: true. ' +
          'Do not share with shop users.',
        inputSchema: {
          slug: z.string().min(1)
            .describe('Job slug (from haszno_admin_jobs).'),
          confirm: z.boolean().optional()
            .describe('Must be true to proceed.'),
        },
        annotations: { destructiveHint: true },
      },
      async ({ slug, confirm }) => {
        const gate = requireConfirm(confirm, `run background job "${slug}"`)
        if (gate) return gate
        try {
          const data = await adminPost(`${ADMIN_BASE}/jobs/${encodeURIComponent(slug)}/run`, {}, opts)
          return json(data)
        } catch (e) {
          return mapError(e, 'admin_run_job')
        }
      },
    )

    // ── haszno_admin_deploy ────────────────────────────────────────────────

    server.registerTool(
      'haszno_admin_deploy',
      {
        title: 'Request a release',
        description:
          'Team-internal: queue a production release of main. The owner machine release timer picks it up within ' +
          'about 5 minutes, builds locally, deploys and runs smoke checks (no Vercel build). Only release admins ' +
          '(HASZNO_RELEASE_ADMINS) may call it; repeated requests return the pending one. Requires confirm: true. ' +
          'Do not share with shop users.',
        inputSchema: {
          ref: z.literal('main').default('main')
            .describe('Only "main" is released.'),
          confirm: z.boolean().optional()
            .describe('Must be true to proceed.'),
        },
        annotations: { destructiveHint: true },
      },
      async ({ ref, confirm }) => {
        const gate = requireConfirm(confirm, `deploy ref "${ref ?? 'main'}"`)
        if (gate) return gate
        try {
          const data = await adminPost(`${ADMIN_BASE}/deploy`, { ref: ref ?? 'main' }, opts)
          return json(data)
        } catch (e) {
          return mapError(e, 'admin_deploy')
        }
      },
    )

    // ── haszno_admin_deploy_promote ────────────────────────────────────────

    server.registerTool(
      'haszno_admin_deploy_promote',
      {
        title: 'Promote deployment',
        description:
          'Team-internal: promote a deployment to production by its ID. ' +
          'Requires confirm: true. ' +
          'Do not share with shop users.',
        inputSchema: {
          deploymentId: z.string().min(1)
            .describe('Deployment ID to promote (from haszno_admin_deploy_status).'),
          confirm: z.boolean().optional()
            .describe('Must be true to proceed.'),
        },
        annotations: { destructiveHint: true },
      },
      async ({ deploymentId, confirm }) => {
        const gate = requireConfirm(confirm, `promote deployment "${deploymentId}"`)
        if (gate) return gate
        try {
          const data = await adminPost(`${ADMIN_BASE}/deploy/promote`, { deploymentId }, opts)
          return json(data)
        } catch (e) {
          return mapError(e, 'admin_deploy_promote')
        }
      },
    )

    // ── haszno_admin_deploy_rollback ───────────────────────────────────────

    server.registerTool(
      'haszno_admin_deploy_rollback',
      {
        title: 'Rollback deployment',
        description:
          'Team-internal: roll back to a previous deployment by its ID. ' +
          'Requires confirm: true. ' +
          'Do not share with shop users.',
        inputSchema: {
          deploymentId: z.string().min(1)
            .describe('Deployment ID to roll back to (from haszno_admin_deploy_status).'),
          confirm: z.boolean().optional()
            .describe('Must be true to proceed.'),
        },
        annotations: { destructiveHint: true },
      },
      async ({ deploymentId, confirm }) => {
        const gate = requireConfirm(confirm, `roll back to deployment "${deploymentId}"`)
        if (gate) return gate
        try {
          const data = await adminPost(`${ADMIN_BASE}/deploy/rollback`, { deploymentId }, opts)
          return json(data)
        } catch (e) {
          return mapError(e, 'admin_deploy_rollback')
        }
      },
    )

    // ── haszno_admin_request (generic write) ──────────────────────────────

    server.registerTool(
      'haszno_admin_request',
      {
        title: 'Generic admin write request',
        description:
          'Team-internal: perform an arbitrary write (POST/PUT/PATCH/DELETE) to an admin API path. ' +
          'Path must start with /api/support/admin/ or /api/admin/. ' +
          'Requires confirm: true. ' +
          'Do not share with shop users.',
        inputSchema: {
          method: z.enum(['POST', 'PUT', 'PATCH', 'DELETE'])
            .describe('HTTP method.'),
          path: z.string().min(1)
            .describe('API path — must start with /api/support/admin/ or /api/admin/.'),
          body: z.record(z.string(), z.unknown()).optional()
            .describe('Request body (JSON object).'),
          confirm: z.boolean().optional()
            .describe('Must be true to proceed.'),
        },
        annotations: { destructiveHint: true },
      },
      async ({ method, path: apiPath, body, confirm }) => {
        if (!apiPath.startsWith('/api/support/admin/') && !apiPath.startsWith('/api/admin/')) {
          return mkErr(
            'admin_request: path must start with /api/support/admin/ or /api/admin/. ' +
            `Got: ${apiPath}`,
          )
        }
        const gate = requireConfirm(confirm, `${method} ${apiPath}`)
        if (gate) return gate
        try {
          const data = await request(method, apiPath, body ?? {}, {
            ...adminOpts(opts),
          })
          return json(data)
        } catch (e) {
          return mapError(e, 'admin_request')
        }
      },
    )
  }
}

// ── Internal helpers ─────────────────────────────────────────────────────────

/**
 * Traverse `value` by a dot-separated `path`.
 * Returns the sub-value or throws a descriptive error.
 */
function pickSection(value: unknown, path: string): unknown {
  let v = value
  for (const key of path.split('.')) {
    if (v === null || typeof v !== 'object' || !(key in (v as Record<string, unknown>))) {
      const available =
        v && typeof v === 'object' ? Object.keys(v as object).join(', ') : '(not an object)'
      throw new Error(`section "${path}": no key "${key}"; available: ${available}`)
    }
    v = (v as Record<string, unknown>)[key]
  }
  return v
}
