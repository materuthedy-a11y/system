// Single owner of the offline IndexedDB schema. Every module that stores offline drafts
// must open the database through this function so all callers agree on one version.
//
// Schema history:
//   v1 — purchase-drafts (explicitly saved purchase-order DRAFTs)
//   v2 — sale-drafts (explicitly saved sales-invoice DRAFTs) and payment-drafts
//        (payment-drafts is legacy: payments are online-only and are never replayed;
//        the store is kept so copies saved by older builds can be reviewed and discarded)
// Every record is keyed by its idempotency key and indexed by [userId, businessId].
//
// Retention policy (Phase 30, 1.7 / 5.5 / 6.13):
//   - at most MAX_DRAFTS_PER_STORE drafts per store for one user and business;
//   - drafts older than STALE_AFTER_MS are labelled so the user checks prices/stock;
//   - drafts older than EXPIRE_AFTER_MS are not synced and must be discarded by the user;
//   - nothing is deleted without the user (sync success or confirmed discard only).

export const OFFLINE_DB_NAME = 'genuine-offline-work';
export const OFFLINE_DB_VERSION = 2;
export const OFFLINE_STORES = ['purchase-drafts', 'sale-drafts', 'payment-drafts'] as const;
export type OfflineStore = (typeof OFFLINE_STORES)[number];

export const MAX_DRAFTS_PER_STORE = 25;
export const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
export const EXPIRE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/** Fields every stored draft has; lastError/failedAt are set when the server rejected it. */
export interface OfflineDraftBase {
  id: string;
  userId: string;
  businessId: string;
  createdAt: number;
  lastError?: string;
  failedAt?: number;
}

export function draftAge(draft: Pick<OfflineDraftBase, 'createdAt'>, now = Date.now()) {
  const age = now - draft.createdAt;
  return { stale: age > STALE_AFTER_MS, expired: age > EXPIRE_AFTER_MS, days: Math.floor(age / 86_400_000) };
}

export function openOfflineDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Offline storage is not available in this browser.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of OFFLINE_STORES) {
        if (!db.objectStoreNames.contains(name)) {
          const store = db.createObjectStore(name, { keyPath: 'id' });
          store.createIndex('owner', ['userId', 'businessId'], { unique: false });
        }
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // Let a newer schema in another tab upgrade instead of being blocked by this connection.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error('Could not open offline storage.'));
    request.onblocked = () => reject(new Error('Offline storage is busy in another tab. Close the other tab and retry.'));
  });
}

function storageError(error: DOMException | null, fallback: string) {
  if (error?.name === 'QuotaExceededError') return new Error('This device is out of storage space for offline drafts. Free up space or sync/discard saved drafts.');
  return new Error(fallback);
}

/** Save (or overwrite the same idempotency key) within the per-user limit, in one transaction. */
export async function putOwnedDraft(store: OfflineStore, draft: OfflineDraftBase) {
  const db = await openOfflineDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const objectStore = tx.objectStore(store);
      let limitError: Error | null = null;
      const existing = objectStore.get(draft.id);
      existing.onsuccess = () => {
        if (existing.result) { objectStore.put(draft); return; }
        const count = objectStore.index('owner').count([draft.userId, draft.businessId]);
        count.onsuccess = () => {
          if (count.result >= MAX_DRAFTS_PER_STORE) {
            limitError = new Error(`This device already holds ${MAX_DRAFTS_PER_STORE} saved drafts of this type. Sync or discard some before saving another.`);
            tx.abort();
            return;
          }
          objectStore.put(draft);
        };
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(limitError || storageError(tx.error, 'Could not save this draft offline.'));
      tx.onabort = () => reject(limitError || storageError(tx.error, 'Offline draft save was cancelled.'));
    });
  } finally { db.close(); }
}

export async function listOwnedDrafts<T extends OfflineDraftBase>(store: OfflineStore, userId: string, businessId: string): Promise<T[]> {
  const db = await openOfflineDb();
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const request = db.transaction(store, 'readonly').objectStore(store).index('owner').getAll([userId, businessId]);
      // Records without a usable timestamp sort first so they are visible for review/discard.
      request.onsuccess = () => resolve((request.result as T[]).sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)));
      request.onerror = () => reject(request.error || new Error('Could not read offline drafts.'));
    });
  } finally { db.close(); }
}

export async function removeDraft(store: OfflineStore, id: string) {
  const db = await openOfflineDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Could not remove the saved draft.'));
      tx.onabort = () => reject(tx.error || new Error('Could not remove the saved draft.'));
    });
  } finally { db.close(); }
}

/** Keep a server-rejected draft on the device with the reason, so the user can fix or discard it. */
export async function markDraftFailed(store: OfflineStore, id: string, message: string) {
  const db = await openOfflineDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      const objectStore = tx.objectStore(store);
      const request = objectStore.get(id);
      request.onsuccess = () => { if (request.result) objectStore.put({ ...request.result, lastError: message.slice(0, 300), failedAt: Date.now() }); };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Could not record the sync failure.'));
    });
  } finally { db.close(); }
}

/** Run offline sync in one tab at a time; other tabs wait and then see the updated records. */
export async function withOfflineSyncLock<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks) return navigator.locks.request('mizania-offline-sync', work);
  return work();
}
