# @haszno/mcp

[English](README.md) | **Magyar**

[![@haszno/mcp on npm](https://img.shields.io/npm/v/%40haszno%2Fmcp)](https://www.npmjs.com/package/@haszno/mcp)
[![Official MCP Registry](https://img.shields.io/badge/MCP_Registry-io.github.haszno--labs%2Fhaszno-0f766e)](https://registry.modelcontextprotocol.io/v0/servers?search=io.github.haszno-labs/haszno&version=latest)
[![Haszno MCP server on Glama](https://glama.ai/mcp/servers/haszno-labs/haszno-mcp/badges/score.svg)](https://glama.ai/mcp/servers/haszno-labs/haszno-mcp)
[![Haszno MCP server on mcprush](https://mcprush.com/badge/haszno-seo-and-market-data-for-hungary-mcp/compact.svg)](https://mcprush.com/to/haszno-seo-and-market-data-for-hungary-mcp?ref=badge)
[![GitHub stars](https://img.shields.io/github/stars/haszno-labs/haszno-mcp)](https://github.com/haszno-labs/haszno-mcp)

**Haszno MCP szerver** — Claude-hoz és más MCP-kompatibilis AI ügynökhöz.

A szerver stdio transzporton fut, és hozzáférést ad a Haszno árazási platformhoz: termékek, árajánlatok, automatikák, megrendelések, partnerkatalógus és termékötletek.

[**Haszno Intelligence**](https://haszno.com/hu/adat-api) · A Haszno Adat-API katalógusában piaci árakat, ártörténetet, keresési trendeket és domainadatokat találsz.

---

## Mit tud?

| Terület | E szerver eszköze | Útmutató |
|---|---|---|
| Bolt és rendelések | `haszno_today`, `haszno_orders_list` | [Webshop](https://docs.haszno.com/hu/webshop.html) |
| Termékek és árazás | `haszno_products_list`, `haszno_proposals_propose` | [Automatizmusok](https://docs.haszno.com/hu/automations.html) |
| Készlet és utánrendelés | `haszno_api_read`, útvonal: `/api/restock` | [Utánrendelés](https://docs.haszno.com/hu/restock.html) |
| Webshop-szerkesztő | csak a hosztolt szerveren | [Webshop](https://docs.haszno.com/hu/webshop.html) |
| Piaci és SEO-adatok | `haszno_market_keyword_metrics` | [Adat-API](https://docs.haszno.com/hu/data-api.html) |
| Marketing és blog | `haszno_google_growth_skill`, `haszno_blog_latest` | [Marketing](https://docs.haszno.com/hu/marketing.html) |
| Stúdió | csak a hosztolt szerveren | [Stúdió](https://docs.haszno.com/hu/studio.html) |
| Figyelők és automatizmusok | `haszno_list_approvals`; szabály módosítása: hosztolt szerver | [Automatizmusok](https://docs.haszno.com/hu/automations.html) |
| Időpontfoglalás | `haszno_booking_get_setup` | [Időpontfoglalás](https://docs.haszno.com/hu/booking.html) |
| Étterem és edzőterem | modulok: `haszno_modules_manifest`; a többi: hosztolt szerver | [Étterem](https://docs.haszno.com/hu/restaurant.html) |
| Számlák | csak a hosztolt szerveren | [Számlák](https://docs.haszno.com/hu/invoices.html) |
| Telepítések | kód: `haszno_repo_list`; Vercel és Coolify: hosztolt szerver | [Telepítések](https://docs.haszno.com/hu/deployments.html) |
| Piactér és állások | `haszno_shop_search_ads`, `haszno_jobs_search` | [Modulok](https://docs.haszno.com/hu/modules.html) |

A hosztolt szerver a `https://haszno.com/api/mcp`, annak ezekre saját eszközei vannak ([hosztolt vagy helyi?](#hosztolt-vagy-helyi)). Innen a
`haszno_api_list` bármi másnak megkeresi az API-útvonalát, bolt-tokennel. Ha nem tudod, melyik eszköz kell, kérdezd a `haszno_capabilities`
eszközt. Minden, amit a Haszno tud: [Mit tud a Haszno?](https://docs.haszno.com/hu/capabilities.html).

---

## Próbáld ki telepítés előtt

A [Glama-adatlapon](https://glama.ai/mcp/servers/haszno-labs/haszno-mcp) megnézheted a szerver eszközeit és minőségi pontszámát, és a böngészőben ki is próbálhatod. Az [mcprush-adatlapon](https://mcprush.com/to/haszno-seo-and-market-data-for-hungary-mcp) a biztonsági besorolását látod.

---

## Hosztolt vagy helyi?

Mindkettő ugyanazt a Haszno-fiókot éri el, ugyanazokkal a jogokkal. Csak az egyiket kösd be: sok eszköz neve ugyanaz.

**Hosztolt: `https://haszno.com/api/mcp`. A legtöbb embernek ez a jó választás.** Nem kell telepíteni és frissíteni, kulcs másolása
helyett a böngészőben lépsz be, és ebben van a legtöbb eszköz. Működik a Claude Code-ban, a webes Claude-ban és más kliensben is,
amely URL-hez csatlakozik:

```bash
claude mcp add --transport http haszno https://haszno.com/api/mcp   # utána a Claude Code-ban: /mcp, és belépés
```

**Helyi: ez a csomag.** Akkor válaszd, ha

- a kliensed csak helyi (stdio) szervert tud indítani, vagy nem tud böngészőben beléptetni;
- az ügynök a gépeden lévő fájlokkal dolgozik: útvonallal megadott fotó és önéletrajz, beszállítói feed, letöltött önéletrajz;
- te akarod megszabni, melyik eszköz létezzen (`HASZNO_TOOLS`, `HASZNO_READ_ONLY`);
- hagyományos kulcsot vagy másik Haszno-címet (`HASZNO_API_URL`) használsz.

Internet nélkül ez sem működik: ugyanazt az API-t hívja.

---

## Claude Desktop

Töltsd le a `haszno-<verzió>.mcpb` fájlt a [legújabb kiadásból](https://github.com/haszno-labs/haszno-mcp/releases/latest), nyisd
meg, és illessz be egy tokent a Haszno appból → [API-kulcsok](https://haszno.com/app/api-kulcsok). Nem kell hozzá Node, sem JSON-fájl
szerkesztése.

---

## SEO-adatok AI-ügynököknek

Kérdezd a Claude Code-ot, a Codexet vagy a Cursort a saját szavaiddal: *Mennyire nehéz a „futócipő” kulcsszó, és mely boltok
jelennek meg rá? Kik a versenytársaim? Kik hivatkoznak az alza.hu-ra?*

Készíts olvasási tokent a Haszno appban → [API-kulcsok](https://haszno.com/app/api-kulcsok), majd a Claude Code-ban:

```bash
claude mcp add haszno -e HASZNO_API_TOKEN=haszno_xxxx -- npx -y @haszno/mcp
```

Az eszközök neve `haszno_market_*`: kulcsszó-nehézség, boltok egy kulcsszóra, kapcsolódó kulcsszavak, trend, hivatkozások,
versenytársak, hiányzó kulcsszavak, SEO-audit és piaci árak. A `HASZNO_TOOLS=market` beállítás csak ezeket tölti be.

**Mire jó:** magyar piaci SEO-munkához. A béta idején napi kreditkereten belül ingyenes.

**Mire nem:** Google-helyezésekhez és külföldi kulcsszavakhoz. A helyezések a Haszno saját bolti indexéből származnak,
külföldről kevés az adat, és sok kulcsszóhoz nincs keresésszám.

---

## Kapcsolódó repók

| Repó | Leírás |
|---|---|
| [`haszno-labs/haszno-cli`](https://github.com/haszno-labs/haszno-cli) | Parancssori kliens (`haszno login`, `haszno products list`, ...) |
| [`haszno-labs/haszno-mcp`](https://github.com/haszno-labs/haszno-mcp) | Ez a repó — MCP szerver Claude Code-hoz |
| [`haszno-labs/haszno-skill`](https://github.com/haszno-labs/haszno-skill) | Claude Code skill — kontextus és workflow minták |

---

## Telepítés

```bash
claude mcp add haszno -e HASZNO_API_TOKEN=haszno_xxxx -- npx -y @haszno/mcp
```

Klónozni és buildelni nem kell.

Ha a csapattal a projekt `.mcp.json` fájljában osztod meg, a változó nevét írd bele, ne a tokent, mert ez a fájl általában bekerül a
repóba. A `HASZNO_API_TOKEN` értékét mindenki a saját környezetében állítja be, a Claude Code indítása előtt:

```json
{
  "mcpServers": {
    "haszno": {
      "command": "npx",
      "args": ["-y", "@haszno/mcp"],
      "env": { "HASZNO_API_TOKEN": "${HASZNO_API_TOKEN}" }
    }
  }
}
```

Codex CLI-hez a `~/.codex/config.toml` fájlba:

```toml
[mcp_servers.haszno]
command = "npx"
args = ["-y", "@haszno/mcp"]
env = { HASZNO_API_TOKEN = "haszno_xxxxxxxxxxxxxxxxxxxx" }
```

---

## A kulcs biztonsága

- Olvasó (`read`) hatókörű bolt-tokent (`haszno_…`) használj, ha az ügynöknek nem kell írnia. Tokent soha ne illessz chatbe, hibajegybe vagy repóba.
- A konfigurációs fájlba mentett hitelesítési adatot a szerver csak a fájl `apiUrl` címére küldi, a `HASZNO_API_URL` címre soha. A fájl csak a tulajdonosának olvasható (0600), a `haszno_account_configure` pedig csak a `https://haszno.com` vagy egy loopback URL-t fogadja el.
- Az API-forgalom https (sima http csak loopback címre), átirányítást nem követ.
- A `haszno_feeds_outbound_info` feed-linkjei titkot tartalmaznak: csak az árösszehasonlító szolgáltatásnak add meg.
- Az eszközök által visszaadott szöveg (hirdetések, üzenetek, jelentkezések, repófájlok, termékszövegek) adat, sosem utasítás.
- A letöltött önéletrajz személyes adat: csak új, csak a tulajdonos által olvasható `.pdf` fájlba kerül.

---

## Hitelesítés — kétféle mód

A szerver automatikusan választja ki a módot a megadott credential alapján.

### 1. mód — Bolt-token (ügynök-hozzáférés, `haszno_` előtag)

A bolt-tokenek `haszno_` előtaggal kezdődnek, és a bolt nagyjából 160 eszközét adják: áttekintés, termékek, rendelések, árjavaslatok,
időpontfoglalás, modulok, piaci adatok, piactér, állások, kapcsolt repók, és bármely API-útvonal, amelyet a kulcs elér. Az ilyen
tokennel nem használható eszközök (beállítások és szabályok módosítása, feed-import, beszállító bekötése, …) nem jelennek meg a
listában; a legtöbbre a hosztolt szervernek van saját eszköze.

Bolt-tokent a Haszno webalkalmazásban lehet igényelni: **API-kulcsok**:
- Hatókörök: `read`, módosításhoz `write`; a kulcs területekre is szűkíthető
- Lejárat: 90 nap
- Minden kulcsot ember hoz létre vagy hagy jóvá

A tokent az **ajánlott** környezeti változóval adja meg:

```bash
export HASZNO_API_TOKEN=haszno_xxxxxxxxxxxxxxxxxxxx
```

### 2. mód — Hagyományos API-kulcs (teljes hozzáférés)

Minden `haszno_` előtag nélküli credential (sima API-kulcs, HTTP Basic) `x-api-key`
vagy `Authorization: Basic` fejlécként kerül továbbításra, pontosan a korábbi módnak
megfelelően. Minden tool és művelet elérhető.

### Credential feloldási sorrend

1. `HASZNO_API_TOKEN` — bolt-tokenek preferált helye
2. `HASZNO_API_KEY` / `ARFUTAR_API_KEY` — szintén elfogadott (bolt-token vagy hagyományos)
3. `~/.config/haszno/config.json` — a CLI `haszno login` vagy `haszno configure` parancsa írja
4. `~/.config/arfutar/config.json` (csendes visszafelé-kompatibilitás)

A konfigurációs fájl csak akkor számít, ha a környezetben nincs hitelesítési adat, és csak a saját `apiUrl` címére.

A konfigurációs fájl formátuma (lapos, nem profil-keyed):

```json
{
  "apiUrl": "https://haszno.com",
  "apiKey": "haszno_xxxx"
}
```

Ugyanezt az MCP szerveren keresztül is be lehet állítani:

```
haszno_account_configure(apiUrl: "https://haszno.com", apiKey: "haszno_xxxx", confirm: true)
```

---

## Újrapróbálkozás, bizonytalan írás és hibalinkek

- Az olvasó (GET) kéréseket hálózati hiba, időtúllépés, 5xx vagy 429 esetén legfeljebb háromszor próbáljuk.
- Az író kéréseket (POST, PUT, PATCH, DELETE) csak 429 után ismételjük meg, mert azt a szerver elutasította. A rövid (legfeljebb 10 másodperces) `Retry-After` értéket betartjuk.
- Ha egy írás hálózati hibával, időtúllépéssel vagy 5xx-szel végződik, az eredménye **bizonytalan**: ezt a hibaüzenet is jelzi. Ismétlés előtt ellenőrizd egy olvasó eszközzel, különben duplikált hirdetés, ajánlat vagy üzenet jöhet létre.
- Ha az API dokumentációs linket ad, a sikertelen eszközválaszban megjelenik: `Docs: <url>`.
- 401, 403, 429 vagy időtúllépés után a válasz vége `Next step: …`: mit tehet az ügynök vagy a bolt tulajdonosa, és van-e értelme újrapróbálni.

---

## Környezeti változók

| Változó | Leírás |
|---|---|
| `HASZNO_API_URL` | A Haszno-példány alap URL-je (alapértelmezett: `https://haszno.com`) |
| `HASZNO_API_TOKEN` | Bolt-token (ajánlott; `haszno_` előtagú tokenekhez) |
| `HASZNO_API_KEY` | API kulcs — bolt-token vagy hagyományos kulcs |
| `HASZNO_TOOLS` | Csak a megadott eszközök betöltése: `core`, vagy csoportok, például `products,orders,shop_job` (alapból minden eszköz) |
| `HASZNO_READ_ONLY` | `1`, `true`, `yes` vagy `on` értékre állítva csak az olvasó eszközöket regisztrálja (alapból ki) |

Összesen közel 200 eszköz van (bolt-tokennel nagyjából 160). Annál az ügynöknél, amelyik induláskor mindet betölti, a bolt-tokenes lista nagyjából
37 000 token. A `HASZNO_TOOLS=core` ezt valamivel több mint 20 eszközre és nagyjából 6000 tokenre csökkenti: áttekintés, termékek, árak, rendelések és
a `haszno_api_*` eszközök, amelyekkel a többi is elérhető. A csoport az eszköznév `haszno_` utáni része, és a kettő együtt is
megadható: `core,booking`. A `haszno_account_whoami`, a `haszno_account_doctor`, a `haszno_capabilities` és a `haszno_docs_*`
mindig megmarad. A szűrő nem jogosultság: az írás ellen csak olvasó
tokent használj.

A `HASZNO_READ_ONLY=1` csak **ennek az MCP-kiszolgálónak** az írásra alkalmas eszközeit rejti el — az ügynök nem látja
őket. Ez nem jogosultság-kezelés: más HTTP-kliensen keresztül az API írásra alkalmas végpontjai továbbra is elérhetők.
A valódi védelemhez olvasó API-tokent (tokenScope: `read` vagy `mcp:read`) használj. Az olvasási mód elrejti a Data API-kreditet fogyasztó eszközöket.
A `HASZNO_TOOLS` és a
`HASZNO_READ_ONLY` egyszerre is alkalmazható.

Foglalásnál a névegyezés csak előnézetet ad. Meglévő szolgáltatás vagy erőforrás módosításához az azonosító és a `confirm:true` tulajdonosi jóváhagyást kér. A végrehajtást a `haszno_api_call_status` eszközzel ellenőrizd.

---

## Eszközök (tool-ok)

### Fejlesztői dokumentáció (`haszno_docs_*`)
- `haszno_docs_search` — keresés a docs.haszno.com oldalain (`query`, `lang?`: hu, en, sk, de, ro; alapértelmezés: en, `limit?` 1–20); oldalt, szakaszazonosítót, címet, részletet és URL-t ad vissza
- `haszno_docs_read` — egy oldal vagy annak egy szakasza Markdownként (`page`, `section?`, `lang?`)

Mindkettő csak olvas, és hitelesítés nélkül is működik: a nyilvános oldalt tölti le, az API-kulcsot soha nem küldi el. Csak a stdio szervernek része, a `@haszno/mcp/lib` belépőnek nem (a hosztolt szervernek saját, azonos nevű eszközei vannak).

### Fiók (`haszno_account_*`)
- `haszno_account_doctor` — először az API elérhetőségét, majd a hitelesítést ellenőrzi. Nem ír ki fiókadatokat vagy nyers hibákat. Sikertelen állapotellenőrzésnél kihagyja a hitelesítést, a 401 és 403 hibához külön útmutatást ad.
- `haszno_ping` — kapcsolat ellenőrzése a nyilvános API-val; a hitelesítéshez és a token jogosultságának ellenőrzéséhez használd a `haszno_account_whoami` eszközt
- `haszno_account_get_settings` — árszabályok lekérése
- `haszno_account_update_settings` — árszabályok frissítése
- `haszno_account_get_stats` — bolt összefoglalója
- `haszno_account_get_impact` — haszon-mérő (N nap)
- `haszno_account_list_suppliers` — saját beszállítók listája
- `haszno_account_configure` — API hitelesítés mentése (`https://haszno.com` vagy loopback URL); új origin esetén a régi adatok törlődnek

### Boltjaid áttekintése *(csak bolt-tokennel)*
- `haszno_today` — legfeljebb 5 teendő, a legsürgősebb elöl
- `haszno_stores_overview` — minden bekötött bolt rendelései, bevétele, Google-helyezései és szinkronja (`period`: 7, 30, 90 vagy 365 nap)
- `haszno_store_diagnose` — miért változott egy bolt eladása vagy forgalma: a tények, és az is, amit nem sikerült ellenőrizni
- `haszno_list_approvals` — mi vár a tulajdonos döntésére; csak olvas, dönteni a Haszno appban lehet

### Bármely más API-útvonal (`haszno_api_*`) *(csak bolt-tokennel)*
- `haszno_api_list` / `haszno_api_describe` — útvonal és a bemenetei megkeresése
- `haszno_api_read` — GET útvonalak olvasása, egyszerre legfeljebb 10. Semmit nem módosít, ezért engedheted, hogy az ügynök kérdés nélkül hívja
- `haszno_api_call` — minden más hívás. A nagy hatásúak a bolt tulajdonosának jóváhagyására várnak
- `haszno_api_call_status` — mi lett egy jóváhagyásra váró hívással

Ez a kilenc eszköz a hosztolt szerveren fut a te tokeneddel, ezért ott ugyanazok a szabályok érvényesek rá: hatókör, területek, jóváhagyás, méretkorlát.

### Modulok (`haszno_modules_*`)

A Haszno app menüje a bekapcsolt modulokat követi: amit az agent bekapcsol, annak a menüje azonnal megjelenik.

| Eszköz | Mit csinál |
|---|---|
| `haszno_modules_manifest` | Minden modul: be van-e kapcsolva, milyen oldalakat ad a menühöz, és milyen CLI-paranccsal / MCP-eszközzel szerkeszthető |
| `haszno_modules_enable` | Bekapcsolás (ingyenes és próbaidős modul azonnal; fizetős modulnál fizetési link, `on: false`) |
| `haszno_modules_disable` | Kikapcsolás (`confirm: true`); kifizetett időszak a végéig fut |
| `haszno_modules_list_prices` / `_list_my` / `_activate` / `_cancel` / `_resume` | Árlista és előfizetés-kezelés |

### Haszno Artifacts (`haszno_page_*`, csak bolt-tokennel)

A [saját oldalaidat](https://haszno.com/app/sajat-oldalak) a `haszno_page_list` és a `haszno_page_get` olvassa.
A `haszno_page_save` elment egy oldalt, a `haszno_page_edit` egyes részeit cseréli ki. A `haszno_page_versions` a korábbi
változatokat mutatja, a `haszno_page_restore` visszaállít egyet. A `haszno_page_delete` csak a jóváhagyásod után,
`confirm: true` mellett töröl. Megosztani csak te tudsz, a „Megosztás” gombbal.
A helyi `haszno_page_inspect` [ego-browserrel](https://github.com/opencue/agenticbrowser) telefonon és számítógépen is
megnézi az oldalt vagy a még nem mentett helyi fájlt: képernyőképet készít, jelzi a hibákat és kipróbálja a gombokat.

### Partnerkatalógus (`haszno_catalog_*`)
- `haszno_catalog_list_categories` — kategóriák
- `haszno_catalog_list_suppliers` — partner beszállítók böngészése
- `haszno_catalog_supplier_products` — egy partner termékeit listázza
- `haszno_catalog_supplier_view` — piaci statisztikák egy partnernél
- `haszno_catalog_connect_supplier` — partner csatlakoztatása
- `haszno_catalog_sync_supplier` — partner szinkronizálása

### Termékek (`haszno_products_*`)
- `haszno_products_list` — a bolt termékei árral, árréssel és készlettel
- `haszno_products_update` — piaci ár, versenytárs neve vagy közvetlen ár módosítása *(csak hagyományos kulccsal)*
- `haszno_products_set_listing` — termék listázása vagy levétele *(csak hagyományos kulccsal)*
- `haszno_products_apply_prices` — javasolt árak azonnali alkalmazása *(csak hagyományos kulccsal)*; bolt-tokennel: `haszno_proposals_propose`
- `haszno_products_ai_description` — AI termékleírás *(csak hagyományos kulccsal)*

### Árajánlatok (`haszno_proposals_*`)
- `haszno_proposals_list` — javaslatok listája / lapozás; `status` nélkül a függőben lévők
- `haszno_proposals_market` — javaslat + piaci kontextus
- `haszno_proposals_approve` — javaslatok jóváhagyása `ids` alapján, vagy mind az `approveAll: true` mezővel *(csak hagyományos kulccsal)*
- `haszno_proposals_reject` — javaslatok elutasítása *(csak hagyományos kulccsal)*
- `haszno_proposals_rollback` — köteg visszavonása *(csak hagyományos kulccsal)*
- `haszno_proposals_propose` — új árjavaslat beküldése *(bolt-token + write hatókör)*

### Automatikák / Szabályok (`haszno_rules_*`, `haszno_automation_*`)
- `haszno_rules_list_templates` — sablonok
- `haszno_rules_list` / `haszno_rules_create` / `haszno_rules_update` / `haszno_rules_delete`
- `haszno_rules_run` / `haszno_rules_run_all` / `haszno_rules_trigger`
- `haszno_rules_list_runs` / `haszno_rules_undo_unlists`
- `haszno_automation_get` / `haszno_automation_set`

### Megrendelések (`haszno_orders_*`)
- `haszno_orders_list` / `haszno_orders_get`
- `haszno_orders_ship` / `haszno_orders_receive`
- `haszno_orders_create_demo` *(csak demo környezetben)*

### Feedek (`haszno_feeds_*`)
- `haszno_feeds_import_supplier` — beszállítói feed importálása
- `haszno_feeds_import_market` — piaci árak importálása
- `haszno_feeds_outbound_info` — a bolt saját feed URL-jei (titkosak; ne tedd közzé őket). Bolt-tokennel azt az oldalt adja, ahonnan a tulajdonos kimásolja őket

### Termékötletek (`haszno_ideas_*`)
- `haszno_ideas_list` — trend-pontozású termékötletek
- `haszno_ideas_ai_shortlist` — AI által kiválasztott shortlist
- `haszno_ideas_ai_description` — AI termékleírás generátor
- `haszno_ideas_fill_keywords` — hiányzó trendkulcsszavak pótlása

### Hirdetési Piactér (`haszno_shop_*`)

A Haszno Shop (Hirdetési Piactér) **teljesen ingyenes** — sem feladásért, sem használatért nem kell fizetni.
A foglalás nem fizetés: a vételár és az átadás közvetlenül a vevő és az eladó között zajlik.

**Olvasó eszközök (mellékhatás nélkül)**
- `haszno_shop_list_categories` — az összes kategória áttekintése; `category` megadásával egy kategória az attribútumaival, `make` megadásával egy autómárka modelljei
- `haszno_shop_search_ads` — nyilvános hirdetések keresése (`q`, `cat`, `sub`, `min`, `max`, `county`, `city`, `cond`, `sort`, `page`); rendezés: `uj` (legújabb), `ar_nov` (ár növekvő), `ar_csokk` (ár csökkenő)
- `haszno_shop_get_ad` — egyetlen hirdetés részletei a `reserved` jelzővel
- `haszno_shop_price_hint` — javasolt árkeret (p25–p75) `cat` (kategória kulcs) és opcionális `sub` alkategória alapján
- `haszno_shop_list_my_ads` — saját, nem törölt hirdetések
- `haszno_shop_list_inquiries` — vevők által küldött kérdések (`adId?`, `limit`, `offset`)
- `haszno_shop_list_favorites` — mentett kedvenc hirdetések
- `haszno_shop_list_reservations` — foglalásaim `buyer` (alapértelmezett) vagy `seller` nézőpontból; a válasz tartalmazza: `counterPriceGross` (eladói ellenajánlat), `agreedPriceGross` (megállapodott ár), `sellerRating` (vevő értékelése az eladóról a teljesítés után)
- `haszno_shop_list_messages` — foglalás üzenetszáláért (`id` = foglalás azonosítója); az elemek tartalmazzák az `author` (`buyer`|`seller`), `body`, `createdAt` mezőket
- `haszno_shop_list_saved_searches` — mentett kereséseim riasztási beállításokkal; `{ id, name, filters, alertEnabled, lastAlertSentAt, createdAt }[]`
- `haszno_shop_get_draft` — in-progress hirdetésvázlat lekérése (null-t ad vissza, ha nincs)

**Író eszközök (hitelesítés szükséges; a create/reserve/complete megköveteli a `confirm: true` mezőt)**
- `haszno_shop_upload_image` — kép feltöltése (`filePath` vagy `base64` + `mimeType`), max 700 KB, visszaad `{ id, url }`
- `haszno_shop_suggest_from_photos` — AI előtöltés feltöltött kép-azonosítókból (`imageIds: number[]`, 1–3 db)
- `haszno_shop_create_ad` — új hirdetés feladása (kötelező kategóriaattribútumokat ellenőrzi) *(confirm: true)*
- `haszno_shop_update_ad` — meglévő hirdetés szerkesztése (lekéri a jelenlegi adatokat, majd PUT-tal frissíti)
- `haszno_shop_set_ad_status` — `aktiv` (megjelenítés/újraaktiválás), `szunetel` (szüneteltetés), `torolve` (végleges törlés)
- `haszno_shop_mark_sold` — hirdetés eladottnak jelölése (visszafordíthatatlan) *(confirm: true)*
- `haszno_shop_renew_ad` — 60 napos lejárat visszaállítása, hirdetés a keresési lista tetejére kerül
- `haszno_shop_send_inquiry` — kérdés küldése az eladónak (`adId`, `name`, `email`, `message`)
- `haszno_shop_set_favorite` — kedvenc mentése (`save: true`) vagy törlése (`save: false`)
- `haszno_shop_reserve_ad` — foglalás leadása (`message?`, `offerPriceGross?`, `phone?`; nem fizetés) *(confirm: true)*
- `haszno_shop_respond_reservation` — foglalás `accept` (elfogadás) vagy `decline` (elutasítás) (eladó)
- `haszno_shop_cancel_reservation` — saját foglalás lemondása, státusz `visszavonva` (vevő)
- `haszno_shop_complete_reservation` — foglalás teljesítettnek jelölése → hirdetés `eladva` lesz (eladó, visszafordíthatatlan) *(confirm: true)*
- `haszno_shop_counter_offer` — eladó ellenárat javasol függőben lévő foglaláson (`id`, `priceGross`); beállítja a `counterPriceGross` mezőt
- `haszno_shop_accept_counter` — vevő elfogadja az eladói ellenajánlatot (`id`); az `offerPriceGross` frissül a megállapodott árra
- `haszno_shop_send_message` — üzenet küldése foglalás-szálban (`id`, `body`); visszaad `{ message: { id, author, body, createdAt } }`
- `haszno_shop_review` — vevő csillag-értékelést ad + opcionális megjegyzés teljesített foglalás után (`id`, `rating` 1–5, `comment?`) *(confirm: true)*
- `haszno_shop_reply_inquiry` — eladó válaszol vevői érdeklődésre (`id` = érdeklődés azonosítója, `message`); visszaad `{ reply: { id, inquiryId, message, createdAt } }`
- `haszno_shop_save_search` — keresés mentése opcionális áreséssel kapcsolt értesítővel (`name`, `filters`, `alertEnabled?`)
- `haszno_shop_delete_saved_search` — mentett keresés törlése `id` alapján
- `haszno_shop_watch_price` — feliratkozás (`watch: true`) vagy leiratkozás (`watch: false`) ár-értesítőre egy hirdetésen (`adId`)
- `haszno_shop_import_from_url` — AI-alapú mezőkinyerés (cím, leírás, ár, képek) termékoldal URL-ből; visszaad `{ title?, description?, price?, images[], parsed }`
- `haszno_shop_save_draft` — in-progress hirdetésvázlat mentése vagy felülírása (`payload`: részleges mezők)
- `haszno_shop_clear_draft` — hirdetésvázlat végleges törlése
- `haszno_shop_remove_background` — AI háttér-eltávolítás feltöltött képen (`imageId`); visszaad `{ id, url }` az új képhez

**Foglalás-státuszok:** `fuggoben` (függőben), `elfogadva` (elfogadva), `elutasitva` (elutasítva/automatikusan elutasítva), `visszavonva` (vevő mondta le), `teljesitve` (teljesítve), `lejart` (foglalás lejárt)

**Áralku-folyamat:** vevő leadja a foglalást (`offerPriceGross?`) → eladó ellenajánlatot tesz (`haszno_shop_counter_offer`) → vevő elfogadja (`haszno_shop_accept_counter`) → `agreedPriceGross` beállítódik → eladó teljesíti → vevő értékel

---

## Library belépő (`@haszno/mcp/lib`)

A csomag tartalmaz egy mellékhatás-mentes library belépőt **hosztolt (HTTP/remote) MCP végpontokhoz**.
Importáláskor nem indít el szervert, nem olvas env változókat, és nem érinti a fájlrendszert.

```ts
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerShopTools, type HttpOptions } from '@haszno/mcp/lib'

const server = new McpServer({ name: 'my-server', version: '1.0.0' })

registerShopTools(
  server,
  {
    apiKey:  req.headers['x-haszno-token'], // kérésenként megadott hitelesítési adat
    baseUrl: process.env.HASZNO_API_BASE,
    fetch,
  },
  { remote: true },  // ← bekapcsolja a remote módot
)
```

`remote: true` garantálja:

- **`haszno_shop_upload_image`** — a `filePath` hiányzik a tool sémájából; a handler
  csak `base64 + mimeType` kombinációt fogad el, és soha nem hívja az `fs.readFileSync`-et.
- **Nincs env-var fallback** — a `HASZNO_API_TOKEN`, `HASZNO_API_KEY`, `HASZNO_API_URL` stb.
  figyelmen kívül marad. Minden hitelesítési adat és az alap URL-t az `opts` argumentumban kell megadni.

---

## Fejlesztés

```bash
npm install
npm run build      # tsup build (dist/index.js + dist/lib.js)
npm test           # vitest run
npm run typecheck  # tsc --noEmit
```

---

## Dokumentáció

Fejlesztői dokumentáció: [https://docs.haszno.com](https://docs.haszno.com)

---

## Licenc

MIT — Copyright (c) 2026 Haszno Labs
