import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { accessibleLocationIds } from '../common/utils/location-access.util';
import { permissionDeniedMessage } from '../common/utils/permission-message.util';
import { userPermissionKeys } from '../common/utils/user-permissions.util';
import { RECOGNIZED_EXPENSE_STATUSES } from '../payments/expenses.service';
import { PaymentsService } from '../payments/payments.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { InsightsService } from '../intelligence/insights.service';
import { PredictionsService } from '../intelligence/predictions.service';
import { PERIOD_PARAMETERS, resolvePeriod } from './periods';
import { pageForSection, searchManual } from './knowledge/help-search';

export interface ToolContext {
  businessId: string;
  userId: string;
  /** Filled once per chat: what the user may do, and the business calendar/currency. */
  permissions?: Set<string>;
  business?: { currency: string; timezone: string; weekStartsOn: 'MONDAY' | 'SUNDAY' };
}
export interface ToolLink {
  label: string;
  href: string;
  /** For user-guide links: the manual section the page belongs to. */
  section?: string;
}
export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  /** Any one of these is enough — the same permissions as the matching pages. Empty = everyone. */
  permissions: string[];
  run?: (prisma: PrismaService, ctx: ToolContext, args: Record<string, any>) => Promise<unknown>;
}

const locFilter = async (prisma: PrismaService, ctx: ToolContext, locationId?: string) => {
  const accessible = await accessibleLocationIds(prisma, ctx.businessId, ctx.userId);
  if (locationId) {
    if (accessible && !accessible.includes(locationId))
      throw new BadRequestException('No access to this location');
    return locationId;
  }
  return accessible; // null = unrestricted
};
const locationWhere = (locs: string | string[] | null) =>
  locs ? { locationId: { in: Array.isArray(locs) ? locs : [locs] } } : {};

const num = (v: any) => (v === null || v === undefined ? 0 : Number(v));
const round = (v: number) => Math.round(v * 100) / 100;
/** Status words for people, never raw enums: FULLY_RECEIVED → "Fully received". */
export const readableStatus = (value?: string | null) =>
  value
    ? value
        .toLowerCase()
        .replace(/_/g, ' ')
        .replace(/^./, (c) => c.toUpperCase())
    : '';
const day = (d?: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

async function business(prisma: PrismaService, ctx: ToolContext) {
  if (!ctx.business) {
    const [b, settings] = await Promise.all([
      prisma.business.findUnique({
        where: { id: ctx.businessId },
        select: { currency: true, timezone: true },
      }),
      prisma.businessSettings
        .findUnique({ where: { businessId: ctx.businessId }, select: { weekStartsOn: true } })
        .catch(() => null),
    ]);
    ctx.business = {
      currency: b?.currency || 'TZS',
      timezone: b?.timezone || 'Africa/Dar_es_Salaam',
      weekStartsOn: settings?.weekStartsOn === 'SUNDAY' ? 'SUNDAY' : 'MONDAY',
    };
  }
  return ctx.business;
}
async function period(prisma: PrismaService, ctx: ToolContext, args: Record<string, any>) {
  const b = await business(prisma, ctx);
  return { ...resolvePeriod(args, b.timezone, new Date(), b.weekStartsOn), currency: b.currency };
}
const can = (ctx: ToolContext, ...keys: string[]) => keys.some((k) => ctx.permissions?.has(k));
const link = (ctx: ToolContext, label: string, href: string, ...keys: string[]): ToolLink[] =>
  !keys.length || can(ctx, ...keys) ? [{ label, href }] : [];

export const TOOLS: ToolDef[] = [
  {
    name: 'searchHelp',
    permissions: [],
    description:
      'Search the official Mizania user manual. ALWAYS call this before explaining how to do anything in the system (steps, buttons, pages, rules, who approves, error messages). Answer how-to questions only from what it returns. Write the query as short keywords in Kiswahili or English (translate if the user wrote another language), e.g. "create invoice credit customer".',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Keywords to search for' } },
      required: ['query'],
    },
    run: async (_p, ctx, a) => {
      const hits = searchManual(String(a.query || '').slice(0, 300), 4);
      return {
        found: hits.length,
        sections: hits.map((hit) => ({
          section: hit.id,
          title: hit.title.replace(/^\d+(\.\d+)?\.?\s*/, ''),
          chapter: hit.chapter,
          /** The real screen this happens on (sidebar menu → page), so paths are never invented. */
          page: pageForSection(hit.id)?.label,
          text: hit.text,
        })),
        links: hits.flatMap((hit) => {
          const page = pageForSection(hit.id);
          return page
            ? link(ctx, page.label, page.href, ...page.permissions).map((l) => ({
                ...l,
                section: hit.id,
              }))
            : [];
        }),
        note: hits.length
          ? 'Official manual text. Use these steps, button names and rules exactly; cite the section numbers. "page" is the real screen name — use it when telling the user where to go.'
          : 'Nothing in the manual matches. Say so; do not invent steps. Suggest Help & feedback → New ticket.',
      };
    },
  },
  {
    name: 'getSalesSummary',
    permissions: ['sales.view', 'reports.view'],
    description:
      'Net sales revenue (excluding sales tax, after customer returns — the same figure as the Dashboard and Reports income statement), invoice count, tax and cash collected for a calendar period.',
    parameters: { type: 'object', properties: { ...PERIOD_PARAMETERS } },
    run: async (p, ctx, a) => {
      const range = await period(p, ctx, a);
      const locs = await locFilter(p, ctx, a.locationId);
      const dates = { gte: range.start, lte: range.end };
      const [invoices, returns, paid] = await Promise.all([
        p.salesInvoice.findMany({
          where: {
            businessId: ctx.businessId,
            status: { notIn: ['DRAFT', 'CANCELLED'] },
            issuedDate: dates,
            ...locationWhere(locs),
          },
          select: { totalAmount: true, taxAmount: true, totalPaid: true },
        }),
        p.salesReturn.findMany({
          where: {
            businessId: ctx.businessId,
            status: { in: ['RECEIVED', 'COMPLETED'] },
            returnDate: dates,
            ...(locs ? { invoice: locationWhere(locs) } : {}),
          },
          select: {
            totalAmount: true,
            invoice: { select: { totalAmount: true, taxAmount: true } },
          },
        }),
        p.payment.aggregate({
          where: {
            businessId: ctx.businessId,
            direction: 'INFLOW',
            status: { in: ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED'] },
            paymentDate: dates,
          },
          _sum: { amount: true },
        }),
      ]);
      // Same rule as the income statement: tax is not revenue, and a return removes its
      // invoice's tax share as well.
      const share = (inv: { totalAmount: number; taxAmount: number }) =>
        inv.totalAmount > 0 ? inv.taxAmount / inv.totalAmount : 0;
      const grossInvoiced = invoices.reduce((s, i) => s + i.totalAmount, 0);
      const invoiceTax = invoices.reduce((s, i) => s + i.taxAmount, 0);
      const returned = returns.reduce((s, r) => s + r.totalAmount, 0);
      const returnedTax = returns.reduce((s, r) => s + r.totalAmount * share(r.invoice), 0);
      return {
        period: range.label,
        from: range.from,
        to: range.to,
        currency: range.currency,
        invoiceCount: invoices.length,
        revenue: round(grossInvoiced - invoiceTax - (returned - returnedTax)),
        salesTax: round(invoiceTax - returnedTax),
        customerReturns: round(returned),
        collectedOnInvoices: round(invoices.reduce((s, i) => s + i.totalPaid, 0)),
        cashReceived: num(paid._sum.amount),
        links: link(ctx, 'Sales invoices', '/dashboard/sales/invoices', 'sales.view'),
        note: 'Revenue excludes sales tax and subtracts customer returns (matches Dashboard and Reports). Revenue ≠ cash: collectedOnInvoices counts payments applied to these invoices; cashReceived counts all money received.',
      };
    },
  },
  {
    name: 'getTopProducts',
    permissions: ['sales.view', 'reports.view'],
    description: 'Best or worst selling products by quantity over a calendar period.',
    parameters: {
      type: 'object',
      properties: { ...PERIOD_PARAMETERS, limit: { type: 'number' }, worst: { type: 'boolean' } },
    },
    run: async (p, ctx, a) => {
      const range = await period(p, ctx, a);
      const limit = Math.min(Math.max(num(a.limit) || 10, 1), 50);
      const locs = await locFilter(p, ctx, a.locationId);
      const rows = await p.inventoryMovement.groupBy({
        by: ['productId'],
        where: {
          businessId: ctx.businessId,
          type: 'SALE',
          createdAt: { gte: range.start, lte: range.end },
          ...locationWhere(locs),
        },
        _sum: { quantity: true },
        orderBy: { _sum: { quantity: a.worst ? 'desc' : 'asc' } }, // sales are negative movements
        take: limit,
      });
      const products = await p.product.findMany({
        where: { businessId: ctx.businessId, id: { in: rows.map((r) => r.productId) } },
        select: { id: true, name: true, sku: true },
      });
      const map = new Map(products.map((x) => [x.id, x]));
      return {
        period: range.label,
        products: rows.map((r) => ({
          name: map.get(r.productId)?.name,
          sku: map.get(r.productId)?.sku,
          unitsSold: Math.abs(num(r._sum.quantity)),
        })),
      };
    },
  },
  {
    name: 'getInventoryStatus',
    permissions: ['inventory.view'],
    description:
      'Stock levels across the locations the user can see, optionally only items at or below their reorder level. For one product, use findProduct instead.',
    parameters: { type: 'object', properties: { lowOnly: { type: 'boolean' } } },
    run: async (p, ctx, a) => {
      const locs = await locFilter(p, ctx, a.locationId);
      const balances = await p.stockBalance.findMany({
        where: { businessId: ctx.businessId, ...locationWhere(locs) },
        include: {
          product: { select: { name: true, sku: true, reorderLevel: true, minimumStock: true } },
          location: { select: { name: true } },
        },
        take: 5000,
      });
      const low = (b: (typeof balances)[number]) =>
        b.quantity <= (b.product.reorderLevel || b.product.minimumStock || 0);
      const filtered = (a.lowOnly ? balances.filter(low) : balances).sort(
        (x, y) => x.quantity - y.quantity,
      );
      return {
        totalProducts: new Set(balances.map((b) => b.productId)).size,
        lowStockCount: balances.filter(low).length,
        items: filtered.slice(0, 40).map((b) => ({
          product: b.product.name,
          sku: b.product.sku,
          location: b.location.name,
          onHand: b.quantity,
          reorderLevel: b.product.reorderLevel,
        })),
        links: link(ctx, 'Inventory', '/dashboard/inventory', 'inventory.view'),
        note: `Showing ${Math.min(filtered.length, 40)} of ${filtered.length}, lowest first.`,
      };
    },
  },
  {
    name: 'findProduct',
    permissions: ['products.view', 'inventory.view'],
    description:
      'Look up products by name, SKU or barcode (e.g. "Konyagi"): selling price, stock on hand per location, reorder level, status.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Product name, SKU or barcode' } },
      required: ['query'],
    },
    run: async (p, ctx, a) => {
      const q = String(a.query || '')
        .trim()
        .slice(0, 80);
      if (q.length < 2)
        throw new BadRequestException('Give at least 2 letters of the product name');
      const locs = await locFilter(p, ctx);
      const b = await business(p, ctx);
      const seeCost = can(ctx, 'products.cost');
      const products = await p.product.findMany({
        where: {
          businessId: ctx.businessId,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { sku: { contains: q, mode: 'insensitive' } },
            { barcode: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          name: true,
          sku: true,
          status: true,
          sellingPrice: true,
          buyingPrice: true,
          reorderLevel: true,
          stocks: {
            where: locationWhere(locs),
            select: { quantity: true, location: { select: { name: true } } },
          },
        },
        take: 8,
      });
      return {
        currency: b.currency,
        count: products.length,
        products: products.map((x) => ({
          name: x.name,
          sku: x.sku,
          status: readableStatus(x.status),
          sellingPrice: x.sellingPrice,
          ...(seeCost ? { buyingPrice: x.buyingPrice } : {}),
          reorderLevel: x.reorderLevel,
          totalOnHand: x.stocks.reduce((s, sb) => s + sb.quantity, 0),
          byLocation: x.stocks.map((sb) => ({ location: sb.location.name, onHand: sb.quantity })),
        })),
        links: products
          .slice(0, 2)
          .flatMap((x) => link(ctx, x.name, `/dashboard/products/${x.id}`, 'products.view')),
      };
    },
  },
  {
    name: 'getOutstandingInvoices',
    permissions: ['sales.view', 'collections.view'],
    description:
      'Unpaid/partially-paid customer invoices and total owed by customers (receivables).',
    parameters: { type: 'object', properties: {} },
    run: async (p, ctx) => {
      const locs = await locFilter(p, ctx);
      const b = await business(p, ctx);
      const rows = await p.salesInvoice.findMany({
        where: {
          businessId: ctx.businessId,
          status: { in: ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'] },
          balance: { gt: 0 },
          ...locationWhere(locs),
        },
        select: {
          invoiceNumber: true,
          balance: true,
          dueDate: true,
          customer: { select: { name: true } },
        },
        orderBy: { balance: 'desc' },
        take: 50,
      });
      const total = rows.reduce((s, r) => s + r.balance, 0);
      return {
        currency: b.currency,
        count: rows.length,
        totalOutstanding: round(total),
        top: rows.slice(0, 15).map((r) => ({
          invoice: r.invoiceNumber,
          customer: r.customer?.name,
          balance: r.balance,
          dueDate: day(r.dueDate),
        })),
        links: link(ctx, 'Collections', '/dashboard/collections', 'collections.view'),
      };
    },
  },
  {
    name: 'findCustomer',
    permissions: ['customers.view'],
    description:
      'Look up a customer by name, code or phone: what they owe now (same as the customer page), credit limit, payment terms and status.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query'],
    },
  },
  {
    name: 'getSupplierPayables',
    permissions: ['reports.view', 'suppliers.view'],
    description:
      'What the business owes its suppliers now (accounts payable), by supplier and by age — the same figure as the Suppliers page, Payables ageing and Dashboard. Debt starts when goods are accepted (GRN), not when an order is approved.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'findDocument',
    permissions: ['sales.view', 'purchases.view'],
    description:
      'Look up one sales invoice or purchase order by its number (e.g. INV-202612-00030, PO-202612-00007): status, totals, paid, balance, dates and party.',
    parameters: {
      type: 'object',
      properties: { number: { type: 'string' } },
      required: ['number'],
    },
    run: async (p, ctx, a) => {
      const number = String(a.number || '')
        .trim()
        .slice(0, 60);
      if (number.length < 3) throw new BadRequestException('Give the document number');
      const b = await business(p, ctx);
      const locs = await locFilter(p, ctx);
      const docs: unknown[] = [];
      const links: ToolLink[] = [];
      if (can(ctx, 'sales.view')) {
        const invoices = await p.salesInvoice.findMany({
          where: {
            businessId: ctx.businessId,
            invoiceNumber: { contains: number, mode: 'insensitive' },
            ...locationWhere(locs),
          },
          select: {
            id: true,
            invoiceNumber: true,
            status: true,
            totalAmount: true,
            totalPaid: true,
            balance: true,
            invoiceDate: true,
            dueDate: true,
            customer: { select: { name: true } },
          },
          take: 3,
        });
        for (const i of invoices) {
          docs.push({
            type: 'Sales invoice',
            number: i.invoiceNumber,
            status: readableStatus(i.status),
            customer: i.customer?.name,
            total: i.totalAmount,
            paid: i.totalPaid,
            balance: i.balance,
            invoiceDate: day(i.invoiceDate),
            dueDate: day(i.dueDate),
          });
          links.push({ label: i.invoiceNumber, href: `/dashboard/sales/invoices/${i.id}` });
        }
      }
      if (can(ctx, 'purchases.view')) {
        const orders = await p.purchaseOrder.findMany({
          where: {
            businessId: ctx.businessId,
            poNumber: { contains: number, mode: 'insensitive' },
            ...locationWhere(locs),
          },
          select: {
            id: true,
            poNumber: true,
            status: true,
            totalAmount: true,
            orderDate: true,
            expectedDeliveryDate: true,
            supplier: { select: { name: true } },
          },
          take: 3,
        });
        for (const o of orders) {
          docs.push({
            type: 'Purchase order',
            number: o.poNumber,
            status: readableStatus(o.status),
            supplier: o.supplier?.name,
            total: o.totalAmount,
            orderDate: day(o.orderDate),
            expectedDelivery: day(o.expectedDeliveryDate),
          });
          links.push({ label: o.poNumber, href: `/dashboard/purchases/orders/${o.id}` });
        }
      }
      return { currency: b.currency, count: docs.length, documents: docs, links };
    },
  },
  {
    name: 'getExpenseSummary',
    permissions: ['expenses.view'],
    description:
      'Recognized (approved or paid) expenses for a calendar period — the same rule as the Expenses page and Reports.',
    parameters: { type: 'object', properties: { ...PERIOD_PARAMETERS } },
    run: async (p, ctx, a) => {
      const range = await period(p, ctx, a);
      const locs = await locFilter(p, ctx, a.locationId);
      const agg = await p.expense.aggregate({
        where: {
          businessId: ctx.businessId,
          expenseDate: { gte: range.start, lte: range.end },
          status: { in: RECOGNIZED_EXPENSE_STATUSES },
          ...locationWhere(locs),
        },
        _sum: { amount: true },
        _count: { _all: true },
      });
      return {
        period: range.label,
        currency: range.currency,
        count: agg._count._all,
        total: num(agg._sum.amount),
        links: link(ctx, 'Expenses', '/dashboard/expenses', 'expenses.view'),
      };
    },
  },
  {
    name: 'getPurchaseOrders',
    permissions: ['purchases.view'],
    description: 'Open purchase orders (draft, ordered, partially received) and incoming stock.',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'ORDERED, PARTIALLY_RECEIVED, DRAFT, etc.' },
      },
    },
    run: async (p, ctx, a) => {
      const locs = await locFilter(p, ctx, a.locationId);
      const b = await business(p, ctx);
      const status =
        typeof a.status === 'string' && /^[A-Z_]{3,30}$/.test(a.status) ? a.status : undefined;
      const rows = await p.purchaseOrder.findMany({
        where: {
          businessId: ctx.businessId,
          ...(status ? { status } : { status: { in: ['DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED'] } }),
          ...locationWhere(locs),
        },
        select: {
          poNumber: true,
          status: true,
          totalAmount: true,
          orderDate: true,
          supplier: { select: { name: true } },
          _count: { select: { items: true } },
        },
        orderBy: { orderDate: 'desc' },
        take: 30,
      });
      return {
        currency: b.currency,
        count: rows.length,
        orders: rows.map((r) => ({
          po: r.poNumber,
          supplier: r.supplier?.name,
          status: readableStatus(r.status),
          total: r.totalAmount,
          items: r._count.items,
          orderDate: day(r.orderDate),
        })),
        links: link(ctx, 'Purchases', '/dashboard/purchases', 'purchases.view'),
      };
    },
  },
  // Intelligence tools: the same verified services as Business Insights and the Dashboard.
  {
    name: 'getBusinessInsights',
    permissions: ['insights.view'],
    description: 'Active business insights and risks, by severity (Critical → Info).',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'getCashflowForecast',
    permissions: ['insights.view'],
    description:
      'Expected money in and out over the next 7, 14 or 30 days — the same forecast as the Dashboard "Cash flow forecast". Use this for any cash flow question; never compute your own forecast.',
    parameters: { type: 'object', properties: { days: { type: 'number', enum: [7, 14, 30] } } },
  },
  {
    name: 'getStockoutPredictions',
    permissions: ['insights.view'],
    description: 'Products predicted to run out of stock soon, with days left.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'getDemandForecast',
    permissions: ['insights.view'],
    description: 'Forecast demand for one product (by SKU) over 7, 14 or 30 days.',
    parameters: {
      type: 'object',
      properties: { sku: { type: 'string' }, horizon: { type: 'number', enum: [7, 14, 30] } },
      required: ['sku'],
    },
  },
  {
    name: 'getChurnRisks',
    permissions: ['insights.view'],
    description: 'Customers at risk of no longer buying.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'getReorderRecommendations',
    permissions: ['insights.view', 'inventory.view'],
    description: 'Suggested reorder quantities per product and location.',
    parameters: { type: 'object', properties: {} },
  },
];

export const TOOL_PERMISSIONS: Record<string, string[]> = Object.fromEntries(
  TOOLS.map((tool) => [tool.name, tool.permissions]),
);

@Injectable()
export class CopilotTools {
  constructor(
    private readonly prisma: PrismaService,
    private readonly insights: InsightsService,
    private readonly predictions: PredictionsService,
    private readonly payments: PaymentsService,
    private readonly analytics: AnalyticsService,
  ) {}

  /** Tools backed by other services (insights, predictions, payables, customer balances). */
  private async runService(name: string, ctx: ToolContext, args: Record<string, any>) {
    switch (name) {
      case 'getBusinessInsights': {
        const list = await this.insights.listInsights(ctx.businessId, ctx.userId, {
          status: 'ACTIVE',
          page: 1,
          limit: 20,
        } as any);
        return {
          count: list.total,
          insights: list.data.map((i: any) => ({
            type: readableStatus(i.type),
            severity: readableStatus(i.severity),
            title: i.title,
            summary: i.summary,
          })),
          links: link(ctx, 'Business Insights', '/dashboard/intelligence', 'insights.view'),
        };
      }
      case 'getStockoutPredictions':
        return this.predictions.stockoutForecasts(ctx.businessId, ctx.userId);
      case 'getDemandForecast': {
        const product = await this.prisma.product.findFirst({
          where: { businessId: ctx.businessId, sku: String(args.sku || '') },
        });
        if (!product) throw new NotFoundException('Product not found — provide a valid SKU');
        return this.predictions.demandForecast(
          ctx.businessId,
          ctx.userId,
          product.id,
          args.locationId || null,
          [7, 14, 30].includes(Number(args.horizon)) ? Number(args.horizon) : 30,
        );
      }
      case 'getCashflowForecast': {
        // The Dashboard "Cash flow forecast" itself — business-wide, so the same access rule.
        await this.payments.assertReportAccess(ctx.businessId, ctx.userId);
        const f: any = await this.analytics.getCashFlowForecast(ctx.businessId);
        const days = [7, 14, 30].includes(Number(args.days)) ? Number(args.days) : 30;
        const expectedIn = f.expectedInflow?.[`next${days}`] ?? 0;
        const toPay = f.payables?.committedUnpaid ?? 0;
        return {
          currency: f.currency,
          horizonDays: days,
          expectedInWithinHorizon: expectedIn,
          expectedIn7Days: f.expectedInflow?.next7,
          expectedIn30Days: f.expectedInflow?.next30,
          overdueReceivables: f.receivables?.overdue,
          toPaySuppliers: f.payables?.supplierPayables,
          toPayExpenses: f.payables?.unpaidExpenses,
          toPayTotal: toPay,
          netWithinHorizon: round(expectedIn - toPay),
          netNext30Days: f.netNext30,
          links: link(ctx, 'Overview', '/dashboard'),
          note: 'Same figures as the Dashboard "Cash flow forecast". Expected money in = open customer invoices due in the period (overdue included); to pay = supplier payables + unpaid approved expenses. net = expected in − to pay. It is an estimate: customers may pay late.',
        };
      }
      case 'getChurnRisks':
        return this.predictions.churnForecasts(ctx.businessId, ctx.userId);
      case 'getReorderRecommendations':
        return this.insights.getReorderSuggestions(ctx.businessId, ctx.userId, {
          locationId: args.locationId,
        } as any);
      case 'getSupplierPayables': {
        const b = await business(this.prisma, ctx);
        const report: any = await this.payments.getPayablesAgeingReport(ctx.businessId, {} as any);
        const items = [...(report.items || [])].sort((x: any, y: any) => y.total - x.total);
        return {
          currency: b.currency,
          asOf: day(report.asOf),
          totalOwedToSuppliers: report.grandTotal,
          notYetDue: report.totalCurrent,
          overdue1to30Days: report.totalDays30,
          overdue31to60Days: report.totalDays60,
          overdue61to90Days: report.totalDays90,
          overdueOver90Days: report.totalDays120Plus,
          suppliers: items.slice(0, 15).map((i: any) => ({
            supplier: i.supplierName,
            code: i.supplierCode,
            owed: i.total,
            overdue: round(i.days30 + i.days60 + i.days90 + i.days120Plus),
          })),
          links: link(ctx, 'Suppliers', '/dashboard/suppliers', 'suppliers.view'),
        };
      }
      case 'findCustomer': {
        const q = String(args.query || '')
          .trim()
          .slice(0, 80);
        if (q.length < 2) throw new BadRequestException('Give at least 2 letters of the name');
        const b = await business(this.prisma, ctx);
        const customers = await this.prisma.customer.findMany({
          where: {
            businessId: ctx.businessId,
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { customerCode: { contains: q, mode: 'insensitive' } },
              { phone: { contains: q } },
            ],
          },
          select: {
            id: true,
            name: true,
            customerCode: true,
            status: true,
            creditLimit: true,
            paymentTerms: true,
            phone: true,
          },
          take: 5,
        });
        const rows = [];
        for (const c of customers) {
          const ageing: any = await this.payments.getReceivablesAgeingReport(ctx.businessId, {
            customerId: c.id,
          } as any);
          const item = ageing.items?.[0];
          rows.push({
            name: c.name,
            code: c.customerCode,
            status: readableStatus(c.status),
            owesNow: item?.total || 0,
            overdue: item ? round(item.days30 + item.days60 + item.days90 + item.days120Plus) : 0,
            creditLimit: c.creditLimit,
            paymentTerms: c.paymentTerms,
          });
        }
        return {
          currency: b.currency,
          count: rows.length,
          customers: rows,
          links: customers
            .slice(0, 2)
            .flatMap((c) => link(ctx, c.name, `/dashboard/customers/${c.id}`, 'customers.view')),
        };
      }
      default:
        throw new BadRequestException(`Unknown tool: ${name}`);
    }
  }

  async permissionKeys(ctx: ToolContext): Promise<Set<string>> {
    if (!ctx.permissions)
      ctx.permissions =
        (await userPermissionKeys(this.prisma, ctx.businessId, ctx.userId)) ?? new Set();
    return ctx.permissions;
  }

  /** Tool names this user may run; the assistant never sees or runs the others. */
  async allowedTools(ctx: ToolContext): Promise<Set<string>> {
    const keys = await this.permissionKeys(ctx);
    return new Set(
      Object.entries(TOOL_PERMISSIONS)
        .filter(([, required]) => !required.length || required.some((key) => keys.has(key)))
        .map(([name]) => name),
    );
  }

  async execute(name: string, ctx: ToolContext, args: Record<string, any>): Promise<unknown> {
    const required = TOOL_PERMISSIONS[name];
    if (!required) throw new BadRequestException(`Unknown tool: ${name}`);
    if (!(await this.allowedTools(ctx)).has(name))
      throw new ForbiddenException(permissionDeniedMessage(required));
    const tool = TOOLS.find((t) => t.name === name);
    if (tool?.run) return tool.run(this.prisma, ctx, args || {});
    return this.runService(name, ctx, args || {});
  }
}
