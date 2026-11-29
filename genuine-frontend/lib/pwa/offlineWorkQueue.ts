import type { CreateSalesInvoiceInput } from '@/lib/api/sales';

const DB_NAME = 'genuine-offline-work';
const DB_VERSION = 2;
const SALE_STORE = 'sale-drafts';
const PAYMENT_STORE = 'payment-drafts';

export interface OfflineSaleDraft {
  id: string;
  userId: string;
  businessId: string;
  createdAt: number;
  input: CreateSalesInvoiceInput & { idempotencyKey: string };
}

export interface OfflinePaymentDraft {
  id: string;
  userId: string;
  businessId: string;
  invoiceId: string;
  invoiceNumber?: string;
  createdAt: number;
  input: { amount: number; paymentMethodId: string; paymentDate?: string; paymentNumber?: string; reference?: string; notes?: string };
  idempotencyKey: string;
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Offline storage is not available in this browser.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('purchase-drafts')) {
        const store = db.createObjectStore('purchase-drafts', { keyPath: 'id' });
        store.createIndex('owner', ['userId', 'businessId'], { unique: false });
      }
      for (const name of [SALE_STORE, PAYMENT_STORE]) {
        if (!db.objectStoreNames.contains(name)) {
          const store = db.createObjectStore(name, { keyPath: 'id' });
          store.createIndex('owner', ['userId', 'businessId'], { unique: false });
        }
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open offline storage.'));
    request.onblocked = () => reject(new Error('Offline storage is busy in another tab. Close the other tab and retry.'));
  });
}

async function put(store: string, value: unknown) {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Could not save this draft offline.'));
      tx.onabort = () => reject(tx.error || new Error('Offline draft save was cancelled.'));
    });
  } finally { db.close(); }
}

async function list<T>(store: string, userId: string, businessId: string): Promise<T[]> {
  const db = await openDb();
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const request = db.transaction(store, 'readonly').objectStore(store).index('owner').getAll([userId, businessId]);
      request.onsuccess = () => resolve((request.result as T[]).sort((a, b) => (a as { createdAt: number }).createdAt - (b as { createdAt: number }).createdAt));
      request.onerror = () => reject(request.error || new Error('Could not read offline drafts.'));
    });
  } finally { db.close(); }
}

async function remove(store: string, id: string) {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Could not remove the synced draft.'));
      tx.onabort = () => reject(tx.error || new Error('Could not remove the synced draft.'));
    });
  } finally { db.close(); }
}

export const saveOfflineSaleDraft = (draft: OfflineSaleDraft) => put(SALE_STORE, draft);
export const listOfflineSaleDrafts = (userId: string, businessId: string) => list<OfflineSaleDraft>(SALE_STORE, userId, businessId);
export const removeOfflineSaleDraft = (id: string) => remove(SALE_STORE, id);

export const saveOfflinePaymentDraft = (draft: OfflinePaymentDraft) => put(PAYMENT_STORE, draft);
export const listOfflinePaymentDrafts = (userId: string, businessId: string) => list<OfflinePaymentDraft>(PAYMENT_STORE, userId, businessId);
export const removeOfflinePaymentDraft = (id: string) => remove(PAYMENT_STORE, id);
