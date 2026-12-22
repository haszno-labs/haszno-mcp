/**
 * MCP tools — Rendelések (orders).
 *
 * Domain: orders
 * Endpoints:
 *   GET  /api/orders               — list all orders with items (up to 50, newest-first)
 *   POST /api/webhooks/order       — inject a new order into the forwarding pipeline
 *   POST /api/orders/:id/ship      — mark an order as shipped
 *   POST /api/demo/order           — create a random demo order (demo environments only)
 *
 * Money: `totalGross` and `priceGross` are whole forints (HUF), gross (VAT-inclusive).
 * Status transitions: received → forwarded → shipped (or error on forwarding failure).
 */
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { HasznoClient, Order } from '../client/index.js'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Compact order row: omits the event log and items for quick overview. */
function compactOrder(o: Order) {
  return {
    id: o.id,
    externalId: o.externalId,
    customerName: o.customerName,
    address: o.address,
    status: o.status,
    totalGross: o.totalGross,
    supplierOrderId: o.supplierOrderId,
    trackingNumber: o.trackingNumber,
    itemCount: o.items.length,
    createdAt: o.createdAt,
  }
}

/** Returns true when the base URL looks like a demo/staging environment. */
function isDemoEnv(): boolean {
  const url = process.env['HASZNO_API_URL'] ?? process.env['ARFUTAR_API_URL'] ?? 'https://haszno.com'
  return url.includes('demo') || url.includes('staging') || url.includes('localhost')
}

// ---------------------------------------------------------------------------
// Tool registration
// ---------------------------------------------------------------------------

export function registerOrdersTools(server: McpServer, client: HasznoClient): void {
  // ---- haszno_orders_list -------------------------------------------------

  server.registerTool(
    'haszno_orders_list',
    {
      title: 'List orders',
      description:
        'Lists fulfilment pipeline orders, newest-first. Status: received (not yet forwarded), forwarded (sent to supplier), shipped, error (forwarding failed). Money gross HUF.',
      inputSchema: {
        status: z
          .enum(['received', 'forwarded', 'shipped', 'error'])
          .optional()
          .describe('Filter by order status. Omit to return all statuses.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(25)
          .optional()
          .describe('Maximum rows to return (1–50, default 25).'),
      },
      annotations: { readOnlyHint: true },
      _meta: {
        ui: { resourceUri: 'ui://haszno/orders' },
      },
    },
    async ({ status, limit = 25 }) => {
      const all = await client.orders.list()
      const filtered = status ? all.filter((o) => o.status === status) : all
      const page = filtered.slice(0, limit)
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              orders: page.map(compactOrder),
              total: filtered.length,
              showing: page.length,
            }),
          },
        ],
      }
    },
  )

  // ---- haszno_orders_get --------------------------------------------------

  server.registerTool(
    'haszno_orders_get',
    {
      title: 'Get order details',
      description:
        'Returns a single order with full detail: items, event log, supplier order ID, tracking number.',
      inputSchema: {
        id: z.number().int().positive().describe('Haszno order ID (integer).'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => {
      const all = await client.orders.list()
      const order = all.find((o) => o.id === id)
      if (!order) {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({ error: `Order #${id} not found.` }),
            },
          ],
          isError: true,
        }
      }
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(order) }],
      }
    },
  )

  // ---- haszno_orders_ship -------------------------------------------------

  server.registerTool(
    'haszno_orders_ship',
    {
      title: 'Mark order as shipped',
      description:
        'Marks an order as shipped. Idempotent. Only for "forwarded" orders, not "received" or "error". Requires confirm: true.',
      inputSchema: {
        id: z.number().int().positive().describe('ID of the order to mark as shipped.'),
        confirm: z
          .literal(true)
          .describe('Must be true. Prevents accidental execution of this write operation.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async ({ id, confirm: _confirm }) => {
      const updated = await client.orders.ship(id)
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(updated) }],
      }
    },
  )

  // ---- haszno_orders_receive ----------------------------------------------

  server.registerTool(
    'haszno_orders_receive',
    {
      title: 'Receive / inject a new order',
      description:
        'Injects an order into the forwarding pipeline, which then sends it to the supplier automatically (by email if the supplier is set up that way). Each SKU must exist in the catalogue. ' +
        'Use for checkout integration or end-to-end testing. Requires confirm: true.',
      inputSchema: {
        externalId: z
          .string()
          .min(1)
          .max(64)
          .describe(
            "The shop's own order reference (e.g. \"WEB-00123\"). Must be unique within the shop.",
          ),
        customerName: z.string().min(1).max(120).describe('Full name of the end customer.'),
        address: z
          .string()
          .min(1)
          .max(300)
          .describe(
            'Delivery address as a single string (e.g. "9200 Mosonmagyaróvár, Fő u. 1.").',
          ),
        items: z
          .array(
            z.object({
              sku: z.string().min(1).describe('Supplier SKU of the product.'),
              qty: z.number().int().positive().describe('Quantity ordered (positive integer).'),
            }),
          )
          .min(1)
          .describe('Order line items. At least one item required.'),
        confirm: z
          .literal(true)
          .describe('Must be true. Prevents accidental execution of this write operation.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async ({ externalId, customerName, address, items, confirm: _confirm }) => {
      const result = await client.orders.receiveOrder({ externalId, customerName, address, items })
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result) }],
      }
    },
  )

  // ---- haszno_orders_create_demo ------------------------------------------

  server.registerTool(
    'haszno_orders_create_demo',
    {
      title: 'Create demo order (demo environment only)',
      description:
        'Creates a random demo order. Only works in demo/staging environments (HASZNO_API_URL must contain "demo", "staging", or "localhost"). Requires confirm: true.',
      inputSchema: {
        confirm: z
          .literal(true)
          .describe('Must be true. Prevents accidental execution of this write operation.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ confirm: _confirm }) => {
      if (!isDemoEnv()) {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify({
                error:
                  'haszno_orders_create_demo is only allowed in demo/staging environments. ' +
                  'Set HASZNO_API_URL to a demo or localhost URL to use this tool.',
              }),
            },
          ],
          isError: true,
        }
      }
      const result = await client.orders.createDemo()
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result) }],
      }
    },
  )
}
