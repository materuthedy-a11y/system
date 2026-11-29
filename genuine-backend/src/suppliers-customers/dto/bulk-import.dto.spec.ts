import 'reflect-metadata';
import { createValidationPipe } from '../../common/pipes';
import { BulkImportCustomersDto, BulkImportSuppliersDto } from './bulk-import.dto';

describe('bulk import DTO row transformation', () => {
  it('preserves supplier rows as objects through the global validation pipe', async () => {
    const row = { name: 'Supplier', email: 'supplier@example.test' };
    const result = await createValidationPipe().transform(
      { suppliers: [row] },
      { type: 'body', metatype: BulkImportSuppliersDto },
    );

    expect(Array.isArray(result.suppliers[0])).toBe(false);
    expect(result.suppliers[0]).toEqual(row);
  });

  it('preserves customer rows as objects through the global validation pipe', async () => {
    const row = { name: 'Customer', email: 'customer@example.test' };
    const result = await createValidationPipe().transform(
      { customers: [row] },
      { type: 'body', metatype: BulkImportCustomersDto },
    );

    expect(Array.isArray(result.customers[0])).toBe(false);
    expect(result.customers[0]).toEqual(row);
  });
});
