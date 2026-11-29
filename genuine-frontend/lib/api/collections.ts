import { apiClient, unwrap } from '@/lib/api';

export type ReminderStage = 'DUE_SOON' | 'DUE_DATE' | 'EARLY_OVERDUE' | 'OVERDUE' | 'LONG_OVERDUE';
export type ReminderChannel = 'EMAIL' | 'SMS';

export interface DebtorRow {
  customerId: string;
  name: string;
  customerCode: string;
  phone: string;
  email: string;
  debt: number;
  openingBalance: number;
  invoiceDebt: number;
  invoiceCount: number;
  maxDaysOverdue: number;
  oldestDueDate: string | null;
  buckets: Record<'current' | '30' | '60' | '90' | '120', number>;
  contactable: boolean;
  preferredChannel: ReminderChannel | null;
  preferredLanguage: 'sw' | 'en';
  optedOut: boolean;
  creditLimit: number;
  riskScore: number;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
}

export interface DebtorListResponse {
  data: DebtorRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: { debtorCount: number; totalDebt: number; overdueDebt: number; optedOutCount: number; highRiskCount?: number; currency: string };
}

export interface AgingResponse {
  invoiceCount: number;
  total: number;
  buckets: Record<'current' | 'days30' | 'days60' | 'days90' | 'days120Plus', number>;
  currency: string;
}

export interface DebtorInvoice {
  invoiceId: string;
  invoiceNumber: string;
  balance: number;
  totalAmount: number;
  totalPaid: number;
  returned: number;
  refunded: number;
  status: string;
  dueDate: string | null;
  daysOverdue: number;
  daysUntilDue: number;
  stage: ReminderStage | null;
  bucket: 'current' | '30' | '60' | '90' | '120';
}

export interface ReminderLogRow {
  id: string;
  customerId: string;
  invoiceId: string | null;
  stage: ReminderStage;
  channel: ReminderChannel;
  status: string;
  origin: 'MANUAL' | 'AUTOMATIC';
  language: string;
  body: string;
  sentAt: string | null;
  scheduledAt: string | null;
  failedAt: string | null;
  notificationId: string | null;
  providerId: string | null;
  failureReason: string | null;
  balanceAtSend: number | null;
  daysOverdue: number | null;
  customer?: { id: string; name: string; customerCode: string };
  invoice?: { id: string; invoiceNumber: string } | null;
  sentByUser?: { firstName: string; lastName: string } | null;
  createdAt: string;
}

export interface ReminderListResponse {
  data: ReminderLogRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface Recommendation {
  customerId: string;
  customerName: string;
  customerCode: string;
  phone: string;
  email: string;
  invoiceId: string;
  invoiceNumber: string;
  balance: number;
  currency: string;
  dueDate: string;
  daysOverdue: number;
  stage: ReminderStage;
  channel: ReminderChannel;
  language: 'sw' | 'en';
  subject?: string;
  body: string;
  optedOut: boolean;
  blockers: string[];
  eligible: boolean;
}

export interface DebtorDetail {
  customerId: string;
  name: string;
  customerCode?: string;
  phone?: string;
  email?: string;
  openingBalance?: number;
  debt: number;
  invoiceDebt?: number;
  invoiceCount: number;
  maxDaysOverdue?: number;
  creditLimit?: number;
  riskScore?: number;
  riskLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  invoices: DebtorInvoice[];
  preference: {
    optedOut: boolean;
    optedOutAt: string | null;
    optOutReason: string | null;
    emailEnabled: boolean;
    smsEnabled: boolean;
    preferredChannel: string;
    preferredLanguage: string;
  } | null;
  reminders: ReminderLogRow[];
}

export interface ReminderSchedule {
  enabled: boolean;
  dueSoonDays: number;
  earlyOverdueDays: number;
  longOverdueDays: number;
  overdueIntervalDays: number;
  maxRemindersPerInvoice: number;
  maxRemindersPerCustomer: number;
  cooldownHours: number;
  workingHoursOnly: boolean;
  workStartHour: number;
  workEndHour: number;
  skipWeekends: boolean;
  emailEnabled: boolean;
  smsEnabled: boolean;
  defaultLanguage: 'sw' | 'en';
  timezone: string;
  configured: boolean;
}

export interface ReminderTemplatePreview {
  stage: ReminderStage;
  channel: ReminderChannel;
  language: 'sw' | 'en';
  subject?: string;
  body: string;
}

export interface PaymentInstructions {
  mpesaPaybill?: string;
  mpesaTill?: string;
  tigoPesa?: string;
  airtelMoney?: string;
  halotelPesa?: string;
  bankName?: string;
  bankAccount?: string;
  accountName?: string;
  customNote?: string;
}

export const collectionsAPI = {
  async debtors(params: Record<string, string | number | undefined> = {}) {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string][],
    ).toString();
    return unwrap<DebtorListResponse>(await apiClient.get(`/collections/debtors${qs ? `?${qs}` : ''}`));
  },
  async aging() {
    return unwrap<AgingResponse>(await apiClient.get('/collections/aging'));
  },
  async debtorDetail(customerId: string) {
    return unwrap<DebtorDetail>(await apiClient.get(`/collections/debtors/${customerId}`));
  },
  async recommendations() {
    return unwrap<{ data: Recommendation[]; currency: string }>(await apiClient.get('/collections/recommendations'));
  },
  async templates() {
    return unwrap<{ data: ReminderTemplatePreview[] }>(await apiClient.get('/collections/templates'));
  },
  async sendReminders(items: Array<{ customerId: string; invoiceId?: string; channel: ReminderChannel; language?: 'sw' | 'en'; stage?: string }>, force = false) {
    return unwrap<{ results: Array<{ customerId: string; invoiceId: string | null; ok: boolean; id?: string; status?: string; error?: string }>; sent: number; failed: number }>(
      await apiClient.post('/collections/reminders/send', { items, force }),
    );
  },
  async reminders(params: Record<string, string | number | undefined> = {}) {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string][],
    ).toString();
    return unwrap<ReminderListResponse>(await apiClient.get(`/collections/reminders${qs ? `?${qs}` : ''}`));
  },
  async cancelReminder(id: string) {
    return unwrap<ReminderLogRow>(await apiClient.post(`/collections/reminders/${id}/cancel`));
  },
  async optOut(customerId: string, reason?: string) {
    return unwrap(await apiClient.post(`/collections/customers/${customerId}/opt-out`, { reason }));
  },
  async optIn(customerId: string) {
    return unwrap(await apiClient.delete(`/collections/customers/${customerId}/opt-out`));
  },
  async updatePreference(customerId: string, input: Partial<{ emailEnabled: boolean; smsEnabled: boolean; preferredChannel: 'EMAIL' | 'SMS'; preferredLanguage: 'sw' | 'en'; notes: string }>) {
    return unwrap(await apiClient.patch(`/collections/customers/${customerId}/preference`, input));
  },
  async schedule() {
    return unwrap<ReminderSchedule>(await apiClient.get('/collections/schedule'));
  },
  async updateSchedule(input: Partial<ReminderSchedule>) {
    return unwrap<ReminderSchedule>(await apiClient.put('/collections/schedule', input));
  },
  async matchPayment(query: string) {
    const qs = new URLSearchParams({ query }).toString();
    return unwrap<{ data: Array<{ invoiceId: string; invoiceNumber: string; customerId: string; customerName: string; customerCode: string; phone: string; balance: number; status: string; dueDate: string | null; invoiceDate: string }> }>(
      await apiClient.get(`/collections/match-payment?${qs}`),
    );
  },
  async paymentInstructions() {
    return unwrap<PaymentInstructions | null>(await apiClient.get('/collections/payment-instructions'));
  },
  async updatePaymentInstructions(input: PaymentInstructions) {
    return unwrap<PaymentInstructions>(await apiClient.put('/collections/payment-instructions', input));
  },
};
