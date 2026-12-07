import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { accessibleLocationIds, assertLocationAccess } from '../common/utils/location-access.util';
import { businessDayBounds, isRealCalendarDay } from '../common/utils/accounting-period.util';
import { NotificationsService } from '../notifications/notifications.service';
import {
  CreatePhysicalCountDto,
  CreateStockAdjustmentDto,
  CreateStockTransferDto,
  InventoryListQueryDto,
  StockBalanceQueryDto,
  ReorderPointQueryDto,
  UpdateReorderPointDto,
  InventoryMovementReportDto,
  LowStockReportDto,
  StockAgeingReportDto,
  StockValuationReportDto,
  ExpiryReportDto,
} from './dto';

type Tx = Prisma.TransactionClient;
type MovementLayer = {
  productId: string;
  locationId: string;
  productName: string;
  sku: string;
  locationName: string;
  quantity: number;
  unitCost: number;
  batchNumber: string | null;
  expiryDate: Date | null;
  receivedAt: Date;
  untracked?: boolean;
};
export type ExpiryBatchAllocation = {
  quantity: number;
  batchNumber: string;
  expiryDate: Date;
};
const EPSILON = 1e-8;
const round = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;
const startOfUtcDay = (date: Date) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
const startOfBusinessDay = (date: Date, timezone: string) => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((item) => item.type === type)?.value);
    const year = part('year');
    const month = part('month');
    const day = part('day');
    if (!year || !month || !day) return startOfUtcDay(date);
    return new Date(Date.UTC(year, month - 1, day));
  } catch {
    return startOfUtcDay(date);
  }
};

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async getStockBalances(businessId: string, userId: string, filter: StockBalanceQueryDto) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    if (userId && filter.locationId)
      await assertLocationAccess(this.prisma, businessId, userId, filter.locationId);
    const { page, limit, skip } = this.pagination(filter);
    const search = filter.search?.trim();
    const where: Prisma.StockBalanceWhereInput = {
      product: {
        businessId,
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { sku: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      location: {
        businessId,
        ...(accessibleIds ? { id: { in: accessibleIds } } : {}),
        ...(filter.locationId ? { id: filter.locationId } : {}),
      },
    };
    const [data, total] = await Promise.all([
      this.prisma.stockBalance.findMany({
        where,
        skip,
        take: limit,
        include: {
          product: {
            select: {
              id: true,
              name: true,
              sku: true,
              minimumStock: true,
              reorderLevel: true,
              buyingPrice: true,
            },
          },
          location: { select: { id: true, name: true, code: true } },
        },
        orderBy: [{ product: { name: 'asc' } }, { location: { name: 'asc' } }],
      }),
      this.prisma.stockBalance.count({ where }),
    ]);
    return { data, total, page, limit };
  }

  /** Inventory-only picklists avoid requiring the separate Products permission. */
  async getInventoryOptions(businessId: string, userId: string) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    const [products, locations] = await Promise.all([
      this.prisma.product.findMany({
        where: { businessId, status: 'ACTIVE' },
        select: {
          id: true,
          name: true,
          sku: true,
          minimumStock: true,
          reorderLevel: true,
          buyingPrice: true,
          defaultUnit: { select: { name: true, symbol: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.location.findMany({
        where: {
          businessId,
          isActive: true,
          ...(accessibleIds ? { id: { in: accessibleIds } } : {}),
        },
        select: { id: true, name: true, code: true, type: true, isActive: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    return { products, locations };
  }

  async getReorderPoints(businessId: string, userId: string, filter: ReorderPointQueryDto) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    const { page, limit, skip } = this.pagination(filter);
    const search = filter.search?.trim();
    const where: Prisma.ProductWhereInput = {
      businessId,
      status: 'ACTIVE',
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { sku: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [products, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        skip,
        take: limit,
        select: {
          id: true,
          name: true,
          sku: true,
          minimumStock: true,
          reorderLevel: true,
          buyingPrice: true,
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.product.count({ where }),
    ]);
    const balances = products.length
      ? await this.prisma.stockBalance.groupBy({
          by: ['productId'],
          where: {
            productId: { in: products.map((product) => product.id) },
            location: { businessId, ...(accessibleIds ? { id: { in: accessibleIds } } : {}) },
          },
          _sum: { quantity: true },
        })
      : [];
    const quantityByProduct = new Map(
      balances.map((balance) => [balance.productId, balance._sum.quantity ?? 0]),
    );
    return {
      data: products.map((product) => ({
        ...product,
        currentStock: quantityByProduct.get(product.id) ?? 0,
      })),
      total,
      page,
      limit,
    };
  }

  async updateReorderPoint(
    businessId: string,
    userId: string,
    productId: string,
    dto: UpdateReorderPointDto,
  ) {
    if (dto.minimumStock === undefined && dto.reorderLevel === undefined)
      throw new BadRequestException('Provide minimumStock or reorderLevel');
    return this.serializableTransaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, businessId, status: 'ACTIVE' },
      });
      if (!product) throw new NotFoundException('Active product not found');
      const minimumStock = dto.minimumStock ?? product.minimumStock;
      const reorderLevel = dto.reorderLevel ?? product.reorderLevel;
      if (minimumStock > reorderLevel)
        throw new BadRequestException('Minimum stock cannot exceed reorder level');
      if (minimumStock === product.minimumStock && reorderLevel === product.reorderLevel)
        return {
          id: product.id,
          name: product.name,
          sku: product.sku,
          minimumStock: product.minimumStock,
          reorderLevel: product.reorderLevel,
          buyingPrice: product.buyingPrice,
        };
      const updated = await tx.product.update({
        where: { id: product.id },
        data: { minimumStock, reorderLevel },
        select: {
          id: true,
          name: true,
          sku: true,
          minimumStock: true,
          reorderLevel: true,
          buyingPrice: true,
        },
      });
      await this.audit(
        tx,
        businessId,
        userId,
        'UPDATE_REORDER_POINTS',
        'Product',
        product.id,
        { minimumStock: product.minimumStock, reorderLevel: product.reorderLevel },
        { minimumStock: updated.minimumStock, reorderLevel: updated.reorderLevel },
      );
      return updated;
    });
  }

  async listStockAdjustments(businessId: string, userId: string, filter: InventoryListQueryDto) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    const { page, limit, skip } = this.pagination(filter);
    const search = filter.search?.trim();
    const where: Prisma.StockAdjustmentWhereInput = {
      businessId,
      ...(accessibleIds
        ? {
            items: {
              some: { locationId: { in: accessibleIds } },
              every: { locationId: { in: accessibleIds } },
            },
          }
        : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.locationId
        ? { AND: [{ items: { some: { locationId: filter.locationId } } }] }
        : {}),
      ...(search
        ? {
            OR: [
              { adjustmentNumber: { contains: search, mode: 'insensitive' } },
              { notes: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.stockAdjustment.findMany({
        where,
        skip,
        take: limit,
        include: {
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true } },
              location: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.stockAdjustment.count({ where }),
    ]);
    return { data, total, page, limit };
  }

  async listStockTransfers(businessId: string, userId: string, filter: InventoryListQueryDto) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    if (userId && filter.locationId)
      await assertLocationAccess(this.prisma, businessId, userId, filter.locationId);
    const { page, limit, skip } = this.pagination(filter);
    const search = filter.search?.trim();
    const where: Prisma.StockTransferWhereInput = {
      businessId,
      ...(filter.status ? { status: filter.status } : {}),
      AND: [
        ...(accessibleIds
          ? [{ fromLocationId: { in: accessibleIds } }, { toLocationId: { in: accessibleIds } }]
          : []),
        ...(filter.locationId
          ? [
              {
                OR: [{ fromLocationId: filter.locationId }, { toLocationId: filter.locationId }],
              } satisfies Prisma.StockTransferWhereInput,
            ]
          : []),
        ...(search
          ? [
              {
                OR: [
                  { transferNumber: { contains: search, mode: 'insensitive' as const } },
                  { notes: { contains: search, mode: 'insensitive' as const } },
                ],
              } satisfies Prisma.StockTransferWhereInput,
            ]
          : []),
      ],
    };
    const [data, total] = await Promise.all([
      this.prisma.stockTransfer.findMany({
        where,
        skip,
        take: limit,
        include: {
          fromLocation: { select: { id: true, name: true, code: true } },
          toLocation: { select: { id: true, name: true, code: true } },
          items: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.stockTransfer.count({ where }),
    ]);
    return { data, total, page, limit };
  }

  async listPhysicalCounts(businessId: string, userId: string, filter: InventoryListQueryDto) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    const { page, limit, skip } = this.pagination(filter);
    const search = filter.search?.trim();
    const where: Prisma.PhysicalCountWhereInput = {
      businessId,
      ...(accessibleIds ? { locationId: { in: accessibleIds } } : {}),
      ...(filter.locationId ? { AND: [{ locationId: filter.locationId }] } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(search
        ? {
            OR: [
              { countNumber: { contains: search, mode: 'insensitive' } },
              { notes: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.physicalCount.findMany({
        where,
        skip,
        take: limit,
        include: {
          location: { select: { id: true, name: true, code: true } },
          items: { include: { product: { select: { id: true, name: true, sku: true } } } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.physicalCount.count({ where }),
    ]);
    return { data, total, page, limit };
  }

  private async serializableTransaction<T>(callback: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(callback, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      const prismaError = error as Prisma.PrismaClientKnownRequestError;
      const isSerializationFailure =
        prismaError?.code === 'P2034' ||
        (prismaError?.code === 'P2010' &&
          (prismaError.meta as { code?: string } | undefined)?.code === '40001');
      if (isSerializationFailure) {
        throw new ConflictException('Inventory changed concurrently; refresh and retry');
      }
      throw error;
    }
  }

  private async resolveInventoryExpiry(
    tx: Tx,
    businessId: string,
    productId: string,
    locationId: string,
    rawBatchNumber: string | undefined,
    rawExpiryDate: string | undefined,
    requiresExpiry: boolean,
    addingStock: boolean,
  ): Promise<Date | null> {
    const batchNumber = rawBatchNumber?.trim() || null;
    const suppliedExpiry = rawExpiryDate
      ? new Date(`${rawExpiryDate.slice(0, 10)}T00:00:00.000Z`)
      : null;
    if (rawExpiryDate && (!suppliedExpiry || !Number.isFinite(suppliedExpiry.getTime()))) {
      throw new BadRequestException('Enter a valid batch expiry date');
    }
    if (requiresExpiry && !batchNumber) {
      throw new BadRequestException('Batch number is required for this product');
    }
    if (!batchNumber) return suppliedExpiry;
    const existing = await tx.inventoryMovement.findFirst({
      where: {
        businessId,
        productId,
        locationId,
        batchNumber,
        expiryDate: { not: null },
        quantity: { gt: 0 },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { expiryDate: true },
    });
    if (
      existing?.expiryDate &&
      suppliedExpiry &&
      existing.expiryDate.getTime() !== suppliedExpiry.getTime()
    ) {
      throw new BadRequestException('Expiry date does not match the selected batch');
    }
    const expiryDate = existing?.expiryDate ?? suppliedExpiry;
    if (requiresExpiry && addingStock && !existing?.expiryDate && !suppliedExpiry) {
      throw new BadRequestException('Expiry date is required for a new batch');
    }
    if (!addingStock && requiresExpiry && !existing?.expiryDate) {
      throw new BadRequestException('Choose an existing tracked batch when removing stock');
    }
    if (requiresExpiry && !expiryDate) {
      throw new BadRequestException('The selected batch has no tracked expiry date');
    }
    return expiryDate;
  }

  private assertExpiryAfterToday(expiryDate: Date, timezone: string) {
    if (startOfUtcDay(expiryDate).getTime() <= startOfBusinessDay(new Date(), timezone).getTime()) {
      throw new BadRequestException('Expiry date must be after today to add stock');
    }
  }

  private async currentBatchQuantity(
    tx: Tx,
    businessId: string,
    productId: string,
    locationId: string,
    batchNumber: string,
  ) {
    const [movements, balance] = await Promise.all([
      tx.inventoryMovement.findMany({
        where: { businessId, productId, locationId },
        include: {
          product: { select: { id: true, name: true, sku: true, buyingPrice: true } },
          location: { select: { id: true, name: true } },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      tx.stockBalance.findUnique({
        where: { productId_locationId: { productId, locationId } },
        include: { product: true, location: true },
      }),
    ]);
    if (!balance) return 0;
    const net = movements.reduce((sum, movement) => sum + movement.quantity, 0);
    const openingQuantity = round(balance.quantity - net);
    const openingLayers: MovementLayer[] =
      openingQuantity > EPSILON
        ? [
            {
              productId,
              locationId,
              productName: balance.product.name,
              sku: balance.product.sku,
              locationName: balance.location.name,
              quantity: openingQuantity,
              unitCost: balance.product.buyingPrice,
              batchNumber: null,
              expiryDate: null,
              receivedAt: balance.product.createdAt,
              untracked: true,
            },
          ]
        : [];
    return round(
      this.replayLayers(movements, 'FIFO', openingLayers)
        .filter((layer) => layer.batchNumber === batchNumber)
        .reduce((sum, layer) => sum + layer.quantity, 0),
    );
  }

  async createStockAdjustment(businessId: string, userId: string, dto: CreateStockAdjustmentDto) {
    const allowed = await accessibleLocationIds(this.prisma, businessId, userId);
    if (allowed && dto.items.some((item) => !allowed.includes(item.locationId)))
      throw new ForbiddenException(
        'You do not have access to one or more locations in this adjustment',
      );
    this.assertUniqueLines(
      dto.items,
      (i) => `${i.productId}:${i.locationId}:${i.batchNumber || ''}`,
    );
    const now = new Date();
    return this.prisma.$transaction(
      async (tx) => {
        const adjustmentNumber = await this.nextNumber(tx, businessId, 'ADJ', now);
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: { timezone: true },
        });
        const timezone = business?.timezone || 'UTC';
        const data = [];
        for (const line of dto.items) {
          this.assertFinite(line.quantity, 'quantity');
          if (line.quantity === 0)
            throw new BadRequestException('Adjustment quantity must not be zero');
          const [product, location] = await Promise.all([
            tx.product.findFirst({ where: { id: line.productId, businessId, status: 'ACTIVE' } }),
            tx.location.findFirst({ where: { id: line.locationId, businessId, isActive: true } }),
          ]);
          if (!product) throw new NotFoundException(`Active product ${line.productId} not found`);
          if (!location)
            throw new NotFoundException(`Active location ${line.locationId} not found`);
          const expiryDate = await this.resolveInventoryExpiry(
            tx,
            businessId,
            product.id,
            location.id,
            line.batchNumber,
            line.expiryDate,
            product.requiresExpiry,
            line.quantity > 0,
          );
          if (line.quantity > 0 && expiryDate) this.assertExpiryAfterToday(expiryDate, timezone);
          const stock = await tx.stockBalance.findUnique({
            where: { productId_locationId: { productId: product.id, locationId: location.id } },
          });
          const currentQty = round(stock?.quantity || 0);
          data.push({
            productId: product.id,
            locationId: location.id,
            currentQty,
            adjustedQty: round(currentQty + line.quantity),
            difference: round(line.quantity),
            reason: line.reason,
            batchNumber: line.batchNumber,
            expiryDate,
            notes: line.notes,
          });
        }
        const adjustment = await tx.stockAdjustment.create({
          data: {
            businessId,
            adjustmentNumber,
            adjustmentDate: now,
            reason: dto.items.map((i) => i.reason).join(', '),
            status: 'PENDING',
            notes: dto.notes,
            createdBy: userId,
            items: { create: data },
          },
          include: { items: { include: { product: true, location: true } } },
        });
        await this.audit(
          tx,
          businessId,
          userId,
          'CREATE',
          'StockAdjustment',
          adjustment.id,
          null,
          adjustment,
        );
        return adjustment;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async getStockAdjustmentById(businessId: string, id: string, userId?: string) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    const result = await this.prisma.stockAdjustment.findFirst({
      where: {
        id,
        businessId,
        ...(accessibleIds
          ? {
              items: {
                some: { locationId: { in: accessibleIds } },
                every: { locationId: { in: accessibleIds } },
              },
            }
          : {}),
      },
      include: { items: { include: { product: true, location: true } } },
    });
    if (!result) throw new NotFoundException('Stock adjustment not found');
    return result;
  }

  async deleteDraftStockAdjustment(businessId: string, id: string, userId: string) {
    await this.getStockAdjustmentById(businessId, id, userId);
    return this.serializableTransaction(async (tx) => {
      const existing = await tx.stockAdjustment.findFirst({
        where: { id, businessId },
        include: { items: { include: { product: true, location: true } } },
      });
      if (!existing) throw new NotFoundException('Stock adjustment not found');
      if (existing.status !== 'DRAFT')
        throw new ConflictException('Only DRAFT adjustments can be deleted');

      const movement = await tx.inventoryMovement.findFirst({
        where: { businessId, referenceId: id, referenceType: 'StockAdjustment' },
        select: { id: true },
      });
      if (movement)
        throw new ConflictException('Cannot delete a draft adjustment with stock movements');

      const deleted = await tx.stockAdjustment.deleteMany({
        where: { id, businessId, status: 'DRAFT' },
      });
      if (deleted.count !== 1) throw new ConflictException('Adjustment has already been processed');

      await this.audit(tx, businessId, userId, 'DELETE', 'StockAdjustment', id, existing, {
        id,
        status: 'DELETED',
      });
      return { id, deleted: true };
    });
  }

  async approveStockAdjustment(businessId: string, id: string, userId: string) {
    await this.getStockAdjustmentById(businessId, id, userId);
    const result = await this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.stockAdjustment.findFirst({
          where: { id, businessId },
          include: { items: { include: { product: true } } },
        });
        if (!existing) throw new NotFoundException('Stock adjustment not found');
        if (existing.status !== 'PENDING' && existing.status !== 'DRAFT') {
          throw new ConflictException(`Cannot approve adjustment in ${existing.status} status`);
        }
        if (existing.createdBy === userId)
          throw new ForbiddenException('You cannot approve a stock adjustment you created');
        const approvedAt = new Date();
        const claimed = await tx.stockAdjustment.updateMany({
          where: { id, businessId, status: existing.status },
          data: { status: 'APPROVED', approvedBy: userId, approvedAt },
        });
        if (claimed.count !== 1) {
          throw new ConflictException('Stock adjustment has already been processed');
        }
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: { allowNegativeStock: true, timezone: true },
        });
        for (const item of [...existing.items].sort((a, b) =>
          `${a.productId}:${a.locationId}`.localeCompare(`${b.productId}:${b.locationId}`),
        )) {
          if (!item.locationId)
            throw new ConflictException(
              'This legacy adjustment has no location; create a new adjustment with a location',
            );
          if (item.difference > EPSILON && item.product.requiresExpiry) {
            if (!item.expiryDate) {
              throw new BadRequestException('Expiry date is required for a new batch');
            }
            this.assertExpiryAfterToday(item.expiryDate, business?.timezone || 'UTC');
          }
          const balance = await this.lockBalance(tx, businessId, item.productId, item.locationId);
          const next = round(balance.quantity + item.difference);
          if (!business?.allowNegativeStock && next < -EPSILON) {
            throw new BadRequestException(
              `Adjustment would make ${item.product.name} stock negative`,
            );
          }
          if (item.difference < -EPSILON && item.batchNumber) {
            const lotQuantity = await this.currentBatchQuantity(
              tx,
              businessId,
              item.productId,
              item.locationId,
              item.batchNumber,
            );
            if (lotQuantity + EPSILON < -item.difference) {
              throw new ConflictException(`Batch ${item.batchNumber} no longer has enough stock`);
            }
          }
          await tx.stockBalance.update({
            where: {
              productId_locationId: { productId: item.productId, locationId: item.locationId },
            },
            data: { quantity: next, lastMovementAt: new Date() },
          });
          await tx.inventoryMovement.create({
            data: {
              businessId,
              productId: item.productId,
              locationId: item.locationId,
              type: 'ADJUSTMENT',
              quantity: item.difference,
              referenceId: existing.id,
              referenceType: 'StockAdjustment',
              notes: item.notes || item.reason,
              unitCost: item.product.buyingPrice,
              batchNumber: item.batchNumber,
              expiryDate: item.expiryDate,
              createdBy: userId,
            },
          });
        }
        const updated = await tx.stockAdjustment.findFirst({
          where: { id, businessId },
          include: { items: { include: { product: true, location: true } } },
        });
        if (!updated) throw new NotFoundException('Stock adjustment not found');
        await this.audit(
          tx,
          businessId,
          userId,
          'APPROVE',
          'StockAdjustment',
          id,
          existing,
          updated,
        );
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    await Promise.all(
      result.items
        .filter((item) => item.locationId && item.difference < -EPSILON)
        .map((item) =>
          this.notifications.checkStockLevel(businessId, item.productId, item.locationId!),
        ),
    );
    return result;
  }

  async rejectStockAdjustment(businessId: string, id: string, userId: string, reason: string) {
    await this.getStockAdjustmentById(businessId, id, userId);
    if (!reason?.trim()) throw new BadRequestException('A rejection reason is required');
    return this.prisma.$transaction(
      async (tx) => {
        const existing = await tx.stockAdjustment.findFirst({ where: { id, businessId } });
        if (!existing) throw new NotFoundException('Stock adjustment not found');
        if (!['PENDING', 'DRAFT'].includes(existing.status))
          throw new ConflictException('Only pending adjustments can be rejected');
        const rejectedAt = new Date();
        const claimed = await tx.stockAdjustment.updateMany({
          where: { id, businessId, status: existing.status },
          data: {
            status: 'REJECTED',
            rejectedBy: userId,
            rejectedAt,
            rejectionReason: reason.trim(),
          },
        });
        if (claimed.count !== 1)
          throw new ConflictException('Stock adjustment has already been processed');
        const updated = await tx.stockAdjustment.findFirst({
          where: { id, businessId },
          include: { items: { include: { product: true, location: true } } },
        });
        if (!updated) throw new NotFoundException('Stock adjustment not found');
        await this.audit(
          tx,
          businessId,
          userId,
          'REJECT',
          'StockAdjustment',
          id,
          existing,
          updated,
        );
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async createStockTransfer(businessId: string, userId: string, dto: CreateStockTransferDto) {
    await assertLocationAccess(this.prisma, businessId, userId, dto.fromLocationId);
    await assertLocationAccess(this.prisma, businessId, userId, dto.toLocationId);
    if (dto.fromLocationId === dto.toLocationId)
      throw new BadRequestException('Source and destination locations must differ');
    this.assertUniqueLines(dto.items, (i) => i.productId);
    return this.prisma.$transaction(async (tx) => {
      const [from, to] = await Promise.all([
        tx.location.findFirst({ where: { id: dto.fromLocationId, businessId, isActive: true } }),
        tx.location.findFirst({ where: { id: dto.toLocationId, businessId, isActive: true } }),
      ]);
      if (!from || !to)
        throw new NotFoundException(
          'Active source or destination location not found in this business',
        );
      const now = new Date();
      const transferNumber = await this.nextNumber(tx, businessId, 'TRF', now);
      const items = [];
      for (const line of dto.items) {
        this.assertFinite(line.quantity, 'quantity');
        if (line.quantity <= 0)
          throw new BadRequestException('Transfer quantities must be greater than zero');
        const product = await tx.product.findFirst({
          where: { id: line.productId, businessId, status: 'ACTIVE' },
          include: { defaultUnit: { select: { name: true } } },
        });
        if (!product) throw new NotFoundException(`Active product ${line.productId} not found`);
        const batchNumber = line.batchNumber?.trim() || null;
        const sourceBatch = batchNumber
          ? await tx.inventoryMovement.findFirst({
              where: {
                businessId,
                productId: product.id,
                locationId: from.id,
                batchNumber,
                expiryDate: { not: null },
              },
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              select: { expiryDate: true },
            })
          : null;
        const baseUnit = product.defaultUnit?.name || 'UNIT';
        if (
          line.unit?.trim() &&
          line.unit.trim().toLocaleLowerCase() !== baseUnit.toLocaleLowerCase()
        ) {
          throw new BadRequestException(
            `Inventory transfers use the product base unit (${baseUnit}); convert alternate units before transferring`,
          );
        }
        items.push({
          productId: product.id,
          quantity: line.quantity,
          unit: baseUnit,
          batchNumber,
          expiryDate: sourceBatch?.expiryDate ?? null,
          notes: line.notes,
        });
      }
      const transfer = await tx.stockTransfer.create({
        data: {
          businessId,
          fromLocationId: from.id,
          toLocationId: to.id,
          transferNumber,
          transferDate: now,
          status: 'DRAFT',
          reason: dto.reason,
          notes: dto.notes,
          createdBy: userId,
          items: { create: items },
        },
        include: { fromLocation: true, toLocation: true, items: { include: { product: true } } },
      });
      await this.audit(
        tx,
        businessId,
        userId,
        'CREATE',
        'StockTransfer',
        transfer.id,
        null,
        transfer,
      );
      return transfer;
    });
  }

  async getStockTransferById(businessId: string, id: string, userId?: string) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    const result = await this.prisma.stockTransfer.findFirst({
      where: {
        id,
        businessId,
        ...(accessibleIds
          ? { fromLocationId: { in: accessibleIds }, toLocationId: { in: accessibleIds } }
          : {}),
      },
      include: { fromLocation: true, toLocation: true, items: { include: { product: true } } },
    });
    if (!result) throw new NotFoundException('Stock transfer not found');
    return result;
  }

  async cancelDraftStockTransfer(businessId: string, id: string, userId: string) {
    await this.getStockTransferById(businessId, id, userId);
    return this.serializableTransaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id, businessId },
        include: { fromLocation: true, toLocation: true, items: { include: { product: true } } },
      });
      if (!transfer) throw new NotFoundException('Stock transfer not found');
      if (transfer.status !== 'DRAFT')
        throw new ConflictException('Only DRAFT transfers can be cancelled');

      const movement = await tx.inventoryMovement.findFirst({
        where: { businessId, referenceId: id, referenceType: 'StockTransfer' },
        select: { id: true },
      });
      if (movement)
        throw new ConflictException('Cannot cancel a draft transfer with stock movements');

      const claimed = await tx.stockTransfer.updateMany({
        where: { id, businessId, status: 'DRAFT' },
        data: { status: 'CANCELLED' },
      });
      if (claimed.count !== 1) throw new ConflictException('Transfer has already been processed');

      const updated = await tx.stockTransfer.findFirst({
        where: { id, businessId },
        include: { fromLocation: true, toLocation: true, items: { include: { product: true } } },
      });
      if (!updated) throw new NotFoundException('Stock transfer not found');
      await this.audit(tx, businessId, userId, 'CANCEL', 'StockTransfer', id, transfer, updated);
      return updated;
    });
  }

  async sendStockTransfer(businessId: string, id: string, userId: string) {
    await this.getStockTransferById(businessId, id, userId);
    const result = await this.serializableTransaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id, businessId },
        include: { items: { include: { product: true } }, fromLocation: true, toLocation: true },
      });
      if (!transfer) throw new NotFoundException('Stock transfer not found');
      if (transfer.status !== 'DRAFT')
        throw new ConflictException('Only DRAFT transfers can be sent');
      const balances = new Map<string, number>();
      const sorted = [...transfer.items].sort((a, b) => a.productId.localeCompare(b.productId));
      for (const item of sorted) {
        const balance = await this.lockBalance(
          tx,
          businessId,
          item.productId,
          transfer.fromLocationId,
        );
        if (balance.quantity + EPSILON < item.quantity)
          throw new BadRequestException(`Insufficient stock for ${item.product.name}`);
        balances.set(item.id, balance.quantity);
      }
      const now = new Date();
      for (const item of sorted) {
        await tx.stockBalance.update({
          where: {
            productId_locationId: {
              productId: item.productId,
              locationId: transfer.fromLocationId,
            },
          },
          data: { quantity: { decrement: item.quantity }, lastMovementAt: now },
        });
        const unitCost = await this.currentUnitCost(
          tx,
          businessId,
          item.productId,
          transfer.fromLocationId,
          item.product.buyingPrice,
        );
        await tx.stockTransferItem.update({ where: { id: item.id }, data: { unitCost } });
        await tx.inventoryMovement.create({
          data: {
            businessId,
            productId: item.productId,
            locationId: transfer.fromLocationId,
            type: 'TRANSFER',
            quantity: -item.quantity,
            referenceId: id,
            referenceType: 'StockTransfer',
            notes: `Sent to ${transfer.toLocation.name} (${transfer.transferNumber})`,
            unitCost,
            batchNumber: item.batchNumber,
            expiryDate: item.expiryDate,
            createdBy: userId,
          },
        });
      }
      const updated = await tx.stockTransfer.update({
        where: { id },
        data: { status: 'SENT', sentBy: userId, sentDate: now },
        include: { fromLocation: true, toLocation: true, items: { include: { product: true } } },
      });
      await this.audit(tx, businessId, userId, 'SEND', 'StockTransfer', id, transfer, updated);
      return updated;
    });
    await Promise.all(
      result.items.map((item) =>
        this.notifications.checkStockLevel(businessId, item.productId, result.fromLocationId),
      ),
    );
    return result;
  }

  async receiveStockTransfer(
    businessId: string,
    id: string,
    userId: string,
    receivedQuantities?: Record<string, number>,
  ) {
    await this.getStockTransferById(businessId, id, userId);
    return this.serializableTransaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id, businessId },
        include: { items: { include: { product: true } }, fromLocation: true, toLocation: true },
      });
      if (!transfer) throw new NotFoundException('Stock transfer not found');
      if (!['SENT', 'PARTIAL'].includes(transfer.status))
        throw new ConflictException('Only SENT or PARTIAL transfers can be received');
      if (receivedQuantities && typeof receivedQuantities !== 'object')
        throw new BadRequestException(
          'receivedQuantities must be an object keyed by transfer item ID',
        );
      const ids = new Set(transfer.items.map((i) => i.id));
      for (const [itemId, qty] of Object.entries(receivedQuantities || {})) {
        if (!ids.has(itemId)) throw new BadRequestException(`Unknown transfer item ${itemId}`);
        this.assertFinite(qty, 'received quantity');
        if (qty < 0) throw new BadRequestException('Received quantities cannot be negative');
      }
      const incoming = transfer.items.map((item) => {
        const remaining = round(item.quantity - item.receivedQuantity);
        const quantity = receivedQuantities ? (receivedQuantities[item.id] ?? 0) : remaining;
        if (quantity > remaining + EPSILON)
          throw new BadRequestException(
            `Received quantity exceeds remaining quantity for ${item.product.name}`,
          );
        return { item, quantity };
      });
      if (!incoming.some((x) => x.quantity > EPSILON))
        throw new BadRequestException('At least one positive received quantity is required');
      const positive = incoming
        .filter((x) => x.quantity > EPSILON)
        .sort((a, b) => a.item.productId.localeCompare(b.item.productId));
      for (const x of positive)
        await this.lockBalance(tx, businessId, x.item.productId, transfer.toLocationId);
      const now = new Date();
      for (const { item, quantity } of positive) {
        await tx.stockBalance.update({
          where: {
            productId_locationId: {
              productId: item.productId,
              locationId: transfer.toLocationId,
            },
          },
          data: { quantity: { increment: quantity }, lastMovementAt: now },
        });
        await tx.stockTransferItem.update({
          where: { id: item.id },
          data: { receivedQuantity: { increment: quantity } },
        });
        await tx.inventoryMovement.create({
          data: {
            businessId,
            productId: item.productId,
            locationId: transfer.toLocationId,
            type: 'TRANSFER',
            quantity,
            referenceId: id,
            referenceType: 'StockTransfer',
            notes: `Received from ${transfer.fromLocation.name} (${transfer.transferNumber})`,
            unitCost: item.unitCost ?? item.product.buyingPrice,
            batchNumber: item.batchNumber,
            expiryDate: item.expiryDate,
            createdBy: userId,
          },
        });
      }
      const latestItems = await tx.stockTransferItem.findMany({ where: { transferId: id } });
      const complete = latestItems.every((i) => i.receivedQuantity + EPSILON >= i.quantity);
      const updated = await tx.stockTransfer.update({
        where: { id },
        data: {
          status: complete ? 'COMPLETED' : 'PARTIAL',
          receivedBy: userId,
          receivedDate: now,
        },
        include: { fromLocation: true, toLocation: true, items: { include: { product: true } } },
      });
      await this.audit(tx, businessId, userId, 'RECEIVE', 'StockTransfer', id, transfer, updated);
      return updated;
    });
  }

  /**
   * Close a SENT/PARTIAL transfer whose remaining stock will not arrive. The undelivered quantity
   * is either put back at the source (with a ledger movement) or recorded as lost in transit, so
   * stock never silently disappears.
   */
  async closeStockTransfer(
    businessId: string,
    id: string,
    userId: string,
    dto: { resolution: 'RETURNED_TO_SOURCE' | 'LOST_IN_TRANSIT'; reason: string },
  ) {
    const found = await this.getStockTransferById(businessId, id, userId);
    // Returning stock changes the source location, so the user must have access to it.
    await assertLocationAccess(this.prisma, businessId, userId, found.fromLocationId);
    const reason = dto.reason?.trim();
    if (!reason) throw new BadRequestException('A reason is required');
    return this.serializableTransaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id, businessId },
        include: { items: { include: { product: true } }, fromLocation: true, toLocation: true },
      });
      if (!transfer) throw new NotFoundException('Stock transfer not found');
      if (!['SENT', 'PARTIAL'].includes(transfer.status))
        throw new ConflictException('Only SENT or PARTIAL transfers can be closed');
      const outstanding = transfer.items
        .map((item) => ({ item, quantity: round(item.quantity - item.receivedQuantity) }))
        .filter((line) => line.quantity > EPSILON)
        .sort((a, b) => a.item.productId.localeCompare(b.item.productId));
      if (!outstanding.length)
        throw new ConflictException('Nothing is left to deliver on this transfer');
      const now = new Date();
      for (const { item, quantity } of outstanding) {
        if (dto.resolution === 'RETURNED_TO_SOURCE') {
          await this.lockBalance(tx, businessId, item.productId, transfer.fromLocationId);
          await tx.stockBalance.update({
            where: {
              productId_locationId: {
                productId: item.productId,
                locationId: transfer.fromLocationId,
              },
            },
            data: { quantity: { increment: quantity }, lastMovementAt: now },
          });
          await tx.inventoryMovement.create({
            data: {
              businessId,
              productId: item.productId,
              locationId: transfer.fromLocationId,
              type: 'TRANSFER',
              quantity,
              referenceId: id,
              referenceType: 'StockTransfer',
              notes: `Returned undelivered from ${transfer.transferNumber}: ${reason}`,
              unitCost: item.unitCost ?? item.product.buyingPrice,
              batchNumber: item.batchNumber,
              expiryDate: item.expiryDate,
              createdBy: userId,
            },
          });
          await tx.stockTransferItem.update({
            where: { id: item.id },
            data: { returnedQuantity: quantity },
          });
        } else {
          // The stock already left the source when sent; record how much never arrived.
          await tx.stockTransferItem.update({
            where: { id: item.id },
            data: { lostQuantity: quantity },
          });
        }
      }
      const updated = await tx.stockTransfer.update({
        where: { id },
        data: {
          status: 'CLOSED',
          closedBy: userId,
          closedAt: now,
          closeReason: reason,
          closeResolution: dto.resolution,
        },
        include: { fromLocation: true, toLocation: true, items: { include: { product: true } } },
      });
      await this.audit(tx, businessId, userId, 'CLOSE', 'StockTransfer', id, transfer, updated);
      return updated;
    });
  }

  async createPhysicalCount(businessId: string, userId: string, dto: CreatePhysicalCountDto) {
    await assertLocationAccess(this.prisma, businessId, userId, dto.locationId);
    this.assertUniqueLines(dto.items, (i) => `${i.productId}:${i.batchNumber?.trim() || ''}`);
    return this.prisma.$transaction(async (tx) => {
      const location = await tx.location.findFirst({
        where: { id: dto.locationId, businessId, isActive: true },
      });
      if (!location) throw new NotFoundException('Active location not found');
      const now = new Date();
      const countNumber = await this.nextNumber(tx, businessId, 'CNT', now);
      const items = [];
      let varianceCount = 0;
      let totalVarianceAmount = 0;
      for (const line of dto.items) {
        this.assertFinite(line.countedQuantity, 'countedQuantity');
        if (line.countedQuantity < 0)
          throw new BadRequestException('Counted quantity cannot be negative');
        const product = await tx.product.findFirst({
          where: { id: line.productId, businessId, status: 'ACTIVE' },
        });
        if (!product) throw new NotFoundException(`Active product ${line.productId} not found`);
        const stock = await tx.stockBalance.findUnique({
          where: { productId_locationId: { productId: line.productId, locationId: location.id } },
        });
        const batchNumber = line.batchNumber?.trim() || null;
        if (product.requiresExpiry && !batchNumber) {
          throw new BadRequestException(`Choose a batch number when counting ${product.name}`);
        }
        const systemQuantity = batchNumber
          ? await this.currentBatchQuantity(tx, businessId, product.id, location.id, batchNumber)
          : round(stock?.quantity || 0);
        const variance = round(line.countedQuantity - systemQuantity);
        const expiryDate = batchNumber
          ? await this.resolveInventoryExpiry(
              tx,
              businessId,
              product.id,
              location.id,
              batchNumber,
              line.expiryDate,
              product.requiresExpiry,
              variance > 0,
            )
          : null;
        if (Math.abs(variance) > EPSILON) {
          varianceCount += 1;
          totalVarianceAmount += Math.abs(variance) * (product.buyingPrice || 0);
        }
        items.push({
          productId: product.id,
          systemQuantity,
          countedQuantity: line.countedQuantity,
          variance,
          batchNumber,
          expiryDate,
          notes: line.notes,
        });
      }
      const count = await tx.physicalCount.create({
        data: {
          businessId,
          locationId: location.id,
          countNumber,
          status: 'DRAFT',
          createdBy: userId,
          notes: dto.notes,
          varianceCount,
          totalVarianceAmount: round(totalVarianceAmount),
          items: { create: items },
        },
        include: { location: true, items: { include: { product: true } } },
      });
      await this.audit(tx, businessId, userId, 'CREATE', 'PhysicalCount', count.id, null, count);
      return count;
    });
  }

  async getPhysicalCountById(businessId: string, id: string, userId?: string) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    const result = await this.prisma.physicalCount.findFirst({
      where: { id, businessId, ...(accessibleIds ? { locationId: { in: accessibleIds } } : {}) },
      include: { location: true, items: { include: { product: true } } },
    });
    if (!result) throw new NotFoundException('Physical count not found');
    return result;
  }

  async cancelDraftPhysicalCount(businessId: string, id: string, userId: string) {
    await this.getPhysicalCountById(businessId, id, userId);
    return this.serializableTransaction(async (tx) => {
      const count = await tx.physicalCount.findFirst({
        where: { id, businessId },
        include: { location: true, items: { include: { product: true } } },
      });
      if (!count) throw new NotFoundException('Physical count not found');
      if (count.status !== 'DRAFT')
        throw new ConflictException('Only DRAFT physical counts can be cancelled');

      const movement = await tx.inventoryMovement.findFirst({
        where: { businessId, referenceId: id, referenceType: 'PhysicalCount' },
        select: { id: true },
      });
      if (movement)
        throw new ConflictException('Cannot cancel a draft physical count with stock movements');

      const claimed = await tx.physicalCount.updateMany({
        where: { id, businessId, status: 'DRAFT' },
        data: { status: 'CANCELLED' },
      });
      if (claimed.count !== 1)
        throw new ConflictException('Physical count has already been processed');

      const updated = await tx.physicalCount.findFirst({
        where: { id, businessId },
        include: { location: true, items: { include: { product: true } } },
      });
      if (!updated) throw new NotFoundException('Physical count not found');
      await this.audit(tx, businessId, userId, 'CANCEL', 'PhysicalCount', id, count, updated);
      return updated;
    });
  }

  async completePhysicalCount(businessId: string, id: string, userId: string) {
    await this.getPhysicalCountById(businessId, id, userId);
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.physicalCount.findFirst({
        where: { id, businessId },
        include: { items: true },
      });
      if (!count) throw new NotFoundException('Physical count not found');
      if (count.status !== 'DRAFT')
        throw new ConflictException('Only DRAFT physical counts can be completed');
      const varianceCount = count.items.filter((i) => Math.abs(i.variance) > EPSILON).length;
      const products = await tx.product.findMany({
        where: { id: { in: count.items.map((i) => i.productId) } },
        select: { id: true, buyingPrice: true },
      });
      const cost = new Map(products.map((p) => [p.id, p.buyingPrice]));
      const totalVarianceAmount = round(
        count.items.reduce(
          (sum, i) => sum + Math.abs(i.variance) * (cost.get(i.productId) || 0),
          0,
        ),
      );
      const updated = await tx.physicalCount.update({
        where: { id },
        data: {
          status: 'COMPLETED',
          varianceCount,
          totalVarianceAmount,
          completedDate: new Date(),
          completedBy: userId,
        },
        include: { location: true, items: { include: { product: true } } },
      });
      await this.audit(tx, businessId, userId, 'COMPLETE', 'PhysicalCount', id, count, updated);
      return updated;
    });
  }

  async postPhysicalCount(businessId: string, id: string, userId: string) {
    await this.getPhysicalCountById(businessId, id, userId);
    const result = await this.prisma.$transaction(
      async (tx) => {
        const count = await tx.physicalCount.findFirst({
          where: { id, businessId },
          include: { items: { include: { product: true } } },
        });
        if (!count) throw new NotFoundException('Physical count not found');
        if (count.status !== 'COMPLETED')
          throw new ConflictException('Only COMPLETED physical counts can be posted');
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: { allowNegativeStock: true },
        });
        const items = [...count.items].sort((a, b) => a.productId.localeCompare(b.productId));
        for (const item of items) {
          const balance = await this.lockBalance(tx, businessId, item.productId, count.locationId);
          const currentQuantity = item.batchNumber
            ? await this.currentBatchQuantity(
                tx,
                businessId,
                item.productId,
                count.locationId,
                item.batchNumber,
              )
            : balance.quantity;
          if (Math.abs(currentQuantity - item.systemQuantity) > EPSILON) {
            throw new ConflictException(
              `Stock for ${item.product.name} changed since the count snapshot; create a fresh count`,
            );
          }
          const quantity = round(item.countedQuantity - currentQuantity);
          if (!business?.allowNegativeStock && item.countedQuantity < -EPSILON)
            throw new BadRequestException('Count cannot post negative stock');
          if (Math.abs(quantity) <= EPSILON) continue;
          if (quantity < -EPSILON && item.batchNumber) {
            const lotQuantity = await this.currentBatchQuantity(
              tx,
              businessId,
              item.productId,
              count.locationId,
              item.batchNumber,
            );
            if (lotQuantity + EPSILON < -quantity) {
              throw new ConflictException(`Batch ${item.batchNumber} no longer has enough stock`);
            }
          }
          await tx.stockBalance.update({
            where: {
              productId_locationId: { productId: item.productId, locationId: count.locationId },
            },
            data: { quantity: round(balance.quantity + quantity), lastMovementAt: new Date() },
          });
          await tx.inventoryMovement.create({
            data: {
              businessId,
              productId: item.productId,
              locationId: count.locationId,
              type: 'ADJUSTMENT',
              quantity,
              referenceId: id,
              referenceType: 'PhysicalCount',
              notes: item.notes || `Physical count ${count.countNumber}`,
              unitCost: item.product.buyingPrice,
              batchNumber: item.batchNumber,
              expiryDate: item.expiryDate,
              createdBy: userId,
            },
          });
        }
        const updated = await tx.physicalCount.update({
          where: { id },
          data: { status: 'POSTED', postedDate: new Date(), postedBy: userId },
          include: { location: true, items: { include: { product: true } } },
        });
        await this.audit(tx, businessId, userId, 'POST', 'PhysicalCount', id, count, updated);
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    await Promise.all(
      result.items
        .filter((item) => item.variance < -EPSILON)
        .map((item) =>
          this.notifications.checkStockLevel(businessId, item.productId, result.locationId),
        ),
    );
    return result;
  }

  async getStockValuationReport(
    businessId: string,
    userId: string,
    filter: StockValuationReportDto,
  ) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    if (filter.locationId)
      await assertLocationAccess(this.prisma, businessId, userId, filter.locationId);
    const { page, limit, skip } = this.pagination(filter);
    const products = await this.prisma.product.findMany({
      where: { businessId, ...(filter.productId ? { id: filter.productId } : {}) },
      include: {
        stocks: {
          where: {
            location: { businessId, ...(accessibleIds ? { id: { in: accessibleIds } } : {}) },
            ...(filter.locationId ? { locationId: filter.locationId } : {}),
          },
          include: { location: true },
        },
      },
      orderBy: { name: 'asc' },
    });
    const method =
      filter.valuationMethod ||
      (
        await this.prisma.business.findUnique({
          where: { id: businessId },
          select: { costingMethod: true },
        })
      )?.costingMethod ||
      'WEIGHTED_AVERAGE';
    if (!['FIFO', 'LIFO', 'WEIGHTED_AVERAGE'].includes(method))
      throw new BadRequestException('Unsupported valuation method');
    const movements = await this.prisma.inventoryMovement.findMany({
      where: {
        businessId,
        product: { businessId },
        location: { businessId, ...(accessibleIds ? { id: { in: accessibleIds } } : {}) },
        ...(filter.productId ? { productId: filter.productId } : {}),
        ...(filter.locationId ? { locationId: filter.locationId } : {}),
      },
      include: {
        product: { select: { id: true, name: true, sku: true, buyingPrice: true } },
        location: { select: { id: true, name: true } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const netMovementByKey = new Map<string, number>();
    for (const movement of movements) {
      const key = `${movement.productId}:${movement.locationId}`;
      netMovementByKey.set(key, (netMovementByKey.get(key) || 0) + movement.quantity);
    }
    const openingLayers = products.flatMap((product) =>
      product.stocks.flatMap((stock) => {
        const key = `${product.id}:${stock.locationId}`;
        const openingQuantity = round(stock.quantity - (netMovementByKey.get(key) || 0));
        if (openingQuantity <= EPSILON) return [];
        return [
          {
            productId: product.id,
            locationId: stock.locationId,
            productName: product.name,
            sku: product.sku,
            locationName: stock.location.name,
            quantity: openingQuantity,
            unitCost: product.buyingPrice,
            batchNumber: null,
            expiryDate: null,
            receivedAt: product.createdAt,
            untracked: true,
          },
        ];
      }),
    );
    const layers = this.replayLayers(movements, method, openingLayers);
    const valueByKey = new Map<string, { qty: number; value: number; lots: MovementLayer[] }>();
    for (const layer of layers) {
      const key = `${layer.productId}:${layer.locationId}`;
      const entry = valueByKey.get(key) || { qty: 0, value: 0, lots: [] };
      entry.qty += layer.quantity;
      entry.value += layer.quantity * layer.unitCost;
      entry.lots.push(layer);
      valueByKey.set(key, entry);
    }
    const result = products.flatMap((product) =>
      product.stocks.map((stock) => {
        const val = valueByKey.get(`${product.id}:${stock.locationId}`);
        const quantity = round(stock.quantity);
        const totalValue = round(
          (val?.value || 0) + (quantity - (val?.qty || 0)) * product.buyingPrice,
        );
        return {
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          locationId: stock.locationId,
          locationName: stock.location.name,
          quantity,
          averageUnitCost: quantity ? round(totalValue / quantity) : 0,
          totalValue,
          costingMethod: method,
        };
      }),
    );
    const total = result.length;
    const data = result.slice(skip, skip + limit);
    return {
      data,
      total,
      page,
      limit,
      totalValue: round(result.reduce((s, r) => s + r.totalValue, 0)),
      costingMethod: method,
    };
  }

  async getLowStockReport(businessId: string, userId: string, filter: LowStockReportDto) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    if (filter.locationId)
      await assertLocationAccess(this.prisma, businessId, userId, filter.locationId);
    const { page, limit, skip } = this.pagination(filter);
    const [products, locations, settings] = await Promise.all([
      this.prisma.product.findMany({
        where: {
          businessId,
          status: 'ACTIVE',
          ...(filter.productId ? { id: filter.productId } : {}),
        },
        include: {
          stocks: {
            where:
              accessibleIds || filter.locationId
                ? {
                    locationId: {
                      ...(accessibleIds ? { in: accessibleIds } : {}),
                      ...(filter.locationId ? { equals: filter.locationId } : {}),
                    },
                  }
                : undefined,
          },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.location.findMany({
        where: {
          businessId,
          isActive: true,
          ...(accessibleIds ? { id: { in: accessibleIds } } : {}),
          ...(filter.locationId ? { id: filter.locationId } : {}),
        },
        select: { id: true, name: true },
      }),
      this.prisma.businessSettings.findUnique({
        where: { businessId },
        select: { lowStockThreshold: true },
      }),
    ]);
    const globalThreshold = settings?.lowStockThreshold ?? 0;
    const usageSince = new Date(Date.now() - 30 * 86400000);
    const usage = await this.prisma.inventoryMovement.groupBy({
      by: ['productId', 'locationId'],
      where: {
        businessId,
        type: 'SALE',
        product: { businessId },
        location: { businessId },
        createdAt: { gte: usageSince },
        ...(filter.productId ? { productId: filter.productId } : {}),
        ...(accessibleIds ? { locationId: { in: accessibleIds } } : {}),
        ...(filter.locationId ? { locationId: filter.locationId } : {}),
      },
      _sum: { quantity: true },
    });
    const usageMap = new Map(
      usage.map((u) => [`${u.productId}:${u.locationId}`, Math.max(0, -(u._sum.quantity || 0))]),
    );
    const locationNames = new Map(locations.map((location) => [location.id, location.name]));
    // A location "carries" a product once it has stock or any stock movement there. Creating a
    // product opens a zero balance at every location, so a balance alone does not mean the
    // location stocks it. Same rule as the low-stock notification scan, so the dashboard count,
    // this report and the alerts agree.
    const movedPairs = new Set(
      (
        await this.prisma.inventoryMovement.groupBy({
          by: ['productId', 'locationId'],
          where: {
            businessId,
            ...(filter.productId ? { productId: filter.productId } : {}),
            ...(accessibleIds ? { locationId: { in: accessibleIds } } : {}),
            ...(filter.locationId ? { locationId: filter.locationId } : {}),
          },
        })
      ).map(({ productId, locationId }) => `${productId}:${locationId}`),
    );
    const rows = products.flatMap((p) =>
      p.stocks
        .filter(
          (stock) =>
            locationNames.has(stock.locationId) &&
            (stock.quantity !== 0 || movedPairs.has(`${p.id}:${stock.locationId}`)),
        )
        .map((stock) => {
          const location = { id: stock.locationId, name: locationNames.get(stock.locationId)! };
          const qty = round(stock.quantity || 0);
          const minimumStock = Math.max(p.minimumStock, globalThreshold);
          const reorderLevel = Math.max(p.reorderLevel, globalThreshold);
          const belowMinimum = qty < minimumStock;
          const reorder = qty <= reorderLevel;
          const include =
            filter.type === 'BELOW_MINIMUM'
              ? belowMinimum
              : filter.type === 'REORDER'
                ? reorder
                : qty <= Math.max(minimumStock, reorderLevel);
          const dailyUse = (usageMap.get(`${p.id}:${location.id}`) || 0) / 30;
          return include
            ? {
                productId: p.id,
                sku: p.sku,
                productName: p.name,
                locationId: location.id,
                locationName: location.name,
                quantity: qty,
                minimumStock,
                reorderLevel,
                belowMinimum,
                atOrBelowReorderLevel: reorder,
                daysToStockout: dailyUse > 0 ? round(qty / dailyUse) : null,
              }
            : null;
        })
        .filter(Boolean),
    );
    const total = rows.length;
    const productCount = new Set(rows.map((row) => row!.productId)).size;
    const locationCount = new Set(rows.map((row) => row!.locationId)).size;
    return {
      data: rows.slice(skip, skip + limit),
      total,
      productCount,
      locationCount,
      page,
      limit,
    };
  }

  async getStockExpiryReport(businessId: string, userId: string, filter: ExpiryReportDto) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    if (filter.locationId)
      await assertLocationAccess(this.prisma, businessId, userId, filter.locationId);
    const { page, limit, skip } = this.pagination(filter);
    const requestedAsOf = filter.asOfDate ? new Date(filter.asOfDate) : new Date();
    if (!Number.isFinite(requestedAsOf.getTime()))
      throw new BadRequestException('Invalid as-of date');
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    const timezone = business?.timezone || 'UTC';
    const asOfIsCalendarDate =
      typeof filter.asOfDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(filter.asOfDate);
    const asOf = asOfIsCalendarDate
      ? startOfUtcDay(requestedAsOf)
      : startOfBusinessDay(requestedAsOf, timezone);
    const cutoffDays =
      filter.status === 'EXPIRING_7_DAYS'
        ? 7
        : filter.status === 'EXPIRING_30_DAYS'
          ? 30
          : filter.status === 'EXPIRING_90_DAYS'
            ? 90
            : undefined;
    const locationRows = await this.prisma.location.findMany({
      where: {
        businessId,
        isActive: true,
        ...(accessibleIds ? { id: { in: accessibleIds } } : {}),
        ...(filter.locationId ? { id: filter.locationId } : {}),
      },
      select: { id: true },
    });
    const reportLocationIds = locationRows.map((location) => location.id);
    const layers = await this.getCurrentLayers(
      businessId,
      filter.productId,
      undefined,
      reportLocationIds,
    );
    const untracked = await this.getUntrackedQuantity(
      businessId,
      layers,
      filter.productId,
      reportLocationIds,
      true,
    );
    const groupedLayers = new Map<string, MovementLayer>();
    for (const layer of layers) {
      if (layer.untracked || layer.quantity <= EPSILON || !layer.expiryDate) continue;
      const key = JSON.stringify([
        layer.productId,
        layer.locationId,
        layer.batchNumber || '',
        startOfUtcDay(layer.expiryDate).toISOString(),
      ]);
      const existing = groupedLayers.get(key);
      if (!existing) {
        groupedLayers.set(key, { ...layer, quantity: round(layer.quantity) });
        continue;
      }
      const combinedQuantity = existing.quantity + layer.quantity;
      existing.unitCost =
        combinedQuantity > EPSILON
          ? (existing.quantity * existing.unitCost + layer.quantity * layer.unitCost) /
            combinedQuantity
          : 0;
      existing.quantity = round(combinedQuantity);
    }
    const rows = [...groupedLayers.values()]
      .map((x) => {
        const expiry = x.expiryDate!;
        const daysUntilExpiry = (startOfUtcDay(expiry).getTime() - asOf.getTime()) / 86400000;
        return {
          ...x,
          quantity: round(x.quantity),
          expiryDate: expiry,
          daysUntilExpiry,
          status: daysUntilExpiry < 0 ? 'EXPIRED' : 'EXPIRING',
        };
      })
      .filter((x) => {
        if (!filter.status || filter.status === 'ALL') return true;
        if (filter.status === 'EXPIRED') return x.daysUntilExpiry < 0;
        return x.daysUntilExpiry >= 0 && x.daysUntilExpiry <= (cutoffDays ?? 30);
      })
      .sort((a, b) => a.expiryDate.getTime() - b.expiryDate.getTime());
    return {
      data: rows.slice(skip, skip + limit),
      total: rows.length,
      page,
      limit,
      asOfDate: asOf,
      untrackedExpiryQuantity: untracked.quantity,
      untrackedExpiryQuantityByUnit: untracked.quantityByUnit,
      untrackedExpiryBalances: untracked.balances,
    };
  }

  async getStockAgeingReport(businessId: string, userId: string, filter: StockAgeingReportDto) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    if (filter.locationId)
      await assertLocationAccess(this.prisma, businessId, userId, filter.locationId);
    const { page, limit, skip } = this.pagination(filter);
    const requestedAsOf = filter.asOfDate ? new Date(filter.asOfDate) : new Date();
    if (!Number.isFinite(requestedAsOf.getTime()))
      throw new BadRequestException('Invalid as-of date');
    const asOf = startOfUtcDay(requestedAsOf);
    const locationRows = await this.prisma.location.findMany({
      where: {
        businessId,
        isActive: true,
        ...(accessibleIds ? { id: { in: accessibleIds } } : {}),
        ...(filter.locationId ? { id: filter.locationId } : {}),
      },
      select: { id: true },
    });
    const reportLocationIds = locationRows.map((location) => location.id);
    const layers = await this.getCurrentLayers(
      businessId,
      filter.productId,
      undefined,
      reportLocationIds,
    );
    const untracked = await this.getUntrackedQuantity(
      businessId,
      layers,
      filter.productId,
      reportLocationIds,
      false,
    );
    const rows = layers
      .filter((x) => !x.untracked && x.quantity > EPSILON)
      .map((x) => {
        const ageDays = Math.max(
          0,
          (asOf.getTime() - startOfUtcDay(x.receivedAt).getTime()) / 86400000,
        );
        const bucket =
          ageDays <= 30
            ? '0-30'
            : ageDays <= 60
              ? '31-60'
              : ageDays <= 90
                ? '61-90'
                : ageDays <= 180
                  ? '91-180'
                  : '180+';
        return {
          ...x,
          quantity: round(x.quantity),
          ageDays,
          bucket,
          value: round(x.quantity * x.unitCost),
        };
      })
      .sort((a, b) => b.ageDays - a.ageDays);
    return {
      data: rows.slice(skip, skip + limit),
      total: rows.length,
      page,
      limit,
      asOfDate: asOf,
      totalValue: round(rows.reduce((s, x) => s + x.value, 0)),
      untrackedStockQuantity: untracked.quantity,
      untrackedStockQuantityByUnit: untracked.quantityByUnit,
      untrackedBalances: untracked.balances,
    };
  }

  async getInventoryMovementReport(
    businessId: string,
    userId: string,
    filter: InventoryMovementReportDto,
  ) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    if (filter.locationId)
      await assertLocationAccess(this.prisma, businessId, userId, filter.locationId);
    const { page, limit, skip } = this.pagination(filter);
    const sortBy = filter.sortBy || 'createdAt';
    const sortOrder = filter.sortOrder || 'desc';
    // Date filters are business calendar days (EAT), like every other report.
    const timeZone =
      (
        await this.prisma.business.findUnique({
          where: { id: businessId },
          select: { timezone: true },
        })
      )?.timezone || 'UTC';
    const day = (value: string) => {
      if (!isRealCalendarDay(value)) throw new BadRequestException('Invalid date filter');
      return businessDayBounds(value, timeZone);
    };
    const where: Prisma.InventoryMovementWhereInput = {
      businessId,
      product: { businessId },
      location: { businessId },
      ...(filter.productId ? { productId: filter.productId } : {}),
      ...(accessibleIds ? { locationId: { in: accessibleIds } } : {}),
      ...(filter.locationId ? { locationId: filter.locationId } : {}),
      ...(filter.type ? { type: filter.type } : {}),
      ...(filter.referenceId ? { referenceId: filter.referenceId } : {}),
      ...(filter.dateFrom || filter.dateTo
        ? {
            createdAt: {
              ...(filter.dateFrom ? { gte: day(filter.dateFrom).start } : {}),
              ...(filter.dateTo ? { lte: day(filter.dateTo).end } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.inventoryMovement.findMany({
        where,
        include: {
          product: { select: { id: true, sku: true, name: true } },
          location: { select: { id: true, name: true } },
        },
        orderBy: { [sortBy]: sortOrder },
        skip,
        take: limit,
      }),
      this.prisma.inventoryMovement.count({ where }),
    ]);
    const labels = await this.movementReferenceLabels(businessId, rows);
    return {
      data: rows.map((row) => ({
        ...row,
        referenceLabel: (row.referenceId && labels.get(row.referenceId)) || null,
      })),
      total,
      page,
      limit,
    };
  }

  /** Document numbers (INV-…, ADJ-…, TRF-…) for movement references, instead of raw IDs. */
  private async movementReferenceLabels(
    businessId: string,
    rows: Array<{ referenceId: string | null; referenceType: string | null }>,
  ) {
    const idsOf = (type: string) => [
      ...new Set(
        rows.filter((r) => r.referenceType === type && r.referenceId).map((r) => r.referenceId!),
      ),
    ];
    const pairs = (
      await Promise.all([
        this.prisma.salesInvoice
          .findMany({
            where: { businessId, id: { in: idsOf('SalesInvoice') } },
            select: { id: true, invoiceNumber: true },
          })
          .then((x) => x.map((r) => [r.id, r.invoiceNumber] as const)),
        this.prisma.salesReturn
          .findMany({
            where: { businessId, id: { in: idsOf('SalesReturn') } },
            select: { id: true, returnNumber: true },
          })
          .then((x) => x.map((r) => [r.id, r.returnNumber] as const)),
        this.prisma.stockTransfer
          .findMany({
            where: { businessId, id: { in: idsOf('StockTransfer') } },
            select: { id: true, transferNumber: true },
          })
          .then((x) => x.map((r) => [r.id, r.transferNumber] as const)),
        this.prisma.stockAdjustment
          .findMany({
            where: { businessId, id: { in: idsOf('StockAdjustment') } },
            select: { id: true, adjustmentNumber: true },
          })
          .then((x) => x.map((r) => [r.id, r.adjustmentNumber] as const)),
        this.prisma.physicalCount
          .findMany({
            where: { businessId, id: { in: idsOf('PhysicalCount') } },
            select: { id: true, countNumber: true },
          })
          .then((x) => x.map((r) => [r.id, r.countNumber] as const)),
        this.prisma.goodsReceivedNote
          .findMany({
            where: { businessId, id: { in: idsOf('GoodsReceivedNote') } },
            select: { id: true, grnNumber: true },
          })
          .then((x) => x.map((r) => [r.id, r.grnNumber] as const)),
        this.prisma.purchaseReturn
          .findMany({
            where: { businessId, id: { in: idsOf('PurchaseReturn') } },
            select: { id: true, returnNumber: true },
          })
          .then((x) => x.map((r) => [r.id, r.returnNumber] as const)),
      ])
    ).flat();
    return new Map<string, string>(pairs);
  }

  async getInventoryDashboard(businessId: string, userId: string) {
    const accessibleIds = userId
      ? await accessibleLocationIds(this.prisma, businessId, userId)
      : null;
    const locationScope = accessibleIds ? { id: { in: accessibleIds } } : {};
    const transferScope = accessibleIds
      ? { fromLocationId: { in: accessibleIds }, toLocationId: { in: accessibleIds } }
      : {};
    const adjustmentScope = accessibleIds
      ? {
          items: {
            some: { locationId: { in: accessibleIds } },
            every: { locationId: { in: accessibleIds } },
          },
        }
      : {};
    const [balances, products, movements, pendingAdjustments, pendingTransfers, pendingCounts] =
      await Promise.all([
        this.prisma.stockBalance.findMany({
          where: { product: { businessId }, location: { businessId, ...locationScope } },
          include: { product: { include: { defaultUnit: true } }, location: true },
        }),
        this.prisma.product.findMany({
          where: { businessId, status: 'ACTIVE' },
          select: {
            id: true,
            minimumStock: true,
            reorderLevel: true,
            defaultUnit: { select: { symbol: true } },
          },
        }),
        this.prisma.inventoryMovement.findMany({
          where: {
            businessId,
            product: { businessId },
            location: { businessId, ...locationScope },
          },
          include: {
            product: { select: { id: true, name: true, sku: true } },
            location: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 10,
        }),
        this.prisma.stockAdjustment.count({
          where: { businessId, status: { in: ['PENDING', 'DRAFT'] }, ...adjustmentScope },
        }),
        this.prisma.stockTransfer.count({
          where: { businessId, status: { in: ['DRAFT', 'SENT', 'PARTIAL'] }, ...transferScope },
        }),
        this.prisma.physicalCount.count({
          where: { businessId, location: locationScope, status: { in: ['DRAFT', 'COMPLETED'] } },
        }),
      ]);
    const activeLocations = await this.prisma.location.findMany({
      where: { businessId, isActive: true, ...locationScope },
      select: { id: true },
    });
    // Same rule and count as the Low-stock report (and alerts): only locations that carry the
    // product, against both minimum and reorder thresholds. Counting every product × location
    // pair here made the dashboard say 205 while the report listed 5.
    const lowStock = (
      await this.getLowStockReport(businessId, userId, { page: 1, limit: 1 } as LowStockReportDto)
    ).total;
    const unitByProductId = new Map(
      products.map((product) => [product.id, product.defaultUnit?.symbol || 'UNIT']),
    );
    const stockQuantityByUnit = new Map<string, number>();
    for (const balance of balances) {
      const unit = unitByProductId.get(balance.productId) || 'UNIT';
      stockQuantityByUnit.set(unit, (stockQuantityByUnit.get(unit) ?? 0) + balance.quantity);
    }
    const valuation = await this.getStockValuationReport(businessId, userId, {
      page: 1,
      limit: 100,
    } as StockValuationReportDto);
    const expiry = await this.getStockExpiryReport(businessId, userId, {
      page: 1,
      limit: 100,
      status: 'EXPIRED',
    } as ExpiryReportDto);
    const soon = await this.getStockExpiryReport(businessId, userId, {
      page: 1,
      limit: 100,
      status: 'EXPIRING_30_DAYS',
    } as ExpiryReportDto);
    return {
      totalProducts: products.length,
      totalLocations: activeLocations.length,
      // Do not add unlike quantities (e.g. bottles and cartons) into one misleading KPI.
      stockQuantitiesByUnit: [...stockQuantityByUnit.entries()]
        .map(([unit, quantity]) => ({ unit, quantity: round(quantity) }))
        .filter(({ quantity }) => quantity !== 0)
        .sort((a, b) => a.unit.localeCompare(b.unit)),
      totalStockValue: valuation.totalValue,
      // Missing StockBalance rows are implicitly zero and are included in this
      // product/location pair count; the balances list itself only returns saved rows.
      lowStockProductLocationPairs: lowStock,
      expiredBatchCount: expiry.total,
      expiringWithin30Days: soon.total,
      pendingAdjustments,
      pendingTransfers,
      pendingCounts,
      recentMovements: movements,
    };
  }

  private async nextNumber(
    tx: Tx,
    businessId: string,
    prefix: string,
    date: Date,
  ): Promise<string> {
    const month = `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
    const stem = `${prefix}-${month}-`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`${businessId}:${stem}`})::bigint) IS NULL AS locked`;
    const model =
      prefix === 'ADJ'
        ? tx.stockAdjustment
        : prefix === 'TRF'
          ? tx.stockTransfer
          : tx.physicalCount;
    const rows: { number: string }[] = await (model as any).findMany({
      where: {
        businessId,
        [prefix === 'ADJ'
          ? 'adjustmentNumber'
          : prefix === 'TRF'
            ? 'transferNumber'
            : 'countNumber']: { startsWith: stem },
      },
      select: {
        [prefix === 'ADJ'
          ? 'adjustmentNumber'
          : prefix === 'TRF'
            ? 'transferNumber'
            : 'countNumber']: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    const field =
      prefix === 'ADJ' ? 'adjustmentNumber' : prefix === 'TRF' ? 'transferNumber' : 'countNumber';
    const currentMax = rows.reduce(
      (max, row) => Math.max(max, Number((row as any)[field]?.slice(stem.length)) || 0),
      0,
    );
    return `${stem}${String(currentMax + 1).padStart(5, '0')}`;
  }

  private async lockBalance(tx: Tx, businessId: string, productId: string, locationId: string) {
    await tx.stockBalance.upsert({
      where: { productId_locationId: { productId, locationId } },
      create: { businessId, productId, locationId, quantity: 0 },
      update: {},
    });
    const rows = await tx.$queryRaw<
      { quantity: number }[]
    >`SELECT "quantity" FROM "StockBalance" WHERE "productId" = ${productId} AND "locationId" = ${locationId} FOR UPDATE`;
    if (!rows.length) throw new NotFoundException('Stock balance could not be locked');
    return rows[0];
  }

  private async currentUnitCost(
    tx: Tx,
    businessId: string,
    productId: string,
    locationId: string,
    fallback: number,
  ) {
    const movements = await tx.inventoryMovement.findMany({
      where: { businessId, productId, locationId },
      orderBy: { createdAt: 'asc' },
      select: { quantity: true, unitCost: true, type: true },
    });
    let quantity = 0;
    let value = 0;
    for (const m of movements) {
      if (m.quantity > 0) {
        quantity += m.quantity;
        value += m.quantity * (m.unitCost ?? fallback);
      } else if (m.quantity < 0 && quantity > 0) {
        const used = Math.min(quantity, -m.quantity);
        const avg = value / quantity;
        quantity -= used;
        value -= used * avg;
      }
    }
    return quantity > EPSILON ? round(value / quantity) : fallback;
  }

  async outgoingUnitCost(
    tx: Tx,
    businessId: string,
    productId: string,
    locationId: string,
    quantityToIssue: number,
    availableQuantity: number,
    fallback: number,
  ) {
    const business = await tx.business.findUnique({
      where: { id: businessId },
      select: { costingMethod: true },
    });
    const method = business?.costingMethod || 'WEIGHTED_AVERAGE';
    if (!['FIFO', 'LIFO', 'WEIGHTED_AVERAGE'].includes(method))
      throw new BadRequestException('Unsupported valuation method');
    const movements = await tx.inventoryMovement.findMany({
      where: { businessId, productId, locationId },
      select: { id: true, quantity: true, unitCost: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const movementQuantity = movements.reduce((sum, movement) => sum + movement.quantity, 0);
    const openingQuantity = Math.max(0, availableQuantity - movementQuantity);
    const layers: Array<{ quantity: number; unitCost: number }> =
      openingQuantity > EPSILON ? [{ quantity: openingQuantity, unitCost: fallback }] : [];
    let shortage = 0;
    for (const movement of movements) {
      if (movement.quantity > EPSILON) {
        const replenished = Math.min(shortage, movement.quantity);
        shortage = round(shortage - replenished);
        const quantity = round(movement.quantity - replenished);
        if (quantity > EPSILON) layers.push({ quantity, unitCost: movement.unitCost ?? fallback });
        if (method === 'WEIGHTED_AVERAGE') {
          const totalQuantity = layers.reduce((sum, layer) => sum + layer.quantity, 0);
          const totalValue = layers.reduce(
            (sum, layer) => sum + layer.quantity * layer.unitCost,
            0,
          );
          if (totalQuantity > EPSILON) {
            layers.splice(0, layers.length, {
              quantity: totalQuantity,
              unitCost: totalValue / totalQuantity,
            });
          }
        }
      } else if (movement.quantity < -EPSILON) {
        let remaining = -movement.quantity;
        const indexes = method === 'LIFO' ? [...layers.keys()].reverse() : [...layers.keys()];
        for (const index of indexes) {
          if (remaining <= EPSILON) break;
          const used = Math.min(layers[index].quantity, remaining);
          layers[index].quantity = round(layers[index].quantity - used);
          remaining = round(remaining - used);
        }
        for (let index = layers.length - 1; index >= 0; index--)
          if (layers[index].quantity <= EPSILON) layers.splice(index, 1);
        if (remaining > EPSILON) shortage = round(shortage + remaining);
      }
    }

    const trackedQuantity = layers.reduce((sum, layer) => sum + layer.quantity, 0);
    const untrackedQuantity = Math.max(0, availableQuantity - trackedQuantity);
    if (untrackedQuantity > EPSILON)
      layers.push({ quantity: untrackedQuantity, unitCost: fallback });
    let remainingToIssue = quantityToIssue;
    let totalCost = 0;
    const indexes = method === 'LIFO' ? [...layers.keys()].reverse() : [...layers.keys()];
    for (const index of indexes) {
      if (remainingToIssue <= EPSILON) break;
      const used = Math.min(layers[index].quantity, remainingToIssue);
      totalCost += used * layers[index].unitCost;
      remainingToIssue = round(remainingToIssue - used);
    }
    if (remainingToIssue > EPSILON) totalCost += remainingToIssue * fallback;
    return round(totalCost / quantityToIssue);
  }

  async allocateExpiryTrackedStock(
    tx: Tx,
    businessId: string,
    productId: string,
    locationId: string,
    quantityToIssue: number,
    availableQuantity: number,
    productName: string,
  ): Promise<ExpiryBatchAllocation[]> {
    const [business, balance, movements] = await Promise.all([
      tx.business.findUnique({ where: { id: businessId }, select: { timezone: true } }),
      tx.stockBalance.findUnique({
        where: { productId_locationId: { productId, locationId } },
        include: { product: true, location: true },
      }),
      tx.inventoryMovement.findMany({
        where: { businessId, productId, locationId },
        include: {
          product: { select: { id: true, name: true, sku: true, buyingPrice: true } },
          location: { select: { id: true, name: true } },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    if (!balance) {
      throw new BadRequestException(`No tracked batch stock is available for ${productName}`);
    }
    const movementQuantity = movements.reduce((sum, movement) => sum + movement.quantity, 0);
    const openingQuantity = Math.max(0, round(availableQuantity - movementQuantity));
    const openingLayers: MovementLayer[] =
      openingQuantity > EPSILON
        ? [
            {
              productId,
              locationId,
              productName: balance.product.name,
              sku: balance.product.sku,
              locationName: balance.location.name,
              quantity: openingQuantity,
              unitCost: balance.product.buyingPrice,
              batchNumber: null,
              expiryDate: null,
              receivedAt: balance.product.createdAt,
              untracked: true,
            },
          ]
        : [];
    const today = startOfBusinessDay(new Date(), business?.timezone || 'UTC');
    const eligibleLayers = this.replayLayers(movements, 'FIFO', openingLayers)
      .filter(
        (layer) =>
          !layer.untracked &&
          layer.batchNumber &&
          layer.expiryDate &&
          layer.quantity > EPSILON &&
          startOfUtcDay(layer.expiryDate).getTime() >= today.getTime(),
      )
      .sort((a, b) => {
        const expiryDifference = a.expiryDate!.getTime() - b.expiryDate!.getTime();
        if (expiryDifference) return expiryDifference;
        const receivedDifference = a.receivedAt.getTime() - b.receivedAt.getTime();
        return receivedDifference || a.batchNumber!.localeCompare(b.batchNumber!);
      });
    let remaining = quantityToIssue;
    const allocations: ExpiryBatchAllocation[] = [];
    for (const layer of eligibleLayers) {
      if (remaining <= EPSILON) break;
      const allocated = round(Math.min(layer.quantity, remaining));
      if (allocated <= EPSILON) continue;
      allocations.push({
        quantity: allocated,
        batchNumber: layer.batchNumber!,
        expiryDate: layer.expiryDate!,
      });
      remaining = round(remaining - allocated);
    }
    if (remaining > EPSILON) {
      const trackedAvailable = round(
        allocations.reduce((sum, allocation) => sum + allocation.quantity, 0),
      );
      throw new BadRequestException(
        `Insufficient non-expired, batch-tracked stock for ${productName}; available: ${trackedAvailable}`,
      );
    }
    return allocations;
  }

  private async getCurrentLayers(
    businessId: string,
    productId?: string,
    locationId?: string,
    locationIds?: string[],
  ) {
    const productWhere = { businessId, ...(productId ? { id: productId } : {}) };
    const effectiveLocationIds = locationId ? [locationId] : locationIds;
    const locationWhere = {
      businessId,
      ...(effectiveLocationIds ? { id: { in: effectiveLocationIds } } : {}),
    };
    const [movements, balances] = await Promise.all([
      this.prisma.inventoryMovement.findMany({
        where: { businessId, product: productWhere, location: locationWhere },
        include: {
          product: { select: { id: true, name: true, sku: true, buyingPrice: true } },
          location: { select: { id: true, name: true } },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.stockBalance.findMany({
        where: { product: productWhere, location: locationWhere },
        include: {
          product: {
            select: { id: true, name: true, sku: true, buyingPrice: true, createdAt: true },
          },
          location: { select: { id: true, name: true } },
        },
      }),
    ]);
    const netMovementByKey = new Map<string, number>();
    for (const movement of movements) {
      const key = `${movement.productId}:${movement.locationId}`;
      netMovementByKey.set(key, (netMovementByKey.get(key) || 0) + movement.quantity);
    }
    const openingLayers = balances.flatMap((balance) => {
      const key = `${balance.productId}:${balance.locationId}`;
      const openingQuantity = round(balance.quantity - (netMovementByKey.get(key) || 0));
      if (openingQuantity <= EPSILON) return [];
      return [
        {
          productId: balance.productId,
          locationId: balance.locationId,
          productName: balance.product.name,
          sku: balance.product.sku,
          locationName: balance.location.name,
          quantity: openingQuantity,
          unitCost: balance.product.buyingPrice,
          batchNumber: null,
          expiryDate: null,
          receivedAt: balance.product.createdAt,
          untracked: true,
        },
      ];
    });
    return this.replayLayers(movements, 'FIFO', openingLayers);
  }

  private async getUntrackedQuantity(
    businessId: string,
    layers: MovementLayer[],
    productId?: string,
    locationIds?: string[],
    expiryOnly = false,
  ) {
    const balances = await this.prisma.stockBalance.findMany({
      where: {
        product: { businessId },
        location: { businessId, ...(locationIds ? { id: { in: locationIds } } : {}) },
        ...(productId ? { productId } : {}),
      },
      select: {
        productId: true,
        locationId: true,
        quantity: true,
        product: { select: { defaultUnit: { select: { symbol: true } } } },
      },
    });
    const tracked = new Map<string, number>();
    for (const layer of layers) {
      if (!expiryOnly && layer.untracked) continue;
      if (expiryOnly && !layer.expiryDate) continue;
      const key = `${layer.productId}:${layer.locationId}`;
      tracked.set(key, (tracked.get(key) || 0) + layer.quantity);
    }
    const unknown = balances
      .map((balance) => ({
        key: `${balance.productId}:${balance.locationId}`,
        quantity: Math.max(
          0,
          balance.quantity - (tracked.get(`${balance.productId}:${balance.locationId}`) || 0),
        ),
      }))
      .filter((row) => row.quantity > EPSILON);
    const balanceByKey = new Map(
      balances.map((balance) => [`${balance.productId}:${balance.locationId}`, balance]),
    );
    const quantityByUnit = new Map<string, number>();
    for (const row of unknown) {
      const balance = balanceByKey.get(row.key);
      const unit = balance?.product.defaultUnit?.symbol || 'UNIT';
      quantityByUnit.set(unit, (quantityByUnit.get(unit) || 0) + row.quantity);
    }
    return {
      quantity: round(unknown.reduce((sum, row) => sum + row.quantity, 0)),
      quantityByUnit: [...quantityByUnit.entries()]
        .map(([unit, quantity]) => ({ unit, quantity: round(quantity) }))
        .sort((a, b) => a.unit.localeCompare(b.unit)),
      balances: unknown.length,
    };
  }

  private replayLayers(
    movements: any[],
    method: string,
    openingLayers: MovementLayer[] = [],
  ): MovementLayer[] {
    const groups = new Map<string, MovementLayer[]>();
    const shortageByKey = new Map<string, number>();
    for (const layer of openingLayers) {
      const key = `${layer.productId}:${layer.locationId}`;
      const lots = groups.get(key) || [];
      lots.push(layer);
      groups.set(key, lots);
    }
    for (const movement of movements) {
      const key = `${movement.productId}:${movement.locationId}`;
      const lots = groups.get(key) || [];
      if (movement.quantity > EPSILON) {
        const shortage = shortageByKey.get(key) || 0;
        const replenished = Math.min(shortage, movement.quantity);
        shortageByKey.set(key, round(shortage - replenished));
        const availableQuantity = round(movement.quantity - replenished);
        if (availableQuantity > EPSILON) {
          lots.push({
            productId: movement.productId,
            locationId: movement.locationId,
            productName: movement.product?.name || '',
            sku: movement.product?.sku || '',
            locationName: movement.location?.name || '',
            quantity: availableQuantity,
            unitCost: movement.unitCost ?? movement.product?.buyingPrice ?? 0,
            batchNumber: movement.batchNumber || null,
            expiryDate: movement.expiryDate || null,
            receivedAt: movement.createdAt,
            untracked: false,
          });
        }
        if (method === 'WEIGHTED_AVERAGE') {
          const quantity = lots.reduce((sum, lot) => sum + lot.quantity, 0);
          const value = lots.reduce((sum, lot) => sum + lot.quantity * lot.unitCost, 0);
          const average = quantity > EPSILON ? value / quantity : 0;
          lots.forEach((lot) => {
            lot.unitCost = average;
          });
        }
      } else if (movement.quantity < -EPSILON) {
        let remaining = -movement.quantity;
        const batchIndexes = movement.batchNumber
          ? [...lots.keys()].filter(
              (index) =>
                lots[index].batchNumber === movement.batchNumber &&
                (!movement.expiryDate ||
                  !lots[index].expiryDate ||
                  new Date(lots[index].expiryDate).getTime() ===
                    new Date(movement.expiryDate).getTime()),
            )
          : [...lots.keys()];
        const indexes = method === 'LIFO' ? batchIndexes.reverse() : batchIndexes;
        for (const index of indexes) {
          if (remaining <= EPSILON) break;
          const used = Math.min(lots[index].quantity, remaining);
          lots[index].quantity -= used;
          remaining -= used;
        }
        if (remaining > EPSILON) {
          shortageByKey.set(key, round((shortageByKey.get(key) || 0) + remaining));
        }
      }
      groups.set(
        key,
        lots.filter((l) => l.quantity > EPSILON),
      );
    }
    if (method === 'WEIGHTED_AVERAGE') {
      for (const lots of groups.values()) {
        const qty = lots.reduce((s, l) => s + l.quantity, 0);
        const value = lots.reduce((s, l) => s + l.quantity * l.unitCost, 0);
        const avg = qty ? value / qty : 0;
        lots.forEach((l) => {
          l.unitCost = avg;
        });
      }
    }
    return [...groups.values()].flat();
  }

  private pagination(filter: { page?: number; limit?: number }) {
    const page = Math.max(1, Math.floor(Number(filter.page) || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(filter.limit) || 20)));
    return { page, limit, skip: (page - 1) * limit };
  }

  private assertFinite(value: number, label: string) {
    if (typeof value !== 'number' || !Number.isFinite(value))
      throw new BadRequestException(`${label} must be a finite number`);
  }

  private assertUniqueLines<T>(items: T[], key: (item: T) => string) {
    if (!Array.isArray(items) || items.length === 0)
      throw new BadRequestException('At least one item is required');
    const seen = new Set<string>();
    for (const item of items) {
      const value = key(item);
      if (seen.has(value))
        throw new BadRequestException(
          'Duplicate item lines are not allowed; combine quantities first',
        );
      seen.add(value);
    }
  }

  private async audit(
    tx: Tx,
    businessId: string,
    userId: string,
    action: string,
    entityType: string,
    entityId: string,
    before: unknown,
    after: unknown,
  ) {
    await tx.auditLog.create({
      data: {
        businessId,
        userId,
        action,
        entityType,
        entityId,
        beforeData: before == null ? null : JSON.stringify(before),
        afterData: after == null ? null : JSON.stringify(after),
        description: `${action} ${entityType} ${entityId}`,
      },
    });
  }
}
