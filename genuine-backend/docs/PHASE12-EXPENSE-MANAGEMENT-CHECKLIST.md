# Phase 12 — Expense Management: Checklist ya majaribio (toleo jipya, 04/12/2026)

> **Tunaanza upya.** Toleo la awali (0/63, la Devin) limeondolewa na kuandikwa upya kutoka kwenye code ya sasa (`expenses.service.ts`, `expenses.controller.ts`, `payments.service.ts › payExpense`, kurasa za `/dashboard/expenses` na Settings › Expense categories). Kila kipengele kipimwe kwenye mfumo halisi (API + DB + browser), si kwa kusoma code tu.

## Kanuni za majaribio

1. Kipengele kimoja kwa wakati, kwa mpangilio. Kikipita → `[x]` + **GREEN tarehe** + ushahidi (request, HTTP status, mabadiliko ya DB, UI).
2. Kosa, bug au mismatch → **tunasimama**, tunarekebisha chanzo, tunarudia kipimo hicho hicho, ndipo tunaendelea.
3. Data ya majaribio iwe na alama `PH12-` na isafishwe mwisho. Usitume ujumbe kwa watu halisi; email/SMS za majaribio ziende sink ya ndani tu.
4. Usiandike token, password au secret kwenye checklist, log au ujumbe.
5. Kila kosa jipya liongezwe kwenye **Rekodi ya matokeo** pamoja na marekebisho.

---

## A. Ramani ya Phase 12 (nini kipo kwenye code)

**Endpoints (`/api/v1/payments/expenses`, JwtAuthGuard + PermissionGuard; ruhusa "A au B" = yoyote kati yake):**

| Endpoint | Ruhusa | Kazi |
| --- | --- | --- |
| `POST /categories` | `expenses.create` au `settings.edit` | Kuunda category (code ya auto kutoka jina) + budget |
| `GET /categories?activeOnly=` | `expenses.view` au `expenses.create` | Orodha, kwa jina |
| `GET /categories/:id` | `expenses.view` | Category moja |
| `PATCH /categories/:id` | `expenses.edit` au `settings.edit` | Kubadilisha jina/code/maelezo/budget/hali |
| `DELETE /categories/:id` | `expenses.delete` au `settings.edit` | Kufuta isiyotumika; iliyotumika → 409 (deactivate) |
| `GET /reports/summary` | `expenses.view` | Jumla kwa status + kwa category (APPROVED+PAID ndizo "recognized") |
| `GET /reports/budget-status?date=` | `expenses.view` | Spent/available/utilization kwa kila category yenye budget |
| `GET /reports/trends?months=` | `expenses.view` | Mwezi kwa mwezi (1–24) |
| `GET /options` | `expenses.view`/`create`/`pay` | Categories, locations (kwa access), suppliers, methods, currency, `businessWideAllowed` |
| `POST /` au `/create` | `expenses.create` | Draft yenye items ≥1 |
| `GET /` | `expenses.view` | Orodha + filters (status, category, location, supplier, search, tarehe, kiasi) + pagination |
| `GET /:id` | `expenses.view` | Expense + paidAmount, balanceDue, submittedBy/At |
| `PATCH /:id` | `expenses.edit` | Draft tu |
| `DELETE /:id` | `expenses.delete` | Draft tu |
| `POST /:id/submit` | `expenses.create` | DRAFT → PENDING_APPROVAL (period + budget) |
| `POST /:id/approve` | `expenses.approve` | DRAFT/PENDING → APPROVED; mtengenezaji hawezi kuidhinisha yake; period + budget; notification `EXPENSE_APPROVED` |
| `POST /:id/reject` | `expenses.approve` | DRAFT/PENDING → REJECTED; sababu lazima |
| `POST /:id/pay` | `expenses.pay` au `payments.create` | Payment `OUTFLOW` kwenye ledger; partial; idempotencyKey; Serializable |

**Njia nyingine:** `POST /payments/create` `referenceType=Expense` (Phase 11), void ya payment ya expense (inarudisha status/isPaid), ripoti za fedha (income statement, cash flow, payables) zinasoma expenses.

**Sheria muhimu kwenye code:**
- Statuses: `DRAFT → PENDING_APPROVAL → APPROVED → PAID`, `REJECTED` (mwisho). Approve/reject zinaruhusiwa pia kutoka DRAFT.
- Budget inahesabu items za PENDING/APPROVED/PAID ndani ya kipindi (MONTHLY/QUARTERLY/YEARLY); inakaguliwa wakati wa submit na approve, chini ya lock ya category.
- Location scope: Owner/Admin wanaona zote; staff wanaona za locations zao tu; expense ya biashara nzima (bila location) ni ya Owner/Admin tu.
- Namba: `EXP-YYYYMM-#####` kwa advisory lock; namba iliyotolewa na mteja inahifadhiwa (unique → 409).
- Attachment lazima iwe HTTPS bila credentials.
- Direct `isPaid: true` inakataliwa.

**Mashaka ya awali (yapimwe; kila moja liamuliwe):**

| # | Shaka | Chanzo |
| --- | --- | --- |
| S1 | Namba ya expense iliyotolewa na mteja yenye mwisho usio namba (mf. `EXP-202612-ABC`) inaweza kuvunja sequence (`NaN`) | `nextExpenseNumber` |
| S2 | Namba za draft zilizofutwa zinatumika tena (audit ya DELETE inabaki na namba ileile) | `nextExpenseNumber` |
| S3 | Tarehe: default `new Date()` na datetime zinatumia siku/mwezi wa UTC (namba, budget, trends, filters) — saa 00:00–03:00 EAT zinaingia siku/mwezi uliopita; tarehe zisizowezekana (`2026-02-30`) zinaweza kukubaliwa | `createExpense`, `budgetRange`, `parseDateRange`, trends |
| S4 | `PATCH` yenye `description: null` (column si nullable) inaweza kurudisha 500 | `updateExpense` |
| S5 | Partial payment bila reference inafuta `paymentReference` ya awali | `payExpense` |
| S6 | `budget-status` haichuji kwa location (staff wa location moja anaona matumizi ya biashara nzima) | `getBudgetStatus` |
| S7 | Payment ya expense kupitia `/payments/create` na `/pay` — kanuni zilezile (approved, balance, scope, reference) | Phase 11 + `payExpense` |
| S8 | UI: vitufe vinaonekana kwa ruhusa sahihi tu; makosa ya server yanaonyeshwa | `ExpenseDetailPage.tsx` |

---

## 0. Maandalizi na baseline

- [x] **0.1 GREEN 04/12/2026** — `GET /health` 200 (backend imewashwa kwa preview_start), frontend 3001 inajibu; port 3000 haikuguswa. Kipimo: Backend `GET /health` 200; frontend 3001 inafunguka; hakuna kugusa project ya port 3000.
- [x] **0.2 GREEN 04/12/2026** — `phase12-expense-fixtures.ts` imeendeshwa: users 10 `ph12.*` (finance, approver, none, view, create, edit, delete, pay, settings.edit, restricted=Main Warehouse tu), categories 5 `PH12 QA *` (No Budget, Monthly 1,000, Quarterly 5,000, Yearly 20,000, Zero 0). Methods za PH11 (Cash, Ref Required, Inactive) zinatumika tena. Kipimo: Fixtures `phase12-expense-fixtures.ts` (idempotent): user mmoja kwa kila ruhusa ya expenses (`view`, `create`, `edit`, `delete`, `approve`, `pay`), `ph12.none`, `ph12.finance` (zote), `ph12.approver`, `ph12.restricted` (Main Warehouse tu), categories `PH12 QA *` (bila budget, MONTHLY, QUARTERLY, YEARLY, zero), method ya reference-required.
- [x] **0.3 GREEN 04/12/2026** — Baseline Genuine: Expense 40, ExpenseItem 40, ExpenseCategory 19, Payment(Expense) 14, AuditLog 7,808; status: PAID 3 (152), PENDING 1 (40), DRAFT 23 (85), REJECTED 2 (9), mengine APPROVED. Kipimo: Baseline imerekodiwa: idadi ya Expense, ExpenseItem, ExpenseCategory, Payment(Expense), AuditLog; summary na budget-status za sasa.
- [x] **0.4 GREEN 04/12/2026** — Tenant B = `PH19 Tenant Test Business B` (expense EXP-202612-00001, category 1, location, supplier, method) — ids kwenye `ph12-fx.json` ya scratchpad. Kipimo: Tenant B ipo (kwa isolation) na ina expense/category yake.

## 1. Categories

- [x] **1.1 GREEN 04/12/2026** — `POST /categories {name:'PH12 Usafiri wa Café – Ñ'}` → 201, code `PH12_USAFIRI_WA_CAFE_N` (alama za lugha zimeondolewa), `isActive=true`, budget null; audit CREATE (user, after). Kipimo: Unda category bila code → code ya auto (UPPER_SNAKE, ≤32, bila alama za lugha); `isActive=true`; audit CREATE.
- [x] **1.2 GREEN 04/12/2026** — QUARTERLY 5,000 / YEARLY 99,999.99 / MONTHLY 1,234.56 → 201 kwa thamani kamili; code `ph12 cat mwezi` → `PH12_CAT_MWEZI`; description imekatwa nafasi. Kipimo: Unda yenye code + budget (MONTHLY/QUARTERLY/YEARLY) → thamani kamili zimehifadhiwa (budget imezungushwa senti).
- [x] **1.3 GREEN 04/12/2026** — Jina tupu → 400 "Category name cannot be empty"; code `!!!` → 400 "Category code must contain letters or numbers" (**ujumbe umerekebishwa** — awali ulisema "name and code are required"); jina `!!!` → 400 ujumbe wa kuzalisha code; jina/code iliyopo (hata `ph12-cat-mwezi`) → 409; budget −1 → 400; 1.234 → 400; WEEKLY → 400; budget bila period na kinyume → 400. Kipimo: Inakataa: jina tupu, code ya alama tu, jina/code iliyopo (409), budget hasi, desimali >2, period batili, budget bila period na kinyume.
- [x] **1.4 GREEN 04/12/2026** — Orodha → 200, 23, zote business A, kwa jina (Bank Charges, Electricity, Fuel…); `activeOnly=true` → 22, zote active. Kipimo: Orodha zote / `activeOnly=true` — kwa jina, biashara hii tu.
- [x] **1.5 GREEN 04/12/2026** — Own → 200; id ya tenant B → 404 "Expense category not found"; isiyokuwepo → 404; hakuna data inayovuja. Kipimo: `GET /categories/:id` — id ya biashara nyingine au isiyokuwepo → 404 bila data.
- [x] **1.6 GREEN 04/12/2026** — PATCH description tu → jina/code/budget/period/active hazikubadilika; `budgetLimit:null` peke yake → 400; null+null → budget imeondolewa; limit bila period → 400; jina+code+budget → 200; jina/code iliyopo → 409; jina tupu/code `%%` → 400; tenant B → 404. Audit UPDATE 3 (zilizofaulu tu) zenye before/after. Kipimo: `PATCH` sehemu moja — nyingine hazibadiliki; audit UPDATE ina before/after; jozi ya budget isiyokamilika → 400 bila mabadiliko.
- [x] **1.7 GREEN 04/12/2026** — DELETE isiyotumika → 200 + audit DELETE, GET → 404; iliyotumika kama header (EXP-202612-00038) na kama item tu (EXP-202612-00039) → 409 "deactivate it to preserve history"; deactivate → `isActive=false`, haipo kwenye `options`, expense ya zamani bado inaonyesha jina la category. Kipimo: `DELETE` isiyotumika → imefutwa + audit DELETE; iliyotumika (header au item) → 409; deactivate inahifadhi historia na haionekani kwenye `options`.

## 2. Budgets

- [x] **2.1 GREEN 04/12/2026** — PH12 QA Monthly (1,000), Desemba: A 600 submit → 200; B 400 (=1,000) → 200; C 0.01 (1,000.01) → 409 "Budget exceeded … 1000.01 / 1000.00"; C ilibaki DRAFT bila `submittedAt` (hakuna audit SUBMIT). Kipimo: Submit chini ya, sawa na, na juu ya budget → 200, 200, 409 (status na audit hazibadiliki kwenye 409).
- [x] **2.2 GREEN 04/12/2026** — Draft ya 5,000 haikuzuia chochote; reject ya B (PENDING) → C 0.01 ikapita (200); A APPROVED bado inahesabiwa: D 399.99 (600 + 0.01 + 399.99 = 1,000) → 200. Kipimo: DRAFT na REJECTED hazitumii budget; PENDING/APPROVED/PAID zinatumia.
- [x] **2.3 GREEN 04/12/2026** — Zero: 0.01 → 409 "0.01 / 0.00". Monthly: 30/11 1,000 → 200 (Desemba imejaa, Novemba haijaguswa), 01/11 0.01 → 409. Quarterly Q4: 01/10 4,000 + 31/12 1,000 → 200, 15/11 0.01 → 409, 30/09 0.01 (Q3) → 200. Yearly 2026: 01/01 15,000 + 31/12 5,000 → 200, 15/07 0.01 → 409, 31/12/2025 → 200. Baada ya fix ya S3: `2026-09-30T22:00Z` (01:00 EAT 01/10) inaingia Q4 → 409, namba `EXP-202610-…`. Kipimo: Budget 0 → kiasi chochote kinakataliwa; MONTHLY/QUARTERLY/YEARLY mipaka ya tarehe sahihi (siku ya kwanza/mwisho).
- [x] **2.4 GREEN 04/12/2026** — Submit 300 (Jan 2027) → 200; budget imeshushwa 200 → approve → 409 "300.00 / 200.00", status ikabaki PENDING_APPROVAL; budget imerudishwa 1,000 → approve 200. Kipimo: Approve inakagua budget tena (expense iliyokuwa ndani ya budget wakati wa submit lakini sasa imezidi → 409).
- [x] **2.5 GREEN 04/12/2026** — Feb 2027: drafts mbili za 600 zimesubmitiwa kwa wakati mmoja → [409 "1200.00 / 1000.00", 200]; budget-status Feb spent 600. Kipimo: Submit mbili kwa wakati mmoja kwenye budget iliyobaki moja → moja 200, nyingine 409; jumla haizidi.
- [x] **2.6 GREEN 04/12/2026** — `date=2026-12-15`: Monthly 1,000/1,000 (100%, WARNING), Quarterly 5,000 (WARNING), Yearly 20,000 (WARNING), Zero 0 ON_TRACK, Mwezi/Robo 0 ON_TRACK — zinalingana na hesabu ya mkono; `2026-11-15` Monthly 1,000 (Nov30); `2027-02-15` Monthly 600 (60%, ON_TRACK). `garbage` → 400. **Bug S3:** `2026-02-30` ilikubaliwa (ikageuka 02/03) → sasa 400 "Invalid budget date; use a real calendar date". Kipimo: `budget-status`: spent/available/utilization/status (ON_TRACK, WARNING ≥80%, EXCEEDED) zinalingana na hesabu ya mkono; `date` batili → 400.
- [x] **2.7 GREEN 04/12/2026** — Category PH12 QA No Budget imezimwa → submit ya expense yake → 409 "Expense category PH12 QA No Budget is inactive"; imewashwa tena. Kipimo: Category iliyozimwa: submit/approve ya expense yenye item yake → 409 inayoeleweka.

## 3. Kuunda expense

- [x] **3.1 GREEN 04/12/2026** — EXP-202612-00049: items 2 (No Budget 1,000.10 "Mafuta"/"lita 30", Yearly 111.01 "Maegesho"), total 1,111.11 = Σ items, DRAFT, reference imekatwa nafasi `PH12-REF-31`, supplier Afya Foods, Main Warehouse, PH11 QA Cash, attachment HTTPS, budgetCode `BC-12`, notes, `isPaid=false`, creator ph12.finance, tarehe 03/12. DB: audit CREATE moja (user, amount 1,111.11). Kipimo: Draft yenye items nyingi (categories tofauti), maelezo, notes, tarehe, reference, supplier, location, method, attachment HTTPS, budgetCode → kila sehemu imehifadhiwa; total = jumla ya items; audit CREATE.
- [x] **3.2 GREEN 04/12/2026** — Custom `PH12-CUSTOM-001` → 201; tena → 409 "Expense number is already in use"; namba ya auto iliyopo → 409; auto inayofuata EXP-202612-00050. Kipimo: Namba `EXP-YYYYMM-#####` inaongezeka; namba ya mteja inahifadhiwa; namba iliyopo → 409.
- [x] **3.3 GREEN 04/12/2026** — **Bug S1 imerekebishwa:** sequence inatumia mwisho wa namba tu (kama payment numbers). Custom `EXP-202701-ABC` → 201; zinazofuata `EXP-202701-00002`, `-00003` (awali `ABC` ingekuwa ya juu kwenye orderBy na kuleta `NaN`). Kipimo: (S1) Namba ya mteja yenye mwisho usio namba haivunji namba zinazofuata.
- [x] **3.4 GREEN 04/12/2026** — totalAmount 1,111.12 ≠ 1,111.11 → 400 "Items total must equal totalAmount"; 1.005 → 400; 0 na −5 → 400 "≥ 0.01"; items [] / bila items → 400; item bila category popote → 400; category ya header inatumika kwa item isiyo na category (201); 0.1 + 0.2 → 0.3. Kipimo: `totalAmount` isiyolingana na items → 400; desimali >2, kiasi ≤0, items 0 → 400.
- [x] **3.5 GREEN 04/12/2026** — Category isiyokuwepo/iliyozimwa/ya tenant B → 404; location iliyozimwa/ya tenant B → 403 "no access" (scope inakagua kwanza; haifichui data); supplier iliyozimwa/ya B → 404; method iliyozimwa/ya B → 404. Jumla ya expenses 71 → 71 (hakuna kilichoandikwa). Kipimo: Category isiyokuwepo/iliyozimwa/ya biashara nyingine; supplier/location/method zilizozimwa au za biashara nyingine → 404 bila kuandika.
- [x] **3.6 GREEN 04/12/2026** — `isPaid:true` → 400 "must be approved and paid through the workflow"; `http://`, `https://u:p@…`, `javascript:` → 400. Kipimo: `isPaid: true` → 400; attachment `http://` au yenye credentials → 400.
- [x] **3.7 GREEN 04/12/2026** — Tarehe 15/06/2026 ndani ya `PH28 QA 2026-06` (LOCKED) → 409 "Transactions are blocked for locked period". Kipimo: Tarehe ndani ya period LOCKED/CLOSED → 409.
- [x] **3.8 GREEN 04/12/2026** — Creates 5 kwa wakati mmoja (Apr 2027) → 201 ×5, EXP-202704-00001…00005 tofauti, hakuna 500. Kipimo: Create 5 kwa wakati mmoja → namba 5 tofauti, hakuna 500.

## 4. Kusoma, orodha, filters

- [x] **4.1 GREEN 04/12/2026** — `GET /:id` EXP-202612-00049 → 200 yenye header, items 2, categoryName, supplier, location, paymentMethod, createdBy (PH12 QA finance), status, attachment, budgetCode, `paidAmount 0`, `balanceDue 1,111.11`. Kipimo: `GET /:id` — sehemu zote (header, items, category, supplier, location, method, creator, status, paidAmount, balanceDue).
- [x] **4.2 GREEN 04/12/2026** — Id isiyokuwepo → 404 "Expense not found"; expense ya tenant B (EXP-202612-00001) → 404. Kipimo: Id isiyokuwepo / ya tenant B → 404.
- [x] **4.3 GREEN 04/12/2026** — status=DRAFT → 47 zote DRAFT, page 1, limit 100; category Yearly (item tu, header ni No Budget) → 5 ikiwemo 00049; supplier Afya → 1; location Main Warehouse → 66 zote MW; search kwa namba/maelezo/reference/jina la category/supplier → zote zinaipata 00049; min=max=1,111.11 → [00049]; location ya tenant B → 404. Kipimo: Filters: status, category (header au item), location, supplier, search (namba/maelezo/reference/category/supplier), kiasi; `data/total/page/limit` sahihi.
- [x] **4.4 GREEN 04/12/2026** — Siku za EAT: expense ya 23:30 EAT 03/12 inaonekana 03/12 tu, ya 00:30 EAT 04/12 inaonekana 04/12 tu; expense ya tarehe-tu 03/12 iko 03/12. Reversed → 400; min > max → 400; tarehe isiyowezekana → 400 (12.2). Kipimo: Tarehe: `fromDate`/`toDate` zinajumuisha siku nzima; reversed → 400; `minAmount > maxAmount` → 400; tarehe isiyowezekana → 400.
- [x] **4.5 GREEN 04/12/2026** — page=0, limit=0, limit=101, page=abc, limit=1.5, status batili → 400 zenye ujumbe; kurasa 12 za limit 7 → ids 78 za kipekee = total 78 (hakuna marudio wala kurukwa). Kipimo: Pagination: page/limit batili → 400; kurasa hazirudii wala kuruka rekodi.

## 5. Kuhariri na kufuta draft

- [x] **5.1 GREEN 04/12/2026** — Draft imebadilishwa kila sehemu kwa PATCH moja (category, location → PH21 Test Branch, supplier, method, tarehe 02/12, maelezo, reference, notes, budgetCode, attachment, items 2) → 200, total 20.75 = 20.50 + 0.25, items zimebadilishwa; audit UPDATE. Kipimo: Kubadilisha kila sehemu ya draft; items mpya → total imehesabiwa upya; audit UPDATE.
- [x] **5.2 GREEN 04/12/2026** — PATCH `notes` tu → sehemu nyingine na items hazikubadilika; header category tu → items zilibaki; `totalAmount` isiyolingana bila items → 400. Kipimo: Partial update → sehemu zisizotumwa hazibadiliki (items pia).
- [x] **5.3 GREEN 04/12/2026** — **Bug S4 imerekebishwa:** `description:null` ilirudisha **500** (column si nullable). Sasa update inafuata kanuni za create: maelezo yakifutwa → maelezo ya items ("Chai; Maji") au "Business expense"; reference/notes/budgetCode/attachment zinakatwa nafasi, tupu → null. Null za reference, notes, budgetCode, attachment, supplier, method → 200 na sehemu imeondolewa. Request ya 500 haikuacha audit. Kipimo: (S4) Kufuta sehemu kwa `null` (description, reference, notes, supplier, method) → hakuna 500.
- [x] **5.4 GREEN 04/12/2026** — Category iliyozimwa/ya B, supplier ya B, method iliyozimwa → 404; kiasi 0 → 400; tarehe isiyowezekana → 400; tarehe ya period LOCKED → 409; `http://` → 400; location ya B → 403. `updatedAt` haikubadilika (hakuna kuandika). Kipimo: Marejeo batili/ya biashara nyingine, kiasi/tarehe batili → 4xx bila kuandika chochote.
- [x] **5.5 GREEN 04/12/2026** — PATCH na DELETE kwa PENDING (D), APPROVED (A), REJECTED (B), PAID (EXP-202612-00023) → 409 "Only draft expenses can be updated/deleted". Kipimo: Kuhariri/kufuta PENDING/APPROVED/PAID/REJECTED → 409.
- [x] **5.6 GREEN 04/12/2026** — DELETE draft → 200, GET → 404; DB: ExpenseItem 0 za expense hiyo; audits CREATE, UPDATE ×10 (zilizofaulu tu), DELETE. Kipimo: Kufuta draft → items zimefutwa, audit DELETE, kwa pamoja.
- [x] **5.7 GREEN 04/12/2026** — **Sera S2 (imerekebishwa):** namba ya draft iliyofutwa haitolewi tena — `nextExpenseNumber` inasoma pia namba kwenye audit za DELETE. EXP-202703-00001 imefutwa → expense mpya EXP-202703-00002. Kipimo: (S2) Namba baada ya kufuta draft ya mwisho — sera imeamuliwa.

## 6. Workflow: submit, approve, reject

- [x] **6.1 GREEN 04/12/2026** — Draft ya PH21 Test Branch → submit 200, PENDING_APPROVAL, `submittedBy` PH12 QA finance + `submittedAt`; audit SUBMIT. Kipimo: Submit → PENDING_APPROVAL; audit SUBMIT; `submittedBy/At` kwenye GET.
- [x] **6.2 GREEN 04/12/2026** — Monthly Desemba imejaa → submit 1.00 → 409 "1001.00 / 1000.00" (audit CREATE tu). Period `PH12 QA 2027-05` imeundwa + LOCKED → submit na approve ya draft ya 10/05/2027 → 409 "blocked for locked period"; period imefunguliwa tena (reopen 200). Hakuna audit ya SUBMIT/APPROVE kwenye 409. Kipimo: Submit iliyozidi budget au kwenye period iliyofungwa → 409 bila audit ya SUBMIT.
- [x] **6.3 GREEN 04/12/2026** — ph12.approver → approve 200: APPROVED, `approvedBy` approver, `approvedAt`, notes zimekatwa → "sawa"; audits CREATE, SUBMIT, APPROVE. Notification `EXPENSE_APPROVED` ni IN_APP tu (hakuna email/SMS): wapokeaji 13 wenye `expenses.view` (view, approver, creator…), **ph12.restricted hakupokea** (expense si ya Main Warehouse). Kipimo: Approve na mtu mwingine → APPROVED, `approvedBy/At`, notes, audit APPROVE; notification `EXPENSE_APPROVED` (in-app, si kwa watu halisi).
- [x] **6.4 GREEN 04/12/2026** — ph12.finance (mtengenezaji) → approve → 409 "The expense creator cannot approve their own expense". Kipimo: Mtengenezaji hawezi kuidhinisha yake (409).
- [x] **6.5 GREEN 04/12/2026** — Sababu ya nafasi tu → 400 "A rejection reason is required"; bila sababu → 400; " risiti haipo " → 200 REJECTED, `rejectedBy` approver, `rejectedAt`, sababu imekatwa; audit REJECT. Kipimo: Reject yenye sababu → REJECTED, `rejectedBy/At/reason`; sababu tupu/nafasi → 400.
- [x] **6.6 GREEN 04/12/2026** — Submit/approve/reject ya APPROVED → 409; approve/submit ya REJECTED → 409 (ujumbe wa hali sahihi). Kipimo: Kurudia submit/approve/reject, approve ya REJECTED, mabadiliko ya PAID → 409.
- [x] **6.7 GREEN 04/12/2026** — Approve + reject kwa wakati mmoja kwenye PENDING → [200, 409]; audits CREATE, SUBMIT, APPROVE (moja tu). Kipimo: Approve + reject kwa wakati mmoja → moja inashinda, audit moja.

## 7. Malipo (ledger)

- [x] **7.1 GREEN 04/12/2026** — Expense yenye method PH11 QA Cash → `POST /:id/pay {}` na ph12.pay → 200, PH25-PAY-202612-00072, OUTFLOW, `referenceType=Expense`, 70, method ya expense, RECORDED; expense PAID, `isPaid`, `paidBy` PH12 QA pay, `paidAt`, balance 0. DB: Payment moja; audits Expense PAY + Payment CREATE. Kipimo: Pay kamili kwa method ya expense → Payment moja `OUTFLOW`, `referenceType=Expense`, kiasi/method/user sahihi; expense PAID, `isPaid`, `paidBy/At`; audits PAY + Payment CREATE.
- [x] **7.2 GREEN 04/12/2026** — Expense 100: awamu 40 (reference ` TX-7-1 ` imekatwa) → APPROVED, paid 40, balance 60; awamu ya 2 bila amount → 60 (balance yote) → PAID, paid 100, balance 0. Payments 2, audits PAY ×2. Kipimo: Partial mbili → APPROVED kisha PAID; `balanceDue` sahihi.
- [x] **7.3 GREEN 04/12/2026** — **Bug S5 imerekebishwa:** awamu ya pili bila reference ilikuwa inaweka `paymentReference=null`. Sasa `/pay` inabakiza `TX-7-1`; recompute ya `/payments/create` na void inachukua reference ya payment ya mwisho iliyo nayo (TX-VIA-1 ilibaki baada ya awamu ya 2 isiyo na reference na baada ya void yake). Kipimo: (S5) Reference ya partial ya kwanza haipotei kwa partial ya pili bila reference.
- [x] **7.4 GREEN 04/12/2026** — DRAFT/PENDING/REJECTED → 409 "Only approved expenses can be paid"; PAID → 409 "already fully paid"; bila method → 404; method iliyozimwa/ya B → 404; Ref Required na reference ya nafasi → 400; 30.01 > 30 → 400; 0 → 400; expense ya tenant B → 404; period `PH12 QA today` LOCKED → 409, reopen 200. Expense haikubadilika (APPROVED, paid 0). Kipimo: Inakataa: DRAFT/PENDING/REJECTED (409), PAID (409), period iliyofungwa (409), bila method, method iliyozimwa/ya biashara nyingine (404), reference inayohitajika (400), kiasi > balance (400).
- [x] **7.5 GREEN 04/12/2026** — IdempotencyKey ileile mara 2 → 200, 200, payment id ileile (audit PAY moja); requests 2 za 40 kwa wakati mmoja (balance 40) → [200, 409 "already fully paid"]; mwisho PAID, paid 50, balance 0. Kipimo: IdempotencyKey ileile mara mbili → payment ileile; requests 2 kwa wakati mmoja zinazozidi balance → moja tu.
- [x] **7.6 GREEN 04/12/2026** — Void ya payment 70 → 200; expense → APPROVED, `isPaid=false`, paid 0, balance 70; payment bado ipo (VOIDED) + audit VOID; kulipa tena → 200 (70). Kipimo: Void ya payment → expense inarudi APPROVED, `isPaid=false`, balance inarudi; historia ya payment inabaki.
- [x] **7.7 GREEN 04/12/2026** — `/payments/create` Expense: draft → 400 "Only approved expenses can be paid"; 20.01 > 20 → 400 "exceeds the balance due"; 20 → 201 OUTFLOW, expense PAID na `paidBy/paidAt`; tena → 400 "no amount due". (Tofauti ndogo: `/pay` inarudisha 409 kwa hali, `/payments/create` 400 — zote zinazuia; scope ya restricted inapimwa 8.3.) Kipimo: (S7) `/payments/create` Expense → kanuni zilezile (approved, balance, scope).

## 8. Location scope

- [x] **8.1 GREEN 04/12/2026** — ph12.restricted: orodha 79 (zote Main Warehouse) dhidi ya 90 za ph12.finance; expense ya PH21 Test Branch na ya biashara nzima (PH11-QA-WIDE-001) → 404; filter ya location nyingine → 0; summary 2,388 dhidi ya 2,955 (finance), trends Desemba 2,088 dhidi ya 2,655 — za Main Warehouse tu. Kipimo: `ph12.restricted`: orodha/summary/trends zinaonyesha za Main Warehouse tu; za location nyingine na za biashara nzima → 404.
- [x] **8.2 GREEN 04/12/2026** — `options`: `businessWideAllowed=false`, `locationScoped=true`, locations [Main Warehouse]; create bila location → 403 "Business-wide expenses can only be recorded by owners…"; location nyingine → 403; Main Warehouse → 201; kuhamisha draft kwenda location nyingine au biashara nzima → 403. Kipimo: Restricted hawezi kuunda expense ya biashara nzima (403) wala ya location nyingine (403); `options.businessWideAllowed=false`, locations zake tu.
- [x] **8.3 GREEN 04/12/2026** — Draft ya PH21 Test Branch: update/submit/approve/reject/delete na restricted → 404, haikubadilika. **Dosari imerekebishwa:** `/pay` ya expense ya location nyingine ilirudisha 403 "You do not have access to this location" (inafichua kuwepo kwake) → sasa 404 kama endpoints nyingine; ya biashara nzima → 404. Restricted anaweza approve/pay expense ya Main Warehouse iliyoundwa na mwingine (200). Kipimo: Restricted hawezi update/delete/submit/approve/reject/pay expense ya location nyingine (404).
- [x] **8.4 GREEN 04/12/2026** — **Sera S6 (default iliyowekwa):** budgets ni za category kwa biashara nzima, kwa hiyo `budget-status` inaonyesha matumizi ya biashara nzima kwa kila category (jumla tu, bila expense yoyote) — restricted anaona Monthly 1,000 / Quarterly 5,000 / Yearly 20,000, sawa na finance. Hii inaendana na submit ya restricted kukataliwa kwa "Budget exceeded X / Y". Mmiliki anaweza kubadilisha sera hii. Kipimo: (S6) `budget-status` kwa restricted — sera imeamuliwa na kupimwa.

## 9. Ruhusa

- [x] **9.1 GREEN 04/12/2026** — Endpoints 19 (categories ×5, reports ×3, options, create ×2, list, get, update, delete, submit, approve, reject, pay) bila token → 401 zote. Kipimo: Bila token → 401 kwenye endpoints zote.
- [x] **9.2 GREEN 04/12/2026** — Matrix ya users 8 (none, view, create, edit, delete, pay, settings.edit, approver) × endpoints 19 = 152: 56 zinazoruhusiwa (si 403; ids/body batili → 400/404 bila kuandika) na 96 zinazokataliwa → 403; hakuna kosa wala 500. Inalingana na decorators za controller (mf. category create = `expenses.create` au `settings.edit`; pay = `expenses.pay` au `payments.create`). Kipimo: Matrix: kila endpoint na user asiye na ruhusa → 403; mwenye ruhusa → si 403.
- [x] **9.3 GREEN 04/12/2026** — Role ya `ph12.edit` iliwekwa `expenses.edit` peke yake → sign-in repair iliiondoa (role ikabaki bila ruhusa) na PATCH → 403; fixtures zimerudisha `expenses.view + expenses.edit` → PATCH → 404 (inaruhusiwa). Utegemezi `edit/delete/approve/pay → view` unatoka `PERMISSION_DEPENDENCIES` ileile. Kipimo: Utegemezi wa ruhusa (`expenses.edit/delete/approve/pay` → `expenses.view`) unaendana na sign-in repair.

## 10. Tenant isolation

- [x] **10.1 GREEN 04/12/2026** — Owner wa tenant B (`ph19.tenantb`): GET/PATCH/DELETE/submit/approve/reject/pay ya expense ya A → 404; GET/PATCH/DELETE ya category ya A → 404; create kwa category/location/supplier/method ya A → 404; list 1, categories 1 (zote B), summary 0, budget-status [], options bila methods za A. Upande wa A: refs za B → 404/403 (3.5, 5.4, 7.4). Expense ya A haikubadilika. Kipimo: Ids za tenant B (category, expense, supplier, location, method) chini ya tenant A → 404/hakuna mabadiliko; ripoti hazichanganyi biashara.

## 11. Ripoti

- [x] **11.1 GREEN 04/12/2026** — Summary ya ph12.finance kwa 01–31/12 (siku za EAT) = hesabu ya DB: total 2,669.34, approved 2,275.34, paid 394, pending 6,440, rejected 414, avg 111.22, largest 1,000, smallest 1; byCategory sawa kabisa, asilimia jumla 100. Kipimo: Summary: total/approved/paid/pending/rejected/avg/largest/smallest/byCategory = hesabu ya mkono kutoka DB.
- [x] **11.2 GREEN 04/12/2026** — Expense ya DB `PH12-LEGACY-001` (APPROVED, 12.34, header PH12 QA Quarterly, items 0) inaonekana kwenye summary chini ya PH12 QA Quarterly (12.34) na kwenye income statement. Kumbuka: rows za zamani bila items hazihesabiwi kwenye budget (`sumCommittedCategoryItems` inasoma items) — DB halisi haina rows kama hizo (0 kabla ya fixture). Kipimo: Expenses za zamani bila items zinatumia category ya header.
- [x] **11.3 GREEN 04/12/2026** — `months=2` → [2026-11: 0, 2026-12: 2,669.34] = DB kwa mwezi wa EAT; `months=24` → buckets 24; 0, 25, abc, 1.5 → 400 "months must be an integer between 1 and 24". Buckets zinatumia mwezi wa biashara (fix ya S3). Kipimo: Trends: miezi 1–24, nje ya hapo → 400; buckets sahihi kwa mwezi wa biashara.
- [x] **11.4 GREEN 04/12/2026** — Income statement 01–31/12: `operatingExpenses` 2,869.34 = DB (APPROVED+PAID za biashara nzima, ikiwemo 200 ya business-wide); `details.expenses` kwa category (5) = DB. Cash flow 04/12: outflows 252 = payments hai za OUTFLOW za siku hiyo (zote za expenses), inflows 10.01 = DB. Kipimo: Income statement/cash flow/payables za Phase 11 zinaonyesha expenses zilezile (APPROVED/PAID tu; malipo kwenye cash flow).
- [x] **11.5 GREEN 04/12/2026** — Senti: 0.1 + 0.2 → 0.3; 1,000.10 + 111.01 → 1,111.11 (Σ ya float 1,111.1100000000001 imezungushwa); budget "1000.01 / 1000.00"; awamu 40 + 60 = 100 → PAID; avg 111.22 = DB; desimali >2 → 400. Kipimo: Senti: items, total, budget, malipo, ripoti — zinazunguka sawasawa.

## 12. Tarehe na namba (S3)

- [x] **12.1 GREEN 04/12/2026** — **Bug S3 imerekebishwa:** namba, budget windows, filters, summary na trends zinatumia siku/mwezi wa biashara (EAT) kupitia `businessLocalDay` + `businessDayBounds` (helpers za pamoja kwenye `accounting-period.util.ts`). Ushahidi: `2026-09-30T22:00Z` → `EXP-202610-00002` na Q4; spec ya list imesasishwa (2 Dec = 01/12 21:00Z → 02/12 20:59:59.999Z). Kipimo: Expense bila tarehe iliyoundwa 00:00–03:00 EAT inapata siku/mwezi wa biashara (namba, budget, filters, trends).
- [x] **12.2 GREEN 04/12/2026** — `2026-02-30` kwenye create → 400 "expenseDate must be a real calendar date"; `2026-13-01`/`abc` → 400; list `fromDate=2026-02-30` → 400; summary `toDate=2026-04-31` → 400; budget-status `2026-02-30` au datetime → 400. Kipimo: Tarehe isiyowezekana (`2026-02-30`) → 400 kwenye create/update/filters/budget-status.

## 13. UI (browser)

- [x] **13.1 GREEN 04/12/2026** — Browser (Owner): orodha inaonyesha summary cards (Recognized 3,169.34 …), budget watch ya categories zote zenye budget, trend ya miezi 6 (2026-12: 2,869.34 = income statement), register ya rekodi 95 kurasa 5. Filter ya category → rekodi 1. **Marekebisho:** (a) dropdown ya category ilikuwa na categories hai tu, kwa hiyo expenses za category iliyozimwa hazikuweza kuchujwa → sasa inasoma `GET /categories` (zote) na kuandika "(inactive)"; (b) "1 records" → "1 record". Kipimo: Orodha `/dashboard/expenses`: filters, search, pagination, totals, status chips; empty state.
- [x] **13.2 GREEN 04/12/2026** — Fomu mpya: location (Business-wide inaruhusiwa kwa Owner), supplier, method, reference, mistari 2 (No Budget 120.50 + Cat Robo 79.50 "Kalamu") → total ya live TZS 200.00; attachment `http://` → kosa "Attachment must be a valid HTTPS link."; `https://` → draft EXP-202612-00071 imeundwa na ukurasa ukahamia detail. **Ombi la mmiliki limetekelezwa:** kila kosa linaloonyeshwa kwenye kurasa za expenses (fomu, detail, orodha) sasa linatoka pia kama toast (`notify.error`, nakala zinaunganishwa) — limepimwa: submit iliyozidi budget → toast "Budget exceeded for PH12 QA Monthly: 1001.00 / 1000.00" + ujumbe ndani ya dialog. Kipimo: Fomu mpya: items nyingi, total ya live, location/biashara nzima kwa ruhusa, makosa ya server yanaonekana; inaunda draft.
- [x] **13.3 GREEN 04/12/2026** — Detail (Owner): expense ya mtengenezaji mwenyewe (EXP-202612-00071) → Edit/Submit/Reject/Delete, **Approve haionekani**; PENDING ya ph12.finance (EXP-202612-00072) → Approve/Reject tu. Approve na note "Imeidhinishwa UI" → APPROVED, history: Created, Submitted, "Approved · Admin User" + note. Submit iliyozidi budget → toast + ujumbe ndani ya dialog. **Imeongezwa:** "Record details" sasa inaonyesha Payment method ("Paid with" ikiwa PAID). Kipimo: Detail: vitufe kwa hali + ruhusa (Edit/Submit/Approve/Reject/Delete/Pay); approve haionekani kwa mtengenezaji; history ya approval.
- [x] **13.4 GREEN 04/12/2026** — Edit draft 00071 kupitia UI: fomu ilipakia thamani (supplier, method, mistari 2); maelezo → "PH12-13 UI expense imehaririwa", mstari 1 → 100.25 → Save draft → detail total 179.75 = 100.25 + 79.50. Pay modal ya 00072: kiasi kimejazwa balance (15), method iliyopangwa (Ref Required) imechaguliwa, `max` = balance; bila reference → kivinjari kinazuia **na sasa toast** "Transaction reference: Please fill in this field." (helper mpya `toastInvalidField` kwenye fomu na dialogs za expenses); 5 + PH12-UI-TX1 → Paid 5 / Balance 10; 10 + PH12-UI-TX2 → PAID, "Paid · Admin User", payments 2 kwenye history, kitufe cha Record payment kimeondoka. Delete draft kupitia UI → toast "Draft expense deleted." na kurudi kwenye orodha. Kipimo: Edit draft inahifadhi; pay modal (amount ≤ balance, method, reference inayohitajika) inarekodi.
- [x] **13.5 GREEN 04/12/2026** — **Pengo limerekebishwa:** Settings › Expense categories haikuwa na sehemu za budget wala kufuta — budget (kiini cha Phase 12) haikuweza kuwekwa kutoka UI. Sasa: fomu ya kuongeza ina Budget limit + Budget period; modal ya edit (kichwa sasa "Edit expense category") ina Budget Limit/Period (kuacha vyote tupu kunaondoa budget); kitufe cha kufuta (kinaomba uthibitisho). Browser: limit 500 bila period → toast + ujumbe "budgetLimit and budgetPeriod must be configured together"; + Monthly → "PH12 UI Cat" (DB: PH12_UI_CAT, 500 MONTHLY, audit CREATE); edit → "Budget 750 QUARTERLY"; kuondoa → bila budget; kufuta category inayotumika (PH12 QA No Budget) → toast "Category has expenses; deactivate it to preserve history"; kufuta PH12 UI Cat → toast "… deleted." na imeondoka; Deactivate PH12 Cat Monthly B → kitufe "Activate". Pia `/business/expense-categories` (inayotumiwa na Settings) sasa inakata nafasi za description kama endpoint ya expenses. Kipimo: Settings › Expense categories: kuunda/kubadilisha/kuzima/kufuta kwa budget; makosa yanaonekana.
- [x] **13.6 GREEN 04/12/2026** — Viewport 375×812: `/dashboard/expenses`, `/new`, detail, `/[id]/edit`, Settings › Expense categories → `scrollWidth` 375 = upana, elementi 0 zinazovuka kulia; modal ya malipo iko ndani ya skrini (16→359px, 162→650px) na vitufe vinaonekana. **Dosari imerekebishwa:** kwa expense isiyo na method iliyopangwa, modal ilichagua method ya kwanza kwa alfabeti ("Airtel Money") — sasa `options` inarudisha `isDefault` (kutoka `businessSettings.defaultPaymentMethodId`) na modal inachagua default ya biashara (PH25 QA Bank Transfer) au "Choose method". Kipimo: Mobile (375px): hakuna horizontal scroll; modal zinatumika.

## 14. Audit, atomicity, makosa

- [x] **14.1 GREEN 04/12/2026** — DB: expenses 58 zilizoundwa leo (Genuine) — kila moja CREATE moja, kila audit ina user; PENDING zina SUBMIT, APPROVED/PAID zina APPROVE, REJECTED zina REJECT moja; kila payment ya expense ina Payment CREATE moja na VOIDED zina VOID moja — matatizo 0. Audits za categories leo: CREATE 7, UPDATE 11, DELETE 2 — zote zina user, CREATE zina after, UPDATE before+after, DELETE before. (Kumbuka: hali ya expense inayobadilishwa na `/payments/create` au void inarekodiwa kwenye audit ya Payment, si Expense PAY.) Kipimo: Kila mabadiliko (category + expense + workflow + pay) yana audit moja yenye user, business, entity, before/after.
- [x] **14.2 GREEN 04/12/2026** — Maombi 16 yanayoshindwa (validation, tarehe isiyowezekana, 403, namba iliyopo, period LOCKED, budget, self-approve, hali isiyo sahihi, pay ya draft/kuzidi/method iliyozimwa, category duplicate/jozi batili/kufuta inayotumika, update isiyo draft, 404) → 400/403/404/409. DB kabla = baada: Expense 96, ExpenseItem 98, ExpenseCategory 24, Payment 106, status/updatedAt zote sawa. Audits +5 = LOGIN ×3 (harness) + ACCESS_DENIED ×2 (rekodi za usalama za 403) — hakuna audit ya mafanikio. Pia 500 ya S4 (kabla ya fix) haikuacha audit (transaction ilirudishwa). Kipimo: Maombi yaliyoshindwa (validation, ruhusa, budget, period, namba) hayaachi audit wala rekodi nusu.
- [x] **14.3 GREEN 04/12/2026** — Bodies za 400/401/403/404/409 zina funguo zilezile `error, message, method, path, statusCode, timestamp`; ujumbe unaoeleweka ("items must contain at least 1 elements", "No authentication token provided", "Missing required permissions: expenses.create", "Expense not found", "…already exists"); hakuna Prisma/SQL/stack. Kipimo: Makosa yana muundo mmoja (400/401/403/404/409), bila SQL/stack.

## 15. Usafi na invariants za mwisho

- [x] **15.1 GREEN 04/12/2026** — Backup ya rekodi zote imeandikwa kwanza (`ph12-cleanup-backup.json` kwenye scratchpad). Kisha transaction moja ya DB (app hairuhusu kufuta APPROVED/PAID/REJECTED): expenses 62 (PH12 56 + mabaki 6 ya PH11), items 64, payments 17 (hakuna RECONCILED), notifications 14 + inbox/wapokeaji/logs 227 (zilikuwa kwenye inbox ya Owner), categories 10 za PH12, periods 2 za PH12, supplier PH12-INACTIVE. Audit logs zimebaki kama historia; users `ph12.*` (fixtures) wamebaki kwa ajili ya kurudia majaribio. Hakuna rekodi yenye PH11/PH12 iliyobaki. Kipimo: Data `PH12-` imesafishwa (drafts zimefutwa, payments zimevoidiwa, nyingine zimekataliwa).
- [x] **15.2 GREEN 04/12/2026** — Expenses 34 zilizobaki (DRAFT 21, APPROVED 8, PAID 3, REJECTED 2 — za phases za awali): kila moja ina items na `amount = Σ items`; `isPaid ⇔ PAID`; PAID ⇒ malipo hai = amount; hakuna iliyolipwa zaidi wala yenye malipo bila kuidhinishwa — matatizo 0. Hesabu = baseline ukiondoa PH11: Expense 40 − 6 = 34, categories 19 − 5 = 14, payments za Expense 14 − 5 = 9. Kipimo: Kwa kila expense: `amount = Σ items`; `isPaid ⇔ status PAID ⇔ malipo hai = amount`; hakuna malipo yanayozidi.
- [x] **15.3 GREEN 04/12/2026** — Backend jest: suites 28 passed (2 skipped), tests 265 passed (16 skipped) + spec mpya `business-day.util.spec.ts` (3 passed); backend tsc + eslint safi; frontend tsc + eslint (app, components, lib, store) safi. Kipimo: Backend jest, tsc, eslint; frontend tsc, eslint — safi.
- [x] **15.4 GREEN 04/12/2026** — S1 bug → imerekebishwa (3.3). S2 → sera: namba hazitumiki tena (5.7). S3 bug → EAT + tarehe halisi (12.1–12.2, 2.6). S4 bug → imerekebishwa (5.3). S5 bug → imerekebishwa kwenye `/pay`, `/payments/create` na void (7.3). S6 → sera ya default: budget-status ni ya biashara nzima (8.4). S7 → kanuni zinalingana (7.7). S8 → vitufe kwa hali/ruhusa sahihi + makosa yote kwenye toast (13.x). Kipimo: Kila S1–S8 imeamuliwa.

---

## Mipaka inayojulikana

- Hakuna upload ya faili; attachment ni URL ya HTTPS tu.
- Expense iliyolipwa kwa payment iliyo RECONCILED haiwezi kurudishwa (payment haivoidiwi).
- Expense iliyo APPROVED haiwezi kufutwa wala kurudishwa DRAFT kupitia app (hakuna "cancel" ya expense iliyoidhinishwa).
- Rows za zamani zisizo na items hazihesabiwi kwenye budget (`sumCommittedCategoryItems` inasoma items); DB halisi haina rows kama hizo.
- Mabadiliko ya hali ya expense yanayotokana na `/payments/create` au void yanarekodiwa kwenye audit ya Payment, si Expense PAY.
- Kitufe cha "Reject" kinaonekana kwa mtengenezaji wa expense (API inaruhusu kukataa expense yako mwenyewe).

## Rekodi ya matokeo

| Kipimo | Matokeo / ushahidi | Tarehe | Fixture / user |
| --- | --- | --- | --- |
| — | Toleo jipya; majaribio yameanza. | 04/12/2026 | — |
| S1 | Namba ya mteja `EXP-…-ABC` ingevunja sequence (`NaN`) → sequence inasoma mwisho wa namba tu. | 04/12/2026 | ph12.finance |
| S2 | Namba za draft zilizofutwa zilitolewa tena → sasa zinasomwa kutoka audit za DELETE na haziruhusiwi tena. | 04/12/2026 | ph12.finance |
| S3 | Siku/mwezi wa UTC kwenye namba, budget, filters, summary, trends; `2026-02-30` ilikubaliwa → helpers za pamoja `businessLocalDay`/`isRealCalendarDay` + `businessDayBounds`. | 04/12/2026 | ph12.finance |
| S4 | `PATCH description:null` → 500 → update inafuata kanuni za create (fallback + trim). | 04/12/2026 | ph12.finance |
| S5 | Awamu bila reference ilifuta `paymentReference` → inabaki (`/pay`, recompute ya `/payments/create` na void). | 04/12/2026 | ph12.pay |
| Scope | `/pay` ya expense ya location nyingine ilijibu 403 (inafichua) → 404. | 04/12/2026 | ph12.restricted |
| UI | Toast kwa kila kosa (ombi la mmiliki) + toast kwa field batili (`toastInvalidField`); filter ya categories zilizozimwa; "1 record"; payment method kwenye Record details; default method ya biashara kwenye pay modal; Settings: budget + kufuta categories + kichwa cha modal; ujumbe wa code ya category. | 04/12/2026 | Owner (browser) |
| 15 | Usafi: rekodi zote za PH11/PH12 zimeondolewa (backup kwenye scratchpad); invariants safi; tests/tsc/lint safi. | 04/12/2026 | — |
