/**
 * MCP tools — Időpontfoglalás / Booking (booking module configuration).
 *
 * Domain: booking
 * Tools:
 *   haszno_booking_get_setup        — read current booking config (page, services, resources, hours, checklist)
 *   haszno_booking_apply_setup      — bulk-apply setup; dryRun returns a change-list; confirm:true requests approval
 *   haszno_booking_set_theme        — partial theme update (accent, background, radius, font, logo, cover, headline, button)
 *   haszno_booking_upsert_service   — create a service; preview by name, request updates by id
 *   haszno_booking_delete_service   — soft-delete a service by id (confirm required)
 *   haszno_booking_upsert_resource  — create a resource; preview by name, request updates by id
 *   haszno_booking_delete_resource  — soft-delete a resource by id (confirm required)
 *   haszno_booking_set_hours        — replace the full weekly schedule (confirm required)
 *   haszno_booking_add_closure      — add a date exception / closure
 *   haszno_booking_publish          — publish or unpublish the booking page (confirm required; 422 if incomplete)
 *   haszno_booking_list_appointments — list appointments for a date range (from+to required, max 62 days)
 *
 * Auth model (all tools):
 *   Requires a shop Bearer token (haszno_…). Read tools require read scope;
 *   write tools require write scope. Legacy API keys are not supported — all booking
 *   operations call /api/agent/booking/* which require Authorization: Bearer.
 *
 * Recommended workflow for a new booking setup:
 *   1. haszno_booking_get_setup              — inspect current state + checklist
 *   2. haszno_booking_apply_setup dryRun:true — preview what changes will be made
 *   3. Show the preview to the user and confirm
 *   4. haszno_booking_apply_setup confirm:true — request owner approval
 *   5. haszno_booking_publish confirm:true     — request publication (only after services+resources+hours are set)
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { HasznoClient } from '../client/index.js'

// ── Shared sub-schemas ─────────────────────────────────────────────────────────
// Names and limits follow the API (/api/agent/booking/*) and the hosted server. The API drops unknown keys without
// an error, so a field that is not in its schema must not be offered here.

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

interface HoursRow { resourceId: number | null; weekday: number; opensMin: number; closesMin: number }

const minute = z.number().int().min(0).max(1440)

const HoursRowsSchema = z.array(z.object({
  weekday: z.number().int().min(0).max(6).describe('0 = Monday … 6 = Sunday.'),
  opensMin: minute.describe('Opening time in minutes from midnight (540 = 09:00).'),
  closesMin: minute.describe('Closing time in minutes from midnight (1080 = 18:00).'),
  resourceId: z.number().int().positive().nullable().optional().describe('null = the whole location.'),
}).strict()).max(500)

const HoursMapSchema = z.record(
  z.string(),
  z.union([
    z.array(z.object({
      open: z.string().describe('Opening time (HH:MM), e.g. "09:00".'),
      close: z.string().describe('Closing time (HH:MM), e.g. "17:00"; "24:00" = midnight.'),
    }).strict()),
    z.null(),
  ]),
)

const HOURS_MAP_HINT =
  'by day (mon, tue, wed, thu, fri, sat, sun), for the whole location: ' +
  '{ "mon": [{"open":"09:00","close":"17:00"}], "sat": null }. null or a missing day = closed.'

function minutes(time: string): number {
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(time.trim())
  const value = match ? Number(match[1]) * 60 + Number(match[2]) : NaN
  if (!(value <= 1440)) throw new Error(`Wrong time: "${time}". Write it as HH:MM, e.g. "09:00".`)
  return value
}

/** The rows the API stores, from rows or from the day map. Throws on a wrong day or time, before anything is sent. */
function toHoursRows(hours: z.infer<typeof HoursRowsSchema> | z.infer<typeof HoursMapSchema>): HoursRow[] {
  const rows = Array.isArray(hours)
    ? hours.map((row) => ({ resourceId: row.resourceId ?? null, weekday: row.weekday, opensMin: row.opensMin, closesMin: row.closesMin }))
    : Object.entries(hours).flatMap(([day, ranges]) => {
        const weekday = DAYS.indexOf(day.toLowerCase() as (typeof DAYS)[number])
        if (weekday < 0) throw new Error(`Unknown day: "${day}". Use ${DAYS.join(', ')}.`)
        return (ranges ?? []).map((range) => ({ resourceId: null, weekday, opensMin: minutes(range.open), closesMin: minutes(range.close) }))
      })
  for (const row of rows) {
    if (row.closesMin <= row.opensMin) {
      const clock = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
      throw new Error(`Closing must be later than opening: ${DAYS[row.weekday]} ${clock(row.opensMin)}–${clock(row.closesMin)}. Split hours after midnight into two days.`)
    }
  }
  return rows
}

const ServiceBodySchema = z.object({
  name: z.string().min(1).max(80).describe('Service name, e.g. "Hajvágás". Matches an existing service, whatever the case.'),
  durationMin: z.number().int().min(5).max(720).optional().describe('Duration in minutes, e.g. 30. A new service without it gets 60.'),
  priceHuf: z.number().int().min(0).max(10_000_000).optional().describe('Price in HUF (whole forints). 0 = free.'),
  bufferMin: z.number().int().min(0).max(240).optional().describe('Break after the service, in minutes.'),
  description: z.string().max(500).optional().describe('Short description shown to customers.'),
  isOnlineBookable: z.boolean().optional().describe('Whether customers can book it online. Default: true.'),
  active: z.boolean().optional().describe('Default: true.'),
})

const ResourceBodySchema = z.object({
  name: z.string().min(1).max(80).describe('Name of the staff member, room or equipment, e.g. "Anna". Matches an existing one, whatever the case.'),
  kind: z.enum(['staff', 'asztal', 'room', 'equipment']).optional().describe('Default: staff.'),
  capacity: z.number().int().min(1).max(500).optional().describe('Bookings it takes at the same time. Default: 1.'),
  active: z.boolean().optional().describe('Default: true.'),
})

const ThemeBodySchema = z.object({
  accent: z.string().regex(/^#[0-9a-f]{6}$/i, 'Must be #rrggbb').optional().describe('Brand colour as #rrggbb, e.g. "#0ea5e9".'),
  background: z.enum(['light', 'soft', 'dark']).optional().describe('Page background tone.'),
  radius: z.enum(['sharp', 'soft', 'round']).optional().describe('Button / card corner radius style.'),
  font: z.enum(['inter', 'serif', 'rounded']).optional().describe('Typography preset.'),
  logoUrl: z.string().max(500).optional().describe('https:// URL of the logo, or empty string to clear.'),
  coverUrl: z.string().max(500).optional().describe('https:// URL of the cover image, or empty string to clear.'),
  headline: z.string().max(80).optional().describe('Short headline shown on the booking page (max 80 chars).'),
  buttonLabel: z.string().max(40).optional().describe('Button label, e.g. "Foglalok" (max 40 chars).'),
})

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value) }] })
const refuse = (message: string) => ({ ...text(message), isError: true })
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

// ── registerBookingTools ───────────────────────────────────────────────────────

export function registerBookingTools(server: McpServer, client: HasznoClient): void {
  async function upsert(list: 'services' | 'resources', args: { name: string; id?: number; dryRun?: boolean; confirm?: boolean }) {
    const { id, confirm, dryRun, ...input } = args
    const rows = await (list === 'services' ? client.booking.listServices() : client.booking.listResources())
    const matches = rows.filter(row => id === undefined ? sameName(row.name, input.name) : row.id === id)
    if (matches.length > 1) return refuse('Ambiguous name. Choose an id from haszno_booking_get_setup.')
    const row = matches[0]
    if (!row) {
      if (id !== undefined) return refuse('Unknown id. Nothing was created.')
      const body = list === 'services' ? { durationMin: 60, ...input } : input
      if (dryRun || confirm === false) return text({ preview: true, dryRun: true, action: 'create', after: body })
      return list === 'services'
        ? text({ action: 'created', service: await client.booking.createService(body) })
        : text({ action: 'created', resource: await client.booking.createResource(body) })
    }
    const changes = Object.entries(input).flatMap(([field, after]) => {
      if (field === 'name' && id === undefined) return []
      const before = Reflect.get(row, field) ?? null
      return before === after ? [] : [{ field, before, after }]
    })
    if (id === undefined || !confirm || dryRun) {
      return text({ preview: true, dryRun: true, id: row.id, name: row.name, changes,
        message: 'Nothing changed. Review the fields and send the id, the exact returned name unless renaming, and confirm:true to request owner approval.' })
    }
    if (!changes.length) return text({ changed: false, id, message: 'Already up to date.' })
    return queue('PATCH', `${list}/${id}`, Object.fromEntries(changes.map(({ field, after }) => [field, after])), changes)
  }

  async function queue(method: 'PATCH' | 'PUT' | 'POST' | 'DELETE', path: string, body?: Record<string, unknown>, changes?: unknown[]) {
    const request = await client.booking.requestApproval(method, path, body)
    if (!Number.isSafeInteger(request?.id)) return refuse('No approval id returned. Check pending requests before retrying.')
    if (request.status && request.status !== 'pending') {
      return text({ pending: false, status: request.status, next: { tool: 'haszno_api_call_status', actionId: request.id } })
    }
    return text({ pending: true, approvalUrl: request.approvalUrl, expiresAt: request.expiresAt, changes,
      message: 'Nothing changed. The owner must approve this request.', next: { tool: 'haszno_api_call_status', actionId: request.id } })
  }

  // ── haszno_booking_get_setup ───────────────────────────────────────────────

  server.registerTool(
    'haszno_booking_get_setup',
    {
      title: 'Get booking setup',
      description:
        'Returns the full booking configuration for this shop: page settings, services, resources, ' +
        'weekly hours, closures, checklist (what is still missing), and nextStep hint. ' +
        'Call this first before any write operation so you understand the current state. ' +
        'Read-only. Requires a shop Bearer token (haszno_…) with read scope.',
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: {},
    },
    async () => {
      const result = await client.booking.getSetup()
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
      }
    },
  )

  // ── haszno_booking_apply_setup ─────────────────────────────────────────────

  server.registerTool(
    'haszno_booking_apply_setup',
    {
      title: 'Apply booking setup',
      description:
        'Bulk-apply a booking setup in one call. ' +
        'RECOMMENDED WORKFLOW: (1) call haszno_booking_get_setup to see current state, ' +
        '(2) call this tool with dryRun:true to see what would change, ' +
        '(3) show the diff to the user and ask for confirmation, ' +
        '(4) call again with confirm:true to request owner approval. ' +
        'Either dryRun:true OR confirm:true is required (not both). ' +
        'Omitting both returns guidance without making any change. ' +
        'Requires write scope.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        dryRun: z
          .boolean()
          .optional()
          .describe('true = return a list of changes without writing (no confirm needed).'),
        confirm: z
          .literal(true)
          .optional()
          .describe('Must be exactly true to apply changes (required unless dryRun is true).'),
        page: z
          .object({
            name: z.string().min(2).max(80).optional().describe('Business name. Required for a new page.'),
            slug: z.string().min(3).max(48).optional().describe('Web address, e.g. "my-salon". Made from the name when omitted.'),
            preset: z.enum(['salon', 'clinic', 'other']).optional().describe('Kind of business. Default: other.'),
            headline: z.string().max(80).optional().describe('Page headline (max 80 chars); same as theme.headline.'),
            settings: z.record(z.string(), z.unknown()).optional().describe('Other page settings to change: tagline, address, phone, contactEmail, stepMin, leadTimeMin, …'),
          })
          .strict()
          .optional()
          .describe('The booking page to create or update. Going live is haszno_booking_publish.'),
        services: z.array(ServiceBodySchema.strict()).max(100).optional()
          .describe('Services to create or update (matched by name). Others are left untouched.'),
        resources: z.array(ResourceBodySchema.strict()).max(100).optional()
          .describe('Staff, rooms or equipment to create or update (matched by name). Others are left untouched.'),
        hours: z.union([HoursRowsSchema, HoursMapSchema]).optional()
          .describe('Opening hours; REPLACES all existing hours when given. Rows, or ' + HOURS_MAP_HINT),
        theme: ThemeBodySchema.strict().optional().describe('Look of the page; only the given fields change.'),
      },
    },
    async (args) => {
      if (!args.dryRun && args.confirm !== true) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  guidance:
                    'Pass dryRun:true to preview changes without writing, ' +
                    'or confirm:true to request owner approval. ' +
                    'Recommended: preview first (dryRun), show the user, then confirm.',
                },
                null,
                2,
              ),
            },
          ],
        }
      }

      const { dryRun, page: { headline, ...page } = {}, services, resources, hours, theme } = args
      // The API keeps the theme, and the headline in it, inside the page settings.
      const newTheme = { ...(page.settings?.['theme'] as object | undefined), ...(headline !== undefined && { headline }), ...theme }
      if (Object.keys(newTheme).length) page.settings = { ...page.settings, theme: newTheme }
      let rows: HoursRow[] | undefined
      try {
        rows = hours && toHoursRows(hours)
      } catch (err) {
        return refuse(`Nothing was sent. ${(err as Error).message}`)
      }
      const body = {
        dryRun: dryRun ?? false,
        ...(Object.keys(page).length && { page }),
        ...(services && { services }),
        ...(resources && { resources }),
        ...(rows && { hours: rows }),
      }
      return dryRun ? text(await client.booking.applySetup(body)) : queue('PUT', 'setup', body)
    },
  )

  // ── haszno_booking_set_theme ───────────────────────────────────────────────

  server.registerTool(
    'haszno_booking_set_theme',
    {
      title: 'Set booking page theme',
      description:
        'Partially update the visual theme of the booking page. ' +
        'Only the fields you pass are changed; omitted fields keep their current values. ' +
        'Theme contract: accent (hex), background (light/soft/dark), radius (sharp/soft/round), ' +
        'font (inter/serif/rounded), logoUrl, coverUrl, headline (80 chars), buttonLabel (40 chars). ' +
        'Requires write scope.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: ThemeBodySchema.shape,
    },
    async (args) => {
      const result = await client.booking.setTheme(args as Record<string, unknown>)
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
      }
    },
  )

  // ── haszno_booking_upsert_service ─────────────────────────────────────────

  server.registerTool(
    'haszno_booking_upsert_service',
    {
      title: 'Upsert a booking service',
      description: 'Create a booking service. A name match only previews. To update, pass the id and confirm:true to request owner approval. Requires write scope.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        dryRun: z.boolean().optional().describe('Preview only, without writing or queuing.'),
        confirm: z.boolean().optional().describe('Request owner approval of an edit by id.'),
        id: z.number().int().positive().optional().describe('Service id to update or rename. Omit to match by name.'),
        ...ServiceBodySchema.shape,
      },
    },
    async args => upsert('services', args),
  )

  // ── haszno_booking_delete_service ─────────────────────────────────────────

  server.registerTool(
    'haszno_booking_delete_service',
    {
      title: 'Delete a booking service',
      description:
        'Soft-delete a service by its id. ' +
        'The service is hidden from the booking page but its appointment history is preserved. ' +
        'Use haszno_booking_get_setup to discover service ids before calling this. ' +
        'Requires write scope. confirm:true requests owner approval.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        id: z.number().int().positive().describe('Service id (from haszno_booking_get_setup or haszno_booking_upsert_service).'),
        confirm: z.literal(true).optional().describe('Must be exactly true (safety gate).'),
      },
    },
    async (args) => {
      if (args.confirm !== true) {
        return {
          content: [{ type: 'text', text: 'Confirm required: set confirm:true to request deletion of the service.' }],
        }
      }
      return queue('DELETE', `services/${args.id}`)
    },
  )

  // ── haszno_booking_upsert_resource ────────────────────────────────────────

  server.registerTool(
    'haszno_booking_upsert_resource',
    {
      title: 'Upsert a booking resource',
      description: 'Create a booking resource. A name match only previews. To update, pass the id and confirm:true to request owner approval. Requires write scope.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        dryRun: z.boolean().optional().describe('Preview only, without writing or queuing.'),
        confirm: z.boolean().optional().describe('Request owner approval of an edit by id.'),
        id: z.number().int().positive().optional().describe('Resource id to update or rename. Omit to match by name.'),
        ...ResourceBodySchema.shape,
      },
    },
    async args => upsert('resources', args),
  )

  // ── haszno_booking_delete_resource ────────────────────────────────────────

  server.registerTool(
    'haszno_booking_delete_resource',
    {
      title: 'Delete a booking resource',
      description:
        'Soft-delete a bookable resource by its id. ' +
        'The resource is removed from future availability but history is preserved. ' +
        'Use haszno_booking_get_setup to discover resource ids. ' +
        'Requires write scope. confirm:true requests owner approval.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        id: z.number().int().positive().describe('Resource id (from haszno_booking_get_setup or haszno_booking_upsert_resource).'),
        confirm: z.literal(true).optional().describe('Must be exactly true (safety gate).'),
      },
    },
    async (args) => {
      if (args.confirm !== true) {
        return {
          content: [{ type: 'text', text: 'Confirm required: set confirm:true to request deletion of the resource.' }],
        }
      }
      return queue('DELETE', `resources/${args.id}`)
    },
  )

  // ── haszno_booking_set_hours ──────────────────────────────────────────────

  server.registerTool(
    'haszno_booking_set_hours',
    {
      title: 'Set booking hours',
      description:
        'Replace the full weekly opening hours: days and resources that are left out lose their hours. ' +
        'Pass hours or rows. Without confirm:true it only shows the present and the new hours. ' +
        'Requires write scope.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        rows: HoursRowsSchema.optional().describe('All opening hours as rows; the only form that can give one resource its own hours.'),
        hours: HoursMapSchema.optional().describe('All opening hours ' + HOURS_MAP_HINT),
        confirm: z.boolean().optional().describe('true = request owner approval. Without it the tool only shows the change.'),
      },
    },
    async (args) => {
      if (!args.rows === !args.hours) return refuse('Pass either rows or hours.')
      let rows: HoursRow[]
      try {
        rows = toHoursRows((args.rows ?? args.hours)!)
      } catch (err) {
        return refuse(`Nothing was sent. ${(err as Error).message}`)
      }
      if (args.confirm === true) return queue('PUT', 'hours', { rows })
      const setup = await client.booking.getSetup() as { hours?: unknown }
      return text({ applied: false, before: setup.hours ?? [], after: rows, next: 'Show this to the user, then request owner approval with confirm:true.' })
    },
  )

  // ── haszno_booking_add_closure ────────────────────────────────────────────

  server.registerTool(
    'haszno_booking_add_closure',
    {
      title: 'Add a booking closure / exception',
      description:
        'Add a closure, or a day with different opening hours. ' +
        'Closed: date, and dateTo for several days. ' +
        'Open at other times: closed:false with opensMin and closesMin, the hours it IS open that day. ' +
        'Requires write scope.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD').describe('Date, or the first day (YYYY-MM-DD).'),
        dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD').nullable().optional().describe('Last day, inclusive (YYYY-MM-DD).'),
        closed: z.boolean().optional().describe('Default true. false = open at opensMin–closesMin instead of the usual hours.'),
        opensMin: minute.nullable().optional().describe('Only with closed:false. Minutes from midnight (540 = 09:00).'),
        closesMin: minute.nullable().optional().describe('Only with closed:false. Minutes from midnight (720 = 12:00).'),
        note: z.string().max(200).optional().describe('Note, e.g. "Karácsonyi szünet".'),
        resourceId: z.number().int().positive().nullable().optional().describe('Only this staff member or room. Omit for the whole location.'),
        label: z.string().max(200).optional().describe('Old name of note.'),
        startTime: z.string().optional().describe('No longer used: see closed:false.'),
        endTime: z.string().optional().describe('No longer used: see closed:false.'),
      },
    },
    async ({ label, startTime, endTime, ...args }) => {
      // The API never knew these two: such a call closed the whole day.
      if (startTime !== undefined || endTime !== undefined) {
        return refuse('Nothing was sent. The API cannot close part of a day by startTime and endTime: pass closed:false with opensMin and closesMin, the hours the place IS open that day.')
      }
      if (label !== undefined) args.note ??= label
      const hours = args.opensMin != null && args.closesMin != null
      if (args.closed === false && !hours) return refuse('Nothing was sent. closed:false needs opensMin and closesMin.')
      // The API ignores the hours of a closed day: without this, "open 9–12" would close the whole day.
      if (args.closed !== false && (args.opensMin != null || args.closesMin != null)) {
        return refuse('Nothing was sent. opensMin and closesMin are the hours the place is open: pass closed:false with them, or leave them out to close the whole day.')
      }
      return text(await client.booking.addClosure(args))
    },
  )

  // ── haszno_booking_publish ────────────────────────────────────────────────

  server.registerTool(
    'haszno_booking_publish',
    {
      title: 'Publish or unpublish the booking page',
      description:
        'Publish (published:true) or unpublish (published:false) the booking page. ' +
        'Publishing fails with 422 if the checklist is incomplete (no services, no resources, or no hours). ' +
        'Call haszno_booking_get_setup first to verify the checklist before publishing. ' +
        'Requires write scope. confirm:true requests owner approval.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        published: z.boolean().describe('true = visible to customers; false = hidden draft.'),
        confirm: z.literal(true).optional().describe('Must be exactly true (safety gate).'),
      },
    },
    async (args) => {
      if (args.confirm !== true) {
        return {
          content: [
            {
              type: 'text',
              text: 'Confirm required: set confirm:true to request publishing or unpublishing the booking page.',
            },
          ],
        }
      }
      return queue('POST', 'publish', { published: args.published })
    },
  )

  // ── haszno_booking_list_appointments ─────────────────────────────────────

  server.registerTool(
    'haszno_booking_list_appointments',
    {
      title: 'List booking appointments',
      description:
        'List customer appointments for a date range. ' +
        'Both from and to are required (YYYY-MM-DD format, inclusive). ' +
        'Maximum range: 62 days. ' +
        'Returns appointment id, service, resource, customer, date/time, status, and notes. ' +
        'Read-only. Requires read scope.',
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      inputSchema: {
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD')
          .describe('Start date (YYYY-MM-DD, inclusive).'),
        to: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD')
          .describe('End date (YYYY-MM-DD, inclusive). Maximum 62 days after `from`.'),
      },
    },
    async (args) => {
      const result = await client.booking.listAppointments({ from: args.from, to: args.to })
      return {
        content: [{ type: 'text', text: JSON.stringify(result) }],
      }
    },
  )
}
