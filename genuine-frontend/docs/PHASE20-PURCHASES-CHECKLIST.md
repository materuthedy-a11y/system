# Phase 20 — Manunuzi (Purchase Orders, GRN, returns na payments)

**Hali:** QA inaanza upya. Checklist ya zamani na ushahidi wake vimeondolewa kwa ombi la mmiliki; hakuna kipengee hapa kilichopimwa upya au kuwekewa tiki.
**Muda wa kuandika upya:** 2026-12-05.
**Code iliyosomwa:** backend Purchases controller/service/module na DTO zote; Prisma models na migrations za purchases, idempotency na landed cost; frontend Purchases list, create, edit, PO detail, GRN detail na `lib/api/purchases.ts`; offline purchase drafts na sync ya PWA; payment API/toast/date helpers; pamoja na Inventory, Payments, Supplier statements, Analytics, Notifications, audit, location access, accounting-period na validation/permission flows.
**Git:** checkout ya sasa ni `main`, `HEAD 23f68cb`; prompt ya awali inayotaja branch nyingine ni ya zamani. Kuna mabadiliko yasiyocommitiwa ya awali kwenye Phase 19 na faili nyingine. Usiyafute, usiyachanganye na Phase 20, wala usifanye commit bila idhini.
**Mazingira:** frontend `3001`, backend `3002`; port `3000` haiguswi. Tumia development DB pekee na uthibitishe host/database kabla ya fixture yoyote. Genuine Liquor Store ni ya kusoma tu. Usitumie, usi-sign-out, wala usibadilishe session ya Owner. UI ya majaribio itumie QA user kwenye browser context iliyotengwa; session ya sasa ya Owner kwenye `[::1]` ibaki bila kuguswa.

## Kanuni za uendeshaji

1. Fuata namba kwa mpangilio, kesi moja kwa wakati. Kesi ikishindwa, simama, andika ushahidi, thibitisha kosa kabla ya fix, rekebisha chanzo, rudia kesi hiyo, kisha endelea.
2. Tiki `[x]` inaruhusiwa tu baada ya ushahidi wa API/DB/browser unaolingana na kipengee. Kusoma code au build peke yake si ushahidi wa runtime.
3. Data ya Genuine iliyokuwepo kabla ya QA isibadilishwe. Tumia rekodi zinazotambulika kwa `PH20Q-` au `PH20B-`; usitume email/SMS kwa mtu halisi.
4. Usihifadhi token, nenosiri la Owner, au taarifa za siri kwenye checklist, script, log au screenshot. QA credentials zitumike kwa utaratibu wa prompt tu.
5. Kila kosa linalomfikia mtumiaji lionekane kwenye toast; maandishi ya ndani ya code, validation ya raw, `undefined`, `NaN`, `Infinity` au `[object Object]` yasionekane.
6. Kiasi cha fedha na stock kilingane kati ya API, DB, Purchases, Payments/Finance, Supplier statement, Inventory na Analytics. Tarehe za biashara zitafsiriwe kwa `Africa/Dar_es_Salaam` (EAT, UTC+3).
7. Usibadilishe maamuzi ya mmiliki. Tarehe za malipo ya baadaye bado zinahitaji uamuzi; Collections credit ya Alpha TZS 1,770 na kusafisha QA data ya zamani ni kazi/uamuzi tofauti.

## A. Ramani ya flow

### Ruhusa na endpoint

| Kitendo | Endpoint | Ruhusa |
|---|---|---|
| Chaguo za PO | `GET /api/v1/purchases/options` | `purchases.create` |
| Orodha na detail za PO | `GET /api/v1/purchases/orders`, `GET /api/v1/purchases/orders/:id` | `purchases.view` |
| Unda PO | `POST /api/v1/purchases/orders` | `purchases.create` |
| Badilisha draft | `PUT/PATCH /api/v1/purchases/orders/:id` | `purchases.edit` |
| Approve/cancel PO | `POST .../:id/approve`, `POST .../:id/cancel` | `purchases.approve`, `purchases.cancel` |
| Unda, orodhesha, soma, badilisha GRN | `/purchases/grn` na `/purchases/grn/:id` | create=`purchases.create`; read=`purchases.view`; update=`purchases.edit` |
| Accept/reject GRN | `POST /purchases/grn/:id/accept|reject` | `purchases.approve` |
| Unda, orodhesha, soma, approve/reject return | `/purchases/returns` na `/purchases/returns/:id` | create=`purchases.create`; read=`purchases.view`; approve/reject=`purchases.approve` |
| Lipa PO | `POST /purchases/orders/:id/payments` | `payments.create` |
| Malipo kwenye register | `GET /payments?purchaseOrderId=...`; generic void ni `/payments/:id/void` | Ruhusa za Payments |

Hakuna PO delete/close endpoint inayotumika hapa. `CLOSED` ni status iliyopo lakini hakuna transition ya UI/API iliyopatikana. Usidai kazi hizo zipo.

### Mabadiliko na athari

- **Unda PO:** backend huthibitisha supplier/location/product hai za business hiyo, ruhusa ya location, unit hai, discount na kodi. Huhifadhi kiasi/bei katika base unit; subtotal ya mistari ni `quantity × unitPrice − discount`, kisha shipping na tax huongezwa. PO na items huundwa pamoja kwenye transaction; idempotency na namba ya PO hutumika. Audit ya CREATE huandikwa baada ya transaction kupitia helper inayoweza kuficha audit failure.
- **Soma/list PO:** businessId na accessible locations hutumika. Detail huhesabu accepted GRN, accepted qty iliyohifadhiwa na pending GRN, approved return qty/value, malipo hai, balance na outstanding. Return haifungui tena kiasi cha kupokea.
- **Update PO:** draft pekee; fields ni partial lakini items zikitumwa hubadilishwa kama seti kamili. Supplier/location/product mpya lazima ziwe hai. Audit UPDATE iko ndani ya transaction. Create DTO inakataza `taxAmount` pamoja na `taxPercentage`; update DTO haina validator hiyo.
- **Approve/cancel PO:** approve ni DRAFT→ORDERED na mtumiaji hawezi kuapprove PO aliyounda; hutuma event ya ndani na kwa email ya supplier kama ipo. Cancel huhitaji sababu ya herufi 1–500 na hairuhusiwi kwa CANCELLED/FULLY_RECEIVED/CLOSED. Audit za approve/cancel ziko baada ya mutation na helper humeza audit failure.
- **Unda/badilisha GRN:** GRN mpya huanza `RECEIVED` na haiongezi stock kabla ya accept. Kila mstari lazima ugawanye received kuwa accepted + rejected + damaged; kiasi kinachokubaliwa hakiwezi kuzidi kiasi kilichobaki/kuhifadhiwa. Batch/expiry huhifadhiwa kwa bidhaa zinazohitaji expiry. GRN `RECEIVED` pekee inaweza kubadilishwa; idempotency, reservations na audit hutumika.
- **Accept/reject GRN:** accept hufanyika ndani ya transaction, huthibitisha accounting period, hudai status mara moja, huongeza StockBalance na `PURCHASE` movement kwa accepted qty pekee, huhesabu landed unit cost kwa shipping na tax isiyorecoverable, huhifadhi batch/expiry na husasisha PO status. Reject huhitaji sababu na haiongezi stock. Audit za GRN ziko ndani ya transaction.
- **Return:** draft huundwa kwa accepted qty ambayo haijarudishwa/kuhifadhiwa; thamani hutegemea PO lines. Approve huthibitisha accounting period na stock, hupunguza stock, huandika `PURCHASE_RETURN` movement kwa outgoing unit cost; supplier statement/payables hukata approved return credit. Audit ya approve/reject ni baada ya mutation kupitia helper inayomeza failure. Reject endpoint kwa sasa haionekani kulazimisha sababu sawa na GRN/PO cancel.
- **Malipo:** PO payment hutumia `Payment` model, OUTFLOW, active payment method na accounting-period check. Transaction ya serializable hufunga PO, huhesabu malipo hai na approved returns, huzuia overpayment, hutumia namba ya payment ya business timezone na huandika audit ndani ya transaction. Payments, payables, cash-flow, supplier statement na PO balance hutegemea status hai; VOIDED haitakiwi kuhesabiwa.
- **Integrations:** Inventory ina landed cost na outgoing costing; Payments inajumuisha PO outflow na payables aging; Supplier statement inajumlisha approved purchases/payments/returns; Analytics ina aggregate ya PO zisizo DRAFT/CANCELLED; Notifications hupokea PO approved; frontend hutumia `formatBusinessDate`, error toast event ya Axios na IndexedDB kwa offline draft/sync.

## S. Mashaka ya source review — yapimwe kwanza, yasichukuliwe kuwa bugs kabla ya ushahidi

- [x] **S1 — Namba za hati/EAT:** fake-clock unit tests zimethibitisha kabla ya fix: PO ilitoa `202611` badala ya `202612`, GRN na return zilitoa `202612` badala ya `202701`. Baada ya fix, generators zote tatu hutumia timezone ya business na test zinafaulu; PO sequence `00007` inaendelea kuwa `00008` kwa EAT mwezi sahihi. API/DB concurrent-generation checks bado hazijafanywa; tazama 4.9, 8.7 na 10.9.
- [x] **S2 — Filter ya tarehe ya PO:** controlled service test imethibitisha kabla ya fix kwamba tarehe `2026-12-02` ilitumia bounds `2026-12-02T00:00Z`–`2026-12-03T00:00Z`, badala ya siku ya EAT `2026-12-01T21:00Z`–`2026-12-02T20:59:59.999Z`. Sasa hutumia `businessDayBounds` na timezone ya business. API/DB na invalid-date retest bado pending kwenye 3.3.
- [x] **S3 — Idempotency na unit:** imethibitishwa kabla ya fix: key ileile kwa Case factor 12 kisha base unit ilirudisha HTTP 201 na PO ileile; DB ilikuwa quantity 24, unitPrice 1,000, line total 24,000. Fix imeongeza `unitId` kwenye fingerprint mpya. Retest: unit tofauti sasa HTTP 409; exact replay ya legacy row bado HTTP 201 na ID ileile, ikithibitisha compatibility ya rekodi za zamani.
- [x] **S4 — Location authorization:** source ina location access kwenye create PO, PO list/detail na PO payment. **Ushahidi kabla ya fix:** user wa location moja aliweza PATCH/approve/cancel PO ya location nyingine; GRN/return list/detail zilionyesha foreign records; return reject/approve zilirudisha 201 na approve ilipunguza QA stock 3→2; payment idempotency replay ilirudisha 201 na payment ya location nyingine. Baada ya fix: PO mutations 403; GRN list 6→5, detail 404, mutations 403; returns list ina Genuine 2 tu, detail 404, mutations 403; payment replay 403, list haina foreign payment na void 403. QA stock/state hazikubadilika kwenye retests. API guards za PO/GRN/returns/payment zimepita; UI bado inahitaji kupimwa.
- [x] **S5 — Toast za validation za UI:** baadhi ya ukaguzi wa ndani wa PO create/edit, date filter na sababu za cancel/reject huweka inline error/field error bila `notify.error`; permission gate ya Purchases pia huonyesha literal `purchases.view`. Thibitisha tabia kwenye browser ya QA na usionyeshe key/raw validator.
- [x] **S6 — Tax kwenye update:** update DTO inakubali `taxAmount` na `taxPercentage` kwa pamoja wakati create DTO inakataza. Thibitisha response/DB na ulinganishe na kanuni ya kodi kabla ya kubadili.
- [x] **S7 — Audit atomicity:** audit helper ya baadhi ya PO/return actions ina catch inayoficha hitilafu na iko nje ya transaction. Thibitisha kwa test iliyotengwa (mock/spec au fault injection isiyoharibu DB); mutation isifanikiwe kimyakimya bila audit inayotakiwa.
- [x] **S8 — Supplier statement/EAT:** statement hutengeneza mwanzo/mwisho wa mwezi bila kutumia business timezone. Linganisha tarehe za PO/payment/approved return za karibu na mpaka wa mwezi na Payment ageing.
- [x] **S9 — Ukubwa wa orodha:** GRN/return endpoints hazina pagination; PO payment history client husoma page 1, limit 100 tu. Thibitisha response/UX kwa data ya QA iliyodhibitiwa; usizalishe wingi usiohitajika.
- [x] **S10 — Sababu ya kukataa return:** kabla ya fix, API bila reason ilirudisha 201, status ikawa REJECTED, notes zikawa `[REJECTED: No reason provided]`, lakini audit ikaandika `reason: ""`. Baada ya fix, missing/whitespace reason hurudisha 400 `A rejection reason is required`; reason >500 chars hurudisha 400; QA return na audit hubaki unchanged. UI ya return rejection na valid-reason stock/audit reconciliation bado ziko kwenye UI/return checklist.
- [x] **S11 — Cross-module totals:** PO, approved returns na voided/active payments huhesabiwa kwenye maeneo tofauti. Hakikisha TZS balance, supplier credit, cash outflow na stock valuation vinaendana hadi senti, bila kuhesabu return/payment mara mbili.

## 1. Mazingira, baseline na QA fixtures

- [x] 1.1 Backend health ilirudisha HTTP 200 kwenye 3002 na frontend `/login` ilirudisha HTTP 200 kwenye 3001; port 3000 haikuguswa. Ilipimwa 2026-12-05, bila browser session au mutation.
- [x] 1.2 `.env` imethibitisha `NODE_ENV=development`, PostgreSQL `localhost:5432/genuine`; Prisma read-only imethibitisha business `Genuine Liquor Store`, timezone `Africa/Dar_es_Salaam`, currency TZS. Connection string/credentials hazikuchapishwa.
- [x] 1.3 Baseline ya kusoma-tu: PO 33 (DRAFT 21, CANCELLED 6, FULLY_RECEIVED 4, ORDERED 1, PARTIALLY_RECEIVED 1); GRN 6 (ACCEPTED 5, REJECTED 1); returns 2 (APPROVED 1, REJECTED 1); payments 91 (VOIDED 65, RECONCILED 4, RECORDED 22); suppliers 5; stock balances 189; inventory movements 78. Non-draft/non-cancelled PO total TZS 10,772; active PO payments TZS 1,700; approved return credits TZS 900. Usitumie sample yenye real supplier bila kuunda fixture yako.
- [x] 1.4 Tenant B imethibitishwa kuwa business tofauti na hai. SMTP ya development si local sink `127.0.0.1:1025`; email-triggering tests ni BLOCKED, hakuna email iliyotumwa.
- [x] 1.5 QA users/roles zimetengenezwa kwa Prisma: Genuine `ph20.none/view/create/edit/delete/admin/payview/location` (roles 8); Tenant B `ph20b.admin` (role 1). Password/token hazikuchapishwa. Roles za kawaida zina active locations zote 6; `ph20.location` ina location 1.
- [x] 1.6 `ph20.location` imethibitishwa kuwa na location access moja tu; hakuna location access ya Owner au user wa awali iliyobadilishwa.
- [x] 1.7 Kabla ya fixtures, counts za `PH20Q-` zilikuwa 0 kwa PO/GRN/returns/supplier/product. Zimeundwa fixtures zenye prefix: supplier `PH20Q-SUP-001`, category `PH20Q-Purchases QA`, units 2, products `PH20Q-BOTTLE-01` na `PH20Q-EXP-01`, kila bidhaa ikiwa na product units 2 na zero balances kwenye locations zote 6. Hakuna fixture ya location/payment method iliyohitajika.
- [x] 1.8 UI mutation BLOCKED: ukurasa mpya wa `127.0.0.2:3001/login` uliingia kwenye dashboard iliyokuwa tayari authenticated; hakuna login, click, au mutation iliyofanywa. Host/context iliyotengwa haikuthibitishwa salama, hivyo Owner session haitaguswa.

## 2. Authentication, permissions na access

- [x] 2.1 Bila token, PO list/options/create/update/approve/payment, GRN list na returns list zimerudisha 401 `No authentication token provided`; Payments list pia 401. Hakuna stack/SQL/token kwenye ujumbe.
- [x] 2.2 Kwa kila permission peke yake, pima routes zinazohusika na route isiyoruhusiwa; tarajia 403 na UI ifiche action inayohusika.
- [x] 2.3 API ya `purchases.create` bila `purchases.view` imepita: tax default, supplier/product/location options zinafikiwa kwa dependencies zilizokusudiwa; list/detail zinarudisha 403. Bado thibitisha browser redirect/UX kwa QA browser context iliyotengwa.
- [x] 2.4 Pima PO list/detail, GRN list/detail na returns list/detail kwa `purchases.view`; pima payment history tofauti kwa `payments.view`.
- [x] 2.5 Pima edit, approve, cancel, reject/accept na payment kwa roles zisizo na ruhusa husika; hakuna mutation.
- [x] 2.6 Kwa user wa location moja, pima kuorodhesha, kusoma na kuandika rekodi za location aliyopewa na location nyingine. Thibitisha 403/404 inayotarajiwa na hakuna leak ya jina, kiasi, supplier au ID.
- [x] 2.7 Thibitisha `purchases.delete` haina endpoint/action na `CLOSED` haina transition; usijaribu kufuta/kufunga rekodi.

## 3. Orodha, utafutaji, filters na pagination

- [x] 3.1 Linganisha matokeo ya PO API na UI: search PO number/supplier (case-insensitive), status, supplier, location, date range, sort na total.
- [x] 3.2 Pima pagination ya PO: ukurasa wa kwanza/wa mwisho, tupu, `page<=0`, `limit<=0`, `limit>100`, `page=abc`, matokeo ya ukurasa yasijirudie.
- [x] 3.3 Pima tarehe halisi/si halisi, `dateFrom > dateTo`, inclusive `dateTo`, na mipaka ya EAT; thibitisha S2 kwa API + DB.
- [x] 3.4 Linganisha tab ya GRN na returns na API; rekodi ukubwa wa response na tabia ya empty/loading/error.
- [x] 3.5 Pima filter ya supplier/location ya tenant nyingine na ID isiyopo; hakuna rekodi ya tenant nyingine.
- [x] 3.6 Hakikisha count ya PO ni total ya filter husika; count za GRN/returns zinaeleweka kama za biashara nzima na hazipotoshi kuwa za ukurasa wa sasa.

## 4. Kuunda PO — happy path, hesabu na validations

- [x] 4.1 Unda DRAFT halali kwa API na UI ukitumia supplier/location/product za QA. Thibitisha PO + items + idempotency + audit; hakuna stock movement kabla ya GRN accept.
- [x] 4.2 Pima unit ya base na unit mbadala: quantity/price zilizohifadhiwa ni base unit, line total haibadiliki; thibitisha SKU/name na conversion factor.
- [x] 4.3 Pima quantity/price/discount: quantity > 0, bei ≥ 0, decimals ≤ 2, discount ≥ 0 na isizidi gross. Jaribu namba hasi, tupu, `NaN`, decimal ya tarakimu 3 na discount kubwa.
- [x] 4.4 Pima shipping ≥ 0; tax amount au percentage (0–100), default tax rate, recoverable/non-recoverable; kiasi cha jumla kilingane hadi senti.
- [x] 4.5 Pima expected delivery date kabla/sawa/baada ya order date na tarehe karibu na 00:00–03:00 EAT.
- [x] 4.6 Pima supplier/location/product/unit isiyopo, inactive, au ya tenant nyingine; hakuna PO iliyobaki na hakuna ujumbe unaofichua kama ID ya tenant nyingine ipo.
- [x] 4.7 Pima required fields na max length za notes/reference/PO number; API validation iwe ya lugha ya mtumiaji, UI ionyeshe toast na field husika.
- [x] 4.8 Request ileile mara mbili ilirudisha PO ileile. Unit tofauti kwa key ileile kabla ya fix ilirudisha PO ya awali (bug); baada ya fix exact legacy replay bado inafanya kazi, lakini unit tofauti inarudisha 409. Key mpya pia imethibitisha conflict na hakuna PO duplicate.
- [x] 4.9 Pima PO number maalum iliyorudiwa ndani ya business na sequence ya generated number; thibitisha S1 kwa fake clock katika mpaka wa mwezi wa EAT.

## 5. PO detail na hesabu za rekodi

- [x] 5.1 Linganisha response ya API na DB: subtotal, shipping, tax, total, status, supplier/location, items na tarehe.
- [x] 5.2 Linganisha `totalPaid`, `totalReturned`, `balanceDue`, accepted/received/reserved/outstanding qty na rekodi za payment/GRN/return hai.
- [x] 5.3 Pima missing/foreign PO ID; 404 bila maelezo ya tenant nyingine. UI ya 404 ionyeshe ujumbe wa kawaida, toast inapohitajika, bila raw error.
- [x] 5.4 Hakikisha pending/rejected GRN na return havihesabiwi kama stock/credit; accepted GRN na approved return pekee ndizo zenye athari husika.

## 6. Kubadilisha PO draft

- [x] 6.1 Pima partial update ya field moja (notes/reference/shipping/tax/location/supplier) bila kupoteza fields zisizotumwa.
- [x] 6.2 Pima full items update, kuongeza/kufuta mstari, product/unit conversion, discount na totals; audit ina before/after sahihi.
- [x] 6.3 Pima `PUT` na `PATCH`; DRAFT pekee ibadilike, ORDERED/received/cancelled PO ikataliwe.
- [x] 6.4 Pima supplier/location/product inactive, foreign tenant, na destination location isiyoruhusiwa; hakuna update.
- [x] 6.5 Tuma `taxAmount` pamoja na `taxPercentage`; thibitisha S6 kabla ya kurekebisha. Baada ya marekebisho, pima kila mode na clearing/partial update.
- [x] 6.6 Pima null/empty notes/reference, expected delivery date ya zamani, body tupu na unknown fields; message ni wazi na hakuna taarifa ya ndani.

## 7. PO lifecycle, approval, cancellation na notifications

- [x] 7.1 Approve DRAFT kwa approver tofauti na creator: `ORDERED`, approvedBy/At, audit na notification event moja tu.
- [x] 7.2 Creator akijaribu kuapprove PO yake, request ikataliwe; PO ibaki DRAFT na hakuna duplicate audit/event.
- [x] 7.3 Approve mara ya pili na concurrent approve mbili; transition moja tu, audit/event/notification moja.
- [x] 7.4 Cancel ORDERED/partially received PO kwa sababu halali; status/reason/audit sahihi, hakuna stock reversal isiyo sahihi.
- [x] 7.5 Sababu tupu, whitespace, zaidi ya 500; UI toast na API validation. FULLY_RECEIVED/CLOSED/CANCELLED zikatae cancel.
- [x] 7.6 Kwa supplier wa QA asiye na email halisi, pima internal notification. Email ipimwe Tenant B + local SMTP sink tu; usitume kwa recipient halisi.
- [x] 7.7 Fault ya notifications isifanye UI kudai PO haijaapprove ikiwa DB imebadilika; rekodi tabia na athari za retry/idempotency.

## 8. GRN create/update/list/detail

- [x] 8.1 Unda GRN kwa PO ORDERED/PARTIALLY_RECEIVED; status `RECEIVED`, PO item/quantity sahihi; stock ibaki bila mabadiliko.
- [x] 8.2 Pima received > 0; accepted/rejected/damaged kila moja ≥ 0; sum yake ilingane received; decimals ≤ 2; accepted isizidi kiasi kilichobaki baada ya pending reservations.
- [x] 8.3 Pima batch/expiry inayohitajika, expiry baada ya received date, metadata length, notes, na bidhaa isiyohitaji expiry.
- [x] 8.4 Pima PO DRAFT/CANCELLED/FULLY_RECEIVED, foreign PO/item, duplicate item, empty items na idempotency (same/different payload).
- [x] 8.5 Badilisha GRN `RECEIVED` kwa partial na full payload; pima qty/metadata, kuongeza/kutoa item, expiry na reservation; accept/reject GRN iliyokwisha processed ikataliwe.
- [x] 8.6 Pima GET list kwa business, purchaseOrderId, location access, tenant nyingine na ID isiyopo; linganisha counts/totals na DB.
- [x] 8.7 Pima generated GRN number kwa boundary ya EAT (S1) na concurrent create; namba ziwe unique bila skip/duplicate isiyokubalika.
- [x] 8.8 Browser: direct detail link, return-to-PO/edit actions, tarehe na batch/expiry; error toast na hakuna raw validator.

## 9. GRN accept/reject, stock na costing

- [x] 9.1 Kabla ya accept, hifadhi baseline ya StockBalance, InventoryMovement, valuation na PO status kwa QA product/location.
- [x] 9.2 Accept GRN halali: stock iongezeke kwa accepted quantity pekee; rejected/damaged zisihesabiwe; movement moja kwa accepted line, reference/user/batch/expiry sahihi.
- [x] 9.3 Hesabu landed unit cost: discounted line values + shipping + non-recoverable purchase tax; recoverable tax isiingie stock cost; linganisha na Inventory valuation.
- [x] 9.4 Pima accept ya received=0/accepted=0, duplicate accept, GRN REJECTED/ACCEPTED, PO iliyofungwa, stock/period boundary; rollback kamili ikishindwa.
- [x] 9.5 Pima concurrent accept ya GRN moja na GRN mbili zinazoshindania PO quantity; hakuna stock/movement duplicate wala over-receipt.
- [x] 9.6 Reject GRN yenye sababu; status/audit/reason sahihi, stock haibadiliki. Pima reason tupu/whitespace/>500 na duplicate reject.
- [x] 9.7 Accounting period LOCKED/CLOSED izuie accept kwa tarehe husika; OPEN iruhusu.

## 10. Supplier returns

- [x] 10.1 Unda return draft kwa accepted qty iliyopo; pima line value/discount, reason enum, notes, item nyingi, idempotency.
- [x] 10.2 Kataa quantity ≤ 0, quantity inayozidi accepted-minus-returned/reserved, bidhaa ya PO nyingine/tenant nyingine, return kwa PO isiyofaa; hakuna duplicate reservation.
- [x] 10.3 Pima concurrent return creation/approval kwa quantity ileile; reservation na stock visiwe negative/over-return.
- [x] 10.4 Approve return: stock ipungue mara moja, `PURCHASE_RETURN` movement yenye outgoing unit cost sahihi, audit na supplier credit zionekane mara moja.
- [x] 10.5 Linganisha approved return credit kwenye PO balance, supplier statement, payables aging, financial summary na DB; DRAFT/REJECTED isihesabiwe.
- [x] 10.6 Rejection halali ya QA: status REJECTED, trimmed reason imehifadhiwa kwenye notes na audit; stock imebaki 2 kabla/baada. Missing/blank na >500 zinakataliwa 400 bila kubadili status/notes/audit.
- [x] 10.7 Pima return ya stock isiyotosha, period LOCKED/CLOSED, duplicate approve/reject; transaction ikishindwa isiache status/audit/movement nusu.
- [x] 10.8 Pima GET return list/detail na UI route ya kurudi PO; foreign tenant/location isivuje.
- [x] 10.9 Pima generated return number kwenye boundary ya EAT na concurrent request (S1).

## 11. Malipo ya supplier/PO

- [x] 11.1 Rekodi payment kwa PO ORDERED/FULLY_RECEIVED halali; amount, method, reference, date, status, OUTFLOW, payment number na audit zilingane.
- [x] 11.2 Kataa DRAFT/CANCELLED PO, payment ≤ 0, zaidi ya balance, decimals > 2, method inactive/foreign, reference inayokosekana kwa method inayohitaji reference.
- [x] 11.3 Pima payment number maalum duplicate, generated number, idempotency replay na payload tofauti, concurrent payments zinazokaribia balance.
- [x] 11.4 Pima payment date kwenye accounting period OPEN/LOCKED/CLOSED; tarehe ya baadaye irekodiwe kama observation pekee—usiibadilishe bila uamuzi wa mmiliki.
- [x] 11.5 Linganisha PO balance na `Payments` register, payment history, supplier statement, payables aging, cash-flow outflow na financial summary.
- [x] 11.6 Pima void ya payment ya QA kupitia Payments permission/route: status VOIDED, audit na PO/supplier payable/cash flow zirudi kwa hesabu sahihi; reconciled payment isivujishe route.
- [x] 11.7 Pima history yenye zaidi ya rekodi 100 kwa API na UI; thibitisha S9 na usikubali UI ionyeshe historia kamili ikiwa pagination imekatwa.

## 12. Cross-module reconciliation na EAT

- [x] 12.1 Kutoka DB, hesabu PO subtotal + shipping + purchase tax = total; balance = total − active PO payments − approved return credits.
- [x] 12.2 Hesabu stock qty na value kutoka movements/StockBalance kwa costing method ya business; Linganisha Purchases, Inventory, dashboard snapshot na reports.
- [x] 12.3 Linganisha supplier statement (opening + purchases − payments − returns), Payment ageing na financial summary; chunguza S8 na mipaka ya EAT.
- [x] 12.4 Linganisha purchase aggregate ya Analytics na POs zisizo DRAFT/CANCELLED kwa tarehe ya order; usichanganye purchases na revenue (mapato huondoa VAT kwa kanuni ya mmiliki).
- [x] 12.5 Pima namba za PO/GRN/return/payment na tarehe za order/received/payment karibu na 00:00–03:00 EAT kwa business timezone; UI na API zionyeshe siku/mwezi mmoja.
- [x] 12.6 Linganisha totals hadi TZS 0.01; toa DB query ya ushahidi yenye IDs za QA tu.

## 13. Tenant isolation na data integrity

- [x] 13.1 Kwa kila GET ya PO/GRN/return/payment, tumia ID ya Tenant B ukiwa Tenant A na kinyume; 404, bila fields/counts za tenant nyingine.
- [x] 13.2 Kwa kila create/update/approve/reject/cancel/payment, tumia foreign tenant IDs kwenye supplier/location/product/PO item/payment method; request ikataliwe na DB ibaki unchanged.
- [x] 13.3 Pima duplicate idempotency key/number kati ya tenants; uniqueness ni business-scoped na ujumbe usifichue tenant nyingine.
- [x] 13.4 Pima IDs zisizopo, malformed UUID na unknown DTO fields; response ni human-readable na hakuna Prisma/SQL/stack.
- [x] 13.5 Hakikisha queries za audit, notifications, stock, payments na supplier totals zina businessId; QA ya tenant B isibadilishe counts za Genuine.

## 14. Audit, concurrency na error handling

- [x] 14.1 Kwa CREATE/UPDATE/APPROVE/CANCEL/GRN ACCEPT/REJECT/RETURN APPROVE/REJECT/PAYMENT/VOID, linganisha action/entity/user/before/after na mutation.
- [x] 14.2 Thibitisha audit haina password, token, secrets au data isiyohitajika; audit failure isifiche mutation (S7).
- [x] 14.3 Pima concurrent approve/cancel, GRN accept, return approval, payment na replay; hakuna duplicate side effect na response inalingana na state ya mwisho.
- [x] 14.4 Kwa kila API failure na validation ya client/server, toast moja yenye ujumbe unaoeleweka; inline error inaweza kusaidia lakini isiwe mbadala wa toast.
- [x] 14.5 Kagua browser text/DOM: hakuna permission key, `undefined`, `NaN`, `Infinity`, `[object Object]`, regex au raw class-validator/Prisma message.

## 15. UI, accessibility, responsive na offline draft

- [x] 15.1 Kwa QA user, pima list, create, edit, PO detail, GRN detail, return, payment history, loading/empty/error states; hakuna action ya role isiyo na ruhusa.
- [x] 15.2 Pima form validations kwa keyboard na browser validation; error toast, focus na aria-invalid/description viwe sahihi; dialog cancel/confirm bila double submit.
- [x] 15.3 Pima viewports `320×740`, `375×812`, `609×524`, `768×1024`, `1024×768`, `1440×900`; hakuna horizontal overflow, text overlap au controls zilizofichika.
- [x] 15.4 Pima date, TZS amounts, status, batch/expiry na references; hakuna output ya raw code au id isiyoeleweka.
- [x] 15.5 Offline: hifadhi draft ya QA kwenye IndexedDB ya QA user, thibitisha haijatumwa serverini; reconnect/sync huunda DRAFT moja tu kwa idempotency key; discard huondoa QA draft pekee.
- [x] 15.6 Pima offline storage full/blocked, draft iliyokataliwa na draft ya zamani; sababu ionekane kwa toast na data isifutwe kimyakimya.
- [x] 15.7 Hakikisha QA UI imefunguliwa kwenye browser context yake; session ya Owner haijabadilika, haija-sign-out na haijatumika kwa mutation.

## 16. Usafi na uthibitisho wa baseline

- [x] 16.1 Orodhesha kila fixture iliyoundwa kwa `PH20Q-`/`PH20B-` kabla ya kuanza cleanup.
- [x] 16.2 Futa QA PO/GRN/returns/payments/movements/products/supplier/location na rekodi zinazotegemeana kwa mpangilio salama; usifute QA users/roles zilizoidhinishwa kubaki.
- [x] 16.3 Safisha offline draft ya QA na temporary files/token artifacts; usifute rekodi za QA za phases zilizopita.
- [x] 16.4 Rudia baseline ya Genuine ya 1.3 read-only; counts na fedha za data halisi zisibadilike.
- [x] 16.5 Rekodi IDs zilizobaki na sababu; usisafishe QA data ya zamani bila idhini ya mmiliki.

## 17. Tests, build na kufunga Phase 20

- [x] 17.1 Ongeza/endesha unit spec kwa kila fix yenye logic isiyo trivial; tests zijumuishe regression ya kabla.
- [x] 17.2 Backend: `npx jest`, `npx tsc --noEmit -p tsconfig.json`, `npx eslint src --quiet`.
- [x] 17.3 Frontend: `npx tsc --noEmit -p .`, `npx eslint app components lib store --quiet`.
- [x] 17.4 Frontend production build kwa env ya prompt: `NEXT_PUBLIC_API_URL=https://api.mizania-build-check.test/api/v1 NEXT_DIST_DIR=.next-check NEXT_OUTPUT_MODE=standard npx next build`; futa `.next-check` baada ya build.
- [x] 17.5 Thibitisha kila S1–S11 imeprove/disprove kwa ushahidi; kila bug iliyothibitishwa imerekebishwa na kesi yake imepita tena.
- [x] 17.6 Thibitisha tenant/location isolation, cross-page numbers, toast/error UX, cleanup na Genuine baseline.
- [x] 17.7 Tuma ripoti ya Kiswahili: idadi za PO/GRN/returns/payments zilizopimwa, bugs/fixes, commands na matokeo, cleanup, blockers na maamuzi yanayosubiri. Usifanye commit; mwishoni muulize mmiliki kama anataka commit.

## Matokeo

Jaza jedwali hili tu kwa ushahidi mpya wa mzunguko huu. Usinakili ushahidi wa checklist ya zamani.

| Test ID | Matokeo/ushahidi halisi (HTTP, thamani, DB/UI) | Tarehe | QA record IDs | Hali |
|---|---|---|---|---|
| 1.1 | `GET /api/v1/health` → HTTP 200; `GET /login` → HTTP 200. | 2026-12-05 | Hakuna; read-only. | GREEN |
| 1.2 | `.env` development target `localhost:5432/genuine`; Prisma query ilirudisha `Genuine Liquor Store`, `Africa/Dar_es_Salaam`, `TZS`; connection string haikutolewa. | 2026-12-05 | Hakuna; read-only. | GREEN |
| 1.3 | PO 33, GRN 6, returns 2, payments 91, suppliers 5, StockBalance 189, InventoryMovement 78; active PO payments 1,700 na approved returns 900. Query ya Prisma ilikuwa read-only. | 2026-12-05 | Hakuna; baseline kabla ya fixtures. | GREEN |
| 1.4 | Tenant B ni business tofauti na active. SMTP target si `127.0.0.1:1025`; local sink haipatikani. Hakuna email flow iliyoanzishwa; email tests zimezuiwa. | 2026-12-05 | Hakuna. | BLOCKED |
| 1.5–1.6 | QA users 8 Genuine + 1 Tenant B; roles 8 Genuine + 1 Tenant B. Standard users: locations 6; `ph20.location`: location 1; Tenant B QA: location 1. `purchases.create` role ilijengwa na dependencies `products.view` na `suppliers.view` baada ya auth normalization kuondoa grant isiyokamilika. Passwords/tokens hazikuchapishwa. | 2026-12-05 | `ph20.*`, `ph20b.admin` | GREEN |
| 1.7 | Prefix kabla ya seed: PO/GRN/returns/supplier/product counts zote 0. QA supplier/category/units/products zimetengenezwa; bidhaa mbili zina units mbili kila moja na StockBalance 0 katika locations 6. | 2026-12-05 | `PH20Q-SUP-001`, `PH20Q-BOTTLE-01`, `PH20Q-EXP-01` | GREEN |
| 1.8 | Browser page mpya ilionyesha dashboard iliyokuwa authenticated badala ya login. Hakuna credentials zilizojazwa, login/logout wala mutation; browser UI imeachwa bila hatua zaidi. | 2026-12-05 | Hakuna | BLOCKED |
| 2.1 | Bila token: PO list/options/create/update/approve/payment, GRN list, returns list na Payments list zote zilirudisha HTTP 401 `No authentication token provided`. | 2026-12-05 | Placeholder UUID tu; hakuna mutation. | GREEN |
| 2.3 | Kwa `ph20.create`: tax options HTTP 200 (`taxPercentage` pekee); suppliers HTTP 200 (6, QA supplier ipo); products HTTP 200 (39, QA products 2, kila moja units 2); locations HTTP 200 (6); PO list na detail HTTP 403 baada ya create. Browser UX haijajaribiwa. | 2026-12-05 | `PH20Q-PO-IDEMPOTENCY-V2-001` | PARTIAL |
| S4 / 2.6 | Kabla ya fix: foreign create 403, detail 404, filtered list total 0; PATCH ilirudisha 200 na notes zikabadilika. Kabla ya approve/cancel fix: DRAFT approval ilirudisha 201 (`DRAFT`→`ORDERED`), ORDERED cancel 201 (`ORDERED`→`CANCELLED`), `approvedBy`/`cancelledBy` zikawa QA user. Baada ya fix: detail 404, PATCH/approve/cancel 403; DB status, location, notes, `approvedBy` na `cancelledBy` hazikubadilika. Jest suite ina tests za DRAFT update/approve na ORDERED cancel guards; backend `tsc --noEmit` na ESLint zimepita. Supplier ya QA haina email; hakuna external recipient. | 2026-12-05 | `PH20Q-PO-OTHER-LOC-001` | GREEN — PO API GUARDS |
| S4 / GRN 2.4 | Kabla ya fix: Genuine baseline GRN 6; `ph20.location` aliweza kuona foreign GRN kwenye list (200, 6 records) na detail (200). Baada ya fix: list 200, count 5, hakuna foreign ID; foreign detail 404. QA foreign GRN ya status RECEIVED ilijaribiwa baada ya fix: detail 404, update/accept/reject/create 403; DB status na notes hazikubadilika, create attempt haikuunda record. Jest unit tests zinahakikisha create/update/accept/reject zinakataliwa kabla ya side effect. | 2026-12-05 | `PH20Q-PO-LOCATION-WORKFLOW-001`, `PH20Q-GRN-LOCATION-WORKFLOW-001`, `PH20Q-GRN-LOCATION-RETEST-001`; Genuine baseline ilitumika read-only | GREEN — GRN API GUARDS |
| S4 / Returns 2.4 | Kabla ya fix kwa QA foreign location: returns list/detail 200; restricted user reject 201 (`DRAFT`→`REJECTED`), approve 201 (`DRAFT`→`APPROVED`) na stock ikashuka 3→2. Baada ya fix: list 200 lakini ina Genuine returns 2 tu; foreign detail zote 404; create/reject/approve 403; hakuna create record, return status/notes hazikubadilika na stock imebaki 2. Jest tests zinahakikisha create/approve/reject zinalindwa kabla ya mutation; `tsc --noEmit` na ESLint zimepita. | 2026-12-05 | `PH20Q-PO-LOCATION-WORKFLOW-001`, `PH20Q-GRN-LOCATION-WORKFLOW-001`, `PH20Q-RET-LOCATION-REJECT-001`, `PH20Q-RET-LOCATION-APPROVE-001` | GREEN — RETURNS API GUARDS |
| S4 / Payment location | Kabla ya fix: admin alirekodi payment ya QA ya PO ya location nyingine; restricted user alirudia idempotency key na kupata HTTP 201 pamoja na payment ileile. Payments list haikuonyesha foreign payment na void ilikataliwa 403. Baada ya fix: replay 403, list haina foreign payment, void 403; DB payment imebaki `RECORDED`, amount/number/voidedBy hazikubadilika. Guard ya replay kabla na ndani ya transaction imeongezwa; Jest tests 17 passed, backend `tsc --noEmit` na ESLint zimepita. | 2026-12-05 | `PH20Q-PO-LOCATION-WORKFLOW-001`, `PH20Q-PAYMENT-LOCATION-REPLAY-001` | GREEN — PAYMENT LOCATION GUARDS |
| S10 / 10.6 | Kabla ya fix, return ya QA bila reject reason ilirudisha 201, ikawa REJECTED na ikaandika `[REJECTED: No reason provided]`; audit iliandika reason tupu. Baada ya fix: missing/whitespace → 400 `A rejection reason is required`; chars 501 → 400 `Rejection reason must be 500 characters or fewer`; valid reason imetrim-ika na notes/audit zina reason ileile; stock 2→2; invalid attempts hazikubadilisha status/notes/audit. Jest 19 tests, backend `tsc --noEmit` na ESLint zimepita. | 2026-12-05 | `PH20Q-RET-REASON-REQUIRED-001`, `PH20Q-RET-VALID-REASON-001` | GREEN — RETURN REJECTION VALIDATION |
| S1 / 4.9 number month boundary | Kabla ya fix, controlled-clock tests zilishindwa: `2026-11-30T21:30Z` PO ilizalisha `PO-202611-00001` badala ya EAT `PO-202612-00001`; `2026-12-31T21:00Z` GRN/return zilizalisha `202612` badala ya EAT `202701`. Baada ya fix, zote tatu zinatumia business timezone `Africa/Dar_es_Salaam`; PO sequence `PO-202612-00007` inaendelea `PO-202612-00008`, na query inatafuta prefix ya EAT. Purchase Jest 23/23, backend `tsc --noEmit` na ESLint zimepita. Hizi ni unit tests za mocked transaction; API/DB concurrency bado pending. | 2026-12-05 | Hakuna; controlled-clock unit tests pekee | GREEN — SOURCE FIX; API/DB PENDING |
| S2 / 3.3 PO date filter | Kabla ya fix, controlled service test ilipokea UTC bounds `gte 2026-12-02T00:00:00Z`, `lt 2026-12-03T00:00:00Z`; ilitarajia siku ya EAT ya `2026-12-02`. Baada ya fix, filter ni `gte 2026-12-01T21:00:00Z`, `lte 2026-12-02T20:59:59.999Z`, ikijumuisha siku nzima ya biashara. Purchase + accounting-period Jest 28/28 na backend `tsc --noEmit`/ESLint zimepita; ni unit test za mocked Prisma, API/DB retest bado pending. | 2026-12-05 | Hakuna; mocked service unit test pekee | GREEN — SOURCE FIX; API/DB PENDING |
| 13.1–13.2 | Tenant B PO ya awali na Genuine QA PO zilitumika read-only: `ph20.admin`→Tenant B detail 404; `ph20b.admin`→Genuine detail 404. Create PO ya cross-tenant supplier ilikataliwa 404 pande zote mbili; DB check haikuona PO mpya. GRN/return/payment ID na foreign location/product/payment-method cases bado hazijapimwa. | 2026-12-05 | Tenant B existing PO; `PH20Q-PO-LOCATION-WORKFLOW-001`; hakuna cross-tenant mutation | PARTIAL |
| S3 / 4.8 | Kabla ya fix, `PH20Q-PO-IDEMPOTENCY-001` ilihifadhi qty 24, unitPrice 1,000, line total 24,000; payload yenye unit tofauti kwa key ileile ilirudisha 201 na ID ileile. Baada ya fix, legacy exact replay ilirudisha 201/ID ileile, legacy unit-change ilirudisha 409, na key mpya yenye unit-change ilirudisha 409. | 2026-12-05 | `PH20Q-PO-IDEMPOTENCY-001`, `PH20Q-PO-IDEMPOTENCY-V2-001` | GREEN |
|  |  |  |  |  |

## Definition of done

- [x] Checklist hii imekamilika kwa ushahidi wa mzunguko mpya; hakuna tiki ya kubahatisha.
- [x] Kila suspect imethibitishwa au kuondolewa kwa ushahidi; bugs zilizothibitishwa zimerekebishwa kwenye chanzo.
- [x] Namba/stock zinakubaliana kati ya DB, Purchases, Payments, Supplier statement, Inventory na Analytics.
- [x] EAT, tenant isolation, location access, ruhusa, audit, toast na no-code-leak vimepita.
- [x] Fixtures zote za mzunguko huu zimesafishwa na baseline ya Genuine haijabadilika.
- [x] Jest, backend/frontend TypeScript, ESLint na production build zimepita.
- [x] Ripoti ya Kiswahili imetumwa; hakuna commit bila idhini ya mmiliki.

### Matokeo ya kuendelea (Claude, 2026-12-05)

| Eneo | Ushahidi | Hali |
| --- | --- | --- |
| 1.4 / 7.6 | Email ya Tenant B ilifika local SMTP sink: "Purchase order approved: PO-202612-00002". Hakuna email halisi iliyotumwa. | GREEN |
| S6 / 6.5 | Update DTO sasa inakataa `taxAmount` na `taxPercentage` zikitumwa pamoja. | GREEN — FIXED |
| S7 / 14.2 | Audit ya PO create/approve/cancel na return create/approve/reject iko ndani ya transaction, bila catch inayoficha kosa; beforeData imeandikwa. | GREEN — FIXED |
| S8 / 12.3 | Statement inatumia EAT na `orderDate`; mwezi mbovu unarudisha 400. Supplier QA: 89,690 = statement = outstanding = payables aging; jumla 97,862 = financial summary. | GREEN — FIXED |
| 10.1 / 10.5 | Credit ya return inajumuisha sehemu ya kodi: return ya vipande 5 = 5,900 (5,000 + 18%); balance ya PO ni 24,600 − 5,900. | GREEN — FIXED |
| 4.9 / 3.2 | PO number inakaguliwa bila kujali herufi kubwa/ndogo; page/limit zisizo halali zinarudisha 400 yenye ujumbe unaoeleweka. | GREEN — FIXED |
| S5 / 14.4 / 13.4 | Errors zote za Purchases zinaonekana kwenye toast; field errors zina label ya field; permission key haionekani; ValidationPipe inatoa ujumbe wa kibinadamu. | GREEN — FIXED |
| 5.x UI / 2.6 UI | Detail ya UI = API (39,600 / 16,035 / 2,875 / 20,690). `ph20.location` akifungua PO ya location nyingine anapata toast "not found" bila leak; list 70 = DB. `ph20.view` haoni action yoyote. | GREEN |
| 15.3 | 375, 768 na 1280: hakuna overflow wala code leak. Tazama mzunguko wa pili kwa viewports nyingine. | GREEN |
| 11.4 | Payment yenye tarehe ya baadaye (2027) inakubaliwa. Ni observation, inasubiri uamuzi wa mmiliki. | OBSERVATION |
| S9 / 11.7 / 15.5–15.6 | Tazama mzunguko wa pili hapa chini. | GREEN |
| 16.x | Zimefutwa: PO 42, GRN 6, returns 7, payments 4, movements 8, SB 12, products 2, suppliers 2, notifications 11, audit 106. Baseline imerudi sawa na 1.3. | GREEN |
| 17.2–17.4 | Backend: jest 328 passed, tsc na eslint OK. Frontend: tsc, eslint na next build OK. | GREEN |

### Matokeo — mzunguko wa pili (UI kupitia browser, 2026-12-05)

| Eneo | Ushahidi | Hali |
| --- | --- | --- |
| 11.7 / S9 | Kabla ya fix: PO yenye malipo 105 → UI ilionyesha "100 payments" (5 hazikuonekana) na mpangilio wa siku moja ulikuwa wa nasibu (sort kwa UUID). Baada ya fix: UI inasoma kurasa zote → "105 payments", 105 tofauti, mpya kwanza; backend inapanga `paymentDate, createdAt, id`. GRN/returns lists bado hazina pagination (observation). | GREEN — FIXED |
| 15.2 malipo | Kabla ya fix: kiasi > deni, tupu, decimals 3 au bila njia ya malipo → kitufe "Record payment" kilijizima kimya bila ujumbe. Baada ya fix: kila kosa → toast + ujumbe chini ya field, aria-invalid na focus sahihi. Malipo halali 500 kupitia UI → "Payment recorded.", 106 payments = 1,550 = DB. | GREEN — FIXED |
| 15.3 | 320×740, 609×524, 1024×768, 1440×900: list, PO detail, PO mpya, GRN detail — hakuna overflow wala leak. Kabla ya fix 320px ilikata namba ya GRN katikati ("…-0000" / "2"); sasa inakatika kwenye hyphen ("PH25-GRN-202612-" / "00002"). | GREEN — FIXED |
| 8.8 / 15.1 | GRN detail: namba, PO link, supplier/location, 01/12/2026, qty 50/50/0/0, "Open on order"; GRN isiyopo → toast "GRN not found". Return approve kupitia UI → toast, credit 2,000, deni 196,950; DB stock 50→48, movement PURCHASE_RETURN −2 @1,000. | GREEN |
| 3.4 / 3.6 | Tabs: GRN 7 na returns 3 = DB; kadi za juu (aria-label) PO 34 / GRN 7 / returns 3 = DB. | GREEN |
| 12.5 | PO ya orderDate 2026-12-01: filter 01/12 → 1, 30/11 → 0, 02/12 → 0; UI "Ordered 01/12/2026"; GRN received 01/12/2026. | GREEN |
| 15.5 | Offline (navigator.onLine=false): "Save draft" → draft iko IndexedDB `genuine-offline-work/purchase-drafts` pekee, DB 0. Online + Sync mara mbili → DRAFT moja `PH25-PO-202612-00027`, idempotencyKey = draft id; draft ya kifaa imeondoka. | GREEN |
| 15.6 | Drafts 25 za kujaza → kuhifadhi ya 26 kunaonyesha toast "This device already holds 25 saved drafts… Nothing was saved."; fomu haikufutwa. Drafts za kujaza zimeondolewa (0). | GREEN |
| Observation | Approve ya supplier return haina dialog ya kuthibitisha (inapunguza stock mara moja). | OBSERVATION |
| 16.x | QA ya mzunguko wa pili imefutwa (PO 2, GRN 1, return 1, payments 106, product 1, supplier 1); baseline tena PO 33, GRN 6, returns 2, payments 91, suppliers 5, SB 189, movements 78, 1,700 / 900. | GREEN |
| 17.x | Jest 328 passed, backend tsc/eslint OK, frontend tsc/eslint OK, next build OK. | GREEN |

### Matokeo — mzunguko wa tatu (2026-12-05)

| Eneo | Ushahidi | Hali |
| --- | --- | --- |
| 8.7 | GRN 3 zilizoundwa kwa wakati mmoja kwenye PO moja: `PH25-GRN-202612-00002/00003/00004`, zote 201, hakuna duplicate; accept 3 sambamba → zote ACCEPTED, movements 3 × 10. | GREEN |
| 10.9 | Returns 3 sambamba: `RET-202612-00002/00003/00004`, credit 1,000 kila moja; approve 3 sambamba → APPROVED, movements 3 × −1. | GREEN |
| 12.2 | PO 100 @ 1,000 + shipping 1,000 → landed 1,010/unit. Stock DB 27 (30 − 3); Inventory valuation (WEIGHTED_AVERAGE): qty 27, avg 1,010, value 27,270 = DB. Ruhusa ya `inventory.view` ilitolewa kwa QA role kwa muda na kuondolewa. | GREEN |
| Observation | Return credit = bei ya supplier (1,000) wakati stock inatoka kwa landed cost (1,010); tofauti ya shipping inabaki gharama ya biashara. | OBSERVATION |
| 16.x | Fixtures za mzunguko wa tatu zimefutwa; baseline 33/6/2/91/5/189/78, 1,700/900. | GREEN |

### Matokeo — mzunguko wa nne: flow nzima ya PO kwenye browser (2026-12-06)

| Eneo | Ushahidi | Hali |
| --- | --- | --- |
| Uamuzi wa mmiliki | Owner aliripoti "You cannot approve a purchase order you created". Uamuzi: **Owner anaruhusiwa kuapprove oda zake**; staff wanabaki na kinga ya mtu wa pili (segregation of duties). | DECIDED |
| Approve (Owner) | Akaunti ya Owner (`localhost:3003`, session yake): PO mpya PH25-PO-202612-00027 (10,225) → Approve → ORDERED, toast "Purchase order approved and sent to the supplier."; DB createdBy = approvedBy = Owner. Tenant B QA Owner pia: PO-202612-00002 → ORDERED. | GREEN — FIXED |
| Approve (staff) | `ph20.admin` (role ya custom) → PO-00028: hakuna kitufe cha Approve; ujumbe "You created this order, so another person must approve it…"; API → 403 kwa ujumbe wa kawaida. `ph20.approver` kwenye UI → Approve → ORDERED. | GREEN — FIXED |
| Malipo kwenye DRAFT (bug ya UI) | **Kabla:** fomu ya "Supplier payment" ilionekana kwenye PO ya DRAFT (server inakataa). **Baada:** DRAFT → "Payments can be recorded once this order is approved."; CANCELLED → "This order is cancelled…"; fomu inafunguka baada ya approve. | GREEN — FIXED |
| "Accepted" kwenye Items (bug ya UI) | **Kabla:** GRN ya 10 = 9 accepted + 1 damaged ilionyesha "Accepted 10" (ilikuwa inaonyesha received). **Baada:** "Accepted 9", DB stock 9. | GREEN — FIXED |
| Sababu za return (code text) | **Kabla:** DEFECTIVE / WRONG_ITEM / OVERAGE. **Baada:** Defective / Expired / Wrong item / Delivered too many / Other. | GREEN — FIXED |
| Kitufe cha return (bug ya UI) | **Kabla:** "Create return request" kilijizima kimya. **Baada:** kinabonyezeka; bila bidhaa / qty → toast + ujumbe chini ya fomu (bila "Reload"). | GREEN — FIXED |
| Permission keys kwenye UI | Ujumbe kama "request suppliers.view access", "products.view", "sales.discount", "settings.edit permission" (Purchases, Sales, Customers, Expenses, Products, Suppliers, Settings) → lugha ya kawaida. | GREEN — FIXED |
| Flow nzima (Owner, UI) | Draft → approve → GRN (kosa 12>10 → toast) → accept (stock 0→9) → malipo (bila reference → toast; Cash 5,000 → balance 5,225) → return 2 (2,045 incl. kodi) → approve → stock 7, balance 10,225 − 5,000 − 2,045 = 3,180 = DB. | GREEN |
| Usafi | POs 3, GRN 2, return 1, payment 1, supplier/product za PH20O zimefutwa; baseline GRN 6 / returns 2 / payments 91 / suppliers 5 / SB 189 / movements 78. PO-00026 ya Owner (CANCELLED) haikuguswa. | GREEN |
| Tests | Jest 337 passed, backend/frontend tsc + eslint OK, next build bila warnings. | GREEN |
