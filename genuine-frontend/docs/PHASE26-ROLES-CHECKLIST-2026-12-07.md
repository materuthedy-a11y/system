# Phase 26 — Roles na ruhusa (audit ya mfumo mzima) — 2026-12-07

**Hali:** audit imekamilika — endpoints 294 × roles 7 (calls 1,527) + browser kwa kila role; bugs 5 zimethibitishwa, zimerekebishwa kwenye chanzo na kupimwa tena.
**QA users:** `src/database/phase26-role-qa-users.ts` (password PH26test!2026). Roles za mfumo hazibadilishwi na fixture. Roles maalum ziliundwa **na Admin kupitia API**, kama Owner/Admin halisi angefanya.

## A. Roles zilizopo na zinachopaswa kuona

| Role | Aina | Ruhusa (kwa ufupi) | Menu inayoonekana (browser) |
| --- | --- | --- | --- |
| Owner | mfumo | zote 54 + kufunga biashara / kuhamisha umiliki | zote + Danger zone |
| Admin | mfumo | zote isipokuwa users.delete; hawezi kumpa mtu Owner wala kumsimamia Owner | zote, bila Danger zone |
| Manager | mfumo | kazi za kila siku (mauzo, stoo, manunuzi, malipo, matumizi, ripoti, insights, collections, **gharama**) — bila users/settings/audit | tawi moja: Sales, Products, Inventory, Purchases, Customers, Suppliers, Payments, Collections, Expenses, Insights (Overview/Reports zimefichwa — R2) |
| Salesperson | mfumo | mauzo, wateja, kuona bidhaa na stoo, kupokea malipo | Sales, Products, Inventory, Customers — **bila gharama/margin** |
| PH26Q Cashier | maalum | sales.view, customers.view, payments.view/create | Sales, Customers, Payments & Finance |
| PH26Q Storekeeper | maalum | products.view, inventory.view/adjust/transfer | Products, Inventory — bila gharama |
| PH26Q Accountant | maalum (locations zote) | payments.view/reconcile, expenses.view, reports.view/export | Overview, Payments, Expenses, Reports |
| PH26Q Expense viewer | maalum | expenses.view tu | Expenses tu, bila vitufe vya kuunda/kuidhinisha/kulipa |

## B. Checklist

- [x] **B1** Kila endpoint (294) ina ruhusa sahihi; 33 zisizo na ruhusa ni za mtumiaji mwenyewe (profile, sessions, inbox, support) — isipokuwa Copilot (R1).
- [x] **B2** Matrix: hakuna role inayopata data isiyoruhusiwa (LEAK 0 halisi); hakuna role inayozuiwa kwa kitu inachoruhusiwa, isipokuwa kanuni ya makusudi ya ripoti za biashara nzima (R2).
- [x] **B3** Roles maalum zilizoundwa na Admin zinahifadhiwa na ruhusa zilezile, na zinafanya kazi kama zilivyochaguliwa.
- [x] **B4** AI (Uliza) inaheshimu ruhusa za mtumiaji.
- [x] **B5** Gharama/margin/thamani ya stoo zinaonekana kwa wenye ruhusa tu.
- [x] **B6** Browser: kila role — menu sahihi, ukurasa wa kwanza sahihi, toasts za makosa 0, NaN/undefined 0.
- [x] **B7** Majina ya ruhusa kwenye Roles yanasomeka (hakuna `price_override` ghafi).
- [x] **B8** Notifications: zinafika kwa wenye ruhusa husika na locations zao tu (code: `findEventUsers` + location ya rekodi).
- [x] **B9** Tests + lint + build.

## C. Bugs (zilithibitishwa kwanza, kisha zikarekebishwa)

| # | Kabla ya fix (ushahidi) | Root cause → fix | Baada ya fix |
| --- | --- | --- | --- |
| R1 | **Leak kupitia AI:** Salesperson (bila expenses.view) aliuliza "total expenses" → AI ilijibu "221" (tool `getExpenseSummary`). Suggestions zake zilijumuisha cash flow na expenses | `POST /copilot/chat` haikuwa na ruhusa na tools hazikuangalia chochote → kila tool ina ruhusa zilezile za endpoint yake (`TOOL_PERMISSIONS`); AI inaonyeshwa tools zinazoruhusiwa tu; `execute` inakataa nyingine (403 ya kibinadamu); suggestions/follow-ups zinachujwa; helper moja `userPermissionKeys` (pia BusinessService) | Salesperson: tools 0, "Your current account permissions only allow access to sales, product performance, inventory, and unpaid invoices"; suggestions za mauzo/stoo tu; Expense viewer anapata jibu |
| R1b | Hesabu ya AI ya matumizi ilikuwa **221** (ilihesabu DRAFT/REJECTED) wakati ukurasa wa Expenses una **181** | → `RECOGNIZED_EXPENSE_STATUSES` moja (APPROVED, PAID) + kichujio cha location | 181 = DB (entries 11) |
| R2 | Manager wa tawi moja alipelekwa Overview: "Business-wide totals…" kisha "Dashboard unavailable"; Reports zote 403 (endpoints 19) | kanuni ya server ni sahihi (fedha za biashara nzima = locations zote) lakini UI haikuijua → `hasBusinessWideAccess` moja (util, pia PaymentsService); `/auth/me` + login zinarudisha `businessWideAccess`; frontend `canViewBusinessReports` (menu, Overview redirect, Reports, kitufe cha Finance) | Manager → Sales invoices; menu bila Overview/Reports; `/reports` kwa link: maelezo ya wazi, toast 0 |
| R3 | Salesperson na Storekeeper waliona **buyingPrice na margin** (Products, Inventory, valuation, thamani ya stoo) | hakukuwa na ruhusa ya gharama → ruhusa mpya `products.cost` ("See costs and margins of products"), Owner/Admin/Manager wanayo; roles maalum zilizokuwa na products.create/edit, purchases.view au reports.view zinapewa mara moja (backfill ndani ya sync, biashara zilizopo tu); `CostVisibilityInterceptor` kwenye Products + Inventory; UI inaficha safu/kadi/tab (Valuation, Stock value, Indicative value, cost kwenye Reorder levels, variance kwa pesa → "net units"); fomu ya kuhariri bila ruhusa haitumi buying price | Sales/Storekeeper: field za gharama 0 kwenye API na UI, NaN 0; Manager/Admin: zipo |
| R4 | Products kama Salesperson: toast "Your account is not allowed to view suppliers" mara ukurasa unapofunguka | ukurasa uliita suppliers bila kuangalia ruhusa → unaita na kuonyesha kichujio kwa wenye suppliers.view tu | toast 0; kichujio kinaonekana kwa Manager |
| R5 | Roles UI: majina ghafi ("price_override sales and invoices", "cost products"); insights/collections bila majina | ramani za maandishi hazikuwa kamili → majina yote 54 yanasomeka | "Override prices on sales and invoices", "See costs and margins of products" |

Si bugs: `/payments/:id` "LEAK" 3 kwenye matrix — ID ya majaribio haikulingana na muundo wa route (404 ya route); kwa ID halali: Sales/Storekeeper/Expense viewer 403, Cashier 404. Purchase orders zinaonyesha bei ya kununulia kwa wenye ruhusa ya manunuzi — ni sahihi (mnunuzi anahitaji bei).

## D. Matokeo

- **Matrix** (`ph26-matrix.js`): calls 1,527; baada ya fix: LEAK halisi 0; "BROKEN" 19 zilizobaki ni kanuni ya R2 (UI inazificha).
- **Browser** (localhost:3001): Manager kurasa 11, Salesperson 4 + detail, Cashier 3, Storekeeper 3, Expense viewer 2, Accountant 2, Admin menu + Settings — toasts 0, NaN 0.
- **Owners kwenye DB:** `materuthedy@gmail.com` na `materuthedyy@gmail.com` (2026-11-09) — haijaguswa; imeripotiwa.
- **Tests:** backend jest 364 passed (mpya: `business.team-guards`, `tools.permissions`, Copilot scope 4, `cost-visibility.interceptor`), eslint safi, `nest build` safi; frontend tsc/eslint safi, `next build` "Compiled successfully".
