# Phases 27, 29 and 30 — Implementation and acceptance checklist

**Code state:** Implementation is present for the items marked `[x]` under implementation. **Browser/device acceptance is in progress:** Phase 27 tests 27.1 and 27.2 are green; all other acceptance checks remain open until observed and recorded below.

**Order:** Per the user's current direction, Phase 27 acceptance has started after Phase 24's remaining blocked coverage was recorded for Round 2. Test Phase 27 one numbered item at a time; do not proceed past a failed item. Continue with Phases 28, 29, 30, 31 and 32 in sequence after Phase 27. Phase 28's detailed combined checklist is [PHASE28-EXPENSES-PAYMENTS-FINANCE-CHECKLIST.md](PHASE28-EXPENSES-PAYMENTS-FINANCE-CHECKLIST.md). Phase 30's detailed PWA matrix is [PHASE30-PWA-CHECKLIST.md](genuine-frontend/docs/PHASE30-PWA-CHECKLIST.md). Phase 31's role and authorization matrix is [PHASE31-PERMISSIONS-AUTHORIZATION-CHECKLIST.md](PHASE31-PERMISSIONS-AUTHORIZATION-CHECKLIST.md). Phase 32's audit trail and business history matrix is [PHASE32-AUDIT-TRAIL-CHECKLIST.md](PHASE32-AUDIT-TRAIL-CHECKLIST.md).

## Rules for acceptance

1. Run one numbered test at a time in the order below. Use isolated business records and note the account permission, browser/device, and expected server-side result.
2. A source review, migration file, build, or API response seen outside the UI is implementation evidence, not browser acceptance evidence.
3. On a failure, stop at that item, capture the result, fix it, and repeat the same item before moving on.
4. Never mark an item green from memory or from a pasted code section. Record the observed result and date.
5. Do not send real email/SMS or enter production provider credentials during local acceptance. Use a controlled test provider/account if that test is authorized.
6. Do not skip a test because its data is missing. Create isolated QA fixtures when needed, record what was created, and keep real business data unchanged.

## Phase 27 — Suppliers

### Implementation inventory

- [x] Connect the UI to the real business-scoped `/suppliers-customers/suppliers` endpoints and actual DTO field names.
- [x] Add the supplier directory with search, active/inactive/overdue filters, sort, pagination, loading/error/retry and empty states.
- [x] Add supplier creation and edit screens for required business details, phone/email validation, payment terms, opening balance on create, credit limit, optional primary contact, address and bank fields.
- [x] Add supplier profile with totals, credit utilization, monthly supplier statement, account movements, contact/address/bank details and purchase-order history linked to existing purchase order pages.
- [x] Use backend status change to deactivate/reactivate suppliers so historical purchasing records are retained.
- [x] Correct backend list sorting/pagination for overdue balances and actual last purchase dates; cap page size.
- [x] Make supplier edit and child contact/address updates atomic. Allow intentional removal of contacts and address.
- [x] Keep deletion out of the normal workflow when purchase history should be preserved; deactivate instead.

### Acceptance tests — do not mark green in advance

- [x] **27.1 GREEN — 29/11/2026, local Genuine Liquor Store, Admin User / Owner (`suppliers.view`), desktop browser 1280×800.** `/dashboard/suppliers` loaded with two records and one page (`1–2 of 2`). Rows showed `SUP-00002` ACTIVE/CASH with no purchases and TZS 0 outstanding, and `SUP-00001` ACTIVE/NET-30 with last purchase 21/11/2026 and TZS 8,172 outstanding. Page summary settled at 2 suppliers, 2 active, TZS 8,172 outstanding, matching the two rows; labels explicitly say “on this page,” not business-wide. UI-origin list GET returned 200 with total 2/page 1/limit 20 and matching payment terms/status/balances. Loading state was observed before rows appeared. Refresh returned 200 and retained the same records and summary. No supplier data was created or changed.
- [x] **27.2 GREEN — 29/11/2026, local Genuine Liquor Store, Phase 27 Supplier QA (`PH24 Inventory QA`, only `inventory.view`).** Direct navigation to `/dashboard/suppliers` displayed “Supplier access required” and explained the missing permission; no supplier records were rendered. An authenticated GET to `/api/v1/suppliers-customers/suppliers?page=1&limit=1` returned 403 with `Missing required permissions: suppliers.view`. The role and user were verified in the local UI. No supplier data was created or changed.
- [x] **27.3 GREEN — 29/11/2026, local Genuine Liquor Store, Admin User / Owner (`suppliers.view`, `suppliers.create`, `suppliers.delete`), desktop browser 1280×800.** With 21 suppliers, name, generated code `SUP-00003`, email and phone searches each resolved to `P27 Search Anchor` one record. Combining name with `Active` resolved one record; `Inactive` and unmatched searches showed the empty state. Page 1 showed `1–20 of 21`, page 2 showed `21–21 of 21`, Previous returned to page 1, and a new search reset to `Page 1 of 1`. The 19 local `P27...` fixtures had no purchase history and were deleted with confirmation; directory returned to the original 2 records with `1–2 of 2`. CSV import was reproduced with an object-row regression, fixed in the bulk-import DTO, and a later valid UI CSV created `P27 CSV Probe` as `SUP-00003`; it was deleted afterward and the list returned to 2 records.
- [x] **27.4 GREEN — 29/11/2026, local Genuine Liquor Store, Admin User / Owner (`suppliers.view`), desktop browser 1280×800.** Nineteen P27 Sort fixtures plus two original suppliers produced 21 records (`1–20 of 21`, page 2 `21–21 of 21`). Name ascending/descending and outstanding ascending/descending changed the visible page order correctly; newest ascending/descending and last-purchase ascending/descending were also observed across the two-page result. Last-purchase descending placed the existing supplier with a 21/11/2026 purchase first, while no-purchase fixtures followed; the reverse direction placed no-purchase records ahead of the original no-purchase Afya supplier. Overdue returned 20 positive-balance suppliers and reported `TZS 27,172` for the page/filter total. Afya had TZS 0 and was excluded. All 19 P27 Sort fixtures were removed with no original supplier changed; cleanup verification returned `1–2 of 2` and no P27 Sort fixtures.
- [x] **27.5 GREEN — 29/11/2026, local Genuine Liquor Store, Admin User / Owner (`suppliers.create`), desktop browser 1280×800.** Created `P27 Required Supplier` with name, valid email and phone only. It received `SUP-00003`, defaulted to `CASH` and `ACTIVE`, showed TZS 0 for credit limit/opening balance/purchases/payments/closing balance, and rendered no optional contacts/address/bank fields. The UI showed `Supplier created.` and opened `/dashboard/suppliers/77cf847e-277e-4c6b-9d10-c331cc6dd7fe`; reload preserved name, code, email, phone and defaults. The fixture was deleted and the directory returned to `1–2 of 2`.
- [x] **27.6 GREEN — 29/11/2026, local Genuine Liquor Store, Admin User / Owner (`suppliers.create`), desktop browser 1280×800.** Created `P27 Complete Supplier` with primary contact, complete Tanzania address, tax ID `P27-TAX-556`, bank name/account/SWIFT, NET-30, credit limit TZS 500,000 and opening balance TZS 250,000. Detail showed all fields, outstanding TZS 250,000, credit utilization 50.00%, opening TZS 250,000 and closing TZS 250,000 after the amount counter settled. Reload preserved the profile and statement totals. The fixture was removed and the directory returned to `1–2 of 2`.
- [x] **27.7 GREEN — 29/11/2026, local Genuine Liquor Store, Admin User / Owner (`suppliers.create`), desktop browser 1280×800.** Missing required values prevented submission. Invalid email focused the native email field and reported “Please include an '@'...”. Phone without a country code showed “Enter the phone number with a country code”. Negative credit/opening values focused the native spinbutton and reported “Value must be greater than or equal to 0.” Partial contact/address submitted inline errors: “Complete the contact person name, email and phone…” and “Complete street, city, region and postal code…” Each attempt stayed on create form and the final directory remained `1–2 of 2`; no P27 Invalid Supplier was created.
- [x] **27.8 GREEN — 29/11/2026, local Genuine Liquor Store, Admin User / Owner (`suppliers.create`), desktop browser 1280×800.** Duplicate name `Test Supplier Ltd` and duplicate code `SUP-00001` both returned HTTP 409 Conflict and displayed “Supplier name or code already exists.” Neither attempt remained on the directory; the supplier count stayed `1–2 of 2`. `Test Supplier Ltd` was re-opened unchanged at `SUP-00001`, NET-30, supplier email/phone and TZS 8,172 closing balance.
- [x] **27.9 GREEN — 30/11/2026, local Genuine Liquor Store, Admin User / Owner (`suppliers.edit`), desktop browser.** Edited `P27 Edit Supplier` contact, address and bank fields, then reloaded and verified the new values. The first deliberate clear exposed a source bug: empty bank strings were converted to `undefined`, so the backend kept the old bank values. The supplier edit form now sends empty strings for cleared bank fields; saving again and reopening the detail showed bank name/account/SWIFT, address and contacts cleared. A partial-contact update with a simultaneous supplier-name change displayed the validation error and the saved supplier name remained unchanged. After confirming opening balance 0 and no purchase/account history, deleted only the P27 fixture; directory returned to `1–2 of 2`.
- [x] **27.10 GREEN — 30/11/2026, local Genuine Liquor Store, QA user Juma Doja (`materugervas6`), Main Warehouse; `purchases.view` and `suppliers.view`, no `suppliers.edit`.** Supplier directory showed no create/edit/status actions. `Test Supplier Ltd` detail loaded with statement and purchase history, but no supplier-edit action; the visible “New purchase order” action is separate. The previously recorded direct PATCH returned 403 `Missing required permissions: suppliers.edit`; no supplier data changed.
- [x] **27.11 GREEN — 01/12/2026, local Genuine Liquor Store, Owner.** Created dedicated `P27 History QA 20261201` (`SUP-00003`) and draft `PH25-PO-202612-00001` for one Water 1.5L, total TZS 613.50; no goods were received and no payment was recorded. Deactivation and reactivation both persisted after reload, and the linked purchase-order row remained visible in supplier history through both transitions. The active supplier appeared in the new-order selector; while inactive it was absent. The creator could not approve their own order (403 separation-of-duties rule), so approval was not bypassed. The draft was cancelled with a QA-cleanup reason; after reload the supplier remained INACTIVE and the CANCELLED order remained visible in its history. Retained the inactive QA supplier and cancelled order as auditable test records; supplier directory now has one additional inactive QA fixture.
- [x] **27.12 GREEN — 01/12/2026, local Genuine Liquor Store, Owner.** Opened a well-formed nonexistent supplier UUID and the existing Business B `PH19 Tenant B Supplier` ID while signed into Genuine Liquor Store. Both returned the same generic 404 `Supplier not found`; detail, statement and supplier-order requests returned 404, and neither response exposed supplier name, code, contacts or account data. The error page provided a working `Retry` button; retry repeated the request and retained the actionable error state. No supplier data was changed.
- [x] **27.13 GREEN — 01/12/2026, local Genuine Liquor Store, Owner, existing `Test Supplier Ltd` (`SUP-00001`).** Compared the November 2026 statement with the existing records without changing them: Opening TZS 0, Purchases TZS 10,772 across six eligible orders, Payments TZS 1,700 across two recorded payments, approved Returns TZS 900, Closing TZS 8,172. All nine movement rows showed the expected order/payment/return references and amounts; DRAFT and CANCELLED orders were excluded. Changing to December showed Opening TZS 8,172, no movements, Purchases/Payments/Returns TZS 0 and Closing TZS 8,172. Values matched the read-only database baseline.
- [x] **27.14 GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** Opened `PH25-PO-202611-00003` from `Test Supplier Ltd` history; the detail matched the PO, supplier, Main Warehouse location and FULLY_RECEIVED status. `Afya Foods Limited` showed the expected “No purchase orders recorded” state. Added supplier-history Previous/Next controls and visible counts after confirming the page-1-only truncation. The live business had fewer than 21 orders for every supplier, so an isolated QA fixture was created through the UI for `P27 History QA 20261201` (`SUP-00003`): existing cancelled `PH25-PO-202612-00001` plus 19 draft purchase orders (`PH25-PO-202612-00003` through `00021`) around existing first draft `00002`, all with Main Warehouse, Water 1.5L, TZS 613.50, unique references and no approval, receipt, payment or stock movement. Runtime page 1 showed `Showing 1–20 of 21` with 20 draft rows, Previous disabled and Next enabled; Next opened page 2 with `Showing 21–21 of 21`, only cancelled `PH25-PO-202612-00001`, Next disabled and Previous enabled; Previous restored page 1. Retained all QA fixture orders as audit records.
- [x] **27.15 GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** Verified `P27 Aggregate Credit QA 20261202` (`SUP-00004`) with opening payable TZS 1,000, no purchases or returns, and no prior payments. Recorded one TZS 1,100 Cash supplier-account payment (`PH25-PAY-202612-00001`, reference `P27-15-OPENING-BALANCE-1100`); the confirmation stated TZS 100 would remain as supplier credit. After saving, the supplier detail showed payable TZS 0, supplier credit TZS 100, purchases TZS 0, payments TZS 1,100 and credit utilization 0.00%. December statement reconciled opening TZS 1,000 + purchases TZS 0 − payments TZS 1,100 − returns TZS 0 = closing supplier credit TZS 100. Finance ledger classified it as Supplier account, Cash, TZS 1,100, RECORDED; payment detail showed Money paid, the supplier source, reference and notes. Audit log recorded CREATE Payment with `SupplierAccount`, matching supplier/reference IDs, OUTFLOW, amount 1,100 and RECORDED status. The payment remains unreconciled; no PO was linked. Existing automated checks pass, including the guard that prevents PO overpayment.
- [x] **27.16 GREEN — 02/12/2026, local Genuine Liquor Store, Owner.** Checked supplier list, create form and detail in dark theme at mobile viewport 390×844. `documentElement`/body width matched the 382px client width on all three pages; visible form controls and detail actions stayed within viewport bounds. Created temporary `P27 Responsive QA 20261202` (`SUP-00005`) with long bank, account, address and contact values through the UI; detail showed all values wrapping without clipping, and Edit, Deactivate, Delete, Record supplier payment and New purchase order controls remained in bounds. Deleted the zero-balance/no-history fixture and verified the supplier directory returned to four records. Restored Light theme and desktop viewport 1280×800.

## Phase 29 — Notifications

### Implementation inventory

- [x] Add typed frontend API calls for the actual inbox, mark-read, preferences, delivery log, and provider configuration routes.
- [x] Add per-user/per-event in-app preferences in Prisma and migration `20261106100000_phase29_notification_preferences`.
- [x] Apply saved in-app preferences when the backend creates event notifications; default remains enabled for every supported event.
- [x] Add a user-scoped inbox, read/unread filtering, pagination, mark-read action, known related-record links and actionable error/empty states.
- [x] Add server-side inbox search, mark-all-read, per-user archive/restore and per-user inbox-entry removal without deleting the shared delivery event or other recipients' entries.
- [x] Replace the disabled header bell with an unread count and foreground polling; show a toast for newly observed unread events after the initial load.
- [x] Add personal in-app preference switches and a workspace delivery log gated by settings permissions.
- [x] Add SMTP/SendGrid and Twilio/Africa's Talking configuration forms using existing encrypted backend config routes. Secret fields are never populated from server responses and are cleared after save.
- [x] Keep external channel secrets in the backend; the UI makes clear that saving replaces the stored credentials and requires re-entry.

### Acceptance tests — do not mark green in advance

- [ ] 29.1 Apply all pending Prisma migrations to the local database and confirm the notification preference table exists; do not run seed or destructive reset commands.
- [ ] 29.2 Open `/dashboard/notifications` as two users in one business; confirm inbox contents and unread counts remain user-specific.
- [ ] 29.3 Confirm a user in a different business cannot read, mark, or infer another business's inbox/preferences by changing IDs or request parameters.
- [ ] 29.4 Load an empty inbox, populated inbox, retry after temporary API error, unread-only filter, and multiple pages.
- [ ] 29.4a Search the inbox by subject, body and event type; verify server-side matching, pagination totals and no cross-user results.
- [ ] 29.5 Mark a notification as read; verify unread count and list state update immediately and remain correct after refresh/re-login.
- [ ] 29.5a Mark all active inbox entries as read; verify archived entries are unaffected and unread count becomes zero.
- [ ] 29.5b Archive, restore, and remove one inbox entry; verify only the signed-in user's entry changes and the workspace delivery log/other recipient inboxes remain intact.
- [ ] 29.6 Verify notification references open the matching invoice, purchase order, expense or product only when the reference type supports that internal route; unknown types remain readable without a broken link.
- [ ] 29.7 Change each in-app event preference; verify reload persistence and that future event generation obeys the saved preference while default-on behavior still works for unset preferences.
- [ ] 29.8 Verify the header badge updates after initial load, on focus and by polling; initial historical notifications must not fire a burst of arrival toasts.
- [ ] 29.9 Verify badge count cap, zero state, mobile header fit, reduced motion/accessibility and dark-mode colors.
- [ ] 29.10 As a user without `settings.view`, confirm the workspace delivery log is hidden and direct requests are denied; inbox and personal preferences remain available.
- [ ] 29.11 As a user without `settings.edit`, confirm external provider forms are unavailable and direct provider writes are denied.
- [ ] 29.12 Verify delivery log status filter, counts, pagination and empty state against known notification records.
- [ ] 29.13 Verify configuration status for absent email/SMS providers; save valid local test-provider settings and confirm toast/status after reload.
- [ ] 29.14 Confirm SMTP, SendGrid, Twilio and Africa's Talking credential validation matches backend DTO requirements; invalid inputs do not replace saved credentials.
- [ ] 29.15 Inspect browser storage, DOM and GET responses: provider secrets, auth headers/tokens and credential values must not be retained or rendered after save.
- [ ] 29.16 Confirm event preferences affect only in-app events; provider delivery and its retry status remain controlled by server provider configuration/outbox, not by a fabricated browser preference.
- [ ] 29.17 Confirm email/SMS delivery with controlled test destinations only; verify pending, sent, failed and retryable states from the delivery log, without sending customer messages.
- [ ] 29.18 Confirm stale/inactive users, expired sessions, permission changes and logout stop polling and cannot use a previous account's unread count.

## Phase 30 — PWA

### Existing implementation retained and reviewed

- [x] Keep Mizania manifest, app icons, standalone metadata, responsive install prompt, iOS add-to-home-screen guidance and charcoal dark-mode theme color.
- [x] Keep the versioned service worker app shell and branded offline page; only same-origin static build/public assets are cached. API, auth, tenant data, private pages and mutations are not cached/replayed.
- [x] Keep explicit local purchase-order draft persistence in IndexedDB, scoped to signed-in user and business; manual foreground sync reuses an idempotency key and requires `purchases.create`.
- [x] Keep approvals, receipts, payments, returns, inventory changes and all other business mutations online-only. No generic mutation queue, background replay, browser push, or sensitive API-response cache is enabled.
- [x] Bump app-shell cache version so this worker refresh does not reuse the prior cache namespace.
- [x] Keep update activation user-confirmed and make the offline page explain saved-draft limits.

### Acceptance tests

- [ ] Run every numbered item in [PHASE30-PWA-CHECKLIST.md](genuine-frontend/docs/PHASE30-PWA-CHECKLIST.md) in order. It covers manifest/assets, install, worker/update lifecycle, online/offline navigation, explicit draft storage/sync, security/session isolation, accessibility, supported browser/device differences and release operations.
- [ ] Confirm the final dark-mode PWA chrome/safe-area bars are charcoal on the actual installed app, and light mode remains readable; browser-chrome color is not inferred from the page background alone.
- [ ] Confirm the browser-PWA does not claim push notifications, automatic/background sync or offline business-data access unless those features are separately specified, implemented and accepted.

## Phase 31 — Permissions and authorization

- [x] Keep Phase 31 after Phase 30 PWA in the phase plan; its rules apply as security criteria to earlier modules as well.
- [x] Add the complete role, direct-route, API, delegation, session-revocation, and create-only/view-only acceptance matrix in [PHASE31-PERMISSIONS-AUTHORIZATION-CHECKLIST.md](PHASE31-PERMISSIONS-AUTHORIZATION-CHECKLIST.md).
- [ ] Run the Phase 31 matrix after the user completes Phases 25, 24, 23, 27, 28, 29 and 30; record results in that checklist.

## Phase 32 — Audit trail and business activity history

- [x] Add a tenant-scoped audit history page/API using existing domain audit records, explicit `audit.view` / `audit.export` authorization, secret redaction, actor snapshots, auth events and denied write-attempt events.
- [x] Add the detailed Phase 32 migration, privacy, permissions, event coverage and browser acceptance matrix in [PHASE32-AUDIT-TRAIL-CHECKLIST.md](PHASE32-AUDIT-TRAIL-CHECKLIST.md).
- [ ] Apply the Phase 32 database migration and complete its full browser/API acceptance matrix after Phase 31.

## Cross-phase checks and sign-off

- [ ] Run the acceptance sequence for Phase 25 first, then Phase 24, then Phase 23, respecting each existing numbered checklist.
- [ ] Run Phase 27, Phase 28, Phase 29, Phase 30, Phase 31, and Phase 32 acceptance in that order, stopping and fixing on the first failure.
- [ ] Review cross-links: supplier → purchase order/payment/return statement; notification → linked source; provider/outbox → notification delivery status; PWA draft → purchase order DRAFT only.
- [ ] Verify all protected routes enforce backend permissions and business tenancy; hidden frontend controls alone are insufficient evidence.
- [ ] Check browser console/network, database effects, audit trail, calculations, refresh persistence and mobile/dark-mode layout for every flow that mutates data.
- [ ] Record test evidence below for each phase; leave the phase in progress if any required check is unchecked or blocked.
- [ ] Mark a phase complete only when every applicable numbered check passes and its evidence has been recorded.

## Evidence log

| Test ID | Result and observed evidence | Date | Browser/device and safe fixture identifiers |
| --- | --- | --- | --- |
| 27.1 | GREEN — two original supplier records, summary and list API matched. | 29/11/2026 | Local Genuine Liquor Store, desktop 1280×800, Owner |
| 27.2 | GREEN — supplier permission denied for the inventory-only QA role in UI and API. | 29/11/2026 | Local Genuine Liquor Store, desktop 1280×800, PH24 Inventory QA |
| 27.3 | GREEN — search/code/email/phone, status combination, empty state, pagination reset and CSV import UI; fixtures and probe cleaned up. | 29/11/2026 | Local Genuine Liquor Store, desktop 1280×800, P27 fixtures and P27 CSV Probe |
| 27.4 | GREEN — all four sorts were observed ascending and descending across 21 records; page 2 was `21–21 of 21`; overdue returned 20 rows and TZS 27,172. | 29/11/2026 | Local Genuine Liquor Store, desktop 1280×800, P27 Sort Fixture 01–19 |
| 27.5 | GREEN — required-only supplier creation, generated code/defaults, refresh persistence, toast and detail URL; fixture deleted afterward. | 29/11/2026 | Local Genuine Liquor Store, desktop 1280×800, P27 Required Supplier |
| 27.9 | GREEN — contact/address/bank edits persisted; clearing persisted after reload; partial-contact failure did not save main supplier name; fixture removed. | 30/11/2026 | Local Genuine Liquor Store, desktop, P27 Edit Supplier |
| 27.10 | GREEN — QA supplier list and detail were read-only without `suppliers.edit`; recorded direct PATCH was denied with 403 and no supplier data changed. | 30/11/2026 | Local Genuine Liquor Store, Juma Doja / materugervas6, Main Warehouse |
| 27.11 | GREEN — deactivation/reactivation persisted after reload, the linked PO remained in supplier history, and selector availability matched supplier status. QA draft was cancelled without receiving goods or recording payment; the cancelled order and inactive supplier fixture remain as auditable test data. Self-approval was denied and not bypassed. | 01/12/2026 | Local Genuine Liquor Store, desktop, P27 History QA 20261201 / PH25-PO-202612-00001 |
| 27.12 | GREEN — nonexistent and Business B supplier IDs both returned the same generic 404; no supplier data was shown. Retry repeated the request and kept the actionable error state. | 01/12/2026 | Local Genuine Liquor Store, Owner, PH19 Tenant B Supplier |
| 27.13 | GREEN — November statement totals and all nine movement references matched existing purchases/payments/approved return; December carried forward TZS 8,172 with no movements. No source transactions were changed. | 01/12/2026 | Local Genuine Liquor Store, Owner, Test Supplier Ltd / SUP-00001 |
| 27.14 | GREEN — history links and zero-order state passed; UI pagination verified with an isolated 21-order supplier fixture. Page 1 showed 1–20 of 21, page 2 showed 21–21, and Next/Previous enabled states and data were correct. Existing cancelled PO retained, 19 additional drafts created through UI, with no receipts/payments/approvals/movements. | 02/12/2026 | Local Genuine Liquor Store, Owner, P27 History QA 20261201 / SUP-00003 |
| 27.15 | GREEN — opening payable TZS 1,000 plus TZS 1,100 Cash supplier-account payment produced TZS 100 supplier credit and 0.00% utilization; statement, finance ledger, payment detail and CREATE audit event agreed. No PO linked; payment remains unreconciled. | 02/12/2026 | Local Genuine Liquor Store, Owner, P27 Aggregate Credit QA 20261202 / SUP-00004 |
| 27.16 | GREEN — list, create form and detail checked at 390×844 in dark theme; no page-level horizontal overflow or clipped long bank/contact/address values, action controls in bounds. Temporary supplier fixture deleted; original Light/1280×800 view restored. | 02/12/2026 | Local Genuine Liquor Store, Owner, P27 Responsive QA 20261202 / SUP-00005 |
