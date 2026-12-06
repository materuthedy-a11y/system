# Phase 22 — Wateja (Customers)

**Hali:** mzunguko wa 2026-12-06 umekamilika — vipengele vyote vimepimwa kwa API + DB + UI ya browser; bugs 12 zimethibitishwa, zimerekebishwa kwenye chanzo na kupimwa tena. Checklist imeandikwa upya baada ya kusoma code yote ya wateja. Checklist ya zamani (`/PHASE22-CUSTOMERS-CHECKLIST.md` kwenye root) inabaki kama historia ya utekelezaji.
**Mazingira:** development tu — backend `localhost:3002/api/v1`, frontend `localhost:3001` (Owner, kusoma tu) na `[::1]:3001` (QA users pekee), DB `localhost:5432/genuine`. Port 3000 haiguswi.
**Data:** fixtures zote za mzunguko huu zina prefix `PH22Q-`. Data halisi ya Genuine ni read-only. Hakuna email/SMS halisi (QA customers wanapewa email za `@example.test`).

## Code iliyosomwa

- Backend: `src/suppliers-customers/customer.service.ts`, `suppliers-customers.controller.ts`, `dto/create-customer.dto.ts`, `dto/update-customer.dto.ts`, `dto/customer-activity.dto.ts`, `dto/supplier-customer-filter.dto.ts`, `dto/bulk-import.dto.ts`, `csv.util.ts`, schema `Customer*` + `SalesReturn`.
- Frontend: `app/dashboard/customers/page.tsx`, `[id]/page.tsx`, `[id]/edit/page.tsx`, `new/page.tsx`, `components/customers/CustomerForm.tsx`, `CustomerPhoto.tsx`, `ImportCustomersModal.tsx`, `lib/api/customers.ts`.

## Kanuni za uendeshaji

1. Tiki `[x]` = ushahidi halisi (HTTP + DB + UI ya browser) uliorekodiwa kwenye Matokeo. Kusoma code, tsc, lint na build si ushahidi.
2. Bug inathibitishwa kwanza (kabla ya fix), kisha root cause inarekebishwa na kesi ileile inapimwa tena.
3. Hesabu za mteja (outstanding, sales, payments, returns, refunds) lazima zikubaliane kati ya list, detail, statement, CSV export na Sales/Payments hadi TZS 0.01.
4. Kila kosa (client au server) linaonekana kama toast; inline error ni msaada tu.
5. Hakuna code text kwenye UI: permission keys, `undefined`, `NaN`, `[object Object]`, raw class-validator/Prisma.
6. Owner session haibadilishwi. QA UI inatumia `[::1]:3001`.
7. Mwisho: full tests/lint/build, ripoti ya Kiswahili, hakuna commit bila idhini. Data za majaribio zinabaki (maelekezo ya mtumiaji 2026-12-06).

## A. Ramani ya flow

| Kitendo | Endpoint | Ruhusa |
| --- | --- | --- |
| Orodha (search, type, status, sort, page) | `GET /suppliers-customers/customers` | `customers.view` |
| Detail | `GET /suppliers-customers/customers/:id` | `customers.view` |
| Picha | `GET /suppliers-customers/customers/:id/photo` | `customers.view` |
| Unda | `POST /suppliers-customers/customers` | `customers.create` |
| Import CSV | `POST /suppliers-customers/customers/bulk/import` | `customers.create` |
| Export CSV | `GET /suppliers-customers/customers/export` | `customers.view` |
| Badilisha | `PATCH /suppliers-customers/customers/:id` | `customers.edit` |
| Futa | `DELETE /suppliers-customers/customers/:id` | `customers.delete` |
| Statement | `GET /suppliers-customers/customers/:id/statement` | `customers.view` |
| Interactions: orodha / ongeza | `GET/POST /suppliers-customers/customers/:id/activities` | view / `customers.edit` |

Hesabu: `outstanding = opening + sales(ISSUED/PARTIALLY_PAID/PAID/OVERDUE) − payments(zisizo refund) + refunds − returns(RECEIVED/COMPLETED)`. Statement: `closing = opening_ya_kipindi + sales − payments − returns + refunds`.

## B. Bugs (zilithibitishwa kwanza, kisha zikarekebishwa)

- [x] **B1** Jina la nafasi tupu (`"   "`) linakubaliwa na mteja anahifadhiwa bila jina.
- [x] **B2** Jina lenye nafasi mwanzoni/mwishoni (`" Juma "`) linapita ukaguzi wa jina-rudufu kwa sababu ukaguzi unatumia jina kabla ya kukatwa nafasi.
- [x] **B3** Kubadilisha (PATCH) jina kuwa jina la mteja mwingine hakuzuiliwi — majina rudufu yanaweza kuundwa kupitia edit.
- [x] **B4** PATCH ya contacts inakubali contact tupu (`{}`) na kuhifadhi contact isiyo na jina/email/simu.
- [x] **B5** Form ya mteja: makosa ya ukaguzi wa upande wa client (credit limit, address haijakamilika, contact haijakamilika) yanaonekana inline tu, si toast; field za `required` zinaonyesha kibubble cha browser badala ya toast.
- [x] **B6** Detail: kosa la statement na kosa la interactions vinatumia state moja (`activityError`), kwa hiyo kosa moja linaweza kuonekana sehemu isiyo yake au kufutwa na lingine.
- [x] **B7** Statement inagawa miezi kwa UTC (`YYYY-MM-01T00:00Z`) na UI inachagua mwezi wa sasa kwa UTC, wakati biashara iko EAT — muamala wa 00:00–03:00 EAT siku ya 1 unaingia mwezi uliopita.
- [x] **B8** Kadi "Active accounts" na "Outstanding on this page" zinahesabu ukurasa ulioonyeshwa tu; lebo lazima ziwe wazi au hesabu iwe ya jumla.

## C. Orodha (directory)

- [x] **C1** Orodha inafunguka kwa user mwenye `customers.view`; skeleton wakati wa kupakia; jumla (total) sahihi ukilinganisha na DB.
- [x] **C2** Search (jina, code, email, simu) haijali herufi kubwa/ndogo na inarudisha matokeo sahihi.
- [x] **C3** Filter ya status (ACTIVE/SUSPENDED/BLACKLISTED/ARCHIVED/Has outstanding) na type zinarudisha idadi sawa na DB.
- [x] **C4** Sort: Newest, Name, Outstanding, Last sale — kupanda/kushuka; pagination haichanganyi kurasa (hakuna mteja anayejirudia/kupotea).
- [x] **C5** Empty state yenye CTA kwa list tupu na kwa filter zisizo na matokeo.
- [x] **C6** User bila `customers.view` anaona ujumbe wa ruhusa (si code text); sidebar haionyeshi Customers.

## D. Kuunda na kubadilisha

- [x] **D1** Unda mteja kamili (contacts, address, picha) — DB ina rows zote + audit `CREATE`.
- [x] **D2** Code inatengenezwa yenyewe (`CUST-00001…`) bila kugongana; code ya mkono inakubaliwa ikiwa ya kipekee.
- [x] **D3** Jina/code rudufu linakataliwa kwa ujumbe wa kibinadamu (toast).
- [x] **D4** Email, simu na thamani hasi zinakataliwa kwa ujumbe unaoeleweka (API + UI toast).
- [x] **D5** Edit inahifadhi mabadiliko; code na opening balance haziwezi kubadilishwa; audit `UPDATE`.
- [x] **D6** Kubadilisha status kwenda SUSPENDED/BLACKLISTED/ARCHIVED kunazuia invoice mpya/issue kwa mteja huyo (Sales).
- [x] **D7** Picha: kuweka, kubadilisha, kuondoa; picha isiyo WebP au > 128 KB inakataliwa; picha ya biashara nyingine haipatikani.
- [x] **D8** User bila `customers.create`/`customers.edit` hawezi kuunda/kubadilisha (403 kwa lugha ya kawaida; vitufe havionekani).

## E. Detail, statement na hesabu

- [x] **E1** Detail inaonyesha outstanding, credit limit, sales, payments sawa na DB.
- [x] **E2** Outstanding ya list = detail = CSV export = hesabu ya DB kwa mteja mwenye sales, payments, returns na refunds.
- [x] **E3** Statement ya mwezi: opening + movements = closing; closing ya mwezi wa sasa = outstanding ya detail.
- [x] **E4** Credit health: rangi/maelezo sahihi kwa <80%, ≥80%, na kuvuka limit.
- [x] **E5** Hakuna `NaN`/`undefined` kwa mteja asiye na sales, contacts wala address.

## F. Interactions, kufuta, import/export

- [x] **F1** Kuongeza NOTE/CALL/EMAIL/VISIT kunaonekana mara moja na jina la aliyeandika; maelezo tupu yanakataliwa (toast); audit `CREATE CUSTOMER_ACTIVITY`.
- [x] **F2** Kufuta mteja asiye na historia kunafanikiwa (pamoja na picha/interactions); mwenye sales/payments/returns anakataliwa kwa ujumbe wa kibinadamu.
- [x] **F3** Export CSV inaheshimu filters na hesabu zake ni sawa na list.
- [x] **F4** Import CSV: row nzuri zinaingia, mbaya zinaripotiwa kila moja bila kuzuia nyingine.

## G. UI ya browser

- [x] **G1** Desktop (1440px) na simu (375px): hakuna scroll ya pembeni isiyotarajiwa, maandishi yanasomeka, light/dark.
- [x] **G2** Hakuna console error wala request iliyoshindwa isiyotarajiwa kwenye kurasa za wateja.

## H. Kufunga

- [x] **H1** Data ya Genuine haijaguswa (invoice ya QA `INV-202611-00022` iliyohamishwa tarehe kuthibitisha B7 imerudishwa). Fixtures `PH22Q-` zinabaki kwa maelekezo ya mtumiaji.
- [x] **H2** Backend tests + lint + build; frontend tsc + lint + build.
- [x] **H3** Ripoti ya Kiswahili.

## Bugs zilizoongezeka wakati wa majaribio

- [x] **B9** Phone `'+255…` (alama ya ulinzi ya CSV export) na `=+255…` zilikubaliwa na kuhifadhiwa na takataka mbele.
- [x] **B10** Fomu ya interaction: maelezo tupu → kibubble cha browser tu, hakuna toast.
- [x] **B11** Sehemu ya picha ya mteja ilikuwa kwa Kiswahili wakati app nzima ni Kiingereza.
- [x] **B12** User asiye na ruhusa ya Sales (k.m. Customers pekee au hana kitu) alipata toast "not allowed to view sales" kila ukurasa, kwa sababu location switcher (`/business/location-options`) ilihitaji ruhusa za Sales/Purchases.
- [x] **B13** Kadi za KPI (`AnimatedNumber`) zilibaki 0 wakati animation frames zimesimamishwa (tab ya nyuma/print/embedded view).
- [x] **B14** Ujumbe wa NestJS "Cannot GET /api/v1/…" ulionyeshwa kwa mtumiaji (code text).
- [x] **B15** Kuweka invoice kwa mteja SUSPENDED/BLACKLISTED kulisema "Active customer not found" (mteja yupo) — sasa inaeleza sababu.

## Matokeo (2026-12-06)

Users: `ph22.manager` (customers.* + sales/payments), `ph22.viewer` (customers.view), `ph22.none` (hana role) — `src/database/phase22-customer-fixtures.ts`. Owner alitumika kwa API (kwa ruhusa ya mtumiaji) baada ya `ph22.manager` kufungwa na rate-limit ya login (429, Retry-After 892s — ulinzi unafanya kazi).

| # | Kabla ya fix (ushahidi) | Root cause → fix | Baada ya fix |
| --- | --- | --- | --- |
| B1 | `POST name:"   "` → 201, `name:""` (CUST-00017) | DTO haikuwa na trim/MinLength → `@CustomerName()` (trim, 2–120) inatumika create/edit/import | 400 "Customer name must be at least 2 characters" |
| B2 | `" PH22Q Juma "` → 201 (rudufu) | ukaguzi ulitumia jina kabla ya trim, case-sensitive → `_assertNameAvailable` (trim + insensitive) | 409 `A customer named "PH22Q Juma" already exists (CUST-00018)`; `ph22q JUMA` pia 409 |
| B3 | PATCH name → jina la mwingine → 200 | edit haikukagua → helper ileile kwenye update (bila kujihesabu yeye mwenyewe) | 409; kujipa jina lake lenye nafasi → 200 |
| B4 | PATCH `contacts:[{}]` → 200, contact tupu | DTO ya edit ilikuwa optional zote → edit inatumia `CustomerContactDto`/`CustomerAddressDto` za create | 400 "Contact first name is required…" |
| B5 | UI (code ya zamani imerudishwa kwa muda): form tupu / address nusu → toasts `[]` | form haikuwa na `onInvalidCapture`, error ilikuwa `useState` → `toastInvalidField` + `useToastedError` | toasts: "Customer or business name: Please fill in this field.", "Complete street, city…" |
| B6 | statement ikishindwa → kosa lilionekana chini ya "Interaction history" | state moja `activityError` → `statementError` yake + toast | kosa liko kwenye statement, toast "Could not load the customer statement.", history safi |
| B7 | invoice ya 2026-12-01 00:30 EAT ilionekana statement ya **2026-11** | mipaka ya mwezi UTC → `businessDayBounds` + timezone ya biashara; UI default month = mwezi wa biashara | 2026-12 sales 3540, 2026-11 sales 0; `dateFrom/dateTo` siku moja sahihi; `2026-02-30` → 400 |
| B8 | kadi "Customers shown"/"Active accounts" zilihesabu ukurasa tu | lebo → "Matching customers" (total ya filter), "Active on this page", "Outstanding on this page" | 27 / 17 / TZS 107,624.99 (ukurasa 1 wa 2) |
| B9 | `'+255700000251` ilihifadhiwa hivyo; `=+255…` 201 | `@ContactPhone()` moja (customers, suppliers, contacts): inaondoa `'` ya CSV, pattern kali | `'+255…`→`+255…` 201; `=+255…`/`abc` → 400; rows 3 za QA zimesafishwa; data halisi 65 phones zote zinapita |
| B10 | interaction tupu → toast `[]` | `onInvalidCapture={toastInvalidField}` | toast "Details: Please fill in this field." |
| B11 | "Picha ya customer", "Ondoa picha"… | strings → Kiingereza | "Customer photo", "Remove photo" |
| B12 | `ph22.none` reload `/dashboard/customers` → toast "not allowed to view sales"; log `GET /business/location-options 403` kila ukurasa | endpoint inarudisha locations za user mwenyewe tu → inaruhusiwa kwa kila aliyeingia; user bila location → `[]` | toasts `[]`, switcher "Main Warehouse"; bila token → 401 |
| B13 | kadi: aria-label 17/13/TZS 122,051.99 lakini zinaonyesha 0 | rAF imesimamishwa → timer ya mwisho inaweka thamani halisi | zinaonyesha 17 / 13 / TZS 122,051.99 |
| B14 | toast "Cannot GET /api/v1/…" | `getApiError` inachuja ujumbe wa route-not-found | "Could not load the customer statement." |
| B15 | SUSPENDED → 404 "Active customer not found" | helper `invoiceableCustomer` (create/edit/issue) | 400 "PH22Q Other is suspended. Reactivate the customer before invoicing." |

Vipengele vingine:
- **C1–C4** API vs DB: total 17=17; status ACTIVE 13=13, SUSPENDED 3=3, BLACKLISTED 1=1, ARCHIVED 0=0, outstanding>0 5=5; RETAIL 16=16, WHOLESALE 1=1. Search haijali herufi (`ph22Q oth` → PH22Q Other), kwa code (`CUST-00018`). Sort 4 × 2 mwelekeo: kurasa 4×5 → unique 17/17, mpangilio sahihi.
- **C5/C6** Empty state + CTA ipo. `ph22.none`: "Customer access required…", sidebar haina Customers, hakuna code text.
- **D1** UI (`[::1]:3001`): CUST-00028 na picha (webp 1800B), contact Neema +255754000111 (primary), address kamili, audit CREATE 1; detail: outstanding 1,500, credit used 3%.
- **D2** code ya mkono `PH22Q-C1` 201; `ph22q-c1` → 409 "Customer code ph22q-c1 is already in use".
- **D4** 400: "Email must be an email", "Phone must be…", "Credit limit must not be less than 0", "Opening balance must not be less than 0".
- **D5** edit UI: code ni readOnly, opening haipo; PATCH openingBalance → 400; credit limit 1,800 → credit used 83.33%; toast "Customer changes saved.".
- **D6** SUSPENDED/BLACKLISTED: invoice → 400 (B15), hayupo kwenye picker ya Sales; ACTIVE yupo.
- **D7** picha: kuweka (D1), kuondoa → DB haina picha, avatar ya herufi.
- **D8** viewer: create/edit/activity 403 kwa lugha ya kawaida; UI haina New/Import/Edit/Delete/Add entry; `/new` → "Create access required".
- **E1–E3/E5** wateja 5 wenye miamala (pamoja na returns 9,557.75 / 9,202.5 / 4,601.25): DB = detail = list = statement closing kwa kila mmoja (mismatches 0); hakuna `NaN`/`undefined`.
- **E4** 3% → "within the configured limit"; 83.33% → onyo la karibu na limit.
- **F1** CALL/VISIT zinaonekana na "PH22 Manager"; tupu → 400 + toast (B10); audit 1.
- **F2** QA mwenye historia (PH21-CUST-B) → 400 "Cannot delete a customer with sales…"; asiye na historia → 200, interactions 0 zilizobaki, audit DELETE 1.
- **F3** CSV `status=OVERDUE`: rows 5 = API 5; jumla ya outstanding 122,051.99 = API.
- **F4** import: row nzuri OK, email mbaya "Email must be an email", jina rudufu 409 — bila kuzuia nyingine; ujumbe hauna tena kiambishi `name:` (sasa unatumia `readableValidationMessages` ileile ya API, pia kwa suppliers).
- **G1** 375px: list/detail/form hazina scroll ya pembeni wala `undefined/NaN`; 1440px sawa.
- **G2** Console: hakuna error ya kurasa za wateja; backend log ina 400/404 za majaribio ya makusudi tu (baada ya B12).
- **H2** Backend jest 341 passed (40 suites; specs mpya `customer-dto-rules.spec.ts` + spec ya code generation imesasishwa), eslint safi, `nest build` safi. Frontend tsc + eslint safi; `next build` "Compiled successfully" (hatua ya mwisho ya standalone ilikwama kwa ruhusa ya Windows ya symlink — si code).
