/**
 * MCP tools — Modulok (workspace module subscriptions).
 *
 * Domain: modules
 * Tools:
 *   haszno_modules_list_prices   — public price-list (no auth required)
 *   haszno_modules_list_my       — authenticated: show active/pending modules for this shop
 *   haszno_modules_activate      — start activation (billable: returns checkout URL; free: activates immediately)
 *   haszno_modules_cancel        — cancel a currently-active module subscription
 *   haszno_modules_resume        — resume a cancelled-but-not-yet-ended subscription
 *   haszno_modules_manifest      — every module: is its menu on, what it adds, which tools/commands edit it
 *   haszno_modules_enable        — switch a module on: its menu appears in the Haszno app at once
 *   haszno_modules_disable       — switch a module off: its menu leaves the app
 *
 * manifest / enable / disable use the agent API (/api/agent/modules) and are the ones to use when the owner asks
 * „kapcsold be a webshopot”: one call, and the owner sees the menu change live in the app.
 *
 * Auth model:
 *   list_prices  — public, no Bearer required
 *   list_my      — requires Bearer (haszno_… shop token)
 *   activate     — requires Bearer, requires write scope
 *   cancel       — requires Bearer, requires write scope, requires ownership (tulajdonos role)
 *   resume       — requires Bearer, requires write scope, requires ownership
 *
 * Note on billing:
 *   Activating a billable module (fitness, booking_salon, booking_clinic, booking_other) starts
 *   a SimplePay payment flow. The API returns { status, checkoutUrl } where the user must visit
 *   checkoutUrl to complete payment. Never report activation as "done" before payment succeeds.
 *   Free modules (webshop, dropshipping_supplier, restaurant) activate immediately — no checkout.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { HasznoClient } from '../client/index.js'

export const MODULE_IDS = [
  'webshop',
  'dropshipping_supplier',
  'fitness',
  'booking_salon',
  'booking_clinic',
  'booking_other',
  'restaurant',
  'taxi',
  'courier',
  'b2b',
] as const

export type ModuleId = (typeof MODULE_IDS)[number]

/** Modules of the agent routes (manifest, enable, disable): trends has a menu but no subscription. */
const AGENT_MODULE_IDS = [...MODULE_IDS, 'trends'] as const

export function registerModulesTools(server: McpServer, client: HasznoClient): void {
  // ── haszno_modules_list_prices ─────────────────────────────────────────────

  server.registerTool(
    'haszno_modules_list_prices',
    {
      title: 'Module price list',
      description:
        'Returns the public price-list for all Haszno modules (id, monthly HUF, billable). No auth required.',
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: {},
    },
    async () => {
      const result = await client.modules.listPrices()
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result),
          },
        ],
      }
    },
  )

  // ── haszno_modules_list_my ─────────────────────────────────────────────────

  server.registerTool(
    'haszno_modules_list_my',
    {
      title: 'My active modules',
      description:
        'Returns this shop\'s module subscriptions: id, status (none/pending/trial/active/cancelled/ended), paidThroughAt, inWorkspace. Requires Bearer.',
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: {},
    },
    async () => {
      const result = await client.modules.listMy()
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result),
          },
        ],
      }
    },
  )

  // ── haszno_modules_activate ────────────────────────────────────────────────

  server.registerTool(
    'haszno_modules_activate',
    {
      title: 'Activate a module',
      description:
        'Starts activation for a Haszno module. Free modules activate immediately. ' +
        'Billable modules return a checkoutUrl — user must pay before the module is active. ' +
        'Never report as active until payment confirmed. Requires confirm: true and owner write-scope token.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        moduleId: z.enum(MODULE_IDS).describe('The module to activate.'),
        confirm: z
          .literal(true)
          .describe(
            'Must be exactly true. This may start a real payment flow — only set after the user confirms.',
          ),
      },
    },
    async (args) => {
      if (args.confirm !== true) {
        return {
          content: [
            {
              type: 'text',
              text: 'Confirm required: set confirm: true after the user has acknowledged this may trigger a payment.',
            },
          ],
        }
      }
      const result = await client.modules.activate(args.moduleId as ModuleId)
      const lines: string[] = [`Module: ${args.moduleId}`, `Status: ${result.status}`]
      if (result.checkout?.redirectUrl) {
        lines.push(`Checkout URL: ${result.checkout.redirectUrl}`)
        lines.push(`Order ref: ${result.checkout.orderRef}`)
        lines.push(`Amount: ${result.checkout.amountHuf} HUF`)
        lines.push(
          'The user must visit the checkout URL to complete payment. The module will not be active until payment succeeds.',
        )
      } else if (result.status === 'active') {
        lines.push(result.message ?? 'Module activated immediately (free module, no payment required).')
      }
      return {
        content: [{ type: 'text', text: lines.join('\n') }],
      }
    },
  )

  // ── haszno_modules_cancel ─────────────────────────────────────────────────

  server.registerTool(
    'haszno_modules_cancel',
    {
      title: 'Cancel a module subscription',
      description:
        'Cancels a module subscription. Module stays active until end of paid period. Requires confirm: true and owner role.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        moduleId: z.enum(MODULE_IDS).describe('The module to cancel.'),
        confirm: z.literal(true).describe('Must be exactly true (safety gate).'),
      },
    },
    async (args) => {
      if (args.confirm !== true) {
        return {
          content: [{ type: 'text', text: 'Confirm required: set confirm: true to cancel the module.' }],
        }
      }
      const result = await client.modules.cancel(args.moduleId as ModuleId)
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result),
          },
        ],
      }
    },
  )

  // ── haszno_modules_resume ─────────────────────────────────────────────────

  server.registerTool(
    'haszno_modules_resume',
    {
      title: 'Resume a cancelled module',
      description:
        'Resumes a cancelled-but-not-yet-expired module subscription. No-op if already active or expired. Requires confirm: true and owner role.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        moduleId: z.enum(MODULE_IDS).describe('The module to resume.'),
        confirm: z.literal(true).describe('Must be exactly true (safety gate).'),
      },
    },
    async (args) => {
      if (args.confirm !== true) {
        return {
          content: [{ type: 'text', text: 'Confirm required: set confirm: true to resume the module.' }],
        }
      }
      const result = await client.modules.resume(args.moduleId as ModuleId)
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result),
          },
        ],
      }
    },
  )
  // ── haszno_modules_manifest ───────────────────────────────────────────────

  server.registerTool(
    'haszno_modules_manifest',
    {
      title: 'Modules: menu state and how to edit each',
      description:
        'Returns all modules with: on/off state, purpose, pages it adds, and how to edit it (tools/routes/first steps). ' +
        'Also workspace mode and nextStep hint. Pass moduleId for a single module. ' +
        'Call first when owner asks to switch on or build a module.',
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: {
        moduleId: z.enum(AGENT_MODULE_IDS).optional().describe('Only this module.'),
      },
    },
    async (args) => {
      const view = await client.modules.manifest()
      if (!args.moduleId) return { content: [{ type: 'text', text: JSON.stringify(view) }] }
      const found = Array.isArray(view?.modules) ? view.modules.find((m) => m.id === args.moduleId) : undefined
      if (!found) {
        const error = Array.isArray(view?.modules)
          ? `Module ${args.moduleId} is not in the manifest the server returned.`
          : 'The server returned a manifest without a modules list.'
        return { content: [{ type: 'text', text: JSON.stringify({ error }) }], isError: true }
      }
      return { content: [{ type: 'text', text: JSON.stringify(found) }] }
    },
  )

  // ── haszno_modules_enable ─────────────────────────────────────────────────

  server.registerTool(
    'haszno_modules_enable',
    {
      title: 'Switch a module on',
      description:
        'Switches a module on (menu appears live). Free/trial modules turn on immediately. ' +
        'Paid modules without trial: result has on=false with a checkout link — give link to owner. ' +
        'Never report as on when on=false. Requires owner write-scope token.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        moduleId: z.enum(AGENT_MODULE_IDS).describe('The module to switch on.'),
      },
    },
    async (args) => {
      const result = await client.modules.enable(args.moduleId)
      return { content: [{ type: 'text', text: JSON.stringify(result) }] }
    },
  )

  // ── haszno_modules_disable ────────────────────────────────────────────────

  server.registerTool(
    'haszno_modules_disable',
    {
      title: 'Switch a module off',
      description:
        'Switches a module off. Free/trial: ends immediately. Paid: cancelled but stays until period ends (on=true in result). ' +
        'Data is kept. Requires confirm: true and owner write-scope token.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        moduleId: z.enum(AGENT_MODULE_IDS).describe('The module to switch off.'),
        confirm: z.literal(true).describe('Must be exactly true — only after the owner asked for it.'),
      },
    },
    async (args) => {
      if (args.confirm !== true) {
        return { content: [{ type: 'text', text: 'Confirm required: set confirm: true after the owner asked to switch the module off.' }] }
      }
      const result = await client.modules.disable(args.moduleId)
      return { content: [{ type: 'text', text: JSON.stringify(result) }] }
    },
  )
}
