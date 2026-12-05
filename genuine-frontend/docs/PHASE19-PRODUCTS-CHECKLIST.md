# Phase 19 — Products (bidhaa, catalog, units, picha, stock status, bulk)

Checklist hii imeandikwa upya 2026-12-05 baada ya kusoma code yote ya products:
- **Backend:** `products/product.controller.ts`, `product.service.ts`, DTOs, schema (`Product`, `ProductUnit`, `ProductImage`, `StockBalance`, `Category`, `Brand`, `Unit`).
- **Frontend:** `/dashboard/products` (list), `[id]` (detail), `new`, `[id]/edit`, `catalogs`, na `ProductForm`, `ProductImages`, `ImportProductsModal`, `lib/api/products.ts`.

**Kanuni:**
- Kila kitu kinapimwa kwa kweli (API + DB + browser), bila mocks.
- Tiki `[x]` inawekwa tu kukiwa na ushahidi.
- Kosa likipatikana, linarekebishwa kwanza kabla ya kuendelea.
- Makosa yote yaonekane kwenye toast.
- Hesabu na hali za stock lazima zilingane na Inventory, Dashboard na alerts.

**Mazingira:** frontend `3001`, backend `3002`. UI ya majaribio inafanywa kwenye `127.0.0.1`/`[::1]`. Akaunti ni `ph19.*` na tenant B (`ph19.tenantb`). Bidhaa za majaribio zina SKU `PH19Q-…` na zinafutwa mwishoni. Data halisi ya Genuine haibadilishwi.

## A. Ramani ya flow

- **Ruhusa:**

  | Kitendo | Ruhusa |
  |---|---|
  | list, detail, stock, picha | `products.view` |
  | create, import | `products.create` |
  | update, bulk price/status | `products.edit` |
  | delete | `products.delete` |
  | catalog: categories, units | `products.*` au `settings.*` |
  | catalog: brands | `products.*` tu |

- **Create:** inakagua category hai ya biashara, brand/unit (shared au za biashara), na supplier hai. Units: default moja yenye factor 1, bila marudio. Inakataa SKU iliyopo na selling < buying. Thresholds za kawaida ni min 10 na reorder 15 (min ≤ reorder). Ndani ya transaction moja inaunda product + ProductUnits + StockBalance ya 0 kwenye **kila location hai** + picha (WebP ≤ 5) + audit CREATE.
- **Update:** partial. Ukibadilisha `productUnits`/`defaultUnitId`, units zote zinabadilishwa. Picha zinabadilishwa zote. Kuna audit UPDATE.
- **Delete:** inakataliwa ikiwa kuna historia yoyote (movements, PO, invoices, returns, adjustments, audits, transfers, counts). Vinginevyo product inafutwa na cascade (units, balances, picha) + audit DELETE.
- **List:** search ya jina/SKU/barcode (barcode exact inapewa kipaumbele), filters (category, brand, supplier, status, bei, stock status), sort (name, price, createdAt), page/limit ≤ 100. `currentStock` ni jumla ya balances.
- **Bulk:** price (kila row peke yake, na matokeo yake), status (updateMany + audit kwa kila product), import (create moja moja).

## S. Mashaka yaliyoonekana kwenye code (yapimwe; yakithibitika yarekebishwe)

- [x] **S1 (P0, tenants)** `Product.barcode` ni `@unique` kwa mfumo mzima. Biashara B haiwezi kusajili barcode ya bidhaa ileile (EAN ya mtengenezaji) iliyopo kwa A, na ujumbe unafichua kuwa ipo. Inatakiwa iwe ya kipekee ndani ya biashara tu.
- [x] **S2** Create inaweka StockBalance ya 0 kwenye kila location. Low-stock (dashboard, report, alerts) inahesabu bidhaa kwenye locations ambazo hazijawahi kuibeba (Genuine: 168/189 balances ni 0, alerts 171). Bidhaa "inabebwa" na location ikiwa ina stock au imewahi kuwa na movement hapo.
- [x] **S3** Stock status ya list (BELOW_MINIMUM/LOW_STOCK/NORMAL/OVERSTOCKED) haitumii `lowStockThreshold` ya biashara, na LOW_STOCK ni `< reorder` wakati alerts ni `≤ reorder`. Hizi ni kanuni mbili tofauti za "low stock".
- [x] **S4** Kubadilisha `defaultUnitId` bila `productUnits` kunafuta units mbadala kimyakimya. Kubadilisha base unit kwa bidhaa yenye historia ya stock kunabadilisha maana ya kiasi kilichopo.
- [x] **S5** Wholesale price inaweza kuwa chini ya buying price (create, update, bulk), ingawa selling chini ya buying inakataliwa.
- [x] **S6** Majina ya category: duplicate inakaguliwa bila kujali case wala nafasi ("Beverages" dhidi ya " beverages "). Majina hayatrimiwi.
- [x] **S7** Create, update na delete za category, brand na unit hazina audit log.
- [x] **S8** Bulk price/status/import hazina kikomo cha idadi (array kubwa sana), na array tupu inakubaliwa.
- [x] **S9** Update ya description/manufacturer/color/size kwa `''` inahifadhi string tupu badala ya null (product detail inaweza kuonyesha nafasi tupu).

### Mashaka mapya yaliyopatikana wakati wa majaribio (yote yamerekebishwa)

- [x] **S10** SKU na jina hayakutrimiwa: jina `"   "` lilikubaliwa (`201`) na SKU `"   "` iliundwa. Pia SKU ilitofautisha herufi kubwa na ndogo: `PH19Q-C1` na `ph19q-c1` zikawa bidhaa mbili. **Fix:** trim kwenye DTO, na SKU inalinganishwa bila kujali case ("SKU PH19Q-C1 already exists").
- [x] **S11 (mfumo mzima)** Ujumbe wa validation ulionyesha maneno ya ndani kwenye toast: `status must be one of the following values: ` (orodha tupu), `sellingPrice must be a number conforming to the specified constraints`, `productUnits.1.…`, na `page=abc` → ujumbe 4 ikiwemo "Page is too large". **Fix:** ujumbe wa kirafiki kwa DTO za products na units, na `exceptionFactory` ya global: ujumbe mmoja kwa kila field (aina kwanza), bila njia ya ndani, bila marudio (spec 3).
- [x] **S12** Fomu za Catalogs zilizuiwa na validation ya browser (kibubujiko, si toast), kwa hiyo factor 0 haikuonyesha toast. **Fix:** `noValidate`, na ukaguzi wa JS unatoa toast "Conversion factor must be greater than zero.".
- [x] **S13** Import CSV:
  - template yenyewe ilikuwa na min 10 / reorder 5, kwa hiyo ingekataliwa;
  - rows zisizo na category/unit zilipotea kimyakimya;
  - thresholds tupu zikawa 0/0;
  - Detail ilionyesha UUID.

  **Fix:** template 5/10; rows zilizorukwa zinaripotiwa kama failed (toast 1/4 created, 3 failed); thresholds tupu → defaults 10/15; "Ready to stock".
- [x] **S14** List ilionyesha checkboxes za kuchagua kwa mtumiaji wa view-only (bila vitendo vya bulk). Class 34 za Tailwind zilikuwa na `]]` (mf. `border-[var(--border-2)]]`), kwa hiyo borders, rangi za kichwa na hover hazikufanya kazi. **Fix:** checkboxes kwa `products.edit` tu, na class zote 34 zimesahihishwa.
- [x] **S15** Maandishi ya form yalisema "barcode uniqueness is enforced globally". Sasa: "SKU and barcode must each be unique within this business (SKU ignores upper/lower case)". Ujumbe wa duplicate brand unataja jina lililopo.
- [x] **S16** Toast ilikosekana kwa "Minimum price cannot exceed maximum price" kwenye list (ilikuwa inline tu), na hakukuwa na ukaguzi wa wholesale < buying kwenye form. Zote zimeongezwa.

## 1. Ufikiaji na ruhusa

- [x] Bila token: list, detail, stock, picha, categories, brands na units → `401`.
- [x] Bila `products.view` → `403`. UI inaonyesha "Products access required".
- [x] `products.view` pekee: create, import, update, bulk, delete na catalog mutations → `403`, bila mabadiliko. UI inaficha au kuzuia vitendo kwa ujumbe.
- [x] `products.create` bila edit/delete, na `products.edit` bila delete: kila kitendo kinafuata ruhusa yake.
- [x] Sidebar inaonyesha Products kwa ruhusa husika tu.

## 2. List, search, filters, sort, pagination

- [x] List bila filter: `data`, `total`, `page`, `limit` ni sahihi, na `currentStock` = jumla ya balances (= Inventory).
- [x] Search ya jina, SKU na barcode haitegemei case. Barcode exact inarudisha bidhaa moja. Search haivuki biashara.
- [x] Filters za category, brand, supplier na status: kila moja na zikichanganywa.
- [x] minPrice pekee, maxPrice pekee, na zote mbili. min > max → `400` + toast. Isiyo namba → `400`.
- [x] Stock status 4: kila bidhaa iko kwenye kundi moja tu, `total` inahesabiwa kabla ya pagination, na kanuni = alerts (S3).
- [x] Sort ya name, price na createdAt asc/desc. Sort isiyojulikana → default (haiangushi endpoint).
- [x] page/limit: halali; 0/hasi/decimal/isiyo namba → `400` yenye ujumbe; limit > 100 → `400`.
- [x] UI: filters, sort na pagination zinafanya kazi. Empty state inaonekana. Hakuna maandishi ya code yanayovuja.

## 3. Detail na stock

- [x] Detail ina category, brand, supplier, bei (TZS), margin, units na conversion, thresholds na picha.
- [x] Stock kwa kila location + recent movements, sawa na Inventory.
- [x] Product isiyopo au ya biashara nyingine → `404`, na UI inaonyesha "Product not found".

## 4. Create na validation

- [x] Create halali kupitia UI na API: product + ProductUnits + balances + picha + audit CREATE (DB).
- [x] Duplicate SKU → `409`. Duplicate barcode ndani ya biashara → `409`. Barcode ileile kwenye biashara nyingine → inakubaliwa (S1).
- [x] Category, brand, supplier au unit isiyopo, isiyo hai, au ya biashara nyingine → `404`, bila product nusu.
- [x] Units: duplicate, default ≠ defaultUnitId, defaults mbili, base factor ≠ 1, factor ≤ 0, au productUnits tupu → `400`.
- [x] Bei: hasi, decimals > 2, NaN/string, selling < buying, wholesale < buying → `400` (S5).
- [x] Thresholds: hasi, decimal, min > reorder → `400`. Default 10/15 zikiachwa.
- [x] Status isiyojulikana → `400`. expiryDays hasi/decimal → `400`.
- [x] Majina na SKU tupu/nafasi → `400`. Optional fields tupu zinahifadhiwa kama null (S9).
- [x] Ujumbe wote wa validation unasomeka (hakuna regex wala majina ya ndani) na unaonekana kwenye toast ya UI.

## 5. Update

- [x] Update kamili (fields zote) na partial (field moja; nyingine zinabaki).
- [x] Kuondoa brand/supplier/barcode/description → null.
- [x] Units: kuongeza/kuondoa unit mbadala; kubadilisha base unit (S4).
- [x] Bei: selling < buying au wholesale < buying → `400`, bila mabadiliko.
- [x] References za biashara nyingine au zisizopo → `404`, bila mabadiliko nusu.
- [x] Product ya biashara nyingine → `404`.
- [x] Audit UPDATE ina before/after bila picha.

## 6. Picha za bidhaa

- [x] Upload ya WebP 1–5: cover = ya kwanza, na inaonekana kwenye list/detail baada ya reload.
- [x] Kupanga upya, kubadilisha, kuondoa moja, na kuondoa zote.
- [x] Picha 6, data URL iliyoharibika, si WebP/MIME spoof, > 128 KB → `400`, na picha za awali zinabaki.
- [x] GET picha: bila token `401`; product/image ya biashara nyingine `404`; response ni `image/webp` + `nosniff`. List haina bytes za picha.

## 7. Catalog: categories, brands, units

- [x] Categories: list (parent, productCount), hierarchy, create, update, delete tupu.
- [x] Category: duplicate (case/nafasi, S6), parent isiyopo/ya biashara nyingine, self-parent, cycle → zinakataliwa. Delete yenye products au subcategories → `400` (si `500`).
- [x] Brands na units za shared zinaonekana lakini haziwezi kubadilishwa wala kufutwa. Za biashara: create, update, delete.
- [x] Duplicates (case-insensitive) dhidi ya shared na za biashara → `409`. Unit factor ≤ 0 → `400`.
- [x] Brand/unit inayotumika haifutiki (`400`). Isiyotumika inafutika.
- [x] Biashara B haioni wala kubadilisha catalog ya A.
- [x] Audit kwa mutations za catalog (S7).

## 8. Status, bulk na delete

- [x] Status moja: ACTIVE → INACTIVE → DISCONTINUED → ACTIVE (detail, list na audit).
- [x] Bulk status: IDs za A zinabadilika; ya B au zisizopo hazibadiliki, na count ni sahihi.
- [x] Bulk price: rows halali zinapita; batili zinaripotiwa na hazibadiliki.
- [x] Bulk import (API + UI CSV): matokeo kwa kila SKU, bila rows nusu.
- [x] Bulk: array tupu au kubwa mno → `400` (S8).
- [x] Delete ya product isiyo na historia: units, balances na picha zinaondoka (cascade) + audit DELETE.
- [x] Delete ya product yenye historia → `400` "Mark it as DISCONTINUED".
- [x] Delete ya ID isiyopo, ya B, au bila ruhusa → `404`/`403`, bila mabadiliko.

## 9. Uthabiti, isolation na mwisho

- [x] Create sambamba yenye SKU ileile → moja inapita, nyingine `409`, bila duplicate.
- [x] Decimals (bei 2dp, factor) zinahifadhiwa bila kubadilika.
- [x] Hesabu: `currentStock` ya list = detail stock = Inventory balances. Low-stock ya product = dashboard = alerts (S2, S3).
- [x] Responsive: list, detail, form na catalogs kwenye 375/768/1280 bila horizontal scroll.
- [x] Errors hazina stack, SQL wala data ya tenant mwingine.
- [x] Backend: jest, tsc na eslint. Frontend: tsc, eslint na build.
- [x] Data ya majaribio imesafishwa.

## Matokeo (2026-12-05)

Majaribio yalifanywa kwa API (akaunti `ph19.{none,view,create,edit,delete,admin}` za Genuine + `ph19.tenantb`), DB na browser (`[::1]`, bila kugusa session ya Owner). Bidhaa halisi za Genuine zilisomwa tu. Majaribio yanayohitaji historia yalitumia bidhaa ya QA `PH19Q-HIST` yenye movement ya QA.

| Sehemu | Ushahidi muhimu | Hali |
|---|---|---|
| S1 | Kabla: B → `409 SKU or barcode already exists` kwa barcode ya A. Baada (migration `20261205090000_product_barcode_per_business`): B `201`, A duplicate `409 This barcode is already used by another product in this business` | GREEN |
| S2 | Low-stock: 171 → 5 pairs (bidhaa 4, locations 3) = hesabu ya DB. Pairs 196 zenye 0 bila historia hazihesabiwi. Alerts scan inatumia kanuni ileile. Spec mpya | GREEN |
| S3 | Stock status: 30 + 1 + 0 + 8 = 39 = bidhaa zote (UI); API 33 + 1 + 0 + 8 = 42 (pamoja na QA). Kizingiti cha biashara + reorder inclusive | GREEN |
| S4 | default pekee → `400 Send the full unit list…`; base change bila historia `200`; kukiwa na historia `400 The base unit cannot change after stock has been recorded` | GREEN |
| S5 | wholesale < buying → `400` (create, update, bulk, form toast) | GREEN |
| S6 | `ph19q PARENT`, `  beverages ` → `409 Category … already exists`; majina yametrimiwa | GREEN |
| S7 | Audit: BRAND CREATE/DELETE, CATEGORY CREATE×2/UPDATE/DELETE×2, UNIT CREATE/DELETE | GREEN |
| S8 | bulk `[]` → `400 Choose at least one product`; 5000 → `400 Update at most 500 products at a time` | GREEN |
| S9 | description/manufacturer/color/size `''`/nafasi → `null` (API na UI) | GREEN |
| 1 Ruhusa | Matrix (list, get, create, update, bulk, catCreate): none `403×6`; view `200,200,403,403,403,403`; create `200,200,201,403,403,201`; edit `200,200,403,200,200,403`; delete (view/edit) `403,403`; bila token `401×6`. UI view-only: hakuna Add/Import/Edit, `/new` na `/edit` → "Product access required" | GREEN |
| 2 List | total 42, stock = balances (DB); search jina/SKU/barcode exact; B haioni; filters; min>max `400` + toast; page 0/hasi/decimal/abc/101 → ujumbe mmoja unaosomeka; sort sahihi, isiyojulikana → default | GREEN |
| 3 Detail | Fields zote; stock (locations 6) = list; B/isiyopo → `404` | GREEN |
| 4 Create | DB: units 2, balances 6 = locations 6, picha 1, audit bila picha; refs batili `404`; units/bei/thresholds/status/expiry → `400` zenye ujumbe wazi; race 3 → `201,409,409`, row 1; defaults 10/15/ACTIVE; UI: toasts 4 za validation + "Product created." + 409 ya server | GREEN |
| 5 Update | Full/partial/clear; units; bei; refs za B `404`; audit before/after; UI: "Product updated.", 1,750 + barcode | GREEN |
| 6 Picha | API: 3 → cover; GET `200 image/webp nosniff`; bila token `401`, B `404`; 6/broken/png/spoof → `400`, picha 3 zinabaki; list bila bytes; remove → `404`. UI: PNG + JPEG 640×480 → WebP 3.4/3.2 KB, cover ya kwanza | GREEN |
| 7 Catalog | Hierarchy; duplicates; parent ya B; self/cycle; delete yenye products/children `400`; shared haziwezi kubadilishwa; B haioni; in-use `400`; unused `200`; UI toasts (duplicate, factor 0, created, deleted + dialog) | GREEN |
| 8 Bulk/delete | Status ACTIVE>INACTIVE>DISCONTINUED>ACTIVE; bulk status count 2 (B haiguswi); bulk price 1 ok / 2 failed (B bei 150 haiguswi); import API 1/2 failed; UI CSV 1/4 + sababu; delete: units/balances 0 + audit; historia → `400 Mark it as DISCONTINUED`; missing/B `404` | GREEN |
| 9 Mwisho | 375px list/detail/catalogs bila overflow; hakuna maandishi ya code; backend jest 302 + tsc + eslint; frontend tsc + eslint + build | GREEN |

**Usafi:** bidhaa zote za PH19Q (pamoja na picha), categories, unit na movement ya QA zimefutwa. Genuine imebaki na bidhaa 38. Akaunti za `ph19.*` zimebaki kama fixtures za majaribio (kama ph11–ph13).

**Athari kwa Phase 18:** kwa kanuni ya S2, dashboard ya Genuine sasa inaonyesha "4 products at 3 locations" (alerts 5) badala ya 171, kwa sababu bidhaa ambazo location haijawahi kuzibeba hazihesabiwi tena.
