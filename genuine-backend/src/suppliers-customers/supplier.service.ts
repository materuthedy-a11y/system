import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { businessDateFormatter } from '../common/utils/business-date-formatter.util';
import { Prisma } from '@prisma/client';
import { v4 as uuid } from 'uuid';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { readableValidationMessages } from '../common/pipes/validation.pipe';
import { PrismaService } from '../database/prisma.service';
import { LoggerService } from '../common/logger/logger.service';
import {
  CreateSupplierDto,
  UpdateSupplierDto,
  SupplierResponseDto,
  SupplierFilterDto,
  SupplierStatementDto,
  BulkImportSuppliersDto,
} from './dto';
import { toCsv } from './csv.util';
import { nextSequentialCode } from '../common/utils/document-number.util';
import { acceptedSupplierBills } from '../common/utils/supplier-bills.util';
import { businessDayBounds, businessLocalDay } from '../common/utils/accounting-period.util';

const ACTIVE_PAYMENT_STATUSES = ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED'];
const SUPPLIER_PO_STATUSES = { notIn: ['DRAFT', 'CANCELLED'] };
const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

@Injectable()
export class SupplierService {
  constructor(
    private prisma: PrismaService,
    private logger: LoggerService,
  ) {}

  /**
   * CREATE SUPPLIER
   * 1. Generate supplier code if not provided
   * 2. Verify unique name + code
   * 3. Create supplier
   * 4. Create contacts
   * 5. Create address
   */
  async createSupplier(
    businessId: string,
    userId: string,
    dto: CreateSupplierDto,
  ): Promise<SupplierResponseDto> {
    const name = dto.name.trim();
    this.logger.log(`[SUPPLIERS] Creating supplier: ${name}`);
    // Validate everything before writing, so a bad photo cannot leave a half-created supplier.
    const photo = this.decodeSupplierPhoto(dto.photo);
    await this._assertNameAvailable(businessId, name);
    const supplierCode = dto.supplierCode?.trim() || (await this._generateSupplierCode(businessId));
    const codeTaken = await this.prisma.supplier.findFirst({
      where: { businessId, supplierCode: { equals: supplierCode, mode: 'insensitive' } },
      select: { id: true },
    });
    if (codeTaken) throw new ConflictException(`Supplier code ${supplierCode} is already in use`);

    let supplierId: string;
    try {
      // Supplier, contacts, address, photo and the audit record are saved together or not at all.
      supplierId = await this.prisma.$transaction(async (tx) => {
        const supplier = await tx.supplier.create({
          data: {
            id: uuid(),
            businessId,
            name,
            supplierCode,
            description: dto.description,
            email: dto.email,
            phone: dto.phone,
            secondaryPhone: dto.secondaryPhone,
            bankName: dto.bankName,
            bankAccountNumber: dto.bankAccountNumber,
            bankSwiftCode: dto.bankSwiftCode,
            taxId: dto.taxId,
            creditLimit: dto.creditLimit || 0,
            paymentTerms: dto.paymentTerms,
            openingBalance: dto.openingBalance || 0,
            isActive: dto.isActive !== undefined ? dto.isActive : true,
          },
        });
        for (const [index, contact] of (dto.contacts || []).entries()) {
          await tx.supplierContact.create({
            data: {
              id: uuid(),
              supplierId: supplier.id,
              firstName: contact.firstName,
              lastName: contact.lastName,
              email: contact.email,
              phone: contact.phone,
              position: contact.position,
              isPrimary: index === 0,
            },
          });
        }
        if (dto.address) {
          await tx.supplierAddress.create({
            data: {
              id: uuid(),
              supplierId: supplier.id,
              street: dto.address.street,
              city: dto.address.city,
              region: dto.address.region,
              postalCode: dto.address.postalCode,
              country: dto.address.country,
            },
          });
        }
        if (photo) {
          await tx.supplierPhoto.create({
            data: {
              id: uuid(),
              businessId,
              supplierId: supplier.id,
              data: photo,
              contentType: 'image/webp',
            },
          });
        }
        await this._audit(tx, businessId, userId, supplier.id, 'CREATE', {
          description: `Created supplier ${supplierCode} (${name})`,
          after: {
            name,
            supplierCode,
            paymentTerms: dto.paymentTerms,
            openingBalance: dto.openingBalance || 0,
          },
        });
        return supplier.id;
      });
    } catch (error) {
      // Two people saving at the same moment can still race for one code or name.
      if ((error as Prisma.PrismaClientKnownRequestError)?.code === 'P2002')
        throw new ConflictException(
          'Another supplier was saved at the same time. Please try again.',
        );
      throw error;
    }

    this.logger.log(`[SUPPLIERS] Supplier created: ${supplierId} (Code: ${supplierCode})`);
    return this.getSupplierById(businessId, supplierId);
  }

  /**
   * GET SUPPLIER BY ID
   */
  async getSupplierById(businessId: string, supplierId: string): Promise<SupplierResponseDto> {
    const supplier = await this.prisma.supplier.findFirst({
      where: {
        id: supplierId,
        businessId,
      },
      include: {
        contacts: true,
        address: true,
        photo: { select: { id: true } },
      },
    });

    if (!supplier) {
      throw new NotFoundException('Supplier not found');
    }

    // Calculate financials
    const [totalPurchased, totalPaid, totalReturned, lastPurchaseDate] = await Promise.all([
      this._calculateSupplierPurchases(businessId, supplierId),
      this._calculateSupplierPayments(businessId, supplierId),
      this._calculateSupplierReturns(businessId, supplierId),
      this._getLastPurchaseDate(businessId, supplierId),
    ]);

    return this._formatSupplierResponse(supplier, supplier.contacts || [], supplier.address, {
      totalPurchased,
      totalPaid,
      totalReturned,
      lastPurchaseDate,
    });
  }

  /**
   * GET ALL SUPPLIERS
   * With filtering, search, pagination
   */
  async getAllSuppliers(
    businessId: string,
    filter: SupplierFilterDto,
  ): Promise<{ data: SupplierResponseDto[]; total: number; page: number; limit: number }> {
    const page = Math.max(1, Number(filter.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(filter.limit) || 20));
    const skip = (page - 1) * limit;

    // Build filter conditions
    const where = this._supplierWhere(businessId, filter);

    // Build sort
    let orderBy: Prisma.SupplierOrderByWithRelationInput = { createdAt: 'desc' };
    if (filter.sortBy) {
      const direction = filter.sortOrder === 'asc' ? 'asc' : 'desc';
      switch (filter.sortBy) {
        case 'name':
          orderBy = { name: direction };
          break;
        case 'outstanding':
          // Will sort in memory
          break;
        case 'lastPurchase':
          // Sorted after the aggregate's actual last purchase date is loaded.
          break;
        case 'createdAt':
          orderBy = { createdAt: direction };
          break;
      }
    }

    // Query suppliers
    const fullSort =
      filter.status === 'OVERDUE' ||
      filter.sortBy === 'outstanding' ||
      filter.sortBy === 'lastPurchase';
    const [suppliers, matchedCount] = await Promise.all([
      this.prisma.supplier.findMany({
        where,
        include: {
          contacts: true,
          address: true,
          photo: { select: { id: true } },
        },
        orderBy,
        ...(fullSort ? {} : { skip, take: limit }),
      }),
      this.prisma.supplier.count({ where }),
    ]);

    // Get financials for all suppliers
    const suppliersWithFinancials = await Promise.all(
      suppliers.map(async (supplier) => {
        const [totalPurchased, totalPaid, totalReturned, lastPurchaseDate] = await Promise.all([
          this._calculateSupplierPurchases(businessId, supplier.id),
          this._calculateSupplierPayments(businessId, supplier.id),
          this._calculateSupplierReturns(businessId, supplier.id),
          this._getLastPurchaseDate(businessId, supplier.id),
        ]);

        return {
          supplier,
          totalPurchased,
          totalPaid,
          totalReturned,
          lastPurchaseDate,
        };
      }),
    );

    // Format responses
    let results = suppliersWithFinancials.map((item) =>
      this._formatSupplierResponse(
        item.supplier,
        item.supplier.contacts || [],
        item.supplier.address,
        {
          totalPurchased: item.totalPurchased,
          totalPaid: item.totalPaid,
          totalReturned: item.totalReturned,
          lastPurchaseDate: item.lastPurchaseDate,
        },
      ),
    );

    // Apply overdue filter if needed
    if (filter.status === 'OVERDUE') {
      results = results.filter((s) => s.outstandingBalance > 0);
    }

    // Sort by outstanding if requested
    if (filter.sortBy === 'outstanding') {
      results.sort((a, b) => {
        const direction = filter.sortOrder === 'asc' ? 1 : -1;
        return (a.outstandingBalance - b.outstandingBalance) * direction;
      });
    }

    if (filter.sortBy === 'lastPurchase') {
      const direction = filter.sortOrder === 'asc' ? 1 : -1;
      results.sort((a, b) => {
        const left = a.lastPurchaseDate ? new Date(a.lastPurchaseDate).getTime() : 0;
        const right = b.lastPurchaseDate ? new Date(b.lastPurchaseDate).getTime() : 0;
        return (left - right) * direction;
      });
    }

    const total = fullSort ? results.length : matchedCount;
    if (fullSort) results = results.slice(skip, skip + limit);

    return {
      data: results,
      total,
      page,
      limit,
    };
  }

  /**
   * EXPORT SUPPLIERS AS CSV
   * Applies the same filters as the list endpoint, capped at 10,000 rows.
   */
  async exportSuppliers(businessId: string, filter: SupplierFilterDto) {
    const where = this._supplierWhere(businessId, filter);
    const total = await this.prisma.supplier.count({ where });
    if (total > 10000) {
      throw new BadRequestException('Supplier export exceeds 10,000 rows; narrow the filters');
    }

    const suppliers = await this.prisma.supplier.findMany({
      where,
      include: { contacts: true, address: true },
    });

    let results = await Promise.all(
      suppliers.map(async (supplier) => {
        const [totalPurchased, totalPaid, totalReturned, lastPurchaseDate] = await Promise.all([
          this._calculateSupplierPurchases(businessId, supplier.id),
          this._calculateSupplierPayments(businessId, supplier.id),
          this._calculateSupplierReturns(businessId, supplier.id),
          this._getLastPurchaseDate(businessId, supplier.id),
        ]);
        return this._formatSupplierResponse(supplier, supplier.contacts || [], supplier.address, {
          totalPurchased,
          totalPaid,
          totalReturned,
          lastPurchaseDate,
        });
      }),
    );

    if (filter.status === 'OVERDUE') {
      results = results.filter((s) => s.outstandingBalance > 0);
    }

    const direction = filter.sortOrder === 'asc' ? 1 : -1;
    const sortBy = filter.sortBy || 'createdAt';
    results.sort((a, b) => {
      if (sortBy === 'name') return direction * a.name.localeCompare(b.name);
      if (sortBy === 'outstanding')
        return direction * (a.outstandingBalance - b.outstandingBalance);
      if (sortBy === 'lastPurchase') {
        const left = a.lastPurchaseDate ? new Date(a.lastPurchaseDate).getTime() : 0;
        const right = b.lastPurchaseDate ? new Date(b.lastPurchaseDate).getTime() : 0;
        return direction * (left - right);
      }
      return direction * (a.createdAt.getTime() - b.createdAt.getTime());
    });

    const headers = [
      'name',
      'supplierCode',
      'email',
      'phone',
      'secondaryPhone',
      'bankName',
      'bankAccountNumber',
      'bankSwiftCode',
      'taxId',
      'creditLimit',
      'paymentTerms',
      'openingBalance',
      'isActive',
      'description',
      'street',
      'city',
      'region',
      'postalCode',
      'country',
      'totalPurchased',
      'totalPaid',
      'totalReturned',
      'outstandingBalance',
      'lastPurchaseDate',
      'createdAt',
    ];
    // Dates in the business format; the other columns keep their import names and values,
    // so an exported file can be edited and imported again.
    const dates = await businessDateFormatter(this.prisma, businessId);
    const content = toCsv(
      headers,
      results.map((row) => ({
        ...row,
        lastPurchaseDate: dates.day(row.lastPurchaseDate),
        createdAt: dates.dateTime(row.createdAt),
        street: row.address?.street,
        city: row.address?.city,
        region: row.address?.region,
        postalCode: row.address?.postalCode,
        country: row.address?.country,
      })),
    );

    return {
      fileName: `suppliers-${new Date().toISOString().slice(0, 10)}.csv`,
      contentType: 'text/csv; charset=utf-8',
      content,
    };
  }

  /**
   * BULK IMPORT SUPPLIERS
   * Creates each row independently so one bad row does not fail the batch.
   */
  async bulkImportSuppliers(businessId: string, userId: string, dto: BulkImportSuppliersDto) {
    this.logger.log(`[SUPPLIERS] Bulk importing ${dto.suppliers.length} suppliers`);

    const results = [];
    for (const raw of dto.suppliers) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        results.push({ name: '', success: false, error: 'Row is not an object' });
        continue;
      }
      const name = typeof raw.name === 'string' ? raw.name : '';
      const supplierDto = plainToInstance(CreateSupplierDto, raw);
      const validationErrors = await validate(supplierDto, {
        whitelist: true,
        forbidNonWhitelisted: true,
      });
      if (validationErrors.length) {
        results.push({
          name,
          success: false,
          // Same readable wording as API validation errors (shown in the import report).
          error: readableValidationMessages(validationErrors)[0] ?? 'Invalid row',
        });
        continue;
      }
      try {
        const created = await this.createSupplier(businessId, userId, supplierDto);
        results.push({
          name: supplierDto.name,
          code: created.supplierCode,
          success: true,
          supplierId: created.id,
        });
      } catch (error) {
        results.push({
          name: supplierDto.name,
          success: false,
          error: error instanceof Error ? error.message : 'Import failed',
        });
      }
    }

    const successful = results.filter((r) => r.success).length;
    this.logger.log(
      `[SUPPLIERS] Bulk import completed: ${successful}/${results.length} successful`,
    );

    return {
      total: results.length,
      successful,
      failed: results.length - successful,
      details: results,
    };
  }

  /**
   * UPDATE SUPPLIER
   */
  async updateSupplier(
    businessId: string,
    supplierId: string,
    userId: string,
    dto: UpdateSupplierDto,
  ): Promise<SupplierResponseDto> {
    this.logger.log(`[SUPPLIERS] Updating supplier: ${supplierId}`);

    // Verify supplier exists
    const supplier = await this.prisma.supplier.findFirst({
      where: {
        id: supplierId,
        businessId,
      },
      include: {
        contacts: true,
        address: true,
        photo: { select: { id: true } },
      },
    });

    if (!supplier) {
      throw new NotFoundException('Supplier not found');
    }

    if (dto.name !== undefined) await this._assertNameAvailable(businessId, dto.name, supplierId);

    // Supplier and child records must update atomically so a failed contact/address
    // write cannot leave the account half-saved.
    const photo = this.decodeSupplierPhoto(dto.photo);
    const tracked = [
      'name',
      'email',
      'phone',
      'paymentTerms',
      'creditLimit',
      'isActive',
      'taxId',
    ] as const;
    const changed = tracked.filter(
      (field) =>
        dto[field] !== undefined && dto[field] !== (supplier as Record<string, unknown>)[field],
    );
    await this.prisma.$transaction(async (tx) => {
      await tx.supplier.update({
        where: { id: supplierId },
        data: {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.description !== undefined && { description: dto.description }),
          ...(dto.email !== undefined && { email: dto.email }),
          ...(dto.phone !== undefined && { phone: dto.phone }),
          ...(dto.secondaryPhone !== undefined && { secondaryPhone: dto.secondaryPhone }),
          ...(dto.bankName !== undefined && { bankName: dto.bankName }),
          ...(dto.bankAccountNumber !== undefined && { bankAccountNumber: dto.bankAccountNumber }),
          ...(dto.bankSwiftCode !== undefined && { bankSwiftCode: dto.bankSwiftCode }),
          ...(dto.taxId !== undefined && { taxId: dto.taxId }),
          ...(dto.creditLimit !== undefined && { creditLimit: dto.creditLimit }),
          ...(dto.paymentTerms !== undefined && { paymentTerms: dto.paymentTerms }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        },
      });

      if (dto.contacts !== undefined) {
        await tx.supplierContact.deleteMany({ where: { supplierId } });
        for (let i = 0; i < dto.contacts.length; i++) {
          const contact = dto.contacts[i];
          await tx.supplierContact.create({
            data: {
              id: uuid(),
              supplierId,
              firstName: contact.firstName ?? supplier.contacts[0]?.firstName ?? '',
              lastName: contact.lastName ?? supplier.contacts[0]?.lastName ?? '',
              email: contact.email ?? supplier.contacts[0]?.email ?? '',
              phone: contact.phone ?? supplier.contacts[0]?.phone ?? '',
              position: contact.position,
              isPrimary: i === 0,
            },
          });
        }
      }

      if (dto.address !== undefined) {
        if (dto.address === null) {
          await tx.supplierAddress.deleteMany({ where: { supplierId } });
        } else if (supplier.address) {
          await tx.supplierAddress.update({
            where: { id: supplier.address.id },
            data: {
              ...(dto.address.street !== undefined && { street: dto.address.street }),
              ...(dto.address.city !== undefined && { city: dto.address.city }),
              ...(dto.address.region !== undefined && { region: dto.address.region }),
              ...(dto.address.postalCode !== undefined && { postalCode: dto.address.postalCode }),
              ...(dto.address.country !== undefined && { country: dto.address.country }),
            },
          });
        } else {
          await tx.supplierAddress.create({
            data: {
              id: uuid(),
              supplierId,
              street: dto.address.street || '',
              city: dto.address.city || '',
              region: dto.address.region || '',
              postalCode: dto.address.postalCode || '',
              country: dto.address.country,
            },
          });
        }
      }

      await this._audit(tx, businessId, userId, supplierId, 'UPDATE', {
        description: `Updated supplier ${supplier.supplierCode} (${dto.name?.trim() || supplier.name})`,
        before: Object.fromEntries(
          changed.map((field) => [field, (supplier as Record<string, unknown>)[field]]),
        ),
        after: Object.fromEntries(changed.map((field) => [field, dto[field]])),
      });

      if (dto.photo === null) {
        await tx.supplierPhoto.deleteMany({ where: { businessId, supplierId } });
      } else if (photo) {
        await tx.supplierPhoto.upsert({
          where: { businessId_supplierId: { businessId, supplierId } },
          create: { id: uuid(), businessId, supplierId, data: photo, contentType: 'image/webp' },
          update: { id: uuid(), data: photo, contentType: 'image/webp' },
        });
      }
    });

    this.logger.log(`[SUPPLIERS] Supplier updated: ${supplierId}`);

    return this.getSupplierById(businessId, supplierId);
  }

  /**
   * DELETE SUPPLIER
   * Only if no purchase orders
   */
  async deleteSupplier(
    businessId: string,
    supplierId: string,
    userId: string,
  ): Promise<{ message: string }> {
    this.logger.log(`[SUPPLIERS] Deleting supplier: ${supplierId}`);

    await this.prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.findFirst({
        where: { id: supplierId, businessId },
      });

      if (!supplier) {
        throw new NotFoundException('Supplier not found');
      }

      const [poCount, paymentCount, returnCount] = await Promise.all([
        tx.purchaseOrder.count({ where: { supplierId, businessId } }),
        tx.payment.count({ where: { supplierId, businessId } }),
        tx.purchaseReturn.count({ where: { supplierId, businessId } }),
      ]);

      if (
        poCount > 0 ||
        paymentCount > 0 ||
        returnCount > 0 ||
        Number(supplier.openingBalance) !== 0
      ) {
        throw new BadRequestException(
          'Cannot delete a supplier with account history or an opening balance. Deactivate the supplier to preserve its records.',
        );
      }

      await tx.supplierContact.deleteMany({ where: { supplierId } });
      await tx.supplierAddress.deleteMany({ where: { supplierId } });
      await tx.supplier.delete({ where: { id: supplierId } });
      await this._audit(tx, businessId, userId, supplierId, 'DELETE', {
        description: `Deleted supplier ${supplier.supplierCode} (${supplier.name})`,
        before: { name: supplier.name, supplierCode: supplier.supplierCode },
      });
    });

    this.logger.log(`[SUPPLIERS] Supplier deleted: ${supplierId}`);

    return { message: 'Supplier deleted successfully' };
  }

  /**
   * GET SUPPLIER STATEMENT (Aging Report)
   */
  async getSupplierStatement(
    businessId: string,
    supplierId: string,
    month?: string,
  ): Promise<SupplierStatementDto> {
    this.logger.log(`[SUPPLIERS] Getting statement for supplier: ${supplierId}`);

    const supplier = await this.prisma.supplier.findFirst({
      where: {
        id: supplierId,
        businessId,
      },
    });

    if (!supplier) {
      throw new NotFoundException('Supplier not found');
    }

    // The statement month is the business's calendar month (EAT), matching payables ageing and
    // the financial summary: a payment at 01:00 on the 1st belongs to the new month, not the old one.
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    const timeZone = business?.timezone || 'Africa/Dar_es_Salaam';
    const period = month || businessLocalDay(new Date(), timeZone).slice(0, 7); // YYYY-MM
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
    if (!match) throw new BadRequestException('Use a statement month in YYYY-MM format');
    const nextYear = match[2] === '12' ? Number(match[1]) + 1 : Number(match[1]);
    const nextMonth = match[2] === '12' ? 1 : Number(match[2]) + 1;
    const startDate = businessDayBounds(`${period}-01`, timeZone).start;
    const endDate = businessDayBounds(
      `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`,
      timeZone,
    ).start;

    // Purchases are supplier bills: goods accepted on goods received notes (not orders placed).
    const [bills, payments, returns, priorPayments, priorReturns] = await Promise.all([
      acceptedSupplierBills(this.prisma, businessId, {
        supplierId,
        receivedUpTo: new Date(endDate.getTime() - 1),
      }),
      this.prisma.payment.findMany({
        where: {
          businessId,
          supplierId,
          status: { in: ACTIVE_PAYMENT_STATUSES },
          paymentDate: { gte: startDate, lt: endDate },
        },
      }),
      this.prisma.purchaseReturn.findMany({
        where: {
          businessId,
          supplierId,
          status: 'APPROVED',
          approvedAt: { gte: startDate, lt: endDate },
        },
      }),
      this.prisma.payment.aggregate({
        where: {
          businessId,
          supplierId,
          status: { in: ACTIVE_PAYMENT_STATUSES },
          paymentDate: { lt: startDate },
        },
        _sum: { amount: true },
      }),
      this.prisma.purchaseReturn.aggregate({
        where: {
          businessId,
          supplierId,
          status: 'APPROVED',
          approvedAt: { lt: startDate },
        },
        _sum: { totalReturnAmount: true },
      }),
    ]);

    const periodBills = bills.filter((bill) => bill.date >= startDate);
    const priorBilled = bills
      .filter((bill) => bill.date < startDate)
      .reduce((sum, bill) => sum + bill.amount, 0);
    const purchases = roundMoney(periodBills.reduce((sum, bill) => sum + bill.amount, 0));
    const totalPayments = roundMoney(payments.reduce((sum, p) => sum + p.amount, 0));
    const totalReturns = roundMoney(returns.reduce((sum, ret) => sum + ret.totalReturnAmount, 0));
    const openingBalance = roundMoney(
      (supplier.openingBalance || 0) +
        priorBilled -
        (priorPayments._sum.amount || 0) -
        (priorReturns._sum.totalReturnAmount || 0),
    );

    // Build invoice list
    const invoices: {
      date: Date;
      invoiceNumber: string;
      amount: number;
      type: 'PURCHASE' | 'PAYMENT' | 'RETURN';
    }[] = [];

    periodBills.forEach((bill) => {
      invoices.push({
        date: bill.date,
        invoiceNumber: `${bill.poNumber} · ${bill.grnNumber}`,
        amount: bill.amount,
        type: 'PURCHASE',
      });
    });

    payments.forEach((p) => {
      invoices.push({
        date: p.paymentDate,
        invoiceNumber: (p as any).paymentNumber || p.id,
        amount: roundMoney(p.amount),
        type: 'PAYMENT',
      });
    });

    returns.forEach((ret) => {
      invoices.push({
        date: ret.approvedAt || ret.updatedAt,
        invoiceNumber: ret.returnNumber,
        amount: -roundMoney(ret.totalReturnAmount),
        type: 'RETURN',
      });
    });

    // Sort by date
    invoices.sort((a, b) => a.date.getTime() - b.date.getTime());

    return {
      supplierId,
      supplierName: supplier.name,
      period,
      openingBalance,
      purchases,
      payments: totalPayments,
      returns: totalReturns,
      closingBalance: roundMoney(openingBalance + purchases - totalPayments - totalReturns),
      invoices,
    };
  }

  // ============================================================
  // PRIVATE HELPERS
  // ============================================================

  private _supplierWhere(businessId: string, filter: SupplierFilterDto): Prisma.SupplierWhereInput {
    const where: Prisma.SupplierWhereInput = {
      businessId,
      ...(filter.paymentTerms && { paymentTerms: filter.paymentTerms }),
      ...(filter.search && {
        OR: [
          { name: { contains: filter.search, mode: 'insensitive' } },
          { supplierCode: { contains: filter.search, mode: 'insensitive' } },
          { email: { contains: filter.search, mode: 'insensitive' } },
          { phone: { contains: filter.search, mode: 'insensitive' } },
        ],
      }),
    };

    // Filter by status (active/inactive); OVERDUE is filtered in memory.
    if (filter.status === 'ACTIVE') {
      where.isActive = true;
    } else if (filter.status === 'INACTIVE') {
      where.isActive = false;
    }

    return where;
  }

  /**
   * Generate supplier code
   */
  private async _generateSupplierCode(businessId: string): Promise<string> {
    const suppliers = await this.prisma.supplier.findMany({
      where: { businessId, supplierCode: { startsWith: 'SUP-' } },
      select: { supplierCode: true },
    });
    return nextSequentialCode(
      suppliers.map(({ supplierCode }) => supplierCode),
      'SUP',
    );
  }

  /** One supplier per name in a business, ignoring case and surrounding spaces. */
  private async _assertNameAvailable(businessId: string, name: string, exceptId?: string) {
    const taken = await this.prisma.supplier.findFirst({
      where: {
        businessId,
        name: { equals: name.trim(), mode: 'insensitive' },
        ...(exceptId ? { NOT: { id: exceptId } } : {}),
      },
      select: { supplierCode: true },
    });
    if (taken)
      throw new ConflictException(
        `A supplier named "${name.trim()}" already exists (${taken.supplierCode})`,
      );
  }

  private _audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    userId: string,
    supplierId: string,
    action: 'CREATE' | 'UPDATE' | 'DELETE',
    details: {
      description: string;
      before?: Record<string, unknown>;
      after?: Record<string, unknown>;
    },
  ) {
    return tx.auditLog.create({
      data: {
        businessId,
        userId,
        action,
        entityType: 'SUPPLIER',
        entityId: supplierId,
        description: details.description,
        ...(details.before ? { beforeData: JSON.stringify(details.before) } : {}),
        ...(details.after ? { afterData: JSON.stringify(details.after) } : {}),
      },
    });
  }

  /** Total billed by the supplier: the value of goods accepted on goods received notes. */
  private async _calculateSupplierPurchases(
    businessId: string,
    supplierId: string,
  ): Promise<number> {
    const bills = await acceptedSupplierBills(this.prisma, businessId, { supplierId });
    return roundMoney(bills.reduce((sum, bill) => sum + bill.amount, 0));
  }

  /**
   * Calculate total payments to supplier
   */
  private async _calculateSupplierPayments(
    businessId: string,
    supplierId: string,
  ): Promise<number> {
    const result = await this.prisma.payment.aggregate({
      where: { businessId, supplierId, status: { in: ACTIVE_PAYMENT_STATUSES } },
      _sum: {
        amount: true,
      },
    });

    return roundMoney(result._sum.amount || 0);
  }

  private async _calculateSupplierReturns(businessId: string, supplierId: string): Promise<number> {
    const result = await this.prisma.purchaseReturn.aggregate({
      where: { businessId, supplierId, status: 'APPROVED' },
      _sum: { totalReturnAmount: true },
    });
    return roundMoney(result._sum.totalReturnAmount || 0);
  }

  /**
   * Format supplier response
   */
  private _formatSupplierResponse(
    supplier: any,
    contacts: any[],
    address: any,
    financials?: {
      totalPurchased: number;
      totalPaid: number;
      totalReturned: number;
      lastPurchaseDate?: Date | null;
    },
  ): SupplierResponseDto {
    const totalPurchased = roundMoney(financials?.totalPurchased || 0);
    const totalPaid = roundMoney(financials?.totalPaid || 0);
    const totalReturned = roundMoney(financials?.totalReturned || 0);
    const openingBalance = roundMoney(supplier.openingBalance || 0);
    const creditLimit = supplier.creditLimit || 0;
    const outstandingBalance = roundMoney(
      openingBalance + totalPurchased - totalPaid - totalReturned,
    );
    const creditBalance = roundMoney(Math.max(0, -outstandingBalance));
    const creditUtilization =
      creditLimit > 0 ? (Math.max(0, outstandingBalance) / creditLimit) * 100 : 0;

    return {
      id: supplier.id,
      businessId: supplier.businessId,
      name: supplier.name,
      supplierCode: supplier.supplierCode,
      description: supplier.description,
      email: supplier.email,
      phone: supplier.phone,
      secondaryPhone: supplier.secondaryPhone,
      address: address
        ? {
            id: address.id,
            street: address.street,
            city: address.city,
            region: address.region,
            postalCode: address.postalCode,
            country: address.country,
          }
        : undefined,
      contacts: (contacts || []).map((c) => ({
        id: c.id,
        firstName: c.firstName,
        lastName: c.lastName,
        email: c.email,
        phone: c.phone,
        position: c.position,
        isPrimary: c.isPrimary,
      })),
      bankName: supplier.bankName,
      bankAccountNumber: supplier.bankAccountNumber,
      bankSwiftCode: supplier.bankSwiftCode,
      taxId: supplier.taxId,
      creditLimit,
      paymentTerms: supplier.paymentTerms,
      openingBalance,
      totalPurchased,
      totalPaid,
      totalReturned,
      outstandingBalance,
      creditBalance,
      creditUtilization: Math.round(creditUtilization * 100) / 100,
      isActive: supplier.isActive,
      lastPurchaseDate: financials?.lastPurchaseDate || undefined,
      photoId: supplier.photo?.id,
      createdAt: supplier.createdAt,
      updatedAt: supplier.updatedAt,
    };
  }

  async getSupplierPhoto(businessId: string, supplierId: string) {
    const photo = await this.prisma.supplierPhoto.findFirst({
      where: { businessId, supplierId },
    });
    if (!photo) throw new NotFoundException('Supplier photo not found');
    return photo;
  }

  private decodeSupplierPhoto(value?: string | null): Buffer | undefined {
    if (value === undefined || value === null || value === '') return undefined;
    const match = /^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if (!match) throw new BadRequestException('Supplier photo must be a valid WebP image');
    const data = Buffer.from(match[1], 'base64');
    if (
      data.length < 16 ||
      data.length > 128 * 1024 ||
      data.toString('ascii', 0, 4) !== 'RIFF' ||
      data.readUInt32LE(4) !== data.length - 8 ||
      data.toString('ascii', 8, 12) !== 'WEBP' ||
      !['VP8 ', 'VP8L', 'VP8X'].includes(data.toString('ascii', 12, 16))
    ) {
      throw new BadRequestException(
        'Supplier photo is invalid or exceeds 128 KB after compression',
      );
    }
    return data;
  }

  private async _getLastPurchaseDate(businessId: string, supplierId: string): Promise<Date | null> {
    const latest = await this.prisma.purchaseOrder.findFirst({
      where: { businessId, supplierId, status: SUPPLIER_PO_STATUSES },
      orderBy: { orderDate: 'desc' },
      select: { orderDate: true },
    });
    return latest?.orderDate || null;
  }
}
