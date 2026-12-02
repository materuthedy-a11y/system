import { PrismaClient } from '@prisma/client';

// Deterministic PRNG so demo data is reproducible across seeds.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20260701);
const pick = <T>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
const between = (min: number, max: number) => min + rand() * (max - min);
const round2 = (n: number) => Math.round(n * 100) / 100;
const round4 = (n: number) => Math.round(n * 10000) / 10000;
const money = (n: number) => Math.round(n);

const DAY = 24 * 60 * 60 * 1000;
const START = new Date('2026-07-01T08:00:00+03:00'); // business opened July 2026
const END = new Date('2026-11-30T18:00:00+03:00');
const dateBetween = (from: Date, to: Date) =>
  new Date(from.getTime() + rand() * (to.getTime() - from.getTime()));

const FIRST_NAMES = [
  'Asha',
  'Baraka',
  'Cynthia',
  'Daudi',
  'Elia',
  'Fatuma',
  'Gervas',
  'Hadija',
  'Isaac',
  'Juma',
  'Kelvin',
  'Lilian',
  'Moses',
  'Neema',
  'Omary',
  'Patricia',
  'Rashidi',
  'Saida',
  'Thomas',
  'Upendo',
  'Victor',
  'Wema',
  'Xaver',
  'Yusuf',
  'Zawadi',
];
const LAST_NAMES = [
  'Mushi',
  'Kimaro',
  'Mollel',
  'Sanga',
  'Lyimo',
  'Massawe',
  'Shayo',
  'Kessy',
  'Mwakalinga',
  'Tarimo',
  'Kyando',
  'Mfinanga',
  'Lyanga',
  'Mkumbo',
  'Kileo',
];
const AREAS = [
  'Masaki',
  'Mikocheni',
  'Kinondoni',
  'Ilala',
  'Temeke',
  'Mbeya',
  'Arusha',
  'Mwanza',
  'Dodoma',
  'Morogoro',
];

export interface DemoContext {
  prisma: PrismaClient;
  businessId: string;
  userId: string;
  locationIds: string[];
  categoryIds: string[];
  unitIds: Record<string, string>;
  supplierIds: string[];
  productIds: string[];
  productPrices: Array<{ id: string; buying: number; selling: number }>;
  customerIds: string[];
  paymentMethodIds: Record<string, string>;
  expenseCategoryIds: string[];
}

export async function seedDemoData(ctx: DemoContext) {
  const { prisma, businessId, userId } = ctx;
  const log = (msg: string) => console.log(`  · ${msg}`);

  // ---------- Suppliers ----------
  const suppliers = [
    ['SabMiller Tanzania', 'Beers & soft drinks', 'NET-30', 8000000],
    ['TBL Distributor', 'Tea, coffee, sugar', 'NET-14', 5000000],
    ['Coca-Cola Kwanza', 'Beverages', 'NET-30', 6000000],
    ['Kagera Sugar', 'Sugar & flour', 'NET-7', 3000000],
    ['Azam Home Care', 'Soap, detergents', 'NET-30', 4000000],
    ['Nestlé EA', 'Dairy & beverages', 'NET-30', 7000000],
    ['Kioo Packaging', 'Bottles & crates', 'NET-15', 2000000],
    ['Ruvu Breweries', 'Water & juice', 'NET-14', 4500000],
  ] as const;
  const supplierIds: string[] = [];
  for (let i = 0; i < suppliers.length; i++) {
    const [name, desc, terms, limit] = suppliers[i];
    const s = await prisma.supplier.create({
      data: {
        businessId,
        name,
        supplierCode: `SUP-${String(i + 1).padStart(5, '0')}`,
        phone: `+255 7${String(10 + i)} ${String(100000 + i * 137).slice(0, 6)}`,
        email: `orders@${name.toLowerCase().replace(/[^a-z]+/g, '')}.co.tz`,
        description: desc,
        paymentTerms: terms,
        creditLimit: limit,
        openingBalance: 0,
        isActive: true,
      },
    });
    supplierIds.push(s.id);
  }
  ctx.supplierIds = supplierIds;
  log(`${supplierIds.length} suppliers`);

  // ---------- Categories ----------
  // Reuse the 'Beverages' category created by seed.ts; create only the extras.
  const categoryIds: string[] = ctx.categoryIds.length ? [...ctx.categoryIds] : [];
  if (!categoryIds.length) {
    const existing = await prisma.category.findFirst({ where: { businessId, name: 'Beverages' } });
    if (existing) categoryIds.push(existing.id);
  }
  for (const name of ['Household', 'Food & Staples', 'Personal Care']) {
    const existing = await prisma.category.findFirst({ where: { businessId, name } });
    if (existing) {
      categoryIds.push(existing.id);
      continue;
    }
    const c = await prisma.category.create({
      data: { businessId, name, description: `${name} products` },
    });
    categoryIds.push(c.id);
  }
  ctx.categoryIds = categoryIds;
  log(`${categoryIds.length} categories`);

  // ---------- Products (18) ----------
  const productDefs: Array<{
    name: string;
    sku: string;
    cat: number;
    buy: number;
    sell: number;
    unit: 'btl' | 'pcs' | 'kg' | 'L' | 'box';
  }> = [
    { name: 'Coca Cola 500ml', sku: 'BEV-001', cat: 0, buy: 1200, sell: 1500, unit: 'btl' },
    { name: 'Fanta Orange 500ml', sku: 'BEV-002', cat: 0, buy: 1200, sell: 1500, unit: 'btl' },
    { name: 'Sprite 500ml', sku: 'BEV-003', cat: 0, buy: 1200, sell: 1500, unit: 'btl' },
    { name: 'Stoney Tangawizi 650ml', sku: 'BEV-004', cat: 0, buy: 2800, sell: 3500, unit: 'btl' },
    { name: 'Kilimanjaro Beer 650ml', sku: 'BEV-005', cat: 0, buy: 2600, sell: 3200, unit: 'btl' },
    { name: 'Azam Malt 500ml', sku: 'BEV-006', cat: 0, buy: 2200, sell: 2800, unit: 'btl' },
    { name: 'Beverly Water 1.5L', sku: 'BEV-007', cat: 0, buy: 900, sell: 1200, unit: 'btl' },
    { name: 'Uhai Juice 1L', sku: 'BEV-008', cat: 0, buy: 3500, sell: 4500, unit: 'btl' },
    { name: 'Tangawizi Soda 300ml', sku: 'BEV-009', cat: 0, buy: 800, sell: 1000, unit: 'btl' },
    { name: 'Sunlight Soap 800g', sku: 'HH-001', cat: 1, buy: 2800, sell: 3800, unit: 'pcs' },
    { name: 'Omo Detergent 500g', sku: 'HH-002', cat: 1, buy: 5500, sell: 7200, unit: 'pcs' },
    { name: 'Vim Dish Bar', sku: 'HH-003', cat: 1, buy: 1800, sell: 2500, unit: 'pcs' },
    { name: 'Jik Bleach 1L', sku: 'HH-004', cat: 1, buy: 2200, sell: 3000, unit: 'L' },
    { name: 'Rice Super 5kg', sku: 'FS-001', cat: 2, buy: 18500, sell: 22000, unit: 'kg' },
    { name: 'Sugar 1kg', sku: 'FS-002', cat: 2, buy: 3200, sell: 3800, unit: 'kg' },
    { name: 'Spaghetti 500g', sku: 'FS-003', cat: 2, buy: 1800, sell: 2500, unit: 'pcs' },
    { name: 'Colgate Toothpaste', sku: 'PC-001', cat: 3, buy: 4500, sell: 6000, unit: 'pcs' },
    { name: 'Sunsilk Shampoo 400ml', sku: 'PC-002', cat: 3, buy: 8500, sell: 11000, unit: 'pcs' },
  ];
  const productIds: string[] = [];
  const productPrices: DemoContext['productPrices'] = [];
  for (let i = 0; i < productDefs.length; i++) {
    const p = productDefs[i];
    const unitId = ctx.unitIds[p.unit] || ctx.unitIds['pcs'];
    const priceJitter = 0.95 + rand() * 0.1;
    const prod = await prisma.product.create({
      data: {
        businessId,
        sku: p.sku,
        name: p.name,
        categoryId: categoryIds[p.cat],
        supplierId: supplierIds[i % supplierIds.length],
        buyingPrice: p.buy,
        sellingPrice: Math.round(p.sell * priceJitter),
        wholesalePrice: Math.round(p.sell * 0.9),
        minimumStock: 10 + Math.floor(rand() * 15),
        reorderLevel: 20 + Math.floor(rand() * 20),
        defaultUnitId: unitId,
      },
    });
    productIds.push(prod.id);
    productPrices.push({ id: prod.id, buying: p.buy, selling: prod.sellingPrice });
    await prisma.productUnit.create({
      data: { productId: prod.id, unitId, conversionFactor: 1, isDefault: true },
    });
  }
  ctx.productIds = productIds;
  ctx.productPrices = productPrices;
  log(`${productIds.length} products`);

  // ---------- Stock (main + branch) ----------
  const branch = await prisma.location.create({
    data: {
      businessId,
      name: 'Arusha Branch',
      code: 'ARU',
      type: 'SHOP',
      managerId: userId,
      isActive: true,
    },
  });
  const locationIds = [...ctx.locationIds, branch.id];
  ctx.locationIds = locationIds;
  for (const pid of productIds) {
    const mainQty = Math.floor(between(30, 220));
    const branchQty = Math.floor(between(5, 60));
    await prisma.stockBalance.createMany({
      data: [
        {
          businessId,
          productId: pid,
          locationId: locationIds[0],
          quantity: mainQty,
          lastMovementAt: new Date(),
        },
        {
          businessId,
          productId: pid,
          locationId: locationIds[1],
          quantity: branchQty,
          lastMovementAt: new Date(),
        },
      ],
    });
    // A few opening stock movements for realism
    await prisma.inventoryMovement.create({
      data: {
        businessId,
        productId: pid,
        locationId: locationIds[0],
        type: 'OPENING',
        quantity: mainQty,
        createdBy: userId,
        createdAt: START,
        notes: 'Opening stock',
      },
    });
  }
  log(`stock for ${productIds.length} products × ${locationIds.length} locations`);

  // ---------- Customers (28) ----------
  const customerIds: string[] = [];
  const customerTypes = ['RETAIL', 'RETAIL', 'RETAIL', 'WHOLESALE'];
  const termsOpts = ['COD', 'NET-7', 'NET-14', 'NET-30'];
  for (let i = 0; i < 28; i++) {
    const fn = FIRST_NAMES[i % FIRST_NAMES.length];
    const ln = LAST_NAMES[Math.floor(i / FIRST_NAMES.length) % LAST_NAMES.length];
    const name = `${fn} ${ln}`;
    const wholesale = customerTypes[i % customerTypes.length] === 'WHOLESALE';
    const c = await prisma.customer.create({
      data: {
        businessId,
        name,
        customerCode: `CUST-${String(i + 1).padStart(5, '0')}`,
        customerType: wholesale ? 'WHOLESALE' : 'RETAIL',
        phone: `+255 7${String(20 + i)} ${String(200000 + i * 911).slice(0, 6)}`,
        email: `${fn.toLowerCase()}.${ln.toLowerCase()}${i}@gmail.com`,
        paymentTerms: wholesale ? 'NET-30' : pick(termsOpts),
        creditLimit: wholesale ? 15000000 : 3000000,
        openingBalance: 0,
        isActive: true,
      },
    });
    customerIds.push(c.id);
  }
  ctx.customerIds = customerIds;
  log(`${customerIds.length} customers`);

  // ---------- Sales invoices Jul→Nov ----------
  const invoiceCount = 140;
  const statusRoll = rand();
  void statusRoll;
  let invoiceSeq = 1;
  let paymentSeq = 1;
  let returnSeq = 1;
  const invoiceIds: string[] = [];

  for (let i = 0; i < invoiceCount; i++) {
    const customerId = pick(customerIds);
    const locationId = pick(locationIds);
    const itemCount = 1 + Math.floor(rand() * 3);
    const chosen = [...productIds].sort(() => rand() - 0.5).slice(0, itemCount);
    const taxPct = 18;
    const invoiceDate = dateBetween(START, END);
    const terms = pick(termsOpts);
    const termDays =
      terms === 'COD'
        ? 0
        : terms === 'NET-7'
          ? 7
          : terms === 'NET-14'
            ? 14
            : terms === 'NET-30'
              ? 30
              : 0;
    const dueDate = new Date(invoiceDate.getTime() + termDays * DAY);

    const items = chosen.map((pid, idx) => {
      const price = productPrices.find((p) => p.id === pid)!;
      const qty = Math.max(1, Math.round(between(1, 12)));
      const unitPrice = price.selling;
      const discountPct = rand() < 0.15 ? round2(between(2, 10)) : 0;
      const lineGross = qty * unitPrice;
      const discount = round2((lineGross * discountPct) / 100);
      const total = round2(lineGross - discount);
      return {
        productId: pid,
        quantity: qty,
        unitPrice,
        discount,
        discountPercentage: discountPct,
        total,
        lineNo: idx + 1,
      };
    });
    const subtotal = round2(items.reduce((a, it) => a + it.quantity * it.unitPrice, 0));
    const discountAmount = round2(items.reduce((a, it) => a + it.discount, 0));
    const discountPercent = subtotal > 0 ? round4((discountAmount / subtotal) * 100) : 0;
    const taxable = round2(subtotal - discountAmount);
    const taxAmount = round2((taxable * taxPct) / 100);
    const totalAmount = round2(taxable + taxAmount);

    // status distribution: ~55% paid, ~15% partial, ~20% issued/overdue, ~10% draft/cancelled
    const roll = rand();
    let status = 'ISSUED';
    let totalPaid = 0;
    if (roll < 0.55) {
      status = 'PAID';
      totalPaid = totalAmount;
    } else if (roll < 0.7) {
      status = 'PARTIALLY_PAID';
      totalPaid = round2(totalAmount * between(0.3, 0.7));
    } else if (roll < 0.9)
      status = invoiceDate < new Date(Date.now() - 7 * DAY) ? 'OVERDUE' : 'ISSUED';
    else if (roll < 0.95) status = 'DRAFT';
    else status = 'CANCELLED';
    if (status === 'DRAFT' || status === 'CANCELLED') {
      totalPaid = 0;
    }
    const balance = round2(Math.max(0, totalAmount - totalPaid));
    const invNumber = `INV-2026${String(invoiceDate.getMonth() + 1).padStart(2, '0')}-${String(invoiceSeq++).padStart(5, '0')}`;

    const invoice = await prisma.salesInvoice.create({
      data: {
        businessId,
        customerId,
        locationId,
        invoiceNumber: invNumber,
        invoiceDate,
        dueDate,
        status,
        issuedDate: status === 'DRAFT' ? null : invoiceDate,
        cancelledAt: status === 'CANCELLED' ? new Date(invoiceDate.getTime() + DAY) : null,
        createdAt: invoiceDate,
        subtotal,
        discountAmount,
        discountPercent,
        taxAmount,
        totalAmount,
        totalPaid,
        balance,
        paymentTerms: terms,
        salespersonId: userId,
        createdBy: userId,
        notes: rand() < 0.1 ? 'WhatsApp order confirmed by phone' : null,
        items: { create: items.map((it) => ({ ...it })) },
      },
    });
    invoiceIds.push(invoice.id);

    // Stock out + SALE movements so COGS/valuation reflect real trading
    for (const it of items) {
      const cost = productPrices.find((p) => p.id === it.productId)?.buying ?? 0;
      const bal = await prisma.stockBalance.findUnique({
        where: { productId_locationId: { productId: it.productId, locationId } },
      });
      if (bal) {
        await prisma.stockBalance.update({
          where: { id: bal.id },
          data: { quantity: Math.max(0, bal.quantity - it.quantity), lastMovementAt: invoiceDate },
        });
      }
      await prisma.inventoryMovement.create({
        data: {
          businessId,
          productId: it.productId,
          locationId,
          type: 'SALE',
          quantity: -it.quantity,
          unitCost: cost,
          referenceId: invoice.id,
          referenceType: 'SalesInvoice',
          createdBy: userId,
          createdAt: invoiceDate,
        },
      });
    }

    // Payments for paid/partial invoices
    if (totalPaid > 0) {
      const payCount = status === 'PAID' ? (rand() < 0.7 ? 1 : 2) : 1;
      let remaining = totalPaid;
      for (let p = 0; p < payCount; p++) {
        const amt = p === payCount - 1 ? remaining : round2(remaining * between(0.4, 0.6));
        remaining = round2(remaining - amt);
        const methodId =
          ctx.paymentMethodIds[
            pick(['M-Pesa', 'Cash', 'Tigo Pesa', 'Airtel Money', 'Bank Transfer'])
          ];
        const payDate = new Date(
          Math.min(invoiceDate.getTime() + between(0, 10) * DAY, Date.now()),
        );
        await prisma.payment.create({
          data: {
            businessId,
            paymentNumber: `PAY-${String(paymentSeq++).padStart(6, '0')}`,
            paymentDate: payDate,
            amount: amt,
            paymentMethodId: methodId,
            customerId,
            invoiceId: invoice.id,
            direction: 'INFLOW',
            status: 'VERIFIED',
            reference: methodId ? `MPESA${Math.floor(rand() * 1e9)}` : null,
            notes: 'Customer payment',
            createdBy: userId,
            createdAt: payDate,
            processedAt: payDate,
          },
        });
      }
    }
  }
  log(`${invoiceCount} sales invoices`);

  // ---------- Sales returns (a few) ----------
  const returnable = invoiceIds.slice(0, 40);
  for (let i = 0; i < 6; i++) {
    const invoiceId = pick(returnable);
    const inv = await prisma.salesInvoice.findUnique({
      where: { id: invoiceId },
      include: { items: true },
    });
    if (!inv || inv.status === 'DRAFT' || inv.status === 'CANCELLED' || !inv.items.length) continue;
    const item = pick(inv.items);
    const qty = Math.min(item.quantity, Math.max(1, Math.floor(item.quantity * between(0.2, 0.5))));
    const total = round2(qty * item.unitPrice);
    const ret = await prisma.salesReturn.create({
      data: {
        businessId,
        invoiceId,
        customerId: inv.customerId,
        returnNumber: `RET-${String(returnSeq++).padStart(5, '0')}`,
        returnDate: new Date(inv.invoiceDate.getTime() + 3 * DAY),
        reason: pick(['Damaged goods', 'Wrong item', 'Customer changed mind', 'Expired product']),
        totalAmount: total,
        status: 'COMPLETED',
        createdBy: userId,
        authorizedBy: userId,
        createdAt: new Date(inv.invoiceDate.getTime() + 3 * DAY),
        items: {
          create: [
            {
              productId: item.productId,
              salesInvoiceItemId: item.id,
              quantity: qty,
              unitPrice: item.unitPrice,
              total,
              reason: 'Customer return',
            },
          ],
        },
      },
    });
    // Return stock + movement so inventory/COGS stay consistent
    const retCost = productPrices.find((p) => p.id === item.productId)?.buying ?? 0;
    const retBal = await prisma.stockBalance.findUnique({
      where: { productId_locationId: { productId: item.productId, locationId: inv.locationId } },
    });
    if (retBal) {
      await prisma.stockBalance.update({
        where: { id: retBal.id },
        data: { quantity: retBal.quantity + qty, lastMovementAt: ret.createdAt },
      });
    }
    await prisma.inventoryMovement.create({
      data: {
        businessId,
        productId: item.productId,
        locationId: inv.locationId,
        type: 'CUSTOMER_RETURN',
        quantity: qty,
        unitCost: retCost,
        referenceId: ret.id,
        referenceType: 'SalesReturn',
        createdBy: userId,
        createdAt: ret.createdAt,
      },
    });
  }
  log('6 sales returns');

  // ---------- Expenses Jul→Nov ----------
  const expenseSeqStart = 1;
  const expenseCats = ctx.expenseCategoryIds;
  const expenseNames: Array<[string, number]> = [
    ['Staff salaries', 850000],
    ['Shop rent', 600000],
    ['Electricity', 180000],
    ['Water', 60000],
    ['Transport & fuel', 120000],
    ['Internet & phone', 80000],
    ['Stock restock advance', 1500000],
    ['Marketing', 100000],
    ['Repairs', 45000],
    ['Bank charges', 25000],
  ];
  let expSeq = expenseSeqStart;
  const months = [7, 8, 9, 10, 11];
  for (const m of months) {
    const perMonth = 6 + Math.floor(rand() * 4);
    for (let e = 0; e < perMonth; e++) {
      const [desc, base] = pick(expenseNames);
      const amount = money(base * between(0.85, 1.2));
      const d = new Date(
        `2026-${String(m).padStart(2, '0')}-${String(1 + Math.floor(rand() * 27)).padStart(2, '0')}T10:00:00+03:00`,
      );
      const paid = rand() < 0.85;
      await prisma.expense.create({
        data: {
          businessId,
          expenseNumber: `EXP-${String(expSeq++).padStart(5, '0')}`,
          expenseDate: d,
          categoryId: pick(expenseCats),
          amount,
          description: `${desc} — ${AREAS[Math.floor(rand() * AREAS.length)]}`,
          status: paid ? 'PAID' : 'APPROVED',
          isPaid: paid,
          paidAt: paid ? new Date(d.getTime() + DAY) : null,
          paymentMethodId: paid ? ctx.paymentMethodIds['Cash'] : null,
          locationId: pick(locationIds),
          createdBy: userId,
          approvedBy: userId,
          createdAt: d,
        },
      });
    }
  }
  log('monthly expenses Jul–Nov');

  // ---------- Purchase orders (restocks) ----------
  let poSeq = 1;
  for (let i = 0; i < 10; i++) {
    const supplierId = pick(supplierIds);
    const locationId = pick(locationIds);
    const itemCount = 2 + Math.floor(rand() * 3);
    const chosen = [...productIds].sort(() => rand() - 0.5).slice(0, itemCount);
    const items = chosen.map((pid, idx) => {
      const price = productPrices.find((p) => p.id === pid)!;
      const qty = Math.floor(between(20, 100));
      const unitPrice = price.buying;
      return {
        productId: pid,
        quantity: qty,
        unitPrice,
        lineTotal: round2(qty * unitPrice),
        lineNo: idx + 1,
      };
    });
    const subtotal = round2(items.reduce((a, it) => a + it.lineTotal, 0));
    const orderDate = dateBetween(START, new Date(END.getTime() - 20 * DAY));
    const status = i < 7 ? 'RECEIVED' : i < 9 ? 'ORDERED' : 'DRAFT';
    const po = await prisma.purchaseOrder.create({
      data: {
        businessId,
        poNumber: `PO-${String(poSeq++).padStart(5, '0')}`,
        supplierId,
        locationId,
        orderDate,
        expectedDeliveryDate: new Date(orderDate.getTime() + 7 * DAY),
        status,
        subtotal,
        taxAmount: round2(subtotal * 0.18),
        totalAmount: round2(subtotal * 1.18),
        createdBy: userId,
        notes: 'Restock order',
        createdAt: orderDate,
        items: {
          create: items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            lineTotal: item.lineTotal,
          })),
        },
      },
    });
    // Received POs restock inventory so purchases/sales/stock tell one story
    if (status === 'RECEIVED') {
      const receivedAt = new Date(orderDate.getTime() + 5 * DAY);
      for (const it of items) {
        const bal = await prisma.stockBalance.findUnique({
          where: { productId_locationId: { productId: it.productId, locationId } },
        });
        if (bal) {
          await prisma.stockBalance.update({
            where: { id: bal.id },
            data: { quantity: bal.quantity + it.quantity, lastMovementAt: receivedAt },
          });
        }
        await prisma.inventoryMovement.create({
          data: {
            businessId,
            productId: it.productId,
            locationId,
            type: 'PURCHASE',
            quantity: it.quantity,
            unitCost: it.unitPrice,
            referenceId: po.id,
            referenceType: 'PurchaseOrder',
            createdBy: userId,
            createdAt: receivedAt,
          },
        });
      }
    }
  }
  log('10 purchase orders');

  // ---------- Accounting periods Jul–Nov ----------
  for (const m of [7, 8, 9, 10, 11]) {
    const start = new Date(`2026-${String(m).padStart(2, '0')}-01T00:00:00+03:00`);
    const end = new Date(`2026-${String(m).padStart(2, '0')}-28T23:59:59+03:00`);
    await prisma.accountingPeriod
      .create({
        data: {
          businessId,
          period: `2026-${String(m).padStart(2, '0')}`,
          startDate: start,
          endDate: end,
        },
      })
      .catch(() => undefined);
  }
  log('accounting periods Jul–Nov');

  console.log('✅ Demo data complete — Materuni Home trading since July 2026');
}
