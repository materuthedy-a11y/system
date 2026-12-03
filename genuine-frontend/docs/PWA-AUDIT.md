# PWA — Deep Audit

> **Superseded 04/12/2026.** This audit did not cover `lib/offlineCache.ts` (a localStorage API cache that kept products/customers/suppliers/inventory per business across logouts — removed) or the offline sales/payment queue (payments are now online-only). Current behaviour, policy and recovery steps: [PWA-OPERATIONS.md](PWA-OPERATIONS.md); acceptance evidence: [PHASE30-PWA-CHECKLIST.md](PHASE30-PWA-CHECKLIST.md).

Scope: `public/sw.js`, `app/manifest.ts`, `components/pwa/PWAExperience.tsx`,
`components/pwa/PwaThemeColor.tsx`, `lib/pwa/offlinePurchaseDrafts.ts`,
`public/offline.html`, `app/offline/page.tsx`.

## What's solid

- **SW caching is correctly conservative**: only `GET`, same-origin, never
  `/api/`, auth pages excluded, business data never cached. Navigation is
  network-first with `offline.html` fallback. Legacy cache cleanup works.
- **Offline drafts**: IndexedDB per user+business, idempotency keys,
  explicit sync-only-when-online, no auto-queue of mutations. Correct
  financial-safety posture.
- **Update flow**: `updatefound` → waiting worker → `ACTIVATE_UPDATE`
  message → `skipWaiting` → `controllerchange` reload. Hourly `update()`.
- **Install UX**: `beforeinstallprompt` captured, 7-day dismissal,
  iOS help fallback, standalone detection.
- **offline.html**: fully self-contained (inline CSS/SVG, no external
  assets) — correct choice for SW precache.

## Problems found

### High

- **P1. `PwaThemeColor` uses stale palette.** `DARK_THEME_COLOR = '#111719'`
  — the old green-teal canvas. New dark canvas is `#141519`. Also ignores
  photo/glass mode entirely: in glass mode the browser chrome stays dark
  charcoal while the app is photo-tinted. Fix: read `--surface-0`/canvas
  token or map all 3 themes (light `#f0f2ee`, dark `#141519`, glass `#0b0d10`).
- **P2. `manifest.ts` colors are stale + single-theme.**
  `theme_color`/`background_color` = `#f3efe6` (old cream). Should be
  `#f0f2ee` to match `--app-canvas`. Manifest can't vary by theme, but the
  value should at least match light canvas.
- **P3. SW precache may 404.** `PRECACHE_URLS` references
  `/MIZANIA_BRAND_PACKAGE/...` paths — if any icon path is wrong,
  `cache.addAll` rejects and **install fails entirely** (no partial
  precache). Verify all 5 paths exist in `public/`.

### Medium

- **P4. `offline.html` theme-color is `#101210`** — yet another dark
  shade, inconsistent with `#141519`/`#0b0d10`. It's standalone (fine),
  but should match the dark canvas for cohesion.
- **P5. `app/offline/page.tsx` is dead code in practice** — SW serves
  `offline.html` (static), not this Next page. It only renders if a user
  navigates to `/offline` directly while online. Its dark palette is also
  stale (`#111214`, `#191a1b`, gold `#d7ae45` accents). Either keep as
  branded route (fine) or remove; not a bug, but it's unmaintained surface.
- **P6. No `id` on IndexedDB drafts beyond keyPath** — fine. But drafts
  have no expiry: a draft saved months ago still syncs. Consider a
  `createdAt` TTL warning or max-age note in UI (UX, not bug).
- **P7. `updateInterval` hourly `registered.update()`** — reasonable, but
  on metered connections this hits the network hourly even when idle.
  Could gate on `navigator.connection?.saveData` or visibility.

### Low / polish

- **P8. Banner stacking**: offline toast (z-85), drafts (z-86), install
  (z-84), update (z-84) — up to 4 fixed banners can stack on mobile.
  No collision logic; on small screens they overlap.
- **P9. `sw.js` has no `navigationPreload`** — minor perf, optional.
- **P10. `manifest.ts` shortcuts lack `description`** — optional.
- **P11. `PWAExperience` registers SW only in `useEffect`** — fine, but
  no registration on login page? It mounts globally (check layout) —
  verify it renders on all pages incl. auth.
- **P12. Draft sync is sequential** — correct for idempotency; fine.

## Recommendations (priority order)

1. ✅ **Fix theme colors** — `PwaThemeColor` now handles all 3 themes
   (`#f0f2ee`/`#141519`/`#0b0d10` via `data-photo-theme` observer);
   `manifest.ts` → `#f0f2ee`; `offline.html` → `#141519`.
2. ✅ **Precache paths verified** — all 5 exist; `CACHE_NAME` bumped to v4.
3. ✅ **Banner collision fixed** — offline/drafts/install/iOS banners get
   dynamic stacked `bottom` offsets (5.5rem steps).
4. ✅ **saveData-aware updates** — hourly `update()` skipped when
   `connection.saveData` or tab hidden. `navigationPreload` enabled.
5. ✅ **offline page palette** — dark surfaces updated to new canvas
   (`#141519`/`#1c1f24`), primary button → brand accent.
6. ⏳ Optional remaining: draft TTL note (P6), manifest shortcut
   descriptions (P10).
