import type { CreateSalesInvoiceInput } from '@/lib/api/sales';
import { listOwnedDrafts, putOwnedDraft, removeDraft, type OfflineDraftBase } from '@/lib/pwa/offlineDb';

const SALE_STORE = 'sale-drafts' as const;
const PAYMENT_STORE = 'payment-drafts' as const;

export interface OfflineSaleDraft extends OfflineDraftBase {
  input: CreateSalesInvoiceInput & { idempotencyKey: string };
}

export interface OfflinePaymentDraft extends OfflineDraftBase {
  invoiceId: string;
  invoiceNumber?: string;
  input: { amount: number; paymentMethodId: string; paymentDate?: string; paymentNumber?: string; reference?: string; notes?: string };
  idempotencyKey: string;
}

export const saveOfflineSaleDraft = (draft: OfflineSaleDraft) => putOwnedDraft(SALE_STORE, draft);
export const listOfflineSaleDrafts = (userId: string, businessId: string) => listOwnedDrafts<OfflineSaleDraft>(SALE_STORE, userId, businessId);
export const removeOfflineSaleDraft = (id: string) => removeDraft(SALE_STORE, id);

export const listOfflinePaymentDrafts = (userId: string, businessId: string) => listOwnedDrafts<OfflinePaymentDraft>(PAYMENT_STORE, userId, businessId);
export const removeOfflinePaymentDraft = (id: string) => removeDraft(PAYMENT_STORE, id);
