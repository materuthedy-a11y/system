# Phase 25 — Mipangilio (Settings, Team access, Roles) — mzunguko wa 2026-12-07

**Hali:** mzunguko umekamilika — API + DB + browser; bugs 9 zimethibitishwa, zimerekebishwa kwenye chanzo na kupimwa tena. Imeandikwa baada ya kusoma `business.controller.ts` (endpoints ~40) na `business.service.ts` (~3,700 mistari): profile, settings, users, roles, tax, exchange rates, locations, payment methods, expense categories, units, close business, transfer ownership. Checklist ya zamani (`/PHASE25-SETTINGS-UI-CHECKLIST.md`) inabaki kama historia.
**QA users:** `src/database/phase25-settings-qa-users.ts` — `ph25.hr` (users.* tu), `ph25.senior` (settings, payments, reports, users), `ph25.roles` (roles.manage + users.view); pia `ph25.peer`, `ph25.owner2` (INACTIVE). Kufunga biashara na kuhamisha umiliki hazikamilishwi kamwe kwenye biashara halisi.

## A. Usalama wa timu (muhimu zaidi)

- [x] **A1** Asiye Owner hawezi kubadilisha email/password wala kuzima akaunti ya mtumiaji mwenye ruhusa kubwa kuliko zake.
- [x] **A2** Asiye Owner hawezi kubadilisha password/email ya Owner.
- [x] **A3** Mtumiaji hawezi kujipa role kubwa zaidi, wala kuunda/kubadilisha role yenye ruhusa asizokuwa nazo.
- [x] **A4** Majina ya roles za mfumo yamehifadhiwa; system roles hazibadilishwi/kufutwa; role inayotumika haifutwi.
- [x] **A5** Ujumbe wa makosa hauna permission keys (code text).
- [x] **A6** Kazi halali bado zinafanya kazi (HR kusimamia mwenzake wa ruhusa sawa).

## B. Profile na settings

- [x] **B1** Jina tupu, email mbaya, simu mbaya, timezone isiyo halisi, financial year/lugha isiyo halali → 400 za kibinadamu; data haibadiliki.
- [x] **B2** Date format / week start / low-stock threshold: thamani mbaya → 400; thamani halali inafika kwenye exports/ripoti.

## C. Locations

- [x] **C1** Location yenye stock au nyaraka zilizo wazi haiwezi kuzimwa; tupu inazimwa.

## D. Tax, payment methods, exchange rates, units, categories

- [x] **D1** Tax: 0–100%, code lazima, rudufu 409, "delete" = deactivate.
- [x] **D2** Payment method rudufu 409; exchange rate na convert zinathibitisha fields.

## E. UI ya browser

- [x] **E1** Sehemu zote za Settings zinafunguka; makosa ni toasts; rangi na desktop/simu.
- [x] **E2** Team access: kizuizi cha A1 kinaonekana kama toast ya kibinadamu.

## F. Kufunga

- [x] **F1** Tests + lint + build.
- [x] **F2** Ripoti ya Kiswahili.

## Bugs (zilithibitishwa kwanza, kisha zikarekebishwa)

| # | Kabla ya fix (ushahidi) | Root cause → fix | Baada ya fix |
| --- | --- | --- | --- |
| S1 | **Kuteka akaunti:** `ph25.hr` (users.* tu) alibadilisha password ya `ph25.senior` → 200, akaingia kama Senior na kupata settings.edit, payments.create n.k. Pia angeweza kubadilisha email na kuzima akaunti yake | `resetManagedUserPassword` haikuwa na kizuizi chochote; `updateManagedUser` ilizuia Owner tu → `assertCanManageUser`: asiye Owner anasimamia tu mtu ambaye ruhusa zake ni sehemu ya zake (au yeye mwenyewe); Owner anasimamiwa na Owner tu. Inatumika kwenye edit, deactivate na reset-password. `permissionKeysOf` moja (bila kurudia logic) | reset 403, email 403, deactivate 403 ("You can only manage team members whose access is not greater than yours. Ask an Owner to make this change."); Senior bado anaingia na password yake (200); HR → peer 200 |
| S2 | Asiye Owner aliweza ku-reset password ya Owner (ilithibitishwa kwa `ph25.owner2` ya muda, kisha ikasafishwa) | kizuizi cha S1 → "Only an Owner can manage the Owner account" | 403 |
| S3 | Location yenye stock ilizimwa → valuation ilishuka 840,200 → 834,200 (stock "ilipotea" kwenye ripoti) | `updateLocation` haikuangalia chochote → `assertLocationCanClose`: stock ≠ 0, transfers DRAFT/SENT/PARTIAL, adjustments DRAFT/PENDING, counts DRAFT/COMPLETED → 409 yenye sababu zote | 409 "This location cannot be deactivated yet: …"; location tupu inazimwa 200 |
| S4 | Profile: jina "  " na email "nope" zilihifadhiwa (200) | DTO haikuwa na trim/MinLength/IsEmail/IsTimeZone/IsIn → `business-profile.dto.ts` (jina 2–120, email, simu `ContactPhone`, `IsTimeZone`, lugha en/sw, financial year) | 400 za kibinadamu (tazama B1); profile haijabadilika |
| S5 | Ujumbe wa makosa ulionyesha keys: "Missing permissions: payments.view" | → `permissionNames` (majina ya kusomeka) | "You cannot give access you do not have yourself: Payments · View, …" |
| S6 | UI: Expense categories "Budget 10 MONTHLY"; Locations "WAREHOUSE"; Payment methods "CASH"/"MOBILE"; Tax "BOTH", "· DEFAULT"; dropdowns za Type zilionyesha enums | maandishi ghafi → helper moja `lib/format/readable.ts` (pia `AccessManagement`), budget kwa `money` ya pamoja | "Budget TZS 10.00 monthly", "Warehouse", "Mobile money", "Sales and purchases"; enums ghafi 0 |
| S7 | Kosa lilionekana mara mbili: toast + banner ya pinki ndani ya ukurasa (pia banner ya kijani ya mafanikio) | `SettingsPage`, `AccessManagement`, `ExchangeRatesPanel` zilikuwa na state ya `error`/`message`/`notice` + toast → banners na state zimeondolewa; toasts zinabaki | duplicate payment method: toast 1, banners 0 |
| S8 | "Exchange rates" na "Danger zone" hazikuwa na URL: ukibofya ukiwa `/units`, URL inabaki `/units`; F5 inarudisha tab nyingine; `/dashboard/settings/exchange-rates` → 404 | → routes `settings/exchange-rates` na `settings/workspace` + `sectionPaths` | zinafunguka moja kwa moja, URL sahihi |
| S9 | "Danger zone" (kufunga biashara, kuhamisha umiliki) ilionekana kwa `ph25.senior` (si Owner). Server ilikuwa salama (`isBusinessOwner` kwanza), lakini UI ilionyesha vitendo asivyoweza | → sehemu inaonekana kwa Owner tu (`roles` ina "Owner"; jina hilo limehifadhiwa) | Senior: menu haina Danger zone; `/workspace` → Business profile |
| — | Tarehe ya exchange rate ilikuwa ISO ghafi (`2026-11-15`) | → `formatBusinessDate` | "15/11/2026" |

**Tukio la data (lilirekebishwa):** wakati wa kuthibitisha S4 kabla ya fix, ombi la majaribio lilihifadhi jina "  " na email "nope" kwenye profile ya biashara halisi. Zilirudishwa mara moja kupitia DB (na audit log), kisha DTO ikarekebishwa, na majaribio yaliyofuata yalikuwa na auto-restore ("profile unchanged: true").

Si bugs: "settings.edit" kwenye Users/Locations ni majina ya QA users wa zamani ("PH11 QA settings.edit"); codes kama `BANK_CHARGES` ni codes zilizoandikwa na mtumiaji; badge za ACTIVE/INACTIVE ni mtindo wa app nzima.

## Matokeo (2026-12-07)

- **A1–A3** HR → Senior: reset/email/deactivate 403; HR kujipa role ya Senior 403 "You cannot give access you do not have yourself: Payments · View, Reports · View, Settings · Edit, …"; roles manager kuunda role yenye payments.create → 400 (dependency) / 403 (delegation). Senior: `{email: ph25.senior@…, isActive: true}`.
- **A4** Jina la role "admin" (lililohifadhiwa) → limekataliwa; system roles hazibadilishwi.
- **A5/A6** Ujumbe una majina ya ruhusa; HR → ph25.peer 200.
- **B1** jina tupu 400 "Business name must be at least 2 characters"; email 400 "Enter a valid email address"; timezone 400; simu 400; financial year 400 "Financial year must start in January (calendar), April or July"; lugha 400 "Language must be English or Swahili".
- **B2** dateFormat/weekStartsOn/threshold mbaya 400; YYYY-MM-DD → CSV period "2026-11-01 to 2026-11-30", kisha imerudishwa.
- **C1** S3.
- **D1** 150% na −1 → 400; code lazima; rudufu 409; delete = deactivate. **D2** payment method rudufu 409 (API na UI toast); exchange rate 0 / jozi isiyojulikana → 400.
- **E1** Sehemu 12 (business, general, locations, users, roles, payment-methods, tax-settings, exchange-rates, expense-categories, product-categories, units, workspace) kama `ph25.senior`: 375px dark na 1440px light — NaN/undefined/IDs 0, overflow 0, toasts za makosa 0 wakati wa kufungua.
- **E2** HR → reset password ya Senior kutoka menu ya row: toast ya kibinadamu.
- **Danger zone (API):** jaribio la kuita close/transfer kama Senior kwenye biashara halisi lilizuiwa na kinga ya usalama ya mazingira — halikuendeshwa. Ushahidi ni wa code: `closeBusiness` na `transferOwnership` zinaanza na `isBusinessOwner` → 403 kabla ya mabadiliko yoyote.
- **F1** Backend: jest 354 passed (6 mpya: `business.team-guards.spec.ts` — S1/S2/S3), eslint safi, `nest build` safi. Frontend: tsc safi, eslint safi, `next build` "Compiled successfully" (EPERM ya symlink ya standalone ni ruhusa ya Windows, si code).
