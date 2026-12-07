# Phase 27 — Wasambazaji (Suppliers) — mzunguko wa 2026-12-07

**Hali:** mzunguko umekamilika — API + DB + browser; bugs 9 zimethibitishwa, zimerekebishwa kwenye chanzo na kupimwa tena; uamuzi wa sera ya kihesabu (P1) umeidhinishwa na mmiliki na umetekelezwa. Imeandikwa baada ya kusoma `supplier.service.ts` (~980 mistari), DTO 3, controller (endpoints 9 za suppliers), schema (`Supplier`, `SupplierContact`, `SupplierAddress`, `SupplierPhoto`), `payments.service.ts` (payables ageing) na kurasa za frontend (`SuppliersPage`, `SupplierForm`, `[id]/page.tsx`, `ImportSuppliersModal`). Checklist ya zamani (`/PHASE27-29-30-IMPLEMENTATION-CHECKLIST.md`, 29/11–02/12) inabaki kama historia.
**QA:** `ph26.admin` (Admin, ruhusa zote za suppliers); fixtures `PH27Q …` zinabaki (data za majaribio hazifutwi).

## Kanuni

1. Tiki = ushahidi (API + DB + browser). 2. Bug inathibitishwa kwanza, kisha root cause, kisha kupima tena. 3. Hesabu moja kila ukurasa (supplier, Payables ageing, Dashboard). 4. Makosa ni toasts; hakuna code text. 5. Exports: format ya tarehe ya biashara + preview kabla ya kupakua. 6. Desktop/simu, light/dark, rangi.

## A. Kuunda na kuhariri

- [x] **A1** Kuunda kwa field za lazima tu (jina, email, simu, terms) → 201; opening balance na status zina defaults.
- [x] **A2** Jina: tupu / herufi 1 / >120 → 400 ya kibinadamu; jina rudufu (herufi kubwa/ndogo, nafasi) → 409 linalotaja supplier aliyepo; kubadilisha jina kuwa la mwingine → 409.
- [x] **A3** Namba ya supplier (SUP-00001…) haigongani hata baada ya supplier kufutwa; code ya mtumiaji iliyokwisha tumika → 409.
- [x] **A4** Kuunda ni atomic: kosa lolote (k.m. picha mbaya) haliachi supplier nusu.
- [x] **A5** Kuunda / kuhariri / kufuta vinarekodiwa kwenye audit kwa maelezo yanayosomeka (namba + jina, si ID).

## B. Orodha, statement na hesabu

- [x] **B1** Orodha: search, status, terms, sort, pagination sahihi.
- [x] **B2** Payable / credit ya supplier = Payables ageing = Dashboard (hesabu moja), na deni linazaliwa mzigo unapokubaliwa (GRN), si PO inapoidhinishwa.
- [x] **B3** Statement ya mwezi: opening + purchases − payments − returns = closing; mwezi wa biashara (EAT).

## C. Kufuta na kuzima

- [x] **C1** Supplier mwenye historia/opening balance hafutiki (ujumbe wa kibinadamu); asiye na historia anafutika; kuzima/kuwasha kunahifadhi historia.

## D. Import / Export

- [x] **D1** Import ya CSV: mstari usio na opening balance/status unakubaliwa; mistari mibaya inaripotiwa kwa maneno.
- [x] **D2** Export: tarehe kwa format ya biashara; preview kabla ya kupakua (Suppliers na Customers, kwa usawa).

## E. Ruhusa

- [x] **E1** View/create/edit/delete: wasio na ruhusa → 403 ya kibinadamu; UI inaficha vitendo.

## F. UI ya browser

- [x] **F1** Kurasa zote (orodha, detail, fomu): makosa ni toasts; hakuna enums ghafi (FULLY_RECEIVED, PURCHASE); desktop/simu, light/dark, contrast.

## G. Kufunga

- [x] **G1** Tests + lint + build.
- [x] **G2** Ripoti ya Kiswahili.

## Bugs (zilithibitishwa kwanza, kisha zikarekebishwa)

| # | Kabla ya fix (ushahidi) | Root cause → fix | Baada ya fix |
| --- | --- | --- | --- |
| S1 | **Hakuna supplier mpya anayeweza kuundwa** baada ya mmoja kufutwa: kuunda bila code → 409 "Supplier name or code already exists" kila mara | code = `count + 1` (inagongana na iliyopo) → helper ya pamoja `nextSequentialCode` (baada ya code ya juu kabisa); Customers wanaitumia pia (logic moja) | SUP-00010, 00011, 00012… baada ya kufuta |
| S2 | Kubadilisha jina kuwa la supplier mwingine → 200 (wawili "Test Supplier Ltd"); jina rudufu liliangaliwa kwa herufi sawa tu | → `_assertNameAvailable` bila kujali herufi kubwa/ndogo, kwa create na edit | 409 "A supplier named "test supplier ltd" already exists (SUP-00001)" |
| S3 | Jina "   " / "X" lilikubaliwa (`IsString` tu) | → `PartyName('Supplier')` (trim, herufi 2–120), shared na Customers | 400 "Supplier name must be at least 2 characters" |
| S4 | `openingBalance` na `isActive` zililazimishwa: mstari wa import usio nazo → 400 | → hiari (defaults 0 na Active) | import `PH27Q Import Min` → SUP-00014 |
| S5 | Kuunda si atomic: picha mbaya ilikaguliwa **baada** ya supplier/contacts/anwani kuundwa | → picha na jina/code vinakaguliwa kwanza; supplier + contacts + anwani + picha + audit ndani ya transaction moja; mbio za P2002 → 409 ya kibinadamu | picha mbaya → 400, rows 0 |
| S6 | Audit: kuunda/kuhariri havikurekodiwa; kufuta kuliandika ID ghafi ("Deleted supplier 4a25608b-…") | → audit CREATE/UPDATE/DELETE yenye namba + jina, na before/after ya field zilizobadilika | "Created supplier SUP-00010 (PH27Q Code C)", "Deleted supplier SUP-00014 (PH27Q Delete Me)" |
| S7 | Export (Suppliers **na** Customers): tarehe ISO ghafi; inapakuliwa moja kwa moja bila preview | → `businessDateFormatter` (format ya biashara); preview ya `ExportPreviewModal` kabla ya kupakua. Safu zinabaki na majina ya import (faili linaweza kurudishwa) | `createdAt` = "07/12/2026 14:50"; preview ya jedwali |
| S8 | Makosa kama banners nyekundu (orodha ya Suppliers, Customers, detail, fomu); enums ghafi kwenye detail (`FULLY_RECEIVED`, `PURCHASE`) | → `useToastedError` (toast); kupakia kukishindwa → hali tulivu yenye Retry; `readable()` | "Fully received", "Payment"; toast ya simu |
| S9 | **Rangi, mfumo mzima (dark):** kanuni ya `globals.css` iligeuza kila `text-white` kuwa kijivu, hata juu ya vitufe/badges za rangi → 2.66:1 (ACTIVE, Record supplier payment, New purchase order) | → maandishi juu ya rangi kamili yanabaki meupe; emerald-600/500 chini ya maandishi meupe → emerald-700 (5.5:1); badge ya ACTIVE (light) emerald-700 | contrast: simu dark 128/128 + 99/99, simu light 128/128 + 99/99 |

## P1 — Deni kwa msambazaji linaanza mzigo unapokubaliwa (uamuzi wa mmiliki: "Ndiyo, badilisha")

| Kabla (ushahidi) | Root cause → fix | Baada (ushahidi) |
| --- | --- | --- |
| Deni lilihesabiwa tangu PO **inapoidhinishwa**: PO 3 zisizopokelewa (ORDERED) = TZS 5,890 zilihesabiwa kama deni; PO iliyopokelewa 1/3 ilihesabiwa 2,700 badala ya 900. Jumla 17,262 kila ukurasa | Kurasa tatu zilisoma `PurchaseOrder.totalAmount` → chanzo kimoja `acceptedSupplierBills` (`common/utils/supplier-bills.util.ts`): kila GRN iliyokubaliwa ni bili moja, ya tarehe ya kupokea, thamani = sehemu iliyokubaliwa ya PO (kodi/usafiri kwa uwiano), senti kutoka jumla inayoendelea (PO ikipokelewa yote = jumla yake kamili). Inatumiwa na ukurasa wa supplier (jumla + statement), Payables ageing, financial summary na Dashboard. Malipo ya PO na returns zinalipa bili za zamani za PO hiyo kwanza; ziada inakuwa credit; umri wa deni = tarehe ya bili + terms | Hesabu huru (DB) **9,572** = ukurasa wa suppliers **9,572** = Payables ageing **9,572** = Dashboard **9,572**. Test Supplier Ltd 0 + 7,172 − 1,700 − 900 = 4,572; credit −100; opening 5,000. Statement ya Novemba SUP-00001: mistari "PH20-SEED-PARTIAL-001 · GRN-202611-00001 — 900" (si 2,700) |

Tests mpya: `supplier-bills.util.spec.ts` (4): PO bila mzigo = 0; sehemu iliyokubaliwa tu (9/10, iliyokataliwa haidaiwi) 675.01; mzigo kwa awamu 3 = jumla kamili 1,000.01 kwa senti; GRN ACCEPTED tu, PO si DRAFT/CANCELLED, hadi tarehe iliyoombwa.

Si bugs: kufuta supplier mwenye historia/opening balance → 400 ya kibinadamu; Salesperson → 403; Manager kufuta → 403. Namba ya supplier aliyefutwa mwisho inaweza kutumika tena (SUP-00014); audit inamtaja kwa jina pia.

## Matokeo (2026-12-07)

- **A1** minimal → 201 SUP-00012. **A2** S2, S3. **A3** S1; code ya mtumiaji `sup-00001` → 409 "Supplier code sup-00001 is already in use". **A4** S5. **A5** S6.
- **B1** total 11; search "ph27q" 4; INACTIVE 1; OVERDUE 2; sort jina kurasa 1+2 zimepangwa, bila kurudiana. **B2** kabla 17,262 kila ukurasa → baada ya P1 9,572 kila ukurasa (= hesabu huru). **B3** Novemba SUP-00001: 0 + 7,172 − 1,700 − 900 = 4,572 (= hesabu huru; kabla 10,772 / 8,172); mstari 9; mwezi mbaya → 400.
- **C1** opening balance → 400 "Cannot delete a supplier with account history…"; zima/washa 200/200; bila historia → 200 + audit.
- **D1** import: halali ok; "X" → "Supplier name must be at least 2 characters"; "test supplier ltd" → 409 ya jina. **D2** S7 (browser).
- **E1** Salesperson → 403 "not allowed to view suppliers"; Manager kufuta → 403 "not allowed to delete suppliers".
- **F1** S8, S9 (browser: preview ya export, enums zinazosomeka, toast ya fomu, contrast/overflow simu dark/light).
- **G1** Backend jest 384 passed / 48 suites (mpya: `supplier.rules.spec.ts` 6, `supplier-bills.util.spec.ts` 4), eslint safi, `nest build` safi. Frontend tsc/eslint safi, `next build` "Compiled successfully".
