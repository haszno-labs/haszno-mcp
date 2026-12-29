/**
 * Haszno HTTP client — vendored into haszno-mcp.
 *
 * Dual-mode: behaviour depends on the credential in use.
 *
 * SHOP TOKEN MODE — credential starts with "haszno_"
 *   Accepted from HASZNO_API_TOKEN (preferred), HASZNO_API_KEY, ARFUTAR_API_KEY, or opts.apiKey.
 *   Sent as "Authorization: Bearer <token>".
 *   Routes products / orders / proposals to the shop-scoped /api/agent/* endpoints.
 *   Operations outside that scope (approve/reject/rollback, rules, feeds, …) throw
 *   ShopTokenNotSupportedError immediately — no HTTP call is made.
 *
 * LEGACY MODE — anything else (non-prefixed key → x-api-key; Basic → Authorization: Basic)
 *   Behaviour is byte-for-byte identical to the previous version of this file.
 *   Same endpoints, same headers, same response shapes.
 *
 * Usage:
 *   import { createClient } from './client/index.js'
 *   const client = createClient()   // reads HASZNO_API_URL + HASZNO_API_KEY from env
 *   const products = await client.products.list()
 */
import { readThroughHosted } from './hosted.js'
import { type HttpOptions, get, post, put, patch, del, isShopToken, SHOP_TOKEN_PREFIX } from './http.js'
import type {
  Settings,
  Product,
  Supplier,
  Order,
  Stats,
  Impact,
  Rule,
  RuleTemplate,
  RuleRun,
  Proposal,
  ProposalStatus,
  NetworkSupplier,
  NetworkProduct,
  SupplierView,
  Recommendations,
  AiShortlistResult,
  FeedImportResult,
  FeedLinks,
  MarketImportResult,
  ApplyPricesResult,
  ApproveResult,
  CatalogueSearchResult,
  ImportListItem,
  ImportListAddResult,
  ImportListPushResult,
  ConnectStorePushResult,
  StoreConnection,
  PeerInvite,
  PeerLink,
  BlogPost,
  BlogListResult,
  BlogPeriod,
  RollbackResult,
  ConnectResult,
  SyncResult,
  RunResult,
  RuleCondition,
  RuleAction,
  DailyReport,
  DailyReportSummary,
  ResearchBrief,
  FindingsInput,
  AgentAction,
  ActionStatus,
  ActionInput,
  ModulePriceList,
  ShopModuleList,
  ModuleActivateResult,
  ReposOverview,
  RepoTree,
  RepoFile,
  RepoSearchResult,
  RepoRuns,
  RepoChange,
  RepoChangeDetail,
  ProposeChangeInput,
  AddCommitInput,
  AgentModulesView,
  AgentModuleSwitchResult,
} from './types.js'

export type { HttpOptions }
export * from './types.js'
export { HasznoApiError } from './error.js'
export { isShopToken, SHOP_TOKEN_PREFIX } from './http.js'

/** The array itself, or the one the API wrapped under `key`. */
function listOf<T>(answer: unknown, key: string): T[] {
  const list = Array.isArray(answer) ? answer : (answer as Record<string, unknown> | null)?.[key]
  if (!Array.isArray(list) || !list.every(row => Number.isSafeInteger(row?.id) && typeof row.name === 'string')) {
    throw new Error(`Invalid booking ${key} list. Nothing changed.`)
  }
  return list
}

// ── Booking types ─────────────────────────────────────────────────────────────

/** A booking service item (at minimum has id and name). */
export interface BookingServiceItem {
  id: number
  name: string
}

/** A booking resource item (at minimum has id and name). */
export interface BookingResourceItem {
  id: number
  name: string
}

// ── Shop-token-specific types ──────────────────────────────────────────────────

/**
 * Body for POST /api/agent/proposals.
 * The nonce must be generated once per user action (crypto.randomUUID()) and
 * reused across transport retries of the same action.
 */
export interface AgentProposalBody {
  productId: number
  proposedPriceGross: number
  reason: string
  /** Opaque dedup key (1–128 chars). Repeating the same nonce returns 409. */
  nonce: string
}

/** Response from POST /api/agent/proposals (201 Created). */
export interface AgentProposalResult {
  id: number
  status: 'pending'
  createdAt: string
}

// ── Error for disabled operations ─────────────────────────────────────────────

/**
 * Thrown when a shop API token calls an operation that requires a full session
 * (e.g. approve/reject/rollback, rules, feeds, connections).
 * Zero HTTP calls are made when this error is thrown.
 */
export class ShopTokenNotSupportedError extends Error {
  readonly isShopTokenNotSupported = true
  readonly operation: string

  constructor(operation: string) {
    super(
      `"${operation}" nem érhető el bolt API-tokennel — használja a Haszno webalkalmazást ` +
        '(https://haszno.com). ' +
        'Az ügynök-token csak olvasási (GET /api/agent/*) és javaslat-beküldési ' +
        '(POST /api/agent/proposals) műveletekre jogosult.',
    )
    this.name = 'ShopTokenNotSupportedError'
    this.operation = operation
  }
}

/**
 * Thrown when a legacy API key calls a manager (Napi jelentés / agent-actions) operation.
 * These endpoints require a shop token (haszno_… prefix) sent as Bearer.
 * Without a shop token the server either returns synthetic demo data (GET /api/agent/actions)
 * or 401 for all other manager routes — both are wrong for a production agent.
 * Zero HTTP calls are made when this error is thrown.
 */
export class LegacyKeyNotSupportedError extends Error {
  readonly isLegacyKeyNotSupported = true
  readonly operation: string

  constructor(operation: string) {
    super(
      `"${operation}" csak bolt API-tokennel (haszno_…) érhető el — ` +
        'a Napi jelentés és agent-eszközök nem működnek sima API-kulccsal. ' +
        'Hozzon létre bolt API-tokent itt: /app/api-kulcsok (Haszno webalkalmazás). ' +
        'Shop token required: create one at /app/api-kulcsok in the Haszno web app.',
    )
    this.name = 'LegacyKeyNotSupportedError'
    this.operation = operation
  }
}

// ── Client interface ───────────────────────────────────────────────────────────

/** Identity of the currently authenticated shop, returned by GET /api/auth/me. */
export interface WhoAmI {
  id: number
  email: string
  name: string
  shopId: number
  shopName: string
  founderSince: string | null
  role: string
  tokenScope: string | null
}

export interface ProposalQuery {
  status?: ProposalStatus
  /** The three below count only with `limit`, and not for the pending ones of a shop token: those come all at once. */
  productId?: number
  limit?: number
  offset?: number
}

/** Without `page` these are all the proposals; with it, the asked page of them. */
export type ProposalList = Proposal[] & { page?: { hasMore: boolean; total?: number; note?: string } }

/** `truncated` and `total` are set when the hosted server cut the list. */
export type ReportList = DailyReportSummary[] & { truncated?: true; total?: number }

export interface HasznoClient {
  health: {
    check(): Promise<{ ok: boolean }>
  }

  /** Identity & token operations — available to Bearer tokens and all other credential modes. */
  auth: {
    /**
     * Returns identity of the authenticated shop.
     * Works with Bearer, Basic, and x-api-key.
     * Recommended first call to verify credentials and discover tokenScope.
     * GET /api/v1/auth/me
     */
    me(): Promise<WhoAmI>
    /**
     * Revokes the current Bearer token (the one used in this request).
     * Only works with Bearer tokens — not with Basic or x-api-key.
     * POST /api/v1/auth/tokens/revoke-current
     */
    revokeCurrentToken(): Promise<{ ok: true }>
  }

  settings: {
    get(): Promise<Settings>
    update(body: { undercutPct: number; minMarginPct: number; vatPct: number }): Promise<Settings>
  }

  products: {
    list(params?: { all?: boolean }): Promise<Product[]>
    update(id: number, body: { marketMinGross?: number | null; marketShop?: string | null; priceGross?: number }): Promise<Product>
    setListing(id: number, body: { listed: boolean }): Promise<Product>
    generateAiDescription(id: number): Promise<{ text: string }>
    applyPrices(body?: { ids?: number[] }): Promise<ApplyPricesResult>
  }

  stats: {
    get(): Promise<Stats>
    getImpact(params?: { days?: number }): Promise<Impact>
  }

  suppliers: {
    list(): Promise<Supplier[]>
  }

  feeds: {
    /** The shop's own feed links. The URLs carry a secret token. GET /api/feeds/token */
    links(): Promise<FeedLinks>
    importFeed(body: { supplierId: number; format: 'csv' | 'xml'; content: string }): Promise<FeedImportResult>
    importMarketPrices(body: { content: string }): Promise<MarketImportResult>
  }

  orders: {
    list(): Promise<Order[]>
    receiveOrder(body: { externalId: string; customerName: string; address: string; items: Array<{ sku: string; qty: number }> }): Promise<{ id: number }>
    ship(id: number): Promise<Order>
    createDemo(): Promise<{ id: number }>
  }

  recommendations: {
    get(): Promise<Recommendations>
    getAiShortlist(): Promise<AiShortlistResult>
    fillTrendKeywords(): Promise<{ updated: number }>
  }

  rules: {
    listTemplates(): Promise<RuleTemplate[]>
    list(): Promise<Rule[]>
    create(body: { name: string; enabled?: boolean; trigger: string; conditions?: RuleCondition[]; actions: RuleAction[]; template?: string | null }): Promise<Rule>
    update(id: number, body: { name?: string; enabled?: boolean; trigger?: string; conditions?: RuleCondition[]; actions?: RuleAction[] }): Promise<Rule>
    delete(id: number): Promise<{ deleted: boolean }>
    run(id: number): Promise<RunResult>
    runAll(): Promise<RunResult>
    trigger(body: { trigger: string; productIds?: number[] }): Promise<RunResult>
    listRuns(params?: { limit?: number }): Promise<RuleRun[]>
    undoUnlists(body: { ids?: number[]; ruleId?: number; at?: string }): Promise<{ relisted: number }>
  }

  proposals: {
    list(params?: ProposalQuery): Promise<ProposalList>
    /** Everything pending needs approveAll and confirm; an empty body is refused. */
    approve(body?: { ids?: number[]; approveAll?: true; confirm?: true }): Promise<ApproveResult>
    reject(body: { ids: number[] }): Promise<{ rejected: number }>
    rollback(body: { batchId: string }): Promise<RollbackResult>
    /**
     * Submit a price-change proposal via the agent endpoint (shop token only).
     * In legacy mode this method still exists but calls POST /api/proposals
     * is not an agent endpoint — use the rules engine or the web UI for that.
     * The nonce must be generated once per action and reused on retries.
     */
    propose(body: AgentProposalBody): Promise<AgentProposalResult>
  }

  automation: {
    get(): Promise<{ paused: boolean }>
    set(body: { paused: boolean }): Promise<{ paused: boolean }>
  }

  network: {
    listSuppliers(): Promise<NetworkSupplier[]>
    getSupplierProducts(id: number): Promise<NetworkProduct[]>
    connect(id: number): Promise<ConnectResult>
    disconnect(id: number): Promise<{ status: string }>
    sync(id: number): Promise<SyncResult>
    getSupplierView(supplierId: number): Promise<SupplierView>
  }

  catalogue: {
    search(params: {
      q?: string
      cats?: string
      partner?: number
      minMarginPct?: number
      maxPrice?: number
      minPrice?: number
      inStock?: boolean
      hasImage?: boolean
      country?: string
      sort?: 'margin_desc' | 'price_asc' | 'price_desc' | 'name_asc'
      page?: number
      pageSize?: number
    }): Promise<CatalogueSearchResult>
  }

  importList: {
    list(params?: { status?: string; partner?: number; q?: string }): Promise<ImportListItem[]>
    add(body: { networkProductIds: number[] }): Promise<ImportListAddResult>
    /** With targetConnectionId → calls POST /api/connect/stores/:id/push → ConnectStorePushResult */
    push(body: { ids: number[]; targetConnectionId: number }): Promise<ConnectStorePushResult>
    /** Without targetConnectionId → calls POST /api/import-list/push → ImportListPushResult */
    push(body: { ids: number[] }): Promise<ImportListPushResult>
  }

  connections: {
    list(): Promise<StoreConnection[]>
    get(id: number): Promise<StoreConnection>
  }

  peers: {
    createInvite(body: { supplierId: number; expiresAt: string }): Promise<PeerInvite>
    listInvites(): Promise<PeerInvite[]>
    revokeInvite(code: string): Promise<{ revoked: boolean }>
    acceptInvite(code: string, body: { acceptorId: string }): Promise<PeerLink>
    listLinks(): Promise<PeerLink[]>
    removeLink(id: number): Promise<{ removed: boolean }>
    setVisibility(id: number, body: { visibility: 'private' | 'public' }): Promise<{ id: number; visibility: string }>
  }

  blog: {
    list(params?: { period?: BlogPeriod; page?: number; perPage?: number }): Promise<BlogListResult>
    get(slug: string): Promise<BlogPost>
  }

  manager: {
    listReports(): Promise<ReportList>
    getReport(day: 'latest' | string): Promise<DailyReport | null>
    getResearchBrief(): Promise<ResearchBrief>
    postFindings(day: string, body: FindingsInput): Promise<DailyReport>
    listActions(params?: { status?: ActionStatus; limit?: number }): Promise<AgentAction[]>
    proposeAction(body: ActionInput & { reason: string; reportItemId?: number }): Promise<AgentAction>
    rejectAction(id: number): Promise<AgentAction>
  }

  modules: {
    /**
     * Returns the public price-list for all modules.
     * No auth required — public endpoint.
     * GET /api/shop/modules/prices
     */
    listPrices(): Promise<ModulePriceList>
    /**
     * Returns the modules currently active/pending for this shop.
     * Requires Bearer (haszno_…).
     * GET /api/shop/modules/my
     */
    listMy(): Promise<ShopModuleList>
    /**
     * Start activation for a module. Billable modules return a checkoutUrl.
     * Requires Bearer + write scope + ownership (tulajdonos).
     * POST /api/shop/modules/:moduleId/activate
     */
    activate(moduleId: string): Promise<ModuleActivateResult>
    /**
     * Cancel a currently-active module subscription.
     * Requires Bearer + write scope + ownership (tulajdonos).
     * POST /api/shop/modules/:moduleId/cancel
     */
    cancel(moduleId: string): Promise<{ moduleId: string; status: string }>
    /**
     * Resume a cancelled-but-not-yet-ended subscription.
     * Requires Bearer + write scope + ownership (tulajdonos).
     * POST /api/shop/modules/:moduleId/resume
     */
    resume(moduleId: string): Promise<{ moduleId: string; status: string }>
    /** Every module with its menu state and how an agent edits it. GET /api/agent/modules */
    manifest(): Promise<AgentModulesView>
    /** Switch a module on (menu appears in the app). POST /api/agent/modules/:moduleId/enable */
    enable(moduleId: string): Promise<AgentModuleSwitchResult>
    /** Switch a module off (menu leaves the app). POST /api/agent/modules/:moduleId/disable */
    disable(moduleId: string): Promise<AgentModuleSwitchResult>
  }

  /**
   * Booking module configuration — all routes call /api/agent/booking/*.
   * Require a shop Bearer token (haszno_…). Read methods need read scope; write methods need write scope.
   * Not available with a legacy API key: all methods throw LegacyKeyNotSupportedError.
   */
  booking: {
    /** GET /api/agent/booking/setup — full config: page, services, resources, hours, checklist, nextStep */
    getSetup(): Promise<unknown>
    /** PUT /api/agent/booking/setup — bulk apply; dryRun:true returns change list without writing */
    applySetup(body: { dryRun?: boolean } & Record<string, unknown>): Promise<unknown>
    /** PUT /api/agent/booking/theme — partial theme update */
    setTheme(body: Record<string, unknown>): Promise<unknown>
    /** GET /api/agent/booking/services — list active services */
    listServices(): Promise<BookingServiceItem[]>
    requestApproval(method: 'PUT' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: Record<string, unknown>): Promise<{ id: number; status?: string; approvalUrl?: string; expiresAt?: string }>
    /** POST /api/agent/booking/services — create a service */
    createService(body: Record<string, unknown>): Promise<BookingServiceItem>
    /** PATCH /api/agent/booking/services/:id — update a service */
    updateService(id: number, body: Record<string, unknown>): Promise<BookingServiceItem>
    /** DELETE /api/agent/booking/services/:id — soft-delete a service */
    deleteService(id: number): Promise<unknown>
    /** GET /api/agent/booking/resources — list active resources */
    listResources(): Promise<BookingResourceItem[]>
    /** POST /api/agent/booking/resources — create a resource */
    createResource(body: Record<string, unknown>): Promise<BookingResourceItem>
    /** PATCH /api/agent/booking/resources/:id — update a resource */
    updateResource(id: number, body: Record<string, unknown>): Promise<BookingResourceItem>
    /** DELETE /api/agent/booking/resources/:id — soft-delete a resource */
    deleteResource(id: number): Promise<unknown>
    /** PUT /api/agent/booking/hours — replace full weekly schedule */
    setHours(body: Record<string, unknown>): Promise<unknown>
    /** POST /api/agent/booking/exceptions — add a date exception / closure */
    addClosure(body: Record<string, unknown>): Promise<unknown>
    /** POST /api/agent/booking/publish — publish or unpublish the booking page */
    publish(body: { published: boolean }): Promise<unknown>
    /** GET /api/agent/booking/appointments?from=…&to=… — list appointments */
    listAppointments(params: { from: string; to: string }): Promise<unknown>
  }

  /** Repository reads and PR operations. Requires a Haszno shop Bearer token. */
  repos: {
    list(): Promise<ReposOverview>
    tree(repoId: number, params?: { ref?: string; path?: string }): Promise<RepoTree>
    readFile(repoId: number, params: { path: string; ref?: string }): Promise<RepoFile>
    search(repoId: number, q: string): Promise<RepoSearchResult>
    listRuns(repoId: number): Promise<RepoRuns>
    listChanges(repoId: number): Promise<{ changes: RepoChange[] }>
    getChange(repoId: number, changeId: number): Promise<RepoChangeDetail>
    proposeChange(repoId: number, body: ProposeChangeInput): Promise<RepoChange>
    addCommit(repoId: number, changeId: number, body: AddCommitInput): Promise<RepoChange>
    comment(repoId: number, changeId: number, body: { body: string }): Promise<{ ok: true }>
  }
}

// ── Internal helpers ──────────────────────────────────────────────────────────

/**
 * Detect whether the resolved credential is a shop API token.
 * Checks opts.apiKey and the same env-var chain as http.ts buildAuthHeader.
 */
function detectShopToken(opts: HttpOptions): string | undefined {
  const key = opts.noEnvFallback
    ? opts.apiKey
    : (opts.apiKey ?? process.env['HASZNO_API_TOKEN'] ?? process.env['HASZNO_API_KEY'] ?? process.env['ARFUTAR_API_KEY'])
  return isShopToken(key) ? key : undefined
}

/** Returns a function that returns a rejected Promise (zero HTTP calls). */
function notSupported(op: string): (..._args: unknown[]) => Promise<never> {
  return (..._args: unknown[]): Promise<never> => {
    return Promise.reject(new ShopTokenNotSupportedError(op))
  }
}

/** Returns a function that rejects — legacy key cannot call manager endpoints. */
function notSupportedLegacy(op: string): (..._args: unknown[]) => Promise<never> {
  return (..._args: unknown[]): Promise<never> => {
    return Promise.reject(new LegacyKeyNotSupportedError(op))
  }
}

/** A string as one URL path segment. "." and ".." would move to another route even when encoded. */
function segment(value: string): string {
  if (value === '.' || value === '..') throw new Error(`Invalid value in a URL path: "${value}"`)
  return encodeURIComponent(value)
}

const RELAY_ROWS = 20
const LEGACY_ROWS = 200
/** How many requests' worth of rows are searched for one product. */
const MAX_PRODUCT_REQUESTS = 20

/** The asked page of `found`, which starts `before` rows into the list. `searched`: the rows read before giving up. */
function proposalPage(found: Proposal[], { skip, limit, before = 0, end, searched }: { skip: number; limit: number; before?: number; end: boolean; searched?: number }): ProposalList {
  const rows: ProposalList = found.slice(skip, skip + limit)
  const hasMore = found.length > skip + limit
  rows.page = {
    hasMore,
    // Past the end nothing tells how many there are.
    ...(end && (before === 0 || found.length > 0) && { total: before + found.length }),
    ...(!end && !hasMore && searched !== undefined && { note: `Only the newest ${searched} proposals with this status were searched for the product; older ones are on https://haszno.com/app/jovahagyas.` }),
  }
  return rows
}

/** Proposals for a legacy key: all of them without `limit`, otherwise only as many as the asked page needs. */
async function listLegacy({ status, productId, limit, offset = 0 }: ProposalQuery, opts: HttpOptions): Promise<ProposalList> {
  const seen = new Set<number>()
  const found: Proposal[] = []
  const enough = limit === undefined ? Infinity : offset + limit
  const maxRows = productId === undefined ? Infinity : MAX_PRODUCT_REQUESTS * LEGACY_ROWS
  let end = false
  while (!end && found.length <= enough && seen.size < maxRows) {
    const query = new URLSearchParams({ ...(status && { status }), limit: String(LEGACY_ROWS), offset: String(seen.size) })
    const rows = await get<Proposal[]>(`/api/proposals?${query}`, opts)
    // An older server without offset sends the same rows again.
    const fresh = rows.filter((row) => !seen.has(row.id))
    fresh.forEach((row) => seen.add(row.id))
    found.push(...fresh.filter((row) => productId === undefined || row.productId === productId))
    end = rows.length < LEGACY_ROWS || !fresh.length
  }
  if (limit === undefined) return found
  return proposalPage(found, { skip: offset, limit, end, searched: productId === undefined ? undefined : seen.size })
}

/** One page of decided proposals, newest first, read through the hosted server. The API gives no total there. */
async function listDecided({ status, productId, limit = 25, offset = 0 }: ProposalQuery, opts: HttpOptions): Promise<ProposalList> {
  // The API cannot filter by product: those are looked up from the start, and `offset` counts the matches.
  const skip = productId === undefined ? 0 : offset
  const found: Proposal[] = []
  let position = productId === undefined ? offset : 0
  let end = false
  while (!end && found.length <= skip + limit && (productId === undefined || position < MAX_PRODUCT_REQUESTS * RELAY_ROWS)) {
    const { data, truncated } = await readThroughHosted<Proposal[]>(
      '/api/proposals', { status: status!, limit: String(RELAY_ROWS), offset: String(position) }, opts)
    if (!Array.isArray(data)) throw new Error('The hosted server gave no list of proposals.')
    found.push(...data.filter((row) => productId === undefined || row.productId === productId))
    position += data.length
    // Cut by size: the rest of this page comes with the next request.
    end = data.length === 0 || (!truncated && data.length < RELAY_ROWS)
  }
  return proposalPage(found, productId === undefined
    ? { skip, limit, before: offset, end }
    : { skip, limit, end, searched: position })
}

/** Public route: works with every credential. */
function listBlog(params: Parameters<HasznoClient['blog']['list']>[0], opts: HttpOptions): ReturnType<HasznoClient['blog']['list']> {
  const qs = new URLSearchParams()
  if (params?.period) qs.set('period', params.period)
  if (params?.page != null) qs.set('page', String(params.page))
  if (params?.perPage != null) qs.set('perPage', String(params.perPage))
  return get(`/api/blog${qs.size ? `?${qs}` : ''}`, opts)
}

// ── Factory ───────────────────────────────────────────────────────────────────

export function createClient(opts: HttpOptions = {}): HasznoClient {
  const shopToken = detectShopToken(opts)

  if (shopToken) {
    return createShopTokenClient({ ...opts, apiKey: shopToken })
  }
  return createLegacyClient(opts)
}

/**
 * Shop-token client: routes reads to /api/agent/*, blocks disabled ops.
 * The token is sent as Authorization: Bearer (handled by http.ts buildAuthHeader).
 */
function createShopTokenClient(opts: HttpOptions): HasznoClient {
  const o = opts
  const repos = '/api/agent/repos'
  // PR writes have no idempotency key. Retrying after a lost response could duplicate the write.
  const repoWriteOpts = { ...o, maxRetries: 1 }
  const repoCommitOpts = { ...repoWriteOpts, timeoutMs: 150_000 }

  return {
    health: {
      check: () => get('/api/health', o),
    },

    auth: {
      me: () => get('/api/v1/auth/me', o),
      revokeCurrentToken: () => post('/api/v1/auth/tokens/revoke-current', null, o),
    },

    // settings.get is not on the agent API — blocked
    settings: {
      get: notSupported('settings.get'),
      update: notSupported('settings.update'),
    },

    // /api/agent/products — shop-scoped, no purchase cost
    products: {
      list: (_params?: { all?: boolean }) => get('/api/agent/products', o),
      update: notSupported('products.update'),
      setListing: notSupported('products.setListing'),
      generateAiDescription: notSupported('products.generateAiDescription'),
      applyPrices: notSupported('products.applyPrices'),
    },

    stats: {
      get: notSupported('stats.get'),
      getImpact: notSupported('stats.getImpact'),
    },

    suppliers: {
      list: notSupported('suppliers.list'),
    },

    feeds: {
      links: () => get('/api/feeds/token', o),
      importFeed: notSupported('feeds.importFeed'),
      importMarketPrices: notSupported('feeds.importMarketPrices'),
    },

    // /api/agent/orders — last 20 orders, shop-scoped
    orders: {
      list: () => get('/api/agent/orders', o),
      receiveOrder: notSupported('orders.receiveOrder'),
      ship: notSupported('orders.ship'),
      createDemo: notSupported('orders.createDemo'),
    },

    recommendations: {
      get: notSupported('recommendations.get'),
      getAiShortlist: notSupported('recommendations.getAiShortlist'),
      fillTrendKeywords: notSupported('recommendations.fillTrendKeywords'),
    },

    rules: {
      listTemplates: notSupported('rules.listTemplates'),
      list: notSupported('rules.list'),
      create: notSupported('rules.create'),
      update: notSupported('rules.update'),
      delete: notSupported('rules.delete'),
      run: notSupported('rules.run'),
      runAll: notSupported('rules.runAll'),
      trigger: notSupported('rules.trigger'),
      listRuns: notSupported('rules.listRuns'),
      undoUnlists: notSupported('rules.undoUnlists'),
    },

    proposals: {
      // /api/agent/proposals knows only the pending ones and ignores a status: the others come from /api/proposals.
      list: async (params = {}) =>
        !params.status || params.status === 'pending' ? get<ProposalList>('/api/agent/proposals', o) : listDecided(params, o),
      // approve/reject/rollback are human-only — blocked for agent tokens
      approve: notSupported('proposals.approve'),
      reject: notSupported('proposals.reject'),
      rollback: notSupported('proposals.rollback'),
      // POST /api/agent/proposals — submit a price-change proposal for human review
      propose: (body: AgentProposalBody) => post('/api/agent/proposals', body, o),
    },

    automation: {
      get: notSupported('automation.get'),
      set: notSupported('automation.set'),
    },

    network: {
      listSuppliers: notSupported('network.listSuppliers'),
      getSupplierProducts: notSupported('network.getSupplierProducts'),
      connect: notSupported('network.connect'),
      disconnect: notSupported('network.disconnect'),
      sync: notSupported('network.sync'),
      getSupplierView: notSupported('network.getSupplierView'),
    },

    catalogue: {
      search: notSupported('catalogue.search'),
    },

    importList: {
      list: notSupported('importList.list'),
      add: notSupported('importList.add'),
      push: notSupported('importList.push') as HasznoClient['importList']['push'],
    },

    connections: {
      list: notSupported('connections.list'),
      get: notSupported('connections.get'),
    },

    peers: {
      createInvite: notSupported('peers.createInvite'),
      listInvites: notSupported('peers.listInvites'),
      revokeInvite: notSupported('peers.revokeInvite'),
      acceptInvite: notSupported('peers.acceptInvite'),
      listLinks: notSupported('peers.listLinks'),
      removeLink: notSupported('peers.removeLink'),
      setVisibility: notSupported('peers.setVisibility'),
    },

    blog: {
      list: (params) => listBlog(params, o),
      get: (slug) => get(`/api/blog/${segment(slug)}`, o),
    },

    manager: {
      // The REST route refuses a shop token.
      listReports: async () => {
        const { data, truncated, total } = await readThroughHosted<ReportList>('/api/daily-reports', undefined, o)
        return truncated ? Object.assign(data, { truncated, total }) : data
      },
      getReport: (day) =>
        day === 'latest'
          ? get('/api/agent/daily-report', o)
          : get(`/api/agent/daily-report/${segment(day)}`, o),
      getResearchBrief: () => get('/api/agent/research-brief', o),
      postFindings: (day, body) => post(`/api/agent/daily-report/${segment(day)}/findings`, body, o),
      listActions: (params) => {
        const qs = new URLSearchParams()
        if (params?.status) qs.set('status', params.status)
        if (params?.limit != null) qs.set('limit', String(params.limit))
        const suffix = qs.toString() ? `?${qs.toString()}` : ''
        return get(`/api/agent/actions${suffix}`, o)
      },
      proposeAction: (body) => post('/api/agent/actions', body, o),
      rejectAction: (id) => post(`/api/agent/actions/${id}/reject`, null, o),
    },

    // /api/shop/modules/* — available in shop token mode (Bearer haszno_…)
    modules: {
      listPrices: () => get('/api/shop/modules/prices', o),
      listMy: () => get('/api/shop/modules/my', o),
      activate: (moduleId) => post(`/api/shop/modules/${segment(moduleId)}/activate`, null, o),
      cancel: (moduleId) => post(`/api/shop/modules/${segment(moduleId)}/cancel`, null, o),
      resume: (moduleId) => post(`/api/shop/modules/${segment(moduleId)}/resume`, null, o),
      manifest: () => get('/api/agent/modules', o),
      enable: (moduleId) => post(`/api/agent/modules/${segment(moduleId)}/enable`, null, o),
      disable: (moduleId) => post(`/api/agent/modules/${segment(moduleId)}/disable`, null, o),
    },

    // /api/agent/booking/* — booking module; Bearer haszno_… required
    booking: {
      getSetup: () => get('/api/agent/booking/setup', o),
      applySetup: (body) => put('/api/agent/booking/setup', body, o),
      setTheme: (body) => put('/api/agent/booking/theme', body, o),
      // The API wraps the list: { services: [...] }.
      listServices: async () => listOf(await get('/api/agent/booking/services', o), 'services'),
      requestApproval: (method, path, body) => post('/api/agent/api-calls', { method, path: `/api/agent/booking/${path}`, body }, o),
      createService: (body) => post('/api/agent/booking/services', body, o),
      updateService: (id, body) => patch(`/api/agent/booking/services/${id}`, body, o),
      deleteService: (id) => del(`/api/agent/booking/services/${id}`, o),
      // The API wraps the list: { resources: [...] }.
      listResources: async () => listOf(await get('/api/agent/booking/resources', o), 'resources'),
      createResource: (body) => post('/api/agent/booking/resources', body, o),
      updateResource: (id, body) => patch(`/api/agent/booking/resources/${id}`, body, o),
      deleteResource: (id) => del(`/api/agent/booking/resources/${id}`, o),
      setHours: (body) => put('/api/agent/booking/hours', body, o),
      addClosure: (body) => post('/api/agent/booking/exceptions', body, o),
      publish: (body) => post('/api/agent/booking/publish', body, o),
      listAppointments: (params) =>
        get(`/api/agent/booking/appointments?${new URLSearchParams({ from: params.from, to: params.to })}`, o),
    },

    repos: {
      list: () => get(repos, o),
      tree: (repoId, { ref, path } = {}) => {
        const query = new URLSearchParams()
        if (ref !== undefined) query.set('ref', ref)
        if (path !== undefined) query.set('path', path)
        const suffix = query.size ? `?${query}` : ''
        return get(`${repos}/${repoId}/tree${suffix}`, o)
      },
      readFile: (repoId, { path, ref }) => {
        const query = new URLSearchParams({ path })
        if (ref !== undefined) query.set('ref', ref)
        return get(`${repos}/${repoId}/file?${query}`, o)
      },
      search: (repoId, q) => get(`${repos}/${repoId}/search?${new URLSearchParams({ q })}`, o),
      listRuns: (repoId) => get(`${repos}/${repoId}/runs`, o),
      listChanges: (repoId) => get(`${repos}/${repoId}/changes`, o),
      getChange: (repoId, changeId) => get(`${repos}/${repoId}/changes/${changeId}`, o),
      proposeChange: (repoId, body) => post(`${repos}/${repoId}/changes`, body, repoCommitOpts),
      addCommit: (repoId, changeId, body) => post(`${repos}/${repoId}/changes/${changeId}/commits`, body, repoCommitOpts),
      comment: (repoId, changeId, body) => post(`${repos}/${repoId}/changes/${changeId}/comment`, body, repoWriteOpts),
    },
  }
}

/**
 * Legacy client: behaviour byte-for-byte identical to the original createClient().
 * Non-prefixed API key → x-api-key header; Basic → Authorization: Basic.
 */
function createLegacyClient(opts: HttpOptions): HasznoClient {
  const o = opts

  return {
    health: {
      check: () => get('/api/health', o),
    },

    auth: {
      me: () => get('/api/v1/auth/me', o),
      revokeCurrentToken: () => post('/api/v1/auth/tokens/revoke-current', null, o),
    },

    settings: {
      get: () => get('/api/settings', o),
      update: (body) => put('/api/settings', body, o),
    },

    products: {
      list: (params) => {
        const qs = params?.all ? '?all=1' : ''
        return get(`/api/products${qs}`, o)
      },
      update: (id, body) => patch(`/api/products/${id}`, body, o),
      setListing: (id, body) => post(`/api/products/${id}/listing`, body, o),
      generateAiDescription: (id) => post(`/api/products/${id}/ai-description`, null, o),
      applyPrices: (body) => post('/api/products/apply-prices', body ?? {}, o),
    },

    stats: {
      get: () => get('/api/stats', o),
      getImpact: (params) => {
        const qs = params?.days != null ? `?days=${params.days}` : ''
        return get(`/api/impact${qs}`, o)
      },
    },

    suppliers: {
      list: () => get('/api/suppliers', o),
    },

    feeds: {
      links: () => get('/api/feeds/token', o),
      importFeed: (body) => post('/api/feeds/import', body, o),
      importMarketPrices: (body) => post('/api/market-prices/import', body, o),
    },

    orders: {
      list: () => get('/api/orders', o),
      receiveOrder: (body) => post('/api/webhooks/order', body, o),
      ship: (id) => post(`/api/orders/${id}/ship`, null, o),
      createDemo: () => post('/api/demo/order', null, o),
    },

    recommendations: {
      get: () => get('/api/recommendations', o),
      getAiShortlist: () => post('/api/recommendations/ai', null, o),
      fillTrendKeywords: () => post('/api/trends/keywords', null, o),
    },

    rules: {
      listTemplates: () => get('/api/rules/templates', o),
      list: () => get('/api/rules', o),
      create: (body) => post('/api/rules', body, o),
      update: (id, body) => patch(`/api/rules/${id}`, body, o),
      delete: (id) => del(`/api/rules/${id}`, o),
      run: (id) => post(`/api/rules/${id}/run`, null, o),
      runAll: () => post('/api/rules/run-all', null, o),
      trigger: (body) => post('/api/rules/trigger', body, o),
      listRuns: (params) => {
        const qs = params?.limit != null ? `?limit=${params.limit}` : ''
        return get(`/api/rule-runs${qs}`, o)
      },
      undoUnlists: (body) => post('/api/rule-runs/undo', body, o),
    },

    proposals: {
      list: (params = {}) => listLegacy(params, o),
      approve: (body) => post('/api/proposals/approve', body ?? {}, o),
      reject: (body) => post('/api/proposals/reject', body, o),
      rollback: (body) => post('/api/proposals/rollback', body, o),
      // Legacy mode: no agent propose endpoint; not applicable outside shop-token mode
      propose: notSupportedLegacy('proposals.propose'),
    },

    automation: {
      get: () => get('/api/automation', o),
      set: (body) => put('/api/automation', body, o),
    },

    network: {
      listSuppliers: () => get('/api/network/suppliers', o),
      getSupplierProducts: (id) => get(`/api/network/suppliers/${id}/products`, o),
      connect: (id) => post(`/api/network/suppliers/${id}/connect`, null, o),
      disconnect: (id) => post(`/api/network/suppliers/${id}/disconnect`, null, o),
      sync: (id) => post(`/api/network/suppliers/${id}/sync`, null, o),
      getSupplierView: (supplierId) => get(`/api/network/supplier-view/${supplierId}`, o),
    },

    catalogue: {
      search: (params) => {
        const qs = new URLSearchParams()
        if (params.q) qs.set('q', params.q)
        if (params.cats) qs.set('cats', params.cats)
        if (params.partner != null) qs.set('partner', String(params.partner))
        if (params.minMarginPct != null) qs.set('minMarginPct', String(params.minMarginPct))
        if (params.maxPrice != null) qs.set('maxPrice', String(params.maxPrice))
        if (params.minPrice != null) qs.set('minPrice', String(params.minPrice))
        if (params.inStock) qs.set('inStock', '1')
        if (params.hasImage) qs.set('hasImage', '1')
        if (params.country) qs.set('country', params.country)
        if (params.sort) qs.set('sort', params.sort)
        if (params.page != null) qs.set('page', String(params.page))
        if (params.pageSize != null) qs.set('pageSize', String(params.pageSize))
        const suffix = qs.toString() ? `?${qs.toString()}` : ''
        return get(`/api/catalogue/products${suffix}`, o)
      },
    },

    importList: {
      list: (params) => {
        const qs = new URLSearchParams()
        if (params?.status) qs.set('status', params.status)
        if (params?.partner != null) qs.set('partner', String(params.partner))
        if (params?.q) qs.set('q', params.q)
        const suffix = qs.toString() ? `?${qs.toString()}` : ''
        return get(`/api/import-list${suffix}`, o)
      },
      add: (body) => post('/api/import-list', body, o),
      // Routes to the correct endpoint depending on whether a target connection is given.
      push: ((body: { ids: number[]; targetConnectionId?: number }) => {
        if (body.targetConnectionId != null) {
          return post<ConnectStorePushResult>(
            `/api/connect/stores/${body.targetConnectionId}/push`,
            { importListIds: body.ids },
            o,
          )
        }
        return post<ImportListPushResult>('/api/import-list/push', { ids: body.ids }, o)
      }) as HasznoClient['importList']['push'],
    },

    connections: {
      list: () => get('/api/connect/stores', o),
      get: (id) => get(`/api/connect/stores/${id}`, o),
    },

    peers: {
      createInvite: (body) => post('/api/peers/invites', body, o),
      listInvites: () => get('/api/peers/invites', o),
      revokeInvite: (code) => del(`/api/peers/invites/${segment(code)}`, o),
      acceptInvite: (code, body) => post(`/api/peers/invites/${segment(code)}/accept`, body, o),
      listLinks: () => get('/api/peers/links', o),
      removeLink: (id) => del(`/api/peers/links/${id}`, o),
      setVisibility: (id, body) => put(`/api/peers/suppliers/${id}/visibility`, body, o),
    },

    blog: {
      list: (params) => listBlog(params, o),
      get: (slug) => get(`/api/blog/${segment(slug)}`, o),
    },

    // manager.* requires a shop token (haszno_…). In legacy mode these endpoints
    // either return synthetic demo data (GET /api/agent/actions → HTTP 200 with
    // fake rows) or 401. Both outcomes are wrong for a production agent.
    manager: {
      listReports: notSupportedLegacy('manager.listReports'),
      getReport: notSupportedLegacy('manager.getReport'),
      getResearchBrief: notSupportedLegacy('manager.getResearchBrief'),
      postFindings: notSupportedLegacy('manager.postFindings'),
      listActions: notSupportedLegacy('manager.listActions'),
      proposeAction: notSupportedLegacy('manager.proposeAction'),
      rejectAction: notSupportedLegacy('manager.rejectAction'),
    },

    // modules.listPrices is public; modules.listMy + write ops require Bearer.
    // In legacy key mode (x-api-key) the shop/modules/* routes require a session
    // or Bearer token, so only listPrices works; write ops and listMy fail with 401.
    modules: {
      listPrices: () => get('/api/shop/modules/prices', o),
      listMy: () => get('/api/shop/modules/my', o),
      activate: (moduleId) => post(`/api/shop/modules/${segment(moduleId)}/activate`, null, o),
      cancel: (moduleId) => post(`/api/shop/modules/${segment(moduleId)}/cancel`, null, o),
      resume: (moduleId) => post(`/api/shop/modules/${segment(moduleId)}/resume`, null, o),
      // /api/agent/* needs a Bearer shop token (requireBearerToken): a legacy key fails fast with a clear hint.
      manifest: notSupportedLegacy('modules.manifest'),
      enable: notSupportedLegacy('modules.enable'),
      disable: notSupportedLegacy('modules.disable'),
    },

    // booking.* requires a shop token (haszno_…). All /api/agent/booking/* routes
    // use requireBearerToken and do not accept x-api-key or Basic credentials.
    booking: {
      getSetup: notSupportedLegacy('booking.getSetup'),
      applySetup: notSupportedLegacy('booking.applySetup'),
      setTheme: notSupportedLegacy('booking.setTheme'),
      listServices: notSupportedLegacy('booking.listServices'),
      requestApproval: notSupportedLegacy('booking.requestApproval'),
      createService: notSupportedLegacy('booking.createService'),
      updateService: notSupportedLegacy('booking.updateService'),
      deleteService: notSupportedLegacy('booking.deleteService'),
      listResources: notSupportedLegacy('booking.listResources'),
      createResource: notSupportedLegacy('booking.createResource'),
      updateResource: notSupportedLegacy('booking.updateResource'),
      deleteResource: notSupportedLegacy('booking.deleteResource'),
      setHours: notSupportedLegacy('booking.setHours'),
      addClosure: notSupportedLegacy('booking.addClosure'),
      publish: notSupportedLegacy('booking.publish'),
      listAppointments: notSupportedLegacy('booking.listAppointments'),
    },

    repos: {
      list: notSupportedLegacy('repos.list'),
      tree: notSupportedLegacy('repos.tree'),
      readFile: notSupportedLegacy('repos.readFile'),
      search: notSupportedLegacy('repos.search'),
      listRuns: notSupportedLegacy('repos.listRuns'),
      listChanges: notSupportedLegacy('repos.listChanges'),
      getChange: notSupportedLegacy('repos.getChange'),
      proposeChange: notSupportedLegacy('repos.proposeChange'),
      addCommit: notSupportedLegacy('repos.addCommit'),
      comment: notSupportedLegacy('repos.comment'),
    },
  }
}
