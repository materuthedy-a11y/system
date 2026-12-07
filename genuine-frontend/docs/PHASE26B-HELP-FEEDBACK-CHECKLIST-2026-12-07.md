# Phase 26B — Help & feedback (Help desk) — mzunguko wa 2026-12-07

**Hali:** mzunguko umekamilika — API + DB + browser; bugs 9 zimethibitishwa (pamoja na 1 ya hatari: seva kuzimika), zimerekebishwa kwenye chanzo na kupimwa tena. Imeandikwa baada ya kusoma `support.controller.ts` (endpoints 9), `support.service.ts`, DTO 5, schema (`FeedbackSubmission`, `FeedbackMessage`) na `app/dashboard/help-feedback/page.tsx` (~490 mistari). Namba 26 tayari inatumiwa na Roles (`PHASE26-ROLES-CHECKLIST-2026-12-07.md`), kwa hiyo hii ni **26B**.
**Mfumo ulivyo:** mtumiaji yeyote aliyeingia anafungua ticket; wanaojibu ("agents") ni wenye `settings.edit` (Owner/Admin). Ni help desk ya ndani ya biashara.
**QA users:** `ph26.sales` (Salesperson, mtumiaji wa kawaida), `ph26.cashier` (mtumiaji mwingine), `ph26.admin` (agent), Owner (agent).

## Kanuni

1. Tiki = ushahidi (API + DB + browser). 2. Bug inathibitishwa kwanza, kisha root cause, kisha kupima tena. 3. Makosa ni toasts; hakuna code text (IDs ghafi). 4. Desktop/simu, light/dark, rangi.

## A. Kufungua ticket

- [x] **A1** Category (Problem/Question/Idea), subject (≤120), message (≤5000), priority, page → 201; tupu/ndefu kupita kiasi → 400 ya kibinadamu.
- [x] **A2** "Affected page" ikiachwa wazi inaambatisha ukurasa halisi aliokuwa mtumiaji (si ukurasa wa Help desk wenyewe).
- [x] **A3** Namba ya ticket inasomeka na ni ya kudumu (si kipande cha ID ya ndani); inatafutika.

## B. Mazungumzo

- [x] **B1** Mtumiaji anaona tickets zake tu; wa pili hawezi kusoma/kuandika kwenye ticket ya mwingine (403/404).
- [x] **B2** Agent anaona tickets zote za biashara; biashara nyingine haionekani.
- [x] **B3** "Ujumbe wangu" unatambuliwa kwa mtumaji halisi (si kwa aina ADMIN/USER) — agent akifungua ticket yake, au agents wawili wakijibu.
- [x] **B4** Hali inabadilika kwa mantiki: agent akijibu → In progress; mtumiaji akijibu Waiting/Resolved → Open; ticket iliyo Closed haipokei majibu (anza mpya).

## C. Usimamizi (agents)

- [x] **C1** Status / priority / assignee: wasio agents → 403; assignee lazima awe agent hai.
- [x] **C2** Mabadiliko ya status/priority/assignee yanarekodiwa (audit) na mtumiaji anaona hali mpya.
- [x] **C3** Tickets za zamani hazipotei kwa sababu ya kikomo cha idadi (tickets zilizo wazi zinaonekana zote).

## D. Taarifa (notifications)

- [x] **D1** Ticket mpya → agents wanapata taarifa ndani ya mfumo.
- [x] **D2** Agent akijibu / akibadilisha status → aliyefungua anapata taarifa; mtumiaji akijibu → assignee (au agents) wanapata taarifa.

## E. UI ya browser

- [x] **E1** Mtumiaji: kufungua ticket, kujibu, vichujio, kunakili namba ya ticket; makosa ni toasts; hakuna IDs ghafi.
- [x] **E2** Agent: inbox, kubadilisha status/priority/assignee; desktop/simu, light/dark, rangi.

## F. Kufunga

- [x] **F1** Tests + lint + build.
- [x] **F2** Mwongozo wa mtumiaji (sehemu 3.6) unasasishwa; ripoti ya Kiswahili.

## Bugs (zilithibitishwa kwanza, kisha zikarekebishwa)

| # | Kabla ya fix (ushahidi) | Root cause → fix | Baada ya fix |
| --- | --- | --- | --- |
| H0 | **Seva nzima ilizimika** mtu akifungua Products (picha ya bidhaa): `RangeError` kisha `ERR_HTTP_HEADERS_SENT` → process ya Node ilikufa; kila mtu aliona "You're offline" | (1) `CostVisibilityInterceptor` (R3 ya Phase 26) ilipitia object ya Express `Response` iliyorudishwa na endpoint ya picha (`@Res`) — mzunguko usio na mwisho; (2) `AllExceptionsFilter` iliandika jibu la kosa baada ya headers kutumwa → kosa ndani ya filter → crash. Fix: interceptor inapitia data tupu tu (plain objects/arrays, kinga ya mzunguko) na haigusi jibu lililoandikwa; filter haiandiki tena `headersSent` ikiwa kweli | picha 200 × 3 (bytes 30,622 WebP), seva hai (health 200); tests 4 mpya (`all-exceptions.filter.spec`, interceptor) |
| H1 | Namba ya ticket = kipande cha ID ya ndani: "HD-QZQRFW2G9S" (code text); haikuhifadhiwa | → column `ticketNumber` `HD-YYYYMM-00001` (mwezi wa biashara, advisory lock), migration `20261207120000_feedback_ticket_number` imezipa namba tickets 5 za zamani; UI inaonyesha/kunakili/kutafuta namba hiyo | HD-202611-00001…00003, HD-202612-00001…00005; IDs ghafi kwenye UI 0 |
| H2 | "Affected page" ikiachwa wazi iliambatisha `/dashboard/help-feedback` (ukurasa wa Help desk wenyewe) | → layout inakumbuka ukurasa wa mwisho (`lib/navigation/lastPage.ts`); fomu inajazwa na ukurasa uliotoka (unaweza kuubadilisha); hakuna kujaza kimya | Products → Help desk → field = `/dashboard/products`; API: `pagePath=/dashboard/sales/invoices/new` |
| H3 | Ujumbe "wangu" ulitambuliwa kwa aina (ADMIN/USER): Admin akifungua ticket yake, ujumbe wake ulionekana kushoto kama wa mtu mwingine (screenshot); agents wawili wangeonana kama "mimi" | → server inarudisha `isMine` (kwa mtumaji halisi; `senderId` haitoki nje); agent kwenye ticket yake ni muulizaji (USER), si help desk | sales `[true,false]`, admin `[false,true]`; ticket ya admin: ujumbe wa kwanza `isMine=true`, upande wa kulia |
| H4 | Ticket **CLOSED** ilifunguliwa tena (OPEN) mtumiaji akijibu — "Closed" haikuwa na maana | → CLOSED haipokei majibu (409 "This ticket is closed. Open a new ticket if you still need help."); UI inaficha kisanduku na kuonyesha **New ticket** | 409, status inabaki CLOSED; UI inaonyesha maelezo |
| H5 | Hakuna taarifa: ticket mpya → agents 0; jibu/status → mtumiaji 0 | → in-app notifications (aina mpya `SUPPORT_TICKET_CREATED/UPDATED`): ticket mpya → agents; jibu la agent / status → aliyefungua; jibu la mtumiaji → assignee (au agents); kukabidhiwa → assignee. "Open related record" → `/dashboard/help-feedback?ticket=…` inafungua ticket; taarifa ikishindwa, ticket haiharibiki | admin: "New help desk ticket HD-202612-00005"; sales: "Reply on HD-202612-00003", "…is now Waiting for you" |
| H6 | Mabadiliko ya status/priority/assignee hayakurekodiwa (audit 0) | → audit `STATUS_CHANGE` / `UPDATE` / `ASSIGN` yenye before/after | OPEN → WAITING_ON_USER imerekodiwa |
| H7 | Inbox ilikata tickets 100 (za zamani zilizo wazi zingepotea) | → zote zilizo wazi + 100 za karibuni zilizokwisha | — |
| H8 | UI ya agent: select za Status/Priority/Assignee zilipangwa vibaya (chevron mbali kulia, jina limebanwa) — `sm:w-auto` ilizuia wrapper kubana | → lebo zinazoonekana (Status · Priority · Assigned to), safu 3 desktop, 2+1 simu, `aria-label` | screenshot desktop/simu |
| — | Ujumbe wa validation ulionyesha enums ("must be one of … BUG, QUESTION, IDEA") | → maneno ya kawaida: "Choose a ticket type: problem, question or idea", "Enter a subject" | 400 za kibinadamu |

Si bugs: mtumiaji mwingine kusoma/kuandika ticket ya mwenzake → 403 (sahihi); asiye agent kubadilisha status → 403 (sahihi).

## Matokeo (2026-12-07)

- **A1** subject tupu → "Enter a subject"; category mbaya → "Choose a ticket type…"; subject 121 → 400; halali → 201. **A2/A3** H2, H1.
- **B1** cashier → ticket ya sales: 403 (soma na andika). **B2** admin inbox ina ticket; biashara nyingine haionekani. **B3/B4** H3, H4: agent akijibu → IN_PROGRESS; mtumiaji akijibu WAITING → OPEN; CLOSED → 409.
- **C1** sales kubadilisha status → 403; kukabidhi asiye agent → 404 "Active help desk agent not found". **C2** H6. **C3** H7.
- **D1/D2** H5 (API + DB + kengele ya browser).
- **E1** Salesperson: kufungua ticket (Products → Help desk → field imejazwa), ticket tupu → toast, ticket halali → HD-202612-00005, ujumbe "You" kulia, ticket iliyofungwa → maelezo + New ticket. **E2** Admin: notification → link → ticket inafunguka; status Waiting for user kupitia UI → badge, DB, taarifa, audit.
- **Rangi (modes zote):** contrast ya kila maandishi (WCAG ≥ 4.5) — desktop dark 53/53, desktop light 53/53, simu dark 10/10, simu light 10/10; overflow ya simu 0.
- **F1** Backend jest 374 passed (support 12 mpya/zilizoandikwa upya, filter 2, interceptor 2), eslint safi, `nest build` safi. Frontend tsc/eslint safi, `next build` "Compiled successfully". **F2** Mwongozo sehemu 3.6 umesasishwa.
