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

export function registerModulesTools(server: McpServer, client: HasznoClient): void {
  // ── haszno_modules_list_prices ─────────────────────────────────────────────

  server.registerTool(
    'haszno_modules_list_prices',
    {
      title: 'Module price list',
      description:
        'Returns the public price-list for all Haszno workspace modules: ' +
        'module id, monthly price in HUF, and whether it is billable (requires payment). ' +
        'Free modules (webshop, dropshipping_supplier, restaurant) have priceHuf = 0. ' +
        'No authentication required.',
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: {},
    },
    async () => {
      const result = await client.modules.listPrices()
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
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
        'Returns the module subscriptions of this shop (items[]): module id, subscription status ' +
        '(none/pending/trial/active/cancelled/ended), paidThroughAt, and inWorkspace (its menu is shown in the app). ' +
        'Requires a shop Bearer token (haszno_…).',
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: {},
    },
    async () => {
      const result = await client.modules.listMy()
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(result, null, 2),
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
        'Starts the activation flow for a Haszno workspace module. ' +
        'For free modules (webshop, dropshipping_supplier, restaurant) this activates immediately. ' +
        'For billable modules (fitness, booking_salon, booking_clinic, booking_other) it returns a ' +
        'checkoutUrl that the user must visit to complete the payment. ' +
        'IMPORTANT: If a checkoutUrl is returned, tell the user to open it and complete payment — ' +
        'do NOT report the module as active until payment is confirmed. ' +
        'Requires confirm: true (safety gate). ' +
        'Requires a write-scope shop Bearer token (haszno_…) with ownership (tulajdonos) role.',
      annotations: { readOnlyHint: false, openWorldHint: false },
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
        'Cancels a currently-active module subscription. ' +
        'The module remains accessible until the end of the current paid period (not an immediate shutdown). ' +
        'Requires confirm: true. Requires ownership (tulajdonos) role.',
      annotations: { readOnlyHint: false, openWorldHint: false },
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
            text: JSON.stringify(result, null, 2),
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
        'Resumes a module subscription that was cancelled but has not yet expired. ' +
        'Has no effect if the module is already active or if the period has already ended. ' +
        'Requires confirm: true. Requires ownership (tulajdonos) role.',
      annotations: { readOnlyHint: false, openWorldHint: false },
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
            text: JSON.stringify(result, null, 2),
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
        'Lists every Haszno module (webshop, dropshipping_supplier, fitness, booking_salon, booking_clinic, ' +
        'booking_other, restaurant, taxi, courier, b2b) with: whether it is on (its menu is shown in the Haszno app), what it is for, ' +
        'the app pages it adds, and how to edit it — CLI commands, MCP tools, agent API routes and first steps. ' +
        'Also returns the workspace mode (demo/production) and a nextStep hint. ' +
        'Pass moduleId to get one module only. Call this first when the owner asks to switch on or build a module.',
      annotations: { readOnlyHint: true, openWorldHint: false },
      inputSchema: {
        moduleId: z.enum(MODULE_IDS).optional().describe('Only this module.'),
      },
    },
    async (args) => {
      const view = await client.modules.manifest()
      if (!args.moduleId) return { content: [{ type: 'text', text: JSON.stringify(view, null, 2) }] }
      const found = Array.isArray(view?.modules) ? view.modules.find((m) => m.id === args.moduleId) : undefined
      if (!found) {
        const error = Array.isArray(view?.modules)
          ? `Module ${args.moduleId} is not in the manifest the server returned.`
          : 'The server returned a manifest without a modules list.'
        return { content: [{ type: 'text', text: JSON.stringify({ error }, null, 2) }], isError: true }
      }
      return { content: [{ type: 'text', text: JSON.stringify(found, null, 2) }] }
    },
  )

  // ── haszno_modules_enable ─────────────────────────────────────────────────

  server.registerTool(
    'haszno_modules_enable',
    {
      title: 'Switch a module on',
      description:
        'Switches a Haszno module on for this shop: its menu appears in the Haszno app at once (the owner sees it live). ' +
        'Free modules (webshop, dropshipping_supplier, restaurant) and paid modules during the account trial turn on ' +
        'immediately. A paid module without a trial is NOT switched on: the result has on=false and a checkout link — ' +
        'give the link to the owner; the module turns on after payment. Never say a module is on when on=false. ' +
        'The result includes the module manifest and the next step for editing it. ' +
        'Requires a write-scope shop token of the owner (tulajdonos).',
      annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: false },
      inputSchema: {
        moduleId: z.enum(MODULE_IDS).describe('The module to switch on.'),
      },
    },
    async (args) => {
      const result = await client.modules.enable(args.moduleId)
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }
    },
  )

  // ── haszno_modules_disable ────────────────────────────────────────────────

  server.registerTool(
    'haszno_modules_disable',
    {
      title: 'Switch a module off',
      description:
        'Switches a Haszno module off: its menu leaves the Haszno app. A free module and a trial end at once; a paid, ' +
        'already paid-for module is cancelled and stays until the end of its paid period (on=true in the result). ' +
        'The module data is kept. Requires confirm: true and the owner (tulajdonos) write-scope token.',
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      inputSchema: {
        moduleId: z.enum(MODULE_IDS).describe('The module to switch off.'),
        confirm: z.literal(true).describe('Must be exactly true — only after the owner asked for it.'),
      },
    },
    async (args) => {
      if (args.confirm !== true) {
        return { content: [{ type: 'text', text: 'Confirm required: set confirm: true after the owner asked to switch the module off.' }] }
      }
      const result = await client.modules.disable(args.moduleId)
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }
    },
  )
}
