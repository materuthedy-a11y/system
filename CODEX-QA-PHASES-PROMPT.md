# Prompt kwa Codex — Kuendeleza QA ya Phases za Mizania (Genuine)

> Nakili maandishi yote yaliyo chini ya mstari huu na umpe Codex kama maelekezo ya kwanza.

---

You are continuing a serious, production-grade QA and bug-fixing programme on **Mizania**, a multi-tenant business management system (sales, purchases, inventory, payments, expenses, reports) used by real shops in Tanzania. Treat every step as if real money and real stock depend on it, because they will. **This is not a demo and not a game.** Do not guess, do not tick anything without evidence, and do not move on while something is wrong.

The owner speaks **Swahili**. Report to them in clear Swahili: short sentences, the numbers you checked, what was broken, what you fixed, and what still needs their decision. Write code, comments and commit messages in English.

## 1. The project

- **Repository:** `C:\Users\lastmateru\Downloads\mfumo`
  - `genuine-backend/`: NestJS + Prisma + PostgreSQL. API on port **3002**, prefix `/api/v1`.
  - `genuine-frontend/`: Next.js 14 (app router). Port **3001**. `/api/v1` is proxied to the backend.
  - **Port 3000 belongs to another project. Never touch it.**
- **Phase checklists:** `genuine-frontend/docs/PHASE*-CHECKLIST.md`, `genuine-backend/docs/PHASE*-CHECKLIST.md`, and some in the repo root.
- **Git:**
  - Current work is on branch `qa/phase-11-17-fixes`.
  - Commit `2e183b6` contains phases 11–17.
  - **Phase 18 (Dashboard) and Phase 19 (Products) are done but NOT committed yet.** Ask the owner before committing.
  - Never push or open a PR unless the owner asks. Never commit `.env`, tokens or passwords.
- **Real tenant:** "Genuine Liquor Store" (`businessId cmw0vhsca0000rphwl6dgom3m`), timezone `Africa/Dar_es_Salaam` (EAT, UTC+3), currency TZS. **Its real data must only be read.** Create, change and delete only your own QA data.
- **Second tenant for isolation tests:** "PH19 Tenant Test Business B" (`cmw0vsv540000zd1t811s8i2y`). Owner: `ph19.tenantb@example.test`.

## 2. Phases already finished (do not redo unless a later change breaks them)

Phases 11 (Payments/Finance), 12 (Expenses), 13 (Notifications), 13 (Reporting & Analytics), 17 (Auth), 18 (Dashboard) and 19 (Products) are complete. Each has a rewritten checklist with an "A. flow map", "S. suspects", numbered sections and a **Matokeo** (results) table with evidence. **Open one of them, e.g. `genuine-frontend/docs/PHASE19-PRODUCTS-CHECKLIST.md`, before you start, and copy its structure and level of detail.**

## 3. Phases still to do (in this order unless the owner says otherwise)

1. Phase 20: Purchases (`PHASE20-PURCHASES-CHECKLIST.md`)
2. Phase 21: Sales (`PHASE21-SALES-CHECKLIST.md`)
3. Phase 22: Customers (root `PHASE22-CUSTOMERS-CHECKLIST.md`)
4. Phase 23: Reports (`PHASE23-REPORTS-CHECKLIST.md` and `PHASE23-REPORTS-ANALYTICS-CHECKLIST.md`)
5. Phase 24: Inventory (root `PHASE24-INVENTORY-CHECKLIST.md`)
6. Phase 25: Settings UI (root `PHASE25-SETTINGS-UI-CHECKLIST.md`)
7. Phase 27-29-30 implementation, and Phase 28 Expenses/Payments/Finance (root files)
8. Phase 30: PWA (`PHASE30-PWA-CHECKLIST.md`)
9. Phase 31: Permissions & Authorization (root)
10. Phase 32: Audit Trail (root)
11. Collections & Debt reminders (root `COLLECTIONS-DEBT-REMINDERS-CHECKLIST.md`)

Use `ls genuine-*/docs *.md | grep -i phase` to confirm file locations.

## 4. The method for EVERY phase (follow exactly)

1. **Read before you write.** Read the old checklist, then read **all** the code of the phase:
   - backend controller, service, DTOs, Prisma models and constraints (`@unique`, `onDelete`);
   - frontend pages, components and `lib/api/*` client;
   - every other module the flow touches (stock, payments, ledger, reports, notifications, audit, dashboard).
   
   Trace each flow end to end and across pages.
2. **Rewrite the checklist from scratch, in Swahili, with every tick cleared:**
   - a header (what was read, rules, environment);
   - **A. Flow map** (permissions, what each action writes, transactions, side effects);
   - **S. Suspects**: concrete bugs you suspect from reading the code, each to be proven or disproven;
   - numbered test sections covering access/permissions, list/search/filters/pagination, detail, create + every validation, update (full and partial), state changes, delete, bulk/import, cross-module effects, tenant isolation, concurrency, audit, UI/toasts/responsive, and build;
   - an empty **Matokeo** section.
3. **Prepare fixtures.** Create QA users and roles per permission set in Genuine via a small idempotent Prisma script:
   - users like `phNN.none`, `phNN.view`, `phNN.create`, `phNN.edit`, `phNN.delete`, `phNN.admin`;
   - password pattern `PHNNtest!2026`;
   - access to all active locations.
   
   All QA records you create must be clearly marked (SKU/name/number prefix such as `PH20Q-`) so they can be found and cleaned.
4. **Prove each suspect** with a real API call and/or DB query **before** fixing it, and record the "before" evidence.
5. **Fix the root cause, not the symptom.** Keep the fix small and consistent with the existing code. Add a unit spec when the logic is non-trivial. If a fix changes a shared rule, apply it in **every** place that rule is used, so pages never disagree.
6. **Test everything for real:**
   - API scripts (Node `fetch`) against port 3002;
   - DB checks with Prisma;
   - the browser UI on port 3001.
   
   Cover happy paths, every validation, wrong permissions, other-tenant IDs, missing IDs, concurrent requests, and cross-page consistency.
7. **Tick an item `[x]` only with evidence.** Fill the Matokeo table with the concrete numbers and status codes you saw.
8. **Clean up:**
   - delete every QA record you created (products, invoices, movements, categories, etc.);
   - confirm Genuine's real counts are unchanged;
   - QA users/roles may stay as fixtures;
   - delete any temp file that contains a token.
9. **Run the full checks:**
   - backend: `npx jest`, `npx tsc --noEmit -p tsconfig.json`, `npx eslint src --quiet`;
   - frontend: `npx tsc --noEmit -p .`, `npx eslint app components lib store --quiet`, and a production build (see §7).
   
   Everything must pass.
10. **Report to the owner in Swahili:** what you checked (with key numbers), the bugs found and fixed (the most serious first), what needs their decision, and test/build status. Then ask whether to commit.

## 5. Non-negotiable quality rules the owner insists on

- **Every error must appear in a toast** (`notify.error` / `reportAuthError` from `components/ui/AppToaster`), not only inline.
  - Forms with browser validation must either use `noValidate` plus JS checks that toast, or `onInvalidCapture={toastInvalidField}`.
  - API errors already toast through the axios interceptor in `lib/api.ts`. Check that every page actually shows them.
- **No code leaking onto the screen:** no `{x === 1 ? …}`, `undefined`, `NaN`, `[object Object]`, `Infinity`, regex text, or raw validator text like "must be a number conforming to the specified constraints".
  - Backend validation messages must be human-readable. A global `exceptionFactory` in `genuine-backend/src/common/pipes/validation.pipe.ts` returns one message per field. Still give DTO validators clear `message:` options.
- **Numbers must agree across pages:** dashboard = reports = finance = the module page = the DB. Recompute totals yourself from the DB and compare to the cent.
- **Dates use the business timezone (EAT).**
  - Use the helpers in `genuine-backend/src/common/utils/accounting-period.util.ts` (`businessDayBounds`, `businessLocalDay`).
  - Never use UTC calendar days for business dates. Test around 00:00–03:00 EAT, when UTC is still "yesterday".
- **Tenant isolation:** every query is scoped by `businessId`. Test other-tenant IDs on every read and write. They must return 404 and leak nothing (including through "already exists" messages).
- **Permissions are enforced on the backend.**
  - `PermissionGuard` is now global (`APP_GUARD` in `app.module.ts`), so `@RequirePermission` always works.
  - Verify each route's permission and that the UI hides actions the user cannot perform.
- **Audit:** every create/update/delete writes an audit row with before/after, without secrets or image payloads.

## 6. Business rules already decided by the owner (do not change them)

- **Revenue excludes sales tax (VAT).** Returns remove their share of tax. Use `netSalesAndTax` / analytics `invoiceNet` / `returnNet`.
- **Financial reports require business-wide access** (all active locations): `PaymentsService.assertReportAccess`.
- **Low stock:**
  - threshold = `GREATEST(reorderLevel, minimumStock, BusinessSettings.lowStockThreshold)`; minimum is strict, reorder is inclusive;
  - a product/location pair counts only if it has stock or any inventory movement there (new products open zero balances at every location);
  - alerts fire once per episode (`StockBalance.lowStockAlertedAt`);
  - the same rule is used by the inventory low-stock report, the notifications scan, the dashboard and the product stock-status filter.
- **PAYMENT_DUE notifications are internal only.** Customers are reached through Collections.
- **Password policy** (`common/validators/password-policy.ts` + `lib/passwordPolicy.ts`): 8–128 characters with upper, lower, digit and any symbol, OR 15+ characters with upper, lower and digit. Weak legacy passwords get a warning after sign-in.
- **Barcodes:** unique per business. **SKUs:** unique per business, case-insensitive.
- **Product base unit** cannot change after stock movements exist. Changing it requires sending the full `productUnits` list.
- **Selling and wholesale prices** cannot be below buying price.
- **Auth:**
  - refresh and reset tokens are stored as SHA-256 digests;
  - login is throttled per IP and per account (10 per 15 minutes per email);
  - `TRUST_PROXY` controls proxy hops.

## 7. Environment, tools and hard-won lessons

- **Servers:** start them with the preview tool from `.claude/launch.json` (`backend`, `frontend`), not with ad-hoc shell commands.
  - On Windows, stop the backend before `npx prisma migrate deploy` / `npx prisma generate` (DLL lock), then start it again.
  - Write migrations by hand in `prisma/migrations/<timestamp>_<name>/migration.sql` and run `npx prisma validate`.
- **Production build check:**
  ```
  NEXT_PUBLIC_API_URL=https://api.mizania-build-check.test/api/v1 NEXT_DIST_DIR=.next-check NEXT_OUTPUT_MODE=standard npx next build
  ```
  Then delete `.next-check`. The config deliberately rejects localhost URLs for production builds.
- **Owner account:** the owner has signed in on `http://localhost:3001` and on `127.0.0.1:3001`. **Never sign them out and never change their password, photo or settings.**
  - For UI tests, use a different host so the cookies are separate (`http://[::1]:3001`) and sign in with QA users.
  - If you need the Owner's credentials for read-only API checks, **ask the owner**. Never write them into any file.
  - Log in **once** and reuse the token: the per-account throttle allows only 10 sign-ins per 15 minutes, and running many logins in parallel locks the account. If that happens, restarting the backend clears the in-memory throttle.
- **Browser tabs in the background** run animations and transitions slowly. Read final numbers from `aria-label`s, wait before measuring positions, and set a viewport size explicitly (the hidden pane has width 0).
  - In emulated mobile viewports, click by element reference rather than coordinates. Screenshot coordinates can be in device pixels.
- **Forms in React:** set values through the native value setter and dispatch `input`/`change` events. Plain `el.value = …` does not update React state.
- **Never run a test that could modify real data** "expecting it to be rejected". If the fix fails, real data changes. Build a QA record with the needed state instead (for example, insert a QA inventory movement for a QA product).
- **Email/SMS:** do not send to real people and do not overwrite real provider configs. Use tenant B with a local SMTP sink on `127.0.0.1:1025` for email flows. The real SMS provider's free credits are exhausted, which is expected.
- **Scripts:** keep test scripts and temp files in a scratch folder, not in the repo, and never print tokens. Tick checklists by editing the markdown carefully.

## 8. Open items waiting for the owner's decision (mention them, do not decide alone)

1. Payments can currently be dated in the future (three voided QA payments dated 2027 exist). Should future dates be blocked?
2. Collections total debt is 123,821.99, but the financial summary is 122,051.99. Collections does not net Alpha's customer credit (1,770). Fix this during the Collections phase.
3. A lot of old QA data from earlier phases (PH19–PH25 locations, cancelled invoices, voided payments) makes the dashboards noisy. Cleaning it means deleting data, so ask first.

## 9. Definition of done for a phase

- [ ] The checklist is rewritten with all flows, every item ticked with evidence, and a complete Matokeo table.
- [ ] Every suspect was proven or disproven, and every confirmed bug is fixed at the root.
- [ ] Cross-page numbers agree and tenant isolation holds.
- [ ] Every error shows in a toast, and no code leaks onto the screen.
- [ ] All QA data is cleaned up and Genuine's real counts are unchanged.
- [ ] Backend jest/tsc/eslint and frontend tsc/eslint/build all pass.
- [ ] A Swahili report is sent to the owner, ending with the question of whether to commit.

Work carefully, one phase at a time. When in doubt, stop and ask the owner rather than guessing.
