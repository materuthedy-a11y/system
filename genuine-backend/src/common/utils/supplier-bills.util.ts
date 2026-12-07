import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';

/**
 * What a business owes a supplier is what it has ACCEPTED, not what it ordered: an approved
 * purchase order is only a commitment until goods arrive and pass the quality check. Each
 * accepted goods received note (GRN) is one supplier bill, dated when the goods were received.
 *
 * A bill's value is the accepted share of the order total (tax and shipping included pro rata):
 *   line share of the order  = lineTotal / sum of lineTotals
 *   unit value               = order total × line share / ordered quantity
 *   bill                     = sum of accepted quantity × unit value
 * Cents are taken from the running total, so an order received in full always bills exactly its
 * total. Supplier pages, payables ageing and the dashboard all use these bills.
 */
export type SupplierBill = {
  poId: string;
  poNumber: string;
  grnNumber: string;
  supplierId: string;
  date: Date;
  amount: number;
};

type BillReader = Pick<PrismaService, 'goodsReceivedNote'> | Prisma.TransactionClient;

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export async function acceptedSupplierBills(
  prisma: BillReader,
  businessId: string,
  options: { supplierId?: string; receivedUpTo?: Date } = {},
): Promise<SupplierBill[]> {
  const grns = await prisma.goodsReceivedNote.findMany({
    where: {
      businessId,
      status: 'ACCEPTED',
      ...(options.receivedUpTo ? { receivedDate: { lte: options.receivedUpTo } } : {}),
      purchaseOrder: {
        businessId,
        status: { notIn: ['DRAFT', 'CANCELLED'] },
        ...(options.supplierId ? { supplierId: options.supplierId } : {}),
      },
    },
    orderBy: [{ receivedDate: 'asc' }, { createdAt: 'asc' }],
    select: {
      grnNumber: true,
      receivedDate: true,
      items: { select: { purchaseOrderItemId: true, acceptedQuantity: true } },
      purchaseOrder: {
        select: {
          id: true,
          poNumber: true,
          supplierId: true,
          totalAmount: true,
          items: { select: { id: true, quantity: true, lineTotal: true } },
        },
      },
    },
  });

  const acceptedShare = new Map<string, number>(); // running accepted share of each order (0..1)
  const bills: SupplierBill[] = [];
  for (const grn of grns) {
    const po = grn.purchaseOrder;
    const linesTotal = po.items.reduce((sum, item) => sum + Math.max(0, item.lineTotal), 0);
    const lines = new Map(po.items.map((item) => [item.id, item]));
    let share = 0;
    for (const received of grn.items) {
      const line = lines.get(received.purchaseOrderItemId);
      if (!line || line.quantity <= 0 || linesTotal <= 0) continue;
      const accepted = Math.min(Math.max(0, received.acceptedQuantity), line.quantity);
      share += (line.lineTotal / linesTotal) * (accepted / line.quantity);
    }
    const before = acceptedShare.get(po.id) || 0;
    const after = Math.min(1, before + share);
    acceptedShare.set(po.id, after);
    const amount = round2(round2(po.totalAmount * after) - round2(po.totalAmount * before));
    if (amount === 0) continue;
    bills.push({
      poId: po.id,
      poNumber: po.poNumber,
      grnNumber: grn.grnNumber,
      supplierId: po.supplierId,
      date: grn.receivedDate,
      amount,
    });
  }
  return bills;
}

/** Total billed per supplier (accepted goods), for lists and summaries. */
export function billedBySupplier(bills: SupplierBill[]) {
  const totals = new Map<string, number>();
  for (const bill of bills)
    totals.set(bill.supplierId, round2((totals.get(bill.supplierId) || 0) + bill.amount));
  return totals;
}
