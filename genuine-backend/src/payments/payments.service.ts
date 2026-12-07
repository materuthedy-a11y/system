import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { acceptedSupplierBills } from '../common/utils/supplier-bills.util';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../database/prisma.service';
import {
  accessibleLocationIds,
  assertLocationAccess,
  hasBusinessWideAccess,
} from '../common/utils/location-access.util';
import { InventoryService } from '../inventory/inventory.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  businessDayBounds,
  businessLocalDay,
  isRealCalendarDay,
} from '../common/utils/accounting-period.util';
import { nextPaymentNumber } from '../common/utils/payment-number.util';
import { NotificationEventType } from '../notifications/dto';
import {
  CloseAccountingPeriodDto,
  CreateAccountingPeriodDto,
  CreatePaymentDto,
  FinancialReportQueryDto,
  PaymentDirection,
  PaymentListQueryDto,
  PaymentReferenceType,
  ReconcilePaymentDto,
  VoidPaymentDto,
} from './dto';

const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
/**
 * Net sales and sales tax after returns. A return's amount includes tax in the same proportion as
 * its invoice (returns are priced from the invoice's total), so that share is taken out as tax.
 */
const netSalesAndTax = (
  invoices: Array<{ totalAmount: number; taxAmount: number }>,
  returns: Array<{ totalAmount: number; invoice: { totalAmount: number; taxAmount: number } }>,
) => {
  const taxShare = (invoice: { totalAmount: number; taxAmount: number }) =>
    invoice.totalAmount > 0 ? invoice.taxAmount / invoice.totalAmount : 0;
  const gross =
    invoices.reduce((sum, invoice) => sum + invoice.totalAmount, 0) -
    returns.reduce((sum, ret) => sum + ret.totalAmount, 0);
  const tax =
    invoices.reduce((sum, invoice) => sum + invoice.taxAmount, 0) -
    returns.reduce((sum, ret) => sum + ret.totalAmount * taxShare(ret.invoice), 0);
  return { net: roundMoney(gross - tax), tax: roundMoney(tax) };
};
/** YYYY-MM-DD of an instant in the given time zone. */
const localDay = businessLocalDay;
type AgeingParty = {
  id: string;
  name: string;
  code: string;
  debts: Array<{ amount: number; dueDay: number }>;
  credit: number;
};
const ACTIVE_PAYMENT_STATUSES = ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED'];
const paymentDirection = (payment: {
  direction?: string | null;
  invoiceId?: string | null;
  referenceType?: string | null;
}) =>
  payment.direction ||
  (payment.invoiceId || payment.referenceType === 'SalesInvoice' ? 'INFLOW' : 'OUTFLOW');

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly notifications: NotificationsService,
  ) {}

  async getFinanceOptions(businessId: string) {
    const [business, paymentMethods] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: businessId }, select: { currency: true } }),
      this.getPaymentMethodsForEntry(businessId),
    ]);
    return { currency: business?.currency || 'TZS', paymentMethods };
  }

  async getPaymentMethodsForEntry(businessId: string) {
    const [methods, settings] = await Promise.all([
      this.prisma.paymentMethod.findMany({
        where: { businessId, isActive: true },
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, isActive: true, requiresReference: true },
      }),
      this.prisma.businessSettings.findUnique({
        where: { businessId },
        select: { defaultPaymentMethodId: true },
      }),
    ]);
    return methods
      .map((method) => ({ ...method, isDefault: method.id === settings?.defaultPaymentMethodId }))
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
  }

  async createPayment(businessId: string, userId: string, dto: CreatePaymentDto) {
    const amount = roundMoney(Number(dto.amount));
    if (!Number.isFinite(amount) || amount <= 0)
      throw new BadRequestException('Amount must be positive');
    if (dto.referenceType === PaymentReferenceType.Other && !dto.direction) {
      throw new BadRequestException('direction is required for Other payments');
    }
    if (dto.referenceType !== PaymentReferenceType.Other && dto.direction) {
      throw new BadRequestException('direction is determined by the payment reference');
    }
    const paymentDate = dto.paymentDate ? new Date(dto.paymentDate) : new Date();
    if (!Number.isFinite(paymentDate.getTime()))
      throw new BadRequestException('Invalid paymentDate');
    let paymentId: string;
    try {
      paymentId = await this.retrySerializationConflict(() =>
        this.prisma.$transaction(
          async (tx) => {
            const method = await tx.paymentMethod.findFirst({
              where: { id: dto.paymentMethodId, businessId, isActive: true },
            });
            if (!method) throw new NotFoundException('Active payment method not found');
            if (
              method.requiresReference &&
              ![dto.referenceNumber, dto.transactionId, dto.chequeNumber].some((value) =>
                value?.trim(),
              )
            ) {
              throw new BadRequestException(
                'This payment method requires a transaction or reference number',
              );
            }
            await this.assertPeriodOpen(tx, businessId, paymentDate);

            const duplicateKey = dto.idempotencyKey
              ? createHash('sha256').update(dto.idempotencyKey).digest('hex')
              : null;
            if (duplicateKey) {
              const existing = await tx.payment.findFirst({
                where: { businessId, idempotencyKey: duplicateKey },
              });
              if (existing) {
                const same =
                  existing.referenceType === dto.referenceType &&
                  existing.referenceId === dto.referenceId &&
                  existing.amount === amount &&
                  existing.paymentMethodId === dto.paymentMethodId;
                if (!same)
                  throw new ConflictException(
                    'Idempotency key was already used for a different payment',
                  );
                return existing.id;
              }
            }

            const reference = await this.resolvePaymentReference(
              tx,
              businessId,
              dto.referenceType,
              dto.referenceId,
            );
            const linkedLocationId =
              reference.invoice?.locationId ||
              reference.po?.locationId ||
              reference.expense?.locationId;
            if (linkedLocationId)
              await assertLocationAccess(this.prisma, businessId, userId, linkedLocationId);
            // Business-wide expenses are invisible to location-restricted staff (same rule as
            // /payments/expenses/:id/pay), so they cannot be paid from here either.
            else if (
              reference.expense &&
              (await accessibleLocationIds(this.prisma, businessId, userId)) !== null
            )
              throw new NotFoundException('Expense not found');
            if (dto.referenceType === PaymentReferenceType.Other && !dto.referenceId.trim()) {
              throw new BadRequestException('referenceId is required for Other payments');
            }
            // Other payments have no location, so only owners/admins and staff with access to
            // every location can see them; the same people are the only ones who may record them.
            if (
              dto.referenceType === PaymentReferenceType.Other &&
              !(await this.hasBusinessWideAccess(businessId, userId))
            )
              throw new ForbiddenException(
                'Other payments can only be recorded by users with access to every location',
              );
            if (reference.balance !== null && amount > reference.balance + 0.000001) {
              throw new BadRequestException(
                `Payment exceeds the balance due (${reference.balance})`,
              );
            }
            const paymentNumber =
              dto.paymentNumber?.trim() ||
              (await this.nextPaymentNumber(tx, businessId, paymentDate));
            const payment = await tx.payment.create({
              data: {
                businessId,
                paymentNumber,
                paymentDate,
                referenceType: dto.referenceType,
                referenceId: dto.referenceId,
                direction:
                  dto.referenceType === PaymentReferenceType.Other
                    ? dto.direction
                    : dto.referenceType === PaymentReferenceType.SalesInvoice
                      ? PaymentDirection.INFLOW
                      : PaymentDirection.OUTFLOW,
                referenceNumber:
                  dto.referenceNumber ||
                  (dto.referenceType === PaymentReferenceType.SupplierAccount
                    ? null
                    : reference.number || null),
                invoiceId: reference.invoiceId,
                poId: reference.poId,
                expenseId: reference.expenseId,
                customerId: reference.customerId,
                supplierId: reference.supplierId,
                amount,
                paymentMethodId: method.id,
                reference: dto.referenceNumber,
                bankName: dto.bankName,
                accountNumber: dto.accountNumber,
                chequeNumber: dto.chequeNumber,
                transactionId: dto.transactionId,
                notes: dto.notes,
                idempotencyKey: duplicateKey,
                status: 'RECORDED',
                createdBy: userId,
                processedAt: new Date(),
              },
            });
            await this.refreshReferencePaymentState(tx, reference, businessId, userId);
            await this.audit(
              tx,
              businessId,
              userId,
              'Payment',
              payment.id,
              'CREATE',
              null,
              payment,
            );
            return payment.id;
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        ),
      );
    } catch (error) {
      this.mapWriteError(
        error,
        'Payment could not be recorded because the balance or payment number changed',
      );
    }
    const created = await this.getPaymentById(businessId, paymentId!);
    if (dto.referenceType === PaymentReferenceType.SalesInvoice && created.invoiceId) {
      const invoice = await this.prisma.salesInvoice.findFirst({
        where: { id: created.invoiceId, businessId },
        include: { customer: { select: { name: true, email: true } } },
      });
      await this.notifications.publishEvent({
        businessId,
        eventType: NotificationEventType.PAYMENT_RECEIVED,
        referenceId: created.id,
        referenceType: 'Payment',
        idempotencyKey: `PAYMENT_RECEIVED:${created.id}`,
        variables: {
          paymentNumber: created.paymentNumber,
          amount: created.amount,
          invoiceNumber: invoice?.invoiceNumber,
        },
        externalRecipients: invoice?.customer.email
          ? [{ email: invoice.customer.email, name: invoice.customer.name }]
          : [],
      });
    }
    return created;
  }

  private async resolvePaymentReference(
    tx: Prisma.TransactionClient,
    businessId: string,
    type: PaymentReferenceType,
    id: string,
  ) {
    if (type === PaymentReferenceType.SalesInvoice) {
      await tx.$queryRaw`SELECT "id" FROM "SalesInvoice" WHERE "id" = ${id} AND "businessId" = ${businessId} FOR UPDATE`;
      const invoice = await tx.salesInvoice.findFirst({ where: { id, businessId } });
      if (!invoice) throw new NotFoundException('Sales invoice not found');
      if (!invoice.issuedDate || ['DRAFT', 'CANCELLED'].includes(invoice.status))
        throw new BadRequestException('Payment requires an issued invoice');
      const [paid, returns] = await Promise.all([
        tx.payment.aggregate({
          where: { businessId, invoiceId: id, status: { in: ACTIVE_PAYMENT_STATUSES } },
          _sum: { amount: true },
        }),
        // Every received return reduces what is owed now, whatever the payment's date; a
        // back-dated payment must not be allowed to exceed the invoice's current balance.
        tx.salesReturn.aggregate({
          where: { businessId, invoiceId: id, status: { in: ['RECEIVED', 'COMPLETED'] } },
          _sum: { totalAmount: true },
        }),
      ]);
      const returnedTotal = roundMoney(returns._sum.totalAmount || 0);
      const refunded = await this.invoiceRefundTotal(tx, businessId, id);
      const balance = roundMoney(
        invoice.totalAmount - (paid._sum.amount || 0) - returnedTotal + refunded,
      );
      if (balance <= 0) throw new BadRequestException('Invoice has no amount due');
      return {
        invoiceId: id,
        customerId: invoice.customerId,
        number: invoice.invoiceNumber,
        balance,
        invoice,
      };
    }
    if (type === PaymentReferenceType.PurchaseOrder) {
      await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${id} AND "businessId" = ${businessId} FOR UPDATE`;
      const po = await tx.purchaseOrder.findFirst({ where: { id, businessId } });
      if (!po) throw new NotFoundException('Purchase order not found');
      if (['DRAFT', 'CANCELLED'].includes(po.status))
        throw new BadRequestException('Payment requires an approved purchase order');
      const paid = await tx.payment.aggregate({
        where: { businessId, poId: id, status: { in: ACTIVE_PAYMENT_STATUSES } },
        _sum: { amount: true },
      });
      const returned = await tx.purchaseReturn.aggregate({
        where: { businessId, purchaseOrderId: id, status: 'APPROVED' },
        _sum: { totalReturnAmount: true },
      });
      const balance = roundMoney(
        po.totalAmount - (paid._sum.amount || 0) - (returned._sum.totalReturnAmount || 0),
      );
      if (balance <= 0) throw new BadRequestException('Purchase order has no amount due');
      return { poId: id, supplierId: po.supplierId, number: po.poNumber, balance, po };
    }
    if (type === PaymentReferenceType.SupplierAccount) {
      await tx.$queryRaw`SELECT "id" FROM "Supplier" WHERE "id" = ${id} AND "businessId" = ${businessId} FOR UPDATE`;
      const supplier = await tx.supplier.findFirst({
        where: { id, businessId },
        select: { id: true, supplierCode: true },
      });
      if (!supplier) throw new NotFoundException('Supplier not found');
      return { supplierId: supplier.id, number: supplier.supplierCode, supplier };
    }
    if (type === PaymentReferenceType.Expense) {
      await tx.$queryRaw`SELECT "id" FROM "Expense" WHERE "id" = ${id} AND "businessId" = ${businessId} FOR UPDATE`;
      const expense = await tx.expense.findFirst({ where: { id, businessId } });
      if (!expense) throw new NotFoundException('Expense not found');
      if (expense.status !== 'APPROVED' && expense.status !== 'PAID')
        throw new BadRequestException('Only approved expenses can be paid');
      const paid = await tx.payment.aggregate({
        where: { businessId, expenseId: id, status: { in: ACTIVE_PAYMENT_STATUSES } },
        _sum: { amount: true },
      });
      const balance = roundMoney(expense.amount - (paid._sum.amount || 0));
      if (balance <= 0) throw new BadRequestException('Expense has no amount due');
      return { expenseId: id, number: expense.expenseNumber, balance, expense };
    }
    return { balance: null };
  }

  private async refreshReferencePaymentState(
    tx: Prisma.TransactionClient,
    ref: any,
    businessId: string,
    userId: string,
  ) {
    if (ref.invoiceId) {
      const paid = await tx.payment.aggregate({
        where: { businessId, invoiceId: ref.invoiceId, status: { in: ACTIVE_PAYMENT_STATUSES } },
        _sum: { amount: true },
      });
      const returned = await tx.salesReturn.aggregate({
        where: { businessId, invoiceId: ref.invoiceId, status: { in: ['RECEIVED', 'COMPLETED'] } },
        _sum: { totalAmount: true },
      });
      const totalPaid = roundMoney(paid._sum.amount || 0);
      const invoice = ref.invoice;
      const returnedTotal = roundMoney(returned._sum.totalAmount || 0);
      const refunded = await this.invoiceRefundTotal(tx, businessId, ref.invoiceId);
      const balance = roundMoney(invoice.totalAmount - totalPaid - returnedTotal + refunded);
      await tx.salesInvoice.update({
        where: { id: ref.invoiceId },
        data: {
          totalPaid,
          balance,
          status: balance <= 0 ? 'PAID' : totalPaid > 0 ? 'PARTIALLY_PAID' : 'ISSUED',
        },
      });
    } else if (ref.poId) {
      // Payables are derived from non-voided Payment rows; do not overwrite PO lifecycle state.
    } else if (ref.expenseId) {
      const active = {
        businessId,
        expenseId: ref.expenseId,
        status: { in: ACTIVE_PAYMENT_STATUSES },
      };
      const newestFirst = [{ paymentDate: 'desc' as const }, { createdAt: 'desc' as const }];
      const [paid, latestPayment, latestReferenced] = await Promise.all([
        tx.payment.aggregate({ where: active, _sum: { amount: true } }),
        tx.payment.findFirst({ where: active, orderBy: newestFirst }),
        // An instalment recorded without a reference must not hide an earlier one.
        tx.payment.findFirst({
          where: {
            ...active,
            OR: [{ transactionId: { not: null } }, { reference: { not: null } }],
          },
          orderBy: newestFirst,
        }),
      ]);
      const totalPaid = roundMoney(paid._sum.amount || 0);
      const isPaid = totalPaid >= ref.expense.amount - 0.000001;
      await tx.expense.update({
        where: { id: ref.expenseId },
        data: {
          isPaid,
          status: isPaid ? 'PAID' : 'APPROVED',
          paidBy: isPaid ? latestPayment?.createdBy || userId : null,
          paidAt: isPaid
            ? latestPayment?.processedAt || latestPayment?.paymentDate || new Date()
            : null,
          // Keep the expense's planned method when no active payment remains.
          paymentMethodId: latestPayment?.paymentMethodId || ref.expense.paymentMethodId || null,
          paymentReference: latestReferenced
            ? latestReferenced.transactionId || latestReferenced.reference || null
            : null,
        },
      });
    }
  }

  async getPaymentById(businessId: string, id: string, userId?: string) {
    const visibility = userId ? await this.paymentVisibilityWhere(businessId, userId) : null;
    const row = await this.prisma.payment.findFirst({
      where: { id, businessId, ...(visibility ? { AND: [visibility] } : {}) },
      include: {
        paymentMethod: true,
        invoice: { include: { location: { select: { id: true, name: true } } } },
        po: { include: { location: { select: { id: true, name: true } } } },
        expense: { include: { location: { select: { id: true, name: true } } } },
        customer: { select: { id: true, name: true, customerCode: true } },
        supplier: { select: { id: true, name: true, supplierCode: true } },
      },
    });
    if (!row) throw new NotFoundException('Payment not found');
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { currency: true },
    });
    const refund = (await this.refundSources(businessId, [row])).get(row.id);
    return {
      ...row,
      currency: business?.currency || 'TZS',
      direction: paymentDirection(row),
      paymentMethodName: row.paymentMethod.name,
      ...this.describeSource(row, refund),
      counterpartyName: row.customer?.name || row.supplier?.name || null,
      processedBy: row.createdBy,
      reconciledBy: row.reconciledBy || undefined,
    };
  }

  async getAllPayments(businessId: string, userId: string, query: PaymentListQueryDto) {
    if (query.locationId) {
      const location = await this.prisma.location.findFirst({
        where: { id: query.locationId, businessId },
        select: { id: true },
      });
      if (!location) throw new NotFoundException('Location not found');
    }
    if (query.fromDate && query.toDate && query.fromDate > query.toDate)
      throw new BadRequestException('fromDate must be on or before toDate');
    const page = query.page || 1;
    const limit = query.limit || 20;
    const and: Prisma.PaymentWhereInput[] = [];
    for (const [field, value] of [
      ['fromDate', query.fromDate],
      ['toDate', query.toDate],
    ] as const)
      if (value && !isRealCalendarDay(value))
        throw new BadRequestException(`${field} must be a real calendar date (YYYY-MM-DD)`);
    if (query.fromDate || query.toDate) {
      // Calendar days are business days (e.g. EAT), the same bounds accounting periods use.
      const timeZone = await this.businessTimeZone(businessId);
      and.push({
        paymentDate: {
          ...(query.fromDate && { gte: businessDayBounds(query.fromDate, timeZone).start }),
          ...(query.toDate && { lte: businessDayBounds(query.toDate, timeZone).end }),
        },
      });
    }
    if (query.sourceType === 'SALES_INVOICE') and.push({ invoiceId: { not: null } });
    if (query.sourceType === 'PURCHASE_ORDER') and.push({ poId: { not: null } });
    if (query.sourceType === 'SUPPLIER_ACCOUNT')
      and.push({
        referenceType: PaymentReferenceType.SupplierAccount,
        supplierId: { not: null },
        poId: null,
      });
    if (query.sourceType === 'EXPENSE') and.push({ expenseId: { not: null } });
    if (query.sourceType === 'SALES_RETURN') and.push({ referenceType: 'SalesReturn' });
    if (query.sourceType === 'OTHER')
      and.push({
        invoiceId: null,
        poId: null,
        expenseId: null,
        supplierId: null,
        NOT: { referenceType: 'SalesReturn' },
      });
    if (query.locationId)
      and.push({
        OR: [
          { invoice: { is: { locationId: query.locationId } } },
          { po: { is: { locationId: query.locationId } } },
          { expense: { is: { locationId: query.locationId } } },
          {
            referenceType: 'SalesReturn',
            referenceId: { in: await this.returnIdsAtLocations(businessId, [query.locationId]) },
          },
        ],
      });
    const visibility = await this.paymentVisibilityWhere(businessId, userId);
    if (visibility) and.push(visibility);
    const search = query.search?.trim();
    if (search)
      and.push({
        OR: [
          { paymentNumber: { contains: search, mode: 'insensitive' } },
          { reference: { contains: search, mode: 'insensitive' } },
          { referenceNumber: { contains: search, mode: 'insensitive' } },
          { transactionId: { contains: search, mode: 'insensitive' } },
          { bankStatementReference: { contains: search, mode: 'insensitive' } },
          { invoice: { is: { invoiceNumber: { contains: search, mode: 'insensitive' } } } },
          { po: { is: { poNumber: { contains: search, mode: 'insensitive' } } } },
          { expense: { is: { expenseNumber: { contains: search, mode: 'insensitive' } } } },
          { customer: { is: { name: { contains: search, mode: 'insensitive' } } } },
          { supplier: { is: { name: { contains: search, mode: 'insensitive' } } } },
        ],
      });
    const where: Prisma.PaymentWhereInput = {
      businessId,
      ...(query.purchaseOrderId ? { poId: query.purchaseOrderId } : {}),
      ...(query.expenseId ? { expenseId: query.expenseId } : {}),
      ...(query.invoiceId ? { invoiceId: query.invoiceId } : {}),
      ...(query.paymentMethodId ? { paymentMethodId: query.paymentMethodId } : {}),
      ...(query.direction ? { direction: query.direction } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.referenceType ? { referenceType: query.referenceType } : {}),
      ...(and.length ? { AND: and } : {}),
    };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.payment.findMany({
        where,
        include: {
          paymentMethod: true,
          invoice: { include: { location: { select: { name: true } } } },
          po: { include: { location: { select: { name: true } } } },
          expense: { include: { location: { select: { name: true } } } },
          customer: { select: { id: true, name: true, customerCode: true } },
          supplier: { select: { id: true, name: true, supplierCode: true } },
        },
        orderBy:
          query.sortBy === 'createdAt'
            ? [{ createdAt: 'desc' }, { id: 'desc' }]
            : [{ paymentDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.payment.count({ where }),
    ]);
    const [business, refunds] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: businessId }, select: { currency: true } }),
      this.refundSources(businessId, data),
    ]);
    return {
      data: data.map((row) => ({
        ...row,
        currency: business?.currency || 'TZS',
        direction: paymentDirection(row),
        paymentMethodName: row.paymentMethod.name,
        ...this.describeSource(row, refunds.get(row.id)),
        counterpartyName: row.customer?.name || row.supplier?.name || null,
      })),
      total,
      page,
      limit,
    };
  }

  private async lockPayment(
    tx: Prisma.TransactionClient,
    businessId: string,
    id: string,
  ): Promise<void> {
    await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${id} AND "businessId" = ${businessId} FOR UPDATE`;
  }

  private async paymentLocationId(payment: {
    invoice?: { locationId: string } | null;
    po?: { locationId: string } | null;
    expense?: { locationId: string | null } | null;
  }): Promise<string | null> {
    return (
      payment.invoice?.locationId || payment.po?.locationId || payment.expense?.locationId || null
    );
  }

  private async businessTimeZone(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    return business?.timezone || 'Africa/Dar_es_Salaam';
  }

  /** Source columns shared by the payments list and the payment detail. */
  private describeSource(
    row: {
      invoiceId: string | null;
      poId: string | null;
      expenseId: string | null;
      referenceType: string;
      referenceId: string;
      invoice?: { invoiceNumber: string; location: { name: string } } | null;
      po?: { poNumber: string; location: { name: string } } | null;
      expense?: { expenseNumber: string; location?: { name: string } | null } | null;
      supplier?: { supplierCode: string } | null;
    },
    refund?: { returnNumber: string; locationName: string },
  ) {
    return {
      locationName:
        row.invoice?.location.name ||
        row.po?.location.name ||
        row.expense?.location?.name ||
        refund?.locationName ||
        null,
      sourceType: row.invoiceId
        ? 'SALES_INVOICE'
        : row.poId
          ? 'PURCHASE_ORDER'
          : row.expenseId
            ? 'EXPENSE'
            : row.referenceType === PaymentReferenceType.SupplierAccount
              ? 'SUPPLIER_ACCOUNT'
              : row.referenceType === 'SalesReturn'
                ? 'SALES_RETURN'
                : 'OTHER',
      sourceReference:
        row.invoice?.invoiceNumber ||
        row.po?.poNumber ||
        row.expense?.expenseNumber ||
        (row.referenceType === PaymentReferenceType.SupplierAccount
          ? row.supplier?.supplierCode
          : null) ||
        refund?.returnNumber ||
        row.referenceId ||
        null,
    };
  }

  /** Return number and invoice location for refund payments (referenceType SalesReturn). */
  private async refundSources(
    businessId: string,
    rows: Array<{ id: string; referenceType: string; referenceId: string }>,
  ) {
    const refunds = rows.filter((row) => row.referenceType === 'SalesReturn');
    const map = new Map<string, { returnNumber: string; locationName: string }>();
    if (!refunds.length) return map;
    const returns = await this.prisma.salesReturn.findMany({
      where: { businessId, id: { in: refunds.map((row) => row.referenceId) } },
      select: {
        id: true,
        returnNumber: true,
        invoice: { select: { location: { select: { name: true } } } },
      },
    });
    const byId = new Map(returns.map((ret) => [ret.id, ret]));
    for (const row of refunds) {
      const ret = byId.get(row.referenceId);
      if (ret)
        map.set(row.id, {
          returnNumber: ret.returnNumber,
          locationName: ret.invoice.location.name,
        });
    }
    return map;
  }

  private async returnIdsAtLocations(businessId: string, locationIds: string[]) {
    return (
      await this.prisma.salesReturn.findMany({
        where: { businessId, invoice: { locationId: { in: locationIds } } },
        select: { id: true },
      })
    ).map(({ id }) => id);
  }

  /** Financial reports cover every location, so only business-wide users may open them. */
  /** Business-wide financial reports (also used by Analytics) need access to every location. */
  async assertReportAccess(businessId: string, userId: string) {
    if (!(await this.hasBusinessWideAccess(businessId, userId)))
      throw new ForbiddenException(
        'Financial reports cover every location. Ask an administrator for access to all locations to view them.',
      );
  }

  /** Owners/admins, and staff whose location access covers every active location. */
  private hasBusinessWideAccess(businessId: string, userId: string) {
    return hasBusinessWideAccess(this.prisma, businessId, userId);
  }

  /**
   * Which payments a user may see/act on (null = everything). Payments follow the location of
   * their invoice, purchase order, expense or — for refunds — the refunded return's invoice.
   * Supplier-account payments are visible to every payments user; payments with no location
   * ("Other") only to users with access to every location; business-wide expense payments only
   * to owners/admins (same rule as the expenses module).
   */
  private async paymentVisibilityWhere(
    businessId: string,
    userId: string,
  ): Promise<Prisma.PaymentWhereInput | null> {
    const ids = await accessibleLocationIds(this.prisma, businessId, userId);
    if (ids === null) return null;
    const [returnIds, businessWide] = await Promise.all([
      this.returnIdsAtLocations(businessId, ids),
      this.hasBusinessWideAccess(businessId, userId),
    ]);
    return {
      OR: [
        { invoice: { is: { locationId: { in: ids } } } },
        { po: { is: { locationId: { in: ids } } } },
        { expense: { is: { locationId: { in: ids } } } },
        {
          referenceType: PaymentReferenceType.SupplierAccount,
          supplierId: { not: null },
          poId: null,
        },
        { referenceType: 'SalesReturn', referenceId: { in: returnIds } },
        ...(businessWide
          ? [
              {
                referenceType: PaymentReferenceType.Other,
                invoiceId: null,
                poId: null,
                expenseId: null,
              },
            ]
          : []),
      ],
    };
  }

  /** Reconcile/void follow the same visibility rule as the list and detail (paymentVisibilityWhere). */
  private async assertPaymentAccess(
    businessId: string,
    userId: string,
    payment: {
      id: string;
      invoice?: { locationId: string } | null;
      po?: { locationId: string } | null;
      expense?: { locationId: string | null } | null;
    },
  ) {
    const locationId = await this.paymentLocationId(payment);
    if (locationId) return assertLocationAccess(this.prisma, businessId, userId, locationId);
    const visibility = await this.paymentVisibilityWhere(businessId, userId);
    if (
      visibility &&
      !(await this.prisma.payment.count({
        where: { id: payment.id, businessId, AND: [visibility] },
      }))
    )
      throw new NotFoundException('Payment not found');
  }

  private paymentLocationInclude() {
    return {
      invoice: { select: { locationId: true } },
      po: { select: { locationId: true } },
      expense: { select: { locationId: true } },
    } satisfies Prisma.PaymentInclude;
  }

  async reconcilePayment(businessId: string, userId: string, id: string, dto: ReconcilePaymentDto) {
    const bankStatementReference = dto.bankStatementReference?.trim();
    if (!bankStatementReference)
      throw new BadRequestException(
        'A bank statement reference is required to reconcile a payment',
      );
    return this.prisma.$transaction(async (tx) => {
      await this.lockPayment(tx, businessId, id);
      const payment = await tx.payment.findFirst({
        where: { id, businessId },
        include: this.paymentLocationInclude(),
      });
      if (!payment) throw new NotFoundException('Payment not found');
      await this.assertPaymentAccess(businessId, userId, payment);
      if (payment.status === 'VOIDED')
        throw new ConflictException('Voided payments cannot be reconciled');
      if (payment.isReconciled) throw new ConflictException('Payment is already reconciled');
      const updated = await tx.payment.update({
        where: { id },
        data: {
          status: 'RECONCILED',
          isReconciled: true,
          reconciledBy: userId,
          reconciledAt: new Date(),
          bankStatementReference,
          ...(dto.notes?.trim()
            ? { notes: [payment.notes, dto.notes.trim()].filter(Boolean).join('\n\n') }
            : {}),
        },
      });
      await this.audit(tx, businessId, userId, 'Payment', id, 'RECONCILE', payment, updated);
      return updated;
    });
  }

  async voidPayment(businessId: string, userId: string, id: string, dto: VoidPaymentDto) {
    const voidReason = dto.reason?.trim();
    if (!voidReason) throw new BadRequestException('A reason is required to void a payment');
    return this.prisma.$transaction(async (tx) => {
      await this.lockPayment(tx, businessId, id);
      const payment = await tx.payment.findFirst({
        where: { id, businessId },
        include: this.paymentLocationInclude(),
      });
      if (!payment) throw new NotFoundException('Payment not found');
      await this.assertPaymentAccess(businessId, userId, payment);
      if (payment.status === 'VOIDED') throw new ConflictException('Payment is already voided');
      if (payment.isReconciled)
        throw new ConflictException(
          'Reconciled payments require a reversal entry and cannot be voided',
        );
      // Voiding changes the cash movement of the payment's own period.
      await this.assertPeriodOpen(tx, businessId, payment.paymentDate);
      const updated = await tx.payment.update({
        where: { id },
        data: {
          status: 'VOIDED',
          voidedBy: userId,
          voidedAt: new Date(),
          voidReason,
          isReconciled: false,
        },
      });
      if (payment.invoiceId) {
        const invoice = await tx.salesInvoice.findFirst({
          where: { id: payment.invoiceId, businessId },
        });
        if (invoice) await this.recomputeInvoice(tx, businessId, invoice.id);
      }
      if (payment.poId) {
        // Payables are derived from non-voided Payment rows; PO status is a receiving workflow.
      }
      // A voided refund gives the customer's credit back, so the refunded invoice's stored
      // balance (read by collections and analytics) must be recomputed too.
      if (payment.referenceType === 'SalesReturn') {
        const refundedReturn = await tx.salesReturn.findFirst({
          where: { id: payment.referenceId, businessId },
          select: { invoiceId: true },
        });
        if (refundedReturn) await this.recomputeInvoice(tx, businessId, refundedReturn.invoiceId);
      }
      if (payment.expenseId) {
        const expense = await tx.expense.findFirst({
          where: { id: payment.expenseId, businessId },
        });
        if (expense)
          await this.refreshReferencePaymentState(
            tx,
            { expenseId: expense.id, expense },
            businessId,
            userId,
          );
      }
      await this.audit(tx, businessId, userId, 'Payment', id, 'VOID', payment, updated);
      return updated;
    });
  }

  private async invoiceRefundTotal(
    tx: Prisma.TransactionClient,
    businessId: string,
    invoiceId: string,
  ): Promise<number> {
    const returns = await tx.salesReturn.findMany({
      where: { invoiceId, businessId, status: { in: ['RECEIVED', 'COMPLETED'] } },
      select: { id: true },
    });
    if (!returns.length) return 0;
    const refunds = await tx.payment.aggregate({
      where: {
        businessId,
        referenceType: 'SalesReturn',
        referenceId: { in: returns.map((ret) => ret.id) },
        status: { in: ACTIVE_PAYMENT_STATUSES },
      },
      _sum: { amount: true },
    });
    return roundMoney(refunds._sum.amount || 0);
  }

  private async recomputeInvoice(
    tx: Prisma.TransactionClient,
    businessId: string,
    invoiceId: string,
  ) {
    const invoice = await tx.salesInvoice.findFirst({ where: { id: invoiceId, businessId } });
    if (!invoice || ['DRAFT', 'CANCELLED'].includes(invoice.status)) return;
    const [payments, returns] = await Promise.all([
      tx.payment.aggregate({
        where: { businessId, invoiceId, status: { in: ACTIVE_PAYMENT_STATUSES } },
        _sum: { amount: true },
      }),
      tx.salesReturn.aggregate({
        where: { businessId, invoiceId, status: { in: ['RECEIVED', 'COMPLETED'] } },
        _sum: { totalAmount: true },
      }),
    ]);
    const paid = roundMoney(payments._sum.amount || 0);
    const returned = roundMoney(returns._sum.totalAmount || 0);
    const refunded = await this.invoiceRefundTotal(tx, businessId, invoiceId);
    const balance = roundMoney(invoice.totalAmount - paid - returned + refunded);
    await tx.salesInvoice.update({
      where: { id: invoiceId },
      data: {
        totalPaid: paid,
        balance,
        status: balance <= 0 ? 'PAID' : paid > 0 ? 'PARTIALLY_PAID' : 'ISSUED',
      },
    });
  }

  async payExpense(
    businessId: string,
    userId: string,
    id: string,
    dto?: import('./dto').PayExpenseDto,
  ) {
    const duplicateKey = dto?.idempotencyKey?.trim()
      ? createHash('sha256').update(`expense-pay:${id}:${dto.idempotencyKey.trim()}`).digest('hex')
      : null;
    let paymentId: string;
    try {
      paymentId = await this.retrySerializationConflict(() =>
        this.prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "Expense" WHERE "id" = ${id} AND "businessId" = ${businessId} FOR UPDATE`;
            const expense = await tx.expense.findFirst({ where: { id, businessId } });
            if (!expense) throw new NotFoundException('Expense not found');
            // Expenses outside the user's locations (and business-wide ones for restricted staff)
            // are invisible on every other expense route, so paying one reports "not found" too.
            const visibleIds = await accessibleLocationIds(this.prisma, businessId, userId);
            if (
              visibleIds !== null &&
              (!expense.locationId || !visibleIds.includes(expense.locationId))
            )
              throw new NotFoundException('Expense not found');
            if (duplicateKey) {
              // A repeated submit (double click, retry after timeout) returns the original payment.
              const existing = await tx.payment.findFirst({
                where: { businessId, idempotencyKey: duplicateKey },
                select: { id: true },
              });
              if (existing) return existing.id;
            }
            if (!['APPROVED', 'PAID'].includes(expense.status))
              throw new ConflictException('Only approved expenses can be paid');
            await this.assertPeriodOpen(tx, businessId, new Date());
            const paymentMethodId = dto?.paymentMethodId || expense.paymentMethodId;
            const method = paymentMethodId
              ? await tx.paymentMethod.findFirst({
                  where: { id: paymentMethodId, businessId, isActive: true },
                })
              : null;
            if (!method) throw new NotFoundException('Active payment method not found');
            if (method.requiresReference && !dto?.transactionReference?.trim())
              throw new BadRequestException(`${method.name} requires a transaction reference`);
            const paid = await tx.payment.aggregate({
              where: { businessId, expenseId: id, status: { in: ACTIVE_PAYMENT_STATUSES } },
              _sum: { amount: true },
            });
            const remaining = roundMoney(expense.amount - (paid._sum.amount || 0));
            if (remaining <= 0) throw new ConflictException('Expense is already fully paid');
            const amount = roundMoney(dto?.amount ?? remaining);
            if (amount <= 0 || amount > remaining)
              throw new BadRequestException(
                'Payment amount must be greater than zero and no more than the remaining expense balance',
              );
            const paymentNumber = await this.nextPaymentNumber(tx, businessId, new Date());
            const payment = await tx.payment.create({
              data: {
                businessId,
                paymentNumber,
                paymentDate: new Date(),
                referenceType: 'Expense',
                referenceId: id,
                direction: 'OUTFLOW',
                expenseId: id,
                amount,
                paymentMethodId: method.id,
                status: 'RECORDED',
                createdBy: userId,
                processedAt: new Date(),
                transactionId: dto?.transactionReference?.trim() || null,
                notes: dto?.notes,
                idempotencyKey: duplicateKey,
              },
            });
            const fullyPaid = amount >= remaining - 0.000001;
            const updated = await tx.expense.update({
              where: { id },
              data: {
                status: fullyPaid ? 'PAID' : 'APPROVED',
                isPaid: fullyPaid,
                ...(fullyPaid ? { paidBy: userId, paidAt: new Date() } : {}),
                paymentMethodId: method.id,
                // A later instalment without a reference keeps the earlier one.
                ...(dto?.transactionReference?.trim() && {
                  paymentReference: dto.transactionReference.trim(),
                }),
              },
            });
            await this.audit(tx, businessId, userId, 'Expense', id, 'PAY', expense, updated);
            await this.audit(
              tx,
              businessId,
              userId,
              'Payment',
              payment.id,
              'CREATE',
              null,
              payment,
            );
            return payment.id;
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        ),
      );
    } catch (error) {
      this.mapWriteError(
        error,
        'Expense payment could not be recorded because the balance changed; refresh and try again',
      );
    }
    return this.getPaymentById(businessId, paymentId!);
  }

  async createAccountingPeriod(businessId: string, userId: string, dto: CreateAccountingPeriodDto) {
    const periodName = dto.periodName?.trim();
    if (!periodName) throw new BadRequestException('periodName cannot be empty');
    const dayPattern = /^\d{4}-\d{2}-\d{2}/;
    if (!dayPattern.test(dto.startDate || '') || !dayPattern.test(dto.endDate || ''))
      throw new BadRequestException('startDate and endDate must be calendar dates (YYYY-MM-DD)');
    const startDay = dto.startDate.slice(0, 10);
    const endDay = dto.endDate.slice(0, 10);
    if (!isRealCalendarDay(startDay) || !isRealCalendarDay(endDay))
      throw new BadRequestException('startDate and endDate must be real calendar dates');
    if (startDay > endDay)
      throw new BadRequestException('The start date must be on or before the end date');
    // Periods are whole calendar days in the business time zone: from 00:00 on the first
    // day to the last millisecond of the final day, so lock/close and period reports
    // include every transaction dated on the last day.
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    const timeZone = business?.timezone || 'Africa/Dar_es_Salaam';
    const startDate = businessDayBounds(startDay, timeZone).start;
    const endDate = businessDayBounds(endDay, timeZone).end;
    return this.prisma
      .$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`period:${businessId}`}, 0)) IS NULL AS locked`;
          const overlap = await tx.accountingPeriod.findFirst({
            where: { businessId, startDate: { lte: endDate }, endDate: { gte: startDate } },
          });
          if (overlap) throw new ConflictException(`Accounting period overlaps ${overlap.period}`);
          const period = await tx.accountingPeriod.create({
            data: { businessId, period: periodName, startDate, endDate, status: 'OPEN' },
          });
          await this.audit(
            tx,
            businessId,
            userId,
            'AccountingPeriod',
            period.id,
            'CREATE',
            null,
            period,
          );
          return { ...period, periodName: period.period };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      )
      .catch((error) =>
        this.mapWriteError(
          error,
          'Accounting period could not be created because its name or date range changed',
        ),
      );
  }

  async getAccountingPeriodById(businessId: string, id: string) {
    const period = await this.prisma.accountingPeriod.findFirst({ where: { id, businessId } });
    if (!period) throw new NotFoundException('Accounting period not found');
    return { ...period, periodName: period.period };
  }

  async listAccountingPeriods(businessId: string) {
    return (
      await this.prisma.accountingPeriod.findMany({
        where: { businessId },
        orderBy: { startDate: 'desc' },
      })
    ).map((p) => ({ ...p, periodName: p.period }));
  }

  async lockAccountingPeriod(businessId: string, userId: string, id: string) {
    return this.periodTransition(businessId, userId, id, 'LOCK');
  }

  async reopenAccountingPeriod(businessId: string, userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.accountingPeriod.findFirst({ where: { id, businessId } });
      if (!row) throw new NotFoundException('Accounting period not found');
      if (row.status !== 'LOCKED')
        throw new ConflictException('Only locked periods can be reopened');
      const updated = await tx.accountingPeriod.update({
        where: { id },
        data: { status: 'OPEN', lockedBy: null, lockedAt: null },
      });
      await this.audit(tx, businessId, userId, 'AccountingPeriod', id, 'REOPEN', row, updated);
      return { ...updated, periodName: updated.period };
    });
  }

  async closeAccountingPeriod(
    businessId: string,
    userId: string,
    id: string,
    dto: CloseAccountingPeriodDto,
  ) {
    return this.periodTransition(businessId, userId, id, 'CLOSE', dto.closingNotes?.trim() || null);
  }

  private async periodTransition(
    businessId: string,
    userId: string,
    id: string,
    action: 'LOCK' | 'CLOSE',
    closingNotes?: string | null,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.accountingPeriod.findFirst({ where: { id, businessId } });
      if (!row) throw new NotFoundException('Accounting period not found');
      if (action === 'LOCK' && row.status !== 'OPEN')
        throw new ConflictException('Only open periods can be locked');
      if (action === 'CLOSE' && !['OPEN', 'LOCKED'].includes(row.status))
        throw new ConflictException('Accounting period is already closed');
      const updated = await tx.accountingPeriod.update({
        where: { id },
        data:
          action === 'LOCK'
            ? { status: 'LOCKED', lockedBy: userId, lockedAt: new Date() }
            : {
                status: 'CLOSED',
                closedBy: userId,
                closedAt: new Date(),
                closingNotes: closingNotes ?? undefined,
              },
      });
      await this.audit(tx, businessId, userId, 'AccountingPeriod', id, action, row, updated);
      return { ...updated, periodName: updated.period };
    });
  }

  private async assertPeriodOpen(tx: Prisma.TransactionClient, businessId: string, date: Date) {
    const period = await tx.accountingPeriod.findFirst({
      where: {
        businessId,
        startDate: { lte: date },
        endDate: { gte: date },
        status: { in: ['LOCKED', 'CLOSED'] },
      },
    });
    if (period)
      throw new ConflictException(
        `Transactions are blocked for ${period.status.toLowerCase()} period ${period.period}`,
      );
  }

  private async reportRange(businessId: string, filter: FinancialReportQueryDto) {
    if (filter.periodId && (filter.dateFrom || filter.dateTo))
      throw new BadRequestException('Use periodId or dateFrom/dateTo, not both');
    if (filter.periodId) {
      const period = await this.prisma.accountingPeriod.findFirst({
        where: { id: filter.periodId, businessId },
      });
      if (!period) throw new NotFoundException('Accounting period not found');
      return { start: period.startDate, end: period.endDate, label: period.period };
    }
    // Calendar days are business days (e.g. EAT), the same bounds accounting periods use, so a
    // date range and the matching period report the same transactions.
    const timeZone = await this.businessTimeZone(businessId);
    const today = localDay(new Date(), timeZone);
    const start = filter.dateFrom
      ? this.reportInstant(filter.dateFrom, timeZone, 'start')
      : businessDayBounds(`${today.slice(0, 8)}01`, timeZone).start;
    const end = filter.dateTo ? this.reportInstant(filter.dateTo, timeZone, 'end') : new Date();
    if (start > end) throw new BadRequestException('Invalid report date range');
    return {
      start,
      end,
      label: `${localDay(start, timeZone)} to ${localDay(end, timeZone)}`,
    };
  }

  /** A report date: YYYY-MM-DD means that whole business day; a full timestamp is used as-is. */
  private reportInstant(value: string, timeZone: string, edge: 'start' | 'end') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      if (!isRealCalendarDay(value))
        throw new BadRequestException(`${value} is not a real calendar date`);
      return businessDayBounds(value, timeZone)[edge];
    }
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new BadRequestException('Invalid report date');
    return date;
  }

  async getIncomeStatement(businessId: string, filter: FinancialReportQueryDto, userId?: string) {
    if (userId) await this.assertReportAccess(businessId, userId);
    const range = await this.reportRange(businessId, filter);
    const [invoices, returns, expenses] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          status: { notIn: ['DRAFT', 'CANCELLED'] },
          issuedDate: { gte: range.start, lte: range.end },
        },
        include: { customer: true },
      }),
      this.prisma.salesReturn.findMany({
        where: {
          businessId,
          status: { in: ['RECEIVED', 'COMPLETED'] },
          returnDate: { gte: range.start, lte: range.end },
        },
        include: { invoice: { select: { totalAmount: true, taxAmount: true } } },
      }),
      this.prisma.expense.findMany({
        where: {
          businessId,
          status: { in: ['APPROVED', 'PAID'] },
          expenseDate: { gte: range.start, lte: range.end },
        },
        include: { items: { include: { category: true } }, category: true },
      }),
    ]);
    // Revenue excludes sales tax (VAT owed to the tax authority); tax is reported separately.
    const { net: revenue, tax: salesTaxCollected } = netSalesAndTax(invoices, returns);
    const costOfGoodsSold = await this.costOfGoodsSold(businessId, range.start, range.end);
    const operatingExpenses = roundMoney(expenses.reduce((s, e) => s + e.amount, 0));
    const grossProfit = roundMoney(revenue - costOfGoodsSold);
    const operatingIncome = roundMoney(grossProfit - operatingExpenses);
    const group = new Map<string, number>();
    for (const expense of expenses) {
      const items = expense.items.length
        ? expense.items
        : [{ amount: expense.amount, category: expense.category }];
      for (const item of items)
        group.set(
          item.category.name,
          roundMoney((group.get(item.category.name) || 0) + item.amount),
        );
    }
    const details = {
      revenues: [
        {
          category: 'Sales',
          subcategory: 'Net sales (excluding tax)',
          amount: revenue,
          percentage: revenue ? 100 : 0,
        },
      ],
      expenses: [...group].map(([category, amount]) => ({
        category: 'Operating expense',
        subcategory: category,
        amount,
        percentage: operatingExpenses ? roundMoney((amount / operatingExpenses) * 100) : 0,
      })),
    };
    return {
      period: range.label,
      revenue,
      salesTaxCollected,
      costOfGoodsSold,
      grossProfit,
      grossMarginPercentage: revenue ? roundMoney((grossProfit / revenue) * 100) : 0,
      operatingExpenses,
      operatingIncome,
      operatingMarginPercentage: revenue ? roundMoney((operatingIncome / revenue) * 100) : 0,
      otherIncomeExpenses: 0,
      netIncome: operatingIncome,
      netMarginPercentage: revenue ? roundMoney((operatingIncome / revenue) * 100) : 0,
      details,
    };
  }

  async getCashFlowReport(businessId: string, filter: FinancialReportQueryDto, userId?: string) {
    if (userId) await this.assertReportAccess(businessId, userId);
    const range = await this.reportRange(businessId, filter);
    const payments = await this.prisma.payment.findMany({
      where: {
        businessId,
        status: { in: ACTIVE_PAYMENT_STATUSES },
        paymentDate: { lte: range.end },
      },
      orderBy: [{ paymentDate: 'asc' }, { id: 'asc' }],
    });
    const direction = paymentDirection;
    const openingBalance = roundMoney(
      payments
        .filter((p) => p.paymentDate < range.start)
        .reduce((s, p) => s + (direction(p) === 'INFLOW' ? p.amount : -p.amount), 0),
    );
    const selected = payments.filter(
      (p) => p.paymentDate >= range.start && p.paymentDate <= range.end,
    );
    const groupBy = filter.groupBy || 'DAILY';
    const businessSettings = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { timezone: true, settings: { select: { weekStartsOn: true } } },
    });
    const timezone = businessSettings?.timezone || 'UTC';
    const weekStartsOn = businessSettings?.settings?.weekStartsOn || 'MONDAY';
    const keyFor = (date: Date) => {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(date);
      const part = (type: string) => parts.find((value) => value.type === type)?.value || '00';
      const year = Number(part('year'));
      const month = Number(part('month'));
      const day = Number(part('day'));
      if (groupBy === 'MONTHLY') return `${year}-${String(month).padStart(2, '0')}`;
      if (groupBy === 'QUARTERLY') return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
      if (groupBy === 'YEARLY') return String(year);
      if (groupBy === 'WEEKLY') {
        const localDay = new Date(Date.UTC(year, month - 1, day));
        const startDay = weekStartsOn === 'SUNDAY' ? 0 : 1;
        localDay.setUTCDate(localDay.getUTCDate() - ((localDay.getUTCDay() - startDay + 7) % 7));
        return localDay.toISOString().slice(0, 10);
      }
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    };
    const grouped = new Map<string, { inflows: number; outflows: number }>();
    for (const payment of selected) {
      const key = keyFor(payment.paymentDate);
      const row = grouped.get(key) || { inflows: 0, outflows: 0 };
      if (direction(payment) === 'INFLOW') row.inflows += payment.amount;
      else row.outflows += payment.amount;
      grouped.set(key, row);
    }
    let running = openingBalance;
    const details = [...grouped]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, row]) => {
        const inflows = roundMoney(row.inflows);
        const outflows = roundMoney(row.outflows);
        const netFlow = roundMoney(inflows - outflows);
        running = roundMoney(running + netFlow);
        return { date, category: 'Payments', inflows, outflows, netFlow, runningBalance: running };
      });
    return {
      period: range.label,
      openingBalance,
      totalInflows: roundMoney(
        selected.filter((p) => direction(p) === 'INFLOW').reduce((s, p) => s + p.amount, 0),
      ),
      totalOutflows: roundMoney(
        selected.filter((p) => direction(p) === 'OUTFLOW').reduce((s, p) => s + p.amount, 0),
      ),
      closingBalance: roundMoney(running),
      details,
    };
  }

  async getReceivablesAgeingReport(
    businessId: string,
    filter: FinancialReportQueryDto,
    userId?: string,
  ) {
    if (userId) await this.assertReportAccess(businessId, userId);
    const asOf = await this.parseAsOf(businessId, filter.dateAs);
    const balances = await this.receivableBalances(businessId, asOf, filter.customerId);
    return this.ageingResult(asOf, balances.items);
  }

  async getPayablesAgeingReport(
    businessId: string,
    filter: FinancialReportQueryDto,
    userId?: string,
  ) {
    if (userId) await this.assertReportAccess(businessId, userId);
    const asOf = await this.parseAsOf(businessId, filter.dateAs);
    const balances = await this.payableBalances(businessId, asOf, filter.supplierId);
    return this.ageingResult(asOf, balances.items);
  }

  /**
   * What each customer owes as of a date, by age. Same rule as the credit-limit check and the
   * customer statement: opening balance + every issued invoice's balance (payments, returns and
   * refunds up to the date). Credits (overpaid/returned invoices, negative opening balance) are
   * applied to that customer's oldest debts first; what is left is customer credit.
   */
  private async receivableBalances(businessId: string, asOf: Date, customerId?: string) {
    const asOfDay = await this.asOfDay(businessId, asOf);
    const invoices = await this.prisma.salesInvoice.findMany({
      where: {
        businessId,
        status: { notIn: ['DRAFT', 'CANCELLED'] },
        issuedDate: { lte: asOf },
        ...(customerId ? { customerId } : {}),
      },
      select: {
        id: true,
        customerId: true,
        totalAmount: true,
        dueDate: true,
        issuedDate: true,
        invoiceDate: true,
      },
    });
    const ids = invoices.map((i) => i.id);
    const [payments, returns, customers] = await Promise.all([
      this.prisma.payment.findMany({
        where: {
          businessId,
          invoiceId: { in: ids },
          status: { in: ACTIVE_PAYMENT_STATUSES },
          paymentDate: { lte: asOf },
        },
        select: { invoiceId: true, amount: true },
      }),
      this.prisma.salesReturn.findMany({
        where: {
          businessId,
          invoiceId: { in: ids },
          status: { in: ['RECEIVED', 'COMPLETED'] },
          returnDate: { lte: asOf },
        },
        select: { id: true, invoiceId: true, totalAmount: true },
      }),
      this.prisma.customer.findMany({
        where: {
          businessId,
          ...(customerId ? { id: customerId } : {}),
          OR: [
            { id: { in: [...new Set(invoices.map((i) => i.customerId))] } },
            { openingBalance: { not: 0 }, createdAt: { lte: asOf } },
          ],
        },
        select: { id: true, name: true, customerCode: true, openingBalance: true, createdAt: true },
      }),
    ]);
    const refunds = returns.length
      ? await this.prisma.payment.findMany({
          where: {
            businessId,
            referenceType: 'SalesReturn',
            referenceId: { in: returns.map((r) => r.id) },
            status: { in: ACTIVE_PAYMENT_STATUSES },
            paymentDate: { lte: asOf },
          },
          select: { referenceId: true, amount: true },
        })
      : [];
    const paid = this.sumBy(payments, (p) => p.invoiceId!);
    const returned = this.sumBy(returns, (r) => r.invoiceId);
    const returnInvoice = new Map(returns.map((r) => [r.id, r.invoiceId]));
    const refunded = new Map<string, number>();
    for (const refund of refunds) {
      const invoiceId = returnInvoice.get(refund.referenceId);
      if (invoiceId) refunded.set(invoiceId, (refunded.get(invoiceId) || 0) + refund.amount);
    }
    const parties = new Map<string, AgeingParty>();
    for (const customer of customers)
      parties.set(customer.id, {
        id: customer.id,
        name: customer.name,
        code: customer.customerCode,
        debts: [],
        credit: 0,
      });
    for (const customer of customers)
      if (customer.openingBalance && customer.createdAt <= asOf)
        this.addAgeingAmount(
          parties.get(customer.id)!,
          customer.openingBalance,
          customer.createdAt,
        );
    for (const invoice of invoices) {
      const balance = roundMoney(
        invoice.totalAmount -
          (paid.get(invoice.id) || 0) -
          (returned.get(invoice.id) || 0) +
          (refunded.get(invoice.id) || 0),
      );
      const party = parties.get(invoice.customerId);
      if (party)
        this.addAgeingAmount(
          party,
          balance,
          invoice.dueDate || invoice.issuedDate || invoice.invoiceDate,
        );
    }
    return this.ageParties([...parties.values()], asOfDay, 'customer');
  }

  /**
   * What is owed to each supplier as of a date, by age: opening balance + every accepted goods
   * receipt (supplier bill) less PO payments and approved purchase returns up to the date. Supplier-account
   * payments (paid against the account, not a PO) are applied to the oldest debts first; any
   * excess is supplier credit — the same figures as the supplier statement.
   */
  private async payableBalances(businessId: string, asOf: Date, supplierId?: string) {
    const asOfDay = await this.asOfDay(businessId, asOf);
    // What is owed comes from accepted goods (supplier bills), not from orders placed.
    const bills = await acceptedSupplierBills(this.prisma, businessId, {
      supplierId,
      receivedUpTo: asOf,
    });
    const poScope = {
      businessId,
      status: { notIn: ['DRAFT', 'CANCELLED'] },
      ...(supplierId ? { supplierId } : {}),
    };
    const [payments, supplierReturns, accountPayments] = await Promise.all([
      // Paid against an order, received or not (a payment before delivery is a prepayment).
      this.prisma.payment.findMany({
        where: {
          businessId,
          poId: { not: null },
          po: poScope,
          status: { in: ACTIVE_PAYMENT_STATUSES },
          paymentDate: { lte: asOf },
        },
        select: { poId: true, amount: true, po: { select: { supplierId: true } } },
      }),
      this.prisma.purchaseReturn.findMany({
        where: {
          businessId,
          purchaseOrder: poScope,
          status: 'APPROVED',
          approvedAt: { lte: asOf },
        },
        select: { purchaseOrderId: true, totalReturnAmount: true, supplierId: true },
      }),
      this.prisma.payment.findMany({
        where: {
          businessId,
          referenceType: PaymentReferenceType.SupplierAccount,
          poId: null,
          supplierId: supplierId ? supplierId : { not: null },
          status: { in: ACTIVE_PAYMENT_STATUSES },
          paymentDate: { lte: asOf },
        },
        select: { supplierId: true, amount: true },
      }),
    ]);
    const supplierOfPo = new Map<string, string>();
    for (const bill of bills) supplierOfPo.set(bill.poId, bill.supplierId);
    for (const payment of payments)
      if (payment.poId && payment.po) supplierOfPo.set(payment.poId, payment.po.supplierId);
    for (const item of supplierReturns) supplierOfPo.set(item.purchaseOrderId, item.supplierId);
    const suppliers = await this.prisma.supplier.findMany({
      where: {
        businessId,
        ...(supplierId ? { id: supplierId } : {}),
        OR: [
          {
            id: {
              in: [
                ...new Set([
                  ...supplierOfPo.values(),
                  ...accountPayments.map((p) => p.supplierId!),
                ]),
              ],
            },
          },
          { openingBalance: { not: 0 }, createdAt: { lte: asOf } },
        ],
      },
      select: {
        id: true,
        name: true,
        supplierCode: true,
        paymentTerms: true,
        openingBalance: true,
        createdAt: true,
      },
    });
    const settled = this.sumBy(
      payments.filter((p) => p.poId && p.po),
      (p) => p.poId!,
    );
    for (const item of supplierReturns)
      settled.set(
        item.purchaseOrderId,
        (settled.get(item.purchaseOrderId) || 0) + item.totalReturnAmount,
      );
    const termsDays = new Map(
      suppliers.map((s) => [s.id, Number((s.paymentTerms || '').match(/\d+/)?.[0] || 0)]),
    );
    const dueAfterTerms = (supplier: string, date: Date) => {
      const due = new Date(date);
      due.setUTCDate(due.getUTCDate() + (termsDays.get(supplier) || 0));
      return due;
    };
    const parties = new Map<string, AgeingParty>();
    for (const supplier of suppliers)
      parties.set(supplier.id, {
        id: supplier.id,
        name: supplier.name,
        code: supplier.supplierCode,
        debts: [],
        credit: 0,
      });
    for (const supplier of suppliers)
      if (supplier.openingBalance && supplier.createdAt <= asOf)
        this.addAgeingAmount(
          parties.get(supplier.id)!,
          supplier.openingBalance,
          dueAfterTerms(supplier.id, supplier.createdAt),
        );
    const billsByPo = new Map<string, typeof bills>();
    for (const bill of bills) billsByPo.set(bill.poId, [...(billsByPo.get(bill.poId) || []), bill]);
    for (const [poId, supplier] of supplierOfPo) {
      const party = parties.get(supplier);
      if (!party) continue;
      // Payments and returns on an order settle its oldest bills first; any excess is credit.
      let remainingSettled = settled.get(poId) || 0;
      for (const bill of billsByPo.get(poId) || []) {
        const used = Math.min(remainingSettled, bill.amount);
        remainingSettled = roundMoney(remainingSettled - used);
        this.addAgeingAmount(party, bill.amount - used, dueAfterTerms(supplier, bill.date));
      }
      if (remainingSettled > 0) party.credit = roundMoney(party.credit + remainingSettled);
    }
    for (const payment of accountPayments) {
      const party = parties.get(payment.supplierId!);
      if (party) party.credit = roundMoney(party.credit + payment.amount);
    }
    return this.ageParties([...parties.values()], asOfDay, 'supplier');
  }

  /** A positive amount is a debt due on `due`; a negative amount is a credit for the party. */
  private addAgeingAmount(party: AgeingParty, amount: number, due: Date) {
    const value = roundMoney(amount);
    if (value > 0)
      party.debts.push({
        amount: value,
        dueDay: Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate()),
      });
    else if (value < 0) party.credit = roundMoney(party.credit - value);
  }

  /** Apply each party's credit to its oldest debts, then bucket what remains by days overdue. */
  private ageParties(parties: AgeingParty[], asOfDay: number, kind: 'customer' | 'supplier') {
    const items: any[] = [];
    let totalCredit = 0;
    for (const party of parties) {
      let credit = party.credit;
      const debts = [...party.debts].sort((a, b) => a.dueDay - b.dueDay);
      for (const debt of debts) {
        const used = Math.min(credit, debt.amount);
        debt.amount = roundMoney(debt.amount - used);
        credit = roundMoney(credit - used);
      }
      totalCredit = roundMoney(totalCredit + credit);
      const item: any = {
        [`${kind}Id`]: party.id,
        [`${kind}Name`]: party.name,
        [`${kind}Code`]: party.code,
        current: 0,
        days30: 0,
        days60: 0,
        days90: 0,
        days120Plus: 0,
        total: 0,
      };
      for (const debt of debts) {
        if (debt.amount <= 0) continue;
        const days = Math.floor((asOfDay - debt.dueDay) / 86400000);
        const bucket =
          days <= 0
            ? 'current'
            : days <= 30
              ? 'days30'
              : days <= 60
                ? 'days60'
                : days <= 90
                  ? 'days90'
                  : 'days120Plus';
        item[bucket] = roundMoney(item[bucket] + debt.amount);
        item.total = roundMoney(item.total + debt.amount);
      }
      if (item.total > 0) items.push(item);
    }
    return {
      items,
      total: roundMoney(items.reduce((sum, item) => sum + item.total, 0)),
      credit: totalCredit,
    };
  }

  /** Start (UTC midnight) of the as-of instant's calendar day in the business time zone. */
  private async asOfDay(businessId: string, asOf: Date) {
    return Date.parse(`${localDay(asOf, await this.businessTimeZone(businessId))}T00:00:00.000Z`);
  }

  private ageingResult(asOf: Date, items: any[]) {
    const totals = { current: 0, days30: 0, days60: 0, days90: 0, days120Plus: 0 };
    for (const item of items) for (const key of Object.keys(totals)) totals[key] += item[key];
    return {
      asOf,
      items,
      totalCurrent: roundMoney(totals.current),
      totalDays30: roundMoney(totals.days30),
      totalDays60: roundMoney(totals.days60),
      totalDays90: roundMoney(totals.days90),
      totalDays120Plus: roundMoney(totals.days120Plus),
      grandTotal: roundMoney(Object.values(totals).reduce((a, b) => a + b, 0)),
    };
  }

  async getTrialBalanceReport(
    businessId: string,
    filter: FinancialReportQueryDto,
    userId?: string,
  ) {
    if (userId) await this.assertReportAccess(businessId, userId);
    const requestedPeriod = filter.periodId
      ? await this.prisma.accountingPeriod.findFirst({
          where: { id: filter.periodId, businessId },
        })
      : null;
    if (filter.periodId && !requestedPeriod)
      throw new NotFoundException('Accounting period not found');
    const asOf = requestedPeriod
      ? requestedPeriod.endDate
      : await this.parseAsOf(businessId, filter.dateAs);
    let periodLabel = 'Current';
    if (requestedPeriod) periodLabel = requestedPeriod.period;
    const [invoices, payments, expenses, returns] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: { businessId, status: { notIn: ['DRAFT', 'CANCELLED'] }, issuedDate: { lte: asOf } },
      }),
      this.prisma.payment.findMany({
        where: { businessId, status: { in: ACTIVE_PAYMENT_STATUSES }, paymentDate: { lte: asOf } },
      }),
      this.prisma.expense.findMany({
        where: { businessId, status: { in: ['APPROVED', 'PAID'] }, expenseDate: { lte: asOf } },
      }),
      this.prisma.salesReturn.findMany({
        where: {
          businessId,
          status: { in: ['RECEIVED', 'COMPLETED'] },
          returnDate: { lte: asOf },
        },
        include: { invoice: { select: { totalAmount: true, taxAmount: true } } },
      }),
    ]);
    const expensePaid = this.sumBy(
      payments.filter((p) => p.expenseId),
      (p) => p.expenseId!,
    );
    // Same customer/supplier balances as the ageing reports (opening balances, refunds and
    // supplier-account payments included); credits are shown on their own lines.
    const [receivables, payables] = await Promise.all([
      this.receivableBalances(businessId, asOf),
      this.payableBalances(businessId, asOf),
    ]);
    const ar = receivables.total;
    const ap = payables.total;
    const cash = roundMoney(
      payments.reduce((s, p) => s + (paymentDirection(p) === 'INFLOW' ? p.amount : -p.amount), 0),
    );
    const expensesDue = roundMoney(
      expenses.reduce((s, e) => s + Math.max(0, e.amount - (expensePaid.get(e.id) || 0)), 0),
    );
    const recognizedExpense = roundMoney(expenses.reduce((s, e) => s + e.amount, 0));
    const { net: sales, tax: salesTax } = netSalesAndTax(invoices, returns);
    // This is an operational summary, not a general-ledger trial balance: the application has no chart of accounts/journal entries yet.
    const items = [
      {
        accountName: 'Cash and cash equivalents (net recorded payments)',
        accountType: 'Asset',
        debit: Math.max(0, cash),
        credit: Math.max(0, -cash),
      },
      { accountName: 'Accounts receivable', accountType: 'Asset', debit: ar, credit: 0 },
      { accountName: 'Accounts payable', accountType: 'Liability', debit: 0, credit: ap },
      {
        accountName: 'Customer credits (owed back to customers)',
        accountType: 'Liability',
        debit: 0,
        credit: receivables.credit,
      },
      {
        accountName: 'Supplier credits (prepaid to suppliers)',
        accountType: 'Asset',
        debit: payables.credit,
        credit: 0,
      },
      {
        accountName: 'Approved expense payable',
        accountType: 'Liability',
        debit: 0,
        credit: expensesDue,
      },
      {
        accountName: 'Sales revenue (excluding tax)',
        accountType: 'Revenue',
        debit: 0,
        credit: sales,
      },
      {
        accountName: 'Sales tax payable (collected on sales)',
        accountType: 'Liability',
        debit: 0,
        credit: salesTax,
      },
      {
        accountName: 'Operating expenses',
        accountType: 'Expense',
        debit: recognizedExpense,
        credit: 0,
      },
    ]
      .filter((item) => item.debit || item.credit)
      .map((item) => ({ ...item, debit: roundMoney(item.debit), credit: roundMoney(item.credit) }));
    const totalDebits = roundMoney(items.reduce((s, item) => s + item.debit, 0));
    const totalCredits = roundMoney(items.reduce((s, item) => s + item.credit, 0));
    return {
      period: periodLabel,
      asOf,
      items,
      totalDebits,
      totalCredits,
      isBalanced: Math.abs(totalDebits - totalCredits) < 0.01,
      reportBasis: 'Operational summary; not a double-entry general-ledger trial balance',
    };
  }

  async getFinancialSummary(businessId: string, filter: FinancialReportQueryDto, userId?: string) {
    if (userId) await this.assertReportAccess(businessId, userId);
    if (filter.periodId && filter.dateAs)
      throw new BadRequestException('Use periodId or dateAs, not both');
    const period = filter.periodId
      ? await this.prisma.accountingPeriod.findFirst({
          where: { id: filter.periodId, businessId },
        })
      : null;
    if (filter.periodId && !period) throw new NotFoundException('Accounting period not found');
    const asOf = period ? period.endDate : await this.parseAsOf(businessId, filter.dateAs);
    const [sales, returns, pos, expenses, payments, business] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: { businessId, status: { notIn: ['DRAFT', 'CANCELLED'] }, issuedDate: { lte: asOf } },
      }),
      this.prisma.salesReturn.findMany({
        where: { businessId, status: { in: ['RECEIVED', 'COMPLETED'] }, returnDate: { lte: asOf } },
        include: { invoice: { select: { totalAmount: true, taxAmount: true } } },
      }),
      this.prisma.purchaseOrder.findMany({
        where: { businessId, status: { notIn: ['DRAFT', 'CANCELLED'] }, orderDate: { lte: asOf } },
      }),
      this.prisma.expense.findMany({
        where: { businessId, status: { in: ['APPROVED', 'PAID'] }, expenseDate: { lte: asOf } },
      }),
      this.prisma.payment.findMany({
        where: { businessId, status: { in: ACTIVE_PAYMENT_STATUSES }, paymentDate: { lte: asOf } },
      }),
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: { currency: true, timezone: true },
      }),
    ]);
    const inventoryValuation = await this.inventory.getStockValuationReport(businessId, '', {});
    const inflows = roundMoney(
      payments.filter((p) => paymentDirection(p) === 'INFLOW').reduce((s, p) => s + p.amount, 0),
    );
    const outflows = roundMoney(
      payments.filter((p) => paymentDirection(p) === 'OUTFLOW').reduce((s, p) => s + p.amount, 0),
    );
    const { net: totalSalesAmount, tax: totalSalesTaxAmount } = netSalesAndTax(sales, returns);
    const totalPurchasesAmount = roundMoney(pos.reduce((s, p) => s + p.totalAmount, 0));
    const totalExpensesAmount = roundMoney(expenses.reduce((s, e) => s + e.amount, 0));
    const costOfGoodsSold = await this.costOfGoodsSold(businessId, new Date(0), asOf);
    const [receivables, payables] = await Promise.all([
      this.receivableBalances(businessId, asOf),
      this.payableBalances(businessId, asOf),
    ]);
    const totalReceivables = receivables.total;
    const totalPayables = payables.total;
    const totalInventoryValue = roundMoney(inventoryValuation.totalValue);
    const expensePaid = this.sumBy(
      payments.filter((p) => p.expenseId),
      (p) => p.expenseId!,
    );
    const unpaidExpenses = expenses.reduce(
      (s, e) => s + Math.max(0, e.amount - (expensePaid.get(e.id) || 0)),
      0,
    );
    return {
      // The business's calendar day: just after midnight EAT the UTC date is still yesterday.
      period:
        period?.period || 'As of ' + localDay(asOf, business?.timezone || 'Africa/Dar_es_Salaam'),
      asOf,
      currency: business?.currency || 'TZS',
      totalSalesAmount,
      totalSalesTaxAmount,
      totalPurchasesAmount,
      totalExpensesAmount,
      totalPayments: inflows,
      totalReceivables,
      totalPayables,
      totalInventoryValue,
      inventoryValueAsOf: new Date(),
      inventoryValuationMethod: inventoryValuation.costingMethod,
      costOfGoodsSold,
      netIncome: roundMoney(totalSalesAmount - costOfGoodsSold - totalExpensesAmount),
      cashOnHand: roundMoney(inflows - outflows),
      netCashFlow: roundMoney(inflows - outflows),
      unpaidExpenses: roundMoney(unpaidExpenses),
    };
  }

  /** As-of instant for ageing/balance reports: a YYYY-MM-DD means the end of that business day. */
  private async parseAsOf(businessId: string, input?: string) {
    if (!input) return new Date();
    return this.reportInstant(input, await this.businessTimeZone(businessId), 'end');
  }

  private async costOfGoodsSold(businessId: string, start: Date, end: Date) {
    const [movements, balances, business] = await Promise.all([
      this.prisma.inventoryMovement.findMany({
        where: { businessId, product: { businessId }, location: { businessId } },
        include: { product: { select: { buyingPrice: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.stockBalance.findMany({
        where: { product: { businessId }, location: { businessId } },
        select: {
          productId: true,
          locationId: true,
          quantity: true,
          product: { select: { buyingPrice: true } },
        },
      }),
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: { costingMethod: true },
      }),
    ]);
    const method = business?.costingMethod || 'WEIGHTED_AVERAGE';
    if (!['FIFO', 'LIFO', 'WEIGHTED_AVERAGE'].includes(method))
      throw new BadRequestException('Unsupported valuation method');
    const balanceByKey = new Map(
      balances.map((balance) => [
        `${balance.productId}:${balance.locationId}`,
        { quantity: balance.quantity, fallback: balance.product.buyingPrice },
      ]),
    );
    const movementsByKey = new Map<string, typeof movements>();
    for (const movement of movements) {
      const key = `${movement.productId}:${movement.locationId}`;
      const rows = movementsByKey.get(key) || [];
      rows.push(movement);
      movementsByKey.set(key, rows);
    }
    let cogs = 0;
    for (const [key, rows] of movementsByKey) {
      const balance = balanceByKey.get(key);
      const fallback = balance?.fallback ?? rows[0]?.product.buyingPrice ?? 0;
      const movementQuantity = rows.reduce((sum, movement) => sum + movement.quantity, 0);
      const openingQuantity = Math.max(0, (balance?.quantity || 0) - movementQuantity);
      const layers: Array<{ quantity: number; unitCost: number }> =
        openingQuantity > 0 ? [{ quantity: openingQuantity, unitCost: fallback }] : [];
      let shortage = 0;
      for (const movement of rows) {
        if (movement.createdAt > end) break;
        if (movement.quantity > 0) {
          const replenished = Math.min(shortage, movement.quantity);
          shortage = Math.max(0, shortage - replenished);
          const added = Math.max(0, movement.quantity - replenished);
          if (added > 0) layers.push({ quantity: added, unitCost: movement.unitCost ?? fallback });
          if (method === 'WEIGHTED_AVERAGE') {
            const quantity = layers.reduce((sum, layer) => sum + layer.quantity, 0);
            const value = layers.reduce((sum, layer) => sum + layer.quantity * layer.unitCost, 0);
            if (quantity > 0) {
              layers.splice(0, layers.length, { quantity, unitCost: value / quantity });
            }
          }
          if (
            movement.createdAt >= start &&
            ['SALE_REVERSAL', 'CUSTOMER_RETURN'].includes(movement.type)
          ) {
            cogs -= movement.quantity * (movement.unitCost ?? fallback);
          }
        } else if (movement.quantity < 0) {
          let remaining = -movement.quantity;
          let consumedValue = 0;
          const indexes = method === 'LIFO' ? [...layers.keys()].reverse() : [...layers.keys()];
          for (const index of indexes) {
            if (remaining <= 1e-8) break;
            const used = Math.min(layers[index].quantity, remaining);
            consumedValue += used * layers[index].unitCost;
            layers[index].quantity -= used;
            remaining -= used;
          }
          for (let index = layers.length - 1; index >= 0; index--)
            if (layers[index].quantity <= 1e-8) layers.splice(index, 1);
          if (remaining > 1e-8) {
            shortage += remaining;
            consumedValue += remaining * fallback;
          }
          if (movement.createdAt >= start && movement.type === 'SALE') {
            cogs +=
              Math.abs(movement.quantity) *
              (movement.unitCost ?? consumedValue / Math.abs(movement.quantity));
          }
        }
      }
    }
    return roundMoney(cogs);
  }

  private sumBy<T>(rows: T[], key: (row: T) => string) {
    const map = new Map<string, number>();
    for (const row of rows)
      map.set(
        key(row),
        (map.get(key(row)) || 0) + Number((row as any).amount ?? (row as any).totalAmount ?? 0),
      );
    return map;
  }

  private nextPaymentNumber(tx: Prisma.TransactionClient, businessId: string, date: Date) {
    return nextPaymentNumber(tx, businessId, date);
  }

  private async retrySerializationConflict<T>(
    operation: () => Promise<T>,
    maxAttempts = 5,
  ): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await operation();
      } catch (error) {
        const serializationConflict =
          error instanceof Prisma.PrismaClientKnownRequestError
            ? error.code === 'P2034' || (error.code === 'P2010' && error.meta?.code === '40001')
            : false;
        if (!serializationConflict || attempt >= maxAttempts) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * 20));
      }
    }
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    userId: string,
    entityType: string,
    entityId: string,
    action: string,
    before: any,
    after: any,
  ) {
    await tx.auditLog.create({
      data: {
        businessId,
        userId,
        entityType,
        entityId,
        action,
        beforeData: before ? JSON.stringify(before) : null,
        afterData: after ? JSON.stringify(after) : null,
        description: `${action} ${entityType}`,
      },
    });
  }

  private mapWriteError(error: any, conflictMessage: string): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002')
        throw new ConflictException('The supplied number or idempotency key is already in use');
      if (error.code === 'P2034' || (error.code === 'P2010' && error.meta?.code === '40001'))
        throw new ConflictException(conflictMessage);
    }
    throw error;
  }
}
