import {
  Injectable,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { v4 as uuid } from 'uuid';
import { PrismaService } from '../database/prisma.service';
import { LoggerService } from '../common/logger/logger.service';
import { businessYearMonth, nextPaymentNumber } from '../common/utils/payment-number.util';
import {
  assertAccountingPeriodOpen,
  businessDayBounds,
} from '../common/utils/accounting-period.util';
import { normalizeDocumentPrefix } from '../common/utils/document-number.util';
import { accessibleLocationIds, assertLocationAccess } from '../common/utils/location-access.util';
import { NotificationsService } from '../notifications/notifications.service';
import { InventoryService } from '../inventory/inventory.service';
import { NotificationEventType } from '../notifications/dto';
import {
  CreatePurchaseOrderDto,
  UpdatePurchaseOrderDto,
  CreateGRNDto,
  UpdateGRNDto,
  CreatePurchaseReturnDto,
  CreatePurchasePaymentDto,
  PurchaseOrderResponseDto,
  GRNResponseDto,
  PurchaseReturnResponseDto,
  PurchasePaymentResponseDto,
  PurchaseOrderFilterDto,
} from './dto';

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;
const requestFingerprint = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const decimalPlaces = (value: number): number => {
  const [coefficient, exponent = '0'] = value.toString().toLowerCase().split('e');
  return Math.max(0, (coefficient.split('.')[1]?.length ?? 0) - Number(exponent));
};
const calendarDateKey = (value: Date | string): string | null => {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const key = date.toISOString().slice(0, 10);
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && key !== value) return null;
  return key;
};
type PurchaseOrderItemFingerprint = {
  productId: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  lineTotal: number;
};

@Injectable()
export class PurchaseService {
  constructor(
    private prisma: PrismaService,
    private logger: LoggerService,
    private readonly notifications: NotificationsService,
    private readonly inventory: InventoryService,
  ) {}

  // ============================================================
  // PURCHASE ORDERS
  // ============================================================

  async getPurchaseOrderOptions(businessId: string) {
    const [business, defaultPurchaseTax] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: { taxPercentage: true },
      }),
      this.prisma.taxRate.findFirst({
        where: {
          businessId,
          isActive: true,
          isDefault: true,
          appliesTo: { in: ['PURCHASES', 'BOTH'] },
        },
        select: { rate: true },
      }),
    ]);
    if (!business) throw new NotFoundException('Business not found');
    return { taxPercentage: defaultPurchaseTax?.rate ?? business.taxPercentage };
  }

  /**
   * CREATE PURCHASE ORDER
   */
  async createPurchaseOrder(
    businessId: string,
    userId: string,
    dto: CreatePurchaseOrderDto,
  ): Promise<PurchaseOrderResponseDto> {
    await assertLocationAccess(this.prisma, businessId, userId, dto.locationId);
    const requestFingerprint = dto.idempotencyKey
      ? this._createPurchaseOrderFingerprint(dto)
      : undefined;
    const legacyRequestFingerprint = dto.idempotencyKey
      ? this._createPurchaseOrderFingerprint(dto, false)
      : undefined;
    if (dto.idempotencyKey) {
      const prior = await this.prisma.purchaseOrder.findFirst({
        where: { businessId, idempotencyKey: dto.idempotencyKey },
        select: {
          id: true,
          requestFingerprint: true,
          items: {
            select: {
              productId: true,
              quantity: true,
              unitPrice: true,
              discount: true,
              lineTotal: true,
            },
          },
        },
      });
      if (prior) {
        const isReplay = await this._matchesPurchaseOrderRequest(
          businessId,
          dto,
          prior,
          requestFingerprint,
          legacyRequestFingerprint,
        );
        if (!isReplay) {
          throw new ConflictException(
            'Idempotency key was already used for a different purchase order request',
          );
        }
        return this.getPurchaseOrderById(businessId, prior.id);
      }
    }
    if (dto.taxAmount !== undefined && dto.taxPercentage !== undefined) {
      throw new BadRequestException('Provide either taxAmount or taxPercentage, not both');
    }
    const defaultPurchaseTax =
      dto.taxPercentage === undefined && dto.taxAmount === undefined
        ? await this.prisma.taxRate.findFirst({
            where: {
              businessId,
              isActive: true,
              isDefault: true,
              appliesTo: { in: ['PURCHASES', 'BOTH'] },
            },
            select: { rate: true },
          })
        : null;
    if (dto.expectedDeliveryDate) {
      const orderDate = dto.orderDate ?? new Date();
      const calendarDay = (date: Date) =>
        Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
      if (calendarDay(dto.expectedDeliveryDate) < calendarDay(orderDate)) {
        throw new BadRequestException(
          'Expected delivery date cannot be earlier than the order date',
        );
      }
    }
    this.logger.log(`[PURCHASES] Creating purchase order for supplier: ${dto.supplierId}`);

    // 1. Verify supplier exists
    const supplier = await this.prisma.supplier.findFirst({
      where: {
        id: dto.supplierId,
        businessId,
        isActive: true,
      },
    });

    if (!supplier) {
      throw new NotFoundException('Supplier not found or inactive');
    }

    // 2. Verify location exists
    const location = await this.prisma.location.findFirst({
      where: {
        id: dto.locationId,
        businessId,
        isActive: true,
      },
    });

    if (!location) {
      throw new NotFoundException('Location not found or inactive');
    }

    // 3. Verify products exist
    const products = await this.prisma.product.findMany({
      where: {
        id: { in: dto.items.map((item) => item.productId) },
        businessId,
        status: 'ACTIVE',
      },
      include: { units: { include: { unit: { select: { isActive: true, businessId: true } } } } },
    });

    const productMap = new Map(products.map((p) => [p.id, p]));

    for (const item of dto.items) {
      if (!productMap.has(item.productId)) {
        throw new NotFoundException(`Product ${item.productId} not found or inactive`);
      }
    }

    // Calculate totals
    let subtotal = 0;
    const poItems = [];

    for (const item of dto.items) {
      const lineTotal = roundMoney(
        Number(item.quantity) * Number(item.unitPrice) - Number(item.discount || 0),
      );
      if (!Number.isFinite(lineTotal) || lineTotal < 0) {
        throw new BadRequestException('Item discount cannot exceed its gross amount');
      }
      subtotal = roundMoney(subtotal + lineTotal);
      const product = productMap.get(item.productId)!;
      const selectedUnit = item.unitId
        ? product.units.find(
            (unit) =>
              unit.unitId === item.unitId &&
              unit.unit.isActive &&
              (!unit.unit.businessId || unit.unit.businessId === businessId),
          )
        : product.units.find((unit) => unit.isDefault);
      if (!selectedUnit)
        throw new BadRequestException(
          `The selected unit is inactive or is not configured for ${product.name}. Refresh products and check the product's Units settings.`,
        );
      const factor = Number(selectedUnit.conversionFactor);
      if (!Number.isFinite(factor) || factor <= 0)
        throw new BadRequestException(`Invalid unit conversion for ${product.name}`);
      poItems.push({
        productId: item.productId,
        quantity: Number(item.quantity) * factor,
        unitPrice: Number(item.unitPrice) / factor,
        discount: Number(item.discount || 0),
        lineTotal,
        notes: item.notes,
      });
    }

    const shippingCost = roundMoney(Number(dto.shippingCost || 0));
    const taxAmount =
      dto.taxAmount !== undefined
        ? roundMoney(Number(dto.taxAmount))
        : roundMoney(subtotal * (Number(dto.taxPercentage ?? defaultPurchaseTax?.rate ?? 0) / 100));
    const totalAmount = roundMoney(subtotal + shippingCost + taxAmount);

    // Create PO and its lines as one operation so failed line creation cannot
    // leave a header with a misleading total.
    let purchaseOrder: Prisma.PurchaseOrderGetPayload<object>;
    let poNumber: string;
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        poNumber = dto.poNumber;
        if (!poNumber) {
          await this._lockNumberSequence(tx, businessId, 'PurchaseOrder');
          poNumber = await this._generatePONumber(businessId, tx);
        }
        // PO numbers are compared without regard to case ("PO-1" and "po-1" are one number).
        const existingPO = await tx.purchaseOrder.findFirst({
          where: { businessId, poNumber: { equals: poNumber, mode: 'insensitive' } },
          select: { poNumber: true },
        });
        if (existingPO)
          throw new ConflictException(`PO number ${existingPO.poNumber} already exists`);

        const created = await tx.purchaseOrder.create({
          data: {
            id: uuid(),
            businessId,
            poNumber,
            ...(dto.idempotencyKey && {
              idempotencyKey: dto.idempotencyKey,
              requestFingerprint,
            }),
            supplierId: dto.supplierId,
            locationId: dto.locationId,
            status: 'DRAFT',
            orderDate: dto.orderDate ? new Date(dto.orderDate) : new Date(),
            expectedDeliveryDate: dto.expectedDeliveryDate
              ? new Date(dto.expectedDeliveryDate)
              : null,
            subtotal,
            shippingCost,
            taxAmount,
            taxRecoverable: dto.taxRecoverable ?? true,
            totalAmount,
            notes: dto.notes,
            referenceNumber: dto.referenceNumber,
            createdBy: userId,
          },
        });

        await tx.purchaseOrderItem.createMany({
          data: poItems.map((item) => ({ id: uuid(), purchaseOrderId: created.id, ...item })),
        });
        await this._createAuditLog(tx, businessId, userId, 'PurchaseOrder', created.id, 'CREATE', {
          action: 'Purchase Order created',
          poNumber,
          supplierId: dto.supplierId,
          totalAmount,
        });
        return { purchaseOrder: created, poNumber };
      });
      purchaseOrder = result.purchaseOrder;
      poNumber = result.poNumber;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        if (dto.idempotencyKey) {
          const prior = await this.prisma.purchaseOrder.findFirst({
            where: { businessId, idempotencyKey: dto.idempotencyKey },
            select: {
              id: true,
              requestFingerprint: true,
              items: {
                select: {
                  productId: true,
                  quantity: true,
                  unitPrice: true,
                  discount: true,
                  lineTotal: true,
                },
              },
            },
          });
          if (prior) {
            const isReplay = await this._matchesPurchaseOrderRequest(
              businessId,
              dto,
              prior,
              requestFingerprint,
              legacyRequestFingerprint,
            );
            if (!isReplay) {
              throw new ConflictException(
                'Idempotency key was already used for a different purchase order request',
              );
            }
            return this.getPurchaseOrderById(businessId, prior.id);
          }
        }
        const duplicate = dto.poNumber
          ? await this.prisma.purchaseOrder.findFirst({
              where: { businessId, poNumber: dto.poNumber },
              select: { id: true },
            })
          : null;
        if (duplicate) throw new ConflictException(`PO number ${dto.poNumber} already exists`);
      }
      throw error;
    }

    this.logger.log(`[PURCHASES] PO created: ${purchaseOrder.id} (${poNumber})`);

    return this.getPurchaseOrderById(businessId, purchaseOrder.id);
  }

  /**
   * GET PURCHASE ORDER BY ID
   */
  async getPurchaseOrderById(
    businessId: string,
    poId: string,
    userId?: string,
  ): Promise<PurchaseOrderResponseDto> {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    const po = await this.prisma.purchaseOrder.findFirst({
      where: {
        id: poId,
        businessId,
        ...(accessibleIds ? { locationId: { in: accessibleIds } } : {}),
      },
      include: {
        supplier: true,
        location: true,
        items: {
          include: {
            product: true,
          },
        },
      },
    });

    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }

    // Accepted GRNs count toward stock/received totals. Pending RECEIVED GRNs
    // also reserve their accepted quantities so the next receipt form cannot
    // offer units already reserved by a pending quality check.
    const [grnItems, reservedGrnItems] = await Promise.all([
      this.prisma.gRNItem.findMany({
        where: { grn: { purchaseOrderId: poId, status: 'ACCEPTED' } },
      }),
      this.prisma.gRNItem.findMany({
        where: { grn: { purchaseOrderId: poId, status: { not: 'REJECTED' } } },
      }),
    ]);

    const grnsMap = new Map<string, { received: number; accepted: number; rejected: number }>();
    grnItems.forEach((item) => {
      if (!grnsMap.has(item.purchaseOrderItemId)) {
        grnsMap.set(item.purchaseOrderItemId, {
          received: 0,
          accepted: 0,
          rejected: 0,
        });
      }
      const current = grnsMap.get(item.purchaseOrderItemId);
      current.received += item.receivedQuantity;
      current.accepted += item.acceptedQuantity;
      current.rejected += item.rejectedQuantity;
    });

    const reservedAcceptedByItem = new Map<string, number>();
    reservedGrnItems.forEach((item) => {
      reservedAcceptedByItem.set(
        item.purchaseOrderItemId,
        (reservedAcceptedByItem.get(item.purchaseOrderItemId) || 0) + item.acceptedQuantity,
      );
    });

    // Get Return items totals
    const returnItems = await this.prisma.purchaseReturnItem.findMany({
      where: {
        purchaseReturn: {
          purchaseOrderId: poId,
          status: 'APPROVED',
        },
      },
    });

    const returnsMap = new Map<string, number>();
    returnItems.forEach((ri) => {
      const current = returnsMap.get(ri.purchaseOrderItemId) || 0;
      returnsMap.set(ri.purchaseOrderItemId, current + ri.quantity);
    });

    // Get payment totals
    const [payments, approvedReturns] = await Promise.all([
      this.prisma.payment.findMany({
        where: {
          businessId,
          poId: poId,
          status: { in: ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED'] },
        },
      }),
      this.prisma.purchaseReturn.aggregate({
        where: { businessId, purchaseOrderId: poId, status: 'APPROVED' },
        _sum: { totalReturnAmount: true },
      }),
    ]);

    const totalPaid = roundMoney(payments.reduce((sum, p) => sum + p.amount, 0));
    const totalReturned = roundMoney(approvedReturns._sum.totalReturnAmount || 0);

    return {
      id: po.id,
      businessId: po.businessId,
      poNumber: po.poNumber,
      supplierId: po.supplierId,
      supplierName: po.supplier.name,
      supplierCode: po.supplier.supplierCode,
      locationId: po.locationId,
      locationName: po.location.name,
      status: po.status,
      items: po.items.map((item) => {
        const grnData = grnsMap.get(item.id) || { received: 0, accepted: 0, rejected: 0 };
        const returnedQty = returnsMap.get(item.id) || 0;
        return {
          id: item.id,
          purchaseOrderId: item.purchaseOrderId,
          productId: item.productId,
          productName: item.product.name,
          productSku: item.product.sku,
          requiresExpiry: item.product.requiresExpiry,
          expiryDays: item.product.expiryDays,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discount: item.discount,
          lineTotal: item.lineTotal,
          grnReceivedQty: grnData.received,
          grnAcceptedQty: grnData.accepted,
          returnedQty,
          // Pending receipts reserve their accepted quantity. Returns do not
          // reopen a purchase order line for receiving.
          outstandingQty: Math.max(0, item.quantity - (reservedAcceptedByItem.get(item.id) || 0)),
          notes: item.notes,
        };
      }),
      subtotal: po.subtotal,
      shippingCost: po.shippingCost,
      taxAmount: po.taxAmount,
      taxRecoverable: po.taxRecoverable,
      totalAmount: po.totalAmount,
      totalReceived: grnItems.reduce((sum, item) => sum + item.acceptedQuantity, 0),
      totalPaid,
      totalReturned,
      balanceDue: roundMoney(Math.max(0, po.totalAmount - totalPaid - totalReturned)),
      orderDate: po.orderDate,
      expectedDeliveryDate: po.expectedDeliveryDate,
      createdBy: po.createdBy,
      approvedBy: po.approvedBy,
      approvedAt: po.approvedAt,
      cancelledBy: po.cancelledBy,
      cancelledAt: po.cancelledAt,
      notes: po.notes,
      referenceNumber: po.referenceNumber,
      createdAt: po.createdAt,
      updatedAt: po.updatedAt,
    };
  }

  async createPurchasePayment(
    businessId: string,
    poId: string,
    userId: string,
    dto: CreatePurchasePaymentDto,
  ): Promise<PurchasePaymentResponseDto> {
    const amount = roundMoney(Number(dto.amount));
    if (!Number.isFinite(amount) || amount <= 0 || decimalPlaces(Number(dto.amount)) > 2) {
      throw new BadRequestException(
        'Payment amount must be a positive number with at most 2 decimals',
      );
    }
    const accessiblePo = await this.prisma.purchaseOrder.findFirst({
      where: { id: poId, businessId },
      select: { locationId: true },
    });
    if (!accessiblePo) throw new NotFoundException('Purchase order not found');
    await assertLocationAccess(this.prisma, businessId, userId, accessiblePo.locationId);

    const idempotencyHash = dto.idempotencyKey?.trim()
      ? createHash('sha256').update(`purchase-payment:${dto.idempotencyKey.trim()}`).digest('hex')
      : undefined;
    const fingerprint = idempotencyHash
      ? requestFingerprint({
          poId,
          amount,
          paymentMethodId: dto.paymentMethodId,
          paymentDate: dto.paymentDate?.toISOString() || null,
          reference: dto.reference?.trim() || null,
          notes: dto.notes?.trim() || null,
          paymentNumber: dto.paymentNumber?.trim() || null,
        })
      : undefined;
    const toResponse = (row: any): PurchasePaymentResponseDto => ({
      id: row.id,
      businessId: row.businessId,
      paymentNumber: row.paymentNumber,
      paymentDate: row.paymentDate,
      supplierId: row.supplierId,
      purchaseOrderId: row.poId,
      amount: row.amount,
      paymentMethodId: row.paymentMethodId,
      reference: row.reference,
      notes: row.notes,
      status: row.status,
      createdAt: row.createdAt,
    });
    // A custom number is checked up front; otherwise the shared sequence is taken inside the
    // transaction (receipt prefix + business-time-zone month, same lock as other payment screens).
    let paymentNumber = dto.paymentNumber?.trim() || '';
    if (paymentNumber) {
      const duplicate = await this.prisma.payment.findFirst({
        where: { businessId, paymentNumber },
        select: { id: true },
      });
      if (duplicate) throw new ConflictException(`Payment number ${paymentNumber} already exists`);
    }

    let payment;
    try {
      payment = await this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${poId} AND "businessId" = ${businessId} FOR UPDATE`;
          const po = await tx.purchaseOrder.findFirst({ where: { id: poId, businessId } });
          if (!po) throw new NotFoundException('Purchase order not found');
          await assertLocationAccess(tx, businessId, userId, po.locationId);
          if (idempotencyHash) {
            const existing = await tx.payment.findFirst({
              where: { businessId, idempotencyKey: idempotencyHash },
            });
            if (existing) {
              if (existing.requestFingerprint !== fingerprint) {
                throw new ConflictException(
                  'Idempotency key was already used for a different payment',
                );
              }
              return existing;
            }
          }
          await assertAccountingPeriodOpen(tx, businessId, dto.paymentDate || new Date());
          if (po.status === 'CANCELLED') {
            throw new BadRequestException(
              'Payments cannot be recorded for a cancelled purchase order',
            );
          }
          // A draft is not yet an order to the supplier, so nothing is owed on it (same rule
          // as /payments/create).
          if (po.status === 'DRAFT') {
            throw new BadRequestException('Payment requires an approved purchase order');
          }
          const paymentMethod = await tx.paymentMethod.findFirst({
            where: { id: dto.paymentMethodId, businessId, isActive: true },
            select: { id: true, requiresReference: true },
          });
          if (!paymentMethod) throw new BadRequestException('Active payment method not found');
          if (paymentMethod.requiresReference && !dto.reference?.trim()) {
            throw new BadRequestException(
              'This payment method requires a transaction or reference number',
            );
          }

          const prior = await tx.payment.aggregate({
            where: {
              businessId,
              poId,
              status: { in: ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED'] },
            },
            _sum: { amount: true },
          });
          const totalPaid = prior._sum.amount || 0;
          const approvedReturns = await tx.purchaseReturn.aggregate({
            where: { businessId, purchaseOrderId: poId, status: 'APPROVED' },
            _sum: { totalReturnAmount: true },
          });
          const balanceDue = Math.max(
            0,
            Math.round(
              (po.totalAmount -
                totalPaid -
                (approvedReturns._sum.totalReturnAmount || 0) +
                Number.EPSILON) *
                100,
            ) / 100,
          );
          if (amount > balanceDue) {
            throw new BadRequestException(
              `Payment exceeds the purchase order balance of ${balanceDue}`,
            );
          }

          if (!dto.paymentNumber?.trim())
            paymentNumber = await nextPaymentNumber(tx, businessId, dto.paymentDate || new Date());
          const createdPayment = await tx.payment.create({
            data: {
              id: uuid(),
              businessId,
              paymentNumber,
              paymentDate: dto.paymentDate || new Date(),
              supplierId: po.supplierId,
              poId,
              // Register filters and the payment detail read these columns directly.
              referenceType: 'PurchaseOrder',
              referenceId: poId,
              direction: 'OUTFLOW',
              amount,
              paymentMethodId: paymentMethod.id,
              reference: dto.reference,
              notes: dto.notes,
              idempotencyKey: idempotencyHash,
              requestFingerprint: fingerprint,
              status: 'RECORDED',
              createdBy: userId,
            },
          });
          // Audit in the same transaction so a recorded payment always has its audit entry.
          await tx.auditLog.create({
            data: {
              id: uuid(),
              businessId,
              userId,
              entityType: 'Payment',
              entityId: createdPayment.id,
              action: 'CREATE',
              beforeData: JSON.stringify({}),
              afterData: JSON.stringify({
                action: 'Purchase order payment recorded',
                paymentNumber: createdPayment.paymentNumber,
                poId,
                amount: createdPayment.amount,
              }),
              ipAddress: 'unknown',
            },
          });
          return createdPayment;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') {
          if (idempotencyHash) {
            const replay = await this.prisma.payment.findFirst({
              where: { businessId, idempotencyKey: idempotencyHash },
            });
            if (replay) {
              if (replay.requestFingerprint !== fingerprint) {
                throw new ConflictException(
                  'Idempotency key was already used for a different payment',
                );
              }
              return toResponse(replay);
            }
          }
          const existing = await this.prisma.payment.findFirst({
            where: { businessId, paymentNumber },
            select: { id: true },
          });
          if (existing)
            throw new ConflictException(`Payment number ${paymentNumber} already exists`);
        }
        if (error.code === 'P2034') {
          throw new ConflictException('Purchase order balance changed; retry the payment');
        }
      }
      throw error;
    }

    return toResponse(payment);
  }

  /**
   * GET ALL PURCHASE ORDERS
   */
  async getAllPurchaseOrders(
    businessId: string,
    userId: string,
    filter: PurchaseOrderFilterDto,
  ): Promise<{ data: PurchaseOrderResponseDto[]; total: number; page: number; limit: number }> {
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
    const skip = (page - 1) * limit;

    const orderDate: Prisma.DateTimeFilter = {};
    const parseCalendarDate = (value: string, field: string): Date => {
      const parsed = new Date(`${value}T00:00:00.000Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
        throw new BadRequestException(`Invalid ${field}; expected a real YYYY-MM-DD date`);
      }
      return parsed;
    };
    const from = filter.dateFrom;
    const to = filter.dateTo;
    if (from) parseCalendarDate(from, 'dateFrom');
    if (to) parseCalendarDate(to, 'dateTo');
    if (from && to && from > to) {
      throw new BadRequestException('dateFrom must be on or before dateTo');
    }
    if (from || to) {
      const business = await this.prisma.business.findUnique({
        where: { id: businessId },
        select: { timezone: true },
      });
      const timeZone = business?.timezone || 'Africa/Dar_es_Salaam';
      if (from) orderDate.gte = businessDayBounds(from, timeZone).start;
      if (to) orderDate.lte = businessDayBounds(to, timeZone).end;
    }

    const where: Prisma.PurchaseOrderWhereInput = {
      businessId,
      ...(accessibleIds ? { locationId: { in: accessibleIds } } : {}),
      ...(filter.locationId && { AND: [{ locationId: filter.locationId }] }),
      ...(filter.status && { status: filter.status }),
      ...(filter.supplierId && { supplierId: filter.supplierId }),
      ...(filter.search && {
        OR: [
          { poNumber: { contains: filter.search, mode: 'insensitive' } },
          { supplier: { name: { contains: filter.search, mode: 'insensitive' } } },
        ],
      }),
      ...(Object.keys(orderDate).length > 0 && { orderDate }),
    };

    let orderBy: Prisma.PurchaseOrderOrderByWithRelationInput = { createdAt: 'desc' };
    if (filter.sortBy) {
      const direction = filter.sortOrder === 'asc' ? 'asc' : 'desc';
      switch (filter.sortBy) {
        case 'poNumber':
          orderBy = { poNumber: direction };
          break;
        case 'totalAmount':
          orderBy = { totalAmount: direction };
          break;
        case 'orderDate':
          orderBy = { orderDate: direction };
          break;
        case 'createdAt':
          orderBy = { createdAt: direction };
          break;
      }
    }

    const [pos, total] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);

    const responses = await Promise.all(
      pos.map((po) => this.getPurchaseOrderById(businessId, po.id)),
    );

    return {
      data: responses,
      total,
      page,
      limit,
    };
  }

  /**
   * UPDATE PURCHASE ORDER
   */
  async updatePurchaseOrder(
    businessId: string,
    poId: string,
    userId: string,
    dto: UpdatePurchaseOrderDto,
  ): Promise<PurchaseOrderResponseDto> {
    this.logger.log(`[PURCHASES] Updating PO: ${poId}`);

    const po = await this.prisma.purchaseOrder.findFirst({
      where: { id: poId, businessId },
      include: { items: true },
    });

    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }

    await assertLocationAccess(this.prisma, businessId, userId, po.locationId);

    if (po.status !== 'DRAFT') {
      throw new BadRequestException('Only DRAFT purchase orders can be updated');
    }

    const supplierId = dto.supplierId ?? po.supplierId;
    const locationId = dto.locationId ?? po.locationId;
    if (locationId !== po.locationId) {
      await assertLocationAccess(this.prisma, businessId, userId, locationId);
    }
    if (
      dto.supplierId &&
      !(await this.prisma.supplier.findFirst({
        where: { id: supplierId, businessId, isActive: true },
      }))
    ) {
      throw new NotFoundException('Supplier not found or inactive');
    }
    if (
      dto.locationId &&
      !(await this.prisma.location.findFirst({
        where: { id: locationId, businessId, isActive: true },
      }))
    ) {
      throw new NotFoundException('Location not found or inactive');
    }
    let products: any[] = [];
    if (dto.items) {
      products = await this.prisma.product.findMany({
        where: {
          id: { in: dto.items.map((item) => item.productId) },
          businessId,
          status: 'ACTIVE',
        },
        include: { units: { include: { unit: { select: { isActive: true, businessId: true } } } } },
      });
      const productIds = new Set(products.map((product) => product.id));
      for (const item of dto.items)
        if (!productIds.has(item.productId)) {
          throw new NotFoundException(`Product ${item.productId} not found or inactive`);
        }
    }

    const shippingCost =
      dto.shippingCost !== undefined ? roundMoney(Number(dto.shippingCost)) : po.shippingCost;
    const nextItems = dto.items?.map((item) => {
      const product = products.find((entry) => entry.id === item.productId)!;
      const selectedUnit = item.unitId
        ? product.units.find(
            (unit) =>
              unit.unitId === item.unitId &&
              unit.unit.isActive &&
              (!unit.unit.businessId || unit.unit.businessId === businessId),
          )
        : product.units.find((unit) => unit.isDefault);
      if (!selectedUnit)
        throw new BadRequestException(`Choose a valid active unit for ${product.name}`);
      const factor = Number(selectedUnit.conversionFactor);
      if (!Number.isFinite(factor) || factor <= 0)
        throw new BadRequestException(`Invalid unit conversion for ${product.name}`);
      const quantity = Number(item.quantity) * factor;
      const unitPrice = Number(item.unitPrice) / factor;
      const discount = Number(item.discount || 0);
      const lineTotal = roundMoney(quantity * unitPrice - discount);
      if (!Number.isFinite(lineTotal) || lineTotal < 0) {
        throw new BadRequestException('Item discount cannot exceed its gross amount');
      }
      return {
        productId: item.productId,
        quantity,
        unitPrice,
        discount,
        lineTotal,
        notes: item.notes,
      };
    });
    const subtotal = nextItems
      ? roundMoney(nextItems.reduce((sum, item) => sum + item.lineTotal, 0))
      : po.subtotal;
    const taxAmount =
      dto.taxAmount !== undefined
        ? roundMoney(Number(dto.taxAmount))
        : dto.taxPercentage !== undefined
          ? roundMoney((subtotal * Number(dto.taxPercentage)) / 100)
          : po.taxAmount;
    const taxRecoverable = dto.taxRecoverable ?? po.taxRecoverable;

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.purchaseOrder.updateMany({
        where: { id: poId, businessId, locationId: po.locationId, status: 'DRAFT' },
        data: {
          supplierId,
          locationId,
          shippingCost,
          taxAmount,
          taxRecoverable,
          totalAmount: roundMoney(subtotal + shippingCost + taxAmount),
          ...(dto.expectedDeliveryDate !== undefined && {
            expectedDeliveryDate: dto.expectedDeliveryDate
              ? new Date(dto.expectedDeliveryDate)
              : null,
          }),
          ...(dto.notes !== undefined && { notes: dto.notes === '' ? null : dto.notes }),
          ...(dto.referenceNumber !== undefined && {
            referenceNumber: dto.referenceNumber === '' ? null : dto.referenceNumber,
          }),
          subtotal,
        },
      });
      if (updated.count !== 1) {
        throw new BadRequestException('Only DRAFT purchase orders can be updated');
      }
      if (nextItems) {
        await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: poId } });
        if (nextItems.length)
          await tx.purchaseOrderItem.createMany({
            data: nextItems.map((item) => ({ id: uuid(), purchaseOrderId: poId, ...item })),
          });
      }
      await tx.auditLog.create({
        data: {
          id: uuid(),
          businessId,
          userId,
          entityType: 'PurchaseOrder',
          entityId: poId,
          action: 'UPDATE',
          beforeData: JSON.stringify({
            supplierId: po.supplierId,
            locationId: po.locationId,
            expectedDeliveryDate: po.expectedDeliveryDate,
            subtotal: po.subtotal,
            shippingCost: po.shippingCost,
            taxAmount: po.taxAmount,
            taxRecoverable: po.taxRecoverable,
            totalAmount: po.totalAmount,
            referenceNumber: po.referenceNumber,
            notes: po.notes,
            items: po.items.map((item) => ({
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discount: item.discount,
            })),
          }),
          afterData: JSON.stringify({
            action: 'Purchase Order updated',
            fields: Object.keys(dto),
          }),
          ipAddress: 'unknown',
        },
      });
    });

    this.logger.log(`[PURCHASES] PO updated: ${poId}`);

    const response = await this.getPurchaseOrderById(businessId, poId, userId);
    return response;
  }

  /**
   * APPROVE PURCHASE ORDER
   */
  async approvePurchaseOrder(
    businessId: string,
    poId: string,
    userId: string,
  ): Promise<PurchaseOrderResponseDto> {
    this.logger.log(`[PURCHASES] Approving PO: ${poId}`);

    const po = await this.prisma.purchaseOrder.findFirst({
      where: { id: poId, businessId },
    });

    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }

    await assertLocationAccess(this.prisma, businessId, userId, po.locationId);

    if (po.status !== 'DRAFT') {
      throw new BadRequestException('Only DRAFT purchase orders can be approved');
    }

    // Segregation of duties: staff need a second person to approve their own orders. The
    // business Owner is exempt — in a small shop there is often nobody else to approve.
    if (po.createdBy === userId && !(await this._isBusinessOwner(businessId, userId))) {
      throw new ForbiddenException(
        'Another person must approve a purchase order you created. Ask your manager or the business owner to approve it.',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const approved = await tx.purchaseOrder.updateMany({
        where: { id: poId, businessId, locationId: po.locationId, status: 'DRAFT' },
        data: { status: 'ORDERED', approvedBy: userId, approvedAt: new Date() },
      });
      if (approved.count !== 1)
        throw new BadRequestException('Purchase order has already been processed');
      await this._createAuditLog(
        tx,
        businessId,
        userId,
        'PurchaseOrder',
        poId,
        'APPROVE',
        { action: 'Purchase Order approved', status: 'ORDERED' },
        { status: po.status },
      );
    });

    this.logger.log(`[PURCHASES] PO approved: ${poId}`);

    const response = await this.getPurchaseOrderById(businessId, poId, userId);
    const supplier = await this.prisma.purchaseOrder.findFirst({
      where: { id: poId, businessId },
      select: {
        supplier: { select: { name: true, email: true } },
        business: { select: { currency: true } },
      },
    });
    await this.notifications.publishEvent({
      businessId,
      eventType: NotificationEventType.PURCHASE_ORDER_APPROVED,
      referenceId: poId,
      referenceType: 'PurchaseOrder',
      variables: {
        poNumber: response.poNumber,
        supplierName: response.supplierName,
        totalAmount: response.totalAmount,
        currency: supplier?.business.currency || 'TZS',
      },
      externalRecipients: supplier?.supplier.email
        ? [{ email: supplier.supplier.email, name: supplier.supplier.name }]
        : [],
    });
    return response;
  }

  /**
   * CANCEL PURCHASE ORDER
   */
  async cancelPurchaseOrder(
    businessId: string,
    poId: string,
    userId: string,
    reason: string,
  ): Promise<PurchaseOrderResponseDto> {
    this.logger.log(`[PURCHASES] Cancelling PO: ${poId}`);

    if (typeof reason !== 'string' || !reason.trim()) {
      throw new BadRequestException('Cancellation reason is required');
    }
    const cancellationReason = reason.trim();
    if (cancellationReason.length > 500) {
      throw new BadRequestException('Cancellation reason must be 500 characters or fewer');
    }

    const po = await this.prisma.purchaseOrder.findFirst({
      where: { id: poId, businessId },
    });

    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }

    await assertLocationAccess(this.prisma, businessId, userId, po.locationId);

    if (['CANCELLED', 'FULLY_RECEIVED', 'CLOSED'].includes(po.status)) {
      throw new BadRequestException(`Cannot cancel PO with status: ${po.status}`);
    }

    await this.prisma.$transaction(async (tx) => {
      const cancelled = await tx.purchaseOrder.updateMany({
        where: { id: poId, businessId, locationId: po.locationId, status: po.status },
        data: {
          status: 'CANCELLED',
          cancelledBy: userId,
          cancelledAt: new Date(),
          notes: `${po.notes || ''}\n[CANCELLED: ${cancellationReason}]`,
        },
      });
      if (cancelled.count !== 1)
        throw new BadRequestException('Purchase order status changed; reload and retry');
      await this._createAuditLog(
        tx,
        businessId,
        userId,
        'PurchaseOrder',
        poId,
        'CANCEL',
        { action: 'Purchase Order cancelled', status: 'CANCELLED', reason: cancellationReason },
        { status: po.status },
      );
    });

    this.logger.log(`[PURCHASES] PO cancelled: ${poId}`);

    return this.getPurchaseOrderById(businessId, poId, userId);
  }

  // ============================================================
  // GOODS RECEIVED NOTE (GRN)
  // ============================================================

  /**
   * CREATE GRN
   */
  async createGRN(businessId: string, userId: string, dto: CreateGRNDto): Promise<GRNResponseDto> {
    this.logger.log(`[PURCHASES] Creating GRN for PO: ${dto.purchaseOrderId}`);
    if (!Array.isArray(dto.items) || dto.items.length === 0) {
      throw new BadRequestException('At least one GRN item is required');
    }

    const idempotencyHash = dto.idempotencyKey?.trim()
      ? createHash('sha256').update(`purchase-grn:${dto.idempotencyKey.trim()}`).digest('hex')
      : undefined;
    const fingerprint = idempotencyHash
      ? requestFingerprint({
          purchaseOrderId: dto.purchaseOrderId,
          grnNumber: dto.grnNumber?.trim() || null,
          receivedDate: dto.receivedDate?.toISOString() || null,
          items: dto.items.map((item) => ({
            purchaseOrderItemId: item.purchaseOrderItemId,
            receivedQuantity: Number(item.receivedQuantity),
            acceptedQuantity: Number(item.acceptedQuantity),
            rejectedQuantity: Number(item.rejectedQuantity),
            damageQuantity: Number(item.damageQuantity),
            batchNumber: item.batchNumber?.trim() || null,
            expiryDate: item.expiryDate || null,
            notes: item.notes?.trim() || null,
          })),
          vehicleRegistration: dto.vehicleRegistration?.trim() || null,
          driverName: dto.driverName?.trim() || null,
          waybillNumber: dto.waybillNumber?.trim() || null,
          notes: dto.notes?.trim() || null,
        })
      : undefined;
    if (idempotencyHash) {
      const existing = await this.prisma.goodsReceivedNote.findFirst({
        where: { businessId, idempotencyKey: idempotencyHash },
        select: { id: true, requestFingerprint: true },
      });
      if (existing) {
        if (existing.requestFingerprint !== fingerprint) {
          throw new ConflictException('Idempotency key was already used for a different GRN');
        }
        return this.getGRNById(businessId, existing.id, userId);
      }
    }

    const po = await this.prisma.purchaseOrder.findFirst({
      where: {
        id: dto.purchaseOrderId,
        businessId,
      },
      include: {
        items: {
          include: {
            product: true,
          },
        },
        supplier: true,
        location: true,
      },
    });

    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }

    await assertLocationAccess(this.prisma, businessId, userId, po.locationId);

    if (!['ORDERED', 'PARTIALLY_RECEIVED'].includes(po.status)) {
      throw new BadRequestException('GRNs can only be created for approved, open purchase orders');
    }

    const seenItems = new Set<string>();
    for (const item of dto.items) {
      const poItem = po.items.find((pi) => pi.id === item.purchaseOrderItemId);
      if (!poItem)
        throw new BadRequestException(`Item ${item.purchaseOrderItemId} not found in PO`);
      if (seenItems.has(item.purchaseOrderItemId)) {
        throw new BadRequestException('A PO item can only appear once in a GRN');
      }
      seenItems.add(item.purchaseOrderItemId);
      const received = Number(item.receivedQuantity);
      const accepted = Number(item.acceptedQuantity);
      const rejected = Number(item.rejectedQuantity);
      const damaged = Number(item.damageQuantity);
      if (
        ![received, accepted, rejected, damaged].every(Number.isFinite) ||
        received <= 0 ||
        Math.abs(received - accepted - rejected - damaged) > 1e-8
      ) {
        throw new BadRequestException(
          'Received quantity must equal accepted + rejected + damaged quantities',
        );
      }
      if ([received, accepted, rejected, damaged].some((quantity) => decimalPlaces(quantity) > 2)) {
        throw new BadRequestException('GRN quantities must have no more than 2 decimal places');
      }
      if (poItem.product.requiresExpiry && accepted > 0) {
        if (!item.expiryDate || !item.batchNumber?.trim()) {
          throw new BadRequestException(
            `Batch number and expiry date are required for ${poItem.product.name}`,
          );
        }
        const expiryDay = calendarDateKey(item.expiryDate);
        const receivedDay = calendarDateKey(dto.receivedDate || new Date());
        if (!expiryDay || !receivedDay || expiryDay <= receivedDay) {
          throw new BadRequestException(
            `Expiry date must be after the received date for ${poItem.product.name}`,
          );
        }
      }
    }

    let grnNumber = dto.grnNumber;
    if (grnNumber) {
      const existingGrn = await this.prisma.goodsReceivedNote.findFirst({
        where: { businessId, grnNumber },
        select: { id: true },
      });
      if (existingGrn) {
        throw new ConflictException(`GRN number ${grnNumber} already exists`);
      }
    }

    let grn;
    let createdNew = false;
    try {
      grn = await this.prisma.$transaction(async (tx) => {
        // Serialize receipts for a PO so two concurrent GRNs cannot both
        // reserve the same remaining accepted quantity.
        await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${po.id} FOR UPDATE`;
        if (idempotencyHash) {
          const replay = await tx.goodsReceivedNote.findFirst({
            where: { businessId, idempotencyKey: idempotencyHash },
          });
          if (replay) {
            if (replay.requestFingerprint !== fingerprint) {
              throw new ConflictException('Idempotency key was already used for a different GRN');
            }
            return replay;
          }
        }
        // The first read/validation above is only an early, user-friendly
        // check. Cancellation may win the row lock while this request waits,
        // so re-read the PO under the lock before creating any receipt data.
        const lockedPo = await tx.purchaseOrder.findFirst({
          where: { id: dto.purchaseOrderId, businessId },
          include: { items: { include: { product: true } } },
        });
        if (!lockedPo) {
          throw new NotFoundException('Purchase order not found');
        }
        if (!['ORDERED', 'PARTIALLY_RECEIVED'].includes(lockedPo.status)) {
          throw new BadRequestException(
            'GRNs can only be created for approved, open purchase orders',
          );
        }
        if (!grnNumber) {
          await this._lockNumberSequence(tx, businessId, 'GoodsReceivedNote');
          grnNumber = await this._generateGRNNumber(businessId, tx);
        }
        const existingGrn = await tx.goodsReceivedNote.findFirst({
          where: { businessId, grnNumber },
          select: { id: true },
        });
        if (existingGrn) {
          throw new ConflictException(`GRN number ${grnNumber} already exists`);
        }

        const priorItems = await tx.gRNItem.findMany({
          where: { grn: { purchaseOrderId: po.id, status: { not: 'REJECTED' } } },
        });
        const acceptedOrReserved = new Map<string, number>();
        for (const row of priorItems) {
          acceptedOrReserved.set(
            row.purchaseOrderItemId,
            (acceptedOrReserved.get(row.purchaseOrderItemId) || 0) + row.acceptedQuantity,
          );
        }
        for (const item of dto.items) {
          const poItem = lockedPo.items.find(
            (candidate) => candidate.id === item.purchaseOrderItemId,
          );
          if (!poItem) {
            throw new BadRequestException(`Item ${item.purchaseOrderItemId} not found in PO`);
          }
          const totalAccepted =
            (acceptedOrReserved.get(poItem.id) || 0) + Number(item.acceptedQuantity);
          if (totalAccepted > poItem.quantity + 1e-8) {
            throw new BadRequestException(
              `Accepted quantity exceeds ordered quantity for ${poItem.product.name}`,
            );
          }
        }
        const created = await tx.goodsReceivedNote.create({
          data: {
            id: uuid(),
            businessId,
            grnNumber,
            idempotencyKey: idempotencyHash,
            requestFingerprint: fingerprint,
            purchaseOrderId: dto.purchaseOrderId,
            status: 'RECEIVED',
            receivedDate: dto.receivedDate ? new Date(dto.receivedDate) : new Date(),
            vehicleRegistration: dto.vehicleRegistration,
            driverName: dto.driverName,
            waybillNumber: dto.waybillNumber,
            notes: dto.notes,
            receivedBy: userId,
          },
        });
        await tx.gRNItem.createMany({
          data: dto.items.map((item) => ({
            id: uuid(),
            grnId: created.id,
            purchaseOrderItemId: item.purchaseOrderItemId,
            receivedQuantity: Number(item.receivedQuantity),
            acceptedQuantity: Number(item.acceptedQuantity),
            rejectedQuantity: Number(item.rejectedQuantity),
            damageQuantity: Number(item.damageQuantity),
            notes: item.notes,
            batchNumber: item.batchNumber,
            expiryDate: item.expiryDate ? new Date(item.expiryDate) : undefined,
          })),
        });
        await tx.auditLog.create({
          data: {
            id: uuid(),
            businessId,
            userId,
            entityType: 'GoodsReceivedNote',
            entityId: created.id,
            action: 'CREATE',
            beforeData: JSON.stringify({}),
            afterData: JSON.stringify({
              action: 'GRN created',
              grnNumber: created.grnNumber,
              status: created.status,
              purchaseOrderId: created.purchaseOrderId,
              receivedDate: created.receivedDate,
              receivedQuantity: dto.items.reduce(
                (sum, item) => sum + Number(item.receivedQuantity),
                0,
              ),
              acceptedQuantity: dto.items.reduce(
                (sum, item) => sum + Number(item.acceptedQuantity),
                0,
              ),
            }),
            description: `CREATE GoodsReceivedNote ${created.grnNumber}`,
            ipAddress: 'unknown',
          },
        });
        createdNew = true;
        return created;
      });
    } catch (error) {
      // The pre-check gives a clear error in the normal case. Keep the unique
      // constraint as the final guard if concurrent requests choose the same
      // GRN number between the check and the insert.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        if (idempotencyHash) {
          const replay = await this.prisma.goodsReceivedNote.findFirst({
            where: { businessId, idempotencyKey: idempotencyHash },
          });
          if (replay) {
            if (replay.requestFingerprint !== fingerprint) {
              throw new ConflictException('Idempotency key was already used for a different GRN');
            }
            return this.getGRNById(businessId, replay.id, userId);
          }
        }
        const duplicate = await this.prisma.goodsReceivedNote.findFirst({
          where: { businessId, grnNumber: grnNumber! },
          select: { id: true },
        });
        if (duplicate) {
          throw new ConflictException(`GRN number ${grnNumber} already exists`);
        }
      }
      throw error;
    }

    if (createdNew) {
      this.logger.log(`[PURCHASES] GRN created: ${grn.id} (${grnNumber})`);
    }

    return this.getGRNById(businessId, grn.id, userId);
  }

  /**
   * GET GRN BY ID
   */
  async getGRNById(businessId: string, grnId: string, userId: string): Promise<GRNResponseDto> {
    const accessibleIds = await accessibleLocationIds(this.prisma, businessId, userId);
    const grn = await this.prisma.goodsReceivedNote.findFirst({
      where: {
        id: grnId,
        businessId,
        ...(accessibleIds && {
          purchaseOrder: { locationId: { in: accessibleIds } },
        }),
      },
      include: {
        purchaseOrder: {
          include: {
            supplier: true,
            location: true,
          },
        },
        items: {
          include: {
            purchaseOrderItem: {
              include: {
                product: true,
              },
            },
          },
        },
      },
    });

    if (!grn) {
      throw new NotFoundException('GRN not found');
    }

    const totalReceivedQty = grn.items.reduce((sum, item) => sum + item.receivedQuantity, 0);
    const totalAcceptedQty = grn.items.reduce((sum, item) => sum + item.acceptedQuantity, 0);
    const totalRejectedQty = grn.items.reduce((sum, item) => sum + item.rejectedQuantity, 0);
    const totalDamageQty = grn.items.reduce((sum, item) => sum + item.damageQuantity, 0);

    return {
      id: grn.id,
      businessId: grn.businessId,
      grnNumber: grn.grnNumber,
      purchaseOrderId: grn.purchaseOrderId,
      poNumber: grn.purchaseOrder.poNumber,
      supplierId: grn.purchaseOrder.supplierId,
      supplierName: grn.purchaseOrder.supplier.name,
      locationId: grn.purchaseOrder.locationId,
      locationName: grn.purchaseOrder.location.name,
      status: grn.status,
      items: grn.items.map((item) => ({
        id: item.id,
        grnId: item.grnId,
        purchaseOrderItemId: item.purchaseOrderItemId,
        productId: item.purchaseOrderItem.productId,
        productName: item.purchaseOrderItem.product?.name || '',
        productSku: item.purchaseOrderItem.product?.sku || '',
        receivedQuantity: item.receivedQuantity,
        acceptedQuantity: item.acceptedQuantity,
        rejectedQuantity: item.rejectedQuantity,
        damageQuantity: item.damageQuantity,
        notes: item.notes,
        batchNumber: item.batchNumber,
        expiryDate: item.expiryDate,
      })),
      totalReceivedQty,
      totalAcceptedQty,
      totalRejectedQty,
      totalDamageQty,
      vehicleRegistration: grn.vehicleRegistration,
      driverName: grn.driverName,
      waybillNumber: grn.waybillNumber,
      receivedBy: grn.receivedBy,
      receivedDate: grn.receivedDate,
      notes: grn.notes,
      createdAt: grn.createdAt,
      updatedAt: grn.updatedAt,
    };
  }

  /**
   * GET ALL GRNs
   */
  async getAllGRNs(businessId: string, userId: string, poId?: string): Promise<GRNResponseDto[]> {
    const locationIds = await accessibleLocationIds(this.prisma, businessId, userId);
    const grns = await this.prisma.goodsReceivedNote.findMany({
      where: {
        businessId,
        ...(locationIds && { purchaseOrder: { locationId: { in: locationIds } } }),
        ...(poId && { purchaseOrderId: poId }),
      },
      orderBy: { createdAt: 'desc' },
    });

    return Promise.all(grns.map((grn) => this.getGRNById(businessId, grn.id, userId)));
  }

  /**
   * UPDATE GRN
   */
  async updateGRN(
    businessId: string,
    grnId: string,
    userId: string,
    dto: UpdateGRNDto,
  ): Promise<GRNResponseDto> {
    this.logger.log(`[PURCHASES] Updating GRN: ${grnId}`);

    await this.prisma.$transaction(async (tx) => {
      const grn = await tx.goodsReceivedNote.findFirst({
        where: { id: grnId, businessId },
        include: {
          purchaseOrder: { include: { items: { include: { product: true } } } },
          items: true,
        },
      });
      if (!grn) throw new NotFoundException('GRN not found');
      await assertLocationAccess(tx, businessId, userId, grn.purchaseOrder.locationId);
      if (grn.status !== 'RECEIVED')
        throw new BadRequestException('Only RECEIVED GRNs can be updated');
      // Serialize edits and creates that reserve accepted quantities for this PO.
      await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${grn.purchaseOrderId} FOR UPDATE`;

      if (dto.items) {
        if (!dto.items.length) {
          throw new BadRequestException('A goods received note must contain at least one item');
        }
        const requestedUpdates = dto.items.map((item, index) => ({
          ...item,
          purchaseOrderItemId: item.purchaseOrderItemId || grn.items[index]?.purchaseOrderItemId,
        }));
        const updatesByItem = new Map<string, (typeof requestedUpdates)[number]>();
        for (const item of requestedUpdates) {
          const poItemId = item.purchaseOrderItemId;
          if (!poItemId) throw new BadRequestException('Each GRN item must identify a PO item');
          const poItem = grn.purchaseOrder.items.find((candidate) => candidate.id === poItemId);
          if (!poItem) throw new BadRequestException(`Item ${poItemId} not found in PO`);
          if (updatesByItem.has(poItemId))
            throw new BadRequestException('A PO item can only appear once in a GRN');
          updatesByItem.set(poItemId, item);
        }
        const updatedItems = grn.items
          .filter((prior) => updatesByItem.has(prior.purchaseOrderItemId))
          .map((prior) => {
            const update = updatesByItem.get(prior.purchaseOrderItemId);
            return {
              purchaseOrderItemId: prior.purchaseOrderItemId,
              receivedQuantity: update?.receivedQuantity ?? prior.receivedQuantity,
              acceptedQuantity: update?.acceptedQuantity ?? prior.acceptedQuantity,
              rejectedQuantity: update?.rejectedQuantity ?? prior.rejectedQuantity,
              damageQuantity: update?.damageQuantity ?? prior.damageQuantity,
              notes: update?.notes ?? prior.notes,
              batchNumber: update?.batchNumber ?? prior.batchNumber,
              expiryDate: update?.expiryDate ? new Date(update.expiryDate) : prior.expiryDate,
            };
          });
        for (const item of requestedUpdates) {
          if (grn.items.some((prior) => prior.purchaseOrderItemId === item.purchaseOrderItemId))
            continue;
          if (
            item.receivedQuantity === undefined ||
            item.acceptedQuantity === undefined ||
            item.rejectedQuantity === undefined ||
            item.damageQuantity === undefined
          ) {
            throw new BadRequestException(
              'All quantities are required when adding a PO item to a GRN',
            );
          }
          updatedItems.push({
            purchaseOrderItemId: item.purchaseOrderItemId!,
            receivedQuantity: item.receivedQuantity,
            acceptedQuantity: item.acceptedQuantity,
            rejectedQuantity: item.rejectedQuantity,
            damageQuantity: item.damageQuantity,
            notes: item.notes,
            batchNumber: item.batchNumber,
            expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
          });
        }
        for (const item of updatedItems) {
          if (
            [
              item.receivedQuantity,
              item.acceptedQuantity,
              item.rejectedQuantity,
              item.damageQuantity,
            ].some((quantity) => decimalPlaces(quantity) > 2)
          ) {
            throw new BadRequestException('GRN quantities must have no more than 2 decimal places');
          }
          if (
            item.receivedQuantity <= 0 ||
            Math.abs(
              item.receivedQuantity -
                item.acceptedQuantity -
                item.rejectedQuantity -
                item.damageQuantity,
            ) > 1e-8
          ) {
            throw new BadRequestException(
              'Received quantity must equal accepted + rejected + damaged quantities',
            );
          }
          const poItem = grn.purchaseOrder.items.find(
            (candidate) => candidate.id === item.purchaseOrderItemId,
          )!;
          if (poItem.product.requiresExpiry && item.acceptedQuantity > 0) {
            if (!item.expiryDate || !item.batchNumber?.trim()) {
              throw new BadRequestException(
                `Batch number and expiry date are required for ${poItem.product.name}`,
              );
            }
            const expiryDay = calendarDateKey(item.expiryDate);
            const receivedDay = calendarDateKey(dto.receivedDate ?? grn.receivedDate);
            if (!expiryDay || !receivedDay || expiryDay <= receivedDay) {
              throw new BadRequestException(
                `Expiry date must be after the received date for ${poItem.product.name}`,
              );
            }
          }
        }
        const otherGrns = await tx.goodsReceivedNote.findMany({
          where: {
            purchaseOrderId: grn.purchaseOrderId,
            id: { not: grnId },
            status: { not: 'REJECTED' },
          },
          include: { items: true },
        });
        const acceptedOrReserved = new Map<string, number>();
        for (const other of otherGrns)
          for (const item of other.items) {
            acceptedOrReserved.set(
              item.purchaseOrderItemId,
              (acceptedOrReserved.get(item.purchaseOrderItemId) || 0) + item.acceptedQuantity,
            );
          }
        for (const item of updatedItems) {
          const poItem = grn.purchaseOrder.items.find(
            (candidate) => candidate.id === item.purchaseOrderItemId,
          )!;
          if (
            (acceptedOrReserved.get(poItem.id) || 0) + item.acceptedQuantity >
            poItem.quantity + 1e-8
          ) {
            throw new BadRequestException(
              `Accepted quantity exceeds ordered quantity for ${poItem.productId}`,
            );
          }
        }
        await tx.gRNItem.deleteMany({ where: { grnId } });
        if (updatedItems.length)
          await tx.gRNItem.createMany({
            data: updatedItems.map((item) => ({ id: uuid(), grnId, ...item })),
          });
      }
      await tx.goodsReceivedNote.update({
        where: { id: grnId },
        data: {
          ...(dto.receivedDate && { receivedDate: new Date(dto.receivedDate) }),
          ...(dto.vehicleRegistration !== undefined && {
            vehicleRegistration: dto.vehicleRegistration,
          }),
          ...(dto.driverName !== undefined && { driverName: dto.driverName }),
          ...(dto.waybillNumber !== undefined && { waybillNumber: dto.waybillNumber }),
          ...(dto.notes !== undefined && { notes: dto.notes }),
        },
      });
      await tx.auditLog.create({
        data: {
          id: uuid(),
          businessId,
          userId,
          entityType: 'GoodsReceivedNote',
          entityId: grn.id,
          action: 'UPDATE',
          beforeData: JSON.stringify({ status: grn.status }),
          afterData: JSON.stringify({
            action: 'GRN updated',
            grnNumber: grn.grnNumber,
            status: grn.status,
            purchaseOrderId: grn.purchaseOrderId,
            fields: Object.keys(dto),
          }),
          description: `UPDATE GoodsReceivedNote ${grn.grnNumber}`,
          ipAddress: 'unknown',
        },
      });
    });

    this.logger.log(`[PURCHASES] GRN updated: ${grnId}`);

    return this.getGRNById(businessId, grnId, userId);
  }

  /**
   * ACCEPT GRN
   */
  async acceptGRN(businessId: string, grnId: string, userId: string): Promise<GRNResponseDto> {
    this.logger.log(`[PURCHASES] Accepting GRN: ${grnId}`);

    await this.prisma.$transaction(async (tx) => {
      const grn = await tx.goodsReceivedNote.findFirst({
        where: { id: grnId, businessId },
        include: { purchaseOrder: { include: { supplier: true, items: true } }, items: true },
      });
      if (!grn) throw new NotFoundException('GRN not found');
      await assertLocationAccess(tx, businessId, userId, grn.purchaseOrder.locationId);
      await assertAccountingPeriodOpen(tx, businessId, grn.receivedDate);
      if (grn.status !== 'RECEIVED')
        throw new BadRequestException('Only RECEIVED GRNs can be accepted');
      if (!['ORDERED', 'PARTIALLY_RECEIVED'].includes(grn.purchaseOrder.status)) {
        throw new BadRequestException('Purchase order is not open for receiving');
      }

      const claimed = await tx.goodsReceivedNote.updateMany({
        where: { id: grnId, businessId, status: 'RECEIVED' },
        data: { status: 'ACCEPTED' },
      });
      if (claimed.count !== 1) throw new BadRequestException('GRN has already been processed');

      for (const item of grn.items) {
        const poItem = grn.purchaseOrder.items.find(
          (candidate) => candidate.id === item.purchaseOrderItemId,
        );
        if (!poItem)
          throw new BadRequestException('GRN contains an item outside its purchase order');
        if (item.acceptedQuantity > 0) {
          // Capitalize freight and non-recoverable purchase tax into unit cost.
          // Allocate by each PO line's net amount after discounts (quantity share
          // is the fallback for zero-value/free lines). Recoverable tax stays out
          // of inventory value and remains part of the PO amount only.
          const poItems = grn.purchaseOrder.items;
          const poSubtotal = poItems.reduce((sum, row) => sum + row.lineTotal, 0);
          const totalOrderedQty = poItems.reduce((sum, row) => sum + row.quantity, 0);
          const overhead =
            grn.purchaseOrder.shippingCost +
            (grn.purchaseOrder.taxRecoverable ? 0 : grn.purchaseOrder.taxAmount);
          const allocationWeight =
            poSubtotal > 0
              ? poItem.lineTotal / poSubtotal
              : totalOrderedQty > 0
                ? poItem.quantity / totalOrderedQty
                : 0;
          const landedLineCost = poItem.lineTotal + overhead * allocationWeight;
          await tx.stockBalance.upsert({
            where: {
              productId_locationId: {
                productId: poItem.productId,
                locationId: grn.purchaseOrder.locationId,
              },
            },
            create: {
              id: uuid(),
              businessId,
              productId: poItem.productId,
              locationId: grn.purchaseOrder.locationId,
              quantity: item.acceptedQuantity,
              lastMovementAt: new Date(),
            },
            update: { quantity: { increment: item.acceptedQuantity }, lastMovementAt: new Date() },
          });
          await tx.inventoryMovement.create({
            data: {
              id: uuid(),
              businessId,
              productId: poItem.productId,
              locationId: grn.purchaseOrder.locationId,
              type: 'PURCHASE',
              quantity: item.acceptedQuantity,
              referenceId: grn.id,
              referenceType: 'GoodsReceivedNote',
              notes: `Received from ${grn.purchaseOrder.supplier.name} (GRN: ${grn.grnNumber})`,
              unitCost: poItem.quantity > 0 ? landedLineCost / poItem.quantity : poItem.unitPrice,
              batchNumber: item.batchNumber,
              expiryDate: item.expiryDate,
              createdBy: userId,
            },
          });
        }
      }
      await this._refreshPurchaseOrderReceivingStatus(tx, grn.purchaseOrderId);

      const acceptedQuantity = grn.items.reduce((sum, item) => sum + item.acceptedQuantity, 0);
      await tx.auditLog.create({
        data: {
          id: uuid(),
          businessId,
          userId,
          entityType: 'GoodsReceivedNote',
          entityId: grn.id,
          action: 'ACCEPT',
          beforeData: JSON.stringify({ status: grn.status }),
          afterData: JSON.stringify({
            action: 'GRN accepted',
            grnNumber: grn.grnNumber,
            status: 'ACCEPTED',
            purchaseOrderId: grn.purchaseOrderId,
            receivedQuantity: grn.items.reduce((sum, item) => sum + item.receivedQuantity, 0),
            acceptedQuantity,
            rejectedQuantity: grn.items.reduce((sum, item) => sum + item.rejectedQuantity, 0),
            damagedQuantity: grn.items.reduce((sum, item) => sum + item.damageQuantity, 0),
            batches: grn.items
              .filter((item) => item.acceptedQuantity > 0)
              .map((item) => ({ batchNumber: item.batchNumber, expiryDate: item.expiryDate })),
          }),
          description: `ACCEPT GoodsReceivedNote ${grn.grnNumber}`,
          ipAddress: 'unknown',
        },
      });
    });

    this.logger.log(`[PURCHASES] GRN accepted: ${grnId}`);

    return this.getGRNById(businessId, grnId, userId);
  }

  /**
   * REJECT GRN
   */
  async rejectGRN(
    businessId: string,
    grnId: string,
    userId: string,
    reason: string,
  ): Promise<GRNResponseDto> {
    const trimmedReason = reason.trim();
    if (!trimmedReason) throw new BadRequestException('A rejection reason is required');
    if (trimmedReason.length > 500)
      throw new BadRequestException('Rejection reason must be 500 characters or fewer');
    this.logger.log(`[PURCHASES] Rejecting GRN: ${grnId}`);

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.goodsReceivedNote.findFirst({
        where: { id: grnId, businessId },
        include: { purchaseOrder: { select: { locationId: true } } },
      });
      if (!existing) throw new NotFoundException('GRN not found');
      await assertLocationAccess(tx, businessId, userId, existing.purchaseOrder.locationId);
      if (existing.status !== 'RECEIVED')
        throw new BadRequestException('Only RECEIVED GRNs can be rejected');
      const result = await tx.goodsReceivedNote.updateMany({
        where: { id: grnId, businessId, status: 'RECEIVED' },
        data: {
          status: 'REJECTED',
          notes: `${existing.notes || ''}\n[REJECTED: ${trimmedReason}]`,
        },
      });
      if (result.count !== 1) throw new BadRequestException('GRN has already been processed');
      await this._refreshPurchaseOrderReceivingStatus(tx, existing.purchaseOrderId);
      await tx.auditLog.create({
        data: {
          id: uuid(),
          businessId,
          userId,
          entityType: 'GoodsReceivedNote',
          entityId: grnId,
          action: 'REJECT',
          beforeData: JSON.stringify({ status: existing.status }),
          afterData: JSON.stringify({
            action: 'GRN rejected',
            grnNumber: existing.grnNumber,
            status: 'REJECTED',
            purchaseOrderId: existing.purchaseOrderId,
            reason: trimmedReason,
          }),
          description: `REJECT GoodsReceivedNote ${existing.grnNumber}`,
          ipAddress: 'unknown',
        },
      });
    });

    this.logger.log(`[PURCHASES] GRN rejected: ${grnId}`);

    return this.getGRNById(businessId, grnId, userId);
  }

  // ============================================================
  // PURCHASE RETURNS
  // ============================================================

  /**
   * CREATE PURCHASE RETURN
   */
  async createPurchaseReturn(
    businessId: string,
    userId: string,
    dto: CreatePurchaseReturnDto,
  ): Promise<PurchaseReturnResponseDto> {
    this.logger.log(`[PURCHASES] Creating purchase return for PO: ${dto.purchaseOrderId}`);

    if (!Array.isArray(dto.items) || dto.items.length === 0) {
      throw new BadRequestException('At least one purchase return item is required');
    }
    const allowedReasons = new Set(['DEFECTIVE', 'EXPIRED', 'WRONG_ITEM', 'OVERAGE', 'OTHER']);
    for (const item of dto.items) {
      const quantity = Number(item.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw new BadRequestException('Return quantity must be a positive finite number');
      }
      if (!allowedReasons.has(item.reason)) {
        throw new BadRequestException('Invalid purchase return reason');
      }
    }

    const idempotencyHash = dto.idempotencyKey?.trim()
      ? createHash('sha256').update(`purchase-return:${dto.idempotencyKey.trim()}`).digest('hex')
      : undefined;
    const fingerprint = idempotencyHash
      ? requestFingerprint({
          purchaseOrderId: dto.purchaseOrderId,
          returnNumber: dto.returnNumber?.trim() || null,
          items: dto.items.map((item) => ({
            purchaseOrderItemId: item.purchaseOrderItemId,
            quantity: Number(item.quantity),
            reason: item.reason,
            notes: item.notes?.trim() || null,
          })),
          notes: dto.notes?.trim() || null,
        })
      : undefined;
    if (idempotencyHash) {
      const existing = await this.prisma.purchaseReturn.findFirst({
        where: { businessId, idempotencyKey: idempotencyHash },
        select: { id: true, requestFingerprint: true },
      });
      if (existing) {
        if (existing.requestFingerprint !== fingerprint) {
          throw new ConflictException('Idempotency key was already used for a different return');
        }
        return this.getPurchaseReturnById(businessId, existing.id, userId);
      }
    }

    const po = await this.prisma.purchaseOrder.findFirst({
      where: {
        id: dto.purchaseOrderId,
        businessId,
      },
      include: {
        items: { include: { product: { select: { name: true } } } },
        supplier: true,
      },
    });

    if (!po) {
      throw new NotFoundException('Purchase order not found');
    }

    await assertLocationAccess(this.prisma, businessId, userId, po.locationId);

    const acceptedGrnItems = await this.prisma.gRNItem.findMany({
      where: { grn: { purchaseOrderId: po.id, status: 'ACCEPTED' } },
    });
    const existingReturns = await this.prisma.purchaseReturn.findMany({
      where: { purchaseOrderId: po.id, status: { in: ['DRAFT', 'APPROVED'] } },
      include: { items: true },
    });
    const receivedByItem = new Map<string, number>();
    const returnedByItem = new Map<string, number>();
    for (const item of acceptedGrnItems)
      receivedByItem.set(
        item.purchaseOrderItemId,
        (receivedByItem.get(item.purchaseOrderItemId) || 0) + item.acceptedQuantity,
      );
    for (const ret of existingReturns)
      for (const item of ret.items)
        returnedByItem.set(
          item.purchaseOrderItemId,
          (returnedByItem.get(item.purchaseOrderItemId) || 0) + item.quantity,
        );

    const requestedByItem = new Map<string, number>();
    for (const item of dto.items) {
      const poItem = po.items.find((pi) => pi.id === item.purchaseOrderItemId);
      if (!poItem) {
        throw new BadRequestException(`Item ${item.purchaseOrderItemId} not found in PO`);
      }
      const requested = (requestedByItem.get(poItem.id) || 0) + Number(item.quantity);
      requestedByItem.set(poItem.id, requested);
      const availableToReturn =
        (receivedByItem.get(poItem.id) || 0) - (returnedByItem.get(poItem.id) || 0);
      if (requested > availableToReturn + 1e-8) {
        throw new BadRequestException(
          `Return quantity exceeds the accepted, unreturned quantity for ${poItem.product.name}`,
        );
      }
    }

    let returnNumber = dto.returnNumber;
    if (returnNumber) {
      const existingReturn = await this.prisma.purchaseReturn.findFirst({
        where: { businessId, returnNumber },
        select: { id: true },
      });
      if (existingReturn) {
        throw new ConflictException(`Return number ${returnNumber} already exists`);
      }
    }

    let totalReturnAmount = 0;
    const returnItems = [];

    for (const item of dto.items) {
      const poItem = po.items.find((pi) => pi.id === item.purchaseOrderItemId);
      const qty = Number(item.quantity);
      const netUnitPrice =
        poItem.quantity > 0
          ? poItem.unitPrice - poItem.discount / poItem.quantity
          : poItem.unitPrice;
      const itemReturnAmount = qty * Math.max(0, netUnitPrice);
      totalReturnAmount = roundMoney(totalReturnAmount + itemReturnAmount);

      returnItems.push({
        purchaseOrderItemId: item.purchaseOrderItemId,
        quantity: qty,
        reason: item.reason,
        notes: item.notes,
      });
    }

    // The supplier credits the purchase tax charged on the returned goods too (its share of the
    // PO tax, by net value), as a sales return removes its invoice's tax share. Shipping is not
    // credited back.
    if (po.subtotal > 0 && po.taxAmount > 0) {
      totalReturnAmount = roundMoney(
        totalReturnAmount + po.taxAmount * (totalReturnAmount / po.subtotal),
      );
    }

    let purchaseReturn;
    let createdNew = false;
    try {
      purchaseReturn = await this.prisma.$transaction(async (tx) => {
        // Reserve returnable accepted stock under the same PO lock so parallel
        // draft return requests cannot overbook the remaining return quantity.
        await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${po.id} FOR UPDATE`;
        if (idempotencyHash) {
          const replay = await tx.purchaseReturn.findFirst({
            where: { businessId, idempotencyKey: idempotencyHash },
          });
          if (replay) {
            if (replay.requestFingerprint !== fingerprint) {
              throw new ConflictException(
                'Idempotency key was already used for a different return',
              );
            }
            return replay;
          }
        }
        const [lockedAcceptedItems, lockedReturns] = await Promise.all([
          tx.gRNItem.findMany({ where: { grn: { purchaseOrderId: po.id, status: 'ACCEPTED' } } }),
          tx.purchaseReturn.findMany({
            where: { purchaseOrderId: po.id, status: { in: ['DRAFT', 'APPROVED'] } },
            include: { items: true },
          }),
        ]);
        const acceptedByItem = new Map<string, number>();
        const reservedByItem = new Map<string, number>();
        for (const row of lockedAcceptedItems)
          acceptedByItem.set(
            row.purchaseOrderItemId,
            (acceptedByItem.get(row.purchaseOrderItemId) || 0) + row.acceptedQuantity,
          );
        for (const ret of lockedReturns)
          for (const item of ret.items)
            reservedByItem.set(
              item.purchaseOrderItemId,
              (reservedByItem.get(item.purchaseOrderItemId) || 0) + item.quantity,
            );
        const requestedByItemLocked = new Map<string, number>();
        for (const item of returnItems) {
          const requested =
            (requestedByItemLocked.get(item.purchaseOrderItemId) || 0) + item.quantity;
          requestedByItemLocked.set(item.purchaseOrderItemId, requested);
          if (
            requested + (reservedByItem.get(item.purchaseOrderItemId) || 0) >
            (acceptedByItem.get(item.purchaseOrderItemId) || 0) + 1e-8
          ) {
            throw new BadRequestException('Return quantity exceeds accepted, unreturned quantity');
          }
        }
        if (!returnNumber) {
          await this._lockNumberSequence(tx, businessId, 'PurchaseReturn');
          returnNumber = await this._generateReturnNumber(businessId, tx);
        }
        const existingReturn = await tx.purchaseReturn.findFirst({
          where: { businessId, returnNumber },
          select: { id: true },
        });
        if (existingReturn) {
          throw new ConflictException(`Return number ${returnNumber} already exists`);
        }

        const created = await tx.purchaseReturn.create({
          data: {
            id: uuid(),
            businessId,
            returnNumber,
            idempotencyKey: idempotencyHash,
            requestFingerprint: fingerprint,
            purchaseOrderId: dto.purchaseOrderId,
            supplierId: po.supplierId,
            status: 'DRAFT',
            totalReturnAmount,
            notes: dto.notes,
            createdBy: userId,
          },
        });
        await tx.purchaseReturnItem.createMany({
          data: returnItems.map((item) => ({ id: uuid(), purchaseReturnId: created.id, ...item })),
        });
        await this._createAuditLog(tx, businessId, userId, 'PurchaseReturn', created.id, 'CREATE', {
          action: 'Purchase return created',
          returnNumber: created.returnNumber,
          totalReturnAmount,
        });
        createdNew = true;
        return created;
      });
    } catch (error) {
      // Keep a readable conflict response if another request wins the unique-key race.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        if (idempotencyHash) {
          const replay = await this.prisma.purchaseReturn.findFirst({
            where: { businessId, idempotencyKey: idempotencyHash },
          });
          if (replay) {
            if (replay.requestFingerprint !== fingerprint) {
              throw new ConflictException(
                'Idempotency key was already used for a different return',
              );
            }
            return this.getPurchaseReturnById(businessId, replay.id, userId);
          }
        }
        const duplicate = await this.prisma.purchaseReturn.findFirst({
          where: { businessId, returnNumber: returnNumber! },
          select: { id: true },
        });
        if (duplicate) {
          throw new ConflictException(`Return number ${returnNumber} already exists`);
        }
      }
      throw error;
    }

    if (createdNew) {
      this.logger.log(
        `[PURCHASES] Purchase return created: ${purchaseReturn.id} (${returnNumber})`,
      );
    }

    return this.getPurchaseReturnById(businessId, purchaseReturn.id, userId);
  }

  /**
   * GET PURCHASE RETURN BY ID
   */
  async getPurchaseReturnById(
    businessId: string,
    returnId: string,
    userId: string,
  ): Promise<PurchaseReturnResponseDto> {
    const accessibleIds = await accessibleLocationIds(this.prisma, businessId, userId);
    const purchaseReturn = await this.prisma.purchaseReturn.findFirst({
      where: {
        id: returnId,
        businessId,
        ...(accessibleIds && {
          purchaseOrder: { locationId: { in: accessibleIds } },
        }),
      },
      include: {
        purchaseOrder: true,
        supplier: true,
        items: {
          include: {
            purchaseOrderItem: {
              include: {
                product: true,
              },
            },
          },
        },
      },
    });

    if (!purchaseReturn) {
      throw new NotFoundException('Purchase return not found');
    }

    return {
      id: purchaseReturn.id,
      businessId: purchaseReturn.businessId,
      returnNumber: purchaseReturn.returnNumber,
      purchaseOrderId: purchaseReturn.purchaseOrderId,
      poNumber: purchaseReturn.purchaseOrder?.poNumber || '',
      supplierId: purchaseReturn.supplierId,
      supplierName: purchaseReturn.supplier.name,
      status: purchaseReturn.status,
      items: purchaseReturn.items.map((item) => ({
        id: item.id,
        purchaseReturnId: item.purchaseReturnId,
        purchaseOrderItemId: item.purchaseOrderItemId,
        productId: item.purchaseOrderItem.productId,
        productName: item.purchaseOrderItem.product?.name || '',
        productSku: item.purchaseOrderItem.product?.sku || '',
        quantity: item.quantity,
        reason: item.reason,
        notes: item.notes,
      })),
      totalReturnAmount: purchaseReturn.totalReturnAmount,
      approvedBy: purchaseReturn.approvedBy,
      approvedAt: purchaseReturn.approvedAt,
      notes: purchaseReturn.notes,
      createdAt: purchaseReturn.createdAt,
      updatedAt: purchaseReturn.updatedAt,
    };
  }

  /**
   * GET ALL PURCHASE RETURNS
   */
  async getAllPurchaseReturns(
    businessId: string,
    userId: string,
    poId?: string,
  ): Promise<PurchaseReturnResponseDto[]> {
    const locationIds = await accessibleLocationIds(this.prisma, businessId, userId);
    const returns = await this.prisma.purchaseReturn.findMany({
      where: {
        businessId,
        ...(locationIds && { purchaseOrder: { locationId: { in: locationIds } } }),
        ...(poId && { purchaseOrderId: poId }),
      },
      orderBy: { createdAt: 'desc' },
    });

    return Promise.all(
      returns.map((ret) => this.getPurchaseReturnById(businessId, ret.id, userId)),
    );
  }

  /**
   * APPROVE PURCHASE RETURN
   */
  async approvePurchaseReturn(
    businessId: string,
    returnId: string,
    userId: string,
  ): Promise<PurchaseReturnResponseDto> {
    this.logger.log(`[PURCHASES] Approving purchase return: ${returnId}`);

    await this.prisma.$transaction(async (tx) => {
      const ret = await tx.purchaseReturn.findFirst({
        where: { id: returnId, businessId },
        include: {
          purchaseOrder: true,
          items: {
            include: {
              purchaseOrderItem: {
                include: { product: { select: { buyingPrice: true, name: true } } },
              },
            },
          },
        },
      });
      if (!ret) throw new NotFoundException('Purchase return not found');
      await assertLocationAccess(tx, businessId, userId, ret.purchaseOrder.locationId);
      if (ret.status !== 'DRAFT')
        throw new BadRequestException('Only DRAFT returns can be approved');
      await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${ret.purchaseOrderId} AND "businessId" = ${businessId} FOR UPDATE`;
      await assertAccountingPeriodOpen(tx, businessId, new Date());

      const claimed = await tx.purchaseReturn.updateMany({
        where: { id: returnId, businessId, status: 'DRAFT' },
        data: { status: 'APPROVED', approvedBy: userId, approvedAt: new Date() },
      });
      if (claimed.count !== 1)
        throw new BadRequestException('Purchase return has already been processed');

      for (const item of ret.items) {
        await tx.$queryRaw`SELECT "id" FROM "StockBalance" WHERE "productId" = ${item.purchaseOrderItem.productId} AND "locationId" = ${ret.purchaseOrder.locationId} FOR UPDATE`;
        const stock = await tx.stockBalance.findUnique({
          where: {
            productId_locationId: {
              productId: item.purchaseOrderItem.productId,
              locationId: ret.purchaseOrder.locationId,
            },
          },
          select: { quantity: true },
        });
        if (!stock || stock.quantity < item.quantity) {
          throw new BadRequestException(
            `Insufficient stock to approve return for ${item.purchaseOrderItem.product.name}`,
          );
        }
        const unitCost = await this.inventory.outgoingUnitCost(
          tx,
          businessId,
          item.purchaseOrderItem.productId,
          ret.purchaseOrder.locationId,
          item.quantity,
          stock.quantity,
          item.purchaseOrderItem.product.buyingPrice,
        );
        const result = await tx.stockBalance.updateMany({
          where: {
            productId: item.purchaseOrderItem.productId,
            locationId: ret.purchaseOrder.locationId,
            quantity: { gte: item.quantity },
          },
          data: { quantity: { decrement: item.quantity }, lastMovementAt: new Date() },
        });
        if (result.count !== 1) {
          throw new BadRequestException(
            `Insufficient stock to approve return for ${item.purchaseOrderItem.product.name}`,
          );
        }
        await tx.inventoryMovement.create({
          data: {
            id: uuid(),
            businessId,
            productId: item.purchaseOrderItem.productId,
            locationId: ret.purchaseOrder.locationId,
            type: 'PURCHASE_RETURN',
            quantity: -item.quantity,
            referenceId: ret.id,
            referenceType: 'PurchaseReturn',
            notes: `Returned to ${ret.supplierId} (Return: ${ret.returnNumber})`,
            unitCost,
            createdBy: userId,
          },
        });
      }
      await this._createAuditLog(
        tx,
        businessId,
        userId,
        'PurchaseReturn',
        returnId,
        'APPROVE',
        { action: 'Purchase return approved', status: 'APPROVED' },
        { status: ret.status },
      );
      return ret;
    });

    this.logger.log(`[PURCHASES] Purchase return approved: ${returnId}`);

    return this.getPurchaseReturnById(businessId, returnId, userId);
  }

  /**
   * REJECT PURCHASE RETURN
   */
  async rejectPurchaseReturn(
    businessId: string,
    returnId: string,
    userId: string,
    reason: string,
  ): Promise<PurchaseReturnResponseDto> {
    this.logger.log(`[PURCHASES] Rejecting purchase return: ${returnId}`);
    const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
    if (!trimmedReason) throw new BadRequestException('A rejection reason is required');
    if (trimmedReason.length > 500)
      throw new BadRequestException('Rejection reason must be 500 characters or fewer');

    const purchaseReturn = await this.prisma.purchaseReturn.findFirst({
      where: { id: returnId, businessId },
      include: { purchaseOrder: { select: { locationId: true } } },
    });

    if (!purchaseReturn) {
      throw new NotFoundException('Purchase return not found');
    }

    await assertLocationAccess(
      this.prisma,
      businessId,
      userId,
      purchaseReturn.purchaseOrder.locationId,
    );

    if (purchaseReturn.status !== 'DRAFT') {
      throw new BadRequestException('Only DRAFT returns can be rejected');
    }

    await this.prisma.$transaction(async (tx) => {
      const rejected = await tx.purchaseReturn.updateMany({
        where: { id: returnId, businessId, status: 'DRAFT' },
        data: {
          status: 'REJECTED',
          notes: `${purchaseReturn.notes || ''}\n[REJECTED: ${trimmedReason}]`,
        },
      });
      if (rejected.count !== 1)
        throw new BadRequestException('Purchase return has already been processed');
      await this._createAuditLog(
        tx,
        businessId,
        userId,
        'PurchaseReturn',
        returnId,
        'REJECT',
        { action: 'Purchase return rejected', status: 'REJECTED', reason: trimmedReason },
        { status: purchaseReturn.status },
      );
    });

    this.logger.log(`[PURCHASES] Purchase return rejected: ${returnId}`);

    return this.getPurchaseReturnById(businessId, returnId, userId);
  }

  // ============================================================
  // PRIVATE HELPERS
  // ============================================================

  private async _refreshPurchaseOrderReceivingStatus(
    tx: Prisma.TransactionClient,
    purchaseOrderId: string,
  ): Promise<void> {
    // Serialize receiving status refreshes too: two GRNs may be accepted at
    // once, and the last writer must calculate status from the latest commits.
    await tx.$queryRaw`SELECT "id" FROM "PurchaseOrder" WHERE "id" = ${purchaseOrderId} FOR UPDATE`;
    const po = await tx.purchaseOrder.findUnique({
      where: { id: purchaseOrderId },
      include: { items: true },
    });
    if (!po || po.status === 'CANCELLED') return;

    const acceptedItems = await tx.gRNItem.findMany({
      where: { grn: { purchaseOrderId, status: 'ACCEPTED' } },
    });
    const acceptedByPoItem = new Map<string, number>();
    for (const item of acceptedItems) {
      acceptedByPoItem.set(
        item.purchaseOrderItemId,
        (acceptedByPoItem.get(item.purchaseOrderItemId) || 0) + item.acceptedQuantity,
      );
    }
    const totalAccepted = Array.from(acceptedByPoItem.values()).reduce(
      (sum, quantity) => sum + quantity,
      0,
    );
    const fullyReceived = po.items.every(
      (item) => (acceptedByPoItem.get(item.id) || 0) >= item.quantity - 1e-8,
    );
    const status = fullyReceived
      ? 'FULLY_RECEIVED'
      : totalAccepted > 0
        ? 'PARTIALLY_RECEIVED'
        : 'ORDERED';
    await tx.purchaseOrder.update({ where: { id: purchaseOrderId }, data: { status } });
  }

  private async _lockNumberSequence(
    tx: Prisma.TransactionClient,
    businessId: string,
    resource: string,
  ): Promise<void> {
    const key = `${resource}:${businessId}`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0)) IS NULL AS acquired`;
  }

  /** True when the user holds the business's system Owner role. */
  private async _isBusinessOwner(businessId: string, userId: string): Promise<boolean> {
    const owner = await this.prisma.userRole.findFirst({
      where: { userId, role: { businessId, name: 'Owner', isSystem: true } },
      select: { userId: true },
    });
    return !!owner;
  }

  private async _businessYearMonth(
    tx: Prisma.TransactionClient,
    businessId: string,
  ): Promise<string> {
    const business = await tx.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    return businessYearMonth(new Date(), business?.timezone || 'Africa/Dar_es_Salaam');
  }

  private async _generatePONumber(
    businessId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    const month = await this._businessYearMonth(tx, businessId);
    const settings = await tx.businessSettings.findUnique({
      where: { businessId },
      select: { poPrefix: true },
    });
    const prefix = `${normalizeDocumentPrefix(settings?.poPrefix, 'PO')}-${month}-`;
    const numbers = await tx.purchaseOrder.findMany({
      where: { businessId, poNumber: { startsWith: prefix } },
      select: { poNumber: true },
    });
    const next =
      numbers.reduce(
        (maximum, row) => Math.max(maximum, Number(row.poNumber.slice(prefix.length)) || 0),
        0,
      ) + 1;
    return `${prefix}${String(next).padStart(5, '0')}`;
  }

  private async _matchesPurchaseOrderRequest(
    businessId: string,
    dto: CreatePurchaseOrderDto,
    prior: {
      requestFingerprint: string | null;
      items: PurchaseOrderItemFingerprint[];
    },
    requestFingerprint: string | undefined,
    legacyRequestFingerprint: string | undefined,
  ): Promise<boolean> {
    if (requestFingerprint && prior.requestFingerprint === requestFingerprint) return true;
    if (!legacyRequestFingerprint || prior.requestFingerprint !== legacyRequestFingerprint) {
      return false;
    }

    const productIds = [...new Set(dto.items.map((item) => item.productId))];
    const products = await this.prisma.product.findMany({
      where: { businessId, id: { in: productIds } },
      include: {
        units: {
          include: {
            unit: { select: { isActive: true, businessId: true } },
          },
        },
      },
    });
    const productMap = new Map(products.map((product) => [product.id, product]));
    const expectedItems: PurchaseOrderItemFingerprint[] = [];

    for (const item of dto.items) {
      const product = productMap.get(item.productId);
      if (!product) return false;
      const selectedUnit = item.unitId
        ? product.units.find(
            (unit) =>
              unit.unitId === item.unitId &&
              unit.unit.isActive &&
              (!unit.unit.businessId || unit.unit.businessId === businessId),
          )
        : product.units.find((unit) => unit.isDefault);
      if (!selectedUnit) return false;

      const factor = Number(selectedUnit.conversionFactor);
      const quantity = Number(item.quantity) * factor;
      const unitPrice = Number(item.unitPrice) / factor;
      const discount = Number(item.discount || 0);
      const lineTotal = roundMoney(Number(item.quantity) * Number(item.unitPrice) - discount);
      if (
        ![factor, quantity, unitPrice, discount, lineTotal].every(Number.isFinite) ||
        factor <= 0
      ) {
        return false;
      }
      expectedItems.push({ productId: item.productId, quantity, unitPrice, discount, lineTotal });
    }

    const sortItems = (items: PurchaseOrderItemFingerprint[]) =>
      [...items].sort(
        (left, right) =>
          left.productId.localeCompare(right.productId) ||
          left.quantity - right.quantity ||
          left.unitPrice - right.unitPrice ||
          left.discount - right.discount ||
          left.lineTotal - right.lineTotal,
      );
    const storedItems = sortItems(prior.items);
    const requestedItems = sortItems(expectedItems);
    return (
      storedItems.length === requestedItems.length &&
      storedItems.every(
        (item, index) =>
          item.productId === requestedItems[index].productId &&
          item.quantity === requestedItems[index].quantity &&
          item.unitPrice === requestedItems[index].unitPrice &&
          item.discount === requestedItems[index].discount &&
          item.lineTotal === requestedItems[index].lineTotal,
      )
    );
  }

  private _createPurchaseOrderFingerprint(
    dto: CreatePurchaseOrderDto,
    includeUnitId = true,
  ): string {
    const canonicalRequest = {
      supplierId: dto.supplierId,
      locationId: dto.locationId,
      poNumber: dto.poNumber || null,
      orderDate: dto.orderDate?.toISOString() ?? null,
      expectedDeliveryDate: dto.expectedDeliveryDate?.toISOString() ?? null,
      items: dto.items.map((item) => ({
        productId: item.productId,
        ...(includeUnitId ? { unitId: item.unitId ?? null } : {}),
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
        discount: Number(item.discount || 0),
        notes: item.notes ?? null,
      })),
      shippingCost: Number(dto.shippingCost || 0),
      taxAmount: dto.taxAmount === undefined ? null : Number(dto.taxAmount),
      taxPercentage: dto.taxPercentage === undefined ? null : Number(dto.taxPercentage),
      taxRecoverable: dto.taxRecoverable ?? true,
      notes: dto.notes ?? null,
      referenceNumber: dto.referenceNumber ?? null,
    };
    return createHash('sha256').update(JSON.stringify(canonicalRequest)).digest('hex');
  }

  private async _generateGRNNumber(
    businessId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    const month = await this._businessYearMonth(tx, businessId);
    const settings = await tx.businessSettings.findUnique({
      where: { businessId },
      select: { grnPrefix: true },
    });
    const prefix = `${normalizeDocumentPrefix(settings?.grnPrefix, 'GRN')}-${month}-`;
    const numbers = await tx.goodsReceivedNote.findMany({
      where: { businessId, grnNumber: { startsWith: prefix } },
      select: { grnNumber: true },
    });
    const next =
      numbers.reduce(
        (maximum, row) => Math.max(maximum, Number(row.grnNumber.slice(prefix.length)) || 0),
        0,
      ) + 1;
    return `${prefix}${String(next).padStart(5, '0')}`;
  }

  private async _generateReturnNumber(
    businessId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    const month = await this._businessYearMonth(tx, businessId);
    const prefix = `RET-${month}-`;
    const numbers = await tx.purchaseReturn.findMany({
      where: { businessId, returnNumber: { startsWith: prefix } },
      select: { returnNumber: true },
    });
    const next =
      numbers.reduce(
        (maximum, row) => Math.max(maximum, Number(row.returnNumber.slice(prefix.length)) || 0),
        0,
      ) + 1;
    return `${prefix}${String(next).padStart(5, '0')}`;
  }

  /**
   * Written inside the same transaction as the change it records, so a change is never saved
   * without its audit row (and a failed audit rolls the change back) instead of being lost
   * silently after the fact.
   */
  private async _createAuditLog(
    client: Prisma.TransactionClient,
    businessId: string,
    userId: string,
    entityType: string,
    entityId: string,
    action: string,
    data: unknown,
    before: unknown = {},
  ) {
    await client.auditLog.create({
      data: {
        id: uuid(),
        businessId,
        userId,
        entityType,
        entityId,
        action,
        beforeData: JSON.stringify(before ?? {}),
        afterData: JSON.stringify(data),
        ipAddress: 'unknown',
      },
    });
  }
}
