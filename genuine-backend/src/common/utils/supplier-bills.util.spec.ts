import { acceptedSupplierBills, billedBySupplier } from './supplier-bills.util';

/** An order of 10 cartons of gin and 5 of wine; total includes VAT and shipping. */
const order = {
  id: 'po-1',
  poNumber: 'PO-202612-00007',
  supplierId: 'tdl',
  totalAmount: 1_000.01,
  items: [
    { id: 'gin', quantity: 10, lineTotal: 600 },
    { id: 'wine', quantity: 5, lineTotal: 200 },
  ],
};
const grn = (grnNumber: string, day: string, accepted: Record<string, number>) => ({
  grnNumber,
  receivedDate: new Date(`${day}T09:00:00Z`),
  items: Object.entries(accepted).map(([purchaseOrderItemId, acceptedQuantity]) => ({
    purchaseOrderItemId,
    acceptedQuantity,
  })),
  purchaseOrder: order,
});

function prismaWith(grns: unknown[]) {
  return { goodsReceivedNote: { findMany: jest.fn().mockResolvedValue(grns) } } as any;
}

describe('Supplier bills come from accepted goods, not orders', () => {
  it('an approved order with nothing received owes nothing', async () => {
    expect(await acceptedSupplierBills(prismaWith([]), 'biz')).toEqual([]);
  });

  it('bills only the accepted share, with tax and shipping spread across the lines', async () => {
    // 9 of 10 gin cartons accepted (1 rejected as damaged), no wine yet.
    const bills = await acceptedSupplierBills(
      prismaWith([grn('GRN-1', '2026-12-07', { gin: 9 })]),
      'biz',
    );
    // gin is 600/800 of the order; 9/10 of it accepted → 0.675 × 1,000.01
    expect(bills).toEqual([
      expect.objectContaining({ grnNumber: 'GRN-1', supplierId: 'tdl', amount: 675.01 }),
    ]);
  });

  it('an order received in instalments bills exactly its total, to the cent', async () => {
    const bills = await acceptedSupplierBills(
      prismaWith([
        grn('GRN-1', '2026-12-07', { gin: 3 }),
        grn('GRN-2', '2026-12-09', { gin: 7, wine: 2 }),
        grn('GRN-3', '2026-12-12', { wine: 3 }),
      ]),
      'biz',
    );
    expect(bills.map((bill) => bill.date.toISOString().slice(0, 10))).toEqual([
      '2026-12-07',
      '2026-12-09',
      '2026-12-12',
    ]);
    expect(billedBySupplier(bills).get('tdl')).toBe(1_000.01);
  });

  it('only accepted, non-cancelled receipts are read, up to the date asked', async () => {
    const prisma = prismaWith([]);
    const asOf = new Date('2026-11-30T20:59:59.999Z');
    await acceptedSupplierBills(prisma, 'biz', { supplierId: 'tdl', receivedUpTo: asOf });
    expect(prisma.goodsReceivedNote.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          businessId: 'biz',
          status: 'ACCEPTED',
          receivedDate: { lte: asOf },
          purchaseOrder: {
            businessId: 'biz',
            status: { notIn: ['DRAFT', 'CANCELLED'] },
            supplierId: 'tdl',
          },
        },
      }),
    );
  });
});
