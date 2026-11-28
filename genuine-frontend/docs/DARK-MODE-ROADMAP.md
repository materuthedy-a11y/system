# Dark Mode Completion Roadmap

Goal: pro-grade dark mode (and photo-glass) across the entire app while keeping
the brand identity (charcoal + Mizania orange `#ff7600`/`#ffad66`, emerald
positive actions, gold reserved for highlights).

## Audit findings (2026-11-28)

- `globals.css` = 1,371 lines; ~600 lines are `!important` + `[class*="#hex"]`
  attribute hacks retrofitting dark mode onto light-hardcoded markup.
- 3,616 hardcoded hex colors across `app/` + `components/`; only 958 `dark:`
  variants. Pages with **0 `dark:` variants** rely 100% on the CSS hacks —
  any class pattern not yet seen renders light colors on dark surfaces.
- Dark palette is green-teal tinted (`#111719` / `#1a2427` / `#3d4941`) with 5
  competing accents (orange, gold, emerald, blue `#1D5DB5`, teal) → muddy,
  inconsistent "yellowish" look.
- Fonts are fine: Inter Variable bundled locally.
- Tailwind config colors are literal hex (not CSS vars) → cannot adapt.
- Theme system: `next-themes` (light/dark) + `data-photo-theme` glass overlay
  with per-device photo + opacity slider. Business default theme exists in
  Settings (SYSTEM/LIGHT/DARK) but has no glass option.

## Guiding rules for every phase

1. Never add new hardcoded hex colors in `.tsx` — use tokens/utilities.
2. Semantic colors only: surfaces, text, borders, accent, status (success/
   warning/danger/info). Brand orange stays the single primary accent.
3. Every change must look correct in **light, dark, AND photo-glass**.
4. Verify contrast ≥ WCAG AA (4.5:1 text, 3:1 large text/UI).
5. Delete obsolete `[class*="#..."]` hack rules once a page migrates.

---

## Phase 0 — Foundation (do first, unlocks everything) ✅ DONE 2026-11-28

- [x] 0.1 Define semantic tokens in `globals.css` `:root` / `html.dark` /
      `[data-photo-theme]`: `--surface-0..3`, `--text-1..3`, `--border-*`,
      `--accent`, `--accent-soft`, status tokens.
- [x] 0.2 Retune dark palette: neutral charcoal (remove green-teal tint),
      one accent strategy, consistent border radius/shadow language.
- [x] 0.3 Point `tailwind.config.ts` semantic colors at the CSS vars.
      (Also fixed latent bug: `--radius` was never defined → `rounded-lg/md/sm`
      silently broken; now `--radius: 0.75rem`.)
- [x] 0.4 Add shared utilities in `@layer components`: `.ui-page`, `.ui-card`,
      `.ui-surface-2/3`, `.ui-text-1/2/3`, `.ui-border-1/2`.
- [x] 0.5 Form controls: dark `--field-*` tokens now reference semantic vars;
      photo-theme inherits dark fields (unchanged behavior).

## Phase 1 — App shell + shared components ✅ DONE 2026-11-28

- [x] 1.1 `app/dashboard/layout.tsx` — sidebar, header, nav migrated to
      `--surface-*`/`--text-*`/`--border-*` vars (canvas, sidebar, header,
      location menu, account menu, logout dialog, avatar initials chip).
- [x] 1.2 `components/ui/*` — ThemeToggle, EmptyState, AppToaster (icon chips
      now theme-aware), NotificationBadge, signed-change helper.
- [x] 1.3 `components/dashboard/DashboardWidgets.tsx` — panels → surface-1,
      chart gridlines → `var(--border-1)`, divide colors → border-1,
      warning note → warning tokens.
- [x] 1.4 `components/ui/forms/*` — verified: token-driven via `.ui-field`
      + `--field-*` vars, no changes needed.
- [x] 1.5 SVG/chart audit for shared widgets done; per-page SVG charts are
      handled in Phase 3 with each page.

## Phase 2 — Worst-offender pages (hex count, zero `dark:` coverage) ✅ DONE

All 16 files migrated to semantic tokens (`var(--text-*)`, `var(--border-*)`,
`var(--surface-*)`, `var(--accent-*)`, `var(--brand-charcoal)`). Semantic
status/brand colors intentionally kept (covered by globals.css remaps).
`tsc --noEmit` clean after migration.

| # | Page / component | Status |
|---|------------------|--------|
| 1 | `app/dashboard/products/page.tsx` | ✅ migrated |
| 2 | `app/dashboard/products/catalogs/page.tsx` | ✅ migrated |
| 3 | `app/dashboard/products/[id]/page.tsx` | ✅ migrated |
| 4 | `components/products/ProductForm.tsx` | ✅ migrated |
| 5 | `components/products/ProductImages.tsx` | ✅ migrated |
| 6 | `app/dashboard/purchases/page.tsx` | ✅ migrated |
| 7 | `app/dashboard/purchases/orders/[id]/page.tsx` | ✅ migrated |
| 8 | `app/dashboard/purchases/orders/new/page.tsx` | ✅ migrated |
| 9 | `app/dashboard/purchases/orders/[id]/edit/page.tsx` | ✅ migrated |
| 10 | `app/dashboard/purchases/grn/[id]/page.tsx` | ✅ migrated |
| 11 | `app/dashboard/sales/invoices/page.tsx` | ✅ migrated |
| 12 | `app/dashboard/sales/invoices/[id]/page.tsx` | ✅ migrated |
| 13 | `app/dashboard/sales/invoices/new/page.tsx` | ✅ migrated |
| 14 | `app/dashboard/sales/invoices/[id]/edit/page.tsx` | ✅ migrated |
| 15 | `app/dashboard/sales/returns/page.tsx` + `new` | ✅ migrated |
| 16 | `components/sales/SalesPrimitives.tsx` | ✅ migrated |

## Phase 3 — Core modules (medium coverage, verify + polish) ✅ DONE

- [x] 3.1 Dashboard home `app/dashboard/page.tsx` — migrated to tokens
- [x] 3.2 Reports `app/dashboard/reports/page.tsx` — migrated (incl. chart SVG)
- [x] 3.3 Intelligence `app/dashboard/intelligence/page.tsx` — migrated
- [x] 3.4 Inventory module: `InventoryDashboard`, `InventoryDetail`,
      `InventoryPrimitives`, `InventoryReports`, `InventoryQueue`,
      `ReorderLevels`, `InventoryCreateForm` — all migrated
- [x] 3.5 Finance: `PaymentsFinancePage`, `PaymentDetailPage` — migrated
- [x] 3.6 Expenses: `ExpensesListPage`, `ExpenseDetailPage`, `ExpenseForm`,
      `expenses/[id]/edit` — migrated
- [x] 3.7 Customers: `customers/page`, `[id]`, `new`, `[id]/edit`,
      `CustomerForm`, `CustomerPhoto`, `ImportCustomersModal` — migrated
- [x] 3.8 Suppliers: `SuppliersPage`, `[id]`, `new`, `[id]/edit`,
      `SupplierForm`, `ImportSuppliersModal` — migrated
- [x] 3.9 Sales invoices list/detail — already migrated in Phase 2
- [x] 3.10 Settings: `SettingsPage`, `AccessManagement`, `ExchangeRatesPanel` —
      migrated; `settings/*` subpages verified (use shared components)
- [x] 3.11 Notifications page + providers, Activity, Audit log, Security,
      Help/Feedback — all migrated
- [x] 3.12 Uliza (AI chat): `uliza/page`, `FloatingUliza`, `ChatMessageContent`,
      `AskAttachmentPicker` — migrated
- [x] Extra: `ThemeToggle` — photo upload/opacity controls now visible only in
      Photo-glass mode; `tsc --noEmit` clean

## Phase 4 — Auth, edge & system pages ✅ DONE

- [x] 4.1 Auth: `login`, `register`, `forgot-password`, `reset-password`,
      `AuthLeftPanel`, `AuthFrame`, `AuthPhotoStoryCard`,
      `SessionTimeoutGuard`, `AuthLoadingOverlay` — neutrals migrated;
      brand gradients/photo card kept intentionally
- [x] 4.2 `app/page.tsx` (clean), `offline`, `error`, `global-error`,
      `not-found`, `PWAExperience`, `PwaThemeColor` (clean),
      `RouteTransitionOverlay` (clean) — migrated/verified
- [x] `tsc --noEmit` clean after Phase 4

## Phase 5 — Contrast & polish pass (all pages)

- [ ] 5.1 Automated contrast spot-checks on key surfaces (canvas, cards,
      muted text, accent text, status chips) in all 3 themes.
- [ ] 5.2 Photo-glass: verify opacity slider extremes (55% / 98%), image
      fallback gradient, dialog/sidebar/header blur.
- [ ] 5.3 Focus rings, scrollbars, selections, placeholders per theme.
- [ ] 5.4 Print styles unaffected; `prefers-reduced-motion` respected.

## Phase 6 — Cleanup & guardrails (in progress)

- [ ] 6.1 Remove dead `[class*="#..."]` override blocks from `globals.css`
      as each page migrates — **deferred until Phase 5 visual QA**; the
      hacks still protect the ~500 intentionally-kept semantic hex colors.
- [ ] 6.2 Shrink `globals.css` toward token + component layers only.
- [x] 6.3 Lint guard added: `scripts/check-theme-colors.mjs` +
      `pnpm theme-check` (non-strict by default; `--strict` for CI).
      Baseline: ~762 intentional semantic/status hex classes remain —
      migrate to `--danger-soft`/`--warning-soft`/etc. during Phase 5 polish.
- [ ] 6.4 Decide: add "Glass" to business default theme options in Settings
      (currently SYSTEM/LIGHT/DARK only) — **needs user decision**.
- [ ] 6.5 Final visual QA pass on real device + desktop, all 3 themes.

## Suggested execution order (TL;DR)

1. Phase 0 (tokens + palette) — ~foundation
2. Phase 1 (shell + shared UI) — every page benefits immediately
3. Phase 2 top 6 (products + purchases) — worst visible breakage
4. Phase 3 modules in traffic order
5. Phase 4 auth/edge
6. Phase 5–6 polish + cleanup
