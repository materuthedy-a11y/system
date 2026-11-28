# Glass / Photo Theme — DEEP Audit (round 2)

Supersedes round-1 findings. Scope: every surface that renders under
`html.dark[data-photo-theme="true"]`.

## Architecture (current)

- `body::before` — photo + heavy dim (unyama), z -1
- `body::after` — blurred/saturated ambient copy, opacity .6, z -1
- Glass cards: `rgb(28 31 36 / --photo-glass-opacity)` + backdrop blur
- aside/header/dialog: same pattern, opacity .82, heavier blur
- Opacity slider: 55–98% via `--photo-glass-opacity` (ThemeToggle)

## DEEP findings

### Critical

- **G-A. Glass selector only matches `rounded-2xl`** — but the codebase uses
  `rounded-xl` (425×), `rounded-lg` (212×), `rounded-2xl` (148×), `rounded-md`
  (71×). ~75% of card-like surfaces never receive glass → photo mode looks
  patchy: some cards frosted, most opaque charcoal.
- **G-B. Floating UI is opaque.** `role="menu"` popovers (layout account menu,
  location menu), radix dropdowns, toasts (`AppToaster` surface-1), tooltips —
  all render solid `--surface-1` → they block the photo entirely and look
  like dark-mode islands inside glass mode.
- **G-C. No `prefers-reduced-transparency` fallback.** Users with vestibular/
  transparency sensitivity get blur+translucency with no opt-out.

### Medium

- **G-D. Inputs/selects stay fully opaque** (`html.dark input` rules) — safe
  for readability, but fields inside glass cards create hard dark boxes.
  Acceptable; consider `surface-1 @ 92%` later.
- **G-E. Tables/lists inside glass cards** inherit card bg — OK. But table
  header rows with own `bg-[#...]` classes → dark remaps make them opaque
  `surface-0/2` strips inside frosted cards (visible seams).
- **G-F. Ambient layer always on** even with no photo → fallback gradient
  gets blurred too (fine, subtle). At opacity 98% glass ≈ opaque — ambient
  wasted GPU but harmless.
- **G-G. `backdrop-filter` on many cards** — GPU cost on low-end devices;
  acceptable for dashboard scale, note for mobile QA.

### Verified OK

- z-index layering (::before/::after both -1, content above)
- Photo pipeline: 12MB cap → canvas resize ≤1920px → WebP ≤1.5MB → localStorage
- EXIF orientation: `Image`+canvas respects it in modern browsers
- PNG transparency: WebP keeps alpha; transparent areas show dark body bg — fine
- Slider extremes bounded 55–98 in JS and CSS clamp
- Scrollbars, selection, focus rings inherit dark tokens — consistent

## Fix plan (round 2)

- [x] G2-A. Glass selector widened: `[class*="rounded-"]` (was `rounded-2xl`
      only) + surface/var patterns — covers xl/lg/2xl/md cards.
- [x] G2-B. Floating UI glass added: `[role="menu"]`, `[role="listbox"]`,
      radix popper, sonner/toast → glass @ ≥0.88 opacity + blur(24px).
- [x] G2-C. `@media (prefers-reduced-transparency: reduce)` → ambient layer
      off, backdrop-filter none, surfaces ~0.97 opaque.
- [x] G2-D. `thead/tr/th` → translucent `rgb(28 31 36 / .55)` in photo mode.
- [ ] G2-E. Visual QA on port 3000: slider 55/98, busy photo, mobile —
      **needs running frontend**.
