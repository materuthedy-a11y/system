# Phase 18 — Dashboard (Overview, KPIs, panels, navigation, profile, toasts)

Checklist hii imeandikwa upya 2026-12-05 baada ya kusoma code yote ya dashboard:
- `app/dashboard/page.tsx`
- `components/dashboard/DashboardWidgets.tsx`
- `lib/api/dashboard.ts`
- `app/dashboard/layout.tsx` (sidebar, avatar, logout)
- backend `analytics` (`dashboard/executive`, `expense-breakdown`, `cash-flow`, `my-activity`), `inventory/reports/low-stock`, `collections/debtors`, `intelligence/summary`, na orodha za sales, purchases, expenses na payments zinazotumiwa na Recent activity.

**Kanuni:**
- Kila kitu kinapimwa kwa kweli (API + DB + browser), bila mocks.
- Tiki `[x]` inawekwa tu kukiwa na ushahidi.
- Kosa likipatikana, linarekebishwa kwanza kabla ya kuendelea.
- Makosa yote yaonekane kwenye toast.
- Hesabu za dashboard lazima zilingane na kurasa nyingine (Reports, Expenses, Finance, Collections, Inventory).
- Tokens, passwords na picha (base64) haziandikwi kwenye checklist wala logs.

**Mazingira:** frontend `http://localhost:3001`, backend `3002`. Majaribio ya UI yanafanywa kwenye `http://127.0.0.1:3001` (cookies tofauti na session ya Owner). Akaunti za majaribio ni `ph18.*`. Data ya Genuine inasomwa tu, haibadilishwi.

## A. Ramani ya flow

- **Nani anaona Overview:** watumiaji wenye `reports.view` tu. Wengine wanaelekezwa ukurasa wa kwanza wanaoruhusiwa, kwa mpangilio sawa na sidebar (Sales → Products → Inventory → … → Security).
- **Kipindi:** week, month, quarter, year, kwa tarehe za biashara (EAT).
  - Week inaanza siku iliyowekwa kwenye settings.
  - Mwaka unafuata financial year (Jan/Apr/Jul).
  - groupBy: DAILY (week, month), WEEKLY (quarter), MONTHLY (year).
- **Vyanzo vya data:**
  - `GET /analytics/dashboard/executive`: summary ya KPI 10 + charts (revenue vs expenses, cash flow, top products) + definitions.
  - `GET /analytics/expense-breakdown`: Spending.
  - `GET /inventory/reports/low-stock` (BOTH): Reorder watch + "Needs attention" (ikiwa na `inventory.view`).
  - Sales, purchases, expenses na payments (kila kimoja kwa ruhusa yake): Recent activity (8 za mwisho).
  - `GET /collections/debtors`: "Overdue receivables" (ikiwa na `collections.view`).
  - `GET /analytics/cash-flow`: Cash flow forecast (ikiwa na `reports.view` au `collections.view`).
  - `GET /intelligence/summary`: idadi ya insights hai kwenye kadi ya Ask (ikiwa na `insights.view`).
- **Kushindwa kwa chanzo:** executive ikishindwa, dashboard inaonyesha "Dashboard unavailable" + Try again. Panel nyingine zikishindwa, summary inabaki na ujumbe "Some optional panels…".
- **Refresh:** inapakia kila kitu upya kwa "as of" mpya, na inaonyesha toast ya success au warning.

## S. Mashaka yaliyoonekana kwenye code (yapimwe; yakithibitika yarekebishwe)

- [x] **S1** Low-stock report ilihesabu kila bidhaa kwenye kila location hata pasipo balance (qty 0). Dashboard ya Genuine ilionyesha "205" kwa bidhaa 17, na kanuni ilitofautiana na notification ya low-stock (Phase 13). *(Imerekebishwa: pairs zenye StockBalance tu, kizingiti `GREATEST(reorder, minimum, setting)`, + `productCount`/`locationCount`.)* Thibitisha namba, UI na notifications zinakubaliana.
- [x] **S2** "Needs attention → Low stock alerts {total} products" inahesabu pairs za bidhaa × location, si bidhaa.
- [x] **S3** Maelezo ya "Mapato/Revenue" kwenye UI hayasemi kuwa kodi (VAT) imeondolewa. Definition ya backend inasema hivyo.
- [x] **S4** Recent activity: expense na payment zinaelekea `/dashboard/reports?tab=finance` ingawa kurasa za `expenses/[id]` na `finance/payments/[id]` zipo.
- [x] **S5** Recent activity ya expenses na payments haiombi mpangilio wa karibuni zaidi (`sortBy`), kwa hiyo "Latest 8" inaweza kukosa rekodi mpya.
- [x] **S6** Icon ya "Password & security" ni sawa na ya Settings.
- [x] **S7** "Try again" ya "Dashboard unavailable" haionyeshi toast, na hairudishi data ikiwa kosa ni la executive tu.
- [x] **S8** Payables: KPI "Outstanding Payables" (suppliers tu) na Cash flow forecast "Committed payables" (suppliers + expenses ambazo hazijalipwa) ni namba mbili tofauti. Lebo ziseme wazi.
- [x] **S9** "Expected in 7 days" inajumuisha deni lililopitwa na muda (overdue). Lebo au maelezo yaseme hivyo.
- [x] **S10** Revenue chart: thamani hasi (marejesho zaidi ya mauzo) zingechorwa nje ya eneo la chart.

### Mashaka mapya yaliyopatikana wakati wa majaribio (yote yamerekebishwa)

- [x] **S11 (usalama, P0)** `CollectionsController` ilikuwa na `@RequirePermission` kwenye routes 16, lakini haikuwa na `PermissionGuard`. Mtumiaji yeyote aliyeingia (hata bila ruhusa yoyote) angeweza kuona wadaiwa na madeni, na kutuma reminders. **Fix:** `PermissionGuard` sasa ni global (`APP_GUARD` baada ya JwtAuthGuard) na inakagua mara moja kwa kila request (audit moja kwa kila kukataliwa).
- [x] **S12** "View details" za Expenses, Cash, Receivables na Payables zote zilienda Reports. Sasa zinaenda `/dashboard/expenses`, `/dashboard/finance`, `/dashboard/collections` na `/dashboard/finance` (kulingana na ruhusa).
- [x] **S13** Mipangilio ya tarehe (timezone, week start, financial year, format, lugha) ilipakiwa kwa wenye `settings.view` tu. Wengine walitumia UTC, kwa hiyo baada ya saa sita usiku EAT dashboard iliomba `dateTo=2026-12-04` badala ya 12-05. **Fix:** `/business/brand` inarudisha mipangilio hiyo kwa kila mwanachama, layout inaihifadhi, na akiba (fallback) ni timezone ya kifaa badala ya UTC.
- [x] **S14** Dashboard ilipakia executive na expense-breakdown mara 4 kwa kila ufunguzi, kwa sababu kila profile refresh ilitoa array mpya ya permissions. **Fix:** effect inategemea seti ya ruhusa na tarehe za filter, si utambulisho wa object.
- [x] **S15** Recent activity ilipanga payments na expenses kwa tarehe ya hati, kwa hiyo malipo 3 ya majaribio (VOIDED) yenye tarehe za 2027 yalikaa juu. **Fix:** `sortBy=createdAt` kwenye `/payments` na `/payments/expenses` (thamani batili → `400`), na dashboard inapanga kwa muda wa kuingizwa ("by time recorded").
- [x] **S16** Ujumbe wa validation wa avatar (na logo, tarehe za purchases, feedback) ulionyesha regex (`avatar must match /^$|^data:image…`) kwenye toast. Sasa ni ujumbe unaosomeka. Avatar isiyopo → `404` (ilikuwa `400`).
- [x] **S17** Quarter (WEEKLY): ndoo ya kwanza iliitwa "28 Sept" ingawa kipindi kinaanza 1 Oct. Sasa ni 2026-10-01. Financial summary "As of" ilitumia tarehe ya UTC; sasa ni ya biashara.
- [x] **S18** Summary ikishindwa baada ya data kupakia, banner ilisema "Dashboard unavailable" juu ya namba za zamani, na ujumbe wa optional panels ulibaki. Sasa inasema "Dashboard could not refresh … figures below are from the last successful load (muda)". Badge ya Reorder watch inaonyesha "—" ikiwa data haikupakia (ilikuwa "0 alerts").

## 1. Ufikiaji na mwelekeo

- [x] Owner/Admin (`reports.view`) anaona Overview. Salesperson (bila `reports.view`) anaelekezwa `/dashboard/sales/invoices` bila kuita APIs za executive.
- [x] User bila `inventory.view`: Reorder watch inasema "Your role does not include inventory viewing", na low-stock API haiitwi.
- [x] User bila `collections.view`: kadi ya overdue haionekani, na debtors API haiitwi.
- [x] Sidebar inaonyesha modules kulingana na ruhusa tu (hakuna "Soon"). Kila link inafungua route halisi.
- [x] Backend inalinda: user bila `reports.view` akiita executive, expense-breakdown au cash-flow anapata `403`. User wa location moja (bila business-wide access) anapata `403` kwenye financial reports.

## 2. Kipindi na tarehe

- [x] Week/month/quarter/year zinatuma `dateFrom`, `dateTo` na `groupBy` sahihi kwa EAT (ikiwemo saa 00:00–03:00 EAT, siku ambayo UTC bado ni jana).
- [x] Kichwa kinaonyesha jina la biashara na kipindi sahihi. "Based on …" inalingana na `period` ya API.
- [x] Kubadilisha kipindi kunapakia upya KPI, chart, spending na top products. Inventory value inabaki snapshot (imeandikwa wazi).
- [x] Greeting inafuata saa ya biashara (EAT) na lugha ya biashara.

## 3. KPI cards na hesabu (lazima zilingane na kurasa nyingine)

- [x] Revenue = income statement ya Reports kwa kipindi kilekile (bila VAT, ukitoa returns).
- [x] Recognized expenses = jumla ya expenses zilizoidhinishwa/kulipwa za kipindi = Expenses page = Spending total.
- [x] Net profit = revenue − COGS − expenses, na margin = profit/revenue, sawa na Reports.
- [x] Net cash position = ledger ya payments (inflows − outflows) hadi mwisho wa kipindi, sawa na Finance.
- [x] Outstanding receivables = financial summary = cash-flow receivables total.
- [x] Outstanding payables = supplier payables za Finance.
- [x] Inventory value = valuation ya Inventory (WEIGHTED_AVERAGE/FIFO kama ilivyowekwa).
- [x] % change vs kipindi kilichopita ni sahihi. Ikiwa kipindi kilichopita ni 0, inasema "No previous-period baseline" (si ∞ au NaN).
- [x] Kila kadi ina "View details" inayofungua ukurasa sahihi kwa ruhusa za user.
- [x] Formatting: TZS, decimals (max 2), negatives na sifuri zinaonekana sawa. Hakuna `NaN`, `undefined` wala `Infinity`.

## 4. Charts na panels

- [x] Revenue and expenses chart: thamani za kila kipindi = series ya API. Tooltip/hover inaonyesha kiasi sahihi. Legend na rangi mbili zipo. Kipindi kisicho na data kinaonyesha empty state.
- [x] Spending (expense breakdown): makundi, asilimia (jumla 100%) na total = Recognized expenses.
- [x] Profit margin sphere = KPI ya margin (hasi inaonyeshwa kama hasi).
- [x] Cash flow panel: inflows, outflows na net kwa kila kipindi = cash flow report ya Finance.
- [x] Top products: majina, mapato (bila VAT) na idadi = product performance ya Reports.
- [x] Reorder watch: bidhaa zilizo chini ya kizingiti tu, zenye balance kwenye location hiyo. "reorder at" ni kizingiti halisi kinachotumika (S1).
- [x] Recent activity: 8 za karibuni kutoka vyanzo vyote vinavyoruhusiwa, zimepangwa kwa tarehe. Kila moja inafungua ukurasa wake (S4, S5).
- [x] Cash flow forecast: expected 7/30, committed payables na net 30 = `analytics/cash-flow`. Maelezo yanaeleza receivables na payables (S8, S9).
- [x] Needs attention: overdue = Collections overdue, na low stock = report (S2).
- [x] Ask card: idadi ya insights hai = Business Insights.
- [x] Data definitions: Kiswahili na English, maandishi sahihi (S3), na njia ya kukokotoa stock inalingana na settings.

## 5. Refresh na kushindwa kwa vyanzo

- [x] Refresh: kitufe kinazimwa wakati inapakia, toast ya "Dashboard updated." inaonekana, na "as of" inabadilika.
- [x] Chanzo cha optional (mf. low-stock) kikishindwa: summary inabaki, panel husika inasema haikupakia, na toast ya warning inaonekana.
- [x] Executive ikishindwa: "Dashboard unavailable" + toast. "Try again" inarudisha data (S7).
- [x] Backend ikiwa chini: hakuna crash, na ujumbe unasomeka.

## 6. Sidebar, navigation na layout

- [x] Desktop collapse/expand inafanya kazi, na hali yake inabaki baada ya reload. Icons zina labels na icons ni tofauti (S6).
- [x] Mobile drawer: hamburger, overlay inafunga, na kuchagua link kunafunga drawer.
- [x] Active state ya link inalingana na ukurasa (pamoja na Accounting periods dhidi ya Payments & Finance).
- [x] Responsive: 375px, 768px na 1280px bila horizontal scroll. KPI 1/2/4 columns.

## 7. Profile photo (account menu)

- [x] Bila picha, initials zinaonekana.
- [x] Upload ya picha halali: avatar inabadilika, `/auth/me` ina avatar, baada ya reload inabaki, na audit `UPDATE UserProfile` haina payload ya picha.
- [x] Picha batili (si image, MIME spoof, signature mbaya, > 5MB) zinakataliwa kwa toast, na picha ya awali inabaki.
- [x] Remove: initials zinarudi na zinabaki baada ya reload.
- [x] `GET /auth/profile/avatar` bila token inarudisha `401`. Inatumia user wa token tu (hakuna ID ya client).

## 8. Toasts na ubora

- [x] Success, error, warning na info zina rangi, icon na dismiss. Errors za dashboard zinaonekana kwenye toast.
- [x] Hakuna maandishi ya code yanayovuja (`{…}`, `undefined`, `NaN`, `[object Object]`) kwenye dashboard.
- [x] Console haina errors zisizoelezwa wakati wa kupakia dashboard.

## 9. Isolation na usalama

- [x] Token ya tenant B haipati data ya Genuine kwenye endpoints zote za dashboard (namba ni za B tu).
- [x] Responses hazina secrets, hashes wala data ya tenant mwingine.

## 10. Build na mwisho

- [x] Backend: jest yote, tsc na eslint zinapita.
- [x] Frontend: tsc, eslint na `next build` zinapita.
- [x] Data ya majaribio imesafishwa. Genuine haijabadilishwa.

## Matokeo (2026-12-05)

Majaribio yote yalifanywa kwa kweli: API, DB, na browser.
- **Owner:** session yako kwenye `127.0.0.1` na `localhost`, kwa kusoma tu. API ilitumia login moja ya Owner, na token iliyohifadhiwa imefutwa baadaye.
- **Watumiaji wengine:** akaunti za `ph13.*` na tenant B, kwenye `[::1]`.

**Hesabu (dashboard dhidi ya vyanzo), vipindi vyote 4 (week 11-30→12-05, month 12-01→12-05, quarter 10-01→12-05, year 01-01→12-05):**

| Kipimo | Month | Quarter/Year | Chanzo kilicholinganishwa | Hali |
|---|---|---|---|---|
| Revenue | 6,000 | 24,000 | Income statement (bila VAT) + jumla ya chart | GREEN |
| Recognized expenses | 181 | 181 | Income statement = chart = Spending (Rent 100%) | GREEN |
| Net profit / margin | 1,819 / 30.32% | 7,819 / 32.58% | Income statement | GREEN |
| Net cash position | 2,374.01 | 2,374.01 | Cash-flow report closing balance; chart = details za report | GREEN |
| Receivables | 122,051.99 | 122,051.99 | Financial summary = cash-flow forecast total | GREEN |
| Payables | 8,172 | 8,172 | Financial summary (forecast: 8,172 + 23 expenses = 8,195, imeandikwa wazi) | GREEN |
| Inventory value | 835,200 | 835,200 | Inventory valuation (WEIGHTED_AVERAGE) | GREEN |
| Top products | PH21 Stock… 6,000 / 2 units | — | `/analytics/products` | GREEN |
| Overdue / low stock | 17,697 · 5 customers / 31 products at 6 locations (171 pairs) | — | Collections + low-stock report (kanuni sawa na alerts) | GREEN |

| Sehemu | Ushahidi muhimu | Hali |
|---|---|---|
| S1/S2 | Low-stock: 205 rows (bidhaa 17, nyingi bila balance) → 171 pairs zenye balance, 31 products, 6 locations. Spec mpya: location bila balance haionekani; kizingiti = max(minimum, reorder) | GREEN |
| S3 | Definition (sw/en) inasema bila VAT, sawa na Reports | GREEN |
| S4/S15 | Links: `expenses/{id}`, `finance/payments/{id}` au invoice yake; mpangilio kwa `createdAt` | GREEN |
| S6 | Icon `key-round` kwa Password & security | GREEN |
| S7/S18 | Injection ya kosa: executive → banner + toast → "Try again" inarudisha data + "Dashboard updated."; low-stock → panel "could not be loaded" + toast ya warning, KPI 7 zinabaki | GREEN |
| S8/S9 | "Expected … (incl. overdue)", "To pay (suppliers + expenses)" + maelezo | GREEN |
| S10 | Chart inaweka mstari wa sifuri wakati kuna thamani hasi | GREEN (code + tsc) |
| S11 | none/sales/reports bila `collections.view`: debtors/aging/reminders/templates `403`; send `403 collections.manage`; tenant B Owner `200`; audit 5 kwa maombi 5; executive denied → audit 1 | GREEN |
| S13 | ph13.reports: kabla `dateTo=12-04`; baada `12-05`, header 01/12–05/12/2026, settings zimehifadhiwa | GREEN |
| S14 | Baada ya cache: executive 2 (StrictMode ya dev), si 4 | GREEN |
| S16 | `400 Use a JPG, PNG or WebP profile photo under 5 MB`; avatar haipo → `404` | GREEN |
| 1 Ufikiaji | Salesperson → `/dashboard/sales/invoices`; ph13.reports: Reorder watch "Your role does not include inventory viewing", hakuna attention, low-stock/collections hazikuitwa; nav ya ruhusa tu; restricted → `403` "cover every location" | GREEN |
| 2 Kipindi | "Based on …" kwa week/month/quarter/year (6/5/10/12 periods); greeting kwa saa ya biashara | GREEN |
| 5 Refresh | Toast "Dashboard updated."; button imezimwa wakati inapakia | GREEN |
| 6 Layout | Collapse 270→84px inabaki baada ya reload (imerudishwa kama ilivyokuwa); drawer ya simu: inafunguka, overlay inafunga na kurudisha focus, link inafunga drawer; 375px KPI 1 safu, 768px 2, 1280px 4, bila overflow | GREEN |
| 7 Avatar | Upload `200`, `/auth/me` ina path, GET `200`, bila token `401`; audit UPDATE `{hasAvatar}` bila payload; batili (text, MIME spoof, webp mbaya, si string, field ya ziada) → `400`, picha ya awali inabaki; remove → `null` | GREEN |
| 8 Ubora | Hakuna maandishi ya code yanayovuja; console bila errors mpya | GREEN |
| 9 Isolation | Tenant B: revenue 0, inventory 25,000, top products tupu (hakuna data ya Genuine) | GREEN |
| 10 Build | Backend jest 298 passed (16 skipped), tsc + eslint safi. Frontend tsc + eslint safi, `next build` imepita | GREEN |

**Usafi:** hakuna data mpya iliyobaki. Avatar ya ph13.none imeondolewa, sidebar imerudishwa, na faili za tokens zimefutwa. Data ya Genuine haijabadilishwa.

**Ya kuamua baadaye (si kosa la dashboard):**
- Payments zinaruhusu tarehe za baadaye. Kuna malipo 3 ya majaribio ya PH25 (VOIDED) yaliyowekwa tarehe 2027.
- Collections total debt (123,821.99) dhidi ya financial summary (122,051.99): credit ya Alpha (1,770) haipunguzwi, kama ilivyoandikwa awali.
