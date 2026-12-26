/**
 * MCP tools — Hirdetési piactér (shop / marketplace).
 *
 * All endpoints use the /api/v1 prefix (which the server normalises to /api).
 * Auth is passed through opts (Bearer haszno_ token or legacy key/Basic).
 *
 * Read tools:
 *   haszno_shop_list_categories    — category overview, or one category in full
 *   haszno_shop_search_ads         — search public ads
 *   haszno_shop_get_ad             — single ad detail (includes reserved flag)
 *   haszno_shop_price_hint         — suggested price range for a category
 *   haszno_shop_list_my_ads        — my own ads (authenticated)
 *   haszno_shop_list_inquiries     — inquiries on my ads (authenticated)
 *   haszno_shop_list_favorites     — my saved favorites (authenticated)
 *   haszno_shop_list_reservations  — reservations as buyer or seller
 *
 * Write tools:
 *   haszno_shop_upload_image          — upload image file/base64, get id + URL back
 *   haszno_shop_suggest_from_photos   — AI pre-fill from uploaded image IDs
 *   haszno_shop_create_ad             — post a new ad (validates required category attrs)
 *   haszno_shop_update_ad             — edit an existing ad (fetches current then PUTs)
 *   haszno_shop_set_ad_status         — pause, reactivate, or delete an ad
 *   haszno_shop_mark_sold             — mark an ad as sold
 *   haszno_shop_renew_ad              — renew / bump an ad
 *   haszno_shop_send_inquiry          — send a question to the seller
 *   haszno_shop_set_favorite          — save / remove a favorite
 *   haszno_shop_reserve_ad            — place a reservation on an ad
 *   haszno_shop_respond_reservation   — accept or decline (seller)
 *   haszno_shop_cancel_reservation    — cancel own reservation (buyer)
 *   haszno_shop_complete_reservation  — mark a reservation fulfilled (seller)
 *
 * Negotiation & messaging tools (new — v0.3.0):
 *   haszno_shop_counter_offer         — seller sends a counter-offer price (fuggoben only)
 *   haszno_shop_accept_counter        — buyer accepts the seller's counter-offer
 *   haszno_shop_list_messages         — list the message thread on a reservation
 *   haszno_shop_send_message          — send a free-text message on a reservation
 *   haszno_shop_review                — leave a 1–5 star review (teljesitve only, confirm: true)
 *   haszno_shop_reply_inquiry         — seller replies to a buyer inquiry
 *
 * Existing-but-previously-unexposed tools (v0.3.0):
 *   haszno_shop_list_saved_searches   — list saved searches with alert settings
 *   haszno_shop_save_search           — save a search filter set with optional e-mail alerts
 *   haszno_shop_delete_saved_search   — delete a saved search
 *   haszno_shop_watch_price           — subscribe / unsubscribe to price-drop alerts for an ad
 *   haszno_shop_import_from_url       — extract ad data from an external URL (never posts)
 *   haszno_shop_get_draft             — get the server-side ad creation draft
 *   haszno_shop_save_draft            — save / update the ad creation draft
 *   haszno_shop_clear_draft           — discard the ad creation draft
 *   haszno_shop_remove_background     — AI background removal on an uploaded image
 */
import * as fs from 'node:fs'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { get, post, put, del, sendBinary, type HttpOptions } from '../client/http.js'
import { HasznoApiError } from '../client/error.js'
import { registerJobTools } from './jobs.js'

// ── Shared helpers ─────────────────────────────────────────────────────────────

function json(value: unknown): { content: Array<{ type: 'text'; text: string }> } {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }] }
}

function mkErr(message: string): { content: Array<{ type: 'text'; text: string }>; isError: true } {
  return { content: [{ type: 'text' as const, text: message }], isError: true }
}

/** Map HasznoApiError to a helpful message based on status code. */
function mapApiError(e: unknown, context: string): { content: Array<{ type: 'text'; text: string }>; isError: true } {
  if (e instanceof HasznoApiError) {
    const extra =
      e.status === 400 ? ' (érvénytelen kérés — ellenőrizd a kötelező mezőket)' :
      e.status === 401 ? ' (hitelesítés szükséges — ellenőrizd a tokenedet)' :
      e.status === 403 ? ' (nincs jogosultságod ehhez a művelethez)' :
      e.status === 404 ? ' (nem található)' :
      e.status === 409 ? ' (ütközés — olvass rá a hibaüzenetre)' :
      e.status === 422 ? ' (feldolgozási hiba)' :
      e.status === 429 ? ' (túl sok kérés — próbáld újra később)' : ''
    return mkErr(`${context}: [${e.status}] ${e.message}${extra}`)
  }
  return mkErr(`${context}: ${String(e)}`)
}

// ─── Category attribute validation ───────────────────────────────────────────

interface AttrDef {
  key: string
  label: string
  required?: boolean
  type?: string
  options?: Array<{ value: string; label: string }>
  optionsFrom?: string
}

interface TaxonomyCategory {
  key: string
  label: string
  subcategories: Array<{ key: string; label: string; attrs: string[] }>
  attrs: AttrDef[]
}

interface Taxonomy {
  categories: TaxonomyCategory[]
  conditions: Array<{ value: string; label: string }>
  counties: string[]
  carMakes?: Array<{ make: string; models: string[] }>
}

/** The whole taxonomy is about 25 000 tokens, so an agent gets an overview first and one category on request. */
function categoryAnswer(taxonomy: Taxonomy, category?: string, make?: string) {
  const { categories, conditions, counties, carMakes = [] } = taxonomy
  const models = make === undefined ? undefined : carMakes.find((m) => m.make.toLowerCase() === make.trim().toLowerCase())
  if (make !== undefined && !models) {
    return mkErr(`Ismeretlen autómárka: "${make}". A márkák listája: haszno_shop_list_categories { "category": "auto" }.`)
  }
  if (category === undefined) {
    if (models) return json({ carModels: models })
    return json({
      categories: categories.map((c) => ({
        key: c.key,
        label: c.label,
        subcategories: (c.subcategories ?? []).map((s) => ({ key: s.key, label: s.label })),
        requiredAttrs: (c.attrs ?? []).filter((a) => a.required).map((a) => a.key),
      })),
      conditions,
      counties,
    })
  }
  const found = categories.find((c) => c.key === category)
  if (!found) return mkErr(`Ismeretlen kategória: "${category}". Lehetséges: ${categories.map((c) => c.key).join(', ')}.`)
  return json({
    category: found,
    conditions,
    ...(found.attrs?.some((a) => a.optionsFrom === 'carMakes') && { carMakes: carMakes.map((m) => m.make) }),
    ...(models && { carModels: models }),
  })
}

/**
 * Fetches the taxonomy and validates that all required attributes for `categoryKey`
 * are present in `suppliedAttrs`.
 * Returns null on success, or an error string listing what is missing.
 * Skips validation (returns null) if the taxonomy fetch itself fails.
 */
async function validateCategoryAttributes(
  categoryKey: string,
  suppliedAttrs: Record<string, unknown>,
  opts: HttpOptions,
): Promise<string | null> {
  let taxonomy: Taxonomy
  try {
    taxonomy = await get<Taxonomy>('/api/v1/shop/taxonomy', opts)
  } catch {
    // Taxonomy fetch failed — skip validation, let the server decide
    return null
  }

  if (!taxonomy || !Array.isArray(taxonomy.categories)) return null

  const cat = taxonomy.categories.find((c) => c.key === categoryKey)
  if (!cat || !Array.isArray(cat.attrs)) return null

  const missing = cat.attrs
    .filter((a) => a.required && !(a.key in suppliedAttrs))
    .map((a) => a.key)

  if (missing.length === 0) return null

  return (
    `Hiányzó kötelező kategória-attribútumok a "${cat.label}" kategóriához: ` +
    missing.join(', ') +
    '. Töltsd ki ezeket az attrs mezőbe, majd próbáld újra.'
  )
}

// ── Tool registration ─────────────────────────────────────────────────────────

const CONDITIONS = ['uj', 'ujszeru', 'felujitott', 'hasznalt', 'kozepes', 'serult'] as const

const DEFECTS_AND_PAPERS = ['defects', 'hasOriginalPackaging', 'hasInvoice', 'hasWarranty'] as const

const papers = {
  hasOriginalPackaging: z.boolean().optional().describe('Has its original packaging'),
  hasInvoice: z.boolean().optional().describe('Has an invoice'),
  hasWarranty: z.boolean().optional().describe('Is under warranty'),
}

export function registerShopTools(
  server: McpServer,
  opts: HttpOptions,
  flags: { remote?: boolean } = {},
): void {
  // In remote mode: disable env-var fallbacks so credentials come only from opts,
  // and suppress any tool feature that touches the local filesystem.
  if (flags.remote) {
    opts = { ...opts, noEnvFallback: true }
  }

  // ─── haszno_shop_list_categories ──────────────────────────────────────────

  server.registerTool(
    'haszno_shop_list_categories',
    {
      title: 'List shop categories (taxonomy)',
      description:
        'Without arguments: every category and subcategory (key, label), the keys of the required attributes, conditions and counties. ' +
        'With category: that one category in full, with the type, options and limits of each attribute. ' +
        'Before haszno_shop_create_ad find the category.key, then call again with category for its attrs.',
      inputSchema: {
        category: z.string().optional().describe('Category key (e.g. "auto"): returns only this category, with full attribute definitions'),
        make: z.string().optional().describe('Car make (e.g. "Opel"): returns its models (alone, or added to the category), the values of the "modell" attribute'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => {
      try {
        const taxonomy = await get<Taxonomy>('/api/v1/shop/taxonomy', opts)
        return categoryAnswer(taxonomy, args.category, args.make)
      } catch (e) {
        return mapApiError(e, 'list_categories')
      }
    },
  )

  // ─── haszno_shop_search_ads ────────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_search_ads',
    {
      title: 'Search public ads',
      description:
        'Searches the Haszno marketplace for second-hand ads. ' +
        'Returns paginated ads with id, title, priceGross (HUF), status, images, reserved flag. ' +
        'Filter by cat (category key from haszno_shop_list_categories), q, price range min/max (HUF). ' +
        'Sort: "uj" (newest, default), "ar_nov" (price asc), "ar_csokk" (price desc).',
      inputSchema: {
        q: z.string().optional().describe('Full-text search query'),
        cat: z.string().optional().describe('Filter by category key (e.g. "auto", "elektronika")'),
        sub: z.string().optional().describe('Filter by subcategory key (e.g. "szemelyauto")'),
        min: z.number().int().min(0).optional().describe('Minimum price in HUF gross'),
        max: z.number().int().min(0).optional().describe('Maximum price in HUF gross'),
        county: z.string().optional().describe('Filter by county name (from taxonomy counties list)'),
        city: z.string().optional().describe('Filter by city name'),
        cond: z.enum(CONDITIONS).optional().describe('Product condition filter'),
        sort: z.enum(['uj', 'ar_nov', 'ar_csokk']).optional().describe('"uj" (newest), "ar_nov" (price asc), "ar_csokk" (price desc)'),
        page: z.number().int().min(1).optional().describe('Page number (default 1, page size 24)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => {
      try {
        const qs = new URLSearchParams()
        if (args.q) qs.set('q', args.q)
        if (args.cat) qs.set('cat', args.cat)
        if (args.sub) qs.set('sub', args.sub)
        if (args.min != null) qs.set('min', String(args.min))
        if (args.max != null) qs.set('max', String(args.max))
        if (args.county) qs.set('county', args.county)
        if (args.city) qs.set('city', args.city)
        if (args.cond) qs.set('cond', args.cond)
        if (args.sort) qs.set('sort', args.sort)
        if (args.page != null) qs.set('page', String(args.page))
        const suffix = qs.toString() ? `?${qs}` : ''
        const result = await get(`/api/v1/shop/ads${suffix}`, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'search_ads')
      }
    },
  )

  // ─── haszno_shop_get_ad ────────────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_get_ad',
    {
      title: 'Get a single ad',
      description:
        'Fetches full detail of a Haszno marketplace ad by its ID, including images, attrs, seller info, and reserved flag.',
      inputSchema: {
        id: z.number().int().min(1).describe('Ad ID'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => {
      try {
        const result = await get(`/api/v1/shop/ads/${args.id}`, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'get_ad')
      }
    },
  )

  // ─── haszno_shop_price_hint ────────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_price_hint',
    {
      title: 'Get a suggested price hint',
      description:
        'Returns p25–p75 price range for a category (needs ≥5 active sellers). Returns null when insufficient data. ' +
        'Use before haszno_shop_create_ad to set a realistic priceGross.',
      inputSchema: {
        cat: z.string().describe('Category key (e.g. "auto", "elektronika") from haszno_shop_list_categories'),
        sub: z.string().optional().describe('Subcategory key to narrow the hint'),
        q: z.string().optional().describe('Item description or keywords (accepted but ignored by the server)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => {
      try {
        const qs = new URLSearchParams()
        qs.set('cat', args.cat)
        if (args.sub) qs.set('sub', args.sub)
        if (args.q) qs.set('q', args.q)
        const result = await get(`/api/v1/shop/assist/price-hint?${qs}`, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'price_hint')
      }
    },
  )

  // ─── haszno_shop_list_my_ads ───────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_list_my_ads',
    {
      title: "List my own ads",
      description:
        "Returns the authenticated user's own marketplace ads (all non-deleted). " +
        'Status values: "aktiv" (live), "szunetel" (paused), "eladva" (sold). Requires auth.',
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      try {
        const result = await get('/api/v1/shop/my/ads', opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'list_my_ads')
      }
    },
  )

  // ─── haszno_shop_list_inquiries ────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_list_inquiries',
    {
      title: 'List inquiries on my ads',
      description:
        'Returns buyer messages/questions on your ads. Filter by adId. Requires auth.',
      inputSchema: {
        adId: z.number().int().min(1).optional().describe('Filter by a specific ad ID'),
        limit: z.number().int().min(1).max(200).optional().describe('Page size (default 50, max 200)'),
        offset: z.number().int().min(0).optional().describe('Skip this many items (default 0)'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => {
      try {
        const qs = new URLSearchParams()
        if (args.adId != null) qs.set('adId', String(args.adId))
        if (args.limit != null) qs.set('limit', String(args.limit))
        if (args.offset != null) qs.set('offset', String(args.offset))
        const suffix = qs.toString() ? `?${qs}` : ''
        const result = await get(`/api/v1/shop/my/inquiries${suffix}`, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'list_inquiries')
      }
    },
  )

  // ─── haszno_shop_list_favorites ────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_list_favorites',
    {
      title: 'List my saved favorites',
      description:
        'Returns the authenticated user\'s saved favorites. Requires auth.',
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      try {
        const result = await get('/api/v1/shop/my/favorites', opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'list_favorites')
      }
    },
  )

  // ─── haszno_shop_list_reservations ────────────────────────────────────────

  server.registerTool(
    'haszno_shop_list_reservations',
    {
      title: 'List my reservations',
      description:
        'Returns the newest 200 reservations of the authenticated user. ' +
        'role="buyer" (default): reservations YOU placed; role="seller": reservations on YOUR ads. ' +
        'Status: "fuggoben" (pending), "elfogadva" (accepted), "elutasitva" (declined), ' +
        '"visszavonva" (cancelled), "teljesitve" (completed), "lejart" (expired). ' +
        'Contact fields visible only when "elfogadva" or "teljesitve". Prices: offerPriceGross (buyer), counterPriceGross (seller, null when none), agreedPriceGross (fixed at acceptance). ' +
        'After "teljesitve" both parties can review with haszno_shop_review. ' +
        'Reserving is not paying — payment happens directly between parties.',
      inputSchema: {
        role: z.enum(['buyer', 'seller']).optional().describe('Whose perspective: "buyer" (default) or "seller"'),
        status: z.enum(['fuggoben', 'elfogadva', 'elutasitva', 'visszavonva', 'teljesitve', 'lejart']).optional().describe('Only reservations with this status'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => {
      try {
        const qs = new URLSearchParams()
        if (args.role) qs.set('role', args.role)
        if (args.status) qs.set('status', args.status)
        const suffix = qs.toString() ? `?${qs}` : ''
        const result = await get<{ items?: Array<{ status?: string }> }>(`/api/v1/shop/my/reservations${suffix}`, opts)
        // The API answers with the newest 200 of every status.
        return json(args.status && Array.isArray(result?.items)
          ? { ...result, items: result.items.filter((item) => item.status === args.status) }
          : result)
      } catch (e) {
        return mapApiError(e, 'list_reservations')
      }
    },
  )

  // ─── haszno_shop_upload_image ──────────────────────────────────────────────

  // Shared constants and helpers used by both local and remote registrations.
  const ALLOWED_EXTS_UPLOAD = new Set(['jpg', 'jpeg', 'png', 'webp'])
  const ALLOWED_MIMES_UPLOAD = new Set(['image/jpeg', 'image/png', 'image/webp'])
  const MAX_SIZE_BYTES_UPLOAD = 700 * 1024 // 700 KB — matches the server limit

  function detectMimeFromBytes(buf: Buffer): string | null {
    if (buf.length < 4) return null
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png'
    // WebP: bytes 0-3 = 'RIFF', bytes 8-11 = 'WEBP'
    if (
      buf.length >= 12 &&
      buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
      buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
    ) {
      return 'image/webp'
    }
    return null
  }

  async function uploadBase64(base64: string, mimeType: string): Promise<ReturnType<typeof json | typeof mkErr>> {
    if (!ALLOWED_MIMES_UPLOAD.has(mimeType)) {
      return mkErr(`Nem támogatott MIME típus: ${mimeType}. Csak image/jpeg, image/png és image/webp elfogadott.`)
    }
    let buffer: Buffer
    try {
      buffer = Buffer.from(base64, 'base64')
    } catch (e) {
      return mkErr(`Érvénytelen base64 adat: ${String(e)}`)
    }
    if (buffer.length > MAX_SIZE_BYTES_UPLOAD) {
      return mkErr(`A kép mérete (${(buffer.length / 1024).toFixed(0)} KB) meghaladja a 700 KB-os határt.`)
    }
    const mime = detectMimeFromBytes(buffer)
    if (!mime) {
      return mkErr('A base64 adat nem felismerhető képformátum (JPEG, PNG vagy WebP szükséges).')
    }
    if (mime !== mimeType) {
      return mkErr(`A kép valódi formátuma (${mime}) nem egyezik a megadott mimeType értékkel (${mimeType}).`)
    }
    try {
      const result = await sendBinary<{ id: number; url: string }>('POST', '/api/v1/shop/images', buffer, mime, {}, opts)
      return json(result)
    } catch (e) {
      return mapApiError(e, 'upload_image')
    }
  }

  if (flags.remote) {
    // Remote/hosted mode: filePath is completely absent from the tool schema.
    // The server cannot read files from the CLIENT's local filesystem — only
    // base64-encoded image data sent in the tool call is accepted.
    // This prevents the hosted MCP endpoint from ever reading the SERVER's filesystem.
    server.registerTool(
      'haszno_shop_upload_image',
      {
        title: 'Upload an ad image (remote mode — base64 only)',
        description:
          'Uploads an image for a Haszno marketplace ad (remote mode: base64 only; filePath is not available, because the server cannot read the client\'s files). ' +
          'Returns { id, url }. Use url in haszno_shop_create_ad images[], id in haszno_shop_suggest_from_photos imageIds[]. ' +
          'Supported: image/jpeg, image/png, image/webp. Max 700 KB.',
        inputSchema: {
          base64: z.string().describe(
            'Base64-encoded image data (without the data: URI prefix).',
          ),
          mimeType: z.string().describe(
            'MIME type: image/jpeg, image/png, or image/webp.',
          ),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      },
      async (args) => {
        return uploadBase64(args.base64 as string, args.mimeType as string)
      },
    )
  } else {
    // Local/stdio mode: original behaviour — filePath OR base64+mimeType.
    server.registerTool(
      'haszno_shop_upload_image',
      {
        title: 'Upload an ad image',
        description:
          'Uploads an image for a Haszno marketplace ad. ' +
          'Provide filePath (absolute path) OR base64+mimeType. ' +
          'Returns { id, url }. Use url in haszno_shop_create_ad images[], id in haszno_shop_suggest_from_photos imageIds[]. ' +
          'Supported: image/jpeg, image/png, image/webp. Max 700 KB.',
        inputSchema: {
          filePath: z.string().optional().describe(
            'Absolute path to a local image file (e.g. /home/user/photo.jpg). Provide this OR base64/mimeType.',
          ),
          base64: z.string().optional().describe(
            'Base64-encoded image data (without the data: URI prefix). Provide together with mimeType.',
          ),
          mimeType: z.string().optional().describe(
            'MIME type for base64 input: image/jpeg, image/png, or image/webp.',
          ),
        },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      },
      async (args) => {
        if (!args.filePath && !args.base64) {
          return mkErr('Adj meg vagy filePath-t (abszolút fájlútvonal) vagy base64 + mimeType párt.')
        }
        if (args.base64 && !args.mimeType) {
          return mkErr('base64 megadásakor mimeType is szükséges (pl. image/jpeg).')
        }

        let buffer: Buffer
        let detectedMime: string

        if (args.filePath) {
          // Extension whitelist — reject anything not in the allowed set early.
          const ext = (args.filePath as string).split('.').pop()?.toLowerCase() ?? ''
          if (!ALLOWED_EXTS_UPLOAD.has(ext)) {
            return mkErr(`Csak JPEG, PNG és WebP fájlok tölthetők fel (kapott kiterjesztés: .${ext || 'ismeretlen'}).`)
          }

          try {
            buffer = fs.readFileSync(args.filePath as string)
          } catch (e) {
            return mkErr(`Nem sikerült beolvasni a fájlt: ${String(e)}`)
          }

          if (buffer.length > MAX_SIZE_BYTES_UPLOAD) {
            return mkErr(`A fájl mérete (${(buffer.length / 1024).toFixed(0)} KB) meghaladja a 700 KB-os határt.`)
          }

          const mime = detectMimeFromBytes(buffer)
          if (!mime) {
            return mkErr('A fájl nem felismerhető képformátum (JPEG, PNG vagy WebP szükséges).')
          }
          const extMime: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
          if (mime !== extMime[ext]) {
            return mkErr(`A fájl tartalma (${mime}) nem egyezik a kiterjesztéssel (.${ext}).`)
          }
          detectedMime = mime
        } else {
          return uploadBase64(args.base64 as string, args.mimeType as string)
        }

        try {
          const result = await sendBinary<{ id: number; url: string }>(
            'POST',
            '/api/v1/shop/images',
            buffer,
            detectedMime,
            {},
            opts,
          )
          return json(result)
        } catch (e) {
          return mapApiError(e, 'upload_image')
        }
      },
    )
  }

  // ─── haszno_shop_suggest_from_photos ──────────────────────────────────────

  server.registerTool(
    'haszno_shop_suggest_from_photos',
    {
      title: 'AI pre-fill ad from uploaded photos',
      description:
        'AI-generates a suggested ad title, description, category, condition, and attrs from uploaded image IDs. ' +
        'Upload images first with haszno_shop_upload_image (get "id"), then pass 1–3 IDs here. ' +
        'Review the result before calling haszno_shop_create_ad. Returns 503 if AI is disabled.',
      inputSchema: {
        imageIds: z.array(z.number().int().min(1)).min(1).max(3).describe(
          'Numeric image IDs from haszno_shop_upload_image (1–3 IDs)',
        ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => {
      try {
        const result = await post('/api/v1/shop/assist/from-photos', { imageIds: args.imageIds }, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'suggest_from_photos')
      }
    },
  )

  // ─── haszno_shop_create_ad ─────────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_create_ad',
    {
      title: 'Post a new marketplace ad',
      description:
        'Posts a new Haszno marketplace ad. REAL action — immediately public. ' +
        'Only call when the user has confirmed. The shop is completely free. ' +
        'Before calling: (1) haszno_shop_list_categories for category key, required attrs, county names; ' +
        '(2) haszno_shop_upload_image for each photo (collect url values); ' +
        '(3) haszno_shop_price_hint for a price suggestion. ' +
        'Validates required category attributes before sending.',
      inputSchema: {
        category: z.string().describe('Category key (e.g. "auto") from haszno_shop_list_categories'),
        subcategory: z.string().optional().nullable().describe('Subcategory key (optional, e.g. "szemelya" for "auto")'),
        title: z.string().min(5).max(120).describe('Ad title (5–120 characters)'),
        description: z.string().max(5000).describe('Ad description (max 5000 chars)'),
        priceGross: z.number().int().min(1).max(2_000_000_000).nullable().describe('Asking price in HUF gross, or null for "price on request"'),
        negotiable: z.boolean().describe('Whether the price is negotiable'),
        condition: z.enum(CONDITIONS).describe(
          'Product condition: "uj" (new), "ujszeru" (like new), "hasznalt" (used), "serult" (damaged); ' +
          'only for real estate: "felujitott" (renovated), "kozepes" (average)',
        ),
        defects: z.string().min(10).max(2000).optional().nullable().describe(
          'Description of defects or damage (minimum 10 characters). ' +
          'REQUIRED when condition is "hasznalt" (used) or "serult" (damaged) — ' +
          'the API will return HTTP 422 if this field is missing for those conditions.',
        ),
        ...papers,
        county: z.string().describe('Hungarian county name from haszno_shop_list_categories counties list'),
        city: z.string().min(1).max(80).describe('City name'),
        images: z.array(z.string()).max(10).optional().describe(
          'Image URLs from haszno_shop_upload_image (format: /api/shop/images/<id>, max 10)',
        ),
        attrs: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional().describe(
          'Category-specific attributes (e.g. { "allapot": "hasznalt", "marka": "Samsung" }). ' +
          'Required attributes depend on the category — call haszno_shop_list_categories with this category to see their types and options.',
        ),
        contactName: z.string().min(1).max(80).describe('Seller contact name'),
        contactPhone: z.string().optional().nullable().describe('Contact phone number (optional)'),
        contactEmail: z.string().email().describe('Seller contact e-mail address'),
        showPhone: z.boolean().describe('Whether to display the phone number publicly'),
        resellable: z.boolean().describe('Allow partner shops to list this ad in their own webshops'),
        partnerCommissionPct: z.number().min(0).max(30).describe('Commission % to offer partner shops (0–30)'),
        confirm: z.literal(true).describe(
          'Must be exactly true. This posts a real, public ad — only set this after the user confirms.',
        ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => {
      // Validate category attributes before sending
      const attrs = (args.attrs ?? {}) as Record<string, unknown>
      const validationError = await validateCategoryAttributes(args.category, attrs, opts)
      if (validationError) {
        return mkErr(validationError)
      }

      const body: Record<string, unknown> = {
        category: args.category,
        subcategory: args.subcategory ?? null,
        title: args.title,
        description: args.description,
        priceGross: args.priceGross,
        negotiable: args.negotiable,
        condition: args.condition,
        county: args.county,
        city: args.city,
        images: args.images ?? [],
        attrs: args.attrs ?? {},
        contactName: args.contactName,
        contactPhone: args.contactPhone ?? null,
        contactEmail: args.contactEmail,
        showPhone: args.showPhone,
        resellable: args.resellable,
        partnerCommissionPct: args.partnerCommissionPct,
      }
      for (const key of DEFECTS_AND_PAPERS) if (args[key] != null) body[key] = args[key]

      try {
        const result = await post('/api/v1/shop/ads', body, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'create_ad')
      }
    },
  )

  // ─── haszno_shop_update_ad ─────────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_update_ad',
    {
      title: 'Update an existing ad',
      description:
        'Updates a Haszno marketplace ad. Fetches current values, merges your changes, sends full body. ' +
        'Only pass fields you want to change. The ad must belong to the authenticated user.',
      inputSchema: {
        id: z.number().int().min(1).describe('Ad ID to update'),
        category: z.string().optional().describe('Category key'),
        subcategory: z.string().optional().nullable(),
        title: z.string().min(5).max(120).optional(),
        description: z.string().max(5000).optional(),
        priceGross: z.number().int().min(1).max(2_000_000_000).nullable().optional().describe('New asking price in HUF gross, or null for "price on request"'),
        negotiable: z.boolean().optional(),
        condition: z.enum(CONDITIONS).optional(),
        defects: z.string().min(10).max(2000).nullable().optional().describe('Defects or damage (at least 10 characters); required for "hasznalt" and "serult". null removes the text, for the other conditions.'),
        ...papers,
        county: z.string().optional(),
        city: z.string().min(1).max(80).optional(),
        images: z.array(z.string()).max(10).optional().describe('Image URLs (/api/shop/images/<id> format)'),
        attrs: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
        contactName: z.string().min(1).max(80).optional(),
        contactPhone: z.string().optional().nullable(),
        contactEmail: z.string().email().optional(),
        showPhone: z.boolean().optional(),
        resellable: z.boolean().optional(),
        partnerCommissionPct: z.number().min(0).max(30).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (args) => {
      const { id, ...updates } = args

      // Fetch current ad to build the full PUT body
      let current: Record<string, unknown>
      try {
        current = await get<Record<string, unknown>>(`/api/v1/shop/my/ads/${id}`, opts)
      } catch (e) {
        return mapApiError(e, `update_ad (fetch current state for id=${id})`)
      }

      // Merge caller-supplied fields over current values
      const body: Record<string, unknown> = {
        category: updates.category ?? current['category'],
        subcategory: 'subcategory' in updates ? updates.subcategory : current['subcategory'],
        title: updates.title ?? current['title'],
        description: updates.description ?? current['description'],
        priceGross: 'priceGross' in updates ? updates.priceGross : current['priceGross'],
        negotiable: updates.negotiable ?? current['negotiable'],
        condition: updates.condition ?? current['condition'],
        county: updates.county ?? current['county'],
        city: updates.city ?? current['city'],
        images: updates.images ?? current['images'],
        attrs: updates.attrs ?? current['attrs'],
        contactName: updates.contactName ?? current['contactName'],
        contactPhone: 'contactPhone' in updates ? updates.contactPhone : current['contactPhone'],
        contactEmail: updates.contactEmail ?? current['contactEmail'],
        showPhone: updates.showPhone ?? current['showPhone'],
        resellable: updates.resellable ?? current['resellable'],
        partnerCommissionPct: updates.partnerCommissionPct ?? current['partnerCommissionPct'],
      }
      // The API clears these when they are missing, and refuses a used item without defects.
      for (const key of DEFECTS_AND_PAPERS) body[key] = updates[key] !== undefined ? updates[key] : (current[key] ?? null)

      try {
        const result = await put(`/api/v1/shop/ads/${id}`, body, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'update_ad')
      }
    },
  )

  // ─── haszno_shop_set_ad_status ─────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_set_ad_status',
    {
      title: 'Change ad status (pause, reactivate, or delete)',
      description:
        'Changes an ad\'s status. "aktiv": live (resets expiry); "szunetel": hidden; "torolve": soft-delete (irreversible). ' +
        'The ad must belong to the authenticated user.',
      inputSchema: {
        id: z.number().int().min(1).describe('Ad ID'),
        status: z.enum(['aktiv', 'szunetel', 'torolve']).describe(
          '"aktiv" to show, "szunetel" to pause, "torolve" to permanently delete',
        ),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/ads/${args.id}/status`, { status: args.status }, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'set_ad_status')
      }
    },
  )

  // ─── haszno_shop_mark_sold ─────────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_mark_sold',
    {
      title: 'Mark an ad as sold',
      description:
        'Marks an ad as sold ("eladva"). IRREVERSIBLE — cannot be re-activated. ' +
        'Only call when the user confirms. All open reservations become "elutasitva".',
      inputSchema: {
        id: z.number().int().min(1).describe('Ad ID'),
        soldPriceGross: z.number().int().min(1).optional().nullable().describe(
          'Actual sale price in HUF gross (optional, for your records)',
        ),
        confirm: z.literal(true).describe(
          'Must be exactly true. This permanently marks the ad as sold.',
        ),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (args) => {
      try {
        const body: Record<string, unknown> = {}
        if (args.soldPriceGross != null) body['soldPriceGross'] = args.soldPriceGross
        const result = await post(`/api/v1/shop/ads/${args.id}/sold`, body, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'mark_sold')
      }
    },
  )

  // ─── haszno_shop_renew_ad ──────────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_renew_ad',
    {
      title: 'Renew / bump an ad',
      description:
        'Renews an ad: resets its 60-day expiry and bumps it to the top of search results.',
      inputSchema: {
        id: z.number().int().min(1).describe('Ad ID to renew'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/ads/${args.id}/renew`, {}, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'renew_ad')
      }
    },
  )

  // ─── haszno_shop_send_inquiry ──────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_send_inquiry',
    {
      title: 'Send an inquiry to the seller',
      description:
        'Sends a message/question to the seller of an ad. Seller is notified and can respond.',
      inputSchema: {
        adId: z.number().int().min(1).describe('Ad ID to send the inquiry to'),
        name: z.string().min(1).max(80).describe('Your name'),
        email: z.string().email().describe('Your e-mail address'),
        phone: z.string().max(50).optional().nullable().describe('Your phone number (optional)'),
        message: z.string().min(5).max(2000).describe('Your message or question for the seller (min 5 characters)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (args) => {
      try {
        const body: Record<string, unknown> = {
          name: args.name,
          email: args.email,
          message: args.message,
        }
        if (args.phone != null) body['phone'] = args.phone
        const result = await post(`/api/v1/shop/ads/${args.adId}/inquiries`, body, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'send_inquiry')
      }
    },
  )

  // ─── haszno_shop_set_favorite ──────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_set_favorite',
    {
      title: 'Save or remove a favorite',
      description:
        'Saves (save=true) or removes (save=false) an ad from your favorites list.',
      inputSchema: {
        adId: z.number().int().min(1).describe('Ad ID'),
        save: z.boolean().describe('true to save as favorite, false to remove'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) => {
      try {
        let result: unknown
        if (args.save) {
          result = await put(`/api/v1/shop/ads/${args.adId}/favorite`, {}, opts)
        } else {
          result = await del(`/api/v1/shop/ads/${args.adId}/favorite`, opts)
        }
        return json(result)
      } catch (e) {
        return mapApiError(e, 'set_favorite')
      }
    },
  )

  // ─── haszno_shop_reserve_ad ────────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_reserve_ad',
    {
      title: 'Place a reservation on an ad',
      description:
        'Places a reservation on a Haszno marketplace ad. REAL action — visible to the seller immediately. ' +
        'Only call when user has confirmed. Reserving is NOT paying — payment happens directly between parties. ' +
        'Returns 409 if you already have an open reservation for this ad.',
      inputSchema: {
        adId: z.number().int().min(1).describe('Ad ID to reserve'),
        message: z.string().max(1000).optional().describe('Optional message to the seller (max 1000 chars)'),
        offerPriceGross: z.number().int().min(1).optional().describe(
          'Counter-offer price in HUF gross (optional — omit to accept the listed price)',
        ),
        phone: z.string().max(50).optional().describe(
          'Your phone number (optional; revealed to the seller only if they accept)',
        ),
        confirm: z.literal(true).describe(
          'Must be exactly true. This sends a real reservation request to the seller.',
        ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => {
      const body: Record<string, unknown> = {}
      if (args.message) body['message'] = args.message
      if (args.offerPriceGross != null) body['offerPriceGross'] = args.offerPriceGross
      if (args.phone) body['phone'] = args.phone

      try {
        const result = await post(`/api/v1/shop/ads/${args.adId}/reservations`, body, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'reserve_ad')
      }
    },
  )

  // ─── haszno_shop_respond_reservation ──────────────────────────────────────

  server.registerTool(
    'haszno_shop_respond_reservation',
    {
      title: 'Accept or decline a reservation (seller)',
      description:
        'Accepts or declines a pending reservation on your ad (seller). ' +
        '"accept": status → "elfogadva", buyer contact details become visible. ' +
        '"decline": status → "elutasitva", ad remains active. ' +
        'Accepting does NOT create a payment. Use haszno_shop_counter_offer to negotiate first.',
      inputSchema: {
        id: z.number().int().min(1).describe('Reservation ID'),
        action: z.enum(['accept', 'decline']).describe('"accept" or "decline"'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (args) => {
      try {
        const path = `/api/v1/shop/my/reservations/${args.id}/${args.action}`
        const result = await post(path, {}, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, `respond_reservation(${args.action})`)
      }
    },
  )

  // ─── haszno_shop_cancel_reservation ───────────────────────────────────────

  server.registerTool(
    'haszno_shop_cancel_reservation',
    {
      title: 'Cancel your reservation (buyer)',
      description:
        'Cancels your reservation as buyer (status → "visszavonva"). ' +
        'Only "fuggoben" or "elfogadva" reservations can be cancelled.',
      inputSchema: {
        id: z.number().int().min(1).describe('Reservation ID to cancel'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/reservations/${args.id}/cancel`, {}, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'cancel_reservation')
      }
    },
  )

  // ─── haszno_shop_complete_reservation ─────────────────────────────────────

  server.registerTool(
    'haszno_shop_complete_reservation',
    {
      title: 'Complete a reservation (seller)',
      description:
        'Marks a reservation as completed ("teljesitve"). REAL, IRREVERSIBLE — only call when user confirms. ' +
        'Side effects: ad → "eladva" (removed from search), all other open reservations declined. ' +
        'Payment happens directly between parties. After completion both sides can review with haszno_shop_review.',
      inputSchema: {
        id: z.number().int().min(1).describe('Reservation ID'),
        soldPriceGross: z.number().int().min(1).optional().nullable().describe(
          'Actual sale price in HUF gross (optional, for your records only)',
        ),
        confirm: z.literal(true).describe(
          'Must be exactly true. This irreversibly marks the ad as sold.',
        ),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (args) => {
      const body: Record<string, unknown> = {}
      if (args.soldPriceGross !== undefined) body['soldPriceGross'] = args.soldPriceGross

      try {
        const result = await post(`/api/v1/shop/my/reservations/${args.id}/complete`, body, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'complete_reservation')
      }
    },
  )

  // ─── haszno_shop_counter_offer ─────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_counter_offer',
    {
      title: 'Send a counter-offer on a reservation (seller)',
      description:
        'Seller sends a counter-offer on a "fuggoben" reservation. Buyer is notified by e-mail. ' +
        'Buyer can accept with haszno_shop_accept_counter. Only valid on your own ads.',
      inputSchema: {
        id: z.number().int().min(1).describe('Reservation ID'),
        priceGross: z.number().int().min(1).describe('Counter-offer price in HUF gross (must be a positive integer)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/reservations/${args.id}/counter`, { priceGross: args.priceGross }, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'counter_offer')
      }
    },
  )

  // ─── haszno_shop_accept_counter ────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_accept_counter',
    {
      title: 'Accept the seller\'s counter-offer (buyer)',
      description:
        'Buyer accepts the seller\'s counter-offer on a "fuggoben" reservation. ' +
        'offerPriceGross updates to accepted price, counterPriceGross cleared. ' +
        'Reservation stays "fuggoben" — seller must still formally accept. ' +
        'Returns 409 when no active counter-offer exists. Acceptance does NOT create a payment.',
      inputSchema: {
        id: z.number().int().min(1).describe('Reservation ID'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/reservations/${args.id}/accept-counter`, {}, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'accept_counter')
      }
    },
  )

  // ─── haszno_shop_list_messages ─────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_list_messages',
    {
      title: 'List messages on a reservation',
      description:
        'Returns the message thread for a reservation (buyer and seller only). ' +
        'Messages ordered oldest-first (up to 500). Requires auth.',
      inputSchema: {
        id: z.number().int().min(1).describe('Reservation ID'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (args) => {
      try {
        const result = await get(`/api/v1/shop/my/reservations/${args.id}/messages`, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'list_messages')
      }
    },
  )

  // ─── haszno_shop_send_message ──────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_send_message',
    {
      title: 'Send a message on a reservation',
      description:
        'Sends a free-text message on a reservation thread (buyer or seller). ' +
        'Other party notified by e-mail. Rate-limited to 20/hour. Requires auth.',
      inputSchema: {
        id: z.number().int().min(1).describe('Reservation ID'),
        body: z.string().min(1).max(2000).describe('Message text (1–2000 characters)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/reservations/${args.id}/messages`, { body: args.body }, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'send_message')
      }
    },
  )

  // ─── haszno_shop_review ────────────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_review',
    {
      title: 'Leave a review on a completed reservation',
      description:
        'Leaves a review (1–5 stars + optional comment) on a "teljesitve" reservation. ' +
        'Each party can review once. Returns 409 if already reviewed or not "teljesitve". ' +
        'REAL action — only call when user confirms.',
      inputSchema: {
        id: z.number().int().min(1).describe('Reservation ID (must be "teljesitve" / completed)'),
        rating: z.number().int().min(1).max(5).describe('Rating from 1 (worst) to 5 (best)'),
        comment: z.string().max(1000).optional().describe('Optional review comment (max 1000 characters)'),
        confirm: z.literal(true).describe(
          'Must be exactly true. This submits a real, permanent review.',
        ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => {
      const body: Record<string, unknown> = { rating: args.rating }
      if (args.comment) body['comment'] = args.comment

      try {
        const result = await post(`/api/v1/shop/my/reservations/${args.id}/review`, body, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'review')
      }
    },
  )

  // ─── haszno_shop_reply_inquiry ─────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_reply_inquiry',
    {
      title: 'Reply to an inquiry (seller)',
      description:
        'Seller replies to a buyer inquiry on their ad. Inquirer notified by e-mail. ' +
        'One reply per inquiry. Returns 409 if already replied.',
      inputSchema: {
        id: z.number().int().min(1).describe('Inquiry ID (from haszno_shop_list_inquiries)'),
        message: z.string().min(1).max(2000).describe('Reply message (1–2000 characters)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/inquiries/${args.id}/reply`, { message: args.message }, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'reply_inquiry')
      }
    },
  )

  // ─── haszno_shop_list_saved_searches ──────────────────────────────────────

  server.registerTool(
    'haszno_shop_list_saved_searches',
    {
      title: 'List my saved searches',
      description:
        'Returns the authenticated user\'s saved searches with their filters and alert settings. Requires auth.',
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      try {
        const result = await get('/api/v1/shop/my/saved-searches', opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'list_saved_searches')
      }
    },
  )

  // ─── haszno_shop_save_search ───────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_save_search',
    {
      title: 'Save a search with optional e-mail alerts',
      description:
        'Saves a search filter set with optional e-mail alerts for new matching ads. ' +
        'Max 20 per user (422 when cap reached). alertEnabled defaults to true. Requires auth.',
      inputSchema: {
        name: z.string().min(1).max(80).describe('Human-readable name for this saved search (max 80 chars)'),
        filters: z.object({
          q: z.string().optional().describe('Full-text search query'),
          cat: z.string().optional().describe('Category key'),
          sub: z.string().optional().describe('Subcategory key'),
          min: z.number().int().min(0).optional().describe('Minimum price in HUF gross'),
          max: z.number().int().min(0).optional().describe('Maximum price in HUF gross'),
          county: z.string().optional().describe('County name'),
          cond: z.enum(CONDITIONS).optional().describe('Product condition'),
        }).describe('Search filter criteria (same fields as haszno_shop_search_ads)'),
        alertEnabled: z.boolean().optional().describe('Send e-mail alerts when new matching ads appear (default true)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => {
      try {
        const result = await post('/api/v1/shop/my/saved-searches', {
          name: args.name,
          filters: args.filters,
          alertEnabled: args.alertEnabled,
        }, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'save_search')
      }
    },
  )

  // ─── haszno_shop_delete_saved_search ──────────────────────────────────────

  server.registerTool(
    'haszno_shop_delete_saved_search',
    {
      title: 'Delete a saved search',
      description:
        'Deletes a saved search by id. Idempotent — no-op if not found. Requires auth.',
      inputSchema: {
        id: z.number().int().min(1).describe('Saved search ID (from haszno_shop_list_saved_searches)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async (args) => {
      try {
        const result = await del(`/api/v1/shop/my/saved-searches/${args.id}`, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'delete_saved_search')
      }
    },
  )

  // ─── haszno_shop_watch_price ───────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_watch_price',
    {
      title: 'Subscribe to / unsubscribe from price-drop alerts for an ad',
      description:
        'Subscribes (watch=true) or unsubscribes (watch=false) from price-drop e-mail alerts for an ad. ' +
        'The ad must be "aktiv" to subscribe (400 otherwise). Idempotent. Requires auth.',
      inputSchema: {
        adId: z.number().int().min(1).describe('Ad ID to watch or unwatch'),
        watch: z.boolean().describe('true to subscribe to price-drop alerts, false to unsubscribe'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) => {
      try {
        let result: unknown
        if (args.watch) {
          result = await put(`/api/v1/shop/ads/${args.adId}/watch`, {}, opts)
        } else {
          result = await del(`/api/v1/shop/ads/${args.adId}/watch`, opts)
        }
        return json(result)
      } catch (e) {
        return mapApiError(e, 'watch_price')
      }
    },
  )

  // ─── haszno_shop_import_from_url ──────────────────────────────────────────

  server.registerTool(
    'haszno_shop_import_from_url',
    {
      title: 'Extract ad data from an external URL (draft only — never posts)',
      description:
        'Extracts ad data (title, description, price, images, attrs) from an external listing URL. ' +
        'NEVER posts an ad — call haszno_shop_create_ad separately after review. ' +
        'Facebook URLs rejected (login wall). Rate-limited to 10/hour. Requires auth.',
      inputSchema: {
        url: z.string().url().max(2048).describe('Public URL of the product or classifieds listing page to import from'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => {
      try {
        const result = await post('/api/v1/shop/assist/url-import', { url: args.url }, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'import_from_url')
      }
    },
  )

  // ─── haszno_shop_get_draft ─────────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_get_draft',
    {
      title: 'Get the current ad creation draft',
      description:
        'Returns the current server-side ad creation draft, or null if none. Requires auth.',
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      try {
        const result = await get('/api/v1/shop/my/draft', opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'get_draft')
      }
    },
  )

  // ─── haszno_shop_save_draft ────────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_save_draft',
    {
      title: 'Save or update the ad creation draft',
      description:
        'Saves or replaces the server-side ad creation draft (upsert). ' +
        'Pass any subset of haszno_shop_create_ad fields. Max 64 KB. Requires auth.',
      inputSchema: {
        payload: z.record(z.string(), z.unknown()).describe(
          'Partial ad fields to store in the draft. Any subset of haszno_shop_create_ad fields is accepted ' +
          '(e.g. { title, category, priceGross, description, images, attrs, … }). ' +
          'Image URLs must be in /api/shop/images/<id> format (from haszno_shop_upload_image).',
        ),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) => {
      try {
        const result = await put('/api/v1/shop/my/draft', args.payload, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'save_draft')
      }
    },
  )

  // ─── haszno_shop_clear_draft ───────────────────────────────────────────────

  server.registerTool(
    'haszno_shop_clear_draft',
    {
      title: 'Discard the ad creation draft',
      description:
        'Deletes the current ad creation draft. Idempotent. Requires auth.',
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async () => {
      try {
        const result = await del('/api/v1/shop/my/draft', opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'clear_draft')
      }
    },
  )

  // ─── haszno_shop_set_seller_profile ───────────────────────────────────────

  server.registerTool(
    'haszno_shop_set_seller_profile',
    {
      title: 'Set seller type (one-time setup required before first ad)',
      description:
        'Sets the seller type. MUST be called before posting the first ad — ' +
        'otherwise haszno_shop_create_ad returns 409. ' +
        '"maganszemely" = private individual; "kereskedo" = business (requires companyName, companyAddress and companyRegNumber; taxNumber too before its first ad). Requires auth.',
      inputSchema: {
        sellerType: z.enum(['maganszemely', 'kereskedo']).describe(
          '"maganszemely" = private individual, "kereskedo" = business/trader',
        ),
        companyName: z.string().min(2).max(120).optional().describe(
          'Company name (required when sellerType is "kereskedo")',
        ),
        companyAddress: z.string().min(5).max(200).optional().describe(
          'Company registered address (required when sellerType is "kereskedo")',
        ),
        companyRegNumber: z.string().min(5).max(80).optional().nullable().describe(
          'Company registration number (cégjegyzékszám), or the tax number of a sole trader (required when sellerType is "kereskedo")',
        ),
        taxNumber: z.string().max(80).optional().describe(
          'Tax number, e.g. "12345676-1-42", or a foreign one with its country code. A business cannot post an ad without it.',
        ),
        taxAddress: z.string().min(5).max(200).optional().describe('Registered tax address. Default: companyAddress.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) => {
      if (args.sellerType === 'kereskedo') {
        if (!args.companyName) return mkErr('companyName megadása kötelező kereskedo eladói típushoz.')
        if (!args.companyAddress) return mkErr('companyAddress megadása kötelező kereskedo eladói típushoz.')
        if (!args.companyRegNumber) return mkErr('companyRegNumber megadása kötelező kereskedo eladói típushoz.')
      }
      const body: Record<string, unknown> = { sellerType: args.sellerType }
      if (args.sellerType === 'kereskedo') {
        body['companyName'] = args.companyName
        body['companyAddress'] = args.companyAddress
        body['companyRegNumber'] = args.companyRegNumber
        if (args.taxNumber) body['taxNumber'] = args.taxNumber
        if (args.taxAddress) body['taxAddress'] = args.taxAddress
      }
      try {
        const result = await put('/api/v1/shop/my/seller-profile', body, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'set_seller_profile')
      }
    },
  )

  // ─── haszno_shop_remove_background ────────────────────────────────────────

  server.registerTool(
    'haszno_shop_remove_background',
    {
      title: 'Remove image background (AI)',
      description:
        'AI background removal on an uploaded image. Original is preserved; returns { id, url } of the new image. ' +
        'Rate-limited to 10/hour. Returns 503 if the feature is disabled.',
      inputSchema: {
        imageId: z.number().int().min(1).describe('ID of an already-uploaded image (from haszno_shop_upload_image)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/images/${args.imageId}/remove-bg`, {}, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'remove_background')
      }
    },
  )

  // ══════════════════════════════════════════════════════════════════════════════
  // Partner (reseller webshop) tools
  // All routes under /api/v1/shop/partner/* — require auth.
  // The PUT syndication also requires sellerType = 'kereskedo'; if the shop is a
  // private individual (maganszemely) or has no sellerType set, the server returns
  // 403 with code "seller_type_required". Use haszno_account_whoami to check.
  // ══════════════════════════════════════════════════════════════════════════════

  // ─── haszno_shop_partner_profile_get ──────────────────────────────────────

  server.registerTool(
    'haszno_shop_partner_profile_get',
    {
      title: 'Get partner (reseller) profile',
      description:
        'Returns (and auto-creates) the partner reseller profile: refCode, displayName, feedJsonUrl, feedXmlUrl, embedUrl. ' +
        'Feed URLs are public — no auth required.',
      // The first call creates the profile, so this is not read-only.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async () => {
      try {
        const profile = await get('/api/v1/shop/partner/profile', opts)
        return json(profile)
      } catch (e) {
        return mapApiError(e, 'partner_profile_get')
      }
    },
  )

  // ─── haszno_shop_partner_profile_update ───────────────────────────────────

  server.registerTool(
    'haszno_shop_partner_profile_update',
    {
      title: 'Update partner display name',
      description:
        'Updates the partner profile display name (2–60 chars). ' +
        'Call haszno_shop_partner_profile_get first to auto-create the profile if needed. Requires confirm: true.',
      inputSchema: {
        displayName: z.string().min(2).max(60).describe('Display name shown on the partner feed (2–60 characters).'),
        confirm: z.literal(true).describe('Must be exactly true (safety gate).'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) => {
      try {
        const updated = await put('/api/v1/shop/partner/profile', { displayName: args.displayName }, opts)
        return json(updated)
      } catch (e) {
        return mapApiError(e, 'partner_profile_update')
      }
    },
  )

  // ─── haszno_shop_partner_syndications_list ────────────────────────────────

  server.registerTool(
    'haszno_shop_partner_syndications_list',
    {
      title: 'List syndicated partner ads',
      description:
        'Returns ads syndicated into the partner feed with their markupPct, markupFt, and computed partnerPriceGross. ' +
        'Markup is only visible to this shop (antitrust / privacy).',
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      try {
        const syndications = await get('/api/v1/shop/partner/syndications', opts)
        return json(syndications)
      } catch (e) {
        return mapApiError(e, 'partner_syndications_list')
      }
    },
  )

  // ─── haszno_shop_partner_syndication_upsert ───────────────────────────────

  server.registerTool(
    'haszno_shop_partner_syndication_upsert',
    {
      title: 'Add or update a syndicated ad',
      description:
        'Adds or updates an ad in the partner feed. ' +
        'Requires sellerType="kereskedo" (403 seller_type_required otherwise; set it with haszno_shop_set_seller_profile only if the user confirms that they are a registered trader). ' +
        'partnerPriceGross = max(askingPrice, askingPrice×(1+markupPct/100) + markupFt). ' +
        'Requires confirm: true.',
      inputSchema: {
        adId: z.number().int().positive().describe('ID of the marketplace ad to syndicate.'),
        markupPct: z.number().min(0).max(100).describe(
          'Percentage markup on the original asking price (0–100). E.g. 5 = 5% above the asking price.',
        ),
        markupFt: z.number().int().min(0).max(50_000_000).describe(
          'Flat gross HUF markup (0–50 000 000, integer). Added on top of the percentage markup.',
        ),
        confirm: z.literal(true).describe('Must be exactly true (safety gate).'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) => {
      try {
        const result = await put(
          `/api/v1/shop/partner/syndications/${args.adId}`,
          { markupPct: args.markupPct, markupFt: args.markupFt },
          opts,
        )
        return json(result)
      } catch (e) {
        return mapApiError(e, 'partner_syndication_upsert')
      }
    },
  )

  // ─── haszno_shop_partner_syndication_remove ───────────────────────────────

  server.registerTool(
    'haszno_shop_partner_syndication_remove',
    {
      title: 'Remove a syndicated ad from the partner feed',
      description:
        'Removes an ad from the partner feed. Original ad is not affected. Requires confirm: true.',
      inputSchema: {
        adId: z.number().int().positive().describe('ID of the syndicated ad to remove from the feed.'),
        confirm: z.literal(true).describe('Must be exactly true (safety gate).'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async (args) => {
      try {
        const result = await del(`/api/v1/shop/partner/syndications/${args.adId}`, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'partner_syndication_remove')
      }
    },
  )

  // ══════════════════════════════════════════════════════════════════════════════
  // Moderation tools — GET /api/v1/shop/my/moderation + appeal
  // ══════════════════════════════════════════════════════════════════════════════

  // ─── haszno_shop_moderation_list ──────────────────────────────────────────

  server.registerTool(
    'haszno_shop_moderation_list',
    {
      title: 'List moderation actions on my ads',
      description:
        'Returns moderation decisions on this shop\'s ads. ' +
        'Each entry has id, adId, reason code, action, createdAt, and whether appeal is still possible.',
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async () => {
      try {
        const actions = await get('/api/v1/shop/my/moderation', opts)
        return json(actions)
      } catch (e) {
        return mapApiError(e, 'moderation_list')
      }
    },
  )

  // ─── haszno_shop_moderation_appeal ────────────────────────────────────────

  server.registerTool(
    'haszno_shop_moderation_appeal',
    {
      title: 'Appeal a moderation decision',
      description:
        'Submits an appeal against a moderation decision. One appeal per action. Requires confirm: true.',
      inputSchema: {
        id: z.number().int().positive().describe('Moderation action ID (from haszno_shop_moderation_list).'),
        message: z.string().min(10).max(2000).describe(
          'Appeal message explaining why the moderation decision should be reconsidered (10–2000 characters).',
        ),
        confirm: z.literal(true).describe('Must be exactly true (safety gate).'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => {
      try {
        const result = await post(`/api/v1/shop/my/moderation/${args.id}/appeal`, { message: args.message }, opts)
        return json(result)
      } catch (e) {
        return mapApiError(e, 'moderation_appeal')
      }
    },
  )

  // ── Job tools — wired via jobs.ts ──────────────────────────────────────────
  // The hosted MCP server only imports registerShopTools from lib.ts, so calling
  // registerJobTools here ensures job tools are always included.
  registerJobTools(server, opts, flags)
}
