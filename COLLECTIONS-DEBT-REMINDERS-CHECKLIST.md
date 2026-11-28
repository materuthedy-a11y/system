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

## Out of scope (future)

- WhatsApp channel — no provider selected.
- Analytics (recovered amount, payment-after-reminder attribution).
- Customer payment portal / payment links.
- Daraja STK push / mobile money API (needs Safaricom credentials + public HTTPS callback URL). Payment instructions layer (above) is the interim real path — customers pay via Paybill/Till manually and staff record the payment.
