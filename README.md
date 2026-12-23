# @haszno/mcp

**English** | [Magyar](README.hu.md)

**Haszno MCP Server** — for Claude and other MCP-compatible AI agents.

SEO and market data for Hungary (keywords, backlinks, competitors, site audits, prices), plus the products, pricing, orders and supplier catalog of your own Haszno shop. This package runs on stdio; Haszno also hosts a server at `https://haszno.com/api/mcp`.

[**Haszno Intelligence**](https://haszno.com/en/adat-api) · Explore market prices, price history, search trends and domain data in the Haszno Data API catalogue.

---

## SEO data for AI agents

Ask Claude Code, Codex or Cursor in plain words:

- *How hard is it to rank for "futócipő" in Hungary, and which shops appear for it?*
- *Who are the competitors of my webshop, and which keywords do they have that I don't?*
- *Which sites link to alza.hu?*

Create a read token in the Haszno app → [API keys](https://haszno.com/app/api-kulcsok), then in Claude Code:

```bash
claude mcp add haszno -e HASZNO_API_TOKEN=haszno_xxxx -- npx -y @haszno/mcp
```

`HASZNO_TOOLS=market` loads only these tools:

| Tool | What it returns |
|---|---|
| `haszno_market_keyword_metrics` | Keyword difficulty and, where known, monthly search demand |
| `haszno_market_keyword_results` | Webshops that appear for a keyword |
| `haszno_market_related_keywords`, `haszno_market_keyword_trend` | Related phrases; weekly Google Trends interest |
| `haszno_market_domain_keywords`, `haszno_market_domain_overview` | Keywords and overview of a domain |
| `haszno_market_backlinks` | Referring domains and link rank (Common Crawl) |
| `haszno_market_competitors`, `haszno_market_keyword_gap` | Competing shops and missing keywords |
| `haszno_market_site_audit`, `haszno_market_shops_by_technology` | Latest SEO audit; shops using a platform |
| `haszno_market_keyword_seasonality`, `haszno_market_keyword_history`, `haszno_market_first_place` | When it is searched; daily rankings; who may be first next |
| `haszno_market_ai_shops`, `haszno_market_ai_domain_keywords` | Webshops AI assistants recommend; where a domain is recommended |
| `haszno_market_company_profile`, `haszno_market_places` | Public profile of a company; find businesses |
| `haszno_market_prices`, `haszno_market_price_history`, `haszno_market_observed_prices` | Market prices by EAN barcode; products outside the catalogue |

**Good fit:** webshops and SEO work on the Hungarian market. During the beta it is free within a daily credit budget.

**Not a fit:** Google ranking positions, and keyword data for other countries. Positions come from Haszno's own index of
webshops, coverage outside Hungary is thin, and search volume is missing for many keywords. A 404 means "no data", not zero.
For worldwide data use a global provider.

---

## Related repos

| Repo | Description |
|---|---|
| [`haszno-labs/haszno-cli`](https://github.com/haszno-labs/haszno-cli) | Command-line client (`haszno login`, `haszno products list`, ...) |
| [`haszno-labs/haszno-mcp`](https://github.com/haszno-labs/haszno-mcp) | This repo — MCP server for Claude Code |
| [`haszno-labs/haszno-skill`](https://github.com/haszno-labs/haszno-skill) | Claude Code skill — context and workflow patterns |

Install all three at once with the **install script**:

```bash
curl -fsSL https://raw.githubusercontent.com/haszno-labs/haszno-skill/main/install.sh | bash
```

---

## Installation

### npx (once published — no cloning needed)

```bash
claude mcp add haszno -- npx -y github:haszno-labs/haszno-mcp
```

### Local install (current)

```bash
# 1. Clone
git clone https://github.com/haszno-labs/haszno-mcp ~/.haszno/haszno-mcp
cd ~/.haszno/haszno-mcp

# 2. Build
npm install
npm run build

# 3. Register with Claude Code
claude mcp add haszno -- node ~/.haszno/haszno-mcp/dist/index.js
```

---

## Authentication — two modes

The server supports two credential modes. The mode is selected automatically based on
the credential you provide.

### Mode 1 — Shop token (agent access, `haszno_` prefix)

Shop tokens start with `haszno_` and grant access to the **agent endpoints**:
read products, read orders, read and **submit** proposals. Everything else
(settings, automation rules, feeds, catalog management, …) is blocked and
returns an error immediately with no HTTP call.

Shop tokens are issued in the Haszno web app → **API-kulcsok**:
- Scopes: `read` (GET) and/or `write` (submit proposals)
- Expiry: 90 days; renewal requires human approval
- Human-only approval: the shop owner must accept each token request in the web app

Set the token with the **preferred** env var:

```bash
export HASZNO_API_TOKEN=haszno_xxxxxxxxxxxxxxxxxxxx
```

### Mode 2 — Legacy API key (full access)

Any credential that does **not** start with `haszno_` (plain API keys, HTTP Basic)
is forwarded via `x-api-key` or `Authorization: Basic` exactly as before.
All tools and operations are available.

### Credential resolution order

1. `HASZNO_API_TOKEN` — preferred for shop tokens
2. `HASZNO_API_KEY` / `ARFUTAR_API_KEY` — also accepted (shop token or legacy key)
3. `~/.config/haszno/config.json` — written by `haszno configure` in the CLI
4. `~/.config/arfutar/config.json` (silent backwards-compatibility)

Config file format (flat, not profile-keyed):

```json
{
  "apiUrl": "https://haszno.com",
  "apiKey": "haszno_xxxx"
}
```

You can also configure credentials through the MCP server itself:

```
haszno_account_configure(apiUrl: "https://haszno.com", apiKey: "haszno_xxxx", confirm: true)
```

---

## Retries, uncertain writes and error links

- Read requests (GET) are tried up to three times on a network error, timeout, 5xx or 429.
- Write requests (POST, PUT, PATCH, DELETE) are repeated only after a 429, because the server refused them. A short `Retry-After` (up to 10 s) is honoured.
- When a write ends with a network error, timeout or 5xx, its outcome is **uncertain**: the error says so. Check with a read tool before trying again, otherwise you may create a duplicate ad, offer or message.
- When the API returns a link to its documentation, the failed tool result ends with `Docs: <url>`.

---

## Environment variables

| Variable | Description |
|---|---|
| `HASZNO_API_URL` | Base URL of your Haszno instance (default: `https://haszno.com`) |
| `HASZNO_API_TOKEN` | Shop token (preferred; for `haszno_` prefixed tokens) |
| `HASZNO_API_KEY` | API key — shop token or legacy key |
| `HASZNO_TOOLS` | Load only some tool groups, for example `products,orders,shop_job` (default: every tool) |
| `HASZNO_READ_ONLY` | Set to `1`, `true`, `yes`, or `on` to register only read-only tools (default: off) |

A group is the part of the tool name after `haszno_`. All 174 tools take about 190 KB of descriptions, so a filter
saves context in agents that load every tool at the start. `haszno_account_whoami`, `haszno_account_doctor` and
`haszno_capabilities` always stay. The filter is not a permission: use a read-only token to prevent writes.

`HASZNO_READ_ONLY=1` hides the write tools of **this MCP server** so an agent never sees them. It is not a
permission: an agent with another HTTP client can still call write endpoints. For real protection, use a read-only
API token (tokenScope `read` or `mcp:read`). The `haszno_market_*` tools stay, and their calls use Data API credits. Both `HASZNO_TOOLS` and `HASZNO_READ_ONLY` apply when both are set.

---

## Tools

### Developer documentation (`haszno_docs_*`)
- `haszno_docs_search` — search docs.haszno.com (`query`, `lang?`: hu, en, sk, de, ro; default en, `limit?` 1–20); returns page, section id, title, snippet and URL
- `haszno_docs_read` — read a page or one section of it as Markdown (`page`, `section?`, `lang?`)

Both are read-only and need no credentials: they fetch the public site and never send your API key. They are part of the stdio server only, not of the `@haszno/mcp/lib` entry (the hosted server has its own tools with the same names).

### Identity & token (`haszno_account_whoami`, `haszno_auth_*`)
- `haszno_account_whoami` — returns id, email, shopId, shopName, role, **tokenScope** (read/write); works with all credential modes; recommended first call
- `haszno_auth_revoke_token` — permanently revokes the current Bearer token; Bearer only; requires `confirm: true`

### Account (`haszno_account_*`, `haszno_ping`)
- `haszno_account_doctor` — diagnose health, then authentication. Returns status and scope without identity or raw error details. A failed health check skips authentication; 401 and 403 have separate recovery guidance.
- `haszno_ping` — check public API connectivity; use `haszno_account_whoami` to verify credentials and token scope
- `haszno_account_get_settings` — fetch pricing rules
- `haszno_account_update_settings` — update pricing rules
- `haszno_account_get_stats` — shop summary
- `haszno_account_get_impact` — profit meter (N days)
- `haszno_account_list_suppliers` — list connected suppliers
- `haszno_account_configure` — save API credentials

### Supplier catalog (`haszno_catalog_*`)
- `haszno_catalog_list_categories` — browse categories
- `haszno_catalog_list_suppliers` — browse partner suppliers
- `haszno_catalog_supplier_products` — list a supplier's products
- `haszno_catalog_supplier_view` — market statistics for a supplier
- `haszno_catalog_connect_supplier` — connect a supplier
- `haszno_catalog_sync_supplier` — sync a supplier

### SEO and market data (`haszno_market_*`)
- See [SEO data for AI agents](#seo-data-for-ai-agents). Read-only; each call costs 1–2 Data API credits. A token limited to areas needs the `data` area.

### Products (`haszno_products_*`)
- `haszno_products_list` — list shop products with price, margin, stock; shop token calls `/api/agent/products` (includes `recommended.floorGross`), legacy calls `/api/products`; supports `all=true` in legacy mode
- `haszno_products_update` — update market price / competitor name / direct price override *(legacy key only)*
- `haszno_products_set_listing` — list or unlist a product *(legacy key only)*
- `haszno_products_apply_prices` — apply AI-recommended prices immediately *(legacy key only)*; shop token users: use `haszno_proposals_propose` instead
- `haszno_products_ai_description` — generate an AI product description *(legacy key only)*

### Price proposals (`haszno_proposals_*`)
- `haszno_proposals_list` — list / paginate proposals
- `haszno_proposals_market` — proposal + market context
- `haszno_proposals_approve` — approve proposals *(legacy key only)*
- `haszno_proposals_reject` — reject proposals *(legacy key only)*
- `haszno_proposals_rollback` — roll back a batch *(legacy key only)*
- `haszno_proposals_propose` — submit a new price proposal *(shop token + write scope)*

### Automation / Rules (`haszno_rules_*`, `haszno_automation_*`)
- `haszno_rules_list_templates` — rule templates
- `haszno_rules_list` / `haszno_rules_create` / `haszno_rules_update` / `haszno_rules_delete`
- `haszno_rules_run` / `haszno_rules_run_all` / `haszno_rules_trigger`
- `haszno_rules_list_runs` / `haszno_rules_undo_unlists`
- `haszno_automation_get` / `haszno_automation_set`

### Orders (`haszno_orders_*`)
- `haszno_orders_list` / `haszno_orders_get`
- `haszno_orders_ship` / `haszno_orders_receive`
- `haszno_orders_create_demo` *(demo environment only)*

### Feeds (`haszno_feeds_*`)
- `haszno_feeds_import_supplier` — import a supplier feed
- `haszno_feeds_import_market` — import market prices
- `haszno_feeds_outbound_info` — published outbound feed URLs

### Product ideas (`haszno_ideas_*`)
- `haszno_ideas_list` — trend-scored product ideas
- `haszno_ideas_ai_shortlist` — AI-curated shortlist
- `haszno_ideas_ai_description` — AI product description generator
- `haszno_ideas_fill_keywords` — fill missing trend keywords

### Daily market report + agent actions (`haszno_daily_report`, `haszno_research_brief`, `haszno_post_findings`, `haszno_list_actions`, `haszno_propose_action`)

> **Requires a shop token** (`haszno_…`): these tools call the agent API (`/api/agent/*`) and do not work with a legacy API key — create a shop token at `/app/api-kulcsok` in the Haszno web app.

| Tool | Description |
|---|---|
| `haszno_daily_report` | Get the daily market report (latest or by date). Set `list: true` for a summary of the last 30 days. Read-only. |
| `haszno_research_brief` | Get today's research brief: shop focus keywords/products with prices and trend indicators, Hungarian research questions, and the `postTo` URL to deliver findings. Read-only. |
| `haszno_post_findings` | Post research findings for today (or yesterday). Items are added to the report as `origin: 'agent'`. Max 20 items per call, 60 per day. |
| `haszno_list_actions` | List proposed and executed agent actions. Filter by status. Read-only. |
| `haszno_propose_action` | Propose an action (felvetel/levetel/ar/import) for the shop owner to review. The price floor is enforced by the server; approve/undo are always the shop owner's decision in the Haszno UI. |

> **Approve and undo are intentionally NOT tools** — they require human decision-making and are handled by the shop owner in the Haszno interface.

#### Napi kutatás — example workflow

```
// 1. Get the research brief for today
haszno_research_brief()
// → { day: "2026-11-12", shopFocus: [...], questions: [...], postTo: "/api/daily-reports/2026-11-12/findings" }

// 2. Research the market based on shopFocus and questions
// (search the web, check supplier news, etc.)

// 3. Post findings
haszno_post_findings({
  day: "2026-11-12",
  headline: "PS5 Pro ára 10%-ot emelkedett",
  items: [
    {
      kind: "hir",
      title: "PS5 Pro ára emelkedett",
      body: "A Sony bejelentette, hogy a PS5 Pro ajánlott kiskereskedelmi ára 10%-ot emelkedik 2026 decemberétől.",
      changePct: 10.0,
      keyword: "PS5 Pro",
      sourceName: "Sony Newsroom",
      sourceUrl: "https://blog.sony.com/ps5pro-price",
      suggestedAction: { type: "ar", productId: 42, priceGross: 269990 }
    }
  ]
})
// → Updated DailyReport (the shop owner sees the item and the suggested price action)

// 4. Optionally propose additional actions
haszno_propose_action({
  type: "ar",
  productId: 42,
  priceGross: 269990,
  reason: "Sony announced a 10% RRP increase; market minimum already rising."
})
// → AgentAction { status: "javasolt" } — waiting for the owner to approve
```
### Job applications (`haszno_shop_job_*`)

> **Requires a shop token** (`haszno_…`). Applying sends the user's stored CV and contact data to the advertiser — it is a write action in the user's name. Apply only to jobs that genuinely match the user's profile; never mass-apply; respect the 20/day cap; report every application back to the user. CV content and applicants' personal data are sensitive — do not share with other services or logs.

**Job board (any Haszno API token; postings from LinkedIn, Himalayas, arbeitnow, …)**
- `haszno_jobs_search` — search live postings: location (countries, remote), salary (original currency + HUF estimate), Haszno Trust Score (score, level, scam warning); filters q, country, remote, sector, withSalary, posted, trust/minTrust, sort
- `haszno_job_get` — one posting with its description and the trust-score breakdown
- `haszno_job_apply_packet` — the signed-in user's profile, saved cover letter and CV metadata, to fill the form on the posting's own site (e.g. Claude Code or Codex with a browser tool); the CV file comes from `haszno_shop_job_cv_get`
- `haszno_job_form_answers` — AI answers for the employer form's fields from the user's profile and CV (Állás Plusz)
- `haszno_job_report_application` — record the application as `kitoltve` or `bekuldve` (write token; only after the site confirmed it)
- `haszno_job_external_applications` — the user's applications to board postings

**Job-seeker (applicant) side**
- `haszno_shop_job_profile_get` — get the authenticated user's job-seeker profile (or null if none)
- `haszno_shop_job_profile_save` — create or update the job-seeker profile; consent must be true; autoApply only on explicit user request
- `haszno_shop_job_profile_update` — fill in only the given fields of the profile (the Önéletrajzom page); never changes consent or autoApply
- `haszno_shop_job_profile_sectors` — valid `desiredSectors` ids with labels
- `haszno_shop_job_cv_upload` — upload a CV as PDF (local: filePath or base64; remote: base64 only); validates %PDF- magic and 4 MB limit
- `haszno_shop_job_matches` — list active Haszno job-offer ads scored against the user's profile (excludes own ads and already-applied ads)
- `haszno_shop_job_apply` — apply for a job ad; maps error codes (auto_apply_disabled, profile_required, already_applied, 429 daily cap) to actionable messages
- `haszno_shop_job_my_applications` — list the user's submitted job applications
- `haszno_shop_job_withdraw` — withdraw a submitted application

**Advertiser (employer) side**
- `haszno_shop_job_applicants_list` — list received applications for own job ads (filter by adId, status)
- `haszno_shop_job_applicant_update` — update status ("uj", "megnezve", "behivva", "elutasitva", "felveve") and/or private employer note
- `haszno_shop_job_applicant_cv_download` — download applicant's CV PDF to a local file (local mode only; remote mode returns a web UI link)

---

### Marketplace / Shop (`haszno_shop_*`)

The Haszno Shop (Hirdetési Piactér) is **completely free** — no listing or usage fees.
Reserving is not paying: payment and handover happen directly between buyer and seller.

**Read (no side effects)**
- `haszno_shop_list_categories` — full category taxonomy (categories with `key`, `attrs` per category, `conditions`, `counties`)
- `haszno_shop_search_ads` — search public ads (`q`, `cat`, `sub`, `min`, `max`, `county`, `city`, `cond`, `sort`, `page`); sort values: `uj` (newest), `ar_nov` (price asc), `ar_csokk` (price desc)
- `haszno_shop_get_ad` — single ad detail including the `reserved` flag
- `haszno_shop_price_hint` — suggested price range (p25–p75) for a `cat` (category key) and optional `sub` subcategory key
- `haszno_shop_list_my_ads` — your own non-deleted ads
- `haszno_shop_list_inquiries` — messages buyers sent to your ads (`adId?`, `limit`, `offset`)
- `haszno_shop_list_favorites` — your saved favorite ads
- `haszno_shop_list_reservations` — your reservations as `buyer` (default) or `seller`; response includes `counterPriceGross` (seller counter-offer), `agreedPriceGross` (mutually agreed price), and `sellerRating` (buyer's rating of seller after completion)
- `haszno_shop_list_messages` — messages in a reservation thread (`id` = reservation ID); response items include `author` (`buyer`|`seller`), `body`, `createdAt`
- `haszno_shop_list_saved_searches` — your saved searches with alert settings; returns `{ id, name, filters, alertEnabled, lastAlertSentAt, createdAt }[]`
- `haszno_shop_get_draft` — fetch your in-progress ad draft (returns `null` if none exists)

**Write (require authentication; destructive actions require `confirm: true`)**
- `haszno_shop_upload_image` — upload a local file (`filePath`) or base64 image (`base64` + `mimeType`), max 700 KB, returns `{ id, url }`
- `haszno_shop_suggest_from_photos` — AI pre-fill ad fields from uploaded image IDs (`imageIds: number[]`, 1–3)
- `haszno_shop_create_ad` — post a new ad (validates required category attrs before sending) *(confirm: true)*
- `haszno_shop_update_ad` — edit an existing ad (fetches current state then PUTs merged body)
- `haszno_shop_set_ad_status` — `aktiv` (show/reactivate), `szunetel` (pause), or `torolve` (permanently delete)
- `haszno_shop_mark_sold` — mark an ad sold (irreversible) *(confirm: true)*
- `haszno_shop_renew_ad` — reset 60-day expiry and bump ad to top of search
- `haszno_shop_send_inquiry` — send a question to the seller (`adId`, `name`, `email`, `message`)
- `haszno_shop_set_favorite` — save (`save: true`) or remove (`save: false`) a favorite
- `haszno_shop_reserve_ad` — place a reservation on an ad (not a payment; `message?`, `offerPriceGross?`, `phone?`) *(confirm: true)*
- `haszno_shop_respond_reservation` — `accept` or `decline` a reservation (seller)
- `haszno_shop_cancel_reservation` — cancel your own reservation, sets status `visszavonva` (buyer)
- `haszno_shop_complete_reservation` — mark a reservation fulfilled → ad becomes `eladva` (seller, irreversible) *(confirm: true)*
- `haszno_shop_counter_offer` — seller proposes a counter-price on a pending reservation (`id`, `priceGross`); sets `counterPriceGross` on the reservation
- `haszno_shop_accept_counter` — buyer accepts the seller's counter-offer (`id`); `offerPriceGross` is updated to the agreed price
- `haszno_shop_send_message` — send a message in a reservation thread (`id`, `body`); returns `{ message: { id, author, body, createdAt } }`
- `haszno_shop_review` — buyer leaves a star rating + optional comment after a completed reservation (`id`, `rating` 1–5, `comment?`) *(confirm: true)*
- `haszno_shop_reply_inquiry` — seller replies to a buyer's inquiry (`id` = inquiry ID, `message`); returns `{ reply: { id, inquiryId, message, createdAt } }`
- `haszno_shop_save_search` — save a search with optional price-alert (`name`, `filters`, `alertEnabled?`)
- `haszno_shop_delete_saved_search` — delete a saved search by `id`
- `haszno_shop_watch_price` — subscribe (`watch: true`) or unsubscribe (`watch: false`) to price-change alerts on an ad (`adId`)
- `haszno_shop_import_from_url` — AI-extract ad fields (title, description, price, images) from a product page URL; returns `{ title?, description?, price?, images[], parsed }`
- `haszno_shop_save_draft` — save or overwrite your in-progress ad draft (`payload`: partial ad fields); returns the saved draft with `updatedAt`
- `haszno_shop_clear_draft` — permanently delete your ad draft
- `haszno_shop_remove_background` — remove the background from an already-uploaded image (`imageId`); returns a new image object `{ id, url }`

**Partner network & syndication (requires `sellerType = 'kereskedo'`)**
- `haszno_shop_partner_profile_get` — get or auto-create your partner profile; returns `{ refCode, displayName, feedJsonUrl, feedXmlUrl, embedUrl }`; first call creates it
- `haszno_shop_partner_profile_update` — update `displayName` (2–60 chars); call `haszno_shop_partner_profile_get` first if the profile may not exist yet
- `haszno_shop_partner_syndications_list` — list your active ad syndications (markup is returned without the private multiplier)
- `haszno_shop_partner_syndication_upsert` — create or update a syndicated ad listing (`adId`, `markupPct` 0–100, `markupFt` 0–50 000 000); requires `sellerType = 'kereskedo'` → 403 `seller_type_required` otherwise
- `haszno_shop_partner_syndication_remove` — stop syndicating an ad (`adId`); requires `confirm: true`

**Moderation**
- `haszno_shop_moderation_list` — list your ads currently under moderation review
- `haszno_shop_moderation_appeal` — submit an appeal for a moderation decision (`id`, `message` 10–2000 chars); requires `confirm: true`

**Reservation statuses:** `fuggoben` (pending), `elfogadva` (accepted), `elutasitva` (declined/auto-declined), `visszavonva` (cancelled by buyer), `teljesitve` (completed), `lejart` (hold expired)

**Price negotiation flow:** buyer places reservation (`offerPriceGross?`) → seller counters (`haszno_shop_counter_offer`) → buyer accepts (`haszno_shop_accept_counter`) → `agreedPriceGross` is set → seller completes → buyer reviews

### Időpontfoglalás / Booking (`haszno_booking_*`)

> **Requires a shop token** (`haszno_…`) with at least read scope. Write operations (upsert, delete, publish) require a write-scope token.
> All booking routes call `/api/agent/booking/*`.

| Tool | Confirm | Description |
|---|---|---|
| `haszno_booking_get_setup` | — | Read the full booking config: page, services, resources, hours, checklist, nextStep. **Start here.** |
| `haszno_booking_apply_setup` | `confirm:true` or `dryRun:true` | Bulk-apply setup in one call. Use `dryRun:true` first to preview, then `confirm:true` to write. |
| `haszno_booking_set_theme` | — | Partial theme update: accent, background, radius, font, logoUrl, coverUrl, headline, buttonLabel. |
| `haszno_booking_upsert_service` | — | Create or update a service (matched by name). Returns the service with its id. |
| `haszno_booking_delete_service` | `confirm:true` | Soft-delete a service by id. History is preserved. |
| `haszno_booking_upsert_resource` | — | Create or update a bookable resource (matched by name). |
| `haszno_booking_delete_resource` | `confirm:true` | Soft-delete a resource by id. |
| `haszno_booking_set_hours` | — | Replace the full weekly schedule (all days at once). |
| `haszno_booking_add_closure` | — | Add a date exception / closure (full-day or partial). |
| `haszno_booking_publish` | `confirm:true` | Publish or unpublish the booking page. Fails with 422 if checklist is incomplete. |
| `haszno_booking_list_appointments` | — | List appointments for a date range (from+to required, max 31 days). Read-only. |

#### Recommended setup workflow

```
// 1. Inspect current state and checklist
haszno_booking_get_setup()

// 2. Preview the full setup without writing
haszno_booking_apply_setup({
  dryRun: true,
  services: [{ name: "Hajvágás", durationMin: 30, priceHuf: 3000 }],
  resources: [{ name: "1-es szék" }],
  hours: { mon: [{ open: "09:00", close: "17:00" }], sat: null, sun: null },
  theme: { accent: "#0ea5e9", buttonLabel: "Foglalok" }
})
// → { dryRun: true, changes: ["Create service Hajvágás", ...] }

// 3. Show the preview to the user, get confirmation

// 4. Apply
haszno_booking_apply_setup({ confirm: true, services: [...], resources: [...], hours: {...}, theme: {...} })

// 5. Go live (only after checklist is complete)
haszno_booking_publish({ published: true, confirm: true })
```

#### Connecting to Claude Code

```bash
# Recommended — run directly from GitHub (no local clone needed)
claude mcp add haszno -- npx -y github:haszno-labs/haszno-mcp

# Then set your shop token
export HASZNO_API_TOKEN=haszno_xxxxxxxxxxxxxxxxxxxx
```

Or add to your project's `.mcp.json`:

```json
{
  "mcpServers": {
    "haszno": {
      "command": "npx",
      "args": ["-y", "github:haszno-labs/haszno-mcp"],
      "env": {
        "HASZNO_API_TOKEN": "haszno_xxxxxxxxxxxxxxxxxxxx"
      }
    }
  }
}
```

#### Connecting to Codex CLI

Add to `~/.codex/config.toml` (Codex CLI uses TOML; the `[mcp_servers.<name>]` section configures a stdio server):

```toml
[mcp_servers.haszno]
command = "npx"
args = ["-y", "github:haszno-labs/haszno-mcp"]
env = { HASZNO_API_TOKEN = "haszno_xxxxxxxxxxxxxxxxxxxx" }
```

The `command`/`args`/`env` keys are the official Codex CLI stdio transport fields (verified from the Codex CLI source, `mcp_types.rs`).

---

### MCP Resources

The server exposes one MCP resource that agents can read before calling any tool:

| URI | Description |
|---|---|
| `haszno://capabilities` | Active credential mode (`shopToken` / `legacyKey` / `basic`), which tool groups are available, what limitations apply, and the full error code map. Read this first if you are unsure which tools to call. |

---

## Library entry (`@haszno/mcp/lib`)

The package ships a side-effect-free library entry for **hosted (HTTP/remote) MCP endpoints**.
Importing it starts no server, reads no env vars, and touches no files.

```ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerShopTools, type HttpOptions } from '@haszno/mcp/lib'

const server = new McpServer({ name: 'my-server', version: '1.0.0' })

registerShopTools(
  server,
  {
    apiKey:  req.headers['x-haszno-token'], // per-request credential
    baseUrl: process.env.HASZNO_API_BASE,
    fetch,                                  // supply the runtime's fetch
  },
  { remote: true },  // ← enables remote mode
)
```

`remote: true` guarantees:

- **`haszno_shop_upload_image`** — `filePath` is absent from the tool schema; the handler
  only accepts `base64 + mimeType` and never calls `fs.readFileSync`.
- **No env-var fallbacks** — `HASZNO_API_TOKEN`, `HASZNO_API_KEY`, `HASZNO_API_URL`, etc.
  are ignored. All credentials and the base URL must come from the `opts` argument.

Peer dependencies (must be installed by the host application):

| Package | Version |
|---|---|
| `@modelcontextprotocol/sdk` | `^1.12.0` |
| `zod` | `^4.0` |

---

## Admin tools (Haszno team)

A set of tools is available exclusively to the Haszno team, exposing data from the
admin console (visit analytics, error logs, team accounts, support conversations,
background jobs, and deployments).

### Admin credential

Admin tools are **only registered** when an admin token is configured.  Admin tokens
start with `haszno_adm_`.  Set the token via environment variable or config file:

```bash
# Environment variable (highest priority)
export HASZNO_ADMIN_TOKEN=haszno_adm_…

# Or add to ~/.config/haszno/config.json
{
  "adminToken": "haszno_adm_…"
}
```

On startup the server calls `GET /api/support/admin/whoami` once to validate the
token.  If the call fails (401) or the token is absent, **no admin tools appear in
`tools/list`** and a warning is written to stderr.

If the token is read-only (`readOnly: true` or `scope: "admin:read"` from whoami),
the write tools are not registered.

### Available admin tools

| Tool | Type | Description |
|---|---|---|
| `haszno_admin_whoami` | read | Identity and permission scope of the active admin token |
| `haszno_admin_summary` | read | Visit analytics summary (by audience verdict) |
| `haszno_admin_visits` | read | Detailed visit log with filtering and pagination |
| `haszno_admin_insights` | read | Site analytics: pages, geography, paths, bots |
| `haszno_admin_errors` | read | Recorded errors grouped by failure type |
| `haszno_admin_activity` | read | Latest activity / audit log |
| `haszno_admin_team` | read | Team accounts and their status |
| `haszno_admin_conversations` | read | Support inbox list |
| `haszno_admin_conversation` | read | Full conversation with messages by ID |
| `haszno_admin_get` | read | Generic GET to `/api/support/admin/*` or `/api/admin/*` |
| `haszno_admin_jobs` | read | Available background jobs (slug, description) |
| `haszno_admin_deploy_status` | read | Current deployment status |
| `haszno_admin_run_job` | **write** | Trigger a background job by slug (`confirm: true` required) |
| `haszno_admin_deploy` | **write** | Queue a production release of `main` (`confirm: true` required) |
| `haszno_admin_request` | **write** | Generic write to `/api/support/admin/*` or `/api/admin/*` (`confirm: true` required) |

> **Important:** All admin tools are team-internal.  Never share their output with
> shop users.  The admin token is never logged or echoed in any tool output.

---

## Development

```bash
npm install
npm run build      # tsup build (emits dist/index.js + dist/lib.js)
npm test           # vitest run
npm run typecheck  # tsc --noEmit
```

---

## Documentation

Full developer docs: [https://docs.haszno.com/en/](https://docs.haszno.com/en/)

---

## License

MIT — Copyright (c) 2026 Haszno Labs

## Releases (for contributors)

Every merge that changes the published code publishes itself to npm. Before you open the pull request run `npm run bump` (fix)
or `npm run bump:minor` (new command, tool or option) and commit the result; CI fails without a new version. If another pull
request was merged first with the same version, merge `main` and bump again.
