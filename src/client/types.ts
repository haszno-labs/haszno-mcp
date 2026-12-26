/** All money values are whole forints. `costNet` is VAT-exclusive; prices are gross. */

export interface MarginResult {
  priceGross: number
  marginNet: number
  marginPct: number
}

export interface Settings {
  id: 1
  undercutPct: number
  minMarginPct: number
  vatPct: number
  automationPaused: boolean
}

export interface Product {
  id: number
  supplierId: number
  sku: string
  name: string
  costNet: number
  stock: number
  rrpGross: number | null
  marketMinGross: number | null
  marketShop: string | null
  priceGross: number
  listed: boolean
  trendKeyword: string | null
  trendKeywordEn: string | null
  updatedAt: string
  supplierName: string
  current: MarginResult
  recommended: MarginResult
}

export interface Supplier {
  id: number
  name: string
  orderMode: 'simulated' | 'email'
  email: string | null
  network: boolean
  category: string | null
  country: string | null
  description: string | null
  shopUrl: string | null
  createdAt: string
}

export interface OrderEvent {
  at: string
  text: string
}

export interface OrderItem {
  orderId: number
  qty: number
  priceGross: number
  name: string
  sku: string
}

export interface Order {
  id: number
  externalId: string
  customerName: string
  address: string
  status: 'received' | 'forwarded' | 'shipped' | 'error'
  supplierOrderId: string | null
  trackingNumber: string | null
  totalGross: number
  events: OrderEvent[]
  createdAt: string
  items: OrderItem[]
}

export interface Stats {
  products: number
  losing: number
  overMarket: number
  toFix: number
  orders: number
}

export interface Impact {
  days: number
  extraProfit: number
  baseline: number
  pctGain: number
  orders: number
  autoForwardedOrders: number
}

export type RuleConditionOp = 'lt' | 'lte' | 'gt' | 'gte' | 'eq' | 'neq' | 'changed'

export interface RuleCondition {
  field: string
  op: RuleConditionOp
  value?: number | string | null
}

export interface RuleAction {
  type: string
  params?: Record<string, unknown>
}

export interface Rule {
  id: number
  name: string
  enabled: boolean
  trigger: string
  conditions: RuleCondition[]
  actions: RuleAction[]
  template: string | null
  createdAt: string
}

export interface RuleTemplate {
  key: string
  name: string
  description: string
  trigger: string
  conditions: RuleCondition[]
  actions: RuleAction[]
}

export interface RuleRun {
  id: number
  ruleId: number
  ruleName: string | null
  trigger: string
  productId: number | null
  summary: string
  at: string
}

export type ProposalStatus = 'pending' | 'approved' | 'rejected' | 'rolled_back' | 'stale'

export interface Proposal {
  id: number
  productId: number
  productName: string | null
  productSku: string | null
  oldPriceGross: number
  proposedPriceGross: number
  reason: string
  source: string
  status: ProposalStatus
  batchId: string | null
  createdAt: string
  decidedAt: string | null
}

export interface NetworkSupplier extends Supplier {
  connected: boolean
  productCount: number
  avgResellerMarginPct: number | null
}

export interface NetworkProduct {
  id: number
  supplierId: number
  sku: string
  name: string
  ean: string | null
  category: string | null
  wholesaleNet: number
  rrpGross: number | null
  stock: number
  updatedAt: string
  potentialMargin: MarginResult
}

export interface ResellerStats {
  resellerCount: number
  minGross: number | null
  avgGross: number | null
  maxGross: number | null
  belowRrp: number
  lossCount: number
  saturation: number
}

export interface NetworkProductStats extends ResellerStats {
  id: number
  sku: string
  name: string
  ean: string | null
  category: string | null
  wholesaleNet: number
  rrpGross: number | null
  stock: number
}

export interface SupplierView {
  supplier: Pick<Supplier, 'id' | 'name' | 'category' | 'country' | 'shopUrl'>
  products: NetworkProductStats[]
}

export interface RecommendationItem {
  id: number
  sku: string
  name: string
  costNet: number
  stock: number
  supplierName: string
  recommended: MarginResult
  trendScore?: number
}

export interface Recommendations {
  anchor: string
  geo: string
  items: RecommendationItem[]
}

export interface AiUsage {
  model: string
  inputTokens: number
  outputTokens: number
  /** Estimated cost in Hungarian forints (not an official invoice amount) */
  costFt: number
}

export interface AiShortlistPick {
  productId: number
  networkProductId: number | null
  name: string
  imageUrl: string | null
  supplierName: string
  recommendedPriceGross: number
  marginNet: number
  marginPct: number
  listed: boolean
  fit: number
  aiReason: string
}

export interface AiShortlistResult {
  summary: string
  picks: AiShortlistPick[]
  usage: AiUsage | null
  cached?: boolean
}

// ---- request/response helpers ----

export interface FeedImportResult {
  created: number
  updated: number
  total: number
}

export interface MarketImportResult {
  matched: number
  total: number
}

export interface ApplyPricesResult {
  changed: number
  total: number
}

export interface ApproveResult {
  batchId: string | null
  applied: number
}

export interface RollbackResult {
  rolledBack: number
}

export interface ConnectResult {
  status: string
  imported: number
  skipped: number
}

export interface SyncResult {
  costChanges: number
  stockOuts: number
  total: number
}

export interface RunResult {
  applied?: number
  skipped?: number
  errors?: number
  [key: string]: unknown
}

// ---- Catalogue / Import list ------------------------------------------------

export interface CatalogueItem {
  id: number
  name: string
  imageUrl: string | null
  partnerId: number
  partnerName: string
  partnerCountry: string | null
  category: string | null
  categoryKey: string | null
  wholesaleNet: number | null
  rrpGross: number | null
  marginNet: number | null
  marginPct: number | null
  stock: number
  example: boolean
  inImportList: boolean
  inShop: boolean
}

export interface CatalogueFacets {
  partners: { id: number; name: string; count: number }[]
  countries: { country: string; count: number }[]
  categories: { key: string | null; label: string | null; count: number }[]
  marginBuckets: { label: string; min: number; max: number | null; count: number }[]
}

export interface CatalogueSearchResult {
  items: CatalogueItem[]
  total: number
  facets: CatalogueFacets
}

export interface ImportListItem {
  id: number
  addedAt: string
  status: 'varakozik' | 'feltoltve' | 'elvetve'
  note: string | null
  pushedProductId: number | null
  networkProduct: {
    id: number
    name: string
    sku: string
    supplierName: string
    wholesaleNet: number | null
    rrpGross: number | null
    marginNet: number | null
    marginPct: number | null
    stock: number
  }
}

export interface ImportListAddResult {
  added: number
  skipped: number
}

/** Returned by POST /api/import-list/push (no target store). */
export interface ImportListPushResult {
  pushed: number
}

/** Returned by POST /api/connect/stores/:id/push (target store specified). */
export interface ConnectStorePushResult {
  pushed: number
  failed: number
  errors: string[]
}

// ---- Store connections -------------------------------------------------------

export interface StoreConnection {
  id: number
  platform: string
  name: string
  status: 'uj' | 'domain_ok' | 'kapcsolva' | 'hiba'
  domain: string | null
  lastError: string | null
  connectedAt: string | null
  config: Record<string, unknown>
  lastSyncAt: string | null
  createdAt: string
}

// ---- Peers / P2P ------------------------------------------------------------

export interface PeerInvite {
  id: number
  code: string
  createdBy: string
  supplierId: number
  expiresAt: string
  acceptedBy: string | null
  acceptedAt: string | null
  revokedAt: string | null
  createdAt: string
}

export interface PeerLink {
  id: number
  supplierId: number
  partner: string
  createdAt: string
}

// ---- Blog -------------------------------------------------------------------

export type BlogPostStatus = 'piszkozat' | 'publikalt'
export type BlogPeriod = 'het' | 'honap'

export interface BlogPostData {
  rankedCategories?: Array<{ category: string; score: number }>
  rankedProducts?: Array<{ name: string; score: number }>
  shopsCount?: number
}

export interface BlogPost {
  id: number
  slug: string
  period: BlogPeriod
  periodStart: string
  periodEnd: string
  title: string
  summary: string
  bodyMd: string
  data: BlogPostData
  ogTitle: string | null
  publishedAt: string | null
  status: BlogPostStatus
  createdAt: string
  updatedAt: string
}

export interface BlogListResult {
  posts: BlogPost[]
  total: number
  page: number
  perPage: number
}

// ---- Haszno Menedzser types (daily reports + agent actions) ----

export type ActionType = 'felvetel' | 'levetel' | 'ar' | 'import'

export type ActionInput =
  | { type: 'felvetel'; productId: number }
  | { type: 'levetel'; productId: number }
  | { type: 'ar'; productId: number; priceGross: number }
  | { type: 'import'; networkProductId: number }

export type ActionStatus = 'javasolt' | 'vegrehajtva' | 'elutasitva' | 'hiba' | 'visszavonva'

export type ActionOrigin = 'agent' | 'autopilot' | 'jelentes' | 'kezi'

export type ReportItemKind =
  | 'ar_emelkedes'
  | 'ar_csokkenes'
  | 'trend'
  | 'hir'
  | 'keszlet'
  | 'top_eladas'
  | 'lehetoseg'

export interface AgentActionTarget {
  name: string
  sku: string | null
  imageUrl: string | null
}

export interface AgentActionPreview {
  oldPriceGross: number | null
  newPriceGross: number | null
  floorGross: number | null
  marginPct: number | null
}

export interface AgentAction {
  id: number
  action: ActionInput
  reason: string
  status: ActionStatus
  origin: ActionOrigin
  autoApproved: boolean
  reportItemId: number | null
  target: AgentActionTarget | null
  preview: AgentActionPreview | null
  error: string | null
  canUndo: boolean
  createdAt: string
  decidedAt: string | null
  executedAt: string | null
}

export interface ReportItem {
  id: number
  origin: 'rendszer' | 'agent'
  kind: ReportItemKind
  title: string
  body: string
  changePct: number | null
  keyword: string | null
  productId: number | null
  productName: string | null
  sourceName: string | null
  sourceUrl: string | null
  suggestedAction: ActionInput | null
  action: AgentAction | null
}

export interface DailyReport {
  id: number
  day: string
  headline: string
  summary: string
  items: ReportItem[]
  createdAt: string
  updatedAt: string
}

export interface DailyReportSummary {
  id: number
  day: string
  headline: string
  itemCount: number
  agentItemCount: number
}

export interface ResearchBriefFocus {
  keyword: string
  productId: number | null
  name: string
  priceGross: number | null
  marketMinGross: number | null
  trend: 'emelkedo' | 'stabil' | 'csokkeno' | null
}

export interface ResearchBrief {
  day: string
  shopFocus: ResearchBriefFocus[]
  questions: string[]
  postTo: string
}

export interface FindingInput {
  kind: ReportItemKind
  title: string
  body: string
  changePct?: number | null
  keyword?: string | null
  productId?: number | null
  sourceName?: string | null
  sourceUrl?: string | null
  suggestedAction?: ActionInput | null
}

export interface FindingsInput {
  headline?: string
  summary?: string
  items: FindingInput[]
}


// ── Module types ──────────────────────────────────────────────────────────────

export interface ModulePrice {
  moduleId: string
  priceHuf: number
  billable: boolean
}

export interface ModulePriceList {
  currency: 'HUF'
  periodDays: number
  modules: ModulePrice[]
}

export type ModuleSubscriptionStatus = 'pending' | 'active' | 'cancelled' | 'ended'

/** One row of GET /api/shop/modules/my (api/src/billing/modules.ts listShopModules). */
export interface ModuleSubscription {
  moduleId: string
  status: ModuleSubscriptionStatus | 'none' | 'trial'
  billable: boolean
  priceHuf: number
  paidThroughAt: string | null
  cancelledAt: string | null
  /** The module's menu is shown in the Haszno app. */
  inWorkspace: boolean
}

export interface ShopModuleList {
  items: ModuleSubscription[]
  monthlyTotalHuf: number
  trialEndsAt?: string | null
}

/** GET /api/agent/modules — one module with its live state and how an agent edits it. */
export interface AgentModule {
  id: string
  label: string
  summary: string
  /** Menu pages that appear in the Haszno app while the module is on. */
  menu: { path: string; label: string }[]
  home: string
  edit: { cli: string[]; mcpTools: string[]; api: string[]; firstSteps: string[] }
  on: boolean
  subscription: { status: string; billable: boolean; priceHuf: number; paidThroughAt: string | null } | null
}

export interface AgentModulesView {
  workspace: { mode: 'demo' | 'production'; modulesChosen: boolean; modules: string[] }
  trialEndsAt: string | null
  modules: AgentModule[]
  nextStep: string
}

export interface AgentModuleSwitchResult {
  moduleId: string
  status: string
  on: boolean
  message: string
  checkout?: { redirectUrl: string; orderRef: string; provider: string; amountHuf: number } | null
  manifest?: Omit<AgentModule, 'on' | 'subscription'>
  nextStep?: string | null
}

export interface ModuleActivateResult {
  status: ModuleSubscriptionStatus
  moduleId: string
  /** Message for immediately-activated (free) modules. */
  message?: string
  /** Present for billable modules (status=pending) — user must visit checkout.redirectUrl to complete payment. */
  checkout?: {
    redirectUrl: string
    orderRef: string
    provider: string
    amountHuf: number
  } | null
}

// Wire types for /api/agent/repos.
export type CodeRepo = {
  id: number
  fullName: string
  role: 'storefront' | 'backend' | 'other'
  defaultBranch: string
  mergeDeploys: boolean
  note: string
  htmlUrl: string
  createdAt: string
}

export type ReposOverview = {
  githubConnected: boolean
  githubLogin: string | null
  repos: CodeRepo[]
  policy: string
}

export type RepoTree = {
  ref: string
  truncated: boolean
  entries: { path: string; type: 'file' | 'dir'; size: number | null }[]
}

export type RepoFile = { path: string; ref: string; sha: string; size: number; content: string; truncated: boolean }
export type RepoSearchResult = { items: { path: string; htmlUrl: string }[]; total: number }
export type RepoRuns = {
  runs: { id: number; name: string; branch: string; status: string; conclusion: string | null; htmlUrl: string; createdAt: string }[]
}

export type RepoChange = {
  id: number
  repoId: number
  branch: string
  baseBranch: string
  prNumber: number
  prUrl: string
  title: string
  status: 'open' | 'merged' | 'closed'
  createdAt: string
  updatedAt: string
}

export type RepoChangeDetail = RepoChange & {
  mergeable: boolean | null
  checks: { name: string; status: string; conclusion: string | null }[]
  checksUnavailable?: boolean
  comments: { author: string; body: string; createdAt: string }[]
  files: { path: string; status: string; additions: number; deletions: number }[]
}

export type FileChange = { path: string; content: string } | { path: string; delete: true }
export type ProposeChangeInput = {
  title: string
  body?: string
  branch?: string
  baseBranch?: string
  commitMessage?: string
  draft?: boolean
  files: FileChange[]
}
export type AddCommitInput = { message: string; files: FileChange[] }

/** Response of GET /api/feeds/token. The token and the URLs that contain it are secrets. */
export interface FeedLinks {
  token: string
  urls: Record<string, string>
}
