# DEBT REMINDERS & CUSTOMER COLLECTIONS — IMPLEMENTATION ROADMAP

> Source: Deep architectural audit of `genuine-backend` / `genuine-frontend` (see session audit report).
> Goal: phased implementation. Each phase must be fully working and verified before the next begins.
> Strict rule: no real SMS/email is sent during development/testing — use test endpoints and stubs only.

---

## PHASE 0 — Decisions & Foundations (prep, no schema yet)

**Objective:** Lock decisions before writing code.

- [ ] Confirm channel launch order: **Email first, SMS second** (WhatsApp deferred).
- [ ] Confirm language strategy: Swahili + English templates, `preferredLanguage` on customer (default `sw`).
- [ ] Confirm permission keys: `collections.view`, `collections.manage`, `collections.configure` (+ `collections.approve` reserved).
- [ ] Confirm MVP scope = Phase 1 + Phase 2 below (manual + assisted-lite). Automation (Phase 4) gated behind explicit approval.
- [ ] Confirm placement: new `src/collections/` backend module + `/dashboard/collections` frontend section.

**Exit criteria:** Decisions recorded in this file (edit "DECISIONS LOG" at bottom).

---

## PHASE 1 — Debt Engine & Data Foundation

**Objective:** One reliable source of truth for customer/invoice debt + new tables. No sending yet.

### Backend

- [ ] Create `src/collections/` module (`collections.module.ts`, `debt-calculation.service.ts`, `collections.service.ts`, DTOs, controller skeleton).
- [ ] `DebtCalculationService`:
  - `getInvoiceDebt(invoiceId)` → recompute balance via the same logic as `SalesService.invoicePaymentState` (total − active payments − received/completed returns + return refunds). Do NOT trust stored `SalesInvoice.balance` alone — verify against recomputation and log drift.
  - `getCustomerDebt(customerId)` → openingBalance + Σ recomputed balances of non-DRAFT/non-CANCELLED invoices.
  - `getAgingBuckets(businessId)` → current / 1–30 / 31–60 / 61–90 / 90+ using `dueDate || issuedDate || invoiceDate` (same convention as `getReceivablesAgeingReport`).
  - `getEligibleDebtors(businessId, filters)` → customers with balance > 0, `isActive`, `status='ACTIVE'`, contactable (phone or email present), not opted out.
- [ ] Prisma schema additions + migration:
  - `ReminderSchedule` (one per business: enabled, stage config JSON, caps, cooldown, working-hours flag, channels, template ids, default language).
  - `ReminderLog` (customerId, invoiceId?, stage, channel, status SCHEDULED/SENT/FAILED/CANCELLED/SKIPPED, templateId, rendered body, variables JSON, scheduledAt/sentAt/failedAt, balanceAtSend, daysOverdue, notificationId, providerId, failureReason, sentByUserId).
  - `CustomerReminderPreference` (per business+customer: optedOut, optedOutAt, optOutReason, emailEnabled, smsEnabled, preferredChannel, preferredLanguage, notes).
- [ ] Seed new permissions (`collections.view/manage/configure`) into permission seed.
- [ ] Register `CollectionsModule` in `app.module.ts`.

### Frontend

- [ ] `lib/api/collections.ts` client (types + endpoints).
- [ ] `/dashboard/collections` page: debtors list (name, code, phone, outstanding, oldest due date, days overdue, contact channels) + aging summary cards. Read-only.
- [ ] Nav entry "Collections" (gated by `collections.view`).

### Verification

- [ ] Unit tests for debt math (partial pay, return credit, refund, voided payment, cancelled invoice, opening balance).
- [ ] API returns identical totals to `GET /customers/:id/statement` closing balance for a fixture customer.
- [ ] `pnpm build` + `pnpm lint` clean; existing tests still pass.

**Exit criteria:** Collections page shows real debtors; debt numbers match statement/report. Nothing sends messages.

---

## PHASE 2 — Manual Reminders (MVP send path)

**Objective:** A user can manually send an SMS or email reminder to a debtor, with template + preview + audit. Still no automation.

### Backend

- [ ] `POST /collections/reminders/send` — body: `{ customerId, invoiceId?, channel: EMAIL|SMS, templateKey?, variables? }`.
  - Permission: `collections.manage`.
  - Guards: business scoping, customer belongs to business, customer active/not opted out, invoice belongs to customer & has balance > 0, channel enabled for that customer.
  - Resolve template (new stage templates or fallback to existing `NotificationTemplate` by eventType), render `{{vars}}`, create `Notification` via `NotificationsService.createNotification` (reuses outbox/retry/provider delivery) AND write `ReminderLog` row linked to `notificationId`.
  - Idempotency: reject if an identical reminder was SENT within cooldown window (default 24h) unless `force: true`.
- [ ] `GET /collections/reminders` + `GET /collections/reminders/:id` — history with status, channel, failure reason.
- [ ] `GET /collections/debtors/:customerId` — customer debt detail: invoices w/ per-invoice balance/dueDate/daysOverdue + reminder history.
- [ ] `POST/DELETE /collections/customers/:customerId/opt-out` — set/clear `CustomerReminderPreference`.
- [ ] Customer activity: write a `CustomerActivity` row (type `NOTE`/`CALL` style) when a reminder is sent so it appears on the customer profile timeline.
- [ ] Audit log entries for send/opt-out/schedule changes (existing `AuditLog`).

### Templates (seed/defaults, not UI yet)

- [ ] Default SMS + email templates for stages: `DUE_SOON`, `DUE_DATE`, `EARLY_OVERDUE`, `OVERDUE`, `LONG_OVERDUE` — in Swahili and English. Store as seeded `NotificationTemplate` rows (new eventTypes e.g. `REMINDER_DUE_SOON`…) OR dedicated reminder template keys — decide in Phase 2 kickoff (recommend: dedicated `ReminderTemplate`-style JSON in `ReminderSchedule.stages` for v1 simplicity, migrate later if needed).

### Frontend

- [ ] Customer detail page: "Send reminder" action → modal with channel select, template select, live preview, send button. Disabled with reason when opted out / no contact / no balance.
- [ ] Invoice detail page: same action scoped to that invoice.
- [ ] Collections page: per-debtor "Send reminder" + link to reminder history.
- [ ] Reminder history section on customer detail (list of ReminderLog rows).
- [ ] Opt-out toggle on customer detail (permission `collections.manage`).

### Safety

- [ ] SMS body length warning (>160 chars → note about segmentation).
- [ ] Preview shows exact rendered message before send.
- [ ] No auto-send anywhere. `scanPaymentDue` keeps its current weekly behavior (do NOT modify yet — revisit in Phase 4; decide whether to keep, replace, or gate it).

### Verification

- [ ] Manual SMS/email send works end-to-end against a **mock/test** provider path (extend existing test-SMS pattern; do not hit real providers in CI).
- [ ] ReminderLog + Notification + NotificationLog rows consistent.
- [ ] Opt-out blocks sending; cooldown blocks duplicates.
- [ ] Permission denied for users without `collections.manage`.

**Exit criteria:** A staff member can review a debtor and send a templated SMS/email reminder, see it in history, and the customer can be opted out. Zero automation.

---

## PHASE 3 — Collections Workspace (assisted)

**Objective:** System surfaces *who* to contact and *when*; human approves/sends. Still no unattended sending.

### Backend

- [ ] `GET /collections/recommendations` — computed list: each debtor/invoice with suggested stage (based on days vs dueDate), suggested channel, suggested template, reason string, and blocking flags (opted-out, no contact, cooldown active, cap reached).
- [ ] `POST /collections/reminders/bulk` — send same template/channel to a selected set of debtors; per-recipient result reporting; hard cap per request (e.g. 50).
- [ ] `POST /collections/reminders/:id/cancel` — cancel a SCHEDULED reminder.
- [ ] Extend `ReminderLog` usage: status `SUGGESTED` not needed — recommendations are computed, not persisted (keeps table clean). Persist only actual sends/cancels.

### Frontend

- [ ] Collections dashboard upgrades: tabs — "Needs attention" (recommendations), "All debtors", "History", "Settings (stub)".
- [ ] Recommendation rows: debtor, invoice(s), balance, days overdue, suggested stage/channel, one-click send or bulk select.
- [ ] Bulk send modal with preview + confirm + result summary.
- [ ] Filters: aging bucket, channel availability, last-contacted.

### Verification

- [ ] Recommendations match aging report for fixture data.
- [ ] Bulk send respects per-recipient failures (partial success reported honestly).
- [ ] Cancel works on scheduled rows; cancelled rows excluded from future scans.

**Exit criteria:** Daily workflow = open Collections → review recommendations → send/approve in bulk → check history. No cron sending yet.

---

## PHASE 4 — Scheduled Automation (gated)

**Objective:** Optional per-business automation with strict safeguards. Requires explicit business opt-in.

### Backend

- [ ] `ReminderSchedulerService` + `@Cron` (hourly, aligned to `business.timezone`):
  - For each business with `ReminderSchedule.enabled = true`:
    - Compute eligible (invoice, stage) pairs.
    - Suppress if: opted out, channel disabled, caps reached (`maxRemindersPerInvoice/Customer`), cooldown active, outside working hours/weekends (per config), invoice no longer has balance (re-check debt at send time — kills "reminder after payment" races).
    - Create `ReminderLog` status `SCHEDULED` → hand to `NotificationsService` outbox.
- [ ] Stage engine: `DUE_SOON` (N days before dueDate), `DUE_DATE`, `EARLY_OVERDUE` (+N days), `OVERDUE` (weekly cadence), `LONG_OVERDUE` (+M days, optional internal escalation notification to `collections.*` holders).
- [ ] Re-verification at send time: recompute invoice balance inside the same code path; skip if paid/credited/cancelled since scheduling.
- [ ] Decide fate of existing `scanPaymentDue` weekly PAYMENT_DUE emails: either (a) leave as-is for internal staff only and strip its customer-email leg once new engine covers it, or (b) migrate it into the new engine and remove the old scan. Pick one; document in DECISIONS LOG.
- [ ] Optional: delivery-status webhook endpoint stub for providers that support DLR (Twilio status callback, Africa's Talking DLR) — at minimum store `providerId` and mark "accepted" vs "delivered" honestly in UI.

### Frontend

- [ ] Collections → Settings page: enable/disable automation, stage timing inputs, caps, cooldown, working-hours toggle, channel toggles, template pickers, language default, per-business timezone display.
- [ ] Pause/resume automation; "send test reminder to me" button.
- [ ] History filters by status/stage/channel/date.

### Safety gates (must all pass before enabling in prod)

- [ ] Working-hours + weekend rules tested.
- [ ] Frequency caps tested (burst of due invoices doesn't spam one customer).
- [ ] Paid-between-schedule-and-send suppression tested.
- [ ] Opt-out honored within one scan cycle.
- [ ] Rate limit per business per hour on outbound reminders.
- [ ] Failed sends retry via existing outbox but ReminderLog reflects final status.

**Exit criteria:** With automation ON for a test business, reminders go out on schedule, respect all caps, stop when paid, and every send is auditable. Default remains OFF for all businesses.

---

## PHASE 5 — Analytics & Intelligence (later)

- [ ] Collections metrics: total/overdue outstanding, aging buckets, collection rate, reminder→payment conversion, channel effectiveness, failed-delivery rate.
- [ ] "Recovered this period" metric (payments applied to previously-overdue invoices).
- [ ] Optional promise-to-pay flag on ReminderLog/customer note (manual for now).
- [ ] Intelligence detector: "customer ignores SMS but pays after email" style insights — only after ≥1 quarter of real data.

---

## PHASE 6 — WhatsApp (deferred)

- [ ] Decision: deep-link assist (cheap, manual) vs WhatsApp Business API (cost, templates, approval).
- [ ] If deep-link: add `wa.me` action in reminder modal (generates link, user sends manually, log as channel `WHATSAPP_MANUAL`).
- [ ] If API: pick provider (Twilio WA / 360dialog / Meta direct), template approval flow, per-customer `preferredChannel`.

---

## CROSS-CUTTING REQUIREMENTS (every phase)

- Multi-tenancy: every query scoped by `businessId`; location-access rules respected where invoices carry `locationId`.
- Permissions: new `collections.*` keys enforced via `RequirePermission` + `PermissionGuard`; register in seed.
- Audit: `AuditLog` rows for send/cancel/opt-out/config changes.
- No real sends in tests/CI; SMS/email tests use existing test-provider patterns only.
- Secrets: never log provider credentials; reuse existing `encrypt`/`decrypt` + `safeProviderMessage` patterns.
- Message content: respectful, no threats, minimal sensitive data (no full invoice line items in SMS).
- Docs: update relevant `PHASE*-CHECKLIST.md`-style notes or AGENTS.md when phases complete.

---

## KNOWN RISKS / OPEN QUESTIONS

| # | Item | Status |
|---|---|---|
| 1 | Multiple debt formulas exist (`SalesInvoice.balance` cache vs recompute vs customer aggregate). Phase 1 must unify on recompute-per-invoice + aggregate; log drift. | Open — Phase 1 |
| 2 | Existing `scanPaymentDue` sends weekly PAYMENT_DUE emails to customers with no opt-out/caps. Decide keep/replace/gate in Phase 4. | Open |
| 3 | `NotificationTemplate` has no language field — need `sw`/`en` variants (name suffix or new column). | Open — Phase 2 |
| 4 | No delivery-status webhooks; "SENT" means provider-accepted only. UI must label honestly. | Accepted for MVP |
| 5 | Customer `phone`/`email` are required fields but may be placeholder/empty — need validation/normalization (E.164 for SMS) before send. | Open — Phase 2 |
| 6 | SMS cost/quota per business unknown — add per-business daily cap before automation (Phase 4). | Open |
| 7 | Returns create negative invoice balance (credit owed) — reminders must skip `balance <= 0` and handle credit balances correctly. | Phase 1 |

---

## DECISIONS LOG

| Date | Decision | By |
|---|---|---|
| 2026-11-29 | Roadmap created from audit. Phase order: Foundation → Manual → Assisted → Scheduled → Analytics → WhatsApp. | Devin + user |
| 2026-11-29 | Channels: **Email AND SMS** both available in send dialog from day one. | User |
| 2026-11-29 | Languages: **Swahili + English** template variants; customer `preferredLanguage` selects. | User |
| 2026-11-29 | Automation: **include Phase 4 early** — build scheduled automation with safeguards right after manual path works. | User |
| 2026-11-29 | Implementation landed: schema (3 models + migration applied), `collections` module (debt engine, service, scheduler, controller), permissions `collections.*`, frontend `/dashboard/collections` (4 tabs), `ReminderActions` on customer + invoice detail, nav entry. Acceptance pending — see `COLLECTIONS-DEBT-REMINDERS-CHECKLIST.md`. | Devin |
| 2026-11-30 | Payment instructions layer added: `BusinessSettings.paymentInstructions` + `/collections/payment-instructions` endpoints + "How to pay" block appended to all reminder channels + Settings UI card. Bug fixes: DTO whitelist validators, `{{#if}}` template blocks. Daraja STK push deferred — needs Safaricom credentials + public HTTPS callback. | Devin |
