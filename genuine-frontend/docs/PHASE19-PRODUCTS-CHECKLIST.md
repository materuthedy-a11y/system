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

- [ ] **S1 (P0, tenants)** `Product.barcode` ni `@unique` kwa mfumo mzima. Biashara B haiwezi kusajili barcode ya bidhaa ileile (EAN ya mtengenezaji) iliyopo kwa A, na ujumbe unafichua kuwa ipo. Inatakiwa iwe ya kipekee ndani ya biashara tu.
- [ ] **S2** Create inaweka StockBalance ya 0 kwenye kila location. Low-stock (dashboard, report, alerts) inahesabu bidhaa kwenye locations ambazo hazijawahi kuibeba (Genuine: 168/189 balances ni 0, alerts 171). Bidhaa "inabebwa" na location ikiwa ina stock au imewahi kuwa na movement hapo.
- [ ] **S3** Stock status ya list (BELOW_MINIMUM/LOW_STOCK/NORMAL/OVERSTOCKED) haitumii `lowStockThreshold` ya biashara, na LOW_STOCK ni `< reorder` wakati alerts ni `≤ reorder`. Hizi ni kanuni mbili tofauti za "low stock".
- [ ] **S4** Kubadilisha `defaultUnitId` bila `productUnits` kunafuta units mbadala kimyakimya. Kubadilisha base unit kwa bidhaa yenye historia ya stock kunabadilisha maana ya kiasi kilichopo.
- [ ] **S5** Wholesale price inaweza kuwa chini ya buying price (create, update, bulk), ingawa selling chini ya buying inakataliwa.
- [ ] **S6** Majina ya category: duplicate inakaguliwa bila kujali case wala nafasi ("Beverages" dhidi ya " beverages "). Majina hayatrimiwi.
- [ ] **S7** Create, update na delete za category, brand na unit hazina audit log.
- [ ] **S8** Bulk price/status/import hazina kikomo cha idadi (array kubwa sana), na array tupu inakubaliwa.
- [ ] **S9** Update ya description/manufacturer/color/size kwa `''` inahifadhi string tupu badala ya null (product detail inaweza kuonyesha nafasi tupu).

## 1. Ufikiaji na ruhusa

- [ ] Bila token: list, detail, stock, picha, categories, brands na units → `401`.
- [ ] Bila `products.view` → `403`. UI inaonyesha "Products access required".
- [ ] `products.view` pekee: create, import, update, bulk, delete na catalog mutations → `403`, bila mabadiliko. UI inaficha au kuzuia vitendo kwa ujumbe.
- [ ] `products.create` bila edit/delete, na `products.edit` bila delete: kila kitendo kinafuata ruhusa yake.
- [ ] Sidebar inaonyesha Products kwa ruhusa husika tu.

## 2. List, search, filters, sort, pagination

- [ ] List bila filter: `data`, `total`, `page`, `limit` ni sahihi, na `currentStock` = jumla ya balances (= Inventory).
- [ ] Search ya jina, SKU na barcode haitegemei case. Barcode exact inarudisha bidhaa moja. Search haivuki biashara.
- [ ] Filters za category, brand, supplier na status: kila moja na zikichanganywa.
- [ ] minPrice pekee, maxPrice pekee, na zote mbili. min > max → `400` + toast. Isiyo namba → `400`.
- [ ] Stock status 4: kila bidhaa iko kwenye kundi moja tu, `total` inahesabiwa kabla ya pagination, na kanuni = alerts (S3).
- [ ] Sort ya name, price na createdAt asc/desc. Sort isiyojulikana → default (haiangushi endpoint).
- [ ] page/limit: halali; 0/hasi/decimal/isiyo namba → `400` yenye ujumbe; limit > 100 → `400`.
- [ ] UI: filters, sort na pagination zinafanya kazi. Empty state inaonekana. Hakuna maandishi ya code yanayovuja.

## 3. Detail na stock

- [ ] Detail ina category, brand, supplier, bei (TZS), margin, units na conversion, thresholds na picha.
- [ ] Stock kwa kila location + recent movements, sawa na Inventory.
- [ ] Product isiyopo au ya biashara nyingine → `404`, na UI inaonyesha "Product not found".

## 4. Create na validation

- [ ] Create halali kupitia UI na API: product + ProductUnits + balances + picha + audit CREATE (DB).
- [ ] Duplicate SKU → `409`. Duplicate barcode ndani ya biashara → `409`. Barcode ileile kwenye biashara nyingine → inakubaliwa (S1).
- [ ] Category, brand, supplier au unit isiyopo, isiyo hai, au ya biashara nyingine → `404`, bila product nusu.
- [ ] Units: duplicate, default ≠ defaultUnitId, defaults mbili, base factor ≠ 1, factor ≤ 0, au productUnits tupu → `400`.
- [ ] Bei: hasi, decimals > 2, NaN/string, selling < buying, wholesale < buying → `400` (S5).
- [ ] Thresholds: hasi, decimal, min > reorder → `400`. Default 10/15 zikiachwa.
- [ ] Status isiyojulikana → `400`. expiryDays hasi/decimal → `400`.
- [ ] Majina na SKU tupu/nafasi → `400`. Optional fields tupu zinahifadhiwa kama null (S9).
- [ ] Ujumbe wote wa validation unasomeka (hakuna regex wala majina ya ndani) na unaonekana kwenye toast ya UI.

## 5. Update

- [ ] Update kamili (fields zote) na partial (field moja; nyingine zinabaki).
- [ ] Kuondoa brand/supplier/barcode/description → null.
- [ ] Units: kuongeza/kuondoa unit mbadala; kubadilisha base unit (S4).
- [ ] Bei: selling < buying au wholesale < buying → `400`, bila mabadiliko.
- [ ] References za biashara nyingine au zisizopo → `404`, bila mabadiliko nusu.
- [ ] Product ya biashara nyingine → `404`.
- [ ] Audit UPDATE ina before/after bila picha.

## 6. Picha za bidhaa

- [ ] Upload ya WebP 1–5: cover = ya kwanza, na inaonekana kwenye list/detail baada ya reload.
- [ ] Kupanga upya, kubadilisha, kuondoa moja, na kuondoa zote.
- [ ] Picha 6, data URL iliyoharibika, si WebP/MIME spoof, > 128 KB → `400`, na picha za awali zinabaki.
- [ ] GET picha: bila token `401`; product/image ya biashara nyingine `404`; response ni `image/webp` + `nosniff`. List haina bytes za picha.

## 7. Catalog: categories, brands, units

- [ ] Categories: list (parent, productCount), hierarchy, create, update, delete tupu.
- [ ] Category: duplicate (case/nafasi, S6), parent isiyopo/ya biashara nyingine, self-parent, cycle → zinakataliwa. Delete yenye products au subcategories → `400` (si `500`).
- [ ] Brands na units za shared zinaonekana lakini haziwezi kubadilishwa wala kufutwa. Za biashara: create, update, delete.
- [ ] Duplicates (case-insensitive) dhidi ya shared na za biashara → `409`. Unit factor ≤ 0 → `400`.
- [ ] Brand/unit inayotumika haifutiki (`400`). Isiyotumika inafutika.
- [ ] Biashara B haioni wala kubadilisha catalog ya A.
- [ ] Audit kwa mutations za catalog (S7).

## 8. Status, bulk na delete

- [ ] Status moja: ACTIVE → INACTIVE → DISCONTINUED → ACTIVE (detail, list na audit).
- [ ] Bulk status: IDs za A zinabadilika; ya B au zisizopo hazibadiliki, na count ni sahihi.
- [ ] Bulk price: rows halali zinapita; batili zinaripotiwa na hazibadiliki.
- [ ] Bulk import (API + UI CSV): matokeo kwa kila SKU, bila rows nusu.
- [ ] Bulk: array tupu au kubwa mno → `400` (S8).
- [ ] Delete ya product isiyo na historia: units, balances na picha zinaondoka (cascade) + audit DELETE.
- [ ] Delete ya product yenye historia → `400` "Mark it as DISCONTINUED".
- [ ] Delete ya ID isiyopo, ya B, au bila ruhusa → `404`/`403`, bila mabadiliko.

## 9. Uthabiti, isolation na mwisho

- [ ] Create sambamba yenye SKU ileile → moja inapita, nyingine `409`, bila duplicate.
- [ ] Decimals (bei 2dp, factor) zinahifadhiwa bila kubadilika.
- [ ] Hesabu: `currentStock` ya list = detail stock = Inventory balances. Low-stock ya product = dashboard = alerts (S2, S3).
- [ ] Responsive: list, detail, form na catalogs kwenye 375/768/1280 bila horizontal scroll.
- [ ] Errors hazina stack, SQL wala data ya tenant mwingine.
- [ ] Backend: jest, tsc na eslint. Frontend: tsc, eslint na build.
- [ ] Data ya majaribio imesafishwa.

## Matokeo

_(Yanajazwa wakati wa majaribio.)_
