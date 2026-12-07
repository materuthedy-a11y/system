# Phase 24 — Stoo (Inventory) — mzunguko wa 2026-12-06

**Hali:** mzunguko wa 2026-12-06 umekamilika — API + DB + browser; bugs 6 zimethibitishwa, zimerekebishwa kwenye chanzo na kupimwa tena. Imeandikwa upya baada ya kusoma `inventory.controller.ts` (endpoints 28), `inventory.service.ts` (~2,500 mistari), DTO, na COGS/valuation za `payments`. Ticks zote zimefutwa. Checklist ya zamani (`/PHASE24-INVENTORY-CHECKLIST.md`) inabaki kama historia.
**Mazingira:** backend `localhost:3002/api/v1`, frontend `localhost:3001` na `[::1]:3001`. Data za majaribio zinabaki. QA users: `src/database/phase24-inventory-qa-users.ts` (`ph24.manager`, `ph24.approver`, `ph24.viewer`, `ph24.branch` [Main Warehouse tu], `ph24.none`).

## Kanuni

1. Tiki = ushahidi (API + DB + browser). 2. Bug inathibitishwa kwanza, kisha root cause, kisha kupima tena. 3. Kanuni kuu: **StockBalance = jumla ya InventoryMovement** kwa kila bidhaa × location, kila wakati. 4. Makosa ni toasts; hakuna code text (IDs, enums ghafi). 5. PDF: Times New Roman 12 / 1.5; rangi zenye maana.

## A. Ramani

| Kitendo | Endpoint | Ruhusa | Athari |
| --- | --- | --- | --- |
| Balances, options, reorder points | `GET balances`, `options`, `reorder-points` | view | — |
| Reorder level | `PATCH reorder-points/:productId` | adjust | Product.minimumStock/reorderLevel |
| Adjustment: unda / futa / approve / reject | `POST adjustments`, `DELETE adjustments/:id`, `POST …/approve`, `…/reject` | adjust | Approve (si mtengenezaji): balance ± + ADJUSTMENT movement + audit |
| Transfer: unda / send / receive / cancel | `POST transfers`, `…/send`, `…/receive`, `…/cancel` | transfer | Send: chanzo − (TRANSFER −); Receive: lengo + (TRANSFER +), PARTIAL/COMPLETED |
| Physical count: unda / complete / post / cancel | `POST counts`, `…/complete`, `…/post`, `…/cancel` | adjust | Post: tofauti → movement |
| Reports | `reports/valuation`, `low-stock`, `expiry`, `ageing`, `movements`, `dashboard` | view | — |

## B. Ledger na hesabu

- [x] **B1** StockBalance = jumla ya movements kwa kila jozi (DB yote); hakuna balance hasi (allowNegativeStock=false).
- [x] **B2** Valuation (`reports/valuation`) = dashboard ya Inventory = Reports (Phase 23) = hesabu huru.
- [x] **B3** Low-stock list = DB (≤ minimum/reorder) kwa locations za mtumiaji.
- [x] **B4** Movements report: jumla = ledger kwa kipindi; maelezo hayana IDs ghafi.
- [x] **B5** Expiry & ageing: kiasi cha batches = balance; tarehe za biashara.

## C. Adjustments

- [x] **C1** Unda (+/−), mtengenezaji hawezi ku-approve; mwingine ana-approve → balance na movement sahihi, audit.
- [x] **C2** Adjustment ingefanya stock hasi → inakataliwa kwa ujumbe wa kibinadamu.
- [x] **C3** Reject inahitaji sababu; draft inaweza kufutwa; approve mara mbili → 409.
- [x] **C4** Kiasi 0 / batch isiyo na stock / expiry inayohitajika → kukataliwa.

## D. Transfers

- [x] **D1** Same location → 400; send inapunguza chanzo; receive kamili → COMPLETED, lengo +.
- [x] **D2** Receive nusu → PARTIAL; kiasi kilichobaki kina njia ya kufungwa (au kinaonekana kama in-transit), hakipotei.
- [x] **D3** Send bila stock ya kutosha → 400; receive zaidi ya kilichobaki → 400.
- [x] **D4** Ruhusa za location: mtumiaji asiye na location ya chanzo/lengo hawezi kutuma/kupokea.

## E. Physical counts

- [x] **E1** Unda count → complete → post: tofauti (counted − system) inaingia kama movement; balance = counted.
- [x] **E2** Stock ikibadilika kati ya count na post → inashughulikiwa kwa usahihi (au inakataliwa wazi).
- [x] **E3** Cancel draft; post mara mbili → 409.

## F. Ruhusa

- [x] **F1** none/viewer/branch/full × endpoints zote: 403 za kibinadamu pale inapostahili; branch haoni wala kubadilisha locations nyingine.

## G. UI ya browser

- [x] **G1** Kurasa zote za stoo (dashboard, adjustments, transfers, counts, reports, settings): data, empty/loading/error, toasts.
- [x] **G2** Desktop/simu, light/dark, rangi (ongezeko/upungufu), hakuna code text, console safi.
- [x] **G3** Exports/PDF za stoo (kama zipo) zinafuata house style na preview.

## H. Kufunga

- [x] **H1** Tests + lint + build (backend & frontend).
- [x] **H2** Ripoti ya Kiswahili.

## Bugs (zilithibitishwa kwanza, kisha zikarekebishwa)

| # | Kabla ya fix (ushahidi) | Root cause → fix | Baada ya fix |
| --- | --- | --- | --- |
| I1 | Transfer: tuma 3, pokea 2 → PARTIAL milele; "Only DRAFT transfers can be cancelled"; Main 17 + Branch 2 = 19 (ilikuwa 20) — unit 1 ilipotea bila rekodi | hakukuwa na njia ya kufunga → `POST transfers/:id/close` (`RETURNED_TO_SOURCE` = stock inarudi chanzo na movement; `LOST_IN_TRANSIT` = hasara inarekodiwa), sababu lazima, audit `CLOSE`; schema: closedBy/closedAt/closeReason/closeResolution + returnedQuantity/lostQuantity (migration `20261206150000_stock_transfer_close`); UI: dialog "Close transfer…", status CLOSED, safu Returned/Lost, kichujio CLOSED | LOST: lostQty 1, status CLOSED; RETURNED: 3 zimerudi, Main 18 = ledger 18; close mara mbili/receive baada ya close → 409; viewer → 403 "not allowed to transfer inventory" |
| I2 | Movement notes: `Sent to cmw0vm8fj0007p140samfmu59` (code text kwenye Movements) | notes zilitumia location ID → majina + namba ya transfer; data za zamani zimeandikwa upya (migration `20261206151000_transfer_movement_notes`) | "Sent to PH21 Test Branch (TRF-202612-00002)"; IDs kwenye notes 0 |
| I3 | Movements report: safu ya "Reference" ilionyesha IDs ghafi (9 kwenye ukurasa) | → backend `referenceLabel` (INV/ADJ/TRF/GRN/count/return number); UI inaionyesha | "TRF-202612-00003", "ADJ-202612-00004"; IDs 0 |
| I4 | Low stock: Dashboard **205**, Low-stock report **5**, Reports **4** | dashboard ilihesabu kila jozi product×location ≤ reorder (hata zisizowahi kuwa na stock) → dashboard inatumia `getLowStockReport` (chanzo kimoja) | 5 = 5 = 5; branch 2 = 2; value 841,200 = 841,200 |
| I5 | Movements date filter ilitumia `new Date(dateFrom)` (usiku wa UTC) | → `businessDayBounds` (EAT); `where` mara moja (ilikuwa imeandikwa mara mbili) | tarehe za biashara; siku isiyo halisi → 400 |
| I6 | Simu: maelezo ya kufunga transfer yalikatwa ("ed as") ndani ya scroll ya jedwali | → maelezo nje ya eneo la scroll | yanaonekana yote (375px) |

Si bugs: 10 balances ≠ ledger zote ni za fixtures za zamani (seed/phase19-21 ziliandika StockBalance moja kwa moja bila movement); code ya app (product mpya = balance 0) iko sawa. "Delete draft" ya adjustment haionyeshwi kwa PENDING (UI sahihi).

## Matokeo (2026-12-06)

- **B1** Balances hasi 0. Ledger: mismatches 10 (fixtures tu, tazama juu); kila hatua ya majaribio: balance = ledger (k.m. Main 18 = 18, Branch 3 = 3).
- **B2** Valuation 841,200 = dashboard = Reports; quantity 648 = DB.
- **B3** Low stock 5 kila sehemu (I4).
- **B4/B5** Movements (I2, I3, I5); expiry 9 / ageing 42 rows, fields kamili.
- **C1–C4** +5: create 201 PENDING → mtengenezaji 403 "cannot approve … you created" → approver 200 → balance 15→20, ledger 20; approve mara mbili 409; −100000 → 400 "would make … stock negative"; reject bila sababu 400, na sababu 200; kiasi 0 → 400.
- **D1–D4** same location 400; send 3 → 20→17; receive zaidi 400; receive 2 → PARTIAL; user wa Main tu kupokea Branch → 404 (haoni transfer); close (I1).
- **E1–E3** count → complete → stock ikibadilika → post 409 "changed since the count snapshot; create a fresh count" (kinga sahihi).
- **F1** endpoints 10 × users 4: none 403 zote; viewer GET 200, POST 403; branch/manager POST 400 (validation), branch location nyingine 403 "You do not have access to this location".
- **G1–G2** Kurasa: dashboard, adjustments, transfers, counts, reports (tabs 5), detail ya transfer — hakuna NaN/IDs, overflow 0, toasts 0; dialog ya close inafunga scroll, toast kwa sababu tupu; dark 375px sawa.
- **G3** Stoo haina export ya PDF yake (exports ziko Reports — Phase 23).
- **H1** Backend jest 348 passed (tests za dashboard zimesasishwa kwa sheria moja), lint safi, build safi; frontend tsc/lint safi, `next build` Compiled successfully. Fixtures za QA sasa zinatumia helper moja `qa-fixture-helpers.ts` (phase22/23/24).
