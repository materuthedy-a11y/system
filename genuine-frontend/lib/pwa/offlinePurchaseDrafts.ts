import type { CreatePurchaseOrderInput } from '@/lib/api/purchases';
import { listOwnedDrafts, putOwnedDraft, removeDraft, type OfflineDraftBase } from '@/lib/pwa/offlineDb';

const STORE = 'purchase-drafts';

export interface OfflinePurchaseDraft extends OfflineDraftBase {
  input: CreatePurchaseOrderInput & { idempotencyKey: string };
}

export const saveOfflinePurchaseDraft = (draft: OfflinePurchaseDraft) => putOwnedDraft(STORE, draft);
export const listOfflinePurchaseDrafts = (userId: string, businessId: string) => listOwnedDrafts<OfflinePurchaseDraft>(STORE, userId, businessId);
export const removeOfflinePurchaseDraft = (id: string) => removeDraft(STORE, id);
