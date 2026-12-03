# Mizania PWA — release notes, operations and recovery

Last updated: 04/12/2026 (Phase 30 acceptance). Acceptance evidence: [PHASE30-PWA-CHECKLIST.md](PHASE30-PWA-CHECKLIST.md).

## 1. What the PWA does (release notes)

**Supported**

- Installable web app (manifest, Mizania icons, standalone display, shortcuts to Dashboard and Purchases). iOS/iPadOS shows “Add to Home Screen” guidance instead of an install button.
- App-shell service worker (`/sw.js`, cache `mizania-shell-v<N>`). It caches only same-origin static build files, brand icons, the manifest and `offline.html`.
- Offline navigation shows the Mizania offline page. No business page or business data is shown offline.
- Explicitly saved **purchase-order DRAFTs** and **sales-invoice DRAFTs** stay on the device (IndexedDB) when there is no connection. The user sends them with **Sync now**; the server creates DRAFT records only and re-checks permissions, prices, stock rules and idempotency.
- User-confirmed updates: “A Mizania update is ready” with **Update** (reloads once) or **Later** (keeps the current version for this browser session).

**Not supported (by design)**

- No offline business data: products, customers, suppliers, inventory, finance, reports and notifications need a connection. No API response is stored in CacheStorage or localStorage.
- Payments, approvals, receipts, returns, stock changes and every other mutation are online-only and are never queued or replayed.
- No push notifications, no Background Sync, no Periodic Sync, no share target.
- A first visit while offline (no worker installed yet) shows the browser's own offline page; nothing can be served before the worker is installed.

Do not describe the PWA as “100% complete”, “offline-first” or “production-ready” until the open items in the Phase 30 checklist (installed app on devices, production HTTPS deployment) are accepted.

### Supported browsers and fallbacks

| Browser | Install | Offline page + drafts | Fallback when a feature is missing |
| --- | --- | --- | --- |
| Chrome / Edge desktop | Install button (`beforeinstallprompt`) | Yes | — |
| Chrome Android, Samsung Internet | Install button / browser menu | Yes | — |
| Safari iOS / iPadOS 16.4+ | Manual: Share → Add to Home Screen (guidance shown, no dead button) | Yes | — |
| Firefox desktop | No install (works as a normal website) | Yes | Install banner never appears |
| Firefox Android | Browser menu → Install | Yes | — |
| Any browser without IndexedDB / private mode with storage blocked | — | Online use only | Offline save shows “Offline storage is not available in this browser” and nothing is saved |
| Any browser without Web Locks | — | Yes | Sync still runs; duplicates are prevented by server idempotency keys |

Push, Background Sync and Periodic Sync are not used on any browser.

## 2. Offline draft policy

| Rule | Value |
| --- | --- |
| Storage | IndexedDB `genuine-offline-work` v2, stores `purchase-drafts`, `sale-drafts`, `payment-drafts` (legacy, read/discard only) |
| Partition | Each record carries `userId` + `businessId`; only the signed-in user of that business can list or sync it |
| Key | The draft's idempotency key (UUID); replaying the same key returns the same server record |
| Limit | 25 drafts per type per user and business; the 26th save is refused with a message |
| Stale | Older than 7 days: labelled “check prices and stock before syncing” |
| Expired | Older than 30 days: not sent; the user discards it and creates a new one |
| Retryable failure | No connection, timeout, 401, 429, 5xx → sync stops, drafts stay |
| Permanent failure | 400/403/404/409/422 → the draft stays with “Rejected by the server: …”; other drafts continue |
| Deletion | Only after a confirmed server success or a user-confirmed Discard; nothing is purged silently |
| Concurrency | Sync runs under the Web Lock `mizania-offline-sync`, one tab at a time, re-reading records inside the lock |
| Contents | Only the create request body; no tokens, cookies or headers |

Sign-out removes the cached user and business date settings and hides the previous user's drafts immediately. Drafts stay on the device for that user; they are not visible to or syncable by anyone else.

## 3. Headers and caching

- Backend: every API response defaults to `Cache-Control: private, no-store, max-age=0, must-revalidate` (`genuine-backend/src/main.ts`). Product images (`private, max-age=3600`) and the avatar (`private, max-age=300`) set their own header.
- Frontend (`next.config.js`): `Content-Security-Policy` (self-only scripts/connections, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy` (camera, microphone, geolocation, payment, usb disabled). `/sw.js` is `no-store` with `Service-Worker-Allowed: /`.
- Service workers need HTTPS in production (localhost is the only HTTP exception). Check the deployed headers with `curl -I https://<domain>/login` and `curl -I https://<domain>/api/v1/health`.

## 4. Releasing a worker change

1. Change `public/sw.js` or any file in `PRECACHE_URLS` → bump `CACHE_NAME` (`mizania-shell-vN`).
2. Every `PRECACHE_URLS` entry must return 200. If one is missing, the new worker's install fails, its cache is deleted, and the previous version keeps running (verified 04/12/2026).
3. After deploy: open the app, wait for “A Mizania update is ready”, press **Update**, confirm `caches.keys()` lists only the new version.

## 5. Rollback and recovery

- **Bad app release:** redeploy the previous build with a **higher** `CACHE_NAME` (never reuse an old number). Clients receive it as a normal update.
- **Broken worker (emergency kill switch):** deploy this as `/sw.js`, then remove it after clients have updated:

  ```js
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (event) => event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('mizania-shell-') || name.startsWith('genuine-shell-')) await caches.delete(name);
    await self.registration.unregister();
    for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url);
  })()));
  ```

  This does **not** touch IndexedDB, so saved drafts survive.
- **One user's device:** browser site settings → clear “Cached images and files” for the domain (keeps drafts), or DevTools → Application → Service workers → Unregister. Only “Clear site data / storage” deletes saved drafts; ask the user to sync or note their drafts first.
- **IndexedDB schema:** only additive upgrades are allowed (new stores/indexes in `lib/pwa/offlineDb.ts`, bump `OFFLINE_DB_VERSION`). Browsers cannot downgrade a database: a rolled-back build that opens an older version gets `VersionError`. So keep the schema code and version in every later release, and never ship a lower `OFFLINE_DB_VERSION`.

## 6. Monitoring (current state)

There is no client telemetry service in this project, so worker registration/update failures, sync failure classes and queue age are **not** reported centrally yet. Until one is chosen, support relies on:

- what the user sees (update prompt, “Rejected by the server: …”, stale/expired labels, sync error banner);
- server logs for the create endpoints (`POST /api/v1/sales/invoices`, `POST /api/v1/purchases/orders`) and their idempotency records.

Any future telemetry must not send tokens, request bodies, customer data or draft contents (counts, ages, status codes and error classes only).
