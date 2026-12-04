# Phase 17 — Authentication (Login, Register, Session, Recovery, Security)

Checklist hii imeandikwa upya 2026-12-04 baada ya kusoma code yote ya auth: backend `src/auth/*` (controller, service, DTO, JWT strategy, `session-lifetime`), `common/guards/jwt-auth.guard.ts`, `notifications.enqueuePasswordResetEmail`, na frontend `middleware.ts`, `lib/api.ts`, `store/authStore.ts`, `app/{login,register,forgot-password,reset-password}`, `app/dashboard/security`, `app/dashboard/layout.tsx` na `components/auth/SessionTimeoutGuard.tsx`.

**Kanuni:** kila kitu kipimwe kwa kweli (API + DB + browser), bila mocks. Tiki `[x]` inawekwa tu kukiwa na ushahidi. Kosa likipatikana, linarekebishwa kwanza kabla ya kuendelea. Makosa yote yaonekane kwenye toast. Tokens, passwords na reset links haziandikwi kwenye checklist wala logs.

**Mazingira ya majaribio:** frontend `http://localhost:3001`, backend `http://localhost:3002`. Port 3000 ni project nyingine, haiguswi. Akaunti ni za majaribio `ph17.*`. Barua za reset zinapitia tenant B (local SMTP sink `127.0.0.1:1025`), si Gmail halisi ya Genuine. Session ya Owner kwenye pane haiguswi: majaribio ya UI yanafanywa kwenye tab yangu tofauti.

## A. Ramani ya flow (contract ya sasa)

- **Access token:** JWT ya muda mfupi (`JWT_ACCESS_EXPIRATION=15m`). Iko kwenye memory tu (si localStorage). Ina `sid` ya session.
- **Refresh token:** iko kwenye cookie ya HttpOnly pekee: `mizania-refresh` (dev) au `__Host-mizania-refresh` (prod), `SameSite=Lax`, `Path=/`.
  - Inazungushwa (rotation) kila refresh. Hash yake inahifadhiwa kwenye `UserSession.refreshTokenHash`.
  - Token iliyotumika ikitumiwa tena inakataliwa.
- **Session:** idle `SESSION_IDLE_TIMEOUT=30m` (`expiresAt`, inaguswa na API requests au refresh), na absolute `SESSION_ABSOLUTE_TIMEOUT=12h` (`absoluteExpiresAt`).
  - JWT guard inakagua session kwenye DB kila request (`validateSession`), kwa hiyo session iliyofutwa inakataliwa mara moja hata kama access token bado haijaisha.
- **Middleware:** inaangalia kuwepo kwa refresh cookie kwa navigation tu. Data inalindwa na backend guard.
- **Reload ya ukurasa:** hakuna access token → `POST /auth/refresh` (cookie) → `GET /auth/me`.
- **Logout:** inafuta session ya sasa tu na kuandika audit `LOGOUT`. Tabs nyingine za browser hiyo zinaarifiwa kupitia BroadcastChannel `mizania-auth`.
- **Kufuta sessions zote:** reset password na change password zinafuta sessions zote za user. Security page inaweza kufuta session moja moja (`DELETE /auth/sessions/:id`).
- **Throttles (kwa client/IP + kwa akaunti):** kila route ina kikomo cha IP; login/forgot/restore pia zina kikomo kwa email (login 10/dk 15, forgot 3/dk 15, restore 5/dk 15) kisichokwepeka kwa kughushi IP. `429` ina `Retry-After` na ujumbe "Try again in N minutes". `TRUST_PROXY` (default 1) inaeleza idadi ya proxies.
- **Hash za tokens:** refresh/reset tokens zinahifadhiwa kama `sha256:` ya token nzima (si bcrypt).
- **Sheria ya password (moja kwa wote):** herufi 8–128, kubwa + ndogo + namba + alama yoyote; au herufi 15+ (kubwa + ndogo + namba) bila alama. Login yenye password dhaifu ya zamani inaonya mtumiaji aibadilishe.
- **Throttles (za awali):**

  | Route | Kikomo |
  |---|---|
  | register | 5/saa |
  | login | 10/dakika |
  | refresh | 30/dakika |
  | restore | 5/dakika 15 |
  | forgot | 3/dakika 5 |
  | reset | 10/dakika |
  | Global | 300/dakika |

- **Restore workspace:** Owner wa business iliyofungwa ndani ya retention anaweza kuifungua tena kwa email na password.

## S. Mashaka yaliyoonekana kwenye code (yapimwe; yakithibitika yarekebishwe)

- [x] **S1** `FRONTEND_URL`/`CORS_ORIGIN` kwenye `.env` ni `http://localhost:3000`, kwa hiyo link ya reset email inaenda project nyingine. Iwe `http://localhost:3001`.
- [x] **S2** Login inasema "User account is deactivated" au "workspace has been closed" kabla ya kukagua password. Hii inafichua hali ya akaunti kwa mtu asiyejua password. Password ikaguliwe kwanza; email isiyokuwepo ipate muda sawa (dummy bcrypt).
- [x] **S3** Change password yenye current password isiyo sahihi inarudisha `401`. Interceptor inaichukulia kama session imeisha: inafanya refresh bure na inazuia toast. Inatakiwa `400` na ujumbe wazi.
- [x] **S4** `DELETE /auth/sessions/:id` ya session isiyopo inarudisha `401` (ileile refresh-loop). Inatakiwa `404`.
- [x] **S5** `/auth/restore-workspace` haipo kwenye orodha ya auth-entry ya interceptor. `401` yake inaanzisha refresh, kisha kufuta storage na kurudisha login.
- [x] **S6** Baada ya change password, store inatuma `session-ended`. Layout inapeleka `/login?reason=session-expired` ("Your session expired") badala ya ujumbe wa "password updated". `?reason=password-updated` haina notice yoyote.
- [x] **S7** Makosa ya Security page (change password, sessions) hayaendi kwenye toast. Muda wa session ("30 minutes", "12 hours") umeandikwa hardcoded badala ya kutoka kwenye session.
- [x] **S8** `/register` ukiwa tayari umeingia haikupeleki dashboard (login inafanya hivyo).
- [x] **S9** `?next=` ya login inakubali `/\evil.com`, ambayo browser huisoma kama `//evil.com` (open redirect).
- [x] **S10** Forgot password ya user aliyezimwa (inactive) bado inatuma link ya reset, ingawa hawezi kuingia.
- [x] **S11** Reset token ya user aliyefutwa inarudisha "User not found" badala ya ujumbe wa link batili.
- [x] **S12** Register DTO haitrim/hailimiti `firstName`/`lastName` (mfano `" a"` inapita MinLength 2), na email haina kikomo cha urefu.
- [x] **S13** Change password inakubali password mpya iliyo sawa na ya sasa.
- [x] **S14** Kazi ya mtumiaji kwenye UI (kubofya/kuandika) haiongezi idle ya server. Mtumiaji anayefanya kazi bila API call kwa dakika 30 anatolewa ghafla kwenye request inayofuata.

### Mashaka mapya yaliyopatikana wakati wa majaribio (yote yamerekebishwa)

- [x] **S15 (usalama, P0)** bcrypt inasoma byte 72 za kwanza tu. JWT zote za user mmoja zinashiriki byte hizo, kwa hiyo refresh token ya zamani iliyozungushwa ilikubaliwa tena (`200`), na reset link ya zamani ingefanya kazi hata baada ya kuomba mpya. **Fix:** `token-digest.ts` hutumia SHA-256 ya token nzima (timing-safe). Sessions za zamani zinakubaliwa hadi refresh inayofuata; reset links za zamani hazikubaliwi. Spec `token-digest.spec.ts`.
- [x] **S16 (usalama, P0)** Throttling ilikwepeka kwa `X-Forwarded-For` bandia: proxy ya Next inapitisha XFF ya mteja, na login 12/12 zilipita bila `429`. Pia, kwa deployment (web → URL ya umma ya API), watumiaji wote wangeonekana na IP moja ya server ya web. **Fix:** throttler ya pili kwa akaunti (`account-throttler.ts`); `TRUST_PROXY` ya `.env` (imeandikwa kwenye `DEPLOYMENT.md`); `AppThrottlerGuard` (`Retry-After` + ujumbe unaosomeka).
- [x] **S17** Logout ikiwa server haipatikani ilibaki na session na cookie halali. Backend iliporudi, `/login` ilimrudisha mtumiaji ndani bila password (imethibitishwa). **Fix:** `mizania.pendingSignOut`; load inayofuata inafanya refresh → logout kabla ya kurejesha kitu chochote.
- [x] **S18** Sheria ya password ilikubali alama 7 tu (`@$!%*?&`), kwa hiyo password za Chrome (`Kx9#mP2qR`, `Ab3-cd9_Ef7.gh`, `Wq7nR4tXk9LmP2s`) zilikataliwa. **Fix:** sheria moja (`common/validators/password-policy.ts` + `lib/passwordPolicy.ts`) kwa register, reset, change password na uundaji/reset wa users wa timu.
- [x] **S19** Password dhaifu za zamani (mf. `admin123`) bado zinaingia bila onyo. **Fix:** login inarudisha `passwordChangeRecommended`, na UI inaonyesha onyo la sekunde 15 kumwelekeza Password & security.
- [x] **S20** Saa ya idle ya UI inaweza kuzidi muda wa server (shughuli baada ya keep-alive haifiki server), kwa hiyo dialog ingesema "dakika 2 zimebaki" wakati server imeshaisha. **Fix:** countdown haizidi `idleExpiresAt` ya server.
- [x] **S21** Restore workspace ilirudisha `201` (si `200`) na ilikuwa ya haraka zaidi kwa email isiyokuwepo. **Fix:** `@HttpCode(200)` + dummy bcrypt. Forgot password haisubiri tena kutuma barua (muda wa jibu hautofautishi akaunti zilizopo).
- [x] **S22** Login/forgot API zilikataa email yenye nafasi pembeni (`400 email must be an email`), na ujumbe haukusomeka. **Fix:** trim + ujumbe "Enter a valid email address". Cookie ya refresh isiyo JWT sasa inarudisha `401` na kufutwa (ilikuwa `400`). Ujumbe wa `5xx` usio na maelezo sasa ni "The server is not responding right now…".

## 1. Login

- [x] Ukurasa `/login` una email, password, show/hide, "Forgot password?", "Create an account" na "Closed workspace? Reopen it".
- [x] Email/password tupu au email isiyo sahihi zinakataliwa upande wa UI. Hakuna request inayotumwa, na kosa linaonekana kwenye toast pamoja na inline `role=alert`.
- [x] Credentials sahihi: `200`, `accessToken` iko kwenye body, cookie ya HttpOnly `mizania-refresh` imewekwa, na `UserSession` moja imeundwa. Audit `LOGIN` na `lastLogin` vinasasishwa. UI inaenda dashboard.
- [x] Response ya login haina refresh token, password hash wala reset hash.
- [x] Password isiyo sahihi: `401 Invalid credentials`, toast, audit `LOGIN_FAILED`, na hakuna session.
- [x] Email isiyokuwepo inapata ujumbe na status sawa na password isiyo sahihi (hakuna enumeration).
- [x] Email casing/whitespace tofauti (`  PH17.Owner@...  `) inaingia kwenye akaunti ileile.
- [x] User aliyezimwa (inactive) au business iliyofungwa: kwa password sahihi anapata ujumbe husika; kwa password isiyo sahihi anapata "Invalid credentials" tu (S2).
- [x] `?next=/dashboard/sales` inarudisha pale baada ya login. `?next=//evil.com`, `?next=/\evil.com` na `?next=https://evil.com` zinaenda `/dashboard` (S9).
- [x] `?reason=session-expired` inaonyesha toast ya warning mara moja tu.
- [x] Double submit (Enter mara mbili) inatuma request moja tu. Button imezimwa na overlay inaonekana.

## 2. Registration

- [x] `/register` ina first/last name, email, business name, business type, password, confirm, indicators za sheria za password na show/hide.
- [x] Validation ya UI (bila request) inakataa:
  - majina < herufi 2;
  - email batili;
  - business name tupu;
  - business type tupu;
  - password dhaifu au > 128;
  - confirmation isiyolingana.

  Kila kosa linaonekana kwenye toast.
- [x] Validation ya backend (API moja kwa moja): password dhaifu, businessType isiyo kwenye orodha, majina ya nafasi tupu (S12) na email ndefu kupita kiasi vinarudisha `400` yenye ujumbe unaosomeka.
- [x] Register halali inaunda pamoja (transaction moja):
  - business (TZS, VAT 18%, FIFO);
  - user;
  - permissions;
  - roles 4 za system;
  - Owner assignment;
  - session moja;
  - cookie.

  UI inaenda dashboard bila login ya pili, na `businessType` iliyotumwa inahifadhiwa.
- [x] Majina na business name vinahifadhiwa vikiwa vimetrimiwa; email ni lowercase.
- [x] Akaunti mpya inaweza `refresh` na `/auth/me` mara moja (session ya server iliundwa wakati wa register).
- [x] Email iliyopo (hata casing tofauti) inarudisha `409`, na hakuna business/user ya ziada.
- [x] Registrations mbili sambamba zenye email ileile: moja inapata `201`, nyingine `409`. Hakuna business yatima (orphan).
- [x] Ukiwa umeingia, `/register` inakupeleka dashboard (S8).

## 3. Session restore na routes zilizolindwa

- [x] Reload ya dashboard yenye session halali: loading → `refresh` → `/auth/me` → inabaki dashboard. Hakuna access token kwenye localStorage.
- [x] `/dashboard/security` inafunguka moja kwa moja ukiwa na session.
- [x] Bila refresh cookie, `/dashboard` na `/dashboard/security` zinaenda `/login` (na `?next=` kwa route isiyo dashboard).
- [x] Cookie bandia `mizania-refresh=xyz`: middleware inapitisha, lakini refresh inakataliwa, cookie inafutwa na UI inarudi login. Hakuna data inayovuja.
- [x] Bearer token batili, iliyoisha muda, au iliyosainiwa kwa secret nyingine inarudisha `401` kwenye endpoint zilizolindwa, na mutation haitokei.
- [x] Access token halali ambayo session yake imefutwa kwenye DB inakataliwa mara moja (`Session expired`).
- [x] Public routes `/login`, `/register`, `/forgot-password` na `/reset-password` zinafunguka bila session. `/` inaelekeza kulingana na cookie.
- [x] Ukiwa na session, `/login` inaenda dashboard; forgot/reset bado zinafunguka.
- [x] Backend ikiwa chini wakati wa reload, UI haifuti session kimyakimya. Inajaribu tena, na backend ikirudi inaendelea.

## 4. Refresh na rotation

- [x] Refresh inarudisha access token mpya na metadata ya session tu. Cookie mpya inawekwa (rotation) na `refreshTokenHash` kwenye DB inabadilika.
- [x] Refresh token ya zamani (iliyokwisha zungushwa) ikitumiwa tena inapata `401`, na cookie inafutwa.
- [x] Refresh bila cookie inapata `401`. Cookie iliyoharibika inapata `400`/`401` (si `500`).
- [x] Refresh ya session iliyoisha idle au absolute inapata `401`.
- [x] User aliyezimwa akijaribu refresh anakataliwa.
- [x] Access token ikiisha muda, request iliyolindwa inafanya refresh moja kisha inarudiwa mara moja tu. Requests nyingi sambamba zinatumia refresh moja.
- [x] Sessions mbili za user mmoja (vifaa viwili) zinafanya refresh kila moja bila kuathiri nyingine.
- [x] `401` ya login/register/forgot/reset/restore haijaribu refresh (S5).

## 5. Idle na absolute timeout

- [x] Session ikikaribia mwisho (dakika 2), dialog ya onyo inaonekana. "Continue session" inafanya refresh na kuongeza `expiresAt`.
- [x] Muda ukiisha bila kitendo, UI inatoka na kwenda `/login?reason=session-expired`, na session ya server inafutwa.
- [x] Absolute expiry: refresh haiwezi kupita `absoluteExpiresAt`, na dialog inasema lazima uingie tena.
- [x] Kazi ya mtumiaji (bila API call) inafanya session ya server ibaki hai (S14).

## 6. Forgot password na barua ya reset

- [x] `/forgot-password`: email ya akaunti iliyopo inapata `200` na ujumbe wa jumla. Response haina token.
- [x] Notification `PASSWORD_RESET` inaundwa (`PENDING` → `SENT`) na recipient sahihi, na barua inafika kwenye sink.
- [x] Link ya barua ni `http://localhost:3001/reset-password?token=…` (S1). Barua inasema link inaisha baada ya saa moja na inatumika mara moja, na haina password.
- [x] Email isiyosajiliwa inapata response ileile, bila notification wala token.
- [x] Email yenye casing tofauti inapata akaunti ileile.
- [x] API za notifications (`GET /notifications`, `GET /notifications/:id`) hazionyeshi body/link ya reset (`[redacted]`).
- [x] User aliyezimwa hapati link (S10), na response ni ileile ya jumla.
- [x] Reset ikiombwa mara mbili, token ya kwanza inakataliwa na ya pili inafanya kazi.
- [x] SMTP ikikataa barua, response ya API haibadiliki, notification inarekodi failure/retry, na hakuna token kwenye logs.
- [x] Throttle: ombi la 4 ndani ya dakika 5 linapata `429`, na UI inaonyesha "Too many attempts…" kwenye toast.

## 7. Reset password

- [x] `/reset-password` bila token: submit inakataliwa, toast inaonekana, na kuna link ya "Request a new link".
- [x] Password dhaifu, > 128, au confirmation isiyolingana inakataliwa kabla ya API (toast).
- [x] Tokens zifuatazo zinakataliwa kwa ujumbe mmoja wa "link invalid":
  - iliyoharibika;
  - iliyosainiwa kwa secret nyingine;
  - ya aina nyingine (refresh/access);
  - iliyotumika tayari;
  - iliyoisha muda;
  - ya user aliyefutwa (S11).
- [x] Token halali inafanya reset. Ukurasa wa success unaonekana, audit `PASSWORD_RESET` inaandikwa, na sessions zote za user zinafutwa.
- [x] Query string ya token inaondolewa kwenye address bar baada ya kusomwa.
- [x] Password ya zamani inashindwa kuingia; password mpya inafanya kazi.
- [x] Requests mbili sambamba kwa token moja: moja inafanikiwa, nyingine inapata `401`.

## 8. Change password na vifaa (Security page)

- [x] `/dashboard/security`: fields za current/new/confirm zipo, pamoja na maelezo kwamba sessions zote zitatoka na orodha ya Active devices.
- [x] Current password isiyo sahihi: `400` (si `401`, S3). Toast inaonekana, password haibadiliki na sessions zinabaki.
- [x] Password mpya dhaifu au confirmation isiyolingana: UI inakataa (toast).
- [x] Password mpya iliyo sawa na ya sasa inakataliwa (S13).
- [x] Password mpya halali: password inabadilika, sessions zote zinafutwa (transaction moja) na audit `PASSWORD_CHANGE` inaandikwa. UI inaenda login na ujumbe wa "password updated", si "session expired" (S6).
- [x] Password ya zamani inashindwa; mpya inafanya kazi.
- [x] Active devices zinaonyesha sessions hai pamoja na "This device". Sign out ya kifaa kingine inafuta session hiyo, na token yake inakataliwa mara moja.
- [x] Kufuta session isiyopo kunapata `404` na toast (S4). Huwezi kufuta session ya user mwingine.
- [x] Muda wa idle/absolute unaoonyeshwa unatoka kwenye session halisi (S7).

## 9. Logout na tabs nyingi

- [x] Logout inafuta session ya sasa tu, inaandika audit `LOGOUT`, inafuta cookie na memory/localStorage ya user, na UI inaenda `/login`.
- [x] Access token ya zamani baada ya logout inakataliwa mara moja.
- [x] Logout API ikishindwa (network), local sign-out bado inakamilika.
- [x] Baada ya logout, reload au back button haurudishi dashboard.
- [x] Tab nyingine ya browser ileile inatoka pia (BroadcastChannel). Kifaa/session nyingine ya user haiguswi.

## 10. Restore workspace

- [x] Owner wa business iliyofungwa (ndani ya retention), kwa email na password sahihi, anaweza kuirejesha. Business inakuwa active, audit inaandikwa, na login inafanya kazi.
- [x] Password isiyo sahihi, user asiye Owner, business isiyofungwa, au retention iliyopita: wote wanapata ujumbe mmoja wa jumla `401`, unaoonekana kwenye toast. Storage ya auth haifutwi (S5).

## 11. Isolation, ruhusa na usalama wa data

- [x] Users wa businesses mbili: `/auth/me` ina jina, businessId, roles na permissions sahihi za kila mmoja.
- [x] User wa A hawezi kupata data ya B kwa token yake (mfano `GET /products/:idB` inarudisha `404`).
- [x] Permissions zinatoka backend; kubadilisha localStorage `genuine.user` hakutoi ruhusa ya ziada kwenye API.
- [x] Hakuna response (login, me, refresh, forgot, reset, change, sessions) yenye `passwordHash`, `refreshTokenHash`, `passwordResetTokenHash` au secrets.
- [x] Throttle ya login: ombi la 11 ndani ya dakika moja linapata `429` pamoja na `Retry-After`, na UI inaonyesha toast. Kikomo kinarudi baada ya muda.

## 12. UI, makosa na ubora

- [x] Makosa yote ya `400`/`401`/`409`/`429`/network kwenye kurasa za auth yanaonekana kwenye toast kwa ujumbe unaosomeka, bila stack trace.
- [x] Hakuna maandishi ya code yanayovuja kwenye skrini (template literals, `undefined`, `NaN`, `[object Object]`).
- [x] Keyboard: tab order, Enter submit, toggle ya password, na focus inaonekana.
- [x] Labels zipo kwenye fields zote, na errors zina `role=alert`.
- [x] Responsive: 375px na desktop, bila horizontal scroll.
- [x] Password haziandikwi kwenye console wala hazibaki kwenye form baada ya success.

## 13. Build na mwisho

- [x] Backend: unit tests za auth zinapita (zikiwemo mpya za marekebisho), pamoja na jest nzima, `tsc` na ESLint.
- [x] Frontend: `tsc --noEmit`, ESLint na production build vinapita.
- [x] `.env` na secrets haviko kwenye Git (`.env` iko kwenye `.gitignore`).
- [x] Data ya majaribio (`ph17.*`, businesses za majaribio, notifications, sessions) imesafishwa. Owner session na configs za Genuine hazijaguswa.

## Matokeo (2026-12-04)

Majaribio yote yalifanywa kwa kweli: API (`3002` moja kwa moja na kupitia proxy ya `3001`), DB (Prisma), na browser kwenye `http://127.0.0.1:3001` (host tofauti ili session ya Owner kwenye `localhost` isiguswe). Barua zote za reset zilipita SMTP sink ya ndani (tenant B). Hakuna barua halisi iliyotumwa.

| Sehemu | Ushahidi muhimu | Hali |
|---|---|---|
| S1 | Link ya barua: origin `http://localhost:3001`, path `/reset-password` | GREEN (`.env` FRONTEND_URL/CORS_ORIGIN = 3001) |
| S2 | Inactive + password mbaya → `401 Invalid credentials`; + password sahihi → `401 User account is deactivated`; muda: email isiyokuwepo 82ms vs password mbaya 151ms (ilikuwa 9 vs 100) | GREEN |
| S3/S13 | Current mbaya → `400 Current password is incorrect`, session `200` bado hai; password ileile → `400`; UI: toast, hakuna refresh | GREEN |
| S4 | Session isiyopo / ya user mwingine → `404`; ya user mwingine haiguswi (`200`) | GREEN |
| S6 | Baada ya change: `/login?reason=password-updated`, toast "Password updated…", localStorage tupu | GREEN |
| S7 | Security page: "3 minutes of inactivity" (config ya majaribio) / muda wa absolute halisi; makosa yote kwenye toast | GREEN |
| S8 | `/register` na `/login` ukiwa ndani → dashboard | GREEN |
| S9 | `?next=/\example.org` → dashboard ya ndani | GREEN |
| S10/S11 | Inactive → hakuna notification wala barua; token ya user aliyefutwa → `401 link invalid` | GREEN |
| S12 | `' a'`/`'   '` → `400 First/Last name must be at least 2 characters`; jina > 60 → `400` | GREEN |
| S14 | Shughuli kila sekunde 10 → `expiresAt` ya server ilisogezwa (refresh ya keep-alive ~90s, nusu ya idle 3m) | GREEN |
| S15 | Refresh token ya zamani: `200` → sasa `401` + cookie inafutwa; link ya reset ya kwanza baada ya ya pili → `401`; tokens mbili zinashiriki byte 72 (zimethibitishwa) | GREEN |
| S16 | Login 12 kupitia proxy kwa XFF tofauti: `401×10, 429, 429`; forgot: `200×3, 429`; `Retry-After: 900`, "Try again in 15 minutes." | GREEN |
| S17 | Kabla: `/login` → dashboard bila password. Baada: `pendingSignOut=1` → backend iliporudi `refresh 200 → logout 200` → inabaki `/login` | GREEN |
| S18 | `Wq7nR4tXk9LmP2s`, `Ab3-cd9_Ef7.gh`, `Kx9#mP2qR` → `201`; `Wq7nR4tXk9LmP2`, `admin123` → `400`; viashiria vya UI vyote kijani; spec 11/11 | GREEN |
| S19 | Login `weakpass1` → `passwordChangeRecommended: true` + toast "Your password is weak…"; password imara → `false` | GREEN |
| S20 | Dialog "Your session is about to end" ilionekana; Continue → `refresh 200`; countdown sasa inafungwa kwa `idleExpiresAt` | GREEN |
| 1 Login | Validation ya UI (toast + `role=alert`); `200` + cookie `HttpOnly; SameSite=Lax`; body haina refresh/hash; audit LOGIN/LOGIN_FAILED + lastLogin; casing/nafasi → `200` | GREEN |
| 2 Register | DB: business (Wholesale, TZS, 18%, FIFO), Owner, roles 4 (53/52/40/9 perms), session 1; refresh + me `200`; dup `409`; race 3 → `201,409,409`, user 1, business 1; UI register → dashboard | GREEN |
| 3 Routes | Reload → refresh + me `200`; bila cookie → `/login?next=…`; cookie bandia → inafutwa → login; bearer bandia/garbage/bila → `401`; mutation `401`; session iliyofutwa → `401` mara moja; backend chini → "Verifying…" kisha inaendelea | GREEN |
| 4 Refresh | Rotation (cookie + hash ya DB vinabadilika); reuse `401`; bila cookie/garbage/forged `401`; idle iliyoisha `401`; inactive `401`; session nyingine haiathiriki | GREEN |
| 6 Forgot | `200` ya jumla; notification `PENDING → SENT`; barua: To sahihi, saa 1, mara moja, haina password; API ya notifications `[redacted]`; unknown/inactive: notification 0, barua 0; SMTP chini → `FAILED` + `nextRetryAt`, logs hazina token, backend log haina `eyJ` | GREEN |
| 7 Reset | Bila token → toast + link; dhaifu/zisizolingana → toast; garbage/secret nyingine/refresh/access/iliyoisha/iliyotumika → `401`; sambamba → `200,401`; sessions 0, audit PASSWORD_RESET; password ya zamani `401`, mpya `200`; URL inasafishwa, `no-referrer` | GREEN |
| 8 Security | Change: sessions 0, audit PASSWORD_CHANGE, kifaa kingine `401`; UI sign out device → `DELETE 200` + toast, orodha 3 → 2 | GREEN |
| 9 Logout | Session ya sasa imefutwa + audit LOGOUT; access/refresh ya zamani `401`; session nyingine `200`; tab ya pili imetoka (BroadcastChannel); API chini → local sign-out inakamilika | GREEN |
| 10 Restore | Password mbaya/si Owner/business wazi/haipo/retention imepita → `401` moja; sahihi → `200`, business active + audit, login `200` | GREEN |
| 11 Isolation | `/auth/me` sahihi (tenant B, Salesperson, perms 9); bidhaa ya Genuine kwa token ya B → `404`; hakuna hash/secret kwenye responses | GREEN |
| 12 UI | 375px: login/register/forgot/security bila horizontal scroll; fields zote zina labels; show/hide `password→text`; hakuna maandishi ya code yanayovuja | GREEN |
| 13 Build | Backend: jest 297 passed (16 skipped), tsc + eslint safi. Frontend: tsc + eslint safi, `next build` imepita (routes zote za auth). `.env` iko kwenye `.gitignore` | GREEN |

**Usafi:** biashara 8 za PH17 na users 11 wa `ph17.*` (pamoja na roles, permissions, audit na notifications) zimefutwa. Tenant B (user 1, email config ipo) na Genuine (users 57) hazijaguswa. `SESSION_IDLE_TIMEOUT` imerudishwa `30m`. SMTP sink imezimwa.

**Ya kufahamu (si kosa la code):**
- Production iweke `TRUST_PROXY=2` ikiwa web inaita API kupitia URL ya umma (angalia `DEPLOYMENT.md`).
- Owner wa Genuine anatumia password dhaifu ya zamani. Sasa ataonyeshwa onyo kila anapoingia hadi aibadilishe kwenye Password & security.
- Kwenye dev, proxy ya Next bado inapitisha XFF ya mteja, kwa hiyo audit IP inaweza kughushiwa ndani ya dev. Kikomo kwa akaunti ndicho kinga isiyotegemea IP.
