# Phase 11 — Payments & Financial Management: Checklist ya majaribio (toleo jipya, 04/12/2026)

> **Tunaanza upya.** Toleo la 29/09/2026 (lilifanywa na Devin, ticks 91) limeondolewa ticks zote kwa sababu code ya payments imebadilika sana tangu hapo (Phase 27 supplier account, Phase 28 direction/void/reconcile/periods, Phase 29 notifications, location access). Kila kipengele kipimwe upya kwenye mfumo halisi (API + DB + browser), si kwa kusoma code tu.

## Kanuni za majaribio

1. Kipengele kimoja kwa wakati, kwa mpangilio. Kikipita → `[x]` + **GREEN tarehe** + ushahidi (request, HTTP status, mabadiliko ya DB, UI).
2. Kosa, bug au mismatch → **tunasimama**, tunarekebisha chanzo, tunarudia kipimo hicho hicho, ndipo tunaendelea.
3. Data ya majaribio iwe na alama `PH11-` na isafishwe (void/cancel au kufutwa kwa fixture) mwisho wa kila sehemu. Usitume ujumbe kwa wateja halisi; email/SMS za majaribio ziende sink ya ndani tu.
4. Usiandike token, password au secret kwenye checklist, log au ujumbe.
5. Kila kosa jipya linaloonekana liongezwe kwenye **Rekodi ya matokeo** pamoja na marekebisho.

---

## A. Ramani ya Phase 11 (nini kipo kwenye code)

**Endpoints (`/api/v1/payments`, JwtAuthGuard + PermissionGuard):**

| Endpoint | Ruhusa | Kazi |
| --- | --- | --- |
| `POST /payments/create` | `payments.create` | Kurekodi payment ya SalesInvoice, PurchaseOrder, SupplierAccount, Expense au Other |
| `GET /payments` | `payments.view` | Orodha + filters + pagination |
| `GET /payments/:id` (CUID/UUID 20–36) | `payments.view` | Payment moja na maelezo yake |
| `GET /payments/methods` | `payments.view` **au** `payments.create` **au** `expenses.pay` | Payment methods hai, default kwanza |
| `GET /payments/finance-options` | kama juu | currency + methods |
| `POST /payments/:id/reconcile` | `payments.reconcile` | Kuoanisha na bank statement |
| `POST /payments/:id/void` | `payments.void` | Kubatilisha payment |
| `POST /payments/periods/create` | `settings.edit` | Kuunda accounting period |
| `GET /payments/periods`, `GET /payments/periods/:id` | `settings.view` au `settings.edit` | Orodha / period moja |
| `POST /payments/periods/:id/lock` · `/reopen` · `/close` | `settings.edit` | Mabadiliko ya hali ya period |
| `GET /payments/reports/income-statement` · `cash-flow` · `receivables-ageing` · `payables-ageing` · `trial-balance` · `financial-summary` | `reports.view` | Ripoti za fedha |

**Njia nyingine zinazoandika jedwali la Payment (zipimwe kwa kanuni zilezile za fedha):**

| Njia | Faili | Maelezo |
| --- | --- | --- |
| `POST /sales/invoices/:id/payments` (+ header `Idempotency-Key`) | `sales.service.ts › createSalesPayment` | Malipo ya invoice kutoka ukurasa wa invoice |
| Sales return refund | `sales.service.ts` (~1520) | Payment `referenceType=SalesReturn`, `OUTFLOW` |
| `POST /purchases/orders/:id/payments` | `purchase.service.ts` (~470) | Malipo ya PO kutoka ukurasa wa PO |
| Supplier account payment (UI) | `suppliers/[id]/page.tsx` → `/payments/create` `SupplierAccount` | Malipo kwa akaunti ya supplier (bila PO) |
| `POST /payments/expenses/:id/pay` | `payments.service.ts › payExpense` | **Inapimwa Phase 12**; hapa tunapima tu athari zake kwenye payments/reports/void |

**Kanuni kuu za biashara zilizo kwenye code:**

- Payment statuses hai: `RECORDED`, `VERIFIED`, `RECONCILED`, `COMPLETED`; `VOIDED` haihesabiwi popote.
- Direction: SalesInvoice → `INFLOW`; PurchaseOrder/SupplierAccount/Expense → `OUTFLOW`; Other → lazima mtumiaji achague; SalesReturn refund → `OUTFLOW`. Rekodi za zamani bila direction zinakisiwa (invoice → INFLOW, vinginevyo OUTFLOW).
- Balance ya invoice = `totalAmount − payments hai − returns (RECEIVED/COMPLETED) + refunds hai`. Status: `PAID` (balance ≤ 0), `PARTIALLY_PAID`, `ISSUED`.
- Balance ya PO = `totalAmount − payments hai − purchase returns APPROVED`; PO status (receiving) haibadilishwi na payments.
- Balance ya expense = `amount − payments hai`; ikilipwa yote → `PAID/isPaid`, vinginevyo `APPROVED`.
- SupplierAccount haina kikomo cha balance (inaweza kuunda supplier credit).
- Payment method lazima iwe hai na ya business hii; `requiresReference` → lazima referenceNumber/transactionId/chequeNumber.
- Period iliyo `LOCKED`/`CLOSED` inazuia payment yenye tarehe ndani yake, void ya payment ya tarehe hiyo, na shughuli nyingine (orodha 9.10).
- Namba: `<receiptPrefix|PAY>-YYYYMM-00001` (mwezi wa UTC), advisory lock kwa kila prefix, kikomo 99,999 kwa mwezi; namba maalum inaruhusiwa ikiwa haijatumika.
- Idempotency: key inahifadhiwa kama SHA-256; ombi lilelile linarudisha payment ileile, tofauti → `409`.
- Transactions: create ni Serializable + retry ya serialization (hadi mara 5), row lock `FOR UPDATE` kwenye invoice/PO/supplier/expense/payment.
- Location access: watumiaji wasio Owner/Admin wanaona/kuandika payments za invoice/PO/expense za location zao tu, pamoja na SupplierAccount; payments za `Other` hazionekani kwao.
- Notification `PAYMENT_RECEIVED` kwa invoice payments (in-app + email ya mteja ikiwa provider ipo).
- Reports zinatumia payments hai, invoices zisizo DRAFT/CANCELLED, returns, expenses `APPROVED/PAID`, na COGS kutoka inventory movements kwa costing method ya business (FIFO/LIFO/WEIGHTED_AVERAGE).

**Mashaka yaliyoonekana wakati wa kusoma code (yapimwe — yakithibitika ni bug):**

| # | Shaka | Kipimo |
| --- | --- | --- |
| S1 | Payables ageing, trial balance na financial summary haziondoi **SupplierAccount payments** → deni la supplier linaweza kuonekana kubwa kuliko halisi | 10.5, 10.6, 10.7 |
| S2 | Receivables ageing, trial balance na summary haziongezi **refunds** kama invoice balance inavyofanya | 4.6, 10.4 |
| S3 | `dateFrom/dateTo` za reports na `fromDate/toDate` za list zinatumia siku za **UTC**, si EAT (periods zinatumia EAT) | 6.5, 10.1 |
| S4 | Namba ya payment inatumia mwezi wa **UTC** (payment ya 00:30 EAT tarehe 1 inapata namba ya mwezi uliopita) | 3.8.3 |
| S5 | Void ya **refund (SalesReturn) payment** haiku-recompute invoice ingawa refunds zinaingia kwenye balance | 8.9 |
| S6 | `/sales/invoices/:id/payments` na PO payment **hazilazimishi `requiresReference`** kwenye server (refund na `/payments/create` zinalazimisha) | 5.1.4, 5.3.3 |
| S7 | Sales payment haiandiki audit ya `Payment CREATE` wala `processedAt` (inaandika `SalesInvoice PAYMENT`) | 5.1.6 |
| S8 | Recompute ya invoice inaweza kufuta status `RETURNED` (inaweka PAID/ISSUED) | 4.5 |
| S9 | Payment ya `Other` haionekani kwa staff yeyote asiye Owner/Admin — hata mwenye locations zote na `payments.view` (ph11.finance anaona 18 kati ya 27) — wakati reports zinazihesabu | 6.9 |
| S10 | Reports hazina location scoping (mtumiaji restricted mwenye `reports.view` anaona business nzima) — kuamua kama ni sera au bug | 10.10 |
| S11 | Invoice: kipimo cha balance wakati wa kulipa kinatumia returns hadi tarehe ya payment, lakini refresh inatumia returns zote | 4.4 |
| S12 | **(IMETHIBITIKA na kurekebishwa 04/12)** Mtumiaji restricted aliweza kulipa expense ya business-wide kupitia `/payments/create` ingawa haioni na `/expenses/:id/pay` inamkataa | 1.6 |
| S13 | **(IMETHIBITIKA na kurekebishwa 04/12)** Reconcile/void zilikubali payments zisizo na location (business-wide expense, Other) kwa staff wasioweza kuziona | 1.7 |
| S14 | **(IMETHIBITIKA na kurekebishwa 04/12)** Orodha mbili za permission dependencies zilitofautiana: Team access ilikubali role yenye `payments.void`/`payments.reconcile` bila `payments.view`, kisha sign-in repair ikaziondoa kimyakimya | 1.9 |

---

## 0. Maandalizi na baseline

- [x] **0.1 GREEN 04/12/2026** — health 200, frontend /login 200, `prisma migrate status`: migrations 37, schema up to date. Kipimo: Backend `GET /api/v1/health` = 200; frontend `http://localhost:3001` inafunguka; migrations zote zimetumika (`prisma migrate status`).
- [x] **0.2 GREEN 04/12/2026** — Genuine Owner (UI tu, password haijulikani), PH19 tenant B Owner (ana payments.view/create/reconcile/void, settings.view/edit, reports.view), ph28.* (payments.view; payments.reconcile+void; settings.view; expenses.*). Owners wa businesses nyingine (Duka la Juma, MIZANIA, BIA, embe…) hawana payments.reconcile/void kwenye DB — itapimwa 1.9. Kipimo: Watumiaji wa majaribio wapo (bila kuandika passwords): Owner wa Business A (Genuine), Business B (PH19 tenant B), na watumiaji wa ruhusa maalum (ph28.* fixtures) — orodhesha ruhusa za kila mmoja.
- [x] **0.3 GREEN 04/12/2026** — Fixture `src/database/phase11-payments-fixtures.ts` (idempotent): ph11.finance (ruhusa zote za fedha + sales/purchases, API stand-in ya Owner), ph11.approver, ph11.none, ph11.view, ph11.create, ph11.reconcile, ph11.void, ph11.settings.view, ph11.settings.edit, ph11.reports, ph11.expenses.pay (locations zote hai), ph11.restricted (Main Warehouse tu). Login + /auth/me zilithibitisha ruhusa. Somo: staff bila UserLocationAccess hawana location yoyote (si zote). Kipimo: Tengeneza mtumiaji/role ya muda kwa kila ruhusa inayokosekana (`payments.view` tu, `payments.create` tu, `payments.reconcile`, `payments.void`, `settings.view`, `reports.view`, `expenses.pay`, hakuna ruhusa) na mtumiaji restricted wa location moja.
- [x] **0.4 GREEN 04/12/2026** — Kupitia API halisi: invoiceA PH25-INV-202612-00002 (Main Warehouse) na invoiceB -00003 (PH21 Test Branch), kila moja TZS 3,067.50 ISSUED, customer `PH11 QA Customer` (credit limit 1,000,000, email tupu ili Genuine SMTP halisi isitumike); PO PH25-PO-202612-00022 TZS 4,090 ORDERED (create ph11.finance, approve ph11.approver — creator kuji-approve ilikataliwa 403 kama inavyotakiwa); expenseA EXP-202612-00033 TZS 1,000 (Main) na expenseB -00034 TZS 500 (PH21 Branch) APPROVED; methods PH11 QA Cash, PH11 QA Ref Required (requiresReference), PH11 QA Inactive. Tenant B: owner + data yake. Kipimo: Andaa fixtures `PH11-`: invoice ISSUED yenye balance inayojulikana (na location A), invoice ya location B, PO approved/received yenye balance, supplier mwenye payment terms, expense APPROVED, payment methods: moja ya kawaida, moja `requiresReference`, moja inactive; method ya Business B.
- [x] **0.5 GREEN 04/12/2026** — Baseline 04/12 00:44 EAT: payments 27 (hai 24), periods 3, audit logs 7,148; receiptPrefix `PH25-PAY-`, timezone Africa/Dar_es_Salaam, weekStartsOn MONDAY, costing WEIGHTED_AVERAGE, currency TZS, default method PH25 QA Bank Transfer (requiresReference). Reports Dec: revenue 6,135, COGS 4,000, net 454; cash flow opening 3,613 in 9 out 1,258 closing 2,364; AR 23,832; AP 8,172; trial balance Dr 26,377 / Cr 35,570; summary inventory 835,200. (scratchpad ph11-baseline.json) Kipimo: Rekodi baseline (kabla ya kipimo chochote): idadi ya payments, accounting periods, audit logs; jumla za income statement / cash flow / ageing / summary za mwezi huu; `receiptPrefix`, `timezone`, `weekStartsOn`, `costingMethod`, `currency` za business.
- [x] **0.6 GREEN 04/12/2026** — Timezone Africa/Dar_es_Salaam. Periods: 2026-11 OPEN, PH28 QA 2025-01 CLOSED, PH28 QA 2026-06 LOCKED — hakuna inayogusa Desemba 2026. Angalizo kwa S3: PO ya leo (orderDate 2026-12-04) haionekani kwenye payables ageing ya 'sasa' kwa sababu sasa kwa UTC bado ni 03/12. Kipimo: Thibitisha business timezone `Africa/Dar_es_Salaam` na kwamba hakuna period LOCKED/CLOSED inayogusa tarehe za majaribio (au iandae makusudi pale inapohitajika).

## 1. Uthibitishaji, ruhusa, business isolation na location

- [x] **1.1 GREEN 04/12/2026** — Bila token: endpoints zote 19 (payments, methods, finance-options, reconcile, void, periods create/list/get/lock/reopen/close, reports 6) → 401. Kipimo: Bila token, kila endpoint ya jedwali A (payments, periods, reports) → `401`.
- [x] **1.2 GREEN 04/12/2026** — Matrix ya watumiaji 9 × endpoints 19 (ph11.none/view/create/reconcile/void/settings.view/settings.edit/reports/expenses.pay): 403 iff ruhusa haipo — mismatches 0. 403 kwa body halali (create, reconcile, void, period create, period lock) haikubadilisha payments (27), periods (3), payment P, period 2026-11 wala audit za Payment/AccountingPeriod. Kipimo cha kwanza kilionyesha 403 kwa create/reconcile/void/expenses.pay — chanzo: fixture roles hazikuwa na view dependency, sign-in repair ikaziondoa (tazama 1.9/S14); fixtures zikarekebishwa. Kipimo: Kila endpoint na ruhusa yake halisi: bila ruhusa iliyotajwa → `403` kabla ya mabadiliko yoyote; ukiwa na ruhusa → inafanya kazi. Pima kwa kila mstari wa jedwali A.
- [x] **1.3 GREEN 04/12/2026** — /payments/methods na /finance-options: 200 kwa payments.view, payments.create (+sales.view) na expenses.pay (+expenses.view); 403 kwa none, reconcile-less, settings, reports. Kipimo: `GET /payments/methods` na `/finance-options`: zinapatikana kwa `payments.view` pekee, `payments.create` pekee, na `expenses.pay` pekee; bila hizo zote → `403`.
- [x] **1.4 GREEN 04/12/2026** — ph11.create (payments.create + sales.view) → reconcile/void 403; ph11.view (payments.view) → reconcile/void 403. Kipimo: `payments.create` pekee haitoshi ku-reconcile wala ku-void (zinahitaji `payments.reconcile` / `payments.void`).
- [x] **1.5 GREEN 04/12/2026** — ph11.finance (Business A) dhidi ya IDs za Business B: GET/reconcile/void payment B, payment ya invoice/PO/supplier/expense B, method B kwenye invoice A, period B get/lock/reopen/close, reports kwa periodId B, list ?locationId=B → zote 404; list ?invoiceId/paymentMethodId=B na AR/AP ?customerId/supplierId=B → 0 rows; orodha ya periods ya A haina period ya B. DB ya B (payments, periods, invoices, POs, expenses, audits) haikubadilika; payments za A 27→27. Fixtures za B (PO-202612-00001 DRAFT, EXP-202612-00001 DRAFT, period PH11 QA B 2027-01) ziliundwa na owner wa B. Kipimo: Kutoka Business A, tumia IDs za Business B (payment, invoice, PO, supplier, expense, method, period, location, customer/supplier kwenye reports): data haifichuliwi (`404` au matokeo matupu) na hakuna mabadiliko B.
- [x] **1.6 GREEN 04/12/2026** — ph11.restricted (Main Warehouse): GET payment ya Main 200, ya PH21 Branch 404, Other 404, SupplierAccount 200; list: EXPENSE/PO za Main + SUPPLIER_ACCOUNT tu (12). Kulipa invoice A (Main) 201, PO (Main) 201, supplier account 201; invoice B/expense B (Branch) 403. **BUG S12 imerekebishwa:** expense ya business-wide (PH11-QA-WIDE-001) — GET 404 na `/expenses/:id/pay` 404, lakini `/payments/create` ilikubali (201, PAY-00015, imevoidiwa). Sasa `createPayment` inakataa 404 kama payExpense; retest 404. Kipimo: Mtumiaji restricted (location A tu): anaona/kulipa invoice/PO/expense za A; za B → `404`/`403` bila kufichua; SupplierAccount anaweza; expense ya business-wide → haionekani.
- [x] **1.7 GREEN 04/12/2026** — ph11.restricted: reconcile/void ya payment ya PH21 Branch → 403, invoice B balance 3,067.50 haikubadilika. **BUG S13 imerekebishwa:** void/reconcile zilikagua location pale tu payment ina location, hivyo ph11.finance (si Owner) aliweza ku-void payment ya business-wide expense asiyoiona. Sasa `assertPaymentAccess` inatumia kanuni ileile ya `getPaymentById`; retest: finance reconcile/void ya Other payment → 404, data haikubadilika; restricted ku-void payment yake ya Main → 200. Kipimo: Mtumiaji restricted: reconcile/void ya payment ya location B → imekataliwa bila mabadiliko.
- [x] **1.8 GREEN 04/12/2026** — GET /payments/expenses 200 (list), /payments/methods 200, /payments/abc na ID yenye herufi batili → 404 `Cannot GET` (route haipo), CUID isiyopo → 404 `Payment not found`. Kipimo: Route `GET /payments/:id` inakubali CUID/UUID tu; `/payments/expenses` na `/payments/methods` hazimezwi na route ya ID.
- [x] **1.9 GREEN 04/12/2026** — Payments.reconcile iliondolewa kwenye Owner role ya Business B (DB) → sign-in mpya → /auth/me na DB zinaonyesha imerudishwa. **BUG S14 imerekebishwa:** dependency rules zilikuwa nakala mbili tofauti (auth.service sign-in repair vs business.service role validation; ya pili haikuwa na payments.reconcile/void, sales.price_override, insights.manage). Sasa zote zinatumia `common/utils/permission-dependencies.ts` (+ spec 4 tests). API: role yenye payments.void au payments.reconcile bila payments.view → 400 `These permissions need their related view access: payments.view`; pamoja na payments.view → 201. Kipimo: Ruhusa mpya za default zinaongezwa kwenye Owner role ya business ya zamani wakati wa sign-in, bila kufuta custom permissions; dependency rules za role (Team access) na za sign-in repair ni zilezile.

## 2. Payment methods na finance options

- [ ] 2.1 `GET /payments/methods` inarudisha methods hai tu za business hii, ikiwa na `id, name, isActive, requiresReference, isDefault`.
- [ ] 2.2 Default method (BusinessSettings) iko juu; nyingine zimepangwa kwa jina.
- [ ] 2.3 Method inactive au ya Business B haionekani.
- [ ] 2.4 `GET /payments/finance-options` inarudisha `currency` ya business (TZS kama default) na orodha ileile ya methods.

## 3. Kuunda payment — `POST /payments/create`

### 3.1 Validation ya DTO
- [ ] 3.1.1 `referenceType` isiyo kwenye enum → `400`.
- [ ] 3.1.2 `referenceId` tupu au zaidi ya herufi 128 → `400`.
- [ ] 3.1.3 Amount: `0`, hasi, string, `Infinity`, `NaN`, decimals > 2, kukosekana → `400`; `0.01` inakubalika.
- [ ] 3.1.4 `paymentMethodId` tupu → `400`; isiyopo/inactive/ya B → `404 Active payment method not found`.
- [ ] 3.1.5 `paymentDate` batili → `400`; bila tarehe → tarehe ya sasa.
- [ ] 3.1.6 Urefu wa mashamba: referenceNumber/bankName/accountNumber/chequeNumber ≤120, transactionId ≤160, notes ≤1000, paymentNumber ≤120, idempotencyKey ≤128 → zaidi → `400`.
- [ ] 3.1.7 Mashamba yasiyojulikana kwenye body (mf. `status`, `businessId`) hayabadilishi chochote (whitelist/forbidNonWhitelisted).

### 3.2 Direction
- [ ] 3.2.1 `Other` bila direction → `400`; `Other` + INFLOW na `Other` + OUTFLOW → zinahifadhiwa hivyo.
- [ ] 3.2.2 Direction kwenye SalesInvoice/PurchaseOrder/SupplierAccount/Expense → `400 direction is determined by the payment reference`.
- [ ] 3.2.3 Payments zinazohifadhiwa: SalesInvoice=INFLOW, PO/SupplierAccount/Expense=OUTFLOW (DB na response).

### 3.3 requiresReference
- [ ] 3.3.1 Method yenye `requiresReference` bila referenceNumber/transactionId/chequeNumber (au zenye nafasi tupu tu) → `400`.
- [ ] 3.3.2 Ikiwa na mojawapo → inakubalika.

### 3.4 SalesInvoice
- [ ] 3.4.1 Invoice ISSUED: payment inaongeza `totalPaid`, inapunguza `balance`, status `PARTIALLY_PAID`; malipo ya salio lote → `PAID`.
- [ ] 3.4.2 Invoice DRAFT/CANCELLED → `400`; isiyopo/ya B → `404`.
- [ ] 3.4.3 Invoice yenye balance 0 → `400 Invoice has no amount due`; kuzidi balance → `400` na balance haibadiliki.
- [ ] 3.4.4 Payment inahifadhi customerId, invoiceId, referenceNumber = invoice number (ikiwa hakuna referenceNumber).
- [ ] 3.4.5 Notification `PAYMENT_RECEIVED` inaundwa mara moja (in-app kwa wanaostahili; email ya mteja ikiwa provider ipo — kwa sink ya ndani tu).

### 3.5 PurchaseOrder
- [ ] 3.5.1 PO isiyo DRAFT/CANCELLED: payment OUTFLOW, supplierId/poId sahihi, **PO status haibadiliki**.
- [ ] 3.5.2 PO DRAFT/CANCELLED → `400`; isiyopo/ya B → `404`.
- [ ] 3.5.3 Balance inaondoa purchase returns APPROVED; kuzidi → `400`; balance 0 → `400`.

### 3.6 SupplierAccount
- [ ] 3.6.1 Supplier wa business hii: payment OUTFLOW, supplierId, bila poId, referenceNumber null (isipokuwa ikitolewa).
- [ ] 3.6.2 Supplier asiyepo/wa B → `404`.
- [ ] 3.6.3 Kiasi kinachozidi deni la supplier kinakubaliwa na kuonekana kama supplier credit kwenye statement (Phase 27).

### 3.7 Expense na Other
- [ ] 3.7.1 Expense APPROVED: payment ya sehemu → expense inabaki `APPROVED`, `isPaid=false`; salio lote → `PAID`, `isPaid=true`, paidBy/paidAt, paymentMethodId/paymentReference zinasasishwa.
- [ ] 3.7.2 Expense DRAFT/SUBMITTED/REJECTED → `400`; kuzidi balance → `400`; isiyopo/ya B → `404`.
- [ ] 3.7.3 Expense ya location ambayo mtumiaji hana → imekataliwa.
- [ ] 3.7.4 `Other`: referenceId yenye nafasi tupu tu → `400`; hakuna kikomo cha balance; haina customer/supplier.

### 3.8 Namba za payment
- [ ] 3.8.1 Namba ya kawaida: `<receiptPrefix>-YYYYMM-00001` inafuata namba ya mwisho ya mwezi huo; prefix ya settings ikibadilishwa, namba mpya zinaifuata.
- [ ] 3.8.2 Namba maalum (`paymentNumber`) inahifadhiwa ikiwa imesafishwa nafasi; duplicate ndani ya business → `409`, payment ya awali haibadiliki; namba ileile Business B inaruhusiwa.
- [ ] 3.8.3 **S4:** payment yenye `paymentDate` 00:30 EAT tarehe 1 ya mwezi — namba ipo kwenye mwezi upi? Iendane na tarehe ya biashara (EAT).
- [ ] 3.8.4 Requests 5 kwa wakati mmoja → namba 5 tofauti, hakuna `500`.

### 3.9 Idempotency na concurrency
- [ ] 3.9.1 Ombi lilelile mara mbili kwa `idempotencyKey` ileile → payment ileile, jumla haziongezeki mara ya pili.
- [ ] 3.9.2 Key ileile, amount/reference/method tofauti → `409`.
- [ ] 3.9.3 Key inahifadhiwa kama hash (si maandishi halisi) kwenye DB.
- [ ] 3.9.4 Requests mbili kwa wakati mmoja zinazozidi balance kwa pamoja → moja tu inafanikiwa; balance haiwi hasi.

### 3.10 Period lock wakati wa kuunda
- [ ] 3.10.1 Tarehe ndani ya period LOCKED au CLOSED → `409`; hakuna payment/audit/notification.
- [ ] 3.10.2 Tarehe ya siku ya mwisho ya period (23:59 EAT) inazuiwa; tarehe 00:00 EAT ya siku inayofuata inaruhusiwa.

### 3.11 Audit
- [ ] 3.11.1 Payment iliyofanikiwa → audit `Payment CREATE` moja yenye business, user, afterData; ombi lililoshindwa → hakuna audit ya mafanikio.

## 4. Hesabu za invoice pamoja na returns na refunds

- [ ] 4.1 Invoice → payment ya sehemu → return (RECEIVED) → balance = total − paid − returned; status sahihi.
- [ ] 4.2 Return inayozidi kilichobaki → credit (balance hasi) → refund `SalesReturn` OUTFLOW → balance inarudi 0.
- [ ] 4.3 Refund method `requiresReference` bila reference → `400`; refund > credit → `400`.
- [ ] 4.4 **S11:** payment ya tarehe ya nyuma (kabla ya return) dhidi ya invoice yenye return — kikomo cha balance kinalingana na balance halisi ya invoice?
- [ ] 4.5 **S8:** invoice iliyo `RETURNED` — payment/void inayofuata haifuti status `RETURNED` bila sababu.
- [ ] 4.6 **S2:** invoice yenye return + refund: invoice balance, receivables ageing, trial balance AR na summary `totalReceivables` zote zinaonyesha kiasi kilekile.

## 5. Njia nyingine za kuandika payments (uthabiti)

### 5.1 `POST /sales/invoices/:id/payments`
- [ ] 5.1.1 Inafanya kazi kwa invoice ISSUED/PARTIALLY_PAID; DRAFT/CANCELLED → `400`; kuzidi balance → `400`.
- [ ] 5.1.2 Period lock, method hai, location access na business scope zinatekelezwa.
- [ ] 5.1.3 `Idempotency-Key` header: ombi lilelile → payment ileile; tofauti → `409`.
- [ ] 5.1.4 **S6:** method `requiresReference` bila reference → inapaswa kukataliwa kama `/payments/create`.
- [ ] 5.1.5 Payment inayoundwa ina `referenceType=SalesInvoice`, `direction=INFLOW`, namba ya mfululizo uleule (`<prefix>-YYYYMM-`) bila kugongana na `/payments/create`.
- [ ] 5.1.6 **S7:** audit ya `Payment CREATE` na `processedAt` zipo kama njia nyingine (au tofauti iwe imeamuliwa na kuandikwa).
- [ ] 5.1.7 Notification `PAYMENT_RECEIVED` mara moja.

### 5.2 Sales return refund
- [ ] 5.2.1 Refund inaunda payment `SalesReturn` OUTFLOW yenye audit `Payment CREATE`; inaonekana kwenye list, cash flow (OUTFLOW) na detail.

### 5.3 `POST /purchases/orders/:id/payments`
- [ ] 5.3.1 PO approved: payment OUTFLOW, PO status haibadiliki, balance inapungua; kuzidi → `400`.
- [ ] 5.3.2 Period lock, method hai, location, idempotency (key ya body/header) zinatekelezwa.
- [ ] 5.3.3 **S6:** method `requiresReference` bila reference → ikataliwe.
- [ ] 5.3.4 Audit ya payment na namba kutoka mfululizo uleule.

### 5.4 Supplier account payment (UI ya supplier)
- [ ] 5.4.1 Kutoka ukurasa wa supplier, rekodi malipo → `SupplierAccount` payment, statement ya supplier inasasishwa, finance list inaionyesha kama "Supplier account".

### 5.5 Expense pay (Phase 12 — athari tu)
- [ ] 5.5.1 Payment inayotokana na `/payments/expenses/:id/pay` inaonekana kwenye list/detail/cash flow ikiwa `Expense` OUTFLOW yenye link sahihi.

## 6. Orodha na maelezo ya payments

- [ ] 6.1 `GET /payments` bila filter → `data,total,page(1),limit(20)`, mpangilio `paymentDate desc, id desc`.
- [ ] 6.2 Pagination: page/limit halali; `page=0`, `limit=0`, `limit=101`, limit isiyo namba → `400`.
- [ ] 6.3 Filters moja moja: `invoiceId`, `purchaseOrderId`, `expenseId`, `paymentMethodId`, `direction`, `status`, `referenceType`, `sourceType` (SALES_INVOICE, PURCHASE_ORDER, SUPPLIER_ACCOUNT, EXPENSE, OTHER) — kila tokeo linaendana na filter.
- [ ] 6.4 `locationId`: ya business hii inachuja; ya B/isiyopo → `404`.
- [ ] 6.5 `fromDate/toDate`: `from > to` → `400`; **S3:** payment ya 01:00 EAT tarehe X inaonekana kwenye filter ya tarehe X (si X−1).
- [ ] 6.6 `search` kwenye paymentNumber, reference, referenceNumber, transactionId, bankStatementReference, invoice/PO/expense number, customer/supplier name — bila kujali herufi kubwa/ndogo.
- [ ] 6.7 Kila row ina `currency, direction, paymentMethodName, locationName, sourceType, sourceReference, counterpartyName` sahihi kwa kila aina (ikiwemo SupplierAccount na Other).
- [ ] 6.8 `GET /payments/:id` → maelezo kamili (method, invoice/PO/expense na location, customer/supplier, processedBy, reconciledBy); ID isiyopo/ya B → `404`.
- [ ] 6.9 **S9:** mtumiaji restricted anaona payments za location zake + SupplierAccount; payments za `Other` na za location nyingine hazionekani kwenye list wala detail — thibitisha kama ni sera sahihi.

## 7. Reconcile

- [ ] 7.1 Payment hai + `bankStatementReference` → `RECONCILED`, `isReconciled=true`, reconciledBy/At, reference; notes zinaongezwa kwenye notes za awali.
- [ ] 7.2 Reference tupu au nafasi tu → `400`; urefu >160 → `400`.
- [ ] 7.3 Reconcile mara ya pili → `409`; payment VOIDED → `409`; isiyopo/ya B → `404`.
- [ ] 7.4 Audit `RECONCILE` moja; majaribio yaliyoshindwa hayaandiki audit.
- [ ] 7.5 Reconcile haibadilishi amount, balances wala reports (isipokuwa status).

## 8. Void

- [ ] 8.1 Void bila reason / reason ya nafasi tu → `400`; reason >1000 → `400`.
- [ ] 8.2 Void halali → `VOIDED`, voidedBy/At, voidReason (imesafishwa), audit `VOID`.
- [ ] 8.3 Void mara ya pili → `409`; payment RECONCILED → `409` (inahitaji reversal); isiyopo/ya B → `404`.
- [ ] 8.4 Payment ya tarehe ndani ya period LOCKED/CLOSED → void inazuiwa `409`.
- [ ] 8.5 Invoice payment: void inarudisha totalPaid/balance/status (PAID → PARTIALLY_PAID/ISSUED).
- [ ] 8.6 PO payment: void inarudisha deni la PO kwenye payables na PO status haibadiliki.
- [ ] 8.7 Expense payment: void inarudisha `APPROVED`, `isPaid=false`, paidBy/paidAt null, method iliyopangwa inabaki.
- [ ] 8.8 SupplierAccount na Other: void inaondoa athari kwenye supplier statement na cash flow.
- [ ] 8.9 **S5:** void ya refund (`SalesReturn`) payment inarudisha credit kwenye invoice (balance ya invoice inasasishwa).
- [ ] 8.10 Payment iliyovoidiwa haihesabiwi tena kwenye list totals, cash flow, ageing, trial balance, summary.

## 9. Accounting periods

- [ ] 9.1 Create halali (`YYYY-MM-DD`) → `OPEN`; start = 00:00 EAT ya siku ya kwanza, end = 23:59:59.999 EAT ya siku ya mwisho (DB).
- [ ] 9.2 Jina tupu/nafasi, jina >120, tarehe zisizo `YYYY-MM-DD`, start > end → `400`; `status` tofauti na OPEN → `400`.
- [ ] 9.3 Overlap na period yoyote ya business hii (hata CLOSED) → `409`; siku moja baada ya mwisho wa period nyingine → inaruhusiwa.
- [ ] 9.4 Requests mbili za overlap kwa wakati mmoja → moja tu inafanikiwa (advisory lock).
- [ ] 9.5 Period ya Business B haionekani, haizuii, na haigongani na A.
- [ ] 9.6 List (mpangilio `startDate desc`, `periodName`) na get; ID isiyopo/ya B → `404`.
- [ ] 9.7 Lock: OPEN → LOCKED (lockedBy/At); lock ya LOCKED/CLOSED → `409`.
- [ ] 9.8 Reopen: LOCKED → OPEN (lockedBy/At null, audit `REOPEN`); reopen ya OPEN/CLOSED → `409`.
- [ ] 9.9 Close: OPEN au LOCKED → CLOSED (closedBy/At, closingNotes ≤1000 imesafishwa); close ya CLOSED → `409`; CLOSED haiwezi ku-reopen wala ku-lock.
- [ ] 9.10 Period LOCKED/CLOSED inazuia (`409`, bila mabadiliko) kila njia hizi zenye tarehe ndani ya period: `/payments/create`, void, sales payment, refund, invoice issue, invoice cancel (isiyo DRAFT), sales return, PO payment, GRN accept, purchase return approve, expense create/update/submit/delete na expense pay.
- [ ] 9.11 Shughuli zenye tarehe nje ya period iliyofungwa zinaendelea kawaida.
- [ ] 9.12 Kufunga period hakubadilishi rekodi zilizokwishaandikwa.
- [ ] 9.13 Audit `CREATE/LOCK/REOPEN/CLOSE` kwa kila mabadiliko; majaribio yaliyoshindwa hayaandiki audit.

## 10. Financial reports

- [ ] 10.1 Range: `periodId` pekee, au `dateFrom/dateTo` pekee (kuchanganya → `400`); default = mwezi huu hadi sasa; tarehe batili/`from > to` → `400`; period isiyopo/ya B → `404`; **S3:** mipaka ya siku ni ya EAT kama periods.
- [ ] 10.2 Income statement: revenue = invoices (zisizo DRAFT/CANCELLED, kwa issuedDate) − returns; COGS kutoka SALE movements (ukiondoa CUSTOMER_RETURN/SALE_REVERSAL); gross profit, operating expenses (APPROVED/PAID, kwa expenseDate) kwa category/items, margins, net income — linganisha na hesabu ya mkono ya DB. Amua: revenue ijumuishe tax au isijumuishe?
- [ ] 10.3 Cash flow: opening balance (payments zote hai kabla ya start), inflows/outflows, closing balance; groupBy DAILY/WEEKLY (weekStartsOn MONDAY/SUNDAY)/MONTHLY/QUARTERLY/YEARLY kwa siku za EAT; groupBy batili → `400`.
- [ ] 10.4 Receivables ageing: balance kwa invoice (payments + returns hadi `dateAs`, **S2** refunds), bucket kwa dueDate (current, 1–30, 31–60, 61–90, 90+), filter `customerId`, totals na grandTotal.
- [ ] 10.5 Payables ageing: due = orderDate + siku za payment terms za supplier, payments na purchase returns hadi `dateAs`, filter `supplierId`; **S1** SupplierAccount payments.
- [ ] 10.6 Trial balance: items (cash, AR, AP, expense payable, sales, expenses), `isBalanced`, `reportBasis` ya operational summary; `periodId` → asOf = mwisho wa period; **S1/S2**.
- [ ] 10.7 Financial summary: totals zote (sales, tax, purchases, expenses, payments inflow, receivables, payables, inventory value + `inventoryValueAsOf` + method, COGS, netIncome, cashOnHand, netCashFlow, unpaidExpenses); `periodId` na `dateAs` pamoja → `400`; **S1/S2**.
- [ ] 10.8 COGS kwa costing method zote tatu (FIFO, LIFO, WEIGHTED_AVERAGE) kwa data inayojulikana; movements zisizo na unitCost zinatumia fallback ya buyingPrice.
- [ ] 10.9 Payments zilizovoidiwa, invoices DRAFT/CANCELLED na expenses zisizoidhinishwa haziingii kwenye report yoyote.
- [ ] 10.10 **S10:** mtumiaji restricted mwenye `reports.view` — reports zinaonyesha business nzima; amua sera (scoping au kuruhusu) na irekodiwe.
- [ ] 10.11 Rounding ya cents inalingana na source records; hakuna `-0`.

## 11. UI (browser)

- [ ] 11.1 Payments & Finance: orodha, filters zote, search, pagination, safu za direction/source/location, jumla za Money in/out, date validation, empty state, ujumbe wa "no access".
- [ ] 11.2 Payment detail: maelezo yote, link ya source (kwa ruhusa), Reconcile/Void zinaonekana kwa `payments.reconcile`/`payments.void` tu, makosa ndani ya dialog, back link, mobile (375px) bila overflow.
- [ ] 11.3 Periods tab: create/lock/reopen/close kwa dialogs na makosa ndani ya dialog; hali na tarehe kwa EAT; bila `settings.edit` vitufe havionekani.
- [ ] 11.4 Invoice detail → Record payment: methods (default kwanza), reference inayohitajika ikiwa method inataka, kizuizi cha balance, offline → hakuna kinachohifadhiwa, balance/status zinasasishwa.
- [ ] 11.5 PO detail → payment: balance, method, reference, matokeo.
- [ ] 11.6 Supplier → record account payment: statement na credit.
- [ ] 11.7 Reports → Finance: income statement, cash flow (groupBy), ageing, trial balance, summary zinaonyesha takwimu zilezile za API; export.
- [ ] 11.8 Dashboard: kadi za cash/receivables/payables/forecast zinaendana na financial summary.
- [ ] 11.9 Light/dark mode na mobile kwa kurasa zote za finance; hakuna maandishi yaliyoharibika (mojibake).

## 12. Audit, transactions, makosa na usalama

- [ ] 12.1 Audit kwa: payment CREATE (njia zote), RECONCILE, VOID; period CREATE/LOCK/REOPEN/CLOSE — business, user, entity, before/after, muda.
- [ ] 12.2 Atomicity: kosa katikati (mf. method inactive, period lock, balance) haliachi payment/invoice/expense/audit nusu.
- [ ] 12.3 Serialization conflict inajaribiwa tena; ikishindikana inarudisha `409` yenye ujumbe unaoeleweka, si `500`.
- [ ] 12.4 Muundo wa makosa: `400` validation, `401`, `403`, `404`, `409`; ujumbe haufichui SQL, stack, wala data ya business nyingine.
- [ ] 12.5 Responses za API zina `Cache-Control: private, no-store`; logs hazina token wala body.
- [ ] 12.6 Payments na periods haziathiri stock (StockBalance kabla = baada).

## 13. Usafi na invariants za mwisho

- [ ] 13.1 Fixtures zote `PH11-` zimevoidiwa/kufutwa; invoices/PO/expenses za awali zimerudi kwenye baseline (0.5).
- [ ] 13.2 Hakuna invoice/PO/expense yenye balance hasi isiyotarajiwa; jumla za reports zimerudi baseline.
- [ ] 13.3 Backend jest, tsc, eslint; frontend tsc, eslint — zote safi.
- [ ] 13.4 Kila S1–S11 imeamuliwa (bug imerekebishwa au sera imeandikwa).

---

## Mipaka inayojulikana

- Hakuna Chart of Accounts wala journal entries za double-entry; trial balance ni operational summary (`isBalanced` inaweza kuwa `false`).
- Cash on hand = historia ya payments zilizorekodiwa; hakuna opening cash/equity.
- Inventory valuation kwenye summary ni ya sasa, si ya kihistoria (`inventoryValueAsOf`).
- Payment iliyo RECONCILED haiwezi kuvoidiwa; reversal workflow haipo bado.
- Payment ya `Other` inarekodiwa kwa API tu; hakuna fomu ya UI.

## Rekodi ya matokeo

| Kipimo | Matokeo / ushahidi | Tarehe | Fixture / user |
| --- | --- | --- | --- |
| — | Toleo jipya; majaribio bado hayajaanza. | 04/12/2026 | — |
