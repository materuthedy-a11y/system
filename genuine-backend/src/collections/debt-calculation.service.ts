import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';

export const ACTIVE_PAYMENT_STATUSES = ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED'];
export const ACTIVE_RETURN_STATUSES = ['RECEIVED', 'COMPLETED'];
const EXCLUDED_INVOICE_STATUSES = ['DRAFT', 'CANCELLED'];

const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export interface InvoiceDebt {
  invoiceId: string;
  invoiceNumber: string;
  totalAmount: number;
  totalPaid: number;
  returned: number;
  refunded: number;
  balance: number;
  status: string;
  dueDate: Date | null;
  issuedDate: Date | null;
  invoiceDate: Date;
  daysUntilDue: number;
  daysOverdue: number;
}

export interface DebtorInvoice extends InvoiceDebt {
  customerId: string;
}

@Injectable()
export class DebtCalculationService {
  constructor(private readonly prisma: PrismaService) {}

  /** Recompute a single invoice balance from source records (payments, returns, refunds). */
  async invoiceBalance(
    tx: Prisma.TransactionClient | PrismaService,
    businessId: string,
    invoiceId: string,
  ): Promise<{ balance: number; totalPaid: number; returned: number; refunded: number } | null> {
    const invoice = await tx.salesInvoice.findFirst({
      where: { id: invoiceId, businessId },
      select: { id: true, totalAmount: true, status: true },
    });
    if (!invoice || EXCLUDED_INVOICE_STATUSES.includes(invoice.status)) return null;
    const [payments, returns] = await Promise.all([
      tx.payment.findMany({
        where: { businessId, invoiceId, status: { in: ACTIVE_PAYMENT_STATUSES } },
        select: { amount: true },
      }),
      tx.salesReturn.findMany({
        where: { businessId, invoiceId, status: { in: ACTIVE_RETURN_STATUSES } },
        select: { id: true, totalAmount: true },
      }),
    ]);
    const returnIds = returns.map((r) => r.id);
    const refunds = returnIds.length
      ? await tx.payment.aggregate({
          where: {
            businessId,
            referenceType: 'SalesReturn',
            referenceId: { in: returnIds },
            status: { in: ACTIVE_PAYMENT_STATUSES },
          },
          _sum: { amount: true },
        })
      : { _sum: { amount: null } };
    const totalPaid = roundMoney(payments.reduce((s, p) => s + p.amount, 0));
    const returned = roundMoney(returns.reduce((s, r) => s + r.totalAmount, 0));
    const refunded = roundMoney(refunds._sum.amount || 0);
    return {
      balance: roundMoney(invoice.totalAmount - totalPaid - returned + refunded),
      totalPaid,
      returned,
      refunded,
    };
  }

  /** All outstanding invoice-level debts for a business, recomputed in batch. */
  async outstandingInvoices(businessId: string): Promise<DebtorInvoice[]> {
    const invoices = await this.prisma.salesInvoice.findMany({
      where: { businessId, status: { notIn: EXCLUDED_INVOICE_STATUSES } },
      select: {
        id: true,
        customerId: true,
        invoiceNumber: true,
        totalAmount: true,
        status: true,
        dueDate: true,
        issuedDate: true,
        invoiceDate: true,
      },
    });
    if (!invoices.length) return [];
    const ids = invoices.map((i) => i.id);
    const [payments, returns] = await Promise.all([
      this.prisma.payment.findMany({
        where: { businessId, invoiceId: { in: ids }, status: { in: ACTIVE_PAYMENT_STATUSES } },
        select: { invoiceId: true, amount: true },
      }),
      this.prisma.salesReturn.findMany({
        where: {
          businessId,
          invoiceId: { in: ids },
          status: { in: ACTIVE_RETURN_STATUSES },
        },
        select: { id: true, invoiceId: true, totalAmount: true },
      }),
    ]);
    const returnIds = returns.map((r) => r.id);
    const refunds = returnIds.length
      ? await this.prisma.payment.groupBy({
          by: ['referenceId'],
          where: {
            businessId,
            referenceType: 'SalesReturn',
            referenceId: { in: returnIds },
            status: { in: ACTIVE_PAYMENT_STATUSES },
          },
          _sum: { amount: true },
        })
      : [];
    const refundByReturn = new Map(refunds.map((r) => [r.referenceId, r._sum.amount || 0]));
    const refundByInvoice = new Map<string, number>();
    for (const ret of returns) {
      const inv = ret.invoiceId!;
      refundByInvoice.set(inv, (refundByInvoice.get(inv) || 0) + (refundByReturn.get(ret.id) || 0));
    }
    const paidByInvoice = new Map<string, number>();
    for (const p of payments) {
      if (p.invoiceId)
        paidByInvoice.set(p.invoiceId, (paidByInvoice.get(p.invoiceId) || 0) + p.amount);
    }
    const returnedByInvoice = new Map<string, number>();
    for (const r of returns) {
      const inv = r.invoiceId!;
      returnedByInvoice.set(inv, (returnedByInvoice.get(inv) || 0) + r.totalAmount);
    }
    const now = Date.now();
    return invoices.map((inv) => {
      const totalPaid = roundMoney(paidByInvoice.get(inv.id) || 0);
      const returned = roundMoney(returnedByInvoice.get(inv.id) || 0);
      const refunded = roundMoney(refundByInvoice.get(inv.id) || 0);
      const balance = roundMoney(inv.totalAmount - totalPaid - returned + refunded);
      const due = inv.dueDate || inv.issuedDate || inv.invoiceDate;
      const days = Math.floor((now - due.getTime()) / 86400000);
      return {
        invoiceId: inv.id,
        customerId: inv.customerId,
        invoiceNumber: inv.invoiceNumber,
        totalAmount: inv.totalAmount,
        totalPaid,
        returned,
        refunded,
        balance,
        status: inv.status,
        dueDate: inv.dueDate,
        issuedDate: inv.issuedDate,
        invoiceDate: inv.invoiceDate,
        daysUntilDue: -days,
        daysOverdue: Math.max(0, days),
      };
    });
  }

  /** Customer-level debt: opening balance + recomputed invoice balances. */
  async customerDebts(businessId: string) {
    const [customers, invoices] = await Promise.all([
      this.prisma.customer.findMany({
        where: { businessId, isActive: true, status: 'ACTIVE' },
        select: {
          id: true,
          name: true,
          customerCode: true,
          phone: true,
          secondaryPhone: true,
          email: true,
          openingBalance: true,
          creditLimit: true,
          paymentTerms: true,
        },
      }),
      this.outstandingInvoices(businessId),
    ]);
    const byCustomer = new Map<string, DebtorInvoice[]>();
    for (const inv of invoices) {
      if (inv.balance <= 0) continue;
      const list = byCustomer.get(inv.customerId) || [];
      list.push(inv);
      byCustomer.set(inv.customerId, list);
    }
    return customers
      .map((c) => {
        const invs = byCustomer.get(c.id) || [];
        const invoiceDebt = roundMoney(invs.reduce((s, i) => s + i.balance, 0));
        const debt = roundMoney((c.openingBalance || 0) + invoiceDebt);
        const oldest = invs.reduce<Date | null>((acc, i) => {
          const d = i.dueDate || i.issuedDate || i.invoiceDate;
          return !acc || d < acc ? d : acc;
        }, null);
        const maxDays = invs.reduce((m, i) => Math.max(m, i.daysOverdue), 0);
        return {
          customer: c,
          invoices: invs,
          openingBalance: c.openingBalance || 0,
          invoiceDebt,
          debt,
          invoiceCount: invs.length,
          oldestDueDate: oldest,
          maxDaysOverdue: maxDays,
        };
      })
      .filter((d) => d.debt > 0);
  }

  agingBucket(daysOverdue: number): 'current' | '30' | '60' | '90' | '120' {
    if (daysOverdue <= 0) return 'current';
    if (daysOverdue <= 30) return '30';
    if (daysOverdue <= 60) return '60';
    if (daysOverdue <= 90) return '90';
    return '120';
  }
}
