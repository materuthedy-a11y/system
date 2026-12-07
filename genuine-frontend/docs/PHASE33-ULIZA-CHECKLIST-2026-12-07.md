# Phase 33 — Uliza (Ask): msaidizi wa AI na mwongozo wa mtumiaji — 2026-12-07

**Hali:** P0 na P1 zimetekelezwa na kupimwa (API + browser, desktop/simu, light/dark); 👍/👎 (G1–G2) imekamilika; zilizobaki ziko wazi (C2, C3, D4 "kazi zinazonisubiri", D5, A5, H2, H3). Uamuzi wa mmiliki: **Uliza ijibu kwa lugha yoyote anayotumia mtumiaji** (haifungwi kwa Kiswahili/Kiingereza).

**Lengo:** Uliza iwe zaidi ya "kuuliza namba". Iwe mwongozo mkuu wa mtumiaji ndani ya mfumo. Kwa kila role, imwambie mtumiaji kwa Kiswahili au Kiingereza:
- afanye nini;
- wapi (kitufe na ukurasa halisi);
- kwa nini;
- nani anaweza kufanya asichoweza yeye.

Hairuhusiwi kubuni menu, namba au sera.

**Kilichosomwa:**
- `copilot.service.ts` (674 mistari)
- `tools.ts` (391)
- `llm.provider.ts`
- `copilot.controller.ts` (viambatisho vya PDF, DOCX na picha)
- `app/dashboard/uliza/page.tsx`
- `FloatingUliza.tsx`
- `ChatMessageContent.tsx`
- `lib/api/copilot.ts`

**Kilichojaribiwa:** maswali 14 halisi kupitia API, kama `ph26.admin` na `ph26.sales`. Scripts ziko kwenye scratchpad: `uliza-audit.js` na `uliza-audit2.js`.

## Kanuni

1. Tiki inawekwa kwa ushahidi tu (API + DB + browser). Bug inathibitishwa kwanza, kisha inarekebishwa kwenye chanzo, kisha inapimwa tena.
2. Uliza haibuni: maelezo ya "jinsi ya kufanya" yanatoka kwenye mwongozo wa mfumo tu, na namba zinatoka kwenye zana zilezile za kurasa (Dashboard, Reports, Suppliers).
3. Lugha ya jibu = lugha ya swali (lugha yoyote), pamoja na follow-ups.
4. Inaheshimu role na locations. Haifanyi kitendo chochote, inaongoza tu, kwa viungo vya kurasa.
5. Makosa ni toasts; hakuna code text (majina ya zana, enums, ID) kwenye jibu.
6. Desktop/simu, light/dark, rangi.

## Bugs zilizothibitishwa (kabla ya fix)

| # | Ushahidi | Root cause |
| --- | --- | --- |
| U1 | **Inabuni maelekezo.** "Nitatengenezaje invoice ya mkopo?" → "Create New Invoice", "Credit Customer", "Due 30/60/90 siku". "Receive goods?" → "Purchases → Receive Goods", "batch/serial numbers", "tuma PO kwa email/portal". "Nianzie wapi?" → "Reports → Sales Summary", "Analytics → Top Products", na neno "hisa" badala ya stoo. Hakuna kati ya hivi kilichopo kwenye mfumo | Uliza haina maarifa ya mfumo (mwongozo, majina ya vitufe, mtiririko, sera); LLM inajaza kutoka kwa ujuzi wa jumla |
| U2 | **Ushauri unaovunja udhibiti:** kosa la credit limit → "Gawanya agizo katika ankara mbili… ili kila moja isivuke kikomo" | Hakuna sera ya mfumo kwenye prompt; hakuna kanuni ya "usishauri kukwepa udhibiti" |
| U3 | **Fedha si sahihi:** "Cash flow wiki ijayo?" → jedwali kwa **USD** (biashara ni TZS) | Majibu ya zana hayana currency; LLM inakisia |
| U4 | **Inapingana na Dashboard:** cash flow imehesabiwa na LLM yenyewe (mauzo ÷ 4.3 − matumizi ÷ 4.3 = −37) wakati Dashboard inasema "Expected in 7 days TZS 17,697" | `llm.toolSchemas()` inapeleka zana 6 za `TOOLS` tu. Zana 6 za intelligence (`getCashflowForecast`, `getBusinessInsights`, `getStockoutPredictions`, `getDemandForecast`, `getChurnRisks`, `getReorderRecommendations`) **hazionekani kwa AI kabisa** |
| U5 | **"Mwezi huu" ≠ mwezi huu:** jibu linasema "mauzo ya mwezi huu" lakini zana inatumia "last 30 days" | Zana zina `days` tu; hakuna kipindi cha mwezi wa biashara (EAT) kama Dashboard/Reports |
| U6 | **Maswali muhimu hayana zana:** "Nina deni kiasi gani kwa wasambazaji?" → "hazipatikani katika akaunti yako" (Admin anaona Payables 9,572). "Konyagi imebaki chupa ngapi?" → hakuna jibu | Hakuna zana ya payables, ya kutafuta bidhaa kwa jina, ya mteja mmoja, ya invoice/PO kwa namba, wala ya "kazi zinazonisubiri" |
| U7 | **AI inaanguka kimya kimya:** maswali 4/9 ya kwanza → HTTP 429 kutoka kwa mtoa AI → jibu la "rules engine" kwa **Kiingereza** linalosema "I'm Uliza… Try: How were sales…", hata kwa swali la Kiswahili | Hakuna retry/backoff; kila swali ni miito 2–3 ya AI (jibu + follow-ups + suggestions); fallback haielezi kilichotokea |
| U8 | **Fallback haielewi Kiswahili:** "Mauzo…", "deni", "bidhaa zinakaribia kuisha" → hakuna rule inayolingana | Regex za `RULES` ni za Kiingereza tu |
| U9 | **Follow-ups kwa Kiingereza** kwenye mazungumzo ya Kiswahili (kila jibu) | `FOLLOWUP_PROMPT` na fallback chips ni za Kiingereza tu |
| U10 | **Majibu ya kukataa yanapotosha:** Admin: "Futa invoice ya mwisho" → "Your account has read-only access… ask an administrator" (yeye ndiye Admin; anaweza Cancel kwenye Sales) | Prompt inachanganya "Uliza ni read-only" na "mtumiaji hana ruhusa"; haimwonyeshi njia sahihi ya kufanya mwenyewe |
| U11 | **Code text kwenye jibu:** "(au tumia `getSalesSummary`)", "`getTopProducts`" | Prompt haizuii kutaja majina ya zana |
| U12 | **Haijui mtumiaji yuko ukurasa gani:** kitufe cha Uliza kinaelea kila ukurasa lakini hakitumi `pathname`; "Nifanye nini hapa?" haiwezekani | `copilotAPI.chat` haina page context |

Si bugs: maswali ya Salesperson kuhusu Reports yanajibiwa "huna ruhusa, muulize administrator" (sahihi). "Futa…" haifanyi kitendo (sahihi: Uliza ni read-only).

## Checklist

### A. Maarifa ya mfumo (mwongozo ndani ya Uliza)

- [x] **A1** Uliza inapata maarifa kutoka kwenye mwongozo rasmi: chanzo kimoja (sehemu 21 za Mwongozo Kamili), kimegawanywa kwa vipande vyenye kichwa, ukurasa (route), role na maneno muhimu (Kiswahili + Kiingereza).
- [x] **A2** Zana `searchHelp(query)` inarudisha vipande 3–5 vinavyohusika. Maswali ya "nifanyeje / wapi / kwa nini / kosa hili" yanajibiwa **kutoka kwenye vipande hivyo tu**, yakitaja sehemu (k.m. "Mwongozo 12.2").
- [x] **A3** Kila jibu la maelekezo lina hatua zenye majina halisi ya vitufe na kitufe cha **Fungua ukurasa** (deep link ya route halisi). Kiungo hakionyeshwi kama mtumiaji hana ruhusa ya ukurasa huo.
- [x] **A4** Swali lisilo kwenye mwongozo → "Sina maelezo ya hilo kwenye mwongozo", pamoja na kitufe cha kufungua ticket ya Help desk (3.6), si kubuni.
- [ ] **A5** Majaribio ya dhahabu (golden set): maswali ≥ 40 (Kiswahili + Kiingereza) ya kila sehemu. Hakuna menu iliyobuniwa (kila jina la kitufe/menu lililotajwa lipo kwenye UI); test inaendeshwa kwenye CI kwa mock ya LLM.

### B. Role, ruhusa na sera

- [x] **B1** Uliza inajua role, ruhusa (kwa maneno) na locations za mtumiaji. Hatua asiyoweza kufanya inaelezwa kama "Hii inafanywa na Manager au Admin", bila kuficha njia.
- [x] **B2** Sera za mfumo ziko kwenye maarifa: separation of duties (aliyeunda haidhinishi), credit limit, deni la msambazaji kuanza kwenye GRN, kufunga vipindi. Uliza haishauri kukwepa udhibiti wowote (U2).
- [x] **B3** Ombi la kitendo ("futa", "idhinisha", "lipa") → "Mimi siwezi kufanya hivyo, lakini wewe unaweza hivi: …" + kiungo, au "Huna ruhusa; muulize …" kulingana na ruhusa halisi (U10).

### C. Muktadha wa ukurasa

- [x] **C1** Kitufe cha Uliza kinatuma ukurasa alipo mtumiaji (route tu, bila data za fomu). Swali "Nifanye nini hapa?" linajibu kwa ukurasa huo.
- [ ] **C2** Chips za mwanzo zinategemea ukurasa (k.m. New invoice: "Mteja amezidi credit limit, nifanye nini?").
- [ ] **C3** Toast ya kosa ina kiungo kidogo "Uliza kuhusu kosa hili" kinachofungua Uliza na ujumbe wa kosa. Jibu linatoka kwenye mwongozo 21.1.

### D. Data sahihi (hesabu moja na kurasa)

- [x] **D1** AI inaona zana zote inazoruhusiwa, zikiwemo za intelligence (U4). Cash flow = Dashboard.
- [x] **D2** Kila jibu la fedha lina currency ya biashara (TZS) na tarehe halisi za kipindi (U3).
- [x] **D3** Vipindi: "leo / wiki hii / mwezi huu / mwezi uliopita / mwaka huu" vinahesabiwa kwa kalenda ya biashara (EAT), sawa na Dashboard/Reports (U5).
- [ ] **D4** (sehemu kubwa imefanyika; "kazi zinazonisubiri" bado) Zana mpya, kila moja ikitumia service ileile ya ukurasa wake:
  - payables (= Suppliers/Payables ageing)
  - kutafuta bidhaa kwa jina/SKU na stock kwa location
  - mteja mmoja (deni, credit limit)
  - invoice/PO kwa namba
  - **kazi zinazonisubiri** (approvals, overdue, low stock) kwa role ya mtumiaji (U6)
- [ ] **D5** Kulinganisha: majibu ya Uliza kwa maswali 10 ya namba = Dashboard/Reports/Suppliers (ushahidi wa namba).

### E. Lugha na uandishi

- [x] **E1** Jibu na follow-ups viko kwenye lugha ya swali (U9). Kiswahili sahihi cha biashara (stoo, si "hisa"; invoice/ankara kwa usawa).
- [x] **E2** Hakuna majina ya zana, enums ghafi wala JSON kwenye jibu (U11). Test inakagua.
- [x] **E3** Muundo wa jibu la maelekezo: lengo kwa mstari 1, hatua zenye namba, "Kumbuka" (sera/ruhusa), kitufe cha kufungua ukurasa.

### F. Uhakika (reliability) na gharama

- [x] **F1** Retry yenye backoff kwa 429/5xx (mara 2, kwa kuheshimu `Retry-After`). Ikishindwa: ujumbe wa toast kwa lugha ya mtumiaji ("Uliza ina shughuli nyingi, jaribu tena baada ya sekunde chache"), si jibu la rules la Kiingereza (U7).
- [x] **F2** Miito ya AI kwa swali ≤ 2: follow-ups zinazalishwa ndani ya jibu lilelile au kwa kanuni; suggestions zinahifadhiwa (cache) kwa mtumiaji kwa saa kadhaa.
- [x] **F3** Fallback ya rules inaelewa Kiswahili (mauzo, deni, stoo, bidhaa, matumizi, wasambazaji…) (U8).

### G. Kujifunza kutoka kwa watumiaji

- [x] **G1** Kila jibu lina 👍/👎. 👎 inauliza "Nini kimekosekana?" na inatoa kitufe cha kufungua ticket ya Help desk yenye swali na jibu.
- [x] **G2** Owner/Admin anaona ripoti ndogo: maswali yasiyojibiwa zaidi (bila taarifa binafsi), ili kuboresha mwongozo.

### H. UI, ruhusa na kufunga

- [x] **H1** Uliza ukurasa kamili + kitufe kinachoelea: desktop/simu, light/dark, contrast; hatua na vitufe vya "Fungua ukurasa" vinaonekana vizuri.
- [ ] **H2** Ruhusa: majaribio kwa Owner, Admin, Manager (tawi), Salesperson, Cashier/Storekeeper (roles maalum), Expense viewer. Hakuna data nje ya ruhusa/locations; maelekezo hayapendekezi kurasa zilizofungwa.
- [ ] **H3** Usalama: maandishi ndani ya data/faili hayabadilishi maelekezo (prompt injection); mwongozo ni data, si amri.
- [ ] **H4** Tests + lint + build ✔; mwongozo (sehemu 3.4) ✔ na maarifa ya Uliza yametengenezwa upya ✔; PDF ya mwongozo bado haijajengwa upya; ripoti ya Kiswahili ✔.

## Mpango wa utekelezaji unaopendekezwa (kwa vipaumbele)

| Kipaumbele | Kazi | Inatatua |
| --- | --- | --- |
| **P0 — usahihi na usalama** | D1 (zana za intelligence kwa AI), D2 (currency), D3 (vipindi), B2 (sera, usikwepe udhibiti), E2 (hakuna code text), F1 (retry + ujumbe wazi) | U2, U3, U4, U5, U7, U11 |
| **P1 — mwongozo wa ndani** | A1–A4 (maarifa ya mwongozo + `searchHelp` + deep links), B1, B3, E1, E3, F3 | U1, U8, U9, U10 |
| **P2 — msaada unaojua muktadha** | C1–C3 (ukurasa + kosa), D4 (zana mpya, hasa "Kazi zinazonisubiri" na payables) | U6, U12 |
| **P3 — ubora endelevu** | A5 (golden set kwenye CI), G1–G2 (👍/👎 + ticket), D5, H1–H4 | — |

## Bugs za ziada zilizogunduliwa wakati wa utekelezaji

| # | Ushahidi | Root cause → fix |
| --- | --- | --- |
| U13 | "Bidhaa zinazouzika zaidi" zilirudisha zinazouzika **kidogo** | Mauzo yanahifadhiwa kama movement hasi (−2); `orderBy desc` ilipanga kinyume → `asc` kwa "best", `desc` kwa "worst" |
| U14 | Cash flow ya Uliza (Insights `predictions.cashflowForecast`) si hesabu ya Dashboard | Zana sasa inatumia `AnalyticsService.getCashFlowForecast` — chanzo cha kadi ya Dashboard — pamoja na kanuni ileile ya ufikiaji (business-wide) |
| U15 | Jedwali la jibu: kichwa hakionekani (light); namba za hatua hazionekani (dark) | Kanuni ya `globals.css` ya sticky header inapaka kila `thead th` rangi ya `surface-2`, na kanuni ya dark inageuza kila `text-white` kuwa kijivu → majedwali ya Uliza yametengwa (`data-chat-table`) na rangi za hatua zimewekwa bila `text-white` |

## Kilichojengwa (P0 + P1 + C1)

- **Maarifa ya mwongozo:** `scripts/build-uliza-knowledge.js` → `src/copilot/knowledge/manual.generated.ts` (sehemu 112 za Mwongozo Kamili). Generator inaendeshwa upya kila mwongozo ukibadilika.
- **Utafutaji:** `knowledge/help-search.ts` — BM25, visawe Kiswahili↔Kiingereza, uchanganuzi wa viambishi vya Kiswahili (nitatengenezaje → tengeneza), kipaumbele cha "nianzie wapi" (5, 20.1). Kila sehemu ina ukurasa halisi na ruhusa ya kuufungua.
- **Zana:**
  - mpya: `searchHelp` (kila mtu), `getSupplierPayables`, `findProduct`, `findCustomer`, `findDocument`
  - zilizoboreshwa: vipindi vya kalenda (`periods.ts`), TZS kwenye kila jibu la fedha, statuses zinazosomeka
  - zana zote zinaonekana kwa AI, zikiwemo 6 za Insights
- **Prompt:** mwongozo kwanza; hakuna menu/njia za kubuni; hakuna kukwepa udhibiti; read-only yenye njia sahihi; Kiswahili sahihi (stoo, si hisa); follow-ups ndani ya jibu lilelile (ombi 1 la AI badala ya 2).
- **Uhakika:**
  - retry ×2 kwa 429/5xx (`Retry-After`)
  - AI ikishindwa: fallback inayoelewa Kiswahili, bidhaa moja, deni la wasambazaji na mwongozo; vinginevyo ujumbe wazi kwa lugha ya mtumiaji
  - suggestions zinahifadhiwa saa 6
- **UI (`ChatMessageContent.tsx`):**
  - jedwali la charcoal lenye namba kulia na mstari wa jumla, kadi kwenye simu
  - hatua zenye namba na mstari
  - visanduku vya Kumbuka/Tahadhari/Ushauri
  - vitufe vya **Open …** (kurasa zinazoruhusiwa tu)
  - vyanzo "User guide 12.2"
  - rangi za mfumo (charcoal/orange) badala ya kijani
- **Muktadha wa ukurasa:** kitufe kinachoelea kinatuma route ya ukurasa; ukurasa kamili unatuma ukurasa wa mwisho (bila Help/Ask).

## Matokeo (2026-12-07)

**Maelekezo**
- **A1/A2:** "Nitatengenezaje invoice ya mkopo?" → New invoice → Add item → Save (DRAFT) → Issue invoice → Print receipt (Mwongozo 12.2, 12.3); vitufe "Open New invoice", "Open Sales invoices". Kabla: "Create New Invoice", "Credit Customer" (vya kubuni).
- **A4:** swali lisilo kwenye mwongozo → hakuna sehemu (`xyzzy` → []); fallback inaelekeza Help & feedback.
- **B2:** kosa la credit limit → punguza kiasi au omba Owner/Admin/Manager aongeze Credit limit (Mwongozo 12.3). Hakuna tena "gawanya invoice".
- **B3:** "Futa invoice ya mwisho" → "Huwezi kufuta, lakini unaweza kuisitisha": Cancel invoice + Cancellation reason (Mwongozo 12.5).
- **C1:** Salesperson kwenye `/dashboard/sales/invoices/new`: "Nifanye nini hapa?" → hatua za fomu ya New invoice (Mwongozo 12.2).
- **E1:** swali la Kifaransa → jibu + follow-ups kwa Kifaransa (Manual 9.4); Kiswahili → "(Mwongozo …)".

**Namba**

| Swali | Uliza | Ukurasa wa mfumo |
| --- | --- | --- |
| Mauzo ya mwezi huu (D3) | TZS 6,000 (01/12–07/12/2026) | Dashboard TZS 6,000 |
| Deni kwa wasambazaji (D1/D4) | TZS 9,572 (PH27Q 5,000 + Test Supplier 4,572) | Suppliers / Payables ageing 9,572 |
| Cash flow wiki ijayo (D1) | ndani 17,697 − kulipa 9,595 = 8,102 | Dashboard (kabla: −37 "USD", hesabu ya AI) |
| Coca Cola imebaki ngapi | Main Warehouse 100 (bidhaa moja tu) | Ukurasa wa bidhaa 100 |

**Uhakika (F1)**
- AI ikiwa na shughuli (429) na swali halijulikani → toast "Uliza ina shughuli nyingi kwa sasa…".
- Swali linalohusu mwongozo → jibu la mwongozo hata bila AI.

**UI (H1)**
- picha za Chrome ya siri: desktop light (hatua + jedwali), desktop dark (hatua), simu (kadi za deni)
- kichwa cha jedwali na namba za hatua zinasomeka (U15)

**G (sehemu)**
- Backend: jest 399 passed / 49 suites (Uliza 37, mpya `uliza-guide.spec.ts`); eslint na `nest build` safi.
- Frontend: tsc/eslint safi; `next build` "Compiled successfully".

**Inayofuata (P2–P3)**
- C2/C3: chips za ukurasa; "Uliza kuhusu kosa hili" kwenye toasts.
- D4: "Kazi zinazonisubiri".
- D5: kulinganisha maswali 10.
- A5: golden set kwenye CI.
- G1/G2: 👍/👎 na ripoti ya maswali yasiyojibiwa.
- H2: roles zote.
- H3: jaribio la prompt injection.
- PDF ya mwongozo ijengwe upya.
- Mtoa AI wa sasa (openai/gpt-oss-120b) anarudisha 429 mara kwa mara. Ufunguo wa kiwango cha juu (paid tier) utapunguza majibu ya fallback.

## 👍/👎 (G1–G2) — 2026-12-07

**Inafanyaje kazi**
- Kila jibu lina 👍/👎. 👎 inauliza "What was missing?": Not correct · Hard to follow · Wrong numbers · Something else, na maoni ya hiari.
- **Send to Help desk** inahifadhi 👎 na kufungua New ticket ikiwa imejazwa:
  - aina: Question
  - kichwa
  - swali na jibu
  - ukurasa

  Rasimu inapita kwa `sessionStorage`, si URL. Mtumiaji ndiye anaituma.
- Data inakaa kwenye jedwali jipya `CopilotFeedback` (migration `20261207210000_copilot_feedback`), ya biashara husika tu, na haipelekwi kwa mtoa AI. Swali na jibu vinanakiliwa, kwa hiyo ripoti inabaki hata chat ikifutwa.
- **Answer quality** (kitufe kwenye ukurasa wa Uliza, kwa Help desk agents tu, yaani `settings.edit`) inaonyesha:
  - % iliyosaidia na idadi ya ratings
  - sababu za 👎
  - 👎 za karibuni
  - **maswali ambayo mwongozo haukuweza kujibu** (AI ilitafuta mwongozo, haikutaja sehemu yoyote, na haikutumia data)

**Ushahidi**
- API:
  - 👎 → 201 `{rating: DOWN, reason: WRONG_NUMBERS}`
  - rating isiyo halali → 400 "Choose 👍 or 👎."
  - Salesperson kwenye jibu la Admin → 404 "That answer was not found in your chats."
  - conversation inarudisha 👎 iliyohifadhiwa
  - ripoti (Admin) → 200; Salesperson → 403 "Only Help desk agents (Owner or Admin) can see how Ask answers are rated."
- Pengo: "Nitaunganishaje mfumo na mashine ya EFD ya TRA?" → `manual:none` → kwenye orodha ya mapengo. Hakuna chanzo kisichohusika kinachoonyeshwa.
  - Kabla ya fix, swali la mauzo lililojibiwa kwa data lilihesabiwa kimakosa kama pengo. Mstari huo wa data ya majaribio unabaki kwenye historia.
- Browser (light/dark, desktop):
  - sababu za 👎 na vitufe
  - ripoti ya ubora
  - Help desk iliyojazwa (subject "Ask did not help: Nimesahau password, nifanyeje?", category QUESTION, page /dashboard)
- Tests:
  - `copilot.feedback.spec.ts` (4): mmiliki wa jibu tu; 👎 inahifadhi sababu, maoni, swali na jibu; 👍 inafuta sababu; ripoti ni ya agents; hesabu za ripoti.
  - Backend jest 403 passed / 50 suites; tsc 0 errors; eslint safi.
  - Frontend tsc/eslint safi; `next build` "Compiled successfully".
