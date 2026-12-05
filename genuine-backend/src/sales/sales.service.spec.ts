import { InventoryService } from '../inventory/inventory.service';
import { LoggerService } from '../common/logger/logger.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../database/prisma.service';
import { SalesService } from './sales.service';

const EAT = 'Africa/Dar_es_Salaam';
const service = new SalesService(
  {} as unknown as PrismaService,
  {} as LoggerService,
  {} as InventoryService,
  {} as NotificationsService,
);
const invoke = <T>(name: string, ...args: unknown[]): T => {
  const method = Reflect.get(service, name);
  if (typeof method !== 'function') throw new Error(`${name} is unavailable`);
  return method.apply(service, args) as T;
};
const transaction = () => ({
  $queryRaw: jest.fn().mockResolvedValue([]),
  business: { findUnique: jest.fn().mockResolvedValue({ timezone: EAT }) },
  businessSettings: { findUnique: jest.fn().mockResolvedValue({ invoicePrefix: null }) },
  salesInvoice: { findMany: jest.fn().mockResolvedValue([]) },
  salesReturn: { findMany: jest.fn().mockResolvedValue([]) },
});

describe('SalesService document numbering in the business time zone', () => {
  afterEach(() => jest.useRealTimers());

  it('numbers an invoice made at 00:30 EAT on 1 December in December', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-30T21:30:00Z'));
    await expect(invoke<Promise<string>>('nextInvoiceNumber', transaction(), 'b')).resolves.toBe(
      'INV-202612-00001',
    );
  });

  it('numbers a return made at 00:00 EAT on 1 January in the new year', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-31T21:00:00Z'));
    await expect(invoke<Promise<string>>('nextReturnNumber', transaction(), 'b')).resolves.toBe(
      'SR-202701-00001',
    );
  });

  it('continues the EAT month sequence', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-11-30T21:30:00Z'));
    const tx = transaction();
    tx.salesInvoice.findMany.mockResolvedValue([
      { invoiceNumber: 'INV-202612-00007' },
      { invoiceNumber: 'INV-202611-00099' },
    ]);
    await expect(invoke<Promise<string>>('nextInvoiceNumber', tx, 'b')).resolves.toBe(
      'INV-202612-00008',
    );
  });
});

describe('SalesService invoice dates in the business time zone', () => {
  it('stores a date-only invoice date as the start of that EAT day', () => {
    expect(invoke<Date>('parseInvoiceDate', '2026-12-03', false, EAT).toISOString()).toBe(
      '2026-12-02T21:00:00.000Z',
    );
  });

  it('ends a date-only due date at the last millisecond of that EAT day', () => {
    expect(invoke<Date>('parseInvoiceDate', '2026-12-03', true, EAT).toISOString()).toBe(
      '2026-12-03T20:59:59.999Z',
    );
  });

  it('makes NET-7 due at the end of the seventh EAT day after the invoice day', () => {
    const invoiceDate = new Date('2026-12-05T00:30:00+03:00');
    expect(invoke<Date>('dueDate', invoiceDate, 'NET-7', EAT).toISOString()).toBe(
      '2026-12-12T20:59:59.999Z',
    );
  });

  it('rejects a calendar day that does not exist', () => {
    expect(() => invoke<Date>('parseInvoiceDate', '2026-02-30', false, EAT)).toThrow(
      'Invalid calendar date',
    );
  });
});
