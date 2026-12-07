import { BadRequestException, ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { nextSequentialCode } from '../common/utils/document-number.util';
import { LoggerService } from '../common/logger/logger.service';
import { PrismaService } from '../database/prisma.service';
import { CreateSupplierDto } from './dto';
import { SupplierService } from './supplier.service';

describe('Supplier codes', () => {
  it('continue after the highest code, even when an earlier supplier was deleted', () => {
    // 7 suppliers on file, SUP-00005 deleted: counting rows would give SUP-00008 = SUP-00009 clash.
    const codes = [
      'SUP-00001',
      'SUP-00002',
      'SUP-00003',
      'SUP-00004',
      'SUP-00006',
      'SUP-00009',
      'PH13-NOEMAIL',
    ];
    expect(nextSequentialCode(codes, 'SUP')).toBe('SUP-00010');
    expect(nextSequentialCode([], 'SUP')).toBe('SUP-00001');
    expect(nextSequentialCode(['sup-00041', 'CUST-00099'], 'SUP')).toBe('SUP-00042');
  });
});

describe('Supplier input rules', () => {
  const minimal = {
    name: ' Tanzania Distilleries ',
    email: 'orders@tdl.test',
    phone: '+255222860000',
    paymentTerms: 'NET-30',
  };

  it('accepts a row with only the required fields (opening balance and status default)', async () => {
    const dto = plainToInstance(CreateSupplierDto, minimal);
    expect(await validate(dto)).toEqual([]);
    expect(dto.name).toBe('Tanzania Distilleries');
  });

  it('rejects a blank or one-letter name with a readable message', async () => {
    for (const name of ['   ', 'X']) {
      const errors = await validate(plainToInstance(CreateSupplierDto, { ...minimal, name }));
      expect(errors[0].constraints).toMatchObject({
        minLength: 'Supplier name must be at least 2 characters',
      });
    }
  });
});

describe('Creating a supplier', () => {
  function setup(existing: { name?: string; code?: string } = {}) {
    const prisma: any = {
      supplier: {
        findFirst: jest.fn(async ({ where }: any) =>
          (where.name &&
            existing.name &&
            where.name.equals.toLowerCase() === existing.name.toLowerCase()) ||
          (where.supplierCode &&
            existing.code &&
            where.supplierCode.equals.toLowerCase() === existing.code.toLowerCase())
            ? { id: 'other', supplierCode: 'SUP-00001' }
            : null,
        ),
        findMany: jest.fn(async () => [
          { supplierCode: 'SUP-00004' },
          { supplierCode: 'SUP-00006' },
        ]),
        create: jest.fn(async ({ data }: any) => ({ id: 'new-supplier', ...data })),
      },
      supplierContact: { create: jest.fn() },
      supplierAddress: { create: jest.fn() },
      supplierPhoto: { create: jest.fn() },
      auditLog: { create: jest.fn() },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation((work: (tx: unknown) => unknown) => work(prisma));
    const service = new SupplierService(
      prisma as PrismaService,
      { log: jest.fn() } as unknown as LoggerService,
    );
    jest.spyOn(service, 'getSupplierById').mockResolvedValue({ id: 'new-supplier' } as never);
    return { prisma, service };
  }
  const dto = {
    name: 'Kibo Breweries',
    email: 'k@kibo.test',
    phone: '+255712000000',
    paymentTerms: 'CASH',
  } as CreateSupplierDto;

  it('rejects a duplicate name regardless of case, naming the existing supplier', async () => {
    const { prisma, service } = setup({ name: 'kibo breweries' });
    await expect(service.createSupplier('b', 'u', dto)).rejects.toThrow(
      new ConflictException('A supplier named "Kibo Breweries" already exists (SUP-00001)'),
    );
    expect(prisma.supplier.create).not.toHaveBeenCalled();
  });

  it('a bad photo is rejected before anything is written', async () => {
    const { prisma, service } = setup();
    await expect(
      service.createSupplier('b', 'u', { ...dto, photo: 'data:image/webp;base64,AAAA' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.supplier.create).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('saves the supplier with the next free code and audits it in one transaction', async () => {
    const { prisma, service } = setup();
    await service.createSupplier('b', 'u', dto);
    expect(prisma.supplier.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ supplierCode: 'SUP-00007', name: 'Kibo Breweries' }),
      }),
    );
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'CREATE',
        entityType: 'SUPPLIER',
        description: 'Created supplier SUP-00007 (Kibo Breweries)',
      }),
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
