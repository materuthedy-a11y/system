import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import { v4 as uuid } from 'uuid';
import { LoggerService } from '../common/logger/logger.service';
import { PrismaService } from '../database/prisma.service';
import {
  assertAccountingPeriodOpen,
  businessDayBounds,
  businessLocalDay,
  isRealCalendarDay,
} from '../common/utils/accounting-period.util';
import { businessYearMonth, nextPaymentNumber } from '../common/utils/payment-number.util';
import { normalizeDocumentPrefix } from '../common/utils/document-number.util';
import { permissionDeniedMessage } from '../common/utils/permission-message.util';
import { accessibleLocationIds, assertLocationAccess } from '../common/utils/location-access.util';
import { InventoryService } from '../inventory/inventory.service';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationEventType } from '../notifications/dto';
import {
  ApplyDiscountDto,
  CreateSalesInvoiceDto,
  CreateSalesReturnDto,
  SalesCancelDto,
  SalesInvoiceFilterDto,
  SalesInvoiceResponseDto,
  SalesPaymentDto,
  SalesPaymentResponseDto,
  SalesRejectDto,
  SalesReturnFilterDto,
  SettleSalesReturnDto,
  SalesReturnResponseDto,
  UpdateSalesInvoiceDto,
} from './dto';

const money = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;
const EPSILON = 1e-8;
const termsDays: Record<string, number> = {
  'NET-7': 7,
  'NET-14': 14,
  'NET-30': 30,
  'NET-45': 45,
  'NET-60': 60,
  COD: 0,
  PREPAID: 0,
};
const invoiceInclude = {
  customer: true,
  location: true,
  business: { select: { currency: true } },
  items: { include: { product: true } },
  payments: { select: { amount: true, status: true } },
  returns: { select: { id: true, status: true, totalAmount: true } },
} satisfies Prisma.SalesInvoiceInclude;
type InvoiceDetails = Prisma.SalesInvoiceGetPayload<{ include: typeof invoiceInclude }>;

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: LoggerService,
    private readonly inventory: InventoryService,
    private readonly notifications: NotificationsService,
  ) {}

  async getInvoiceOptions(businessId: string, userId: string) {
    const accessibleIds = await accessibleLocationIds(this.prisma, businessId, userId);
    const [business, defaultTaxRate, locations, salespeople, customers, settings] =
      await Promise.all([
        this.prisma.business.findUnique({
          where: { id: businessId },
          select: { currency: true, taxPercentage: true },
        }),
        this.prisma.taxRate.findFirst({
          where: {
            businessId,
            isActive: true,
            isDefault: true,
            appliesTo: { in: ['SALES', 'BOTH'] },
          },
          select: { rate: true },
        }),
        this.prisma.location.findMany({
          where: {
            businessId,
            isActive: true,
            ...(accessibleIds ? { id: { in: accessibleIds } } : {}),
          },
          orderBy: { createdAt: 'desc' },
          select: { id: true, name: true, code: true, isActive: true },
        }),
        this.prisma.user.findMany({
          where: { businessId, isActive: true },
          orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
          select: { id: true, firstName: true, lastName: true },
        }),
        this.prisma.customer.findMany({
          where: { businessId, isActive: true },
          orderBy: { name: 'asc' },
          select: { id: true, name: true },
        }),
        this.prisma.businessSettings.findUnique({
          where: { businessId },
          select: { defaultLocationId: true },
        }),
      ]);
    if (!business) throw new NotFoundException('Business not found');
    return {
      customers,
      locations,
      defaultLocationId: locations.some((location) => location.id === settings?.defaultLocationId)
        ? settings?.defaultLocationId
        : null,
      salespeople: salespeople.map((user) => ({
        id: user.id,
        name: `${user.firstName} ${user.lastName}`.trim(),
      })),
      taxPercentage: defaultTaxRate?.rate ?? business.taxPercentage,
      currency: business.currency,
    };
  }

  async createSalesInvoice(
    businessId: string,
    userId: string,
    dto: CreateSalesInvoiceDto,
  ): Promise<SalesInvoiceResponseDto> {
    const idempotencyHash = dto.idempotencyKey
      ? createHash('sha256').update(dto.idempotencyKey).digest('hex')
      : null;
    await assertLocationAccess(this.prisma, businessId, userId, dto.locationId);
    if (idempotencyHash) {
      const existing = await this.prisma.salesInvoice.findFirst({
        where: { businessId, idempotencyKey: idempotencyHash },
        include: invoiceInclude,
      });
      if (existing) {
        // A retry must be the same request; a reused key with other content is a client error,
        // not a silent success that hides the new invoice the user expected.
        if (!(await this.isSameInvoiceRequest(businessId, existing, dto)))
          throw new ConflictException(
            'This save was already used for a different invoice. Refresh the page and try again.',
          );
        return this.mapInvoice(existing, await this.invoiceRefundTotal(businessId, existing));
      }
    }
    this.exclusiveDiscount(dto.discountAmount, dto.discountPercentage);
    const customer = await this.invoiceableCustomer(this.prisma, businessId, dto.customerId);
    const location = await this.prisma.location.findFirst({
      where: { id: dto.locationId, businessId, isActive: true },
    });
    if (!location) throw new NotFoundException('Active location not found');
    const terms = dto.paymentTerms || customer.paymentTerms;
    if (!Object.prototype.hasOwnProperty.call(termsDays, terms))
      throw new BadRequestException('Invalid payment terms');
    const lines = await this.prepareLines(businessId, dto.items);
    const subtotal = money(lines.reduce((sum, line) => sum + line.total, 0));
    const discount = this.discountFor(subtotal, dto.discountAmount, dto.discountPercentage);
    const [business, defaultTaxRate] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: { taxPercentage: true },
      }),
      this.prisma.taxRate.findFirst({
        where: {
          businessId,
          isActive: true,
          isDefault: true,
          appliesTo: { in: ['SALES', 'BOTH'] },
        },
        select: { rate: true },
      }),
    ]);
    if (!business) throw new NotFoundException('Business not found');
    const taxableAmount = money(subtotal - discount.amount);
    const taxAmount =
      dto.taxAmount !== undefined
        ? money(dto.taxAmount)
        : money(
            (taxableAmount *
              (dto.taxPercentage ?? defaultTaxRate?.rate ?? business.taxPercentage)) /
              100,
          );
    const totalAmount = money(subtotal - discount.amount + taxAmount);
    if (totalAmount < 0) throw new BadRequestException('Invoice total cannot be negative');
    const timeZone = await this.businessTimeZone(this.prisma, businessId);
    const invoiceDate = dto.invoiceDate
      ? this.parseInvoiceDate(dto.invoiceDate, false, timeZone)
      : new Date();
    const dueDate = dto.dueDate
      ? this.parseInvoiceDate(dto.dueDate, true, timeZone)
      : this.dueDate(invoiceDate, terms, timeZone);
    if (dueDate < invoiceDate)
      throw new BadRequestException('Due date cannot be before invoice date');
    const salespersonId = dto.salespersonId || userId;
    const salesperson = await this.prisma.user.findFirst({
      where: { id: salespersonId, businessId, isActive: true },
      select: { id: true },
    });
    if (!salesperson) throw new NotFoundException('Active salesperson not found');
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        if (dto.taxAmount !== undefined || dto.taxPercentage !== undefined)
          await this.assertPermission(tx, businessId, userId, 'settings.edit');
        const grossSubtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
        const lineDiscount = lines.reduce((sum, line) => sum + line.discount, 0);
        // Enforce the role ceiling against entered percentages as well as the
        // combined effective discount. Checking only rounded currency amounts
        // lets a value such as 10.0001% round to 10.00% and slip past the cap.
        const discountPercentage = Math.max(
          dto.discountPercentage ?? 0,
          ...lines.map((line) => line.discountPercentage || 0),
          grossSubtotal > 0 ? ((lineDiscount + discount.amount) / grossSubtotal) * 100 : 0,
        );
        if (discountPercentage > 0)
          await this.assertDiscountLimit(tx, businessId, userId, discountPercentage);
        if (lines.some((line) => line.priceOverridden))
          await this.assertPermission(tx, businessId, userId, 'sales.price_override');
        await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${customer.id} AND "businessId" = ${businessId} FOR UPDATE`;
        if (!['COD', 'PREPAID'].includes(terms)) {
          const outstanding = await this.customerOutstanding(
            tx,
            businessId,
            customer.id,
            customer.openingBalance,
          );
          if (outstanding + totalAmount > customer.creditLimit + 1e-8)
            throw new BadRequestException('Invoice would exceed the customer credit limit');
        }
        if (dto.invoiceNumber)
          await this.assertNumberFree(tx, 'invoice', businessId, dto.invoiceNumber);
        const invoiceNumber = dto.invoiceNumber || (await this.nextInvoiceNumber(tx, businessId));
        const invoice = await tx.salesInvoice.create({
          data: {
            id: uuid(),
            businessId,
            customerId: customer.id,
            locationId: location.id,
            invoiceNumber,
            invoiceDate,
            dueDate,
            status: 'DRAFT',
            subtotal,
            discountAmount: discount.amount,
            discountPercent: discount.percentage,
            taxAmount,
            totalAmount,
            totalPaid: 0,
            balance: totalAmount,
            paymentTerms: terms,
            salespersonId: salesperson.id,
            referenceNumber: dto.referenceNumber,
            idempotencyKey: idempotencyHash,
            notes: dto.notes,
            attachments: dto.attachments ? JSON.stringify(dto.attachments) : null,
            createdBy: userId,
          },
        });
        await tx.salesInvoiceItem.createMany({
          data: lines.map((line, index) => ({
            id: uuid(),
            invoiceId: invoice.id,
            lineNo: index + 1,
            productId: line.productId,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discount: line.discount,
            discountPercentage: line.discountPercentage,
            total: line.total,
            batchNumber: line.batchNumber,
            expiryDate: line.expiryDate,
            notes: line.notes,
          })),
        });
        await this.audit(tx, businessId, userId, 'SalesInvoice', invoice.id, 'CREATE', null, {
          invoiceNumber,
          customerId: customer.id,
          totalAmount,
        });
        return invoice.id;
      });
    } catch (error) {
      if (this.uniqueViolation(error)) throw new ConflictException('Invoice number already exists');
      throw error;
    }
    this.logger.log(`[SALES] Invoice created: ${id}`);
    const created = await this.getSalesInvoiceById(businessId, id);
    await this.notifications.publishEvent({
      businessId,
      eventType: NotificationEventType.INVOICE_CREATED,
      referenceId: id,
      referenceType: 'SalesInvoice',
      variables: {
        invoiceNumber: created.invoiceNumber,
        customerName: created.customerName,
        totalAmount: created.totalAmount,
      },
    });
    return created;
  }

  async getSalesInvoiceById(
    businessId: string,
    invoiceId: string,
    userId?: string,
  ): Promise<SalesInvoiceResponseDto> {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    const invoice = await this.prisma.salesInvoice.findFirst({
      where: {
        id: invoiceId,
        businessId,
        ...(accessibleIds ? { locationId: { in: accessibleIds } } : {}),
      },
      include: invoiceInclude,
    });
    if (!invoice) throw new NotFoundException('Sales invoice not found');
    return this.mapInvoice(invoice, await this.invoiceRefundTotal(businessId, invoice));
  }

  private async invoiceRefundTotal(
    businessId: string,
    invoice: { returns: Array<{ id: string; status: string }> },
  ): Promise<number> {
    const returnIds = invoice.returns
      .filter((ret) => ['RECEIVED', 'COMPLETED'].includes(ret.status))
      .map((ret) => ret.id);
    if (!returnIds.length) return 0;
    const refunds = await this.prisma.payment.aggregate({
      where: {
        businessId,
        referenceType: 'SalesReturn',
        referenceId: { in: returnIds },
        status: { in: ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED'] },
      },
      _sum: { amount: true },
    });
    return money(refunds._sum.amount || 0);
  }

  async getAllSalesInvoices(businessId: string, userId: string, filter: SalesInvoiceFilterDto) {
    const accessibleIds = await accessibleLocationIds(this.prisma, businessId, userId);
    if (filter.locationId) {
      const location = await this.prisma.location.findFirst({
        where: { id: filter.locationId, businessId },
        select: { id: true },
      });
      if (!location) throw new NotFoundException('Location not found');
    }
    const page = Math.max(1, Math.floor(Number(filter.page) || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(filter.limit) || 20)));
    const selectedDate: Prisma.DateTimeFilter = {};
    if (filter.dateFrom || filter.dateTo) {
      const timeZone = await this.businessTimeZone(this.prisma, businessId);
      if (filter.dateFrom) selectedDate.gte = this.calendarDay(filter.dateFrom, timeZone).start;
      if (filter.dateTo) selectedDate.lte = this.calendarDay(filter.dateTo, timeZone).end;
    }
    if (selectedDate.gte && selectedDate.lte && selectedDate.gte > selectedDate.lte)
      throw new BadRequestException('Start date must be on or before end date');
    // A location filter narrows the user's accessible locations; it must never widen them.
    const locationIds = filter.locationId
      ? accessibleIds && !accessibleIds.includes(filter.locationId)
        ? []
        : [filter.locationId]
      : accessibleIds;
    const where: Prisma.SalesInvoiceWhereInput = {
      businessId,
      ...(locationIds ? { locationId: { in: locationIds } } : {}),
      ...(filter.customerId && { customerId: filter.customerId }),
      ...(filter.salespersonId && { salespersonId: filter.salespersonId }),
      ...(filter.search && {
        OR: [
          { invoiceNumber: { contains: filter.search, mode: 'insensitive' } },
          { customer: { name: { contains: filter.search, mode: 'insensitive' } } },
        ],
      }),
      ...(Object.keys(selectedDate).length > 0 &&
        (filter.dateBasis === 'ISSUED'
          ? { issuedDate: selectedDate }
          : { invoiceDate: selectedDate })),
      ...(filter.status === 'OVERDUE'
        ? {
            status: { in: ['ISSUED', 'PARTIALLY_PAID'] },
            dueDate: { lt: new Date() },
            balance: { gt: 0 },
          }
        : filter.status === 'ISSUED' || filter.status === 'PARTIALLY_PAID'
          ? {
              status: filter.status,
              balance: { gt: 0 },
              AND: [{ OR: [{ dueDate: null }, { dueDate: { gte: new Date() } }] }],
            }
          : filter.status && { status: filter.status }),
    };
    const direction = filter.sortOrder === 'asc' ? 'asc' : 'desc';
    const orderBy: Record<string, Prisma.SalesInvoiceOrderByWithRelationInput> = {
      invoiceNumber: { invoiceNumber: direction },
      totalAmount: { totalAmount: direction },
      invoiceDate: { invoiceDate: direction },
      issuedDate: { issuedDate: direction },
      dueDate: { dueDate: direction },
      createdAt: { createdAt: direction },
    };
    const sortBy = filter.sortBy || 'createdAt';
    const primaryOrder: Prisma.SalesInvoiceOrderByWithRelationInput = orderBy[sortBy] || {
      createdAt: 'desc',
    };
    const stableOrderBy: Prisma.SalesInvoiceOrderByWithRelationInput[] =
      sortBy === 'invoiceNumber' ? [primaryOrder] : [primaryOrder, { invoiceNumber: direction }];
    const [rows, total] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where,
        include: invoiceInclude,
        orderBy: stableOrderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.salesInvoice.count({ where }),
    ]);
    const refundTotals = new Map<string, number>();
    {
      const returnIds = rows.flatMap((row) =>
        row.returns
          .filter((ret) => ['RECEIVED', 'COMPLETED'].includes(ret.status))
          .map((r) => r.id),
      );
      if (returnIds.length) {
        const refunds = await this.prisma.payment.groupBy({
          by: ['referenceId'],
          where: {
            businessId,
            referenceType: 'SalesReturn',
            referenceId: { in: returnIds },
            status: { in: ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED'] },
          },
          _sum: { amount: true },
        });
        const refundByReturn = new Map(
          refunds.map((row) => [row.referenceId, money(row._sum.amount || 0)]),
        );
        for (const row of rows)
          refundTotals.set(
            row.id,
            money(
              row.returns
                .filter((ret) => ['RECEIVED', 'COMPLETED'].includes(ret.status))
                .reduce((sum, ret) => sum + (refundByReturn.get(ret.id) || 0), 0),
            ),
          );
      }
    }
    return {
      data: rows.map((row) => this.mapInvoice(row, refundTotals.get(row.id) || 0)),
      total,
      page,
      limit,
    };
  }

  async updateSalesInvoice(
    businessId: string,
    invoiceId: string,
    userId: string,
    dto: UpdateSalesInvoiceDto,
  ): Promise<SalesInvoiceResponseDto> {
    this.exclusiveDiscount(dto.discountAmount, dto.discountPercentage);
    await this.prisma.$transaction(async (tx) => {
      await this.lockInvoice(tx, businessId, invoiceId);
      const before = await tx.salesInvoice.findFirst({
        where: { id: invoiceId, businessId },
        include: { items: true },
      });
      if (!before) throw new NotFoundException('Sales invoice not found');
      if (before.status !== 'DRAFT')
        throw new BadRequestException('Only DRAFT invoices can be updated');
      await assertLocationAccess(this.prisma, businessId, userId, before.locationId);
      if (dto.taxAmount !== undefined || dto.taxPercentage !== undefined)
        await this.assertPermission(tx, businessId, userId, 'settings.edit');
      const customerId = dto.customerId || before.customerId;
      const locationId = dto.locationId || before.locationId;
      await assertLocationAccess(this.prisma, businessId, userId, locationId);
      const customer = await this.invoiceableCustomer(tx, businessId, customerId);
      if (!(await tx.location.findFirst({ where: { id: locationId, businessId, isActive: true } })))
        throw new NotFoundException('Active location not found');
      const terms = dto.paymentTerms || before.paymentTerms;
      if (!Object.prototype.hasOwnProperty.call(termsDays, terms))
        throw new BadRequestException('Invalid payment terms');
      const timeZone = await this.businessTimeZone(tx, businessId);
      const invoiceDate = dto.invoiceDate
        ? this.parseInvoiceDate(dto.invoiceDate, false, timeZone)
        : before.invoiceDate;
      const dueDate = dto.dueDate
        ? this.parseInvoiceDate(dto.dueDate, true, timeZone)
        : dto.invoiceDate || dto.paymentTerms
          ? this.dueDate(invoiceDate, terms, timeZone)
          : before.dueDate;
      if (dueDate && dueDate < invoiceDate)
        throw new BadRequestException('Due date cannot be before invoice date');
      const salespersonId = dto.salespersonId || before.salespersonId || userId;
      const salesperson = await tx.user.findFirst({
        where: { id: salespersonId, businessId, isActive: true },
        select: { id: true },
      });
      if (!salesperson) throw new NotFoundException('Active salesperson not found');
      const lines = dto.items
        ? await this.prepareLines(businessId, dto.items)
        : before.items.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            priceOverridden: false,
            discount: i.discount,
            discountPercentage: i.discountPercentage,
            total: i.total,
            batchNumber: i.batchNumber,
            expiryDate: i.expiryDate,
            notes: i.notes,
          }));
      const subtotal = money(lines.reduce((sum, line) => sum + line.total, 0));
      const discount = this.discountFor(
        subtotal,
        dto.discountAmount !== undefined
          ? dto.discountAmount
          : dto.discountPercentage !== undefined
            ? undefined
            : before.discountAmount,
        dto.discountPercentage !== undefined
          ? dto.discountPercentage
          : dto.discountAmount !== undefined
            ? undefined
            : before.discountPercent,
      );
      const taxableAmountBefore = money(before.subtotal - before.discountAmount);
      const business = await tx.business.findUnique({
        where: { id: businessId },
        select: { taxPercentage: true },
      });
      if (!business) throw new NotFoundException('Business not found');
      const taxableBaseChanged =
        dto.items !== undefined ||
        dto.discountAmount !== undefined ||
        dto.discountPercentage !== undefined;
      const grossSubtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
      const lineDiscount = lines.reduce((sum, line) => sum + line.discount, 0);
      // Keep the same cap check for draft edits; include raw user-entered
      // percentages before currency rounding and the aggregate effective rate.
      const discountPercentage = Math.max(
        dto.discountPercentage ?? 0,
        ...lines.map((line) => line.discountPercentage || 0),
        grossSubtotal > 0 ? ((lineDiscount + discount.amount) / grossSubtotal) * 100 : 0,
      );
      if (discountPercentage > 1e-8)
        await this.assertDiscountLimit(tx, businessId, userId, discountPercentage);
      if (dto.items && lines.some((line) => line.priceOverridden))
        await this.assertPermission(tx, businessId, userId, 'sales.price_override');
      const effectiveTaxPercentage =
        dto.taxPercentage ??
        (taxableAmountBefore > 0
          ? (before.taxAmount / taxableAmountBefore) * 100
          : business.taxPercentage);
      const taxableAmount = money(subtotal - discount.amount);
      const taxAmount =
        dto.taxAmount !== undefined
          ? money(dto.taxAmount)
          : dto.taxPercentage !== undefined || taxableBaseChanged
            ? money((taxableAmount * effectiveTaxPercentage) / 100)
            : before.taxAmount;
      const totalAmount = money(subtotal - discount.amount + taxAmount);
      if (totalAmount < 0) throw new BadRequestException('Invoice total cannot be negative');
      if (!['COD', 'PREPAID'].includes(terms)) {
        await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${customerId} AND "businessId" = ${businessId} FOR UPDATE`;
        const outstanding = await this.customerOutstanding(
          tx,
          businessId,
          customerId,
          customer.openingBalance,
        );
        if (outstanding + totalAmount > customer.creditLimit + 1e-8)
          throw new BadRequestException('Invoice would exceed the customer credit limit');
      }
      if (dto.items) {
        await tx.salesInvoiceItem.deleteMany({ where: { invoiceId } });
        await tx.salesInvoiceItem.createMany({
          data: lines.map((line, index) => ({
            id: uuid(),
            invoiceId,
            lineNo: index + 1,
            productId: line.productId,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discount: line.discount,
            discountPercentage: line.discountPercentage,
            total: line.total,
            batchNumber: line.batchNumber,
            expiryDate: line.expiryDate,
            notes: line.notes,
          })),
        });
      }
      const updated = await tx.salesInvoice.update({
        where: { id: invoiceId },
        data: {
          customerId,
          locationId,
          invoiceDate,
          paymentTerms: terms,
          dueDate,
          salespersonId: salesperson.id,
          subtotal,
          discountAmount: discount.amount,
          discountPercent: discount.percentage,
          taxAmount,
          totalAmount,
          balance: totalAmount,
          ...(dto.referenceNumber !== undefined && { referenceNumber: dto.referenceNumber }),
          ...(dto.notes !== undefined && { notes: dto.notes }),
          ...(dto.attachments !== undefined && { attachments: JSON.stringify(dto.attachments) }),
        },
      });
      await this.audit(
        tx,
        businessId,
        userId,
        'SalesInvoice',
        invoiceId,
        'UPDATE',
        before,
        updated,
      );
    });
    return this.getSalesInvoiceById(businessId, invoiceId);
  }

  async issueSalesInvoice(
    businessId: string,
    invoiceId: string,
    userId: string,
  ): Promise<SalesInvoiceResponseDto> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockInvoice(tx, businessId, invoiceId);
      const invoice = await tx.salesInvoice.findFirst({
        where: { id: invoiceId, businessId },
        include: { items: { include: { product: true } }, customer: true },
      });
      if (!invoice) throw new NotFoundException('Sales invoice not found');
      if (invoice.status !== 'DRAFT')
        throw new BadRequestException('Only DRAFT invoices can be issued');
      await assertLocationAccess(this.prisma, businessId, userId, invoice.locationId);
      await assertAccountingPeriodOpen(tx, businessId, new Date());
      if (!invoice.items.length)
        throw new BadRequestException('Invoice must have at least one item');
      const customer = await this.invoiceableCustomer(tx, businessId, invoice.customerId);
      if (!['COD', 'PREPAID'].includes(invoice.paymentTerms)) {
        await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${customer.id} AND "businessId" = ${businessId} FOR UPDATE`;
        const outstanding = await this.customerOutstanding(
          tx,
          businessId,
          customer.id,
          customer.openingBalance,
          invoiceId,
        );
        if (outstanding + invoice.totalAmount > customer.creditLimit + 1e-8)
          throw new BadRequestException(
            'Issuing this invoice would exceed the customer credit limit',
          );
      }
      const business = await tx.business.findUnique({
        where: { id: businessId },
        select: { allowNegativeStock: true },
      });
      if (!business) throw new NotFoundException('Business not found');
      const quantities = this.aggregateQuantities(invoice.items);
      const unitCostByProduct = new Map<string, number>();
      const expiryAllocationsByProduct = new Map<
        string,
        Awaited<ReturnType<InventoryService['allocateExpiryTrackedStock']>>
      >();
      for (const [productId, quantity] of [...quantities].sort(([a], [b]) => a.localeCompare(b))) {
        await tx.stockBalance.upsert({
          where: { productId_locationId: { productId, locationId: invoice.locationId } },
          create: {
            id: uuid(),
            businessId,
            productId,
            locationId: invoice.locationId,
            quantity: 0,
          },
          update: {},
        });
        const locked = await tx.$queryRaw<
          Array<{ quantity: number }>
        >`SELECT "quantity" FROM "StockBalance" WHERE "productId" = ${productId} AND "locationId" = ${invoice.locationId} FOR UPDATE`;
        const available = Number(locked[0]?.quantity || 0);
        if (available < quantity && !business.allowNegativeStock)
          throw new BadRequestException(
            `Insufficient stock for ${invoice.items.find((item) => item.productId === productId)?.product.name || productId}; available: ${available}`,
          );
        const product = invoice.items.find((item) => item.productId === productId)?.product;
        unitCostByProduct.set(
          productId,
          await this.inventory.outgoingUnitCost(
            tx,
            businessId,
            productId,
            invoice.locationId,
            quantity,
            available,
            product?.buyingPrice || 0,
          ),
        );
        if (product?.requiresExpiry) {
          expiryAllocationsByProduct.set(
            productId,
            await this.inventory.allocateExpiryTrackedStock(
              tx,
              businessId,
              productId,
              invoice.locationId,
              quantity,
              available,
              product.name,
            ),
          );
        }
        await tx.stockBalance.update({
          where: { productId_locationId: { productId, locationId: invoice.locationId } },
          data: { quantity: available - quantity, lastMovementAt: new Date() },
        });
      }
      for (const [productId, quantity] of quantities) {
        const allocations = expiryAllocationsByProduct.get(productId);
        const productName =
          invoice.items.find((item) => item.productId === productId)?.product.name || productId;
        const movements = allocations?.length
          ? allocations.map((allocation) => ({
              quantity: -allocation.quantity,
              batchNumber: allocation.batchNumber,
              expiryDate: allocation.expiryDate,
              notes: `Invoice ${invoice.invoiceNumber} · batch ${allocation.batchNumber}`,
            }))
          : [
              {
                quantity: -quantity,
                batchNumber: null,
                expiryDate: null,
                notes: `Invoice ${invoice.invoiceNumber}`,
              },
            ];
        for (const movement of movements) {
          await tx.inventoryMovement.create({
            data: {
              id: uuid(),
              businessId,
              productId,
              locationId: invoice.locationId,
              type: 'SALE',
              quantity: movement.quantity,
              referenceId: invoiceId,
              referenceType: 'SalesInvoice',
              notes: movement.notes || `Invoice ${invoice.invoiceNumber} · ${productName}`,
              unitCost: unitCostByProduct.get(productId),
              batchNumber: movement.batchNumber,
              expiryDate: movement.expiryDate,
              createdBy: userId,
            },
          });
        }
      }
      const now = new Date();
      const updated = await tx.salesInvoice.update({
        where: { id: invoiceId },
        data: { status: 'ISSUED', issuedDate: now, approvedBy: userId, approvedAt: now },
      });
      await this.audit(
        tx,
        businessId,
        userId,
        'SalesInvoice',
        invoiceId,
        'ISSUE',
        invoice,
        updated,
      );
    });
    const issued = await this.getSalesInvoiceById(businessId, invoiceId);
    await Promise.all(
      [...new Set(issued.items.map((item) => item.productId))].map((productId) =>
        this.notifications.checkStockLevel(businessId, productId, issued.locationId),
      ),
    );
    const contact = await this.prisma.salesInvoice.findFirst({
      where: { id: invoiceId, businessId },
      select: { customer: { select: { name: true, email: true } } },
    });
    await this.notifications.publishEvent({
      businessId,
      eventType: NotificationEventType.SALES_INVOICE_ISSUED,
      referenceId: invoiceId,
      referenceType: 'SalesInvoice',
      variables: {
        invoiceNumber: issued.invoiceNumber,
        customerName: issued.customerName,
        totalAmount: issued.totalAmount,
      },
      externalRecipients: contact?.customer.email
        ? [{ email: contact.customer.email, name: contact.customer.name }]
        : [],
    });
    return issued;
  }

  async applyDiscount(
    businessId: string,
    invoiceId: string,
    userId: string,
    dto: ApplyDiscountDto,
  ): Promise<SalesInvoiceResponseDto> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockInvoice(tx, businessId, invoiceId);
      const invoice = await tx.salesInvoice.findFirst({ where: { id: invoiceId, businessId } });
      if (!invoice) throw new NotFoundException('Sales invoice not found');
      await assertLocationAccess(this.prisma, businessId, userId, invoice.locationId);
      if (invoice.status !== 'DRAFT')
        throw new BadRequestException('Discounts can only be applied to DRAFT invoices');
      await this.assertDiscountLimit(tx, businessId, userId, dto.percentage);
      const amount = money((invoice.subtotal * dto.percentage) / 100);
      const business = await tx.business.findUnique({
        where: { id: businessId },
        select: { taxPercentage: true },
      });
      if (!business) throw new NotFoundException('Business not found');
      const taxableBefore = money(invoice.subtotal - invoice.discountAmount);
      const rate =
        taxableBefore > 0 ? (invoice.taxAmount / taxableBefore) * 100 : business.taxPercentage;
      const taxableAfter = money(invoice.subtotal - amount);
      const taxAmount = money((taxableAfter * rate) / 100);
      const updated = await tx.salesInvoice.update({
        where: { id: invoiceId },
        data: {
          discountPercent: dto.percentage,
          discountAmount: amount,
          taxAmount,
          totalAmount: money(taxableAfter + taxAmount),
          balance: money(taxableAfter + taxAmount),
        },
      });
      await this.audit(
        tx,
        businessId,
        userId,
        'SalesInvoice',
        invoiceId,
        'APPLY_DISCOUNT',
        invoice,
        { ...updated, reason: dto.reason },
      );
    });
    return this.getSalesInvoiceById(businessId, invoiceId);
  }

  async createSalesPayment(
    businessId: string,
    invoiceId: string,
    userId: string,
    dto: SalesPaymentDto,
    idempotencyKey?: string,
  ): Promise<SalesPaymentResponseDto> {
    const paymentDate = dto.paymentDate ? new Date(dto.paymentDate) : new Date();
    if (!Number.isFinite(paymentDate.getTime()))
      throw new BadRequestException('Invalid paymentDate');
    let paymentId: string;
    try {
      paymentId = await this.prisma.$transaction(async (tx) => {
        await this.lockInvoice(tx, businessId, invoiceId);
        const invoice = await tx.salesInvoice.findFirst({ where: { id: invoiceId, businessId } });
        if (!invoice) throw new NotFoundException('Sales invoice not found');
        await assertLocationAccess(this.prisma, businessId, userId, invoice.locationId);
        await assertAccountingPeriodOpen(tx, businessId, paymentDate);
        if (['DRAFT', 'CANCELLED'].includes(invoice.status))
          throw new BadRequestException('Payments require an issued invoice');
        const method = await tx.paymentMethod.findFirst({
          where: { id: dto.paymentMethodId, businessId, isActive: true },
        });
        if (!method) throw new BadRequestException('Active payment method not found');
        // Same rule as /payments/create and refunds: e.g. mobile money needs its transaction ID.
        if (method.requiresReference && !dto.reference?.trim())
          throw new BadRequestException(
            'This payment method requires a transaction or reference number',
          );
        const idempotencyHash = idempotencyKey
          ? createHash('sha256').update(idempotencyKey).digest('hex')
          : undefined;
        if (idempotencyHash) {
          const existing = await tx.payment.findFirst({
            where: { businessId, idempotencyKey: idempotencyHash },
          });
          if (existing) {
            const sameRequest =
              existing.invoiceId === invoiceId &&
              existing.amount === money(dto.amount) &&
              existing.paymentMethodId === dto.paymentMethodId &&
              (existing.reference || undefined) === dto.reference &&
              (existing.notes || undefined) === dto.notes &&
              (!dto.paymentDate || existing.paymentDate.getTime() === paymentDate.getTime());
            if (!sameRequest)
              throw new ConflictException('Idempotency key was already used for another payment');
            return existing.id;
          }
        }
        const state = await this.invoicePaymentState(
          tx,
          businessId,
          invoiceId,
          invoice.totalAmount,
        );
        if (state.balance <= 0) throw new BadRequestException('Invoice has no amount due');
        const amount = money(dto.amount);
        if (amount > state.balance + 1e-8)
          throw new BadRequestException(`Payment exceeds balance due (${state.balance})`);
        if (dto.paymentNumber?.trim())
          await this.assertNumberFree(tx, 'payment', businessId, dto.paymentNumber.trim());
        const paymentNumber =
          dto.paymentNumber?.trim() ||
          (await this.nextSalesPaymentNumber(tx, businessId, paymentDate));
        const payment = await tx.payment.create({
          data: {
            id: uuid(),
            businessId,
            paymentNumber,
            idempotencyKey: idempotencyHash,
            paymentDate,
            customerId: invoice.customerId,
            invoiceId,
            // Register filters and the payment detail read these columns directly.
            referenceType: 'SalesInvoice',
            referenceId: invoiceId,
            direction: 'INFLOW',
            amount,
            paymentMethodId: dto.paymentMethodId,
            reference: dto.reference,
            notes: dto.notes,
            status: 'RECORDED',
            createdBy: userId,
          },
        });
        const after = await this.invoicePaymentState(
          tx,
          businessId,
          invoiceId,
          invoice.totalAmount,
        );
        await tx.salesInvoice.update({
          where: { id: invoiceId },
          data: {
            totalPaid: after.totalPaid,
            balance: after.balance,
            status: after.balance <= 0 ? 'PAID' : 'PARTIALLY_PAID',
          },
        });
        await this.audit(tx, businessId, userId, 'SalesInvoice', invoiceId, 'PAYMENT', invoice, {
          paymentId: payment.id,
          amount,
          balance: after.balance,
        });
        // The payment itself is audited like payments from every other screen.
        await this.audit(tx, businessId, userId, 'Payment', payment.id, 'CREATE', null, payment);
        return payment.id;
      });
    } catch (error) {
      if (this.uniqueViolation(error)) throw new ConflictException('Payment number already exists');
      throw error;
    }
    const payment = await this.prisma.payment.findFirst({ where: { id: paymentId, businessId } });
    if (!payment) throw new NotFoundException('Payment not found after creation');
    const invoice = await this.prisma.salesInvoice.findFirst({
      where: { id: invoiceId, businessId },
      include: { customer: { select: { name: true, email: true } } },
    });
    await this.notifications.publishEvent({
      businessId,
      eventType: NotificationEventType.PAYMENT_RECEIVED,
      referenceId: payment.id,
      referenceType: 'Payment',
      idempotencyKey: `PAYMENT_RECEIVED:${payment.id}`,
      variables: {
        paymentNumber: payment.paymentNumber,
        amount: payment.amount,
        invoiceNumber: invoice?.invoiceNumber,
      },
      externalRecipients: invoice?.customer.email
        ? [{ email: invoice.customer.email, name: invoice.customer.name }]
        : [],
    });
    return {
      id: payment.id,
      businessId,
      paymentNumber: payment.paymentNumber,
      paymentDate: payment.paymentDate,
      customerId: payment.customerId || '',
      salesInvoiceId: invoiceId,
      amount: payment.amount,
      paymentMethodId: payment.paymentMethodId,
      reference: payment.reference || undefined,
      notes: payment.notes || undefined,
      status: payment.status,
      createdAt: payment.createdAt,
    };
  }

  async cancelSalesInvoice(
    businessId: string,
    invoiceId: string,
    userId: string,
    dto: SalesCancelDto,
  ): Promise<SalesInvoiceResponseDto> {
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('Cancellation reason is required');
    await this.prisma.$transaction(async (tx) => {
      await this.lockInvoice(tx, businessId, invoiceId);
      const invoice = await tx.salesInvoice.findFirst({
        where: { id: invoiceId, businessId },
        include: { items: { include: { product: true } } },
      });
      if (!invoice) throw new NotFoundException('Sales invoice not found');
      await assertLocationAccess(this.prisma, businessId, userId, invoice.locationId);
      if (invoice.status === 'CANCELLED')
        throw new BadRequestException('Invoice is already cancelled');
      if (invoice.status !== 'DRAFT') {
        await assertAccountingPeriodOpen(tx, businessId, new Date());
        const paymentState = await this.invoicePaymentState(
          tx,
          businessId,
          invoiceId,
          invoice.totalAmount,
        );
        if (paymentState.totalPaid > 0)
          throw new BadRequestException('Reverse/refund invoice payments before cancellation');
        const returns = await tx.salesReturn.count({
          where: { invoiceId, status: { in: ['DRAFT', 'AUTHORIZED', 'RECEIVED', 'COMPLETED'] } },
        });
        if (returns)
          throw new BadRequestException('Resolve sales returns before cancelling the invoice');
        const originalSaleMovements = await tx.inventoryMovement.findMany({
          where: {
            businessId,
            referenceType: 'SalesInvoice',
            referenceId: invoiceId,
            type: 'SALE',
          },
          select: {
            productId: true,
            quantity: true,
            unitCost: true,
            batchNumber: true,
            expiryDate: true,
          },
        });
        const unitCostByProduct = new Map(
          originalSaleMovements.map((movement) => [movement.productId, movement.unitCost]),
        );
        for (const item of invoice.items) {
          const stock = await tx.stockBalance.upsert({
            where: {
              productId_locationId: { productId: item.productId, locationId: invoice.locationId },
            },
            create: {
              id: uuid(),
              businessId,
              productId: item.productId,
              locationId: invoice.locationId,
              quantity: 0,
            },
            update: {},
          });
          const locked = await tx.$queryRaw<
            Array<{ quantity: number }>
          >`SELECT "quantity" FROM "StockBalance" WHERE "id" = ${stock.id} FOR UPDATE`;
          await tx.stockBalance.update({
            where: { id: stock.id },
            data: {
              quantity: Number(locked[0].quantity) + item.quantity,
              lastMovementAt: new Date(),
            },
          });
        }
        for (const movement of originalSaleMovements) {
          const product = invoice.items.find(
            (item) => item.productId === movement.productId,
          )?.product;
          await tx.inventoryMovement.create({
            data: {
              id: uuid(),
              businessId,
              productId: movement.productId,
              locationId: invoice.locationId,
              type: 'SALE_REVERSAL',
              quantity: -movement.quantity,
              referenceId: invoiceId,
              referenceType: 'SalesInvoice',
              notes: `${invoice.invoiceNumber}: ${reason}`,
              unitCost: unitCostByProduct.get(movement.productId) ?? product?.buyingPrice ?? 0,
              batchNumber: movement.batchNumber,
              expiryDate: movement.expiryDate,
              createdBy: userId,
            },
          });
        }
      }
      const updated = await tx.salesInvoice.update({
        where: { id: invoiceId },
        data: {
          status: 'CANCELLED',
          cancelledBy: userId,
          cancelledAt: new Date(),
          notes: [invoice.notes, `[CANCELLED: ${reason}]`].filter(Boolean).join('\n'),
        },
      });
      await this.audit(tx, businessId, userId, 'SalesInvoice', invoiceId, 'CANCEL', invoice, {
        ...updated,
        reason,
      });
    });
    return this.getSalesInvoiceById(businessId, invoiceId);
  }

  async createSalesReturn(
    businessId: string,
    userId: string,
    dto: CreateSalesReturnDto,
  ): Promise<SalesReturnResponseDto> {
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        await this.lockInvoice(tx, businessId, dto.salesInvoiceId);
        const invoice = await tx.salesInvoice.findFirst({
          where: { id: dto.salesInvoiceId, businessId },
          include: { items: { include: { product: true } } },
        });
        if (!invoice) throw new NotFoundException('Sales invoice not found');
        await assertLocationAccess(this.prisma, businessId, userId, invoice.locationId);
        if (['DRAFT', 'CANCELLED'].includes(invoice.status))
          throw new BadRequestException('Returns require an issued invoice');
        const requestedIds = [...new Set(dto.items.map((item) => item.salesInvoiceItemId))];
        const invoiceItems = invoice.items.filter((item) => requestedIds.includes(item.id));
        if (invoiceItems.length !== requestedIds.length)
          throw new BadRequestException('Return lines must belong to the selected invoice');
        const previous = await tx.salesReturnItem.findMany({
          where: {
            salesInvoiceItemId: { in: requestedIds },
            return: {
              businessId,
              status: { in: ['DRAFT', 'AUTHORIZED', 'RECEIVED', 'COMPLETED'] },
            },
          },
        });
        const returned = new Map<string, number>();
        for (const line of previous)
          if (line.salesInvoiceItemId)
            returned.set(
              line.salesInvoiceItemId,
              (returned.get(line.salesInvoiceItemId) || 0) + line.quantity,
            );
        const requested = new Map<string, number>();
        for (const line of dto.items)
          requested.set(
            line.salesInvoiceItemId,
            (requested.get(line.salesInvoiceItemId) || 0) + line.quantity,
          );
        for (const [itemId, quantity] of requested) {
          const original = invoiceItems.find((line) => line.id === itemId)!;
          if ((returned.get(itemId) || 0) + quantity > original.quantity + 1e-8)
            throw new BadRequestException(
              `Return quantity exceeds sold quantity for ${original.product.name}`,
            );
        }
        if (dto.authorizeNow)
          throw new BadRequestException(
            'Returns cannot be self-authorized at creation; create a DRAFT return and have a different approver authorize it',
          );
        if (dto.returnNumber)
          await this.assertNumberFree(tx, 'return', businessId, dto.returnNumber);
        const returnNumber = dto.returnNumber || (await this.nextReturnNumber(tx, businessId));
        const factor =
          invoice.subtotal > 0
            ? Math.max(
                0,
                (invoice.subtotal - invoice.discountAmount + invoice.taxAmount) / invoice.subtotal,
              )
            : 1;
        // Credit comes from the exact (unrounded) unit value. Rounding the unit first and then
        // multiplying over-credits: 5 × 1,380.38 = 6,901.90 for a line that cost 6,901.88.
        // Returning the last units of a line credits exactly what is left of that line's value.
        const quantityBefore = new Map(returned);
        const creditBefore = new Map<string, number>();
        for (const line of previous)
          if (line.salesInvoiceItemId)
            creditBefore.set(
              line.salesInvoiceItemId,
              money((creditBefore.get(line.salesInvoiceItemId) || 0) + line.total),
            );
        const lines = dto.items.map((line) => {
          const source = invoiceItems.find(
            (candidate) => candidate.id === line.salesInvoiceItemId,
          )!;
          const lineValue = source.total * factor;
          const exactUnit = source.quantity > 0 ? lineValue / source.quantity : 0;
          const quantitySoFar = (quantityBefore.get(source.id) || 0) + line.quantity;
          const creditSoFar = creditBefore.get(source.id) || 0;
          const total =
            quantitySoFar >= source.quantity - 1e-8
              ? Math.max(0, money(lineValue - creditSoFar))
              : money(line.quantity * exactUnit);
          quantityBefore.set(source.id, quantitySoFar);
          creditBefore.set(source.id, money(creditSoFar + total));
          return {
            id: uuid(),
            returnId: '',
            productId: source.productId,
            salesInvoiceItemId: source.id,
            quantity: line.quantity,
            unitPrice: money(exactUnit),
            total,
            reason: line.reason,
            notes: line.notes,
          };
        });
        const now = new Date();
        const created = await tx.salesReturn.create({
          data: {
            id: uuid(),
            businessId,
            invoiceId: invoice.id,
            customerId: invoice.customerId,
            returnNumber,
            returnDate: now,
            reason: [...new Set(dto.items.map((line) => line.reason))].join(','),
            totalAmount: money(lines.reduce((sum, line) => sum + line.total, 0)),
            status: 'DRAFT',
            createdBy: userId,
            notes: dto.notes,
          },
        });
        await tx.salesReturnItem.createMany({
          data: lines.map((line) => ({
            id: line.id,
            productId: line.productId,
            salesInvoiceItemId: line.salesInvoiceItemId,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            total: line.total,
            reason: line.reason,
            notes: line.notes,
            returnId: created.id,
          })),
        });
        await this.audit(tx, businessId, userId, 'SalesReturn', created.id, 'CREATE', null, {
          returnNumber,
          invoiceId: invoice.id,
          amount: created.totalAmount,
        });
        return created.id;
      });
    } catch (error) {
      if (this.uniqueViolation(error))
        throw new ConflictException('Sales return number already exists');
      throw error;
    }
    return this.getSalesReturnById(businessId, id);
  }

  async getSalesReturnById(
    businessId: string,
    returnId: string,
    userId?: string,
  ): Promise<SalesReturnResponseDto> {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    const ret = await this.prisma.salesReturn.findFirst({
      where: {
        id: returnId,
        businessId,
        ...(accessibleIds ? { invoice: { locationId: { in: accessibleIds } } } : {}),
      },
      include: {
        invoice: { include: { customer: true, business: { select: { currency: true } } } },
        items: { include: { product: true } },
      },
    });
    if (!ret) throw new NotFoundException('Sales return not found');
    return this.mapReturn(ret);
  }

  async getAllSalesReturns(businessId: string, userId: string, filter: SalesReturnFilterDto) {
    const accessibleIds = await accessibleLocationIds(this.prisma, businessId, userId);
    const page = Math.max(1, Math.floor(Number(filter.page) || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(filter.limit) || 20)));
    if (filter.locationId) {
      const location = await this.prisma.location.findFirst({
        where: { id: filter.locationId, businessId },
        select: { id: true },
      });
      if (!location) throw new NotFoundException('Location not found');
    }
    const where: Prisma.SalesReturnWhereInput = {
      businessId,
      ...(accessibleIds ? { invoice: { locationId: { in: accessibleIds } } } : {}),
      ...(filter.locationId && { AND: [{ invoice: { locationId: filter.locationId } }] }),
      ...(filter.salesInvoiceId && { invoiceId: filter.salesInvoiceId }),
      ...(filter.status && { status: filter.status }),
      ...(filter.search && {
        OR: [
          { returnNumber: { contains: filter.search, mode: 'insensitive' } },
          { invoice: { invoiceNumber: { contains: filter.search, mode: 'insensitive' } } },
          { invoice: { customer: { name: { contains: filter.search, mode: 'insensitive' } } } },
        ],
      }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.salesReturn.findMany({
        where,
        include: {
          invoice: { include: { customer: true, business: { select: { currency: true } } } },
          items: { include: { product: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.salesReturn.count({ where }),
    ]);
    return { data: rows.map((row) => this.mapReturn(row)), total, page, limit };
  }

  async authorizeSalesReturn(
    businessId: string,
    returnId: string,
    userId: string,
  ): Promise<SalesReturnResponseDto> {
    await this.getSalesReturnById(businessId, returnId, userId);
    await this.prisma.$transaction(async (tx) => {
      const key = await tx.salesReturn.findFirst({
        where: { id: returnId, businessId },
        select: { invoiceId: true },
      });
      if (!key) throw new NotFoundException('Sales return not found');
      await this.lockInvoice(tx, businessId, key.invoiceId);
      await this.lockReturn(tx, businessId, returnId);
      const ret = await tx.salesReturn.findFirst({ where: { id: returnId, businessId } });
      if (!ret) throw new NotFoundException('Sales return not found');
      if (ret.status !== 'DRAFT')
        throw new BadRequestException('Only DRAFT returns can be authorized');
      if (ret.createdBy === userId)
        throw new ForbiddenException('You cannot authorize a return you created');
      const updated = await tx.salesReturn.update({
        where: { id: returnId },
        data: { status: 'AUTHORIZED', authorizedBy: userId, authorizedAt: new Date() },
      });
      await this.audit(tx, businessId, userId, 'SalesReturn', returnId, 'AUTHORIZE', ret, updated);
    });
    return this.getSalesReturnById(businessId, returnId);
  }

  async receiveSalesReturn(
    businessId: string,
    returnId: string,
    userId: string,
  ): Promise<SalesReturnResponseDto> {
    await this.getSalesReturnById(businessId, returnId, userId);
    await this.prisma.$transaction(async (tx) => {
      const key = await tx.salesReturn.findFirst({
        where: { id: returnId, businessId },
        select: { invoiceId: true },
      });
      if (!key) throw new NotFoundException('Sales return not found');
      await this.lockInvoice(tx, businessId, key.invoiceId);
      await this.lockReturn(tx, businessId, returnId);
      const ret = await tx.salesReturn.findFirst({
        where: { id: returnId, businessId },
        include: { invoice: true, items: true },
      });
      if (!ret) throw new NotFoundException('Sales return not found');
      if (ret.status !== 'AUTHORIZED')
        throw new BadRequestException('Only AUTHORIZED returns can be received');
      if (ret.invoice.status === 'CANCELLED')
        throw new BadRequestException('Cannot receive a return for a cancelled invoice');
      await assertAccountingPeriodOpen(tx, businessId, new Date());
      const originalSaleMovements = await tx.inventoryMovement.findMany({
        where: {
          businessId,
          referenceType: 'SalesInvoice',
          referenceId: ret.invoiceId,
          type: 'SALE',
        },
        select: {
          id: true,
          productId: true,
          quantity: true,
          unitCost: true,
          batchNumber: true,
          expiryDate: true,
          createdAt: true,
        },
      });
      const priorReceivedReturns = await tx.salesReturn.findMany({
        where: { invoiceId: ret.invoiceId, status: { in: ['RECEIVED', 'COMPLETED'] } },
        select: { id: true },
      });
      const priorReturnMovements = priorReceivedReturns.length
        ? await tx.inventoryMovement.findMany({
            where: {
              businessId,
              referenceType: 'SalesReturn',
              referenceId: { in: priorReceivedReturns.map((item) => item.id) },
              type: 'CUSTOMER_RETURN',
            },
            select: { productId: true, quantity: true, batchNumber: true, expiryDate: true },
          })
        : [];
      const returnedByBatch = new Map<string, number>();
      for (const movement of priorReturnMovements) {
        const key = `${movement.productId}:${movement.batchNumber || ''}:${movement.expiryDate?.toISOString() || ''}`;
        returnedByBatch.set(key, money((returnedByBatch.get(key) || 0) + movement.quantity));
      }
      const products = await tx.product.findMany({
        where: { businessId, id: { in: ret.items.map((item) => item.productId) } },
        select: { id: true, name: true, buyingPrice: true, requiresExpiry: true },
      });
      const fallbackCostByProduct = new Map(
        products.map((product) => [product.id, product.buyingPrice]),
      );
      const unitCostByProduct = new Map(
        originalSaleMovements.map((movement) => [movement.productId, movement.unitCost]),
      );
      for (const item of [...ret.items].sort((a, b) => a.productId.localeCompare(b.productId))) {
        const stock = await tx.stockBalance.upsert({
          where: {
            productId_locationId: { productId: item.productId, locationId: ret.invoice.locationId },
          },
          create: {
            id: uuid(),
            businessId,
            productId: item.productId,
            locationId: ret.invoice.locationId,
            quantity: 0,
          },
          update: {},
        });
        const locked = await tx.$queryRaw<
          Array<{ quantity: number }>
        >`SELECT "quantity" FROM "StockBalance" WHERE "id" = ${stock.id} FOR UPDATE`;
        await tx.stockBalance.update({
          where: { id: stock.id },
          data: {
            quantity: Number(locked[0].quantity) + item.quantity,
            lastMovementAt: new Date(),
          },
        });
        const product = products.find((entry) => entry.id === item.productId);
        const allocations: Array<{
          quantity: number;
          batchNumber: string | null;
          expiryDate: Date | null;
          unitCost: number;
        }> = [];
        if (product?.requiresExpiry) {
          let remainingToReturn = item.quantity;
          const soldLots = originalSaleMovements
            .filter(
              (movement) =>
                movement.productId === item.productId &&
                movement.batchNumber &&
                movement.expiryDate,
            )
            .sort(
              (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
            );
          for (const soldLot of soldLots) {
            if (remainingToReturn <= EPSILON) break;
            const key = `${soldLot.productId}:${soldLot.batchNumber}:${soldLot.expiryDate!.toISOString()}`;
            const soldQuantity = -soldLot.quantity;
            const alreadyReturned = returnedByBatch.get(key) || 0;
            const availableToReturn = Math.max(0, money(soldQuantity - alreadyReturned));
            const quantity = money(Math.min(availableToReturn, remainingToReturn));
            if (quantity <= EPSILON) continue;
            allocations.push({
              quantity,
              batchNumber: soldLot.batchNumber,
              expiryDate: soldLot.expiryDate,
              unitCost: soldLot.unitCost ?? fallbackCostByProduct.get(item.productId) ?? 0,
            });
            returnedByBatch.set(key, money(alreadyReturned + quantity));
            remainingToReturn = money(remainingToReturn - quantity);
          }
          if (remainingToReturn > EPSILON) {
            throw new ConflictException(
              `Return quantity for ${product.name} exceeds the unreturned tracked batches sold on this invoice`,
            );
          }
        } else {
          allocations.push({
            quantity: item.quantity,
            batchNumber: null,
            expiryDate: null,
            unitCost:
              unitCostByProduct.get(item.productId) ??
              fallbackCostByProduct.get(item.productId) ??
              0,
          });
        }
        for (const allocation of allocations) {
          await tx.inventoryMovement.create({
            data: {
              id: uuid(),
              businessId,
              productId: item.productId,
              locationId: ret.invoice.locationId,
              type: 'CUSTOMER_RETURN',
              quantity: allocation.quantity,
              referenceId: ret.id,
              referenceType: 'SalesReturn',
              notes: `${ret.returnNumber}: ${item.reason || ret.reason}`,
              unitCost: allocation.unitCost,
              batchNumber: allocation.batchNumber,
              expiryDate: allocation.expiryDate,
              createdBy: userId,
            },
          });
        }
      }
      const updated = await tx.salesReturn.update({
        where: { id: returnId },
        data: { status: 'RECEIVED', receivedBy: userId, receivedAt: new Date() },
      });
      await this.refreshPaymentState(tx, businessId, ret.invoiceId, ret.invoice.totalAmount);
      await this.audit(tx, businessId, userId, 'SalesReturn', returnId, 'RECEIVE', ret, updated);
    });
    return this.getSalesReturnById(businessId, returnId);
  }

  async settleSalesReturn(
    businessId: string,
    returnId: string,
    userId: string,
    dto: SettleSalesReturnDto,
  ): Promise<SalesReturnResponseDto> {
    await this.getSalesReturnById(businessId, returnId, userId);
    await this.prisma.$transaction(async (tx) => {
      const key = await tx.salesReturn.findFirst({
        where: { id: returnId, businessId },
        select: { invoiceId: true },
      });
      if (!key) throw new NotFoundException('Sales return not found');
      await this.lockInvoice(tx, businessId, key.invoiceId);
      await this.lockReturn(tx, businessId, returnId);
      const ret = await tx.salesReturn.findFirst({
        where: { id: returnId, businessId },
        include: { invoice: true },
      });
      if (!ret) throw new NotFoundException('Sales return not found');
      if (ret.status === 'COMPLETED')
        throw new BadRequestException('This return has already been settled');
      if (ret.status !== 'RECEIVED')
        throw new BadRequestException('Only received returns can be settled');
      if (ret.invoice.status === 'CANCELLED')
        throw new BadRequestException('Cannot settle a return for a cancelled invoice');
      if (dto.resolution === 'CREDIT') {
        await this.assertPermission(tx, businessId, userId, 'sales.approve');
        // The credit stays on the customer's account; the return is finished.
        await tx.salesReturn.update({ where: { id: returnId }, data: { status: 'COMPLETED' } });
        await this.audit(tx, businessId, userId, 'SalesReturn', returnId, 'SETTLE_CREDIT', ret, {
          resolution: 'CREDIT',
          status: 'COMPLETED',
          notes: dto.notes,
        });
        return;
      }
      await this.assertPermission(tx, businessId, userId, 'payments.create');
      const paymentDate = dto.paymentDate ? new Date(dto.paymentDate) : new Date();
      if (!Number.isFinite(paymentDate.getTime()))
        throw new BadRequestException('Invalid paymentDate');
      await assertAccountingPeriodOpen(tx, businessId, paymentDate);
      if (!dto.paymentMethodId)
        throw new BadRequestException('paymentMethodId is required for refunds');
      const method = await tx.paymentMethod.findFirst({
        where: { id: dto.paymentMethodId, businessId, isActive: true },
      });
      if (!method) throw new BadRequestException('Active payment method not found');
      if (method.requiresReference && !dto.reference?.trim())
        throw new BadRequestException(
          'This payment method requires a transaction or reference number',
        );
      const state = await this.invoicePaymentState(
        tx,
        businessId,
        ret.invoiceId,
        ret.invoice.totalAmount,
      );
      const creditOwed = money(-state.balance);
      if (creditOwed <= 0)
        throw new BadRequestException('This return has no refundable credit balance');
      const amount = money(dto.amount ?? creditOwed);
      if (amount <= 0 || amount > creditOwed + 1e-8)
        throw new BadRequestException(
          `Refund cannot exceed the outstanding credit (${creditOwed})`,
        );
      const paymentNumber = await this.nextSalesPaymentNumber(tx, businessId, paymentDate);
      const payment = await tx.payment.create({
        data: {
          id: uuid(),
          businessId,
          paymentNumber,
          paymentDate,
          direction: 'OUTFLOW',
          referenceType: 'SalesReturn',
          referenceId: returnId,
          customerId: ret.invoice.customerId,
          amount,
          paymentMethodId: method.id,
          reference: dto.reference,
          notes: dto.notes,
          status: 'RECORDED',
          createdBy: userId,
          processedAt: new Date(),
        },
      });
      await this.refreshPaymentState(tx, businessId, ret.invoiceId, ret.invoice.totalAmount);
      // Once the credit is fully paid back the return is finished.
      const fullyRefunded = amount >= creditOwed - 1e-8;
      if (fullyRefunded)
        await tx.salesReturn.update({ where: { id: returnId }, data: { status: 'COMPLETED' } });
      await this.audit(tx, businessId, userId, 'SalesReturn', returnId, 'SETTLE_REFUND', ret, {
        paymentId: payment.id,
        amount,
        creditOwed,
        status: fullyRefunded ? 'COMPLETED' : 'RECEIVED',
      });
      await this.audit(tx, businessId, userId, 'Payment', payment.id, 'CREATE', null, payment);
    });
    return this.getSalesReturnById(businessId, returnId);
  }

  async rejectSalesReturn(
    businessId: string,
    returnId: string,
    userId: string,
    dto: SalesRejectDto,
  ): Promise<SalesReturnResponseDto> {
    await this.getSalesReturnById(businessId, returnId, userId);
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException('Rejection reason is required');
    await this.prisma.$transaction(async (tx) => {
      const key = await tx.salesReturn.findFirst({
        where: { id: returnId, businessId },
        select: { invoiceId: true },
      });
      if (!key) throw new NotFoundException('Sales return not found');
      await this.lockInvoice(tx, businessId, key.invoiceId);
      await this.lockReturn(tx, businessId, returnId);
      const ret = await tx.salesReturn.findFirst({ where: { id: returnId, businessId } });
      if (!ret) throw new NotFoundException('Sales return not found');
      if (!['DRAFT', 'AUTHORIZED'].includes(ret.status))
        throw new BadRequestException('Only DRAFT or AUTHORIZED returns can be rejected');
      const updated = await tx.salesReturn.update({
        where: { id: returnId },
        data: {
          status: 'REJECTED',
          rejectedBy: userId,
          rejectedAt: new Date(),
          notes: [ret.notes, `[REJECTED: ${reason}]`].filter(Boolean).join('\n'),
        },
      });
      await this.audit(tx, businessId, userId, 'SalesReturn', returnId, 'REJECT', ret, {
        ...updated,
        reason,
      });
    });
    return this.getSalesReturnById(businessId, returnId);
  }

  /**
   * Only ACTIVE customers can be invoiced (create, edit, issue). Says why when the customer
   * exists but is suspended, blacklisted or archived, instead of "not found".
   */
  private async invoiceableCustomer(
    db: Prisma.TransactionClient | PrismaService,
    businessId: string,
    customerId: string,
  ) {
    const customer = await db.customer.findFirst({ where: { id: customerId, businessId } });
    if (!customer) throw new NotFoundException('Customer not found');
    if (customer.status !== 'ACTIVE' || !customer.isActive)
      throw new BadRequestException(
        `${customer.name} is ${customer.status.toLowerCase()}. Reactivate the customer before invoicing.`,
      );
    return customer;
  }

  private mapInvoice(invoice: InvoiceDetails, refunds = 0): SalesInvoiceResponseDto {
    const totalPaid = money(
      invoice.payments
        .filter((p) => ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED'].includes(p.status))
        .reduce((sum, p) => sum + p.amount, 0),
    );
    const returned = money(
      invoice.returns
        .filter((r) => ['RECEIVED', 'COMPLETED'].includes(r.status))
        .reduce((sum, r) => sum + r.totalAmount, 0),
    );
    const balance = money(invoice.totalAmount - totalPaid - returned + refunds);
    let status = invoice.status;
    if (!['DRAFT', 'CANCELLED'].includes(status)) {
      status = balance <= 0 ? 'PAID' : totalPaid > 0 || returned > 0 ? 'PARTIALLY_PAID' : 'ISSUED';
      if (balance > 0 && invoice.dueDate && invoice.dueDate < new Date()) status = 'OVERDUE';
    }
    return {
      id: invoice.id,
      businessId: invoice.businessId,
      currency: invoice.business.currency,
      invoiceNumber: invoice.invoiceNumber,
      customerId: invoice.customerId,
      customerName: invoice.customer.name,
      customerCode: invoice.customer.customerCode,
      customerType: invoice.customer.customerType,
      locationId: invoice.locationId,
      locationName: invoice.location.name,
      invoiceDate: invoice.invoiceDate,
      salespersonId: invoice.salespersonId || undefined,
      status,
      items: invoice.items.map((i) => ({
        id: i.id,
        salesInvoiceId: i.invoiceId,
        productId: i.productId,
        productName: i.product.name,
        productSku: i.product.sku,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        subtotal: money(i.quantity * i.unitPrice),
        discountPercentage: i.discountPercentage,
        discountAmount: i.discount,
        lineTotal: i.total,
        batchNumber: i.batchNumber || undefined,
        expiryDate: i.expiryDate || undefined,
        notes: i.notes || undefined,
      })),
      subtotal: invoice.subtotal,
      discountAmount: invoice.discountAmount,
      discountPercentage: invoice.discountPercent,
      taxableAmount: money(invoice.subtotal - invoice.discountAmount),
      taxPercentage:
        invoice.subtotal - invoice.discountAmount > 0
          ? money((invoice.taxAmount / (invoice.subtotal - invoice.discountAmount)) * 100)
          : 0,
      taxAmount: invoice.taxAmount,
      totalAmount: invoice.totalAmount,
      totalPaid,
      returnCredits: returned,
      refundsIssued: refunds,
      balance,
      paymentTerms: invoice.paymentTerms,
      attachments: this.parseAttachments(invoice.attachments),
      referenceNumber: invoice.referenceNumber || undefined,
      issuedDate: invoice.issuedDate || undefined,
      dueDate: invoice.dueDate || undefined,
      approvedBy: invoice.approvedBy || undefined,
      approvedAt: invoice.approvedAt || undefined,
      cancelledBy: invoice.cancelledBy || undefined,
      cancelledAt: invoice.cancelledAt || undefined,
      notes: invoice.notes || undefined,
      createdAt: invoice.createdAt,
      updatedAt: invoice.updatedAt,
    };
  }

  private mapReturn(ret: any): SalesReturnResponseDto {
    return {
      id: ret.id,
      businessId: ret.businessId,
      currency: ret.invoice.business.currency,
      returnNumber: ret.returnNumber,
      salesInvoiceId: ret.invoiceId,
      invoiceNumber: ret.invoice.invoiceNumber,
      customerId: ret.customerId || ret.invoice.customerId,
      customerName: ret.invoice.customer.name,
      status: ret.status,
      items: ret.items.map((i: any) => ({
        id: i.id,
        salesReturnId: i.returnId,
        salesInvoiceItemId: i.salesInvoiceItemId || '',
        productName: i.product.name,
        productSku: i.product.sku,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        lineTotal: i.total,
        reason: i.reason || ret.reason,
        notes: i.notes || undefined,
      })),
      totalReturnAmount: ret.totalAmount,
      authorizedBy: ret.authorizedBy || undefined,
      authorizedAt: ret.authorizedAt || undefined,
      rejectedBy: ret.rejectedBy || undefined,
      rejectedAt: ret.rejectedAt || undefined,
      receivedBy: ret.receivedBy || undefined,
      receivedAt: ret.receivedAt || undefined,
      notes: ret.notes || undefined,
      createdAt: ret.createdAt,
      updatedAt: ret.updatedAt,
    };
  }

  private async prepareLines(businessId: string, items: CreateSalesInvoiceDto['items']) {
    const products = await this.prisma.product.findMany({
      where: {
        businessId,
        id: { in: [...new Set(items.map((item) => item.productId))] },
        status: 'ACTIVE',
      },
      include: { units: { include: { unit: { select: { isActive: true, businessId: true } } } } },
    });
    const productMap = new Map(products.map((product) => [product.id, product]));
    const known = new Set(productMap.keys());
    const unknown = items.find((item) => !known.has(item.productId));
    if (unknown)
      throw new NotFoundException(`Active product ${unknown.productId} not found in this business`);
    return items.map((item) => {
      const product = productMap.get(item.productId)!;
      const selectedUnit = item.unitId
        ? product.units.find(
            (unit) =>
              unit.unitId === item.unitId &&
              unit.unit.isActive &&
              (!unit.unit.businessId || unit.unit.businessId === businessId),
          )
        : (product.units.find((unit) => unit.isDefault) ??
          product.units.find((unit) => unit.conversionFactor === 1));
      if (!selectedUnit)
        throw new BadRequestException(`Choose a valid active unit for ${product.name}`);
      const factor = Number(selectedUnit.conversionFactor);
      if (!Number.isFinite(factor) || factor <= 0)
        throw new BadRequestException(`Invalid unit conversion for ${product.name}`);
      const baseQuantity = item.quantity * factor;
      const baseUnitPrice = item.unitPrice / factor;
      this.exclusiveDiscount(item.discountAmount, item.discountPercentage);
      const gross = money(baseQuantity * baseUnitPrice);
      const discount =
        item.discountAmount !== undefined
          ? money(item.discountAmount)
          : money((gross * (item.discountPercentage || 0)) / 100);
      if (discount > gross + 1e-8)
        throw new BadRequestException('Line discount cannot exceed line subtotal');
      return {
        productId: item.productId,
        quantity: baseQuantity,
        unitPrice: baseUnitPrice,
        priceOverridden: Math.abs(baseUnitPrice - product.sellingPrice) > 0.0001,
        discount,
        discountPercentage: item.discountPercentage || 0,
        total: money(gross - discount),
        batchNumber: item.batchNumber,
        expiryDate: item.expiryDate,
        notes: item.notes,
      };
    });
  }

  private discountFor(subtotal: number, amount?: number, percentage?: number) {
    const discountAmount =
      amount !== undefined ? money(amount) : money((subtotal * (percentage || 0)) / 100);
    if (discountAmount > subtotal + 1e-8)
      throw new BadRequestException('Invoice discount cannot exceed subtotal');
    return { amount: discountAmount, percentage: amount === undefined ? percentage || 0 : 0 };
  }

  private exclusiveDiscount(amount?: number, percentage?: number): void {
    if (amount !== undefined && percentage !== undefined)
      throw new BadRequestException('Set either discountAmount or discountPercentage, not both');
  }

  /** Due at the last instant of the business-local day `terms` days after the invoice day. */
  private dueDate(date: Date, terms: string, timeZone: string): Date {
    const [year, month, day] = businessLocalDay(date, timeZone).split('-').map(Number);
    const dueDay = new Date(Date.UTC(year, month - 1, day + (termsDays[terms] ?? 0)))
      .toISOString()
      .slice(0, 10);
    return businessDayBounds(dueDay, timeZone).end;
  }

  /** A date-only value is a whole business-local day: its first instant (or last, for due dates). */
  private parseInvoiceDate(value: string, endOfDay: boolean, timeZone: string): Date {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const bounds = this.calendarDay(value, timeZone);
      return endOfDay ? bounds.end : bounds.start;
    }
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new BadRequestException('Invalid invoice date');
    return date;
  }

  private async businessTimeZone(
    client: Pick<Prisma.TransactionClient, 'business'>,
    businessId: string,
  ): Promise<string> {
    const business = await client.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    return business?.timezone || 'Africa/Dar_es_Salaam';
  }

  private parseAttachments(value: string | null): string[] {
    if (!value) return [];
    try {
      const parsed: unknown = JSON.parse(value);
      if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) return parsed;
    } catch {
      // Preserve attachment values created before this field used JSON arrays.
    }
    return [value];
  }

  /** First and last instant of a YYYY-MM-DD day in the business time zone. */
  private calendarDay(value: string, timeZone: string): { start: Date; end: Date } {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
      throw new BadRequestException('Dates must use YYYY-MM-DD');
    if (!isRealCalendarDay(value)) throw new BadRequestException('Invalid calendar date');
    return businessDayBounds(value, timeZone);
  }

  private aggregateQuantities(
    items: Array<{ productId: string; quantity: number }>,
  ): Map<string, number> {
    const totals = new Map<string, number>();
    for (const item of items)
      totals.set(item.productId, (totals.get(item.productId) || 0) + item.quantity);
    return totals;
  }

  /** True when a replayed create carries the same invoice content as the stored invoice. */
  private async isSameInvoiceRequest(
    businessId: string,
    existing: InvoiceDetails,
    dto: CreateSalesInvoiceDto,
  ): Promise<boolean> {
    if (existing.customerId !== dto.customerId || existing.locationId !== dto.locationId)
      return false;
    if (dto.invoiceNumber && dto.invoiceNumber !== existing.invoiceNumber) return false;
    if ((dto.notes ?? null) !== (existing.notes ?? null)) return false;
    let lines: Awaited<ReturnType<SalesService['prepareLines']>>;
    try {
      lines = await this.prepareLines(businessId, dto.items);
    } catch {
      return false;
    }
    const key = (line: {
      productId: string;
      quantity: number;
      unitPrice: number;
      discount: number;
    }) =>
      [
        line.productId,
        money(line.quantity * 1e4),
        money(line.unitPrice * 1e4),
        money(line.discount),
      ].join('|');
    const requested = lines.map(key).sort();
    const stored = existing.items.map(key).sort();
    if (requested.join(';') !== stored.join(';')) return false;
    const subtotal = money(lines.reduce((sum, line) => sum + line.total, 0));
    const discount = this.discountFor(subtotal, dto.discountAmount, dto.discountPercentage);
    return Math.abs(discount.amount - existing.discountAmount) < 0.005;
  }

  /** Hand-typed document numbers must be unique regardless of letter case. */
  private async assertNumberFree(
    tx: Prisma.TransactionClient,
    kind: 'invoice' | 'return' | 'payment',
    businessId: string,
    value: string,
  ): Promise<void> {
    const match = { equals: value, mode: 'insensitive' as const };
    const taken =
      kind === 'invoice'
        ? await tx.salesInvoice.findFirst({
            where: { businessId, invoiceNumber: match },
            select: { id: true },
          })
        : kind === 'return'
          ? await tx.salesReturn.findFirst({
              where: { businessId, returnNumber: match },
              select: { id: true },
            })
          : await tx.payment.findFirst({
              where: { businessId, paymentNumber: match },
              select: { id: true },
            });
    if (taken)
      throw new ConflictException(
        kind === 'invoice'
          ? 'Invoice number already exists'
          : kind === 'return'
            ? 'Sales return number already exists'
            : 'Payment number already exists',
      );
  }

  private async lockInvoice(
    tx: Prisma.TransactionClient,
    businessId: string,
    invoiceId: string,
  ): Promise<void> {
    await tx.$queryRaw`SELECT "id" FROM "SalesInvoice" WHERE "id" = ${invoiceId} AND "businessId" = ${businessId} FOR UPDATE`;
  }

  private async lockReturn(
    tx: Prisma.TransactionClient,
    businessId: string,
    returnId: string,
  ): Promise<void> {
    await tx.$queryRaw`SELECT "id" FROM "SalesReturn" WHERE "id" = ${returnId} AND "businessId" = ${businessId} FOR UPDATE`;
  }

  private async lockSequence(
    tx: Prisma.TransactionClient,
    entity: string,
    businessId: string,
  ): Promise<void> {
    const key = `${entity}:${businessId}`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0)) IS NULL AS acquired`;
  }

  private async nextInvoiceNumber(
    tx: Prisma.TransactionClient,
    businessId: string,
  ): Promise<string> {
    await this.lockSequence(tx, 'SalesInvoice', businessId);
    const settings = await tx.businessSettings.findUnique({
      where: { businessId },
      select: { invoicePrefix: true },
    });
    const prefix = await this.monthlyPrefix(
      tx,
      businessId,
      normalizeDocumentPrefix(settings?.invoicePrefix, 'INV'),
    );
    return this.nextMonthlyNumber(
      await tx.salesInvoice.findMany({
        where: { businessId, invoiceNumber: { startsWith: prefix } },
        select: { invoiceNumber: true },
      }),
      'invoiceNumber',
      prefix,
    );
  }

  /** `<PREFIX>-YYYYMM-` where YYYYMM is today's month in the business time zone. */
  private async monthlyPrefix(
    tx: Prisma.TransactionClient,
    businessId: string,
    prefixName: string,
  ): Promise<string> {
    const month = businessYearMonth(new Date(), await this.businessTimeZone(tx, businessId));
    return `${prefixName}-${month}-`;
  }

  private nextSalesPaymentNumber(
    tx: Prisma.TransactionClient,
    businessId: string,
    date: Date,
  ): Promise<string> {
    // Shared with /payments/create and PO payments: business-time-zone month, one lock.
    return nextPaymentNumber(tx, businessId, date);
  }

  private async nextReturnNumber(
    tx: Prisma.TransactionClient,
    businessId: string,
  ): Promise<string> {
    await this.lockSequence(tx, 'SalesReturn', businessId);
    const prefix = await this.monthlyPrefix(tx, businessId, 'SR');
    return this.nextMonthlyNumber(
      await tx.salesReturn.findMany({
        where: { businessId, returnNumber: { startsWith: prefix } },
        select: { returnNumber: true },
      }),
      'returnNumber',
      prefix,
    );
  }

  private nextMonthlyNumber(
    rows: Array<Record<string, string>>,
    key: string,
    prefix: string,
  ): string {
    const max = rows.reduce((highest, row) => {
      const value = row[key] || '';
      return value.startsWith(prefix)
        ? Math.max(highest, Number(value.slice(prefix.length)) || 0)
        : highest;
    }, 0);
    return `${prefix}${String(max + 1).padStart(5, '0')}`;
  }

  private async customerOutstanding(
    tx: Prisma.TransactionClient,
    businessId: string,
    customerId: string,
    openingBalance: number,
    excludeInvoiceId?: string,
  ): Promise<number> {
    const invoices = await tx.salesInvoice.findMany({
      where: {
        businessId,
        customerId,
        status: { notIn: ['DRAFT', 'CANCELLED'] },
        ...(excludeInvoiceId && { id: { not: excludeInvoiceId } }),
      },
      select: { balance: true },
    });
    return money(openingBalance + invoices.reduce((sum, invoice) => sum + invoice.balance, 0));
  }

  private async invoicePaymentState(
    tx: Prisma.TransactionClient,
    businessId: string,
    invoiceId: string,
    total: number,
  ) {
    const returns = await tx.salesReturn.findMany({
      where: { invoiceId, businessId, status: { in: ['RECEIVED', 'COMPLETED'] } },
      select: { id: true, totalAmount: true },
    });
    const returnIds = returns.map((ret) => ret.id);
    const refunds = returnIds.length
      ? await tx.payment.aggregate({
          where: {
            businessId,
            referenceType: 'SalesReturn',
            referenceId: { in: returnIds },
            status: { in: ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED'] },
          },
          _sum: { amount: true },
        })
      : { _sum: { amount: null } };
    const payments = await tx.payment.findMany({
      where: {
        invoiceId,
        businessId,
        status: { in: ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED'] },
      },
      select: { amount: true },
    });
    const totalPaid = money(payments.reduce((sum, payment) => sum + payment.amount, 0));
    const credit = money(returns.reduce((sum, ret) => sum + ret.totalAmount, 0));
    const refunded = money(refunds._sum.amount || 0);
    return { totalPaid, refunded, balance: money(total - totalPaid - credit + refunded) };
  }

  private async refreshPaymentState(
    tx: Prisma.TransactionClient,
    businessId: string,
    invoiceId: string,
    total: number,
  ): Promise<void> {
    const state = await this.invoicePaymentState(tx, businessId, invoiceId, total);
    const invoice = await tx.salesInvoice.findUnique({
      where: { id: invoiceId },
      select: { status: true },
    });
    if (!invoice || ['DRAFT', 'CANCELLED'].includes(invoice.status)) return;
    const status =
      state.balance <= 0
        ? 'PAID'
        : state.totalPaid > 0 || state.balance < total
          ? 'PARTIALLY_PAID'
          : 'ISSUED';
    await tx.salesInvoice.update({
      where: { id: invoiceId },
      data: { totalPaid: state.totalPaid, balance: state.balance, status },
    });
  }

  private async assertPermission(
    tx: Prisma.TransactionClient,
    businessId: string,
    userId: string,
    key: string,
  ): Promise<void> {
    const user = await tx.user.findFirst({
      where: { id: userId, businessId },
      include: {
        permissions: { select: { key: true } },
        userRoles: { include: { role: { include: { permissions: { select: { key: true } } } } } },
      },
    });
    if (!user) throw new NotFoundException('User not found');
    const keys = [
      ...user.permissions.map((permission) => permission.key),
      ...user.userRoles.flatMap((link) =>
        link.role.businessId === businessId
          ? link.role.permissions.map((permission) => permission.key)
          : [],
      ),
    ];
    if (!keys.includes(key)) throw new ForbiddenException(permissionDeniedMessage([key]));
  }

  private async assertDiscountLimit(
    tx: Prisma.TransactionClient,
    businessId: string,
    userId: string,
    percentage: number,
  ): Promise<void> {
    await this.assertPermission(tx, businessId, userId, 'sales.discount');
    const user = await tx.user.findFirst({
      where: { id: userId, businessId },
      include: { userRoles: { include: { role: { select: { name: true, businessId: true } } } } },
    });
    if (!user) throw new NotFoundException('User not found');
    const roles = user.userRoles
      .filter((link) => link.role.businessId === businessId)
      .map((link) => link.role.name);
    const max = roles.some((role) => ['Owner', 'Admin'].includes(role))
      ? 100
      : roles.includes('Manager')
        ? 25
        : roles.includes('Salesperson')
          ? 10
          : 0;
    if (percentage > max + 1e-8)
      throw new ForbiddenException(`Your role may apply discounts up to ${max}%`);
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    userId: string,
    entityType: string,
    entityId: string,
    action: string,
    before: unknown,
    after: unknown,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        id: uuid(),
        businessId,
        userId,
        entityType,
        entityId,
        action,
        beforeData: before == null ? null : JSON.stringify(before),
        afterData: after == null ? null : JSON.stringify(after),
        ipAddress: 'unknown',
      },
    });
  }

  private uniqueViolation(error: unknown): boolean {
    return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
  }
}
