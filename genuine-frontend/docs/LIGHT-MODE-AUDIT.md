# Light Mode — DEEP Audit (page-by-page, round 2)

Supersedes round-1 doc findings. Scope: every dashboard page + shared
components under the light theme (`:root` tokens + `html:not(.dark)`
overrides).

## Metrics

- `bg-white` usages in tsx: **341** — all routed through cream-card rule
  (`#fbf7eb` + `var(--border-2)`) or semantic remaps.
- `text-white` without `dark:` prefix: **106** — audited: all sit on colored
  fills (`brand-charcoal` buttons, gradients, dark overlays, status chips).
  No invisible-text bugs found.
- `html:not(.dark)` override rules: **71** — still protecting unmigrated
  hex classes; Phase 6 prunes dead ones.

## Page-by-page status

| Area | Files | Status |
|------|-------|--------|
| Shell (layout, header, sidebar, menus) | `app/dashboard/layout.tsx` | ✅ tokens; gold divider `dark:` only; avatar chip tokenized |
| Dashboard home | `app/dashboard/page.tsx` | ✅ migrated |
| Products (list/catalogs/[id]/form/images/import) | 6 files | ✅ migrated; import modal semantic colors kept |
| Purchases (list/orders/new/[id]/edit/grn) | 5 files | ✅ migrated; gold offline-draft notice = intentional highlight |
| Sales (invoices ×4, returns ×2, primitives) | 7 files | ✅ migrated |
| Inventory (7 components + 12 subpages) | 19 files | ✅ migrated; subpages were already clean |
| Reports | `reports/page.tsx` | ✅ migrated; chart bars gold gradient = brand data-viz; refresh btn → accent |
| Intelligence | `intelligence/page.tsx` | ✅ migrated; sky/emerald chips semantic |
| Finance (payments list/detail) | 2 files | ✅ migrated |
| Expenses (list/detail/form/edit) | 4 files | ✅ migrated |
| Customers (4 pages + 3 components) | 7 files | ✅ migrated |
| Suppliers (4 files + 2 pages) | 6 files | ✅ migrated |
| Settings (page/access/exchange + subpages) | 3+ files | ✅ migrated |
| Notifications / Activity / Audit / Security | 4 files | ✅ migrated |
| Help & Feedback | `help-feedback/page.tsx` | ✅ migrated; status tint cards semantic |
| Uliza AI (page + 3 components) | 4 files | ✅ migrated |
| Auth (login/register/forgot/reset + 6 components) | 10 files | ✅ brand gradients kept; neutrals tokenized |
| Edge (error/global-error/not-found/offline/PWA) | 6 files | ✅ migrated; PWA gold borders = install-highlight intent |

## Issues found & fixed this round

- ✅ `--text-3` `#73766f`→`#6b6e66` — was 4.0–4.3:1, now ≥4.5:1 AA
- ✅ Card gold border `#dfbd55`→`var(--border-2)` — "jau" edge removed
- ✅ Brand orange labels restored to `var(--accent-strong)` (were forced emerald)
- ✅ All refresh buttons unified → `var(--accent)` via `button:has(.lucide-refresh-cw)`

## Remaining (intentional / needs QA)

- **Gold accents kept by design**: chart gradients (`#a98220→#e3c46c`),
  PWA install banners, offline-draft notice, auth loader stroke, sidebar
  dark divider — these are brand *highlights*, not surface borders.
- **Cream card vs canvas** (`#fbf7eb` vs `#f0f2ee`, ~4% delta) — cards rely
  on shadow for separation; verify on real display (L4).
- **71 light overrides** — dead-code candidates once Phase 6 removes the
  hex classes they protect.
- **Phase 5 spot-checks**: status chips (`success-soft` etc.), accent-soft
  surfaces, placeholder contrast — needs running app.

## Light-mode execution phases (page-by-page)

Mirrors the dark roadmap — code migration is done; these phases are
per-page *visual* passes once the frontend is running on :3000.

- [ ] **LP1 — Shell & home**: layout/sidebar/header, dashboard home widgets,
      cream card separation, gold accents review.
- [ ] **LP2 — Catalog**: products list/catalogs/[id]/form/images,
      import modal — form fields, image frames, status chips.
- [ ] **LP3 — Trade docs**: purchases (list/orders/grn), sales
      (invoices/returns) — tables, totals rows, print-ish layouts.
- [ ] **LP4 — Inventory**: dashboard/detail/primitives/queue/reports/
      reorder/create-form + all subpages — stock status colors, bars.
- [ ] **LP5 — Money**: finance payments, expenses, reports charts,
      intelligence — currency tables, chart tooltips, KPI cards.
- [ ] **LP6 — Parties**: customers, suppliers — photo frames, import
      modals, detail layouts.
- [ ] **LP7 — System**: settings subpages, notifications, activity,
      audit, security, help-feedback, uliza chat bubbles.
- [ ] **LP8 — Auth & edge**: login/register/forgot/reset, offline,
      error pages, PWA banners — brand gradients on light.
- [ ] **LP9 — Polish**: placeholders, focus rings, scrollbars, selection,
      reduced-motion, print preview.

Per page: check surfaces/borders/text contrast, status chip legibility,
hover states, empty states, loading skeletons — fix anything off-token
immediately and note it here.
