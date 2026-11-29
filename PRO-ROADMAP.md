# Mizania — Pro Roadmap (Next Phases)

**Status:** Planned — not yet implemented. Ordered by impact for TZ SME market.
**Context:** Collections module (debt reminders, automation, payment instructions) is live. This roadmap takes Mizania from "solid foundation" to "unified pro platform".

---

## Tier 1 — Unification gaps (system not fully connected)

### 1. Activity page — action-level detail + Ask AI audit ✅ DONE (2026-12-01)
- **Problem:** My Activity shows counts (342 actions) but no drill-down; Ask AI / copilot interactions are not audited so they never appear.
- **Work:**
  - Backend: audit `ASK_QUERY` / copilot events; expose `GET /activity/recent-actions` (entityType, description, entity link, timestamp) from `AuditLog`.
  - Frontend: add "Recent actions" feed on `/dashboard/activity` with click-through to the entity; map `entityType` → friendly labels.
- **Files:** `genuine-backend/src/copilot/*`, `src/audit/*`, `src/dashboard/*`; `genuine-frontend/app/dashboard/activity/page.tsx`.

### 2. Collections → payment auto-reconciliation ✅ v1 DONE — match-payment search live; Daraja auto-callback still future
- **Problem:** Customer pays via M-Pesa Paybill/Till; staff must manually record payment. No auto-match.
- **Work:**
  - `Payment` already has `reference`, `transactionId`, `bankName`, `accountNumber`.
  - Add reconciliation suggestion engine: match incoming mobile-money reference/account (invoice number or customer code) → suggest payment allocation → one-click confirm.
  - Interim (no Daraja): staff enters M-Pesa SMS code/reference; system fuzzy-matches to open invoice.
  - Later: Daraja/AzamPay callback → auto-create `Payment` + reconcile (needs Safaricom credentials + public HTTPS callback URL).
- **Files:** `genuine-backend/src/payments/payments.service.ts`, `src/collections/*`; new `payment-matching.service.ts`.

### 3. WhatsApp channel
- **Problem:** TZ customers live on WhatsApp; SMS+email only today.
- **Work:**
  - Provider decision needed (Meta Cloud API direct vs aggregator: Beem, Termii, Africa's Talking WhatsApp).
  - New `WHATSAPP` in `NotificationType`; template channel; reminder templates get `whatsapp` variants (reuse SW/EN copy).
  - Opt-in consent field on `CustomerReminderPreference`.
- **Files:** `notifications.service.ts` provider adapters, `collections/reminder-templates.ts`, `CustomerReminderPreference` schema.

### 4. Customer self-service portal
- **Problem:** Customer cannot see own debt or pay online.
- **Work:**
  - Tokenized customer link (no login): view open invoices, balance, download statement PDF, see payment instructions.
  - Optional: payment link → Daraja STK push.
- **Files:** new `customer-portal` module (backend + minimal public frontend route).

---

## Tier 2 — Business intelligence

### 5. Cash-flow forecast widget ✅ DONE (2026-12-01) — GET /analytics/cash-flow + dashboard card
- **Problem:** No forward-looking view; owner can't see "money in/out next 2 weeks".
- **Work:**
  - Expected receipts = open invoices grouped by dueDate (next 7/14/30 days) minus expected payables (POs/expenses due).
  - Surface on dashboard + `/dashboard/reports` finance tab.
- **Files:** `src/analytics/` or `src/payments/` new forecast endpoint; `DashboardWidgets.tsx`.

### 6. Debtor risk score ✅ DONE (2026-12-01) — riskFor() 0-100 + badges in collections
- **Problem:** Credit decisions are manual; no early-warning on risky customers.
- **Work:**
  - Score per customer: overdue frequency, avg days late, payment consistency, credit utilization, reminder response.
  - Show on `/dashboard/collections` debtors table + customer detail; optional auto-suggest credit-limit reduction.
- **Files:** `src/collections/debt-calculation.service.ts` extension, `collections.service.ts`.

### 7. Role-based dashboards
- **Problem:** Admin and Salesperson see identical dashboard.
- **Work:** Filter metric cards/sections by permission set; Salesperson sees sales+collections only.
- **Files:** `app/dashboard/page.tsx` (already permission-aware partially), `DashboardWidgets.tsx`.

---

## Tier 3 — Operations & trust

### 8. Offline-capable PWA ✅ DONE (2026-12-01) — read cache + sale/payment write queue + invoice idempotency
- **Problem:** Field staff lose access without internet.
- **Work:** Service worker + IndexedDB queue for sales/payments capture; sync on reconnect. PWA manifest exists; needs offline write queue.
- **Files:** `genuine-frontend/public/sw.js`, new sync layer.

### 9. Data export / backup
- **Work:** Per-business full export (customers, invoices, payments, products) as CSV/JSON; scheduled backup option.
- **Files:** new `src/business/export` endpoints; settings UI.

### 10. Notification preferences per user ✅ DONE (2026-12-01) — in-app/email/sms per event + enforcement
- **Work:** Per-user opt-in/out per event type (already have `InAppPreference`); extend to email digest frequency.
- **Files:** `notifications` module + settings UI.

### 11. API keys + webhooks
- **Work:** Business-scoped API keys (hashed, scoped permissions) + outbound webhooks for payment/invoice events → enables external integrations (accounting, e-commerce).
- **Files:** new `src/integrations/` module.

---

## Explicitly deferred

- **Multi-currency** — revisit when expanding beyond TZ.
- **Native mobile app** — PWA offline (step 8) covers field needs first.
- **Full double-entry accounting** — current reports are operational, not a GL; only build if customers demand formal books.

---

## Suggested execution order

1. Activity detail + Ask AI audit *(small, high visibility)*
2. Payment auto-match *(makes collections truly closed-loop)*
3. Cash-flow forecast *(cheap, uses existing data)*
4. Debtor risk score *(collections intelligence)*
5. WhatsApp *(needs provider decision + credentials)*
6. Customer portal *(needs public URL decision)*
7. Role dashboards, offline PWA, exports, webhooks *(scale layer)*
