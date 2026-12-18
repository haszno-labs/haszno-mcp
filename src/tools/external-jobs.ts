/**
 * MCP tools — Haszno állástábla (external job postings: LinkedIn, Himalayas, arbeitnow, …).
 *
 * Anyone with a Haszno API token (read scope is enough) can search the board:
 *   haszno_jobs_search                 — GET  /shop/agent/jobs        where, salary (+HUF estimate), Haszno Trust Score
 *   haszno_job_get                     — GET  /shop/agent/jobs/{id}   description + trust-score breakdown
 *
 * A signed-in user's agent (Claude Code, Codex) applies on the employer's own site, e.g. with a browser tool:
 *   haszno_job_apply_packet            — GET  /shop/jobs/autofill/packet?externalJobId=   profile, cover letter, CV meta
 *   haszno_job_form_answers            — POST /shop/jobs/autofill/answers                 AI answers for the form's fields
 *   haszno_job_report_application      — POST /shop/jobs/autofill/applications            record „kitöltve” / „bekuldve” (write token)
 *   haszno_job_external_applications   — GET  /shop/my/external-applications             what the user applied to
 * The CV file itself: haszno_shop_job_cv_get (jobs.ts).
 */
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { get, post, type HttpOptions } from '../client/http.js'
import { HasznoApiError } from '../client/error.js'

function json(value: unknown): { content: Array<{ type: 'text'; text: string }> } {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] }
}

function fail(e: unknown, context: string, opts: { write?: boolean } = {}): { content: Array<{ type: 'text'; text: string }>; isError: true } {
  let text = `${context}: ${String(e)}`
  if (e instanceof HasznoApiError) {
    const hint =
      e.code === 'no_profile' ? ' — előbb kell állásprofil: haszno_shop_job_profile_save, majd haszno_shop_job_cv_upload (a felhasználó adataival és jóváhagyásával).' :
      e.code === 'plan_required' ? ' — az AI-űrlapkitöltés a Haszno Állás Plusz része; a felhasználó a haszno.com-on választhat csomagot.' :
      e.status === 401 ? ' — Haszno API-kulcs kell (haszno_… token).' :
      e.status === 403 && opts.write ? ' — írási művelethez írási jogú token kell (scope: write), ha a hiba nem mást mond.' :
      e.status === 410 ? ' — az állás lejárt, keress másikat.' :
      e.status === 429 ? ' — túl sok kérés, próbáld újra később.' : ''
    const meta = [e.code ? `code: ${e.code}` : '', e.requestId ? `requestId: ${e.requestId}` : ''].filter(Boolean).join(', ')
    text = `${context}: [${e.status}] ${e.message}${hint}${meta ? ` (${meta})` : ''}`
  }
  return { content: [{ type: 'text' as const, text }], isError: true }
}

const SECTORS = 'it, ertekesites, ugyfelszolgalat, adminisztracio, penzugy, marketing, vendeglatas, epitoipar, gyartas, ' +
  'logisztika, egeszsegugy, oktatas, mezogazdasag, szepsegipar, ai, mernok, menedzsment, jog, forditas, takaritas, egyeb'

export function registerExternalJobTools(server: McpServer, opts: HttpOptions): void {
  server.registerTool(
    'haszno_jobs_search',
    {
      title: 'Search Haszno job postings',
      description:
        'Searches the Haszno job board (haszno.com/hu/allasok: ~20k live postings from LinkedIn, Himalayas, arbeitnow, …). ' +
        'Each item: id, title, company, location {text, countries (ISO2), regions, worldwide, remote}, ' +
        'salary {min, max, currency, period, hufMin, hufMax} or null when the posting shows no pay, ' +
        'trust {score 0–100, level high(80–100)/medium(55–79)/low(0–54), warning (scam signals)}, sector, employment, ' +
        'postedAt, source, sourceUrl (where the application is submitted), hasznoUrl, applyCount. ' +
        'Any Haszno API token works (read scope is enough). Postings come from public sources: check trust.warning before ' +
        'recommending one. GET /api/v1/shop/agent/jobs',
      inputSchema: {
        q: z.string().max(200).optional().describe('Text in the job title or company name'),
        country: z.string().regex(/^[A-Za-z]{2}$/).optional().describe('ISO2 country code, e.g. HU, SK, DE. Worldwide postings also match.'),
        remote: z.boolean().optional().describe('Only remote postings'),
        sector: z.string().regex(/^[a-z_]{2,30}$/).optional().describe(`Field (szakterület): ${SECTORS}`),
        employment: z.string().max(40).optional().describe('Employment type as on the board, e.g. full_time, part_time, contract'),
        withSalary: z.boolean().optional().describe('Only postings that state pay'),
        posted: z.enum(['24h', '3d', '7d', '30d']).optional().describe('Posted within'),
        trust: z.enum(['high', 'medium', 'low']).optional().describe('Haszno Trust Score level'),
        minTrust: z.number().int().min(0).max(100).optional().describe('Minimum Haszno Trust Score'),
        sort: z.enum(['recent', 'salary_desc', 'trust_desc']).optional().describe('Order (default: newest first)'),
        page: z.number().int().min(1).max(1000).optional(),
        pageSize: z.number().int().min(1).max(50).optional().describe('Results per page (default 20, max 50)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const qs = new URLSearchParams()
        const set = (k: string, v: unknown) => { if (v !== undefined && v !== null && v !== '') qs.set(k, String(v)) }
        set('q', args.q)
        set('country', args.country?.toUpperCase())
        if (args.remote) qs.set('remote', '1')
        set('sector', args.sector)
        set('employment', args.employment)
        if (args.withSalary) qs.set('salary', '1')
        set('posted', args.posted)
        set('trust', args.trust)
        set('minTrust', args.minTrust)
        set('sort', args.sort)
        set('page', args.page)
        set('pageSize', args.pageSize)
        const suffix = qs.toString() ? `?${qs}` : ''
        return json(await get(`/api/v1/shop/agent/jobs${suffix}`, opts))
      } catch (e) {
        return fail(e, 'jobs_search')
      }
    },
  )

  server.registerTool(
    'haszno_job_get',
    {
      title: 'Get one Haszno job posting',
      description:
        'One posting from the Haszno job board with its description, summaryHu, salary (+HUF estimate) and the ' +
        'Haszno Trust Score breakdown (trust.points, trust.penalties). 410 = expired. GET /api/v1/shop/agent/jobs/{id}',
      inputSchema: { id: z.number().int().positive().describe('Job id from haszno_jobs_search') },
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        return json(await get(`/api/v1/shop/agent/jobs/${args.id}`, opts))
      } catch (e) {
        return fail(e, 'job_get')
      }
    },
  )

  server.registerTool(
    'haszno_job_apply_packet',
    {
      title: 'Get the application packet for a job',
      description:
        'For a signed-in user: their Haszno job profile (name split into first/last, e-mail, phone, headline, skills, ' +
        'form extras), the saved cover letter for this job, CV metadata, and whether Állás Plusz is required/active. ' +
        'Use it to fill the application form on the job\'s sourceUrl yourself (e.g. with a browser tool); download the CV ' +
        'with haszno_shop_job_cv_get. Haszno does not submit anything. Contains personal data: never paste it anywhere ' +
        'but the employer\'s own form. GET /api/v1/shop/jobs/autofill/packet?externalJobId=…',
      inputSchema: {
        externalJobId: z.number().int().positive().optional().describe('Job id from haszno_jobs_search'),
        url: z.string().url().max(2000).optional().describe('Or the application page URL (matched to a posting when possible)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => {
      if (args.externalJobId == null && !args.url) return fail('externalJobId vagy url kell.', 'job_apply_packet')
      try {
        const qs = new URLSearchParams()
        if (args.externalJobId != null) qs.set('externalJobId', String(args.externalJobId))
        if (args.url) qs.set('url', args.url)
        return json(await get(`/api/v1/shop/jobs/autofill/packet?${qs}`, opts))
      } catch (e) {
        return fail(e, 'job_apply_packet')
      }
    },
  )

  server.registerTool(
    'haszno_job_form_answers',
    {
      title: 'AI answers for an application form',
      description:
        'Send the employer form\'s fields (id, label, type, options, required) and get answers written from the user\'s ' +
        'profile and CV. Állás Plusz feature (402 plan_required when plans are on); 60 calls/day. Review every answer ' +
        'before typing it in; leave a field empty when the answer has low confidence and ask the user. ' +
        'POST /api/v1/shop/jobs/autofill/answers',
      inputSchema: {
        externalJobId: z.number().int().positive().optional(),
        url: z.string().url().max(2000).describe('The application page URL'),
        pageTitle: z.string().max(200).optional(),
        fields: z.array(z.object({
          id: z.string().min(1).max(80),
          label: z.string().max(300),
          type: z.enum(['text', 'textarea', 'email', 'tel', 'url', 'number', 'date', 'select', 'radio', 'checkbox']),
          options: z.array(z.string().max(200)).max(60).optional(),
          required: z.boolean().optional(),
          maxLength: z.number().int().positive().max(100000).optional(),
        })).min(1).max(60),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => {
      try {
        // One attempt, no automatic retry (maxRetries counts attempts): a lost response would spend the user's daily AI quota twice.
        return json(await post('/api/v1/shop/jobs/autofill/answers', args, { ...opts, maxRetries: 1 }))
      } catch (e) {
        return fail(e, 'job_form_answers', { write: true })
      }
    },
  )

  server.registerTool(
    'haszno_job_report_application',
    {
      title: 'Record an application to a job',
      description:
        'Records in the user\'s Haszno account that they applied: status "kitoltve" (form filled, not sent) or ' +
        '"bekuldve" (submitted). Report "bekuldve" only after the employer\'s site confirmed the submission, and only ' +
        'for applications the user asked for — never mass-apply. Needs a write-scope token. ' +
        'POST /api/v1/shop/jobs/autofill/applications',
      inputSchema: {
        externalJobId: z.number().int().positive().optional().describe('Job id from haszno_jobs_search'),
        url: z.string().url().max(2000).describe('The application page URL'),
        title: z.string().max(300).optional(),
        company: z.string().max(200).optional(),
        status: z.enum(['kitoltve', 'bekuldve']),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => {
      try {
        // One attempt (maxRetries counts attempts), no retry for a write in the user's name (the server upserts per user+URL anyway).
        return json(await post('/api/v1/shop/jobs/autofill/applications', { ...args, via: 'kozvetlen' }, { ...opts, maxRetries: 1 }))
      } catch (e) {
        return fail(e, 'job_report_application', { write: true })
      }
    },
  )

  server.registerTool(
    'haszno_job_external_applications',
    {
      title: 'List my applications to board postings',
      description:
        'The user\'s applications to Haszno job-board postings (recorded by an agent or the Haszno Kitöltő extension): ' +
        'id, externalJobId, url, title, company, status (kitoltve/bekuldve), via, createdAt. ' +
        'GET /api/v1/shop/my/external-applications',
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      try {
        return json(await get('/api/v1/shop/my/external-applications', opts))
      } catch (e) {
        return fail(e, 'job_external_applications')
      }
    },
  )
}
