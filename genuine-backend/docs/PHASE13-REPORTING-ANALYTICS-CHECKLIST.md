# Phase 13 — Reporting & Analytics: Checklist ya majaribio (toleo jipya, 04/12/2026)

> **Tunaanza upya.** Phase 13 ina sehemu mbili kwenye backend: Notifications (imekamilika) na hii ya Reporting & Analytics (`/api/v1/analytics`). Toleo la awali (0 ticks) limeandikwa upya kutoka kwenye code ya sasa: `analytics.controller.ts` (endpoints 20), `analytics.service.ts` (dashboards, KPIs, trends, forecast, products/customers/suppliers, channels, expense breakdown, compare, export CSV/JSON/XLSX/PDF, audit), na matumizi ya ripoti za Payments (Phase 11) na Inventory valuation. UI ya ripoti ni Phase 23.

## Kanuni za majaribio

1. Kipengele kimoja kwa wakati. Kikipita → `[x]` + **GREEN tarehe** + ushahidi (thamani halisi, si 200 tu).
2. Kosa/mismatch → tunasimama, tunarekebisha, tunarudia.
3. Kila namba ya ripoti inalinganishwa na hesabu ya mkono kutoka DB au na ripoti ya Payments ya tarehe ileile.
4. Data ya majaribio ina alama `PH13R`, hakuna ujumbe kwa watu halisi (wateja/suppliers wasio na email), na inasafishwa mwisho.
5. Kila kosa jipya → **Rekodi ya matokeo**.

---

## A. Ramani

| Endpoint (`/analytics/...`) | Ruhusa | Kazi |
| --- | --- | --- |
| `my-activity?days=` | user yeyote | Shughuli zake mwenyewe (sessions, actions, modules) |
| `report-settings` | `reports.view` | Currency, timezone, financial year, week start |
| `dashboard/executive` · `dashboard/sales` · `dashboard/inventory` | `reports.view` | Dashboards (period/date range, groupBy) |
| `sales/outstanding-receivables` | `reports.view` | Balances za wateja/invoices |
| `kpis?category=` · `kpis/:name` | `reports.view` | KPIs 14 + historia ya vipindi 11 |
| `trends?metric=&groupBy=&periods=` | `reports.view` | REVENUE, EXPENSES, PROFIT, SALES_QUANTITY, CUSTOMER_COUNT, INVENTORY |
| `cash-flow` | `reports.view` au `collections.view` | Utabiri wa cash flow |
| `forecast?metric=&method=&periods=` | `reports.view` | SIMPLE_LINEAR, EXPONENTIAL_SMOOTHING, MOVING_AVERAGE |
| `products` · `customers` · `suppliers` | `reports.view` | Utendaji, segment, pagination |
| `sales-by-channel?channelBy=` | `reports.view` | LOCATION, SALESPERSON, CUSTOMER_TYPE |
| `expense-breakdown` | `reports.view` | Kwa category + budgets |
| `compare-periods` | `reports.view` | Period IDs au date ranges mbili |
| `export?format=&reportType=` | `reports.export` | Aina 17 × CSV/EXCEL/PDF/JSON + REPORT_GENERATED |

Kila GET iliyofanikiwa inaandika audit `AnalyticsReport` (VIEW) yenye filters na muhtasari.

**Mashaka ya awali (yapimwe):**

| # | Shaka |
| --- | --- |
| S1 | Ripoti za fedha za biashara nzima (mapato, faida, cash, receivables) zinaonekana kwa staff wa location moja mwenye `reports.view` — Phase 11 iliamua ripoti hizi ni za wenye locations zote tu |
| S2 | Tarehe na buckets ni za UTC (`T00:00Z–T23:59Z`, mwanzo wa mwezi wa UTC, `floorBucket`) — ripoti za Payments sasa ni za EAT, kwa hiyo tarehe ileile inatoa namba tofauti |
| S3 | Msingi wa revenue haulingani: kadi/KPI (income statement, bila kodi) dhidi ya chart za trends, sales dashboard, customers, channels (`totalAmount`, pamoja na kodi) |
| S4 | Revenue Growth inaonyesha 0% kipindi kilichopita kikiwa sifuri (`?? null` inageuzwa `|| 0`) |
| S5 | Inventory valuation inaitwa na `limit: 100` — jumla inaweza kukatwa kwa biashara yenye stock rows nyingi |
| S6 | Export: formula injection ya CSV, jina la faili, kikomo cha rows, na kosa la export lisiloandika audit/notification ya mafanikio |
| S7 | Modules nyingine zinahesabu "revenue" kivyake: Uliza (`copilot/tools.ts › getSalesSummary`, `totalAmount` pamoja na kodi, returns?) na Insights (`intelligence/detectors.ts › SALES_DECLINE`) — namba anazoona mtumiaji lazima zilingane na ripoti |

**Wanaotumia analytics (wote wapimwe kwa namba zilezile):** Dashboard ya nyumbani (`lib/api/dashboard.ts`: executive, cash-flow, expense-breakdown, my-activity), ukurasa wa Reports (`lib/api/reports.ts`, Phase 23 UI), kurasa za Sales (`lib/api/sales.ts`: sales dashboard, outstanding receivables), Uliza (copilot) na Insights (intelligence) zenye hesabu zao, na ripoti za Payments/Inventory ambazo analytics inazitumia ndani.

---

## 0. Maandalizi

- [x] **0.1 GREEN 04/12/2026** — Health 200; `ph13.reports` (reports.view+export, locations zote), `ph13.reports.restricted` (Main Warehouse tu), `ph13.none`, `ph13.settings.view`; tenant B na period yake (cmx832n3a…). Kipimo: Health 200; users `ph13.reports` (reports.view+export), `ph13.none`, mtumiaji wa location moja mwenye reports.view; tenant B.
- [x] **0.2 GREEN 04/12/2026** — Baseline (Genuine, siku za EAT): Desemba revenue 6,000 (bila kodi), expenses 181 (APPROVED/PAID: 1 tarehe 02/12 + 180 tarehe 03/12), COGS 4,000; Novemba revenue 18,000, COGS 12,000; stock rows 189 (> 100); movements za SALE/REVERSAL/RETURN 40 zote zina unitCost; costing WEIGHTED_AVERAGE; endpoints 17 → 200 bila NaN/Infinity. Kipimo: Baseline ya DB kwa tarehe zinazopimwa: invoices (jumla, kodi, returns), expenses APPROVED/PAID, payments, stock, POs; idadi ya audit `AnalyticsReport`.

## 1. Ruhusa na isolation

- [x] **1.1 GREEN 04/12/2026** — Endpoints 18 (pamoja na export) bila token → 401 zote. Kipimo: Bila token → 401 kwa endpoints zote 20.
- [x] **1.2 GREEN 04/12/2026** — ph13.none na ph13.settings.view → 403 kwenye ripoti zote 17 + export; my-activity → 200 (shughuli zake mwenyewe). ph13.reports → 200 zote. Kipimo: Bila `reports.view` → 403 (isipokuwa my-activity; cash-flow inaruhusu `collections.view`); export bila `reports.export` → 403.
- [x] **1.3 GREEN 04/12/2026** — **S1 — uamuzi wa Phase 11 umetekelezwa kwa analytics:** ripoti zote za analytics zinajumlisha biashara nzima, kwa hiyo sasa zinahitaji locations zote (Owner/Admin au staff wa locations zote) — `PaymentsService.assertReportAccess` imefanywa public na inaitwa kwenye `run()` na export; `cash-flow` sasa inapita `run()` (ukaguzi + audit). ph13.reports.restricted (Main Warehouse) → 403 "Financial reports cover every location. Ask an administrator for access to all locations to view them." kwenye ripoti 16 + export; report-settings na my-activity → 200. Dashboard ya nyumbani inaonyesha ujumbe huo (inakamata kosa) badala ya kuvunjika. Kipimo: (S1) Staff wa location moja na ripoti za fedha za biashara nzima — sera imeamuliwa na kupimwa.
- [x] **1.4 GREEN 04/12/2026** — periodId ya tenant B kwenye executive, compare-periods na export → 404 "Accounting period not found" (hakuna jina/tarehe). Totals za Genuine zinatoka kwenye queries zenye businessId ya token (revenue 6,000 = income statement ya Genuine). Kipimo: `periodId` ya tenant B → 404; compare-periods na period ya B → 404 bila jina/tarehe; totals hazina data ya B.

## 2. Tarehe na vipindi (S2)

- [x] **2.1 GREEN 04/12/2026** — **Bug S2 imerekebishwa:** analytics ilitumia siku za UTC (`T00:00Z–T23:59Z`, mwanzo wa mwezi wa UTC, buckets za UTC) wakati Payments/periods ni EAT. Sasa `getDateRange` inatumia `businessDayBounds` (siku nzima ya EAT), default ni mwezi wa biashara ("2026-12-01 to 2026-12-04"), na `periodName` ni siku za EAT. Unit test: 01–31/12 → 30/11 21:00Z – 31/12 20:59:59.999Z. API: Desemba/Novemba/Nov–Des — kila namba ya analytics = income statement ya tarehe zilezile. Kipimo: `dateFrom/dateTo` ni siku nzima za biashara (EAT) na zinalingana na ripoti za Payments kwa tarehe ileile; default = mwezi huu wa biashara.
- [x] **2.2 GREEN 04/12/2026** — periodId ya Genuine "2026-11" → executive 18,000 / 0 / 6,000 = income statement kwa period na kwa tarehe 01–30/11. Period + tarehe → 400; 2026-02-30 → 400 "real calendar date"; 2026-13-01/abc → 400; reversed → 400; groupBy HOURLY → 400. Kipimo: `periodId` inatumia mipaka ya period; period + tarehe pamoja → 400; tarehe isiyowezekana/reversed → 400.
- [x] **2.3 GREEN 04/12/2026** — Buckets sasa ni za siku za biashara (`floorBucket`/`addBucket`/`bucketLabel` + timezone): WEEKLY 01/11–04/12 → 26/10, 02/11 … 30/11 (Jumatatu, week start ya business); QUARTERLY 2026 → Q1–Q4; YEARLY → 2025, 2026; MONTHLY → 2026-10, 11, 12. Unit test: 22:00Z 30/11 (01:00 EAT 01/12) → mwezi 2026-12, siku 2026-12-01, robo Q4, wiki inaanza 30/11 00:00 EAT. my-activity na tarehe kwenye jina la faili la export pia sasa ni za EAT. Kipimo: Buckets za DAILY/WEEKLY (week start ya business)/MONTHLY/QUARTERLY/YEARLY ni za siku za biashara; labels na mpangilio sahihi.

## 3. Dashboards

- [x] **3.1 GREEN 04/12/2026** — Desemba (EAT): kadi za executive revenue 6,000 / expenses 181 / net 1,819 = income statement; receivables 122,051.99, payables 8,172, cash 2,374.01 = financial summary ya mwisho wa range; inventory value 835,200 = Inventory valuation (WEIGHTED_AVERAGE) ya rows **zote 189** (kurasa 100 + 89 = 835,200) — S5 si bug: `totalValue` inahesabiwa kabla ya kukata ukurasa. Purchases 0 = DB (hakuna PO isiyo draft/cancelled Desemba); invoices issued 4 = DB. Kipimo: Executive: revenue, expenses, net profit, margin = income statement ya tarehe ileile; receivables/payables/cash = financial summary; inventory value = stock valuation (kamili, S5).
- [x] **3.2 GREEN 04/12/2026** — `groupBy=DAILY`: periods 31 = series ya Revenue 31 = Expenses 31; jumla ya chart ya revenue 6,000 = kadi; expenses 181 = kadi (180 tarehe 03/12 + 1 tarehe 02/12 — ndiyo 180 uliyoona kwenye graph). **Bug S3 imerekebishwa:** chart/trends zilitumia `totalAmount` (pamoja na kodi) wakati kadi ni bila kodi — sasa helpers `invoiceNet`/`returnNet` (fomula ileile ya `netSalesAndTax` ya Phase 11) zinatumika kwenye trends, sales dashboard, customers, channels na products. Kipimo: Executive charts: labels na series zina urefu sawa; revenue ya chart inalingana na kadi (S3); purchases ni PO volume.
- [x] **3.3 GREEN 04/12/2026** — Sales dashboard Desemba revenue 6,000 = income statement (sasa bila kodi); Nov 18,000; Nov–Des 24,000. Outstanding/paid/credits bado zinatumia jumla pamoja na kodi (deni la mteja). UI ya Reports › Sales: maelezo yalisema "Invoice revenue includes tax" → sasa "Net revenue excludes sales tax … (same figure as the income statement, KPIs and dashboard)"; kadi "Outstanding" → "Outstanding on these invoices" pamoja na maelezo kwamba receivables kamili ziko Finance tab. Kipimo: Sales dashboard: idadi ya invoices, revenue, quantity, malipo, balance = DB (S3).
- [x] **3.4 GREEN 04/12/2026** — Inventory dashboard = DB: bidhaa hai 37, SKUs zenye stock 10, quantity 642, locations zenye stock 6, value 835,200. lowStockCount 205 = ripoti ya Inventory (threshold = max(minimum, reorder, kiwango cha jumla cha biashara 5), kila location hai). **Tofauti kati ya modules imerekebishwa:** alerts za LOW_STOCK (Notifications) hazikutumia kiwango cha jumla cha biashara → sasa zinatumia threshold ileile (unit test mpya: bidhaa 5/10, kiwango cha biashara 20, stock 15 → alert). Tofauti ya makusudi: ripoti inaorodhesha pia locations zisizobeba bidhaa (kwa mipango), alerts ni za locations zinazobeba bidhaa tu. Kipimo: Inventory dashboard: products, quantity, valuation, low stock, top movers = DB; zaidi ya stock rows 100 hazikatwi.
- [x] **3.5 GREEN 04/12/2026** — Outstanding receivables = DB: 23,821.99, invoices 7, wateja 4 (Alpha 10,620; PH11 QA 6,124.99; Beta 3,540; PH22 3,537). Tofauti na executive (122,051.99) imeelezwa: hiyo = invoices 23,821.99 + opening balances 100,000 − credit ya mteja 1,770. Response sasa ina `definition` inayoeleza tofauti hii (endpoint haitumiki na ukurasa wowote kwa sasa). Kipimo: Outstanding receivables = invoices zilizo wazi (jumla − malipo − credits), kwa mteja na kwa invoice.

## 4. KPIs

- [x] **4.1 GREEN 04/12/2026** — SALES → Total Revenue, Invoice Count, Average Invoice Value, Units Sold; PROFITABILITY → COGS, Gross Profit, Recognized Expenses, Net Profit, Net Profit Margin; EFFICIENCY → Units Sold, Inventory Turnover; LIQUIDITY → Receivables, Payables, Net Cash; GROWTH → Revenue Growth; ALL → 14; category batili → 400. Kipimo: Categories zote (SALES, PROFITABILITY, EFFICIENCY, LIQUIDITY, GROWTH, ALL) zinarudisha KPI zao tu.
- [x] **4.2 GREEN 04/12/2026** — Desemba: revenue 6,000, invoices 4, average 1,500, units 2 (DB: 4 issued − returns = 2), COGS 4,000, gross 2,000, expenses 181, net 1,819, margin 30.32%, receivables 122,051.99 / payables 8,172 / cash 2,374.01 (= financial summary) — zote = income statement/DB. Kipimo: Thamani za KPI = DB/income statement (revenue, invoice count, average, units, COGS, gross/net profit, receivables, payables, cash).
- [x] **4.3 GREEN 04/12/2026** — **Bug S4 imerekebishwa:** Revenue Growth ilionyesha 0% kipindi kilichopita kikiwa sifuri (`|| 0`). Sasa `growthMetric` inarudisha `value: null`, `changePercent: null` na maelezo "Not measurable: the previous range had no revenue" (Novemba, kwa kuwa Oktoba = 0); kadi ya KPI kwenye Reports inaonyesha "—" kwa thamani `null` badala ya kuvunjika. Hakuna NaN/Infinity. Kipimo: (S4) Growth/changePercent ikiwa kipindi kilichopita ni sifuri → `null`, si 0/Infinity/NaN.
- [x] **4.4 GREEN 04/12/2026** — `kpis/Total Revenue` → historia ya vipindi 11 + cha sasa. **Imerekebishwa:** vipindi vya nyuma vilihesabiwa kwa siku (31 nyuma → "31/10–30/11") na labels zilikuwa timestamps ghafi → sasa `shiftRange`: range ya miezi kamili inasogea kwa miezi ya kalenda ("2026-09-01 to 2026-09-30" … "2026-11-01 to 2026-11-30" = 18,000, Desemba 6,000, change −66.67%), range nyingine kwa urefu wake (siku 4 → siku 4 zilizotangulia). Executive inatumia kipindi kilekile (Nov 18,000). Historia ya Revenue Growth inabeba `null` bila kuhesabu change kutoka null. KPI isiyojulikana → 404 "KPI not found". Kipimo: `kpis/:name` → historia ya vipindi 11 + cha sasa; jina lisilojulikana → 404.

## 5. Trends na forecast

- [x] **5.1 GREEN 04/12/2026** — Nov–Des (EAT) kwa groupings 5: REVENUE 24,000 kila grouping (= income statement), EXPENSES 181, PROFIT 7,819 (= net income), SALES_QUANTITY 8 (Nov 6 + Des 2 = DB); CUSTOMER_COUNT MONTHLY [4, 1], QUARTERLY/YEARLY [5] = wateja tofauti kwenye DB (Nov 4, Des 1, jumla 5); INVENTORY MONTHLY [644, 642] (642 = stock ya sasa). Kipimo: Metrics 6 × groupings 5 → buckets sahihi; values = DB (revenue kwa msingi mmoja na kadi — S3).
- [x] **5.2 GREEN 04/12/2026** — MONTHLY Nov 18,000 / Des 6,000: moving average [18,000, 12,000], percentChange [null, −66.67], min 6,000, max 18,000, average 12,000, volatility 6,000, regression slope −12,000, intercept 18,000, R² 1 — zote = hesabu ya mkono. Kipimo: Moving average, min/max/average, regression (slope/intercept/R²) = hesabu ya mkono kwa sample ndogo.
- [x] **5.3 GREEN 04/12/2026** — SIMPLE_LINEAR / EXPONENTIAL_SMOOTHING / MOVING_AVERAGE → horizon 3 (2027-01…03), intervals, hakuna NaN; REVENUE haitabiriwi hasi (lowConfidence 0). PROFIT inaweza kuwa hasi. Range ya mwezi mmoja → 400 "At least three monthly historical periods are required". **Imerekebishwa:** projection ya `trends` (si forecast) ilitabiri mapato hasi (−6,000, −18,000, −30,000) → sasa kama forecast: metrics zisizo hasi zinabanwa ≥ 0 (REVENUE [0,0,0]), PROFIT bado inaweza kuwa hasi. Kipimo: Forecast methods 3: horizon, tarehe, intervals, hakuna NaN; metrics zisizo hasi hazitabiriwi hasi; data < vipindi 3 → 400.
- [x] **5.4 GREEN 04/12/2026** — Trends: metric FUN, groupBy HOURLY, periods 1/121 → 400. Forecast: metric INVENTORY (haikubaliwi), method MAGIC, periods 0/25 → 400. Kipimo: Validation: metric/group/periods/method batili → 400.

## 6. Products, customers, suppliers

- [x] **6.1 GREEN 04/12/2026** — Novemba: PH21 Stock and Returns 6 / 18,000 / COGS 12,000 / profit 6,000 / margin 33.33%; Desemba 2 / 6,000 / 4,000 / 33.33%; jumla ya products = net revenue kila mwezi. **Bug S9 imerekebishwa:** mistari ya invoice haina kodi lakini mistari ya return ina kodi → bidhaa zilizorudishwa zote zilionyesha revenue hasi (PH24 QA −33.75 / −67.50); sasa return inatoa sehemu ya kodi ya invoice (`returnNet`) → 0. Unit tests mpya: mauzo yenye kodi yaliyorudishwa yote → revenue 0; return ndani ya range ya bidhaa iliyouzwa kabla ya range → bidhaa inaonekana (quantity −1, revenue −1,500 bila kodi). Kipimo: Products: quantity/revenue/COGS/profit/margin = invoice items − discounts − returns na movements; return ya bidhaa iliyouzwa kabla ya range inaonekana.
- [x] **6.2 GREEN 04/12/2026** — categoryId ya PH21 → bidhaa 3 za category hiyo; category nyingine ya Genuine (DAIRY) → 0; category ya tenant B → 404 "Product category not found"; sort REVENUE/QUANTITY/PROFIT/MARGIN → mpangilio thabiti; limit 2: ukurasa 1 = 2, ukurasa 2 = 1 (total 3, hakuna marudio); limit 0/101, page 0, sortBy NAME → 400. Kipimo: Category filter/sort/pagination; category ya B → 404.
- [x] **6.3 GREEN 04/12/2026** — Customers Novemba: Alpha 12,000 (miamala 7), Beta 3,000, PH22 3,000 = 18,000 = revenue (sasa bila kodi); total 11 (wateja wote hai kwa ajili ya rank), segments VIP/REGULAR kwa REVENUE/FREQUENCY/LOYALTY/RECENCY; recency hadi mwisho wa range (Alpha siku 7). Kipimo: Customers: revenue/transactions/recency/segments = DB; pagination.
- [x] **6.4 GREEN 04/12/2026** — Suppliers 2026 = DB: Test Supplier Ltd, POs 6, accepted 18, rejected 0, damaged 0, accepted value 7,100 (bei ya mstari wa PO), on-time 100%, quality 100%, lead time 0 (zote zilipokelewa siku ileile), expected-date coverage 16.67% (kwa quantity: 3 kati ya 18), risk UNKNOWN (coverage haijakamilika). Range isiyo na miamala → total 0, hakuna NaN/Infinity. Kipimo: Suppliers: accepted/rejected quantities, value, on-time, lead time = PO/GRN; hakuna NaN bila miamala.

## 7. Channels, expenses, comparison

- [x] **7.1 GREEN 04/12/2026** — Novemba: LOCATION (PH21 Test Branch 15,000 + Main Warehouse 3,000), SALESPERSON (Admin User 15,000 + PH21 Salesperson QA 3,000), CUSTOMER_TYPE (RETAIL 15,000 + WHOLESALE 3,000) → jumla 18,000 = revenue (sasa bila kodi), profit 6,000 = gross profit, margin 33.33%, miamala 11 = invoices za Novemba; growth `null` (Oktoba = 0); channelBy batili → 400. (Unassigned: invoices zote za data hii zina salesperson; code inatumia "Unassigned" kwa `salespersonId` tupu.) Kipimo: Channels (LOCATION/SALESPERSON/CUSTOMER_TYPE): revenue/returns/COGS/profit/margin = DB; \"Unassigned\" kwa asiye na salesperson.
- [x] **7.2 GREEN 04/12/2026** — Desemba: Rent 181 (APPROVED/PAID tu), budget null bila Infinity/NaN. Category ya muda `PH13R Budget QA` (100/mwezi) + expense iliyoidhinishwa 40 (04/12): mwezi → budget 100, variance −60 (−60%), percentage 18.1 (40/221); robo Okt–Des → budget 300, variance −260 (−86.67%); mwaka → 1,200, variance −1,160 (−96.67%); asilimia jumla 100. Kipimo: Expense breakdown = APPROVED/PAID kwa category (items), budgets/variance bila Infinity/NaN.
- [x] **7.3 GREEN 04/12/2026** — Tarehe Nov dhidi ya Des: revenue 18,000→6,000 (−12,000, −66.67%, DECREASED), COGS, gross, expenses 0→181 (percent `null` kwa baseline sifuri, INCREASED), net 6,000→1,819, margin 33.33→30.32. Period IDs (PH28 QA 2025-01 dhidi ya 2026-11) → baseline sifuri `null` + INCREASED, expenses 0→0 NO_CHANGE; kipindi kilekile → NO_CHANGE zote; period moja tu / range moja tu → 400; period isiyokuwepo → 404 (ya tenant B → 404, 1.4). Kipimo: Compare: period IDs na date ranges; difference/percent kwa baseline sifuri; status INCREASED/DECREASED/NO_CHANGE.

## 8. Export (S6)

- [x] **8.1 GREEN 04/12/2026** — Aina 17 × CSV/JSON/EXCEL/PDF = **68/68** → 200, Content-Type sahihi (mf. `text/csv; charset=utf-8`, PDF, XLSX), `Content-Disposition: attachment; filename="kpi-2026-12-04.csv"` (tarehe ya EAT sasa), `Cache-Control: no-store`. Kipimo: Aina 17 × CSV/JSON/EXCEL/PDF → 200, Content-Type na Content-Disposition sahihi, jina la faili salama.
- [x] **8.2 GREEN 04/12/2026** — XLSX 17: zip kamili, kila XML/rels inasomeka (parser ya XML); PDF 17: `%PDF-`, `startxref` inaelekeza kwenye `xref` sahihi, kurasa ≥ 1, `%%EOF`. Data: KPI export revenue 24,000 = endpoint; income statement export 24,000 / net 7,779 (= 7,819 − 40 ya expense ya majaribio) = endpoint. Maandishi ya ufafanuzi (executive, KPI, customers, products) sasa yanasema revenue ni bila kodi. Kipimo: XLSX na PDF ni faili halali (zinasomeka), si signature tu; data = endpoint husika.
- [x] **8.3 GREEN 04/12/2026** — `toCsv` inaweka `'` mbele ya viambishi `= + @ - tab CR` kwenye cells zisizo namba (namba hasi hazibadilishwi) na kuescape `"`; unit test iliyopo `=HYPERLINK(...)` → `'=HYPERLINK(...)` inapita; CSV ina BOM ya UTF-8. Kipimo: CSV inazuia formula injection (`=`, `+`, `-`, `@`, tab, CR).
- [x] **8.4 GREEN 04/12/2026** — format DOCX, reportType NOPE/bila, tarehe isiyowezekana, property isiyojulikana → 400; periodId isiyokuwepo → 404 — maombi 6 yaliyoshindwa: audit `AnalyticsReport` na notifications za REPORT_GENERATED hazikubadilika; exports 4 zilizofanikiwa → +4 audit, +4 notification. fileName `../../etc/passwd` → `etc-passwd.csv`, `<script>` imeondolewa, `...` → `analytics-report.csv`, herufi 300 → 100. Kikomo cha rows 10,000 kwa products/customers/suppliers/low stock → 400 yenye ujumbe wazi (si export iliyokatwa). Kipimo: Type/format/fileName batili → 400 bila audit ya export wala notification ya mafanikio; kikomo cha rows kinaeleweka.

## 9. Audit, uthabiti, makosa

- [x] **9.1 GREEN 04/12/2026** — Ripoti 16 zilizofanikiwa (ikiwemo cash-flow ambayo sasa inapita `run()`) → audit `AnalyticsReport` 16 hasa (6,244 → 6,260); mfano: action VIEW, entity `dashboard.executive`, user ph13.reports, filter {dateFrom, dateTo}, returnedFields. Maombi 6 yaliyoshindwa (400 ×3, 403 ×3 za staff wa location moja) → hakuna audit (ukaguzi wa ruhusa unafanyika kabla ya ripoti na audit). Kipimo: Kila report/export iliyofanikiwa → audit `AnalyticsReport` moja yenye user, filters, muhtasari; zilizoshindwa → hakuna.
- [x] **9.2 GREEN 04/12/2026** — Snapshot kabla/baada ya ripoti zote: invoices, payments, expenses, POs (idadi + updatedAt ya mwisho), periods (status), stock (jumla + updatedAt), inventory movements — zote hazikubadilika; ni audit ya VIEW tu iliyoongezeka. Kipimo: Ripoti haziandiki chochote kwenye invoices, stock, payments, expenses, POs, periods.
- [x] **9.3 GREEN 04/12/2026** — Tenant B (data kidogo) → endpoints 16 zote 200, hakuna NaN/Infinity; Genuine pia safi (0.2). Makosa yote kwa muundo mmoja `statusCode, timestamp, path, method, message, error` (400 validation, 401, 403 yenye ujumbe wazi, 404 period/KPI/category); hakuna 500 kwa input batili. Kipimo: Makosa 400/401/403/404 kwa muundo mmoja; hakuna 500 kwa input batili; hakuna NaN/Infinity kwenye responses (biashara tupu na yenye data).
- [x] **9.4 GREEN 04/12/2026** — my-activity inasoma `userSession`, `auditLog` na ujumbe wa copilot kwa `userId` ya token tu; `days` 0 → 1, 9999 → 365, abc → 30, 7 → 7; siku sasa ni za EAT. Kipimo: `my-activity` inaonyesha shughuli za user mwenyewe tu; `days` nje ya 1–365 inabanwa.

## 10. Uthabiti kati ya modules na kurasa

- [x] **10.1 GREEN 04/12/2026** — Browser (Owner, tab ya pembeni): kadi za Key indicators = API kwa 01–04/12: revenue 6,000, expenses 221, net 1,779, cash 2,374.01, receivables 122,051.99, payables 8,172, inventory 835,200 (thamani za mwisho kwenye DOM — tab ya chinichini husimamisha animation); chart ya kila siku 02/12: 1, 03/12: 180, 04/12: 6,000/40 (ndiyo 180 uliyoona); expenses by category Rent 181 + 40 = 221. Cash flow: payables 8,235 = 8,172 + 63, net 9,462 = 17,697 − 8,235. **Imerekebishwa (S10):** receivables za cash-flow forecast zilikuwa invoices tu (23,822) wakati payables zinatoka financial summary → sasa jumla = financial summary 122,052 (invoices 23,822 + opening balances/credits zisizo na tarehe kama `undated`, hazihesabiwi kama zinazotarajiwa ndani ya siku 30); maandishi ya dashboard yameelezwa upya. Lebo "Overdue receivables 17,697 · 5 customers" → "17,697 overdue · 5 customers with balances" (5 ni wadeni wote, si wenye deni lililochelewa). Kipimo: Dashboard ya nyumbani (browser): kadi za revenue/expenses/profit/cash/receivables, chart, cash-flow forecast, expense breakdown, my-activity = API ya analytics = DB.
- [x] **10.2 GREEN 04/12/2026** — Reports (browser): Overview 6,000 / 221 / 1,779 / 29.7% / 4; Sales 6,000 / 4 / 1,500 / 10.01 / 6,124.99 / units 2; Finance revenue (excl. tax) 6,000, tax 135, COGS 4,000, gross 2,000, expenses 221, net 1,779, cash 3,613 → 2,374.01; Inventory 37 / 10 / 642 / 835,200 / 205 / 6; Customers PH11 QA 6,000 (VIP). **Maandishi yaliyokuwa si sahihi yamerekebishwa:** Sales ("Invoice revenue includes tax"), Customers ("revenue includes invoice tax") na Products sasa yanasema revenue ni bila kodi na jumla zinalingana na net revenue; "Outstanding" → "Outstanding on these invoices". Export kupitia UI ingepakua faili kwenye kompyuta yako — imepimwa kupitia API (8.x) badala yake. Kipimo: Ukurasa wa Reports (browser): tabs zote zinaonyesha namba zilezile za API; filters za tarehe/period zinatumwa sawasawa; export kutoka UI.
- [x] **10.3 GREEN 04/12/2026** — Kurasa za Sales hazitumii analytics moja kwa moja: `salesAPI.outstandingReceivables` haitumiki na ukurasa wowote, na sales dashboard inaonyeshwa kwenye Reports › Sales (10.2). Endpoint ya outstanding receivables = DB (3.5) na sasa ina `definition` inayoeleza tofauti na receivables kamili. Kipimo: Kurasa za Sales: kadi za sales dashboard na outstanding receivables = API = DB.
- [x] **10.4 GREEN 04/12/2026** — **S7 imerekebishwa.** Uliza (`getSalesSummary`) ilihesabu revenue = `totalAmount` (pamoja na kodi), bila kutoa returns, kwa `invoiceDate` → sasa fomula ya Reports (issuedDate, bila kodi, ukitoa returns net of tax) + `salesTax`, `customerReturns`: tool halisi kwa siku 30 → revenue 9,000, kodi 675 = income statement ya kipindi hicho (9,000 / 675). Insights `SALES_DECLINE` ("Net revenue was …") ilitumia jumla pamoja na kodi → sasa fomula ileile. Tests za copilot 14/14, intelligence 22/22. **Follow-up ya phase ya Collections:** jumla ya madeni ya Collections ni 123,821.99 dhidi ya 122,051.99 ya financial summary — Collections haitoi credit ya 1,770 ya mteja Alpha; itarekebishwa na kupimwa kwenye phase ya Collections. Kipimo: (S7) Uliza: "revenue" ya mauzo inalingana na ripoti (bila kodi, ukitoa returns) au inaeleza wazi msingi wake; Insights SALES_DECLINE inatumia msingi thabiti.
- [x] **10.5 GREEN 04/12/2026** — Ripoti za Payments na Inventory zinazotumiwa ndani ya analytics zikiitwa moja kwa moja kwa tarehe zilezile zinatoa namba zilezile: income statement (Des 6,000 / 181 / 1,819, Nov 18,000, period "2026-11" 18,000), financial summary (122,051.99 / 8,172 / 2,374.01), valuation (835,200 kwa rows 189). Low-stock: Inventory na alerts za Notifications sasa zinatumia threshold ileile (3.4). Kipimo: Ripoti za Payments (income statement, cash flow, financial summary) na Inventory valuation zinazotumiwa ndani ya analytics zinatoa namba zilezile zikiitwa moja kwa moja kwa tarehe ileile.

## 11. Usafi na mwisho

- [x] **11.1 GREEN 04/12/2026** — Backup (`ph13r-cleanup-backup.json` kwenye scratchpad), kisha transaction moja: category `PH13R Budget QA` + expense yake (40) + notifications 74 (REPORT_GENERATED za exports za majaribio + EXPENSE_APPROVED) pamoja na inbox/wapokeaji/logs 895 kila moja; faili za export za majaribio zimefutwa. DB = baseline: expenses za Desemba 181, REPORT_GENERATED 103, PH13R 0. Audit logs za VIEW zimebaki kama historia; users `ph13.*` (fixtures) wamebaki. Kipimo: Data `PH13R` imesafishwa; DB imerudi baseline.
- [x] **11.2 GREEN 04/12/2026** — Backend jest: suites 33 passed (2 skipped), tests 283 passed (16 skipped) — mpya: `business-day-range.spec.ts` (2), `product-return-tax.spec.ts` (2), threshold ya biashara kwenye low-stock (1); backend tsc + eslint safi; frontend tsc + eslint safi. Kipimo: Backend jest/tsc/eslint, frontend tsc/eslint safi.
- [x] **11.3 GREEN 04/12/2026** — S1 → uamuzi wa Phase 11 umetekelezwa (403 kwa staff wa location moja). S2 → siku/buckets za EAT. S3 → revenue bila kodi kila mahali (trends, sales dashboard, customers, channels, products). S4 → Revenue Growth `null` bila baseline. S5 → si bug (jumla ya valuation ni ya rows zote). S6 → export salama (68/68, injection, majina, vikomo, hakuna audit kwa makosa). S7 → Uliza na Insights zinatumia fomula ya Reports; Collections (credit ya 1,770) ni follow-up ya phase yake. Pia: S8 threshold ya low-stock, S9 returns zenye kodi kwenye products, S10 receivables za cash-flow, historia ya KPI kwa miezi ya kalenda, projection isiyo hasi, maandishi ya UI. Kipimo: Kila S1–S7 imeamuliwa.

---

## Kanuni za hesabu

- Revenue: invoices zilizo-issued (si draft/cancelled) ukitoa returns zilizopokelewa ndani ya range; **bila kodi** (uamuzi wa Phase 11).
- COGS: gharama za movements za SALE/SALE_REVERSAL/CUSTOMER_RETURN; purchases ni PO volume, si COGS.
- Expenses: APPROVED/PAID kwa expense date.
- Receivables/payables/cash: hali ya mwisho wa range (Payments financial summary).
- Inventory value: valuation ya Inventory kwa costing method ya business, snapshot ya sasa.
- Forecast ni makadirio kutoka historia; si ahadi.

## Rekodi ya matokeo

| Kipimo | Matokeo / ushahidi | Tarehe | Fixture / user |
| --- | --- | --- | --- |
| — | Toleo jipya; majaribio yameanza. | 04/12/2026 | — |
| S1 | Ripoti za biashara nzima zilionekana kwa staff wa location moja → `assertReportAccess` (Phase 11) kwenye kila ripoti + export + cash-flow. | 04/12/2026 | ph13.reports.restricted |
| S2 | Tarehe/buckets/my-activity/jina la faili kwa UTC → siku za EAT (`businessDayBounds`, `businessLocalDay`). | 04/12/2026 | ph13.reports |
| S3 | Revenue ya trends, sales dashboard, customers, channels ilikuwa pamoja na kodi → bila kodi (`invoiceNet`/`returnNet`). | 04/12/2026 | ph13.reports |
| S4 | Revenue Growth 0% bila baseline → `null` + "—" kwenye UI. | 04/12/2026 | ph13.reports |
| S7 | Uliza na Insights zilihesabu revenue pamoja na kodi (na Uliza bila returns) → fomula ya Reports. | 04/12/2026 | Owner (tool) |
| S8 | Alerts za LOW_STOCK hazikutumia kiwango cha jumla cha biashara (205 dhidi ya 202) → threshold moja. | 04/12/2026 | unit |
| S9 | Return zenye kodi zilitoa revenue hasi kwa bidhaa (−33.75) → 0. | 04/12/2026 | unit + API |
| S10 | Receivables za cash-flow forecast zilikuwa invoices tu (23,822) dhidi ya payables za summary → jumla 122,052 + `undated`. | 04/12/2026 | browser |
| KPI | Historia/kipindi kilichopita kwa siku → miezi ya kalenda; projection ya trends haitabiri mapato hasi. | 04/12/2026 | ph13.reports |
| UI | Maandishi "revenue includes tax" (Sales, Customers, Products) yamerekebishwa; "Outstanding on these invoices"; lebo ya overdue receivables; maelezo ya cash-flow. | 04/12/2026 | browser |
| Follow-up | Collections: jumla ya madeni 123,821.99 dhidi ya 122,051.99 (haitoi credit ya mteja 1,770) — phase ya Collections. | 04/12/2026 | — |
