# Phase 28 — Expenses, Payments & Finance UI

**Status:** Browser acceptance started on 02/12/2026 per the user's direction to begin Phase 28 before proceeding to Phase 29. On that date, prior checkmarks were cleared at the user's request; only items observed and verified in this QA run are checked. An unchecked implementation item means it has not yet been revalidated here, not necessarily that its code is absent. The earlier Phase 25/24/23 gate recorded below is not being treated as complete; Phase 28 remains open until its acceptance checks and outstanding dependencies are resolved. No item is marked GREEN from code inspection alone.

This is one shared Phase 28 checklist for Expense Management and Payments & Finance. Run one numbered test at a time, record evidence, and proceed to Phase 29 only after Phase 28 is complete. Expense records and all source payments must stay connected to sales invoices, purchase orders, and approved expenses. The payment register is a transaction register, not a general ledger. Financial statements and reports remain in Reports & Analytics.

Role and route authorization for these modules is tracked in [Phase 31 — Permissions and authorization](PHASE31-PERMISSIONS-AUTHORIZATION-CHECKLIST.md), including the Settings-versus-Finance boundary and create-only access.

## Audit decisions and scope

- [x] **Audited 02/12/2026 against current API/workflow.** Compared the proposal claims recorded in this checklist with `ExpensesController`, `expensesAPI`, and `ExpensesService`: the route is `/payments/expenses`, pending status is `PENDING_APPROVAL`, payment uses the linked expense `/pay` workflow, and the client has summary/budget/trends endpoints but no `expenses/stats`, monthly-summary, or bulk-approval calls. The original mockup file itself is not present in the workspace.
- [x] **Verified 02/12/2026 in the UI and source.** Desktop register showed four summary cards, filters, TZS amounts and a 20-row table; at 390px it switched to 20 mobile cards with no horizontal overflow (`scrollWidth` 382px). The create/edit walkthrough confirmed multi-line categories, descriptions/notes, attachment field and budget code; detail exposes approval/rejection history and gated workflow actions.
- [x] **Verified 02/12/2026 against controller, services and client.** The expense controller is rooted at `/payments/expenses`, uses `PENDING_APPROVAL`, delegates `:id/pay` to linked `payExpense`, and exposes the business currency through expense options. Frontend calls only the implemented summary/budget/trends endpoints; no bulk-approval, `expenses/stats`, or `expenses/monthly-summary` route/call was found.
- [x] **Verified 02/12/2026 against payment UI and transaction services.** Finance has no standalone payment-entry form; its guidance points to invoice, purchase order, supplier account or approved expense. Expense payment writes both `expenseId` and source reference inside a transaction, and generic payment creation requires a reference type/ID.
- [x] **Verified 02/12/2026 in the Finance UI.** The Payments & Finance page links “Open financial reports” to `/dashboard/reports?tab=finance`; the sidebar keeps Reports & Analytics at `/dashboard/reports`.
- [x] **Verified 02/12/2026 in UI/source.** Compared Finance and Reports at desktop width: both use the established light surfaces, charcoal headings, gold emphasis and green finance accents. Expense forms/list use current business location options, `formatBusinessDate`, permission-gated actions and the app notification helper; full role-matrix testing remains in 28.7.
- [x] **Verified 02/12/2026 by repository search and rendered finance report UI.** The page explicitly says it does not yet maintain a complete double-entry general ledger and calls the balance summary operational, not an accounting trial balance; no unsupported general-ledger claim was found in finance copy.

## 28.1 Expense register and data discovery

- [x] **Verified 02/12/2026 in the Owner UI.** The sidebar “Expenses” link opened `/dashboard/expenses` and became active.
- [x] **Verified 02/12/2026 in UI and service.** The business-scoped query includes `businessId` and accessible locations. With 21 records the register paged `1–20 of 21` then `21–21 of 21`; combined search/status/category/location/date filters returned exactly 3 Rent drafts at PH21 for 02/12/2026 and reset to page 1 of 1.
- [x] **Verified 02/12/2026 in UI and isolated service test.** UI cards separate recognized, awaiting approval, approved-unpaid, and fully paid totals; current live fixtures correctly show TZS 0.00 in each because all 21 expenses are DRAFT. Jest supplied known amounts for DRAFT 11, PENDING 13, APPROVED 17, PAID 19 and REJECTED 23; recognized totaled 36, with approved 17, paid 19, pending 13 and rejected 23 reported separately.
- [x] **Verified 02/12/2026 in the Owner UI.** The register uses TZS, labels the summary as business-wide/all locations, and shows location plus supplier columns. A tagged Rent TZS 1.00 draft at PH21 for Test Supplier Ltd appeared with both contexts; it was deleted afterward and the register returned to 21 records.
- [x] **Verified 02/12/2026 in UI.** Initial register loading appeared then resolved; 20 desktop rows and 20 mobile cards render, with no horizontal overflow at 390px. A no-match search showed the empty state and owner New expense link. Simulated offline access displayed the connection error and Retry action; reconnect/retry restored the 21-record register.
- [x] **GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** Created 20 clearly named `PH28 QA Pagination 01–20` one-line TZS 1.00 DRAFT expenses across Electricity/Rent/Water and Main Warehouse/PH21 Test Branch; none were submitted, approved, or paid. Together with the pre-existing PH25 draft, the register showed 21 records: page 1 `1–20 of 21`, page 2 `21–21 of 21`, with the original PH25 draft on page 2. Starting on page 2, the combined search `PH28 QA Pagination`, DRAFT, Rent, PH21 Test Branch, and 02/12/2026 date range returned exactly the three matching Rent fixtures and reset pagination to `Page 1 of 1`. The first combined attempt exposed that selecting a location overwrote category/search constraints; fixed the backend where-clause construction and verified the UI/API returned only the three matching rows afterward. Existing PH25 data was not edited.
- [ ] Confirm the no-data state guides the user to create an expense only when permitted. Owner no-match state showed guidance and a New expense link; the view-only/no-create case remains to be verified under 28.7.

## 28.2 Expense draft and edit

- [x] **GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** The new-expense form populated business categories, locations, supplier options, TZS currency and active payment methods; Settings confirmed the methods shown were active, and an inactive location was absent from the selector. Selected Cash on a temporary Rent TZS 1.00 draft, reopened Edit draft and confirmed Cash and Main Warehouse persisted. Deleted the draft afterward; no submission, approval or payment occurred.
- [x] **GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** Created a temporary draft with Rent TZS 2.50 and Water TZS 1.50, each with a separate description and line note; the server detail showed both lines and TZS 4.00 total. It also retained the expense date, PH21 location, Test Supplier Ltd, reference, HTTPS receipt URL, reviewer notes and budget code. Deleted the draft afterward; no submission, approval or payment occurred.
- [x] **GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** The form recalculated TZS 2.50 + TZS 1.50 as TZS 4.00 before saving; the form was cancelled without creating a record. A focused backend Jest test passed with a mismatched TZS 4.01 total and confirmed rejection occurs before the transaction/write.
- [x] **GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** The new form defaulted to active Main Warehouse; choosing Business-wide remained selected after correcting the defaulting effect. A temporary TZS 1.00 Rent draft without a location was accepted by the server and displayed as Business-wide, then deleted. No submission, approval or payment occurred.
- [x] **GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** The draft detail exposed Edit draft and Delete draft. A focused backend test confirmed both update and delete reject `PENDING_APPROVAL` before writes; controller routes require `expenses.edit` and `expenses.delete`. Live role-matrix checks remain in 28.7.
- [x] **GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** Created draft `EXP-202612-00021` with Rent TZS 20.25 + Water TZS 5.75 (total TZS 26.00), then reloaded and confirmed both lines/notes and totals persisted. Edited the description and Water line to TZS 6.00; reloaded detail showed total TZS 26.25. Deleted only this QA draft through the confirmation dialog; it disappeared from the register, which returned to 21 records. No approval or payment was recorded.
- [x] **GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** The UI blocked an HTTP attachment URL, missing category and TZS 0.00 without saving a draft. Focused service tests rejected a draft dated within a CLOSED accounting period, a category outside the business, and a location outside the business; all failed before expense creation.

## 28.3 Expense approval, rejection, budget and payment workflow

- [x] **GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** Draft detail displayed categorized lines, total, location, status, expense date, reference, approval history and the empty payment-history state. A temporary rich draft also rendered supplier, reviewer notes and an HTTPS receipt link before cleanup. No approval or payment was performed.
- [x] **GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** The DRAFT detail exposed Submit, Reject and Delete draft, hid Approve for the creator and hid Record payment before approval; the rejection reason field was required and the modal was cancelled. Backend tests reject pending update/delete and draft payment before writes. Controller routes declare `expenses.create`, `expenses.approve`, `expenses.delete`, and `expenses.pay`/`payments.create`; live role-matrix coverage remains in 28.7, and successful approved-payment behavior is tested later in this section.
- [x] **GREEN — 02/12/2026.** The creator's DRAFT UI hid Approve; added and passed a focused backend test that attempts approval of a `PENDING_APPROVAL` expense by its creator and confirms rejection occurs before any update. `expenses.service.spec.ts`: 8/8 passed.
- [ ] Show server budget/period validation errors through inline errors and toasts.
- [ ] Support full or partial expense payments; partial payments remain approved with the remaining amount visible.
- [ ] Require a transaction reference in the UI and backend when a payment method requires one.
- [ ] Create expense payments as linked outflows that appear in the Payments & Finance register.
- [ ] Recalculate the expense paid state and payment reference when linked payments are voided.
- [ ] Test draft → submit → approval by another authorized user → partial payment → remaining balance → final payment.
- [ ] Test rejection reason, creator self-approval rejection, required payment reference, budget warning/exceeded behavior and accounting-period lock.
- [ ] Test voiding an unreconciled expense payment and verify its balance/status returns correctly; verify reconciled payments cannot be voided.

## 28.4 Payments & Finance register

- [ ] Add `/dashboard/finance` and activate Payments & Finance navigation based on payment/reporting-period access.
- [ ] Add a business-wide payment register with search, status, source, direction, payment method, location, date range and pagination.
- [ ] Include invoice, purchase order, expense and other payment sources with counterparty, location, reference, amount, status and date.
- [ ] Add server-side filters that combine instead of replacing one another and validate date ranges.
- [ ] Add business currency/options endpoint so payment-view users do not need business-profile permission to format amounts.
- [ ] Explain empty-state paths to invoices, purchase orders and expenses. New payment records remain source-linked.
- [ ] Test filters individually and in combination, all locations vs one location, zero results, paging, and business scoping.
- [ ] Confirm source rows from invoices, purchase orders, and expenses all appear exactly once and open the correct payment detail.

## 28.5 Payment detail, reconciliation and void controls

- [ ] Add payment detail route with source document link, counterparty, location, method, date, transaction/bank references, notes and status.
- [ ] Add reconciliation action requiring a bank-statement reference.
- [ ] Add void action requiring a reason; hide void for reconciled or already voided records and explain the balance impact.
- [ ] Keep server-side permission, business-scope, and immutable reconciled-payment rules authoritative.
- [ ] Test payment detail links for invoice, PO, and expense origins.
- [ ] Test reconcile, duplicate reconcile protection, void reason, duplicate void protection, reconciled-payment no-void rule, and linked source balance refresh.

## 28.6 Accounting periods and reporting connections

- [ ] Add view/create/lock/close accounting-period controls under the Finance screen using existing backend endpoints.
- [ ] Show period date range/status and closing notes; explain that locked/closed periods reject dated transactions.
- [ ] Gate period access and actions by existing settings permissions.
- [ ] Link financial reports to the existing `/dashboard/reports?tab=finance` destination.
- [ ] Test overlapping-period rejection, valid period creation, lock, close, closed-period transaction rejection, and read-only permission behavior.
- [ ] Reconcile Finance register totals and expense summary with existing dashboard/reports using the same business, dates, statuses and currency.
- [ ] Confirm UI copy distinguishes cash movement, recognized expenses, outstanding receivables/payables, and current inventory snapshot; none are presented as a bank balance or full double-entry ledger.

## 28.7 Permissions, locations, accessibility and resilience

- [ ] Expose active location options to payment/expense viewers and creators without broadening access to business-profile settings.
- [ ] Gate register, details, creation, edits, deletion, approval, payment, and period controls separately in the UI; backend permission checks remain in place.
- [ ] Add responsive expense/payment layouts, keyboard-visible focus styles, labeled forms, inline validation, retry states and success/error toasts.
- [ ] Test a view-only user, expense creator, approver who is not the creator, expense payer, payment manager, and settings-only accounting-period viewer.
- [ ] Test narrow mobile width without horizontal page overflow; verify long IDs/references wrap safely.
- [ ] Confirm concurrent/duplicate submissions return a useful server error and do not create duplicate payment records.
- [ ] After Phases 25, 24 and 23 are resolved: run the remaining agreed browser checklist, then build/type validation and review all errors before marking Phase 28 GREEN. Phase 28 acceptance began at the user's direction; this does not close those earlier phases.

## Current implementation record

- [ ] Expense API/UI routes, form, register, detail workflow, payment register/detail, finance options, location access, partial expense payment handling and sidebar entries are implemented in the working tree.
- [ ] Browser walkthrough and real backend verification are in progress. 28.1 filter composition/pagination is GREEN; permission-sensitive empty-state visibility and all later checks remain open.
- [ ] Phase 28 is not GREEN yet.

## Collections addendum (debt reminders — receivables side)

- [ ] New `/dashboard/collections` workspace under Finance nav: debtor aging (current/30/60/90/120+), recommendations engine, reminder history, automation settings.
- [ ] Debt source of truth: `DebtCalculationService` recomputes invoice balances from payments + returns + refunds; customer debt = opening balance + open invoice balances.
- [ ] Manual + bulk SMS/email reminders via existing notification outbox; scheduled automation hourly with working-hours/weekend/cap/cooldown safeguards.
- [ ] Acceptance pending — see `COLLECTIONS-DEBT-REMINDERS-CHECKLIST.md`.
