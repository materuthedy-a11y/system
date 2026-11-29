# Collections — Customer Debt Reminders Checklist

**Status:** Implementation present; browser/device acceptance has NOT started. Items marked `[x]` are implementation evidence only — do not mark acceptance items green without observing them in the running app.

**Scope:** Customer debt reminders via SMS + Email, Swahili + English templates, manual single/bulk send, recommendations, reminder history, customer opt-out, and scheduled automation with safeguards. Source roadmap: `DEBT-REMINDERS-ROADMAP.md`.

**Rules:** Run one numbered test at a time. Use isolated business records. Never send real SMS/email during local acceptance unless a controlled provider/test path is authorized. Record observed results and dates.

## 1. Schema & permissions

- [x] `ReminderSchedule`, `ReminderLog`, `CustomerReminderPreference` models in `prisma/schema.prisma` with tenant-scoped relations.
- [x] Migration `20261129000000_debt_reminders_collections` created and applied (`migrate deploy` + `prisma generate` succeeded).
- [x] Permissions `collections.view`, `collections.manage`, `collections.configure` added to `auth.service.ts` permission catalog (Owner/Admin auto, Manager explicit) and `database/seed.ts`.
- [ ] 1.1 Log in as Owner → Collections nav visible; as a role without `collections.view` → nav hidden and `GET /collections/debtors` returns 403.
- [ ] 1.2 Verify Manager role has all three collections permissions after re-login/seed.

## 2. Debt engine

- [x] `DebtCalculationService` recomputes invoice balances from `Payment` + `SalesReturn` + refunds (not stored `balance` cache); `customerDebts()` adds opening balance; `agingBucket()` buckets 0/30/60/90/120+.
- [ ] 2.1 Create credit sale → invoice appears in `/dashboard/collections` Debtors with correct debt.
- [ ] 2.2 Record partial payment → debtor balance decreases by exactly the paid amount; no duplicate counting.
- [ ] 2.3 Create+receive return → balance reflects return credit and refund adjustments.
- [ ] 2.4 Void a payment → debtor balance increases back; voided payment excluded.
- [ ] 2.5 Fully paid customer disappears from Debtors list.
- [ ] 2.6 Overpayment/credit balance does not create a negative-debt reminder row.

## 3. Collections dashboard — Debtors tab

- [x] `/dashboard/collections` page: aging summary cards, search, bucket/contactable filters, sort, pagination, summary totals.
- [x] Debtor detail modal: customer info, open invoices with stage/bucket, preference, reminder history, opt-out toggle.
- [ ] 3.1 Aging cards match manual calculation of open invoice balances.
- [ ] 3.2 Filters (search, bucket, contactable, opted_out) return correct subsets.
- [ ] 3.3 Detail modal shows correct per-invoice balances and days overdue.

## 4. Manual reminders — send

- [x] `POST /collections/reminders/send` accepts single/bulk (≤50) items `{customerId, invoiceId?, channel EMAIL|SMS, language?, stage?}`.
- [x] Templates: 5 stages × EMAIL/SMS × sw/en with `{{vars}}` rendering and preview endpoint `GET /collections/templates`.
- [x] Guards: active customer, positive balance, valid email/phone (TZ normalization +255), opt-out block, per-channel prefs, cooldown (default 48h), force override, idempotency key, audit log + customer activity.
- [x] Sends flow through `NotificationsService.createNotification` outbox (retries, provider delivery, logs).
- [ ] 4.1 Send EMAIL reminder from Debtors "Remind" → modal shows preview; send succeeds; row appears in History with status SENT and notificationId.
- [ ] 4.2 Send SMS reminder → valid +255 number accepted; invalid/missing phone rejected with clear error.
- [ ] 4.3 Language toggle sw/en changes preview and sent body correctly.
- [ ] 4.4 Invoice-scoped send uses that invoice's balance/number; account-level send uses total debt.
- [ ] 4.5 Second send within cooldown → Conflict error unless force checked.
- [ ] 4.6 Opted-out customer → send blocked unless force; opt-out toggle flips correctly.
- [ ] 4.7 Bulk send from Recommendations → per-item results (sent/failed) reported correctly.

## 5. Recommendations + History

- [x] `GET /collections/recommendations` returns stage, channel, language, rendered preview, blockers, eligible flag.
- [x] `GET /collections/reminders` paginated history with customer/invoice/channel/status filters; `POST /collections/reminders/:id/cancel` for SCHEDULED rows.
- [ ] 5.1 Recommendation stage matches due/overdue math (DUE_SOON ≤ dueSoonDays, DUE_DATE, EARLY_OVERDUE ≤ earlyOverdueDays, OVERDUE weekly cadence, LONG_OVERDUE ≥ longOverdueDays).
- [ ] 5.2 Blockers shown correctly: opted out, no contact, channel disabled, per-customer channel disabled.
- [ ] 5.3 History shows correct status, failureReason, providerId; detail modal shows full body.

## 6. Preferences & opt-out

- [x] `POST/DELETE /collections/customers/:id/opt-out`, `PATCH .../preference` (emailEnabled, smsEnabled, preferredChannel, preferredLanguage, notes).
- [ ] 6.1 Opt-out blocks future manual + automatic sends; opt-in restores.
- [ ] 6.2 Preference channel/language honored by recommendations and sends.

## 7. Scheduled automation

- [x] `ReminderSchedulerService` `@Cron('17 * * * *')`: per-business enabled flag, working hours + weekends in `business.timezone`, invoice/customer caps, cooldown, OVERDUE/LONG_OVERDUE interval cadence, debt re-validation before send.
- [x] `GET/PUT /collections/schedule` + Settings tab UI.
- [ ] 7.1 With schedule disabled → no automatic sends.
- [ ] 7.2 Enable + controlled provider → due-soon/overdue invoices get exactly one reminder per stage rules; no duplicates on repeated cron ticks.
- [ ] 7.3 Working hours/weekend rules respected in business timezone.
- [ ] 7.4 Paid-off invoice/customer mid-cycle → no further reminders.
- [ ] 7.5 Caps (maxRemindersPerInvoice/Customer) stop further sends.

## 8. Integration points

- [x] `ReminderActions` component on `/dashboard/customers/[id]` (send, opt-out, history).
- [x] `ReminderActions` on `/dashboard/sales/invoices/[id]` only when balance > 0 and status ISSUED/PARTIALLY_PAID/OVERDUE.
- [x] Nav "Collections" under Finance group gated by `collections.view`.
- [ ] 8.1 Customer page section renders for `customers.view`; actions require `collections.manage`.
- [ ] 8.2 Invoice page shows ReminderActions only for payable balance; send scopes to that invoice.
- [ ] 8.3 Nav hidden without permission; page accessible with permission.

## 8b. Payment instructions in reminders (added 2026-11-30)

- [x] `BusinessSettings.paymentInstructions` JSONB column; migration `20261130000000_business_payment_instructions` applied; `prisma generate` succeeded.
- [x] `GET/PUT /collections/payment-instructions` endpoints (view/configure permissions); `PaymentInstructionsDto` validates all fields.
- [x] `decorateWithPaymentInstructions()` appends "Jinsi ya kulipa / How to pay" block to EMAIL bodies (full list) and SMS bodies (short `Lipa:` line, ≤1500 chars) on manual, bulk, automation, and recommendation previews.
- [x] Account reference = invoice number for invoice-scoped sends, customer code for account-level sends.
- [x] Collections → Settings tab: "Payment instructions in reminders" card with fields for M-Pesa Paybill, M-Pesa Till, Tigo Pesa, Airtel Money, Halotel Pesa, bank name/account/account name, custom note.
- [x] Bug fixes since first pass: `SendReminderDto.items` now has `@IsArray/@ArrayMinSize/@ArrayMaxSize/@ValidateNested` (was rejected by `forbidNonWhitelisted` — "property items should not exist"); template renderer now supports `{{#if var}}...{{/if}}` blocks (was leaking raw handlebars syntax into emails).
- [ ] 8b.1 Fill payment instructions in Settings → send a reminder → email body ends with "Jinsi ya kulipa / How to pay" listing configured networks; SMS contains `Lipa:` line.
- [ ] 8b.2 Invoice-scoped send shows `Account: <invoiceNumber>`; account-level send shows customer code.
- [ ] 8b.3 Clear all fields → save → reminders contain no payment block.
- [ ] 8b.4 `PUT /collections/payment-instructions` rejected for users without `collections.configure`.

## 9. Builds & regressions

- [x] `tsc --noEmit` backend: 0 errors. `tsc --noEmit` frontend: 0 errors.
- [ ] 9.1 `pnpm build` backend + `next build` frontend green.
- [ ] 9.2 Regression: existing notifications, payments, sales invoice, customer flows unaffected.
- [ ] 9.3 Real provider delivery verified only with authorized test credentials (do NOT use production SMS/email in local acceptance).

## 10. Pro upgrades — activity, matching, forecast, risk, offline, prefs (added 2026-12-01)

### 10a. My Activity — action detail + Ask AI
- [x] `getMyActivity` returns `recentActions` (audit actions + Ask AI user messages via CopilotConversation join).
- [x] Ask AI counts into modules/daily/activeDays as `Ask AI` module.
- [x] Activity page: "Recent activity" feed; `MODULE_LABELS` friendly names; Ask AI items link to `/dashboard/uliza`.
- [ ] 10a.1 Open `/dashboard/activity` → recent feed shows latest audited actions + Ask AI queries with timestamps.
- [ ] 10a.2 Ask a question in `/dashboard/uliza` → it appears under "Ask AI" in Most used modules + Recent activity.
- [ ] 10a.3 Module labels render friendly (e.g. "Sales", "Payments", "Collections") not raw entity names.

### 10b. Payment matching (collections)
- [x] `GET /collections/match-payment?query=` — matches invoice number, customer code/name, phone/secondaryPhone (last 9 digits); recomputes balance via debt engine; returns top 10.
- [x] Collections → Debtors tab: "Match incoming payment…" search box with debounced dropdown → links to invoice detail for Record payment.
- [ ] 10b.1 Enter an invoice number → correct invoice + live balance appears.
- [ ] 10b.2 Enter customer phone (any format) → their open invoices appear.
- [ ] 10b.3 Paid/closed invoices never appear; balance matches debt engine.
- [ ] 10b.4 Works for user with `collections.view` OR `payments.view` only.

### 10c. Cash-flow forecast
- [x] `GET /analytics/cash-flow` — receivables buckets (overdue/7/14/30/60/later/undated), expectedInflow 7/14/30/60, committed payables (APPROVED unpaid expenses), netNext30.
- [x] Dashboard "Cash flow forecast" card (4 metrics + link to collections); permission `reports.view` OR `collections.view`; hidden when no data or on API failure.
- [ ] 10c1. Card shows expected-inflow numbers matching open invoices by due date.
- [ ] 10c.2 Net 30 days = inflow30 − committed payables; turns red when negative.
- [ ] 10c.3 User without reports/collections permission sees no card and API returns 403.

### 10d. Debtor risk score
- [x] `riskFor()` score 0–100: severity (days overdue), breadth (overdue invoice count), credit utilization (debt/creditLimit), payment history, opt-out penalty. Levels LOW/MEDIUM/HIGH/CRITICAL.
- [x] `GET /collections/debtors` returns riskScore/riskLevel/creditLimit + `summary.highRiskCount` + `sortBy=risk`; debtor detail includes risk + creditLimit.
- [x] Debtors table "Risk" badge column; detail modal shows risk + credit limit.
- [ ] 10d.1 Risk badge matches score (e.g. 39-day overdue → HIGH/CRITICAL).
- [ ] 10d.2 `sortBy=risk&sortOrder=desc` returns riskiest debtors first.
- [ ] 10d.3 Customer with creditLimit=0 and debt>0 gets utilization fallback (+10), not div-by-zero.

### 10e. Offline PWA — read cache + write queue
- [x] `lib/offlineCache.ts` — localStorage read cache (15min TTL, 60 entries, per-businessId key) for GET /products /customers /suppliers /inventory only; auth/mutations never cached.
- [x] `lib/api.ts` interceptor — caches safe GETs, serves stale on network failure.
- [x] `lib/pwa/offlineWorkQueue.ts` — IndexedDB v2 stores `sale-drafts` + `payment-drafts` (upgrade-safe, keeps purchase-drafts).
- [x] New invoice page: offline → saves draft with `idempotencyKey`; notice shown.
- [x] Invoice detail Record payment: offline → saves draft; replay uses existing `Idempotency-Key` header.
- [x] `SalesInvoice.idempotencyKey` + unique index (migration `20261201000000_sales_invoice_idempotency`); `createSalesInvoice` dedupes by sha256 hash → replay returns same invoice.
- [x] PWAExperience: "sales items saved" banner + Sync now + per-draft discard; permission checks sales.create / payments.create.
- [ ] 10e.1 Offline → open products/customers list → last data renders (within 15min TTL).
- [ ] 10e.2 Offline → create draft invoice → sync online → exactly ONE DRAFT invoice (no duplicate on double-sync).
- [ ] 10e.3 Offline → record payment → sync → exactly ONE payment (idempotency header).
- [ ] 10e.4 Discard draft → removed from IDB + banner count updates.
- [ ] 10e.5 Existing purchase drafts still sync (no regression from DB v1→v2 upgrade).

### 10f. Per-user notification channel preferences
- [x] `NotificationPreference.emailEnabled`/`smsEnabled` columns (migration `20261201010000_notification_channel_preferences`).
- [x] Preferences API accepts/returns all three channels; PATCH partial-update safe.
- [x] `filterExternalRecipientsByPreference()` — external email/SMS recipients matching a user account inherit that user's channel opt-outs.
- [x] Notifications → Preferences tab: In-app/Email/SMS toggles per event type; optimistic + rollback.
- [ ] 10f.1 Toggle Email off for LOW_STOCK → trigger low stock → user gets in-app but no email (if their address was an external recipient).
- [ ] 10f.2 Toggle SMS off → no SMS queued for that user+event.
- [ ] 10f.3 Non-user business recipients (owner alerts) unaffected.
- [ ] 10f.4 PATCH with only `{smsEnabled:false}` doesn't reset inApp/email flags.

## Out of scope (future)

- WhatsApp channel — no provider selected.
- Analytics (recovered amount, payment-after-reminder attribution).
- Customer payment portal / payment links.
- Daraja STK push / mobile money API (needs Safaricom credentials + public HTTPS callback URL). Payment instructions layer (above) is the interim real path — customers pay via Paybill/Till manually and staff record the payment.
