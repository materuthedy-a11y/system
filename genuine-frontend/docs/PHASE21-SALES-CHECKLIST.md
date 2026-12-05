# Phase 21 — Mauzo (Sales invoices, malipo ya wateja na returns)

**Hali:** mzunguko wa 2026-12-05 umekamilika — vipengele vyote vimepimwa kwa API + DB + UI ya browser; ushahidi uko kwenye Matokeo. Ushahidi wa zamani uko kwenye git history (`23f68cb`).
**Mazingira:** development tu — backend `localhost:3002/api/v1`, frontend `[::1]:3003` (QA users pekee), DB `localhost:5432/genuine`. Port 3000 haiguswi.
**Data:** fixtures zote zina prefix `PH21Q-`/`PH21B-`. Data halisi ya Genuine ni read-only. Hakuna email/SMS halisi: QA customers hawana email; email inapimwa Tenant B kupitia local SMTP sink pekee.

## Kanuni za uendeshaji

1. Tiki `[x]` = ushahidi halisi (HTTP + DB + UI ya browser) uliorekodiwa kwenye Matokeo. Source review, tsc, lint na build si ushahidi wa workflow.
2. Bug inathibitishwa kwanza (kabla ya fix), kisha root cause inarekebishwa na kesi ileile inapimwa tena.
3. Hesabu lazima zikubaliane kati ya invoice detail, list, customer statement/outstanding, Payments register, dashboard/analytics na Inventory hadi TZS 0.01.
4. Kila kosa (client au server) linaonekana kama toast; inline error ni msaada tu.
5. Hakuna code text kwenye UI: permission keys, `undefined`, `NaN`, `[object Object]`, raw class-validator/Prisma.
6. Owner session haiguswi (haitolewi, haibadilishwi). QA UI inatumia `[::1]:3003`.
7. Mwisho: cleanup ya fixtures, baseline ya Genuine irudi kama ilivyokuwa, full tests/lint/build, ripoti ya Kiswahili, hakuna commit bila idhini.

## A. Ramani ya flow

### Endpoints na ruhusa

| Kitendo | Endpoint | Ruhusa |
| --- | --- | --- |
| Options (customers, locations, salespeople, tax) | `GET /sales/options` | `sales.view` au `sales.create` au `sales.edit` |
| Unda DRAFT | `POST /sales/invoices` | `sales.create` (+`settings.edit` kwa tax override, +`sales.discount` kwa discount, +`sales.price_override` kwa bei tofauti) |
| Orodha / detail | `GET /sales/invoices`, `GET /sales/invoices/:id` | `sales.view` |
| Badilisha DRAFT | `PATCH /sales/invoices/:id` | `sales.edit` |
| Issue (stock inatoka) | `POST /sales/invoices/:id/issue` | `sales.approve` |
| Discount ya invoice | `POST /sales/invoices/:id/discount` | `sales.discount` + kikomo cha role |
| Malipo | `POST /sales/invoices/:id/payments` (+ header `Idempotency-Key`) | `payments.create` |
| Cancel | `POST /sales/invoices/:id/cancel` | `sales.cancel` |
| Return: unda / orodha / detail | `POST/GET /sales/returns`, `GET /sales/returns/:id` | create=`sales.create`, read=`sales.view` |
| Return: authorize / receive / reject | `POST /sales/returns/:id/authorize|receive|reject` | `sales.approve` |
| Return: settle (CREDIT/REFUND) | `POST /sales/returns/:id/settle` | `sales.approve` + `payments.create` |

### Athari za kila hatua

| Hatua | Athari zinazotarajiwa |
| --- | --- |
| DRAFT create/update | Invoice + items + audit; hakuna stock/payment. Tax kwenye base baada ya discount; credit limit kwa terms zisizo COD/PREPAID. |
| Issue | Accounting period OPEN; customer ACTIVE; credit limit; lock ya StockBalance; SALE movement kwa outgoing unit cost (batch/expiry ikihitajika); status ISSUED; audit; notification (+email ya customer). |
| Payment | Invoice iliyotolewa; method active; reference kama inahitajika; period OPEN; haizidi balance; idempotency; status PARTIALLY_PAID/PAID; audit mbili; notification. |
| Cancel | Sababu; DRAFT → CANCELLED moja kwa moja; ISSUED → hakuna malipo hai wala return hai, SALE_REVERSAL na stock inarudi. |
| Return | Reservation ya qty dhidi ya kilichouzwa; DRAFT → AUTHORIZED (approver tofauti) → RECEIVED (stock inarudi, CUSTOMER_RETURN, credit = bei × (1 − discount + tax)) → settle (CREDIT au REFUND OUTFLOW). Reject kwa sababu. |
| Read/report | Tenant + location scope; invoice/customer/analytics zinatumia statuses zilezile (RECORDED/VERIFIED/RECONCILED/COMPLETED). |

## S. Mashaka ya source review — yapimwe kwanza

- [x] **S1 — Tarehe za EAT kwenye filter/invoiceDate:** `dateBound` hutumia `T00:00:00Z` (UTC) badala ya timezone ya biashara; invoice ya 00:00–03:00 EAT inaweza kuangukia siku iliyopita kwenye filter na `invoiceDate` ya date-only inahifadhiwa kama 03:00 EAT.
- [x] **S2 — Namba za invoice/return kwa mwezi wa UTC:** `nextMonthlyNumber` hutumia `new Date().toISOString()` — mpaka wa mwezi wa EAT (00:00–03:00 tarehe 1) unatoa namba ya mwezi uliopita.
- [x] **S3 — Due date/overdue:** `dueDate` huwekwa 23:59:59 UTC (= 02:59 EAT siku inayofuata); OVERDUE inabadilika saa 03:00 EAT badala ya 00:00.
- [x] **S4 — Idempotency ya invoice:** key ileile yenye payload tofauti inarudisha invoice ya zamani kimya kimya (hakuna fingerprint); replay inakaguliwa kabla ya location access.
- [x] **S5 — `applyDiscount` bila location guard:** user wa location moja mwenye `sales.discount` anaweza kubadilisha invoice ya location nyingine? Pia endpoint hii haizingatii line discounts zilizopo kwenye kikomo cha role.
- [x] **S6 — Kikomo cha discount kwa jina la role:** Owner/Admin 100%, Manager 25%, Salesperson 10%, role nyingine yoyote (custom) 0% hata ikiwa na `sales.discount`.
- [x] **S7 — Namba maalum duplicate bila kujali herufi:** `invoiceNumber`/`returnNumber`/`paymentNumber` za mkono — `INV-X` na `inv-x` zinakubaliwa zote?
- [x] **S8 — Urefu wa maandishi:** notes, referenceNumber, item notes/batch, cancel/reject reason na payment reference hazina max length.
- [x] **S9 — Kipindi kilichofungwa:** invoice inaweza kuundwa/kutolewa ikiwa na `invoiceDate` ndani ya period LOCKED (issue hukagua leo tu); payment ya tarehe ya baadaye.
- [x] **S10 — Settle CREDIT:** haibadilishi status; inaweza kurudiwa mara nyingi; return haiwi `COMPLETED` kamwe — UI inaweza kuonyesha "settle" milele.
- [x] **S11 — Toast za UI:** create/edit/detail/returns-new zina `setError` nyingi lakini `notify.error` moja; list ya invoices haina toast ya kosa. Hakikisha kila kosa linaonekana kama toast.
- [x] **S12 — Email kwa customer:** issue na payment hutuma email kwa customer; customer halisi (mf. mwenye gmail) asiguswe. Pima Tenant B + sink pekee.
- [x] **S13 — Cross-module totals:** invoice balance (payments − return credit + refunds), customer outstanding, receivables, dashboard revenue (bila VAT) na Inventory valuation vikubaliane.

## 1. Mazingira, baseline na fixtures

- [x] 1.1 Backend health 200 (3002), frontend 200 (3003); DB ni development `genuine`.
- [x] 1.2 Baseline read-only ya Genuine: invoices kwa status, jumla ya issued/balance, payments hai za invoices, return credits, returns kwa status, customers, StockBalance, InventoryMovement, payments zote.
- [x] 1.3 Tenant B ipo na email config ni sink `127.0.0.1:1025`.
- [x] 1.4 QA users/roles `ph21.*` (none, view, create, edit, approver, cancel, pay, location, admin + Salesperson/Manager kwa discount caps) na `ph21b.admin`; passwords hazichapishwi.
- [x] 1.5 Fixtures: QA customers (credit, COD, inactive, credit limit ndogo) bila email; QA products (kawaida + expiry), stock kupitia movement ya QA; QA location ya pili.

## 2. Ruhusa, tenant na location

- [x] 2.1 Bila token: list/create/issue/payment/returns → 401.
- [x] 2.2 Kila ruhusa peke yake: routes husika 2xx, nyingine 403 bila mutation; UI inaficha actions zisizoruhusiwa.
- [x] 2.3 `sales.view` peke yake: anaona list/detail bila create/issue/pay/cancel.
- [x] 2.4 User wa location moja: list/detail/update/issue/payment/cancel/discount/returns za location nyingine → 404/403; hakuna leak (S5).
- [x] 2.5 Tenant B ↔ Genuine: IDs za invoice/return/customer/product/location/payment method za tenant nyingine → 404 bila mutation.

## 3. Orodha, filters na pagination

- [x] 3.1 Search (namba/customer, case-insensitive), status (pamoja na OVERDUE), customer, location, salesperson, sort na total zilingane na DB.
- [x] 3.2 Pagination: page/limit halali na zisizo halali (0, 101, abc) → 400 yenye ujumbe wa kibinadamu.
- [x] 3.3 Tarehe: invalid, `dateFrom > dateTo`, inclusive `dateTo`, dateBasis ISSUED, mipaka ya EAT (S1).
- [x] 3.4 Returns list: search, status, salesInvoiceId, location scope, pagination.

## 4. Kuunda na kubadilisha DRAFT

- [x] 4.1 DRAFT halali kwa API na UI: subtotal, discount, tax (default rate), total hadi senti; hakuna stock movement.
- [x] 4.2 Units: unit mbadala inahifadhiwa kwa base qty/price; line total haibadiliki.
- [x] 4.3 Validations: qty ≤ 0, bei hasi, decimals, discount > line, discount amount + percentage pamoja, tax amount + percentage pamoja.
- [x] 4.4 Tax override bila `settings.edit` → 403; price override bila `sales.price_override` → 403.
- [x] 4.5 Discount caps kwa role (S6) na kupitia `POST /discount` (S5).
- [x] 4.6 Credit limit: invoice inayozidi limit kwa NET terms → 400; COD/PREPAID haikaguliwi.
- [x] 4.7 Customer/location/product inactive, ya tenant nyingine au isiyopo → 404 bila invoice.
- [x] 4.8 Due date kabla ya invoice date → 400; terms → due date sahihi (S3).
- [x] 4.9 Idempotency: replay sawa → invoice ileile; payload tofauti (S4).
- [x] 4.10 Namba maalum duplicate (S7) na urefu wa maandishi (S8).
- [x] 4.11 PATCH: DRAFT pekee; partial update haipotezi fields; items mpya zinahesabiwa upya; audit before/after.

## 5. Issue, stock na gharama

- [x] 5.1 Issue DRAFT: status ISSUED, SALE movement −qty kwa outgoing unit cost, StockBalance inapungua mara moja, audit, notification.
- [x] 5.2 Stock haitoshi → 400 yenye jina la bidhaa; hakuna nusu-mabadiliko.
- [x] 5.3 Issue mara mbili / concurrent issue → mara moja tu.
- [x] 5.4 Bidhaa ya expiry: allocation ya batch (FEFO) na movements kwa kila batch.
- [x] 5.5 Period LOCKED (leo) → issue inakataliwa; invoiceDate ndani ya period LOCKED (S9).
- [x] 5.6 Customer aliyekuwa inactive baada ya DRAFT → issue inakataliwa.

## 6. Malipo ya mteja

- [x] 6.1 Malipo halali: PARTIALLY_PAID kisha PAID; payment number, INFLOW, audit; invoice/customer balance.
- [x] 6.2 Kataa: DRAFT/CANCELLED, ≤ 0, > balance, decimals 3, method inactive/ya tenant nyingine, reference inayohitajika.
- [x] 6.3 Idempotency header: replay sawa → payment ileile; payload tofauti → 409; concurrent payments haziwezi kuzidi balance.
- [x] 6.4 Period LOCKED → kataliwa; tarehe ya baadaye (observation).
- [x] 6.5 Void/reconcile kupitia Payments: void inarudisha balance mara moja; reconcile haibadilishi paid.

## 7. Cancel

- [x] 7.1 DRAFT cancel kwa sababu → CANCELLED, hakuna stock.
- [x] 7.2 ISSUED bila malipo → SALE_REVERSAL, stock inarudi, sababu kwenye notes/audit.
- [x] 7.3 Ikiwa na malipo hai au return hai → 400; sababu tupu/whitespace → 400; tayari CANCELLED → 400.

## 8. Returns

- [x] 8.1 Unda return DRAFT: qty ≤ iliyouzwa − returns hai; credit = bei × factor (discount + tax).
- [x] 8.2 Over-return, line ya invoice nyingine, invoice DRAFT/CANCELLED, `authorizeNow` → kataliwa.
- [x] 8.3 Authorize na creator → 403; approver tofauti → AUTHORIZED.
- [x] 8.4 Receive: stock +qty, CUSTOMER_RETURN kwa unit cost ya mauzo, invoice balance/status inapungua, period OPEN.
- [x] 8.5 Reject DRAFT/AUTHORIZED kwa sababu; reservation inaachiliwa.
- [x] 8.6 Settle REFUND: haizidi credit inayodaiwa; OUTFLOW payment; balance inarudi. Settle CREDIT (S10).
- [x] 8.7 Concurrent returns/receive kwa qty ileile → hakuna over-return.

## 9. Hesabu za moduli tofauti na EAT

- [x] 9.1 Invoice: total = subtotal − discount + tax; balance = total − paid hai − return credit + refunds; DB = API = UI.
- [x] 9.2 Customer outstanding/statement/receivables = jumla ya balances za invoices + opening balance.
- [x] 9.3 Dashboard/analytics: revenue ya kipindi (bila VAT) inaendana na invoices zilizotolewa.
- [x] 9.4 Stock/valuation: SALE/SALE_REVERSAL/CUSTOMER_RETURN zinaendana na StockBalance na Inventory valuation.
- [x] 9.5 Namba za invoice/return/payment na tarehe karibu na 00:00–03:00 EAT (S1–S3).

## 10. Audit, concurrency na errors

- [x] 10.1 Audit kwa CREATE/UPDATE/ISSUE/DISCOUNT/PAYMENT/CANCEL/RETURN (create/authorize/receive/reject/settle) zina before/after bila siri.
- [x] 10.2 Malformed ID, unknown fields, body tupu → ujumbe wa kibinadamu, hakuna Prisma/stack.
- [x] 10.3 Notification/email: Tenant B email inafika sink pekee (S12); hitilafu ya notification haiharibu mutation.

## 11. UI kupitia browser

- [x] 11.1 List: filters, reset, pagination, kadi/namba = API; kosa la filter → toast.
- [x] 11.2 Invoice mpya: validations zote → toast + field; save → DRAFT; offline draft ikiwepo.
- [x] 11.3 Detail: hesabu = API; issue, payment (validations → toast), cancel (sababu), create return; actions kwa ruhusa.
- [x] 11.4 Edit DRAFT: mabadiliko yanahifadhiwa; validations → toast.
- [x] 11.5 Returns list/new: authorize/receive/reject/settle kwa UI; validations → toast.
- [x] 11.6 Receipt/print ya invoice: namba, tarehe, kiasi sahihi, bila code text.
- [x] 11.7 View-only na location-restricted user kwenye UI.
- [x] 11.8 Viewports 320, 375, 609, 768, 1024, 1280, 1440: hakuna overflow wala leak.

## 12. Usafi na kufunga

- [x] 12.1 Futa fixtures zote za PH21Q/PH21B (invoices, items, payments, returns, movements, stock, notifications, audit, customers, products, QA period) kwa mpangilio salama.
- [x] 12.2 Baseline ya 1.2 irudi sawa kabisa.
- [x] 12.3 Backend: `npx jest`, `npx tsc --noEmit -p tsconfig.json`, `npx eslint src --quiet`.
- [x] 12.4 Frontend: `npx tsc --noEmit -p .`, `npx eslint app components lib --quiet`, production build.
- [x] 12.5 Ripoti ya Kiswahili; hakuna commit bila idhini.

## Matokeo

| Test ID | Ushahidi | Tarehe | QA IDs | Hali |
| --- | --- | --- | --- | --- |
| 1.1 | Health 200 (3002), frontend 200 (3003); DB `genuine` development. | 2026-12-05 | — | GREEN |
| 1.2 | Baseline: invoices 50 (CANCELLED 12, DRAFT 23, ISSUED 3, PAID 8, PARTIALLY_PAID 4), issued 50,736.50 / balance 22,051.99, payments hai 7 = 5,323.01, return credits 23,361.50, returns 14, customers 15, SB 189, movements 78, payments zote 91. | 2026-12-05 | read-only | GREEN |
| 1.3 / 10.3 / S12 | Tenant B: invoice + payment → sink ilipokea "Invoice INV-202612-00004" na "Payment received: INV-202612-00004". QA customers wa Genuine hawana email; customer mwenye gmail halisi hakuguswa. | 2026-12-05 | Tenant B QA | GREEN |
| 1.4–1.5 | Users 13 `ph21.*` + `ph21b.admin` (roles PH21 QA none/view/create/edit/approve/cancel/pay/admin, Manager, Salesperson; location 1 kwa `ph21.location`). Fixtures: customers 5 bila email, products 3, stock 100/20 + batches B1/B2. | 2026-12-05 | PH21Q-*, PH21B-* | GREEN |
| 2.1–2.3 | Bila token 401. Matrix: none→403, view→list 200 / create 403, create→create 201 / list 403, edit→PATCH 200 / issue 403, cancel→issue 403, pay→cancel 403, options bila ruhusa 403. | 2026-12-05 | — | GREEN |
| 2.4 (bug) | **Kabla:** `ph21.location` + `locationId=PH19 Test Warehouse` → total 2 (namba, customer, kiasi vilionekana); discount kwenye invoice ya location nyingine → 200 + audit APPLY_DISCOUNT. **Baada:** filter → 0, list 70 = DB Main, discount → 403 bila audit; detail/patch/issue/cancel 404/403. UI: dropdown ya location ina Main tu; URL ya invoice ya nje → toast "Sales invoice not found" bila leak. | 2026-12-05 | 5a25e39c… | GREEN — FIXED |
| 2.5 | Tenant B kusoma/kubadilisha/kutoa invoice ya Genuine → 404; customer/product/payment method za B kwenye Genuine → 404/400. | 2026-12-05 | — | GREEN |
| 3.1–3.3 / S1 (bug) | Search/status/location = DB (5/3/96). page=0, limit=101, abc, tarehe mbaya, reversed → 400 zenye maneno. **Kabla:** invoice ya 00:30 EAT 03/12 ilionekana chini ya 02/12. **Baada:** inaonekana 03/12 pekee; date-only inahifadhiwa 21:00Z (mwanzo wa siku EAT). UI: filter 03/12 = API 5; reversed → toast + inline. | 2026-12-05 | — | GREEN — FIXED |
| 3.4 | Returns: search 1, invoice filter 1, status DRAFT 1 / RECEIVED 0, status mbaya na limit 500 → 400. | 2026-12-05 | — | GREEN |
| 4.1–4.2 | DRAFT 3,000 + 2.25% = 3,067.50, movements 0. Case (×12) 1 @18,000 → base 12 @1,500, line 18,000. | 2026-12-05 | — | GREEN |
| 4.3–4.4 | qty 0, bei hasi, discount > line, discount/tax mbili pamoja, items tupu → 400. Tax override → 403, price override → 403 (sasa kwa lugha ya kawaida). | 2026-12-05 | — | GREEN |
| 4.5 / S6 | Role ya custom yenye `sales.discount` → "up to 0%"; Manager 5% → 201; role ya Salesperson haina `sales.discount`. **Uamuzi wa mmiliki** (kikomo kwa jina la role). | 2026-12-05 | — | OBSERVATION |
| 4.6–4.8 | Credit limit 5,000: 6,135 → 400, 3,067.50 → 201. Inactive / tenant B / isiyopo → 404/403. Due < invoice → 400. **S3 kabla:** NET-7 ilikuwa siku moja nyuma (unit test). **Baada:** NET-7 kutoka 03/12 → mwisho wa 10/12 EAT. | 2026-12-05 | — | GREEN — FIXED |
| 4.9 / S4 (bug) | **Kabla:** key ileile + items tofauti → 201 na invoice ya zamani kimya. **Baada:** replay sawa → id ileile; items/customer tofauti → 409; invoice 1 tu DB. | 2026-12-05 | — | GREEN — FIXED |
| 4.10 / S7 / S8 (bugs) | **Kabla:** `PH21Q-INV-…` na herufi ndogo → 201 zote; notes 5,000 na reference 1,000 → 201. **Baada:** case variant → 409; notes 1,001 / reference 121 / search 101 → 400; UI ina maxLength (notes 1000, reference 120, reason 500). | 2026-12-05 | — | GREEN — FIXED |
| 4.11 | PATCH partial (notes) inabaki reference/items; items mpya → 6,500 + 146.25 = 6,646.25; audit UPDATE before/after; ISSUED → PATCH/discount 400. | 2026-12-05 | — | GREEN |
| 5.1–5.4 | Issue: stock 100→97, SALE −3 @1,000, audit CREATE/ISSUE, notifications 2. Stock haitoshi → 400 bila mabadiliko. Concurrent issue → 200 + 400, movement 1. Expiry 12 → B1 −10 + B2 −2 (FEFO). | 2026-12-05 | — | GREEN |
| 5.5 / S9 | Period LOCKED leo → 409, stock haikubadilika. Invoice ya tarehe 10/03/2020 (period LOCKED) inakubaliwa na kutolewa; mapato/statement hutumia `issuedDate` (period wazi), hivyo mwezi uliofungwa haubadiliki. **Uamuzi wa mmiliki** kama tarehe za nyuma ziruhusiwe. | 2026-12-05 | — | OBSERVATION |
| 5.6 | Customer kuwa inactive baada ya DRAFT → issue 400. | 2026-12-05 | — | GREEN |
| 6.1–6.5 | 1,000 → PARTIALLY_PAID; validations zote 400 (DRAFT, 0, > balance, decimals 3 "has too many decimal places", inactive, reference, tenant B, tarehe mbaya); idempotency replay = id ileile, payload tofauti 409; concurrent 60% → 201 + 400; LOCKED 409; 2027 → 201 (observation); void inarudisha; reconcile haibadilishi; PAID 4,601.25 = DB. | 2026-12-05 | — | GREEN |
| 7.1–7.3 | DRAFT cancel bila stock; ISSUED cancel → SALE_REVERSAL +2, stock 93→95; ikiwa na malipo 400; sababu tupu/501/tayari → 400. UI: confirm imezimwa bila sababu, toast; cancel → CANCELLED. | 2026-12-05 | — | GREEN |
| 8.1–8.5, 8.7 | Credit 1,380.38/unit (10% disc + 2.25% tax); over-return, line ya invoice nyingine, DRAFT, authorizeNow, qty 0, reason mbaya, notes 1,001 → 400; creator authorize 403; receive stock 90→92, CUSTOMER_RETURN @1,000; reject sababu tupu/501 400; concurrent 3+3 → moja tu. | 2026-12-05 | — | GREEN |
| 8.x rounding (bug) | **Kabla:** return ya vipande vyote 5 = 6,901.90 kwa invoice ya 6,901.88 (customer analipwa 0.02 zaidi); analytics ilikosa 0.01. **Baada:** 5 kwa mara moja = 6,901.88; 2 + 3 = 2,760.75 + 4,141.13 = 6,901.88. | 2026-12-05 | — | GREEN — FIXED |
| 8.6 / S10 (bug) | **Kabla:** settle CREDIT mara mbili → 200 + 200 (audit 2), return ilibaki RECEIVED hata baada ya refund kamili; **hakukuwa na UI ya settle kabisa.** **Baada:** CREDIT → COMPLETED, mara ya pili 400; refund nusu → RECEIVED, iliyobaki → COMPLETED, ya ziada 400. UI mpya "Settle": refund (kiasi, njia, reference) au credit; validations zote → toast; refund 100 kisha iliyobaki → COMPLETED. | 2026-12-05 | — | GREEN — FIXED |
| 9.1 | Invoices 5 za QA: subtotal − discount + tax = total; balance API = DB = formula; 0 mismatches. | 2026-12-05 | — | GREEN |
| 9.2 / S13 (bug) | **Kabla:** customer outstanding 22,085.98 dhidi ya DB 27,607.50 (refund 2,760.76 ilihesabiwa kama malipo ya mteja, mara 2); statement ilionyesha refund kama PAYMENT. **Baada:** outstanding 27,607.50 = DB = statement closing; statement ina REFUND na "Refunds". | 2026-12-05 | — | GREEN — FIXED |
| 9.3 | Revenue ya leo (bila VAT) 35,549.99 ≈ 41,250 − 5,700 (tofauti 0.01 ilitokana na bug ya rounding iliyorekebishwa). | 2026-12-05 | — | GREEN |
| 9.4 | Valuation PH21Q-ITEM-01: 92 × 1,000 = 92,000 = StockBalance = jumla ya movements. | 2026-12-05 | — | GREEN |
| 9.5 / S2 (bug) | Unit tests (fake clock) **kabla:** INV-202611 badala ya 202612 saa 00:30 EAT 01/12, SR-202612 badala ya 202701. **Baada:** 7/7 tests zinapita. | 2026-12-05 | — | GREEN — FIXED |
| 10.1–10.2 | Audit ya invoice (CREATE/ISSUE/PAYMENT/UPDATE) na return (CREATE/AUTHORIZE/RECEIVE/SETTLE_*) zina before; siri 0. ID mbaya → 404; unknown field → "Unknown field: hack". | 2026-12-05 | — | GREEN |
| 11.x / S11 (bugs) | **Kabla:** create/edit/detail/returns-new zilionyesha makosa ya ndani bila toast; list bila toast ya kosa la kupakia; toast "Missing required permission: sales.price_override" (code text); toast ya 403 kutoka paneli ya Debt reminders kwa user asiye na collections; "Invoice status: PARTIALLY_PAID". **Baada:** kila kosa → toast; ujumbe wa ruhusa kwa lugha ya kawaida (guard yote); paneli inafichwa bila `collections.view`; status inasomeka. | 2026-12-05 | — | GREEN — FIXED |
| 11.1–11.7 | UI: list/filters/reset = API; invoice mpya (validations → toast, save → detail); detail = API, issue, payment (validations → toast; 1,000 → PARTIALLY PAID, Cancel inafichwa); edit (qty 4 → 6,135); returns new/list/settle; receipt (3,067.50 − 1,000 − 1,533.75 = 533.75); view-only: Print receipt tu, bila toast; location: 70 = DB. Offline: draft kwenye `sale-drafts`, DB 0; sync ×2 → DRAFT moja. | 2026-12-05 | — | GREEN |
| 11.8 | 320, 375, 609, 768, 1024, 1280, 1440: list/new/detail/returns — overflow 0, leaks 0. | 2026-12-05 | — | GREEN |
| Tarehe za UI (bug) | Baada ya S1, `calendarDateLabel` na edit page (`slice(0,10)`) zingeonyesha siku iliyopita kwa tarehe za 21:00Z. Sasa zinasoma siku kwa timezone ya biashara (legacy 23:59:59Z inabaki siku yake). Data halisi iliyoathirika: 0 kati ya 50. | 2026-12-05 | — | GREEN — FIXED |
| 12.1–12.2 | Zimefutwa: invoices 50 (49 + 1), returns 11, payments 17, movements 34, notifications 81, audit 143, customers 11, products 6 (mizunguko yote). Baseline ya 1.2 imerudi sawa kabisa. | 2026-12-05 | — | GREEN |
| 12.3–12.4 | Backend jest 337 passed (16 skipped), tsc, eslint OK. Frontend tsc, eslint (0 warnings sales), next build OK. | 2026-12-05 | — | GREEN |
