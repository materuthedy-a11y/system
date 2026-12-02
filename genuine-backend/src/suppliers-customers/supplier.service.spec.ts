import { SupplierService } from './supplier.service';

describe('SupplierService supplier credit balances', () => {
  it('reports excess payments as supplier credit without negative credit utilization', () => {
    const service = new SupplierService({} as any, {} as any);
    const supplier = (service as any)._formatSupplierResponse(
      {
        id: 'supplier-1',
        businessId: 'business-1',
        name: 'Supplier',
        supplierCode: 'SUP-00001',
        openingBalance: 1000,
        creditLimit: 10000,
        paymentTerms: 'CASH',
        isActive: true,
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        updatedAt: new Date('2026-12-01T00:00:00.000Z'),
      },
      [],
      null,
      {
        totalPurchased: 0,
        totalPaid: 1100,
        totalReturned: 0,
      },
    );

    expect(supplier).toMatchObject({
      outstandingBalance: -100,
      creditBalance: 100,
      creditUtilization: 0,
    });
  });
});
