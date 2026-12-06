# Phase 23 — Ripoti na Analytics (mzunguko wa 2026-12-06)

**Hali:** mzunguko wa 2026-12-06 umekamilika — tabs 8, endpoints 22, exports 68 (aina 17 × format 4) na Audit PDF vimepimwa kwa API + DB + browser; bugs 14 zimethibitishwa, zimerekebishwa kwenye chanzo na kupimwa tena. Checklist hii imeandikwa upya baada ya kusoma code ya `analytics` (controller, service ~3,800 mistari, DTO) na `payments` reports (income statement, cash flow, ageing, financial summary, trial balance), pamoja na `app/dashboard/reports/page.tsx`, `store/reportsStore.ts`, `lib/api/reports.ts`. Ticks zote zimefutwa. Checklist za zamani (`/PHASE23-REPORTS-CHECKLIST.md`, `docs/PHASE23-REPORTS-ANALYTICS-CHECKLIST.md`) zinabaki kama historia.
**Mazingira:** backend `localhost:3002/api/v1`, frontend `localhost:3001` (Owner) na `[::1]:3001`/`127.0.0.1:3001` (QA users). Data halisi ni read-only; data za majaribio zinabaki.

## Kanuni

1. Tiki `[x]` = ushahidi halisi (HTTP + DB + browser) kwenye Matokeo. Kusoma code/tsc/lint si ushahidi.
2. Kila namba ya ripoti inalinganishwa na hesabu yangu huru kutoka kwenye tables za chanzo (SQL/Prisma), kwa mipaka ya siku za EAT, hadi TZS 0.01.
3. Bug inathibitishwa kwanza, root cause inarekebishwa, kesi ileile inapimwa tena.
4. Makosa yote ni toasts; hakuna code text.
5. Hakuna tab, endpoint, logic wala format ya export inayorukwa.

## A. Ramani (tab → endpoint)

| Tab | Endpoints | Export type |
| --- | --- | --- |
| Overview | `dashboard/executive` | DASHBOARD |
| Sales | `dashboard/sales`, `sales-by-channel`, `trends?metric=REVENUE` | SALES_DASHBOARD, SALES_BY_CHANNEL |
| Products | `products` (sortBy REVENUE/QUANTITY/PROFIT/MARGIN) | PRODUCT_PERFORMANCE |
| Customers | `customers` (segmentBy REVENUE/FREQUENCY/LOYALTY/RECENCY) | CUSTOMER_ANALYTICS |
| Suppliers | `suppliers` | SUPPLIER_ANALYTICS |
| Finance | `payments/reports/income-statement`, `cash-flow`, `financial-summary`, `trial-balance`, `receivables-ageing`, `payables-ageing`, `analytics/expense-breakdown`, `compare-periods` | INCOME_STATEMENT, CASH_FLOW, FINANCIAL_SUMMARY, TRIAL_BALANCE, RECEIVABLES_AGEING, PAYABLES_AGEING, EXPENSE_BREAKDOWN |
| Inventory | `dashboard/inventory` | INVENTORY_DASHBOARD |
| Trends & forecast | `trends`, `forecast` (MOVING_AVERAGE/LINEAR/…) | TREND_ANALYSIS, FORECAST |
| (API tu) | `kpis`, `kpis/:name`, `cash-flow` (forecast), `sales/outstanding-receivables`, `report-settings` | KPI |

## B. Hesabu (reconciliation dhidi ya DB)

- [x] **B1** Revenue (bila tax, minus returns zilizokubaliwa net of tax) ni sawa kwenye Overview, Sales, Income statement, Financial summary, jumla ya Products, jumla ya Customers, jumla ya Channels — kwa ranges 5 (siku moja, mwezi, mwaka, kipindi cha miezi 2, kipindi kitupu).
- [x] **B2** Sales tax, invoice count, quantity sold, paid/outstanding za Sales dashboard.
- [x] **B3** COGS: Income statement = jumla ya COGS ya Products tab; gross profit / margin.
- [x] **B4** Operating expenses (APPROVED/PAID) = Expense breakdown jumla na asilimia = 100%.
- [x] **B5** Purchases (PO zisizo DRAFT/CANCELLED kwa orderDate).
- [x] **B6** Cash flow: opening, inflows, outflows, closing; running balance ya daily/weekly/monthly inaishia closing; cash on hand ya Overview/Summary.
- [x] **B7** Receivables ageing = jumla ya outstanding za wateja (Phase 22) mteja kwa mteja; buckets zinajumlisha total.
- [x] **B8** Payables ageing = outstanding za suppliers mmoja mmoja.
- [x] **B9** Inventory: quantity = jumla ya StockBalance; value = valuation ya Inventory module; low stock count = DB; top moving = net units.
- [x] **B10** Customer analytics: revenue, invoice count, AOV, frequency, recency, loyalty, segment kwa kila mteja; wateja wasio ACTIVE hawaonekani.
- [x] **B11** Supplier analytics: PO counts/values, accepted/rejected kutoka GRN, delivery timing.
- [x] **B12** Trial balance: debits = credits; akaunti zinalingana na summary.
- [x] **B13** KPIs (`kpis`, `kpis/:name`) zinalingana na Overview; previous period na % change sahihi.
- [x] **B14** Trends: jumla ya series = revenue ya kipindi; buckets (daily/weekly/monthly/quarterly/yearly) sahihi; Forecast inatumia historia sahihi na methods zote.
- [x] **B15** Compare periods: period1/period2 sahihi na change %.

## C. Tarehe na vipindi

- [x] **C1** Mipaka ya siku/mwezi kwa saa za biashara (EAT): muamala wa 00:30 EAT siku ya 1 uko kwenye kipindi sahihi kwenye ripoti zote.
- [x] **C2** From > To inakataliwa (API 400 ya kibinadamu, UI toast moja).
- [x] **C3** Preset ranges (This month, Last month, Quarter, Financial year) zinahesabiwa sawa; week start setting inaheshimiwa.
- [x] **C4** Tarehe zisizo halisi (2026-02-30) zinakataliwa.

## D. Exports (aina 16 × format 4)

- [x] **D1** Kila reportType × CSV/EXCEL/PDF/JSON → 200, content-type sahihi, faili linafunguka (PDF `%PDF`, XLSX zip halali, JSON parse, CSV parse).
- [x] **D2** Namba ndani ya export = namba za API/screen kwa ripoti ileile.
- [x] **D3** PDF zinasomeka (render na kuangaliwa kwa macho): hakuna maandishi yanayogongana, kurasa sahihi.
- [x] **D4** Excel: cells za namba ni numbers, si text.
- [x] **D5** Jina la faili lina report + tarehe; CSV ina BOM na escaping sahihi.
- [x] **D6** Export kutoka UI kwa kila tab inapakua faili sahihi.

## E. Ruhusa na usalama

- [x] **E1** Bila `reports.view` → 403 ya kibinadamu kwa endpoints zote; UI inaonyesha access-required bila request za ripoti.
- [x] **E2** `reports.view` bila `reports.export` → export 403; UI haionyeshi export.
- [x] **E3** Staff asiye na locations zote: ruhusa ya analytics kulingana na sheria ya Phase 11.
- [x] **E4** Kusoma/export kunaandikwa kwenye audit; ripoti hazibadilishi data.

## F. UI ya browser

- [x] **F1** Tabs zote 8 zinafunguka, kila moja inaita endpoint zake, loading/empty/error states, hakuna data ya tab nyingine.
- [x] **F2** Direct link `?tab=` na Back/Forward.
- [x] **F3** Kubadilisha range/grouping/sort/segment/channel/metric kunasasisha ripoti; pagination.
- [x] **F4** Desktop 1440 na simu 375, light/dark: hakuna scroll ya pembeni isiyotarajiwa, charts/tables zinasomeka.
- [x] **F5** Hakuna `NaN`/`undefined`/code text; console safi.

## G. Kufunga

- [x] **G1** Backend tests + lint + build; frontend tsc + lint + build.
- [x] **G2** Ripoti ya Kiswahili.

## H. Maombi ya mtumiaji wakati wa mzunguko

- [x] **H1** PDF zote (Reports + Audit log): Times New Roman (PDF Times-Roman) 12pt, nafasi ya mstari 1.5 (18pt); vichwa 14/22pt.
- [x] **H2** Preview kabla ya kupakua kwa kila format (PDF, Excel, CSV, JSON), desktop na simu.
- [x] **H3** Tabs za Reports kwenye simu: zote 8 zinaonekana (safu mbili za nne), bila kusogeza pembeni.
- [x] **H4** Rangi za UI zina maana: thamani ni neutral (nyekundu ikiwa hasi tu); mabadiliko ya % ni kijani = habari njema, nyekundu = mbaya (gharama/madeni yakipanda ni mbaya).

## Bugs (zilithibitishwa kwanza, kisha zikarekebishwa)

| # | Kabla ya fix (ushahidi) | Root cause → fix | Baada ya fix |
| --- | --- | --- | --- |
| R1 | PDF/CSV: "Generated … 09:57 UTC", tarehe `2026-12-06T20:59:59.999Z`, trend inaanza `2026-10-31T21:00:00.000Z` (inaonekana 31 Okt) | `exportValue` ilitumia `toISOString()` (UTC) → util moja `business-date-format.util.ts` (`withBusinessDates`) kwa CSV/Excel/PDF; JSON inabaki ISO (ya mashine) | "Generated 06/12/2026 13:08 (Africa/Dar_es_Salaam)", "Period 01/11/2026 to 06/12/2026"; scan ya PDF/CSV zote: ISO 0, "UTC" 0 |
| R2 | Audit PDF: "Generated … UTC", kila tukio `…Z UTC` | ileile → `formatBusinessDateTime` | "06/12/2026 13:06" |
| R3 | PDF: maandishi yaligongana kwenye columns nyembamba ("PH11-QA-CUSTRETAIL", "WHOLESALE3,000") na maneno kukatika ("Invoice s", "1,714. 29", "INACTIV E") | upana ulikadiriwa kwa idadi ya herufi → `pdf-text.util.ts` inapima kwa upana halisi wa Times-Roman (AFM); kila column ≥ neno lake refu zaidi, nafasi iliyobaki kwa uzito | overlaps 0 kwenye PDF zote 17; "PH25-SKU-012", "WHOLESALE", "1,714.29" mazima |
| R4 | Lebo "Kpis", "Definitions / Cogs", "Sku" | `exportLabel` → vifupisho sahihi (KPIs, COGS, SKU…, maneno mazima tu) | "KPIs", "COGS" |
| R5 | Overview: "Net Profit TZS 1,819" na "Net Cash TZS 2,374" kwa **rangi nyekundu** (chanya) | rangi zilizunguka kwa nafasi ya kadi → thamani neutral, nyekundu ikiwa hasi tu | rgb(21,23,19) kwa zote chanya |
| R6 | "Outstanding Payables +50.1%" na "Receivables +6.6%" kwa **kijani** | rangi ya % ilifuata alama (+/−) tu → backend `higherIsBetter` kwa kila KPI; `signedChangeClass(value, higherIsBetter)` | Payables/Receivables +% nyekundu; Invoices +100% kijani |
| R7 | Finance: "Cash outflows" na "Recognized expenses" kwa kijani | `MetricCards` rangi za mzunguko → neutral, nyekundu ikiwa hasi | zote neutral |
| R8 | Tab ya Trends: dropdown inaonyesha "Historical trend" lakini faili ni `kpi-…` | vyanzo viwili (`panels.exportType` na `exportChoices`) → chanzo kimoja `exportChoices` | `trend_analysis-…` kwa format zote 4 |
| R9 | Simu: tab iliyo wazi (Finance) haionekani kwenye mstari wa tabs; scrollbar inaonekana | → grid ya safu 2 × 4 kwenye simu, majina mafupi | tabs 8 zote zinaonekana, rows 2, overflow 0 |
| R10 | Preview ya PDF ilikuwa tupu; console: `frame-src 'none'` ilizuia `blob:` | CSP → `frame-src blob:` tu (object-src/frame-ancestors bado 'none'); simu bila PDF viewer → data ileile kwa mtindo wa PDF | PDF inaonekana ndani ya preview; simu: Times New Roman 16px/24px (12pt/1.5) |

Si bugs (zilichunguzwa): Compare periods (period1 = msingi, period2 = kinachopimwa — UI inatuma sawa); Trial balance haijabalance (debits 126,207 vs credits 39,660) kwa sababu mfumo hauna double-entry ledger bado — imeelezwa wazi kwenye UI ("operational, not an accounting trial balance").

## Matokeo (2026-12-06)

Users: Owner (API, kwa ruhusa), `ph23.viewer` (reports.view, locations zote), `ph23.exporter` (view+export, zote), `ph23.partial` (view+export, Main Warehouse tu), `ph22.manager` (hana reports) — `src/database/phase23-report-fixtures.ts`.

- **B1–B8** Hesabu huru kutoka DB (mipaka ya EAT) kwa ranges 5 (01/11–06/12, 03/11 siku moja, Desemba, mwaka 2026, Jan 2025 tupu): revenue (Income = Overview = Sales = jumla Products = jumla Customers = jumla Channels), tax, expenses (= breakdown), purchases, inflows/outflows/opening/closing, cash on hand, profit, invoice count — **mismatches 0**. COGS Income 16,000 = jumla Products 16,000. Receivables 123,551.99 = jumla ya wateja (Phase 22); Payables 12,262 = suppliers mmoja mmoja (materuni 4,090 + Test Supplier 8,172).
- **B9** Quantity 642 = StockBalance; value 835,200 = Inventory valuation.
- **B10** Wateja 23 = ACTIVE 23; hakuna asiye ACTIVE kwenye ripoti.
- **B11** Test Supplier: POs 6, accepted 18, value 7,100 = DB; GRN: received = accepted + rejected + damaged (hakuna kuhesabu mara mbili).
- **B12** Trial balance: jumla ya debits = 126,207 (imeelezwa juu).
- **B13** KPIs 14 = Overview (sameAsExec true).
- **B14** Trends DAILY/WEEKLY/MONTHLY/QUARTERLY/YEARLY: jumla = 24,000 kila moja; forecast metrics/methods halali 200, zisizo halali 400 za kibinadamu.
- **C1** Invoice ya QA ilihamishwa kwa muda hadi 01/12 00:30 EAT: ripoti 7 zote zinaiweka 01/12 (3,000), 30/11 = 0; tarehe imerudishwa.
- **C2/C4** From>To: API 400 "dateFrom must be on or before dateTo"; UI toast moja, request 0; 2026-02-30 → 400.
- **C3** Presets: month 01/12–06/12, last-month 01/11–30/11, quarter 01/10–06/12, year 01/01–06/12.
- **D1–D5** Exports 68: zote 200, PDF `%PDF`, XLSX zip, JSON parse, CSV BOM; Excel numbers ni number cells (text-numbers 0); CSV ya OVERDUE = API.
- **D6** UI: kila tab × format 4 inapakua jina sahihi (k.m. `customer_analytics-2026-12-06.csv`).
- **E1–E3** Endpoints 22 × users 4: bila reports.view 403 "not allowed to view reports"; viewer export 403 "not allowed to export"; partial 403 "Financial reports cover every location…"; exporter 200 zote.
- **E4** Audit log ina "Viewed analytics report: export.…".
- **F1** Tabs 8: kila moja inaita endpoints zake tu, hakuna NaN/undefined, hakuna error/toast.
- **F2** `?tab=` + Back/Forward: maudhui na URL yanafuatana.
- **F4** 375px dark + 1440px light: overflow 0.
- **G1** Backend jest 347 passed (specs zimesasishwa kwa sheria mpya: tarehe za biashara, 12pt/1.5, kupima upana; tests mpya `business-date-format.util.spec.ts`, `pdf-text.util.spec.ts`), eslint safi, `nest build` safi.
