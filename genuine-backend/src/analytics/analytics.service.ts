import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { deflateRawSync } from 'node:zlib';
import {
  AnalyticsGroup,
  ComparisonFilterDto,
  CustomerAnalyticsFilterDto,
  DashboardFilterDto,
  ExportFilterDto,
  ForecastFilterDto,
  KPIFilterDto,
  PeriodFilterDto,
  ProductPerformanceFilterDto,
  SalesByChannelFilterDto,
  SupplierAnalyticsFilterDto,
  TrendAnalysisFilterDto,
  TrendPoint,
} from './dto';
import { PrismaService } from '../database/prisma.service';
import { PaymentsService } from '../payments/payments.service';
import { InventoryService } from '../inventory/inventory.service';
import {
  businessDayBounds,
  businessLocalDay,
  isRealCalendarDay,
} from '../common/utils/accounting-period.util';
import {
  formatBusinessDateTime,
  withBusinessDates,
} from '../common/utils/business-date-format.util';
import { textWidth, wrapByWidth } from '../common/utils/pdf-text.util';

const MONEY_EPSILON = 1e-8;
/** KPIs where a fall is good news (spending, cost and money still owed). */
const LOWER_IS_BETTER = /expense|cost of goods|cogs|payable|receivable/i;
const RECOGNIZED_INVOICE_STATUSES = ['ISSUED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE'];
const RECOGNIZED_RETURN_STATUSES = ['RECEIVED', 'COMPLETED'];
const RECOGNIZED_EXPENSE_STATUSES = ['APPROVED', 'PAID'];
const ACTIVE_PAYMENT_STATUSES = ['RECORDED', 'VERIFIED', 'RECONCILED', 'COMPLETED'];

/** Report window. Calendar math (days, weeks, months, buckets) uses the business time zone. */
type DateRange = {
  startDate: Date;
  endDate: Date;
  periodName: string;
  weekStartsOn?: string;
  timeZone?: string;
};
type ReportContext = { range: DateRange; currency: string };

const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

const percentChange = (current: number, previous: number): number | null => {
  if (Math.abs(previous) < MONEY_EPSILON) return Math.abs(current) < MONEY_EPSILON ? 0 : null;
  return round(((current - previous) / Math.abs(previous)) * 100);
};

/**
 * Revenue excludes sales tax everywhere (owner decision, Phase 11), matching the income
 * statement's `netSalesAndTax`: an invoice counts its total less tax, and a return (priced
 * from the invoice total) removes the invoice's tax share from the returned amount.
 */
type TaxedInvoice = { totalAmount: number; taxAmount?: number | null };
const taxShare = (invoice?: TaxedInvoice | null) =>
  invoice && invoice.totalAmount > 0 ? (invoice.taxAmount || 0) / invoice.totalAmount : 0;
const invoiceNet = (invoice: TaxedInvoice) => invoice.totalAmount - (invoice.taxAmount || 0);
const returnNet = (amount: number, invoice?: TaxedInvoice | null) =>
  amount * (1 - taxShare(invoice));

const trend = (current: number, previous: number): 'UP' | 'DOWN' | 'FLAT' =>
  current > previous + MONEY_EPSILON ? 'UP' : current < previous - MONEY_EPSILON ? 'DOWN' : 'FLAT';

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly inventory: InventoryService,
  ) {}

  async getExecutiveDashboard(businessId: string, filter: DashboardFilterDto) {
    const { range, currency } = await this.context(businessId, filter);
    const previous = this.previousRange(range);
    const [
      statement,
      previousStatement,
      balance,
      previousBalance,
      valuation,
      invoices,
      previousInvoiceCount,
      purchaseOrders,
      previousPurchaseOrders,
    ] = await Promise.all([
      this.payments.getIncomeStatement(businessId, this.asFinancialFilter(range)),
      this.payments.getIncomeStatement(businessId, this.asFinancialFilter(previous)),
      this.payments.getFinancialSummary(businessId, { dateAs: range.endDate.toISOString() }),
      this.payments.getFinancialSummary(businessId, { dateAs: previous.endDate.toISOString() }),
      this.inventory.getStockValuationReport(businessId, '', { page: 1, limit: 100 }),
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          status: { in: RECOGNIZED_INVOICE_STATUSES },
          issuedDate: { gte: range.startDate, lte: range.endDate },
        },
        select: { id: true, totalAmount: true },
      }),
      this.prisma.salesInvoice.count({
        where: {
          businessId,
          status: { in: RECOGNIZED_INVOICE_STATUSES },
          issuedDate: { gte: previous.startDate, lte: previous.endDate },
        },
      }),
      this.prisma.purchaseOrder.aggregate({
        where: {
          businessId,
          status: { notIn: ['DRAFT', 'CANCELLED'] },
          orderDate: { gte: range.startDate, lte: range.endDate },
        },
        _sum: { totalAmount: true },
      }),
      this.prisma.purchaseOrder.aggregate({
        where: {
          businessId,
          status: { notIn: ['DRAFT', 'CANCELLED'] },
          orderDate: { gte: previous.startDate, lte: previous.endDate },
        },
        _sum: { totalAmount: true },
      }),
    ]);

    const salesTrend = await this.series(businessId, 'REVENUE', range, filter.groupBy || 'MONTHLY');
    const expenseTrend = await this.series(
      businessId,
      'EXPENSES',
      range,
      filter.groupBy || 'MONTHLY',
    );
    const cashFlow = await this.payments.getCashFlowReport(businessId, {
      dateFrom: range.startDate.toISOString(),
      dateTo: range.endDate.toISOString(),
      groupBy: this.financialGroup(filter.groupBy || 'MONTHLY'),
    });
    const [products, customers, kpis] = await Promise.all([
      this.getProductPerformance(businessId, {
        dateFrom: range.startDate.toISOString(),
        dateTo: range.endDate.toISOString(),
        page: 1,
        limit: 5,
        sortBy: 'REVENUE',
      }),
      this.getCustomerAnalytics(businessId, {
        dateFrom: range.startDate.toISOString(),
        dateTo: range.endDate.toISOString(),
        page: 1,
        limit: 5,
        segmentBy: 'REVENUE',
      }),
      this.calculateKpis(businessId, range, currency, 'ALL'),
    ]);

    const summary = {
      totalRevenue: this.metric(
        'Total Revenue',
        statement.revenue,
        currency,
        previousStatement.revenue,
      ),
      totalExpenses: this.metric(
        'Recognized Expenses',
        statement.operatingExpenses,
        currency,
        previousStatement.operatingExpenses,
      ),
      totalProfit: this.metric(
        'Net Profit',
        statement.netIncome,
        currency,
        previousStatement.netIncome,
      ),
      profitMargin: this.metric(
        'Net Profit Margin',
        statement.netMarginPercentage,
        '%',
        previousStatement.netMarginPercentage,
      ),
      totalSales: this.metric('Invoices Issued', invoices.length, 'Invoices', previousInvoiceCount),
      totalPurchases: this.metric(
        'Non-draft Purchase Orders',
        round(purchaseOrders._sum.totalAmount || 0),
        currency,
        round(previousPurchaseOrders._sum.totalAmount || 0),
      ),
      cashOnHand: this.metric(
        'Net Cash Position',
        balance.cashOnHand,
        currency,
        previousBalance.cashOnHand,
      ),
      outstandingReceivables: this.metric(
        'Outstanding Receivables',
        balance.totalReceivables,
        currency,
        previousBalance.totalReceivables,
      ),
      outstandingPayables: this.metric(
        'Outstanding Payables',
        balance.totalPayables,
        currency,
        previousBalance.totalPayables,
      ),
      inventoryValue: this.metric(
        'Inventory Value',
        valuation.totalValue,
        currency,
        valuation.totalValue,
        'Current inventory valuation snapshot; not compared to historical stock value.',
      ),
    };

    // Weekly buckets start on the week's first day, which can fall before the selected range
    // (a quarter starting on a Thursday): label the first bucket with the range's first day.
    const rangeStartDay = businessLocalDay(range.startDate, range.timeZone);
    const withinRange = (label: string) =>
      /^\d{4}-\d{2}-\d{2}$/.test(label) && label < rangeStartDay ? rangeStartDay : label;
    return {
      period: range.periodName,
      // The period end is already represented by the requested date range.
      // This timestamp labels when the dashboard calculation completed.
      asOf: new Date(),
      inventoryAsOf: new Date(),
      currency,
      summary,
      kpis,
      charts: {
        periods: salesTrend.map((point) => withinRange(point.period)),
        revenueVsExpenses: [
          { label: 'Revenue', data: salesTrend.map((point) => point.value) },
          { label: 'Expenses', data: expenseTrend.map((point) => point.value) },
        ],
        topProducts: {
          labels: products.data.map((product) => product.productName),
          revenue: products.data.map((product) => product.revenue),
          quantity: products.data.map((product) => product.quantity),
        },
        salesTrend: {
          labels: salesTrend.map((point) => withinRange(point.period)),
          values: salesTrend.map((p) => p.value),
        },
        cashFlow: {
          labels: cashFlow.details.map((point) => withinRange(point.date)),
          inflows: cashFlow.details.map((point) => point.inflows),
          outflows: cashFlow.details.map((point) => point.outflows),
          netFlow: cashFlow.details.map((point) => point.netFlow),
        },
        customerMetrics: {
          labels: customers.data.map((customer) => customer.customerName),
          revenue: customers.data.map((customer) => customer.totalRevenue),
          transactions: customers.data.map((customer) => customer.invoiceCount),
        },
      },
      definitions: {
        revenue:
          'Issued invoice totals excluding sales tax, less accepted customer returns (also net of tax) in the selected period; the same figure as the income statement.',
        profit:
          'Net income from the existing income statement (revenue less inventory-movement COGS and approved/paid expenses).',
        purchases:
          'Non-draft, non-cancelled purchase order totals by order date; this is procurement volume, not COGS.',
        cashPosition:
          'Cumulative active ledger inflows minus outflows through the selected as-of date.',
        inventoryValue: `Inventory service valuation using ${valuation.costingMethod}.`,
        inventoryValuationTiming:
          'Current stock snapshot as of the inventory date shown above; selected date range applies to period flows, not historical inventory valuation.',
      },
    };
  }

  async getReportSettings(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        currency: true,
        timezone: true,
        financialYear: true,
        settings: { select: { dateFormat: true, weekStartsOn: true } },
      },
    });
    if (!business) throw new NotFoundException('Business not found');
    return {
      currency: business.currency,
      timezone: business.timezone,
      financialYear: business.financialYear,
      dateFormat: business.settings?.dateFormat ?? 'DD/MM/YYYY',
      weekStartsOn: business.settings?.weekStartsOn ?? 'MONDAY',
    };
  }

  async getSalesDashboard(businessId: string, filter: DashboardFilterDto) {
    const { range, currency } = await this.context(businessId, filter);
    const invoices = await this.prisma.salesInvoice.findMany({
      where: {
        businessId,
        status: { in: RECOGNIZED_INVOICE_STATUSES },
        issuedDate: { gte: range.startDate, lte: range.endDate },
      },
      include: { customer: true, items: true },
    });
    const ids = invoices.map((invoice) => invoice.id);
    const [returnsToPeriodInvoices, periodReturns, payments] = await Promise.all([
      ids.length
        ? this.prisma.salesReturn.findMany({
            where: {
              businessId,
              invoiceId: { in: ids },
              status: { in: RECOGNIZED_RETURN_STATUSES },
              returnDate: { lte: range.endDate },
            },
          })
        : Promise.resolve([]),
      this.prisma.salesReturn.findMany({
        where: {
          businessId,
          status: { in: RECOGNIZED_RETURN_STATUSES },
          returnDate: { gte: range.startDate, lte: range.endDate },
        },
        include: { items: true, invoice: { include: { customer: true } } },
      }),
      ids.length
        ? this.prisma.payment.findMany({
            where: {
              businessId,
              invoiceId: { in: ids },
              status: { in: ACTIVE_PAYMENT_STATUSES },
              paymentDate: { lte: range.endDate },
            },
          })
        : Promise.resolve([]),
    ]);
    const returnByInvoice = this.sumBy(
      returnsToPeriodInvoices,
      (row) => row.invoiceId,
      (row) => row.totalAmount,
    );
    const paidByInvoice = this.sumBy(
      payments,
      (row) => row.invoiceId!,
      (row) => row.amount,
    );
    const periodReturnAmount = periodReturns.reduce(
      (sum, row) => sum + returnNet(row.totalAmount, row.invoice),
      0,
    );
    const periodReturnQuantity = periodReturns.reduce(
      (sum, row) => sum + row.items.reduce((itemSum, item) => itemSum + item.quantity, 0),
      0,
    );
    // Revenue excludes tax; outstanding/paid/credit below use the full invoice total owed.
    const revenue = round(
      invoices.reduce((sum, row) => sum + invoiceNet(row), 0) - periodReturnAmount,
    );
    const outstanding = round(
      invoices.reduce(
        (sum, invoice) =>
          sum +
          Math.max(
            0,
            invoice.totalAmount -
              (paidByInvoice.get(invoice.id) || 0) -
              (returnByInvoice.get(invoice.id) || 0),
          ),
        0,
      ),
    );
    const customerCreditAmount = round(
      invoices.reduce((sum, invoice) => {
        const paid = paidByInvoice.get(invoice.id) || 0;
        const returned = returnByInvoice.get(invoice.id) || 0;
        return sum + Math.max(0, paid + returned - invoice.totalAmount);
      }, 0),
    );
    const totalQuantity = round(
      invoices.reduce(
        (sum, invoice) => sum + invoice.items.reduce((itemSum, item) => itemSum + item.quantity, 0),
        0,
      ) - periodReturnQuantity,
    );
    const customerRows = new Map<
      string,
      { customerId: string; customerName: string; revenue: number; invoiceCount: number }
    >();
    for (const invoice of invoices) {
      const existing = customerRows.get(invoice.customerId) || {
        customerId: invoice.customerId,
        customerName: invoice.customer.name,
        revenue: 0,
        invoiceCount: 0,
      };
      // Period returns are deducted once below, grouped by customer. Do not also
      // deduct invoice-linked returns here or the customer breakdown double-counts them.
      existing.revenue += invoiceNet(invoice);
      existing.invoiceCount += 1;
      customerRows.set(invoice.customerId, existing);
    }
    for (const returned of periodReturns) {
      const customerId = returned.customerId || returned.invoice.customerId;
      const customerName = returned.invoice.customer.name;
      const existing = customerRows.get(customerId) || {
        customerId,
        customerName,
        revenue: 0,
        invoiceCount: 0,
      };
      existing.revenue -= returnNet(returned.totalAmount, returned.invoice);
      customerRows.set(customerId, existing);
    }
    const topCustomers = [...customerRows.values()]
      .sort((a, b) => b.revenue - a.revenue || a.customerName.localeCompare(b.customerName))
      .slice(0, 5);
    return {
      period: range.periodName,
      currency,
      metrics: {
        invoiceCount: invoices.length,
        revenue,
        quantitySold: totalQuantity,
        averageOrderValue: invoices.length ? round(revenue / invoices.length) : 0,
        paidAmount: round([...paidByInvoice.values()].reduce((sum, value) => sum + value, 0)),
        outstandingAmount: outstanding,
        customerCreditAmount,
        unpaidInvoiceCount: invoices.filter(
          (invoice) =>
            invoice.totalAmount -
              (paidByInvoice.get(invoice.id) || 0) -
              (returnByInvoice.get(invoice.id) || 0) >
            MONEY_EPSILON,
        ).length,
      },
      topCustomers,
    };
  }

  async getOutstandingReceivables(businessId: string) {
    const [business, invoices] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: businessId }, select: { currency: true } }),
      this.prisma.salesInvoice.findMany({
        where: { businessId, status: { in: RECOGNIZED_INVOICE_STATUSES } },
        include: {
          customer: { select: { id: true, name: true, customerCode: true } },
          payments: {
            where: { status: { in: ACTIVE_PAYMENT_STATUSES } },
            select: { amount: true },
          },
          returns: {
            where: { status: { in: RECOGNIZED_RETURN_STATUSES } },
            select: { totalAmount: true },
          },
        },
        orderBy: [{ dueDate: 'asc' }, { invoiceDate: 'asc' }],
      }),
    ]);
    if (!business) throw new NotFoundException('Business not found');
    const asOf = new Date();
    const rows = invoices.flatMap((invoice) => {
      const paid = round(invoice.payments.reduce((sum, payment) => sum + payment.amount, 0));
      const credits = round(invoice.returns.reduce((sum, ret) => sum + ret.totalAmount, 0));
      const balance = round(Math.max(0, invoice.totalAmount - paid - credits));
      if (balance <= MONEY_EPSILON) return [];
      const daysOverdue =
        invoice.dueDate && invoice.dueDate < asOf
          ? Math.floor((asOf.getTime() - invoice.dueDate.getTime()) / 86_400_000)
          : 0;
      return [
        {
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          customerId: invoice.customer.id,
          customerName: invoice.customer.name,
          customerCode: invoice.customer.customerCode,
          invoiceDate: invoice.invoiceDate,
          dueDate: invoice.dueDate,
          totalAmount: invoice.totalAmount,
          totalPaid: paid,
          returnCredits: credits,
          balance,
          daysOverdue,
        },
      ];
    });
    const groups = new Map<
      string,
      {
        customerId: string;
        customerName: string;
        customerCode: string;
        balance: number;
        invoiceCount: number;
        invoices: typeof rows;
      }
    >();
    for (const row of rows) {
      const customer = groups.get(row.customerId) || {
        customerId: row.customerId,
        customerName: row.customerName,
        customerCode: row.customerCode,
        balance: 0,
        invoiceCount: 0,
        invoices: [],
      };
      customer.balance = round(customer.balance + row.balance);
      customer.invoiceCount += 1;
      customer.invoices.push(row);
      groups.set(row.customerId, customer);
    }
    const customers = [...groups.values()].sort(
      (a, b) => b.balance - a.balance || a.customerName.localeCompare(b.customerName),
    );
    return {
      asOf,
      currency: business.currency,
      totalOutstanding: round(rows.reduce((sum, row) => sum + row.balance, 0)),
      invoiceCount: rows.length,
      customerCount: customers.length,
      customers,
      definition:
        'Unpaid balances (tax included) of issued invoices only. Total receivables on the financial summary, executive dashboard and KPIs also include customer opening balances and net off customer credits.',
    };
  }

  async getInventoryDashboard(
    businessId: string,
    filter: DashboardFilterDto,
    includeAllLowStock = false,
  ) {
    const range = await this.getDateRange(businessId, filter);
    const [valuation, lowStock, movements, products, stockRows, business] = await Promise.all([
      this.inventory.getStockValuationReport(businessId, '', { page: 1, limit: 100 }),
      this.inventory.getLowStockReport(businessId, '', {
        page: 1,
        limit: includeAllLowStock ? 10000 : 10,
        type: 'BOTH',
      }),
      this.prisma.inventoryMovement.findMany({
        where: {
          businessId,
          createdAt: { gte: range.startDate, lte: range.endDate },
          type: { in: ['SALE', 'SALE_REVERSAL', 'CUSTOMER_RETURN'] },
        },
        include: { product: { select: { id: true, name: true, sku: true } } },
      }),
      this.prisma.product.findMany({
        where: { businessId, status: 'ACTIVE' },
        select: { id: true },
      }),
      this.prisma.stockBalance.findMany({
        where: { location: { businessId } },
        select: { productId: true, locationId: true, quantity: true },
      }),
      this.businessInfo(businessId),
    ]);
    const topMap = new Map<
      string,
      { productId: string; name: string; sku: string; quantity: number }
    >();
    for (const movement of movements) {
      const row = topMap.get(movement.productId) || {
        productId: movement.productId,
        name: movement.product.name,
        sku: movement.product.sku,
        quantity: 0,
      };
      const movedQuantity = Math.abs(movement.quantity);
      row.quantity += movement.type === 'SALE' ? movedQuantity : -movedQuantity;
      topMap.set(movement.productId, row);
    }
    if (includeAllLowStock && lowStock.total > 10000)
      throw new BadRequestException(
        'Inventory export exceeds 10,000 low-stock rows; use the inventory detail report to narrow the results',
      );
    return {
      period: range.periodName,
      asOf: new Date(),
      currency: business.currency,
      metrics: {
        activeProducts: products.length,
        stockKeepingUnitsWithStock: new Set(
          stockRows.filter((row) => Number(row.quantity) > 0).map((row) => row.productId),
        ).size,
        totalQuantity: round(stockRows.reduce((sum, row) => sum + row.quantity, 0)),
        inventoryValue: valuation.totalValue,
        lowStockCount: lowStock.total,
        locationCount: new Set(
          stockRows.filter((row) => Number(row.quantity) > 0).map((row) => row.locationId),
        ).size,
      },
      costingMethod: valuation.costingMethod,
      lowStockItems: lowStock.data,
      topMovingProducts: [...topMap.values()]
        .filter((item) => item.quantity > MONEY_EPSILON)
        .sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name))
        .slice(0, 5),
      definitions: {
        inventoryValue: `Current inventory valuation snapshot using ${valuation.costingMethod}; it is not historical for the selected dates.`,
        totalQuantity: 'Sum of current stock balances across business locations.',
        lowStockItems: includeAllLowStock
          ? 'All active product-location pairs at or below the configured minimum or reorder threshold; export is capped at 10,000 rows.'
          : `First ${lowStock.data.length} active product-location pairs at or below the configured minimum or reorder threshold; ${lowStock.total} total match(es).`,
        topMovingProducts:
          'Net units dispatched during the selected period after received customer returns and cancelled-sale reversals; only positive net movement is ranked.',
      },
    };
  }

  async getKPIs(businessId: string, filter: KPIFilterDto) {
    const range = await this.getDateRange(businessId, filter);
    const business = await this.businessInfo(businessId);
    return {
      category: filter.category || 'ALL',
      period: range.periodName,
      currency: business.currency,
      kpis: await this.calculateKpis(
        businessId,
        range,
        business.currency,
        filter.category || 'ALL',
      ),
    };
  }

  async getKPIDetail(businessId: string, name: string, filter: KPIFilterDto) {
    const range = await this.getDateRange(businessId, filter);
    const historyRanges = this.kpiHistoryRanges(range);
    const business = await this.businessInfo(businessId);
    const allowed = new Set([
      'Total Revenue',
      'Invoice Count',
      'Average Invoice Value',
      'Units Sold',
      'Cost of Goods Sold',
      'Gross Profit',
      'Recognized Expenses',
      'Net Profit',
      'Net Profit Margin',
      'Inventory Turnover',
      'Outstanding Receivables',
      'Outstanding Payables',
      'Net Cash Position',
      'Revenue Growth',
    ]);
    if (!allowed.has(name)) throw new NotFoundException('KPI not found');
    const history: Array<{ period: string; date: Date; value: number | null }> = [];
    for (const historyRange of historyRanges) {
      const metrics = await this.calculateKpis(businessId, historyRange, business.currency, 'ALL');
      const point = metrics.find((metric) => metric.name === name);
      if (point)
        history.push({
          period: historyRange.periodName,
          date: historyRange.endDate,
          value: point.value,
        });
    }
    const metric = (await this.calculateKpis(businessId, range, business.currency, 'ALL')).find(
      (item) => item.name === name,
    )!;
    history.push({ period: range.periodName, date: range.endDate, value: metric.value });
    const previous = history[history.length - 2]?.value ?? 0;
    return {
      ...metric,
      currentValue: metric.value,
      // Revenue Growth has no value without a baseline; never compute a change from null.
      changePercent:
        metric.value === null || previous === null ? null : percentChange(metric.value, previous),
      history,
      description: metric.formula,
    };
  }

  async analyzeTrends(businessId: string, filter: TrendAnalysisFilterDto) {
    const groupBy = filter.groupBy || 'MONTHLY';
    const [range, business] = await Promise.all([
      this.trendRange(businessId, filter, groupBy, filter.periods || 12),
      this.businessInfo(businessId),
    ]);
    const points = await this.series(businessId, filter.metric, range, groupBy);
    const values = points.map((point) => point.value);
    const regression = this.regression(values);
    const projection = Array.from({ length: 3 }, (_, index) => {
      const date = this.addBucket(
        this.floorBucket(range.endDate, groupBy, range.weekStartsOn, range.timeZone),
        groupBy,
        index + 1,
        range.timeZone,
      );
      return {
        period: this.bucketLabel(date, groupBy, range.timeZone),
        date,
        // Like the forecast: only profit may be projected below zero.
        value: round(
          filter.metric === 'PROFIT'
            ? regression.slope * (values.length + index) + regression.intercept
            : Math.max(0, regression.slope * (values.length + index) + regression.intercept),
        ),
      };
    });
    const mean = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
    const variance = values.length
      ? values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length
      : 0;
    return {
      metric: filter.metric,
      currency: business.currency,
      unit:
        filter.metric === 'SALES_QUANTITY' ||
        filter.metric === 'CUSTOMER_COUNT' ||
        filter.metric === 'INVENTORY'
          ? 'Units'
          : 'Currency',
      startDate: range.startDate,
      endDate: range.endDate,
      groupBy,
      data: points,
      trendLine: { ...regression, projection },
      volatility: round(Math.sqrt(variance)),
      minValue: values.length ? Math.min(...values) : 0,
      maxValue: values.length ? Math.max(...values) : 0,
      averageValue: round(mean),
      forecastConfidence: round(Math.max(0, Math.min(1, regression.rSquared))),
      forecastConfidenceBasis:
        'R-squared of the historical least-squares trend; a fit indicator, not a statistical guarantee.',
    };
  }

  async forecastMetric(businessId: string, filter: ForecastFilterDto) {
    const horizon = filter.periods || 6;
    const [range, business] = await Promise.all([
      this.trendRange(businessId, filter, 'MONTHLY', 24),
      this.businessInfo(businessId),
    ]);
    const points = await this.series(businessId, filter.metric, range, 'MONTHLY');
    const values = points.map((point) => point.value);
    if (values.length < 3) {
      throw new BadRequestException(
        'At least three monthly historical periods are required to calculate a forecast',
      );
    }
    const method = filter.method || 'SIMPLE_LINEAR';
    const regression = this.regression(values);
    const fitted = values.map((_, index) => regression.slope * index + regression.intercept);
    const rmse = Math.sqrt(
      values.reduce((sum, value, index) => sum + (value - fitted[index]) ** 2, 0) / values.length,
    );
    let predicted: number[];
    let intervalError = rmse;
    if (method === 'SIMPLE_LINEAR') {
      predicted = Array.from(
        { length: horizon },
        (_, index) => regression.slope * (values.length + index) + regression.intercept,
      );
    } else if (method === 'EXPONENTIAL_SMOOTHING') {
      const alpha = 0.3;
      let level = values[0];
      let residualSquares = 0;
      for (let index = 1; index < values.length; index += 1) {
        residualSquares += (values[index] - level) ** 2;
        level = alpha * values[index] + (1 - alpha) * level;
      }
      predicted = Array(horizon).fill(level);
      if (values.length > 1) intervalError = Math.sqrt(residualSquares / (values.length - 1));
    } else {
      const window = Math.min(3, values.length);
      const sample = values.slice(-window);
      let residualSquares = 0;
      let residualCount = 0;
      for (let index = window; index < values.length; index += 1) {
        const oneStepForecast =
          values.slice(index - window, index).reduce((sum, value) => sum + value, 0) / window;
        residualSquares += (values[index] - oneStepForecast) ** 2;
        residualCount += 1;
      }
      if (residualCount) intervalError = Math.sqrt(residualSquares / residualCount);
      // A standard multi-step moving-average forecast only uses observed values.
      // Reusing each prediction as a future observation creates a false slope
      // (for example, a one-off revenue spike makes each later forecast rise).
      const moving = sample.reduce((sum, value) => sum + value, 0) / sample.length;
      predicted = Array(horizon).fill(moving);
    }
    const allowNegative = filter.metric === 'PROFIT';
    const forecast = predicted.map((raw, index) => {
      const value = allowNegative ? raw : Math.max(0, raw);
      const margin = 1.96 * intervalError * Math.sqrt(index + 1);
      const start = this.floorBucket(range.endDate, 'MONTHLY', range.weekStartsOn, range.timeZone);
      const date = this.addBucket(start, 'MONTHLY', index + 1, range.timeZone);
      return {
        period: this.bucketLabel(date, 'MONTHLY', range.timeZone),
        date,
        predicted: round(value),
        lowConfidence: round(allowNegative ? value - margin : Math.max(0, value - margin)),
        highConfidence: round(allowNegative ? value + margin : Math.max(0, value + margin)),
      };
    });
    const lastActualValue = values[values.length - 1];
    const lastPredicted = forecast[forecast.length - 1]?.predicted ?? lastActualValue;
    return {
      metric: filter.metric,
      currency: business.currency,
      unit:
        filter.metric === 'SALES_QUANTITY' || filter.metric === 'CUSTOMER_COUNT'
          ? 'Units'
          : 'Currency',
      method,
      startDate: range.startDate,
      endDate: range.endDate,
      historicalPeriods: points,
      forecast,
      accuracy: null,
      lastActualValue,
      trend: trend(lastPredicted, lastActualValue),
      seasonality: this.detectSeasonality(values),
      confidenceIntervalNote:
        'Approximate 95% interval based on historical residual error; not a guarantee. This model does not adjust for seasonality.',
    };
  }

  async getProductPerformance(businessId: string, filter: ProductPerformanceFilterDto) {
    const [range, business] = await Promise.all([
      this.getDateRange(businessId, filter),
      this.businessInfo(businessId),
    ]);
    if (filter.categoryId) {
      const category = await this.prisma.category.findFirst({
        where: { id: filter.categoryId, businessId },
        select: { id: true },
      });
      if (!category) throw new NotFoundException('Product category not found');
    }
    const inventoryAsOf = new Date();
    const [invoices, returns, movements, stockRows, periodStockChanges, laterStockChanges] =
      await Promise.all([
        this.prisma.salesInvoice.findMany({
          where: {
            businessId,
            status: { in: RECOGNIZED_INVOICE_STATUSES },
            issuedDate: { gte: range.startDate, lte: range.endDate },
          },
          include: {
            items: {
              include: {
                product: { include: { category: true, defaultUnit: { select: { name: true } } } },
              },
            },
          },
        }),
        this.prisma.salesReturn.findMany({
          where: {
            businessId,
            status: { in: RECOGNIZED_RETURN_STATUSES },
            returnDate: { gte: range.startDate, lte: range.endDate },
          },
          include: { items: true, invoice: { select: { totalAmount: true, taxAmount: true } } },
        }),
        this.prisma.inventoryMovement.findMany({
          where: {
            businessId,
            createdAt: { gte: range.startDate, lte: range.endDate },
            type: { in: ['SALE', 'SALE_REVERSAL', 'CUSTOMER_RETURN'] },
          },
          include: { product: { select: { buyingPrice: true } } },
        }),
        this.prisma.stockBalance.findMany({ where: { location: { businessId } } }),
        this.prisma.inventoryMovement.groupBy({
          by: ['productId'],
          where: { businessId, createdAt: { gte: range.startDate, lte: range.endDate } },
          _sum: { quantity: true },
        }),
        this.prisma.inventoryMovement.groupBy({
          by: ['productId'],
          where: { businessId, createdAt: { gt: range.endDate } },
          _sum: { quantity: true },
        }),
      ]);
    type ProductRow = {
      productId: string;
      productName: string;
      productSku: string;
      categoryId: string;
      categoryName: string;
      unit: string;
      quantity: number;
      revenue: number;
      cogs: number;
      currentStock: number;
      buyingPrice: number;
    };
    const byProduct = new Map<string, ProductRow>();
    const ensureProduct = (product: any): ProductRow => {
      const row = byProduct.get(product.id) || {
        productId: product.id,
        productName: product.name,
        productSku: product.sku,
        categoryId: product.categoryId,
        categoryName: product.category?.name || 'Uncategorized',
        unit: product.defaultUnit?.name || 'Units',
        quantity: 0,
        revenue: 0,
        cogs: 0,
        currentStock: 0,
        buyingPrice: product.buyingPrice,
      };
      byProduct.set(product.id, row);
      return row;
    };
    for (const invoice of invoices) {
      const lineSubtotal = invoice.items.reduce((sum, item) => sum + Number(item.total || 0), 0);
      // Invoice-level discounts must be allocated to products so product revenue
      // reconciles to net invoice sales instead of overstating the sales mix.
      const invoiceDiscount = Math.min(
        Math.max(0, Number(invoice.discountAmount || 0)),
        lineSubtotal,
      );
      let discountRemaining = round(invoiceDiscount);
      for (const [index, item] of invoice.items.entries()) {
        const row = ensureProduct(item.product);
        row.quantity += item.quantity;
        const itemTotal = Number(item.total || 0);
        const discountShare =
          index === invoice.items.length - 1
            ? discountRemaining
            : lineSubtotal > MONEY_EPSILON
              ? round(invoiceDiscount * (itemTotal / lineSubtotal))
              : 0;
        discountRemaining = round(discountRemaining - discountShare);
        row.revenue += itemTotal - discountShare;
      }
    }
    const returnedProductIds = [
      ...new Set(
        returns.flatMap((customerReturn) => customerReturn.items.map((item) => item.productId)),
      ),
    ];
    const productIds = [...new Set([...byProduct.keys(), ...returnedProductIds])];
    const productMap = productIds.length
      ? new Map(
          (
            await this.prisma.product.findMany({
              where: { businessId, id: { in: productIds } },
              include: { category: true, defaultUnit: { select: { name: true } } },
            })
          ).map((product) => [product.id, product]),
        )
      : new Map();
    for (const productId of returnedProductIds) {
      const product = productMap.get(productId);
      if (product) ensureProduct(product);
    }
    for (const movement of movements) {
      const product = productMap.get(movement.productId);
      if (!product) continue;
      const row = ensureProduct(product);
      const unitCost = movement.unitCost ?? product.buyingPrice;
      if (movement.type === 'SALE') row.cogs += Math.abs(movement.quantity) * unitCost;
      else row.cogs -= Math.abs(movement.quantity) * unitCost;
    }
    const returnedByProduct = new Map<string, { quantity: number; amount: number }>();
    for (const customerReturn of returns) {
      for (const item of customerReturn.items) {
        const current = returnedByProduct.get(item.productId) || { quantity: 0, amount: 0 };
        current.quantity += item.quantity;
        // Return lines are priced from the taxed invoice total; product revenue is pre-tax.
        current.amount += returnNet(item.total, customerReturn.invoice);
        returnedByProduct.set(item.productId, current);
      }
    }
    for (const [id, balance] of byProduct) {
      balance.currentStock = stockRows
        .filter((stock) => stock.productId === id)
        .reduce((sum, stock) => sum + stock.quantity, 0);
      const returned = returnedByProduct.get(id);
      if (returned) {
        balance.quantity -= returned.quantity;
        balance.revenue -= returned.amount;
      }
    }
    const rangeDays = Math.max(
      1,
      Math.ceil((range.endDate.getTime() - range.startDate.getTime() + 1) / 86400000),
    );
    const periodStockChangeByProduct = new Map(
      periodStockChanges.map((row) => [row.productId, Number(row._sum.quantity || 0)]),
    );
    const laterStockChangeByProduct = new Map(
      laterStockChanges.map((row) => [row.productId, Number(row._sum.quantity || 0)]),
    );
    const results = [...byProduct.values()]
      .filter((row) => !filter.categoryId || row.categoryId === filter.categoryId)
      .map((row) => {
        const revenue = round(row.revenue);
        // A return posted in this period can reverse COGS from an earlier
        // period, so a negative net COGS is valid and must not be clipped.
        const cogs = round(row.cogs);
        const profit = round(revenue - cogs);
        // Rebuild the selected-period closing stock from today's balance and
        // signed movements posted after the report window, then derive opening
        // stock from all signed movements in the window. This keeps old reports
        // from using today's on-hand quantity as their historical denominator.
        const closingStock = row.currentStock - (laterStockChangeByProduct.get(row.productId) || 0);
        const openingStock = closingStock - (periodStockChangeByProduct.get(row.productId) || 0);
        const averageStock = Math.max(
          0,
          (Math.max(0, openingStock) + Math.max(0, closingStock)) / 2,
        );
        const rawTurnover =
          averageStock > MONEY_EPSILON ? Math.max(0, row.quantity) / averageStock : null;
        const turnover = rawTurnover === null ? null : round(rawTurnover);
        return {
          productId: row.productId,
          productName: row.productName,
          productSku: row.productSku,
          categoryId: row.categoryId,
          categoryName: row.categoryName,
          currentStock: round(row.currentStock),
          quantity: round(row.quantity),
          revenue,
          cogs,
          profit,
          marginPercent: revenue > MONEY_EPSILON ? round((profit / revenue) * 100) : null,
          inventoryTurnover: turnover,
          estimatedDaysOfInventory:
            rawTurnover && rawTurnover > 0 ? round(rangeDays / rawTurnover) : null,
          unit: row.unit,
        };
      });
    const sortBy = filter.sortBy || 'REVENUE';
    const sortKey: Record<string, keyof (typeof results)[number]> = {
      REVENUE: 'revenue',
      QUANTITY: 'quantity',
      PROFIT: 'profit',
      MARGIN: 'marginPercent',
    };
    results.sort(
      (a, b) =>
        Number(b[sortKey[sortBy]]) - Number(a[sortKey[sortBy]]) ||
        a.productName.localeCompare(b.productName),
    );
    return {
      ...this.paginate(results, filter.page || 1, filter.limit || 20),
      period: range.periodName,
      currency: business.currency,
      inventoryAsOf: inventoryAsOf.toISOString(),
      definitions: {
        revenue:
          'Recognized invoice item sales, less allocated invoice discounts and accepted return lines (net of their tax share); excludes tax, so product totals add up to net revenue.',
        quantity:
          'Issued invoice quantities less accepted return quantities in the selected period.',
        cogs: 'Net product cost from inventory sale, reversal and customer-return movements in the selected period.',
        profit:
          'Product revenue less net cost of goods sold; margin is profit divided by product revenue.',
        currentStock:
          'Live stock quantity across all business locations as of inventoryAsOf; it is not a historical stock figure for the selected period.',
        inventoryTurnover:
          'Net units sold divided by average stock quantity for the selected period; opening and closing quantities are reconstructed from signed inventory movements.',
        estimatedDaysOfInventory:
          'Selected period length divided by unrounded inventory turnover; a sales-rate estimate, not a forecast.',
        catalogLabels:
          'Product name, SKU, category and unit are current catalog labels; invoice lines do not store transaction-time catalog label snapshots.',
      },
    };
  }

  async getCustomerAnalytics(businessId: string, filter: CustomerAnalyticsFilterDto) {
    const [range, business] = await Promise.all([
      this.getDateRange(businessId, filter),
      this.businessInfo(businessId),
    ]);
    const customers = await this.prisma.customer.findMany({
      where: { businessId, isActive: true },
    });
    const [invoices, historicalInvoices, periodReturns] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          customerId: { in: customers.map((customer) => customer.id) },
          status: { in: RECOGNIZED_INVOICE_STATUSES },
          issuedDate: { gte: range.startDate, lte: range.endDate },
        },
        select: { customerId: true, totalAmount: true, taxAmount: true, issuedDate: true },
      }),
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          customerId: { in: customers.map((customer) => customer.id) },
          status: { in: RECOGNIZED_INVOICE_STATUSES },
          issuedDate: { lte: range.endDate },
        },
        select: { customerId: true, issuedDate: true },
        orderBy: { issuedDate: 'desc' },
      }),
      this.prisma.salesReturn.findMany({
        where: {
          businessId,
          status: { in: RECOGNIZED_RETURN_STATUSES },
          returnDate: { gte: range.startDate, lte: range.endDate },
          invoice: { customerId: { in: customers.map((customer) => customer.id) } },
        },
        include: { invoice: { select: { customerId: true, totalAmount: true, taxAmount: true } } },
      }),
    ]);
    const byCustomer = new Map<string, { revenue: number; count: number; latest: Date | null }>();
    for (const invoice of historicalInvoices) {
      const state = byCustomer.get(invoice.customerId) || {
        revenue: 0,
        count: 0,
        latest: invoice.issuedDate,
      };
      if (invoice.issuedDate && (!state.latest || invoice.issuedDate > state.latest))
        state.latest = invoice.issuedDate;
      byCustomer.set(invoice.customerId, state);
    }
    for (const invoice of invoices) {
      const state = byCustomer.get(invoice.customerId) || { revenue: 0, count: 0, latest: null };
      state.revenue += invoiceNet(invoice);
      state.count += 1;
      byCustomer.set(invoice.customerId, state);
    }
    for (const returned of periodReturns) {
      const customerId = returned.customerId || returned.invoice.customerId;
      const state = byCustomer.get(customerId) || { revenue: 0, count: 0, latest: null };
      state.revenue -= returnNet(returned.totalAmount, returned.invoice);
      byCustomer.set(customerId, state);
    }
    // Rank against every active account, including customers with no history;
    // otherwise new/never-purchased customers disappear from the denominator.
    const revenueRanks = customers
      .map((customer) => byCustomer.get(customer.id)?.revenue || 0)
      .sort((a, b) => a - b);
    const countRanks = customers
      .map((customer) => byCustomer.get(customer.id)?.count || 0)
      .sort((a, b) => a - b);
    const now = range.endDate;
    const segments = customers.flatMap((customer) => {
      const state = byCustomer.get(customer.id);
      const totalRevenue = round(state?.revenue || 0);
      const transactionCount = state?.count || 0;
      const lastPurchaseDate = state?.latest || null;
      const daysInactive = lastPurchaseDate
        ? Math.max(0, Math.floor((now.getTime() - lastPurchaseDate.getTime()) / 86400000))
        : null;
      const spendPercentile = this.percentile(revenueRanks, totalRevenue);
      const frequencyPercentile = this.percentile(countRanks, transactionCount);
      const recencyScore =
        daysInactive === null ? 0 : Math.max(0, 100 - (daysInactive / 180) * 100);
      const loyaltyScore = lastPurchaseDate
        ? round(spendPercentile * 0.5 + frequencyPercentile * 0.3 + recencyScore * 0.2)
        : 0;
      const segment =
        daysInactive === null || daysInactive > 180
          ? 'INACTIVE'
          : daysInactive > 90
            ? 'AT_RISK'
            : loyaltyScore >= 80
              ? 'VIP'
              : 'REGULAR';
      return [
        {
          customerId: customer.id,
          customerName: customer.name,
          customerCode: customer.customerCode,
          customerType: customer.customerType,
          totalRevenue,
          invoiceCount: transactionCount,
          averageOrderValue: transactionCount ? round(totalRevenue / transactionCount) : null,
          lastPurchaseDate,
          daysInactive,
          loyaltyScore,
          segment,
        },
      ];
    });
    const field: Record<string, (item: (typeof segments)[number]) => number> = {
      REVENUE: (item) => item.totalRevenue,
      FREQUENCY: (item) => item.invoiceCount,
      LOYALTY: (item) => item.loyaltyScore,
      RECENCY: (item) => -(item.daysInactive ?? Number.MAX_SAFE_INTEGER),
    };
    const sort = field[filter.segmentBy || 'REVENUE'];
    segments.sort((a, b) => sort(b) - sort(a) || a.customerName.localeCompare(b.customerName));
    return {
      ...this.paginate(segments, filter.page || 1, filter.limit || 20),
      currency: business.currency,
      period: range.periodName,
      asOf: range.endDate.toISOString(),
      segmentBy: filter.segmentBy || 'REVENUE',
      definitions: {
        totalRevenue:
          'Selected-period issued invoice totals excluding sales tax, less accepted customer returns (net of tax) dated in the selected period; customer totals add up to net revenue. A return can make period revenue negative even when there are no invoices in the period.',
        invoiceCount:
          'Count of recognized invoices issued during the selected period; returns do not reduce invoice count.',
        averageOrderValue:
          'Selected-period net customer revenue divided by selected-period invoice count; unavailable when there are no invoices.',
        lastPurchaseDate:
          'Latest recognized invoice issue date on or before the selected end date; accepted return dates are not purchase dates.',
        daysInactive:
          'Whole calendar-day difference between selected end date and the last purchase date; customers without a recognized purchase have no value.',
        loyaltyScore:
          'Heuristic score: 50% selected-period revenue midrank percentile + 30% selected-period invoice-count midrank percentile + 20% recency score declining linearly over 180 days. Zero/negative spend and zero invoices contribute no percentile points; customers with no purchase history score 0. It is not a financial KPI.',
        segment:
          'INACTIVE when no purchase exists or inactivity exceeds 180 days; AT_RISK above 90 days; otherwise VIP at loyalty score 80 or above, else REGULAR.',
      },
    };
  }

  async getSupplierAnalytics(businessId: string, filter: SupplierAnalyticsFilterDto) {
    const [range, business] = await Promise.all([
      this.getDateRange(businessId, filter),
      this.businessInfo(businessId),
    ]);
    const suppliers = await this.prisma.supplier.findMany({
      where: { businessId },
      include: {
        purchaseOrders: {
          where: {
            status: { notIn: ['DRAFT', 'CANCELLED'] },
            orderDate: { gte: range.startDate, lte: range.endDate },
          },
          include: {
            grns: {
              where: {
                status: { in: ['ACCEPTED', 'REJECTED'] },
                receivedDate: { lte: range.endDate },
              },
              include: { items: { include: { purchaseOrderItem: true } } },
            },
          },
        },
      },
    });
    const results = suppliers
      .flatMap((supplier) => {
        const orders = supplier.purchaseOrders;
        if (!orders.length) return [];
        let acceptedQty = 0;
        let rejectedQty = 0;
        let damagedQty = 0;
        let purchaseValue = 0;
        let onTimeQty = 0;
        let expectedDateQty = 0;
        const leadTimes: number[] = [];
        for (const order of orders) {
          const grns = order.grns.sort(
            (a, b) => a.receivedDate.getTime() - b.receivedDate.getTime(),
          );
          if (grns.length) {
            const first = grns[0];
            leadTimes.push(
              Math.max(
                0,
                Math.floor((first.receivedDate.getTime() - order.orderDate.getTime()) / 86400000),
              ),
            );
          }
          for (const grn of grns) {
            for (const item of grn.items) {
              const accepted = grn.status === 'ACCEPTED' ? item.acceptedQuantity : 0;
              const rejected =
                grn.status === 'ACCEPTED'
                  ? item.rejectedQuantity
                  : item.rejectedQuantity + item.acceptedQuantity;
              acceptedQty += accepted;
              rejectedQty += rejected;
              damagedQty += item.damageQuantity;
              const poItem = item.purchaseOrderItem;
              const netUnitPrice = poItem.quantity > 0 ? poItem.lineTotal / poItem.quantity : 0;
              purchaseValue += accepted * netUnitPrice;
              if (order.expectedDeliveryDate && accepted > 0) {
                expectedDateQty += accepted;
                if (grn.receivedDate <= order.expectedDeliveryDate) onTimeQty += accepted;
              }
            }
          }
        }
        const inspectedQty = acceptedQty + rejectedQty + damagedQty;
        const onTimeDeliveryPercent = expectedDateQty
          ? round((onTimeQty / expectedDateQty) * 100)
          : null;
        const qualityScore = inspectedQty ? round((acceptedQty / inspectedQty) * 100) : null;
        const expectedDateCoveragePercent = acceptedQty
          ? round((expectedDateQty / acceptedQty) * 100)
          : null;
        const riskLevel =
          inspectedQty === 0 || expectedDateQty < acceptedQty
            ? 'UNKNOWN'
            : (onTimeDeliveryPercent !== null && onTimeDeliveryPercent < 70) ||
                (qualityScore !== null && qualityScore < 85)
              ? 'HIGH'
              : (onTimeDeliveryPercent !== null && onTimeDeliveryPercent < 90) ||
                  (qualityScore !== null && qualityScore < 95)
                ? 'MEDIUM'
                : 'LOW';
        return [
          {
            supplierId: supplier.id,
            supplierName: supplier.name,
            supplierCode: supplier.supplierCode,
            purchaseOrderCount: orders.length,
            acceptedPurchaseValue: round(purchaseValue),
            acceptedQuantity: round(acceptedQty),
            rejectedQuantity: round(rejectedQty),
            damagedQuantity: round(damagedQty),
            onTimeDeliveryPercent,
            qualityScore,
            averageLeadTimeDays: leadTimes.length
              ? round(leadTimes.reduce((sum, days) => sum + days, 0) / leadTimes.length)
              : null,
            riskLevel,
            dataCoverage: inspectedQty
              ? expectedDateCoveragePercent !== null
                ? `GRN quality measured; expected-date coverage ${expectedDateCoveragePercent}%`
                : 'GRN quality measured; no accepted delivery date to assess'
              : 'No processed GRN by period end',
          },
        ];
      })
      .sort(
        (a, b) =>
          (b.acceptedPurchaseValue || 0) - (a.acceptedPurchaseValue || 0) ||
          a.supplierName.localeCompare(b.supplierName),
      );
    return {
      ...this.paginate(results, filter.page || 1, filter.limit || 20),
      currency: business.currency,
      period: range.periodName,
      asOf: range.endDate.toISOString(),
      definitions: {
        supplierScope:
          'All suppliers with qualifying non-draft purchase orders in the selected business and order-date range; inactive suppliers are retained for historical completeness.',
        purchaseOrderCount:
          'Non-draft, non-cancelled purchase orders with order dates in the selected range.',
        acceptedPurchaseValue:
          'Accepted GRN quantity valued at the purchase-order line amount after line discount, excluding freight, tax, and later supplier returns.',
        acceptedQuantity:
          'Quantity classified as accepted on ACCEPTED GRNs by the selected period end.',
        rejectedQuantity:
          'Rejected quantity on ACCEPTED GRNs plus accepted/rejected-classified quantity on wholly REJECTED GRNs; rejected GRNs never count as stock accepted.',
        damagedQuantity:
          'Quantity classified as damaged on processed GRNs by the selected period end.',
        onTimeDeliveryPercent:
          'Share of accepted quantity from orders with an expected delivery date that arrived on or before that date; unavailable if no eligible expected dates exist.',
        qualityScore:
          'Accepted quantity divided by accepted + rejected + damaged quantity on processed GRNs; unavailable without inspected quantity.',
        averageLeadTimeDays:
          'Average whole days from purchase-order date to first processed GRN for each order; unavailable without a processed GRN.',
        riskLevel:
          'Rule-based indicator: HIGH if on-time delivery is below 70% or quality below 85%; MEDIUM if on-time is below 90% or quality below 95%; otherwise LOW. UNKNOWN when there is no inspected quantity or expected-date coverage is incomplete.',
      },
    };
  }

  async getSalesByChannel(businessId: string, filter: SalesByChannelFilterDto) {
    const range = await this.getDateRange(businessId, filter);
    const previousRange = this.previousRange(range);
    const channelBy = filter.channelBy || 'LOCATION';
    const [current, previous] = await Promise.all([
      this.aggregateChannels(businessId, range, channelBy),
      this.aggregateChannels(businessId, previousRange, channelBy),
    ]);
    const previousByKey = new Map(previous.map((item) => [item.channelId, item]));
    return current
      .map((item) => {
        const prior = previousByKey.get(item.channelId);
        return {
          ...item,
          averageOrderValue: item.transactionCount
            ? round(item.revenue / item.transactionCount)
            : 0,
          marginPercent:
            item.revenue > MONEY_EPSILON ? round((item.profit / item.revenue) * 100) : 0,
          growthRate: percentChange(item.revenue, prior?.revenue || 0),
        };
      })
      .sort((a, b) => b.revenue - a.revenue || a.channel.localeCompare(b.channel));
  }

  async getExpenseBreakdown(businessId: string, filter: DashboardFilterDto) {
    const range = await this.getDateRange(businessId, filter);
    const previousRange = this.previousRange(range);
    const [current, previous, categories] = await Promise.all([
      this.expenseTotalsByCategory(businessId, range),
      this.expenseTotalsByCategory(businessId, previousRange),
      this.prisma.expenseCategory.findMany({ where: { businessId } }),
    ]);
    const previousById = new Map(previous.map((row) => [row.categoryId, row.amount]));
    const budgetById = new Map<string, number>();
    for (const category of categories) {
      if (category.budgetLimit == null || !category.budgetPeriod) continue;
      const periods = this.budgetWindows(range, category.budgetPeriod);
      budgetById.set(category.id, round(category.budgetLimit * periods));
    }
    const total = round(current.reduce((sum, item) => sum + item.amount, 0));
    return current
      .map((item) => {
        const budget = budgetById.get(item.categoryId);
        const variance = budget === undefined ? null : round(item.amount - budget);
        const prior = previousById.get(item.categoryId) || 0;
        return {
          categoryId: item.categoryId,
          category: item.categoryName,
          amount: item.amount,
          percentage: total ? round((item.amount / total) * 100) : 0,
          budget,
          variance,
          variancePercent:
            budget && budget > 0 && variance !== null ? round((variance / budget) * 100) : null,
          previousAmount: round(prior),
          changePercent: percentChange(item.amount, prior),
          trend: trend(item.amount, prior),
        };
      })
      .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
  }

  async comparePeriods(businessId: string, filter: ComparisonFilterDto) {
    const [first, second] = await this.comparisonRanges(businessId, filter);
    const [a, b] = await Promise.all([
      this.payments.getIncomeStatement(businessId, this.asFinancialFilter(first)),
      this.payments.getIncomeStatement(businessId, this.asFinancialFilter(second)),
    ]);
    const metrics = [
      { metric: 'Revenue', first: a.revenue, second: b.revenue, unit: 'Currency' },
      {
        metric: 'Cost of goods sold',
        first: a.costOfGoodsSold,
        second: b.costOfGoodsSold,
        unit: 'Currency',
      },
      { metric: 'Gross profit', first: a.grossProfit, second: b.grossProfit, unit: 'Currency' },
      {
        metric: 'Recognized expenses',
        first: a.operatingExpenses,
        second: b.operatingExpenses,
        unit: 'Currency',
      },
      { metric: 'Net profit', first: a.netIncome, second: b.netIncome, unit: 'Currency' },
      {
        metric: 'Net margin',
        first: a.netMarginPercentage,
        second: b.netMarginPercentage,
        unit: '%',
      },
    ];
    return {
      period1: first.periodName,
      period2: second.periodName,
      data: metrics.map((item) => {
        const difference = round(item.second - item.first);
        return {
          metric: item.metric,
          unit: item.unit,
          period1Value: round(item.first),
          period2Value: round(item.second),
          difference,
          percentChange: percentChange(item.second, item.first),
          status:
            trend(item.second, item.first) === 'UP'
              ? 'INCREASED'
              : trend(item.second, item.first) === 'DOWN'
                ? 'DECREASED'
                : 'NO_CHANGE',
        };
      }),
    };
  }

  async exportReport(businessId: string, filter: ExportFilterDto) {
    const common = {
      periodId: filter.periodId,
      dateFrom: filter.dateFrom,
      dateTo: filter.dateTo,
      groupBy: filter.groupBy,
    };
    let report: unknown;
    switch (filter.reportType) {
      case 'DASHBOARD':
        report = await this.getExecutiveDashboard(businessId, common);
        break;
      case 'SALES_DASHBOARD': {
        const groupBy = filter.groupBy || 'DAILY';
        const channelBy = filter.channelBy || 'LOCATION';
        const range = await this.getDateRange(businessId, filter);
        const [sales, channels, revenueTrend] = await Promise.all([
          this.getSalesDashboard(businessId, common),
          this.getSalesByChannel(businessId, { ...common, channelBy }),
          this.series(businessId, 'REVENUE', range, groupBy),
        ]);
        const channelLabels = {
          LOCATION: 'Location',
          SALESPERSON: 'Salesperson',
          CUSTOMER_TYPE: 'Customer type',
        } as const;
        const groupLabels = {
          DAILY: 'Daily',
          WEEKLY: 'Weekly',
          MONTHLY: 'Monthly',
          QUARTERLY: 'Quarterly',
          YEARLY: 'Yearly',
        } as const;
        report = {
          ...sales,
          channelBy: channelLabels[channelBy] || channelBy,
          groupBy: groupLabels[groupBy] || groupBy,
          salesByChannel: channels,
          revenueTrend: revenueTrend.map((point) => ({
            period: point.period,
            revenue: point.value,
          })),
        };
        break;
      }
      case 'INVENTORY_DASHBOARD':
        report = await this.getInventoryDashboard(businessId, common, true);
        break;
      case 'INCOME_STATEMENT':
        report = await this.payments.getIncomeStatement(
          businessId,
          this.asFinancialFilter(await this.getDateRange(businessId, filter)),
        );
        break;
      case 'CASH_FLOW':
        report = await this.payments.getCashFlowReport(businessId, {
          ...this.asFinancialFilter(await this.getDateRange(businessId, filter)),
          groupBy: filter.groupBy,
        });
        break;
      case 'RECEIVABLES_AGEING': {
        const range = await this.getDateRange(businessId, filter);
        report = await this.payments.getReceivablesAgeingReport(businessId, {
          dateAs: range.endDate.toISOString(),
        });
        break;
      }
      case 'PAYABLES_AGEING': {
        const range = await this.getDateRange(businessId, filter);
        report = await this.payments.getPayablesAgeingReport(businessId, {
          dateAs: range.endDate.toISOString(),
        });
        break;
      }
      case 'KPI':
        report = await this.getKPIs(businessId, { ...common, category: filter.category });
        break;
      case 'PRODUCT_PERFORMANCE': {
        const productReport = await this.getProductPerformance(businessId, {
          ...common,
          sortBy: filter.sortBy,
          page: 1,
          limit: 10000,
        });
        if (productReport.total > 10000)
          throw new BadRequestException(
            'Product export exceeds 10,000 rows; narrow the date range',
          );
        report = {
          period: productReport.period,
          currency: productReport.currency,
          total: productReport.total,
          inventoryAsOf: productReport.inventoryAsOf,
          definitions: productReport.definitions,
          products: productReport.data,
        };
        break;
      }
      case 'CUSTOMER_ANALYTICS': {
        const customerReport = await this.getCustomerAnalytics(businessId, {
          ...common,
          segmentBy: filter.segmentBy,
          page: 1,
          limit: 10000,
        });
        if (customerReport.total > 10000)
          throw new BadRequestException(
            'Customer export exceeds 10,000 rows; narrow the date range',
          );
        report = {
          period: customerReport.period,
          asOf: customerReport.asOf,
          currency: customerReport.currency,
          total: customerReport.total,
          segmentBy: customerReport.segmentBy,
          definitions: customerReport.definitions,
          customers: customerReport.data,
        };
        break;
      }
      case 'SUPPLIER_ANALYTICS': {
        const supplierReport = await this.getSupplierAnalytics(businessId, {
          ...common,
          page: 1,
          limit: 10000,
        });
        if (supplierReport.total > 10000)
          throw new BadRequestException(
            'Supplier export exceeds 10,000 rows; narrow the date range',
          );
        report = {
          period: supplierReport.period,
          asOf: supplierReport.asOf,
          currency: supplierReport.currency,
          total: supplierReport.total,
          definitions: supplierReport.definitions,
          suppliers:
            filter.format === 'JSON'
              ? supplierReport.data
              : supplierReport.data.map((supplier) =>
                  Object.fromEntries(
                    Object.entries(supplier).filter(([key]) => key !== 'supplierId'),
                  ),
                ),
        };
        break;
      }
      case 'SALES_BY_CHANNEL':
        report = await this.getSalesByChannel(businessId, {
          ...common,
          channelBy: filter.channelBy,
        });
        break;
      case 'EXPENSE_BREAKDOWN':
        report = await this.getExpenseBreakdown(businessId, common);
        break;
      case 'TREND_ANALYSIS':
        report = await this.analyzeTrends(businessId, {
          ...common,
          metric: filter.metric || 'REVENUE',
          periods: filter.periods || 12,
        });
        break;
      case 'FORECAST':
        report = await this.forecastMetric(businessId, {
          metric: filter.metric || 'REVENUE',
          method: filter.method,
          periods: filter.periods || 3,
        });
        break;
      case 'TRIAL_BALANCE': {
        const range = await this.getDateRange(businessId, filter);
        report = await this.payments.getTrialBalanceReport(businessId, {
          dateAs: range.endDate.toISOString(),
        });
        break;
      }
      case 'FINANCIAL_SUMMARY': {
        const range = await this.getDateRange(businessId, filter);
        report = await this.payments.getFinancialSummary(businessId, {
          dateAs: range.endDate.toISOString(),
        });
        break;
      }
      default:
        throw new BadRequestException('Unsupported report type');
    }
    const extension = filter.format === 'EXCEL' ? 'xlsx' : filter.format.toLowerCase();
    const contentType =
      filter.format === 'JSON'
        ? 'application/json; charset=utf-8'
        : filter.format === 'EXCEL'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : filter.format === 'PDF'
            ? 'application/pdf'
            : 'text/csv; charset=utf-8';
    const baseName =
      (
        filter.fileName ||
        `${filter.reportType.toLowerCase()}-${businessLocalDay(new Date(), await this.exportTimeZone(businessId))}`
      )
        .replace(/[^a-zA-Z0-9._-]+/g, '-')
        .replace(/^[.-]+|[.-]+$/g, '')
        .slice(0, 100) || 'analytics-report';
    const fileName = baseName.toLowerCase().endsWith(`.${extension}`)
      ? baseName
      : `${baseName}.${extension}`;
    // People read CSV/Excel/PDF: dates in the business time zone and date format. JSON is for
    // machines and keeps exact ISO instants.
    const settings = await this.getReportSettings(businessId).catch(() => null);
    const timeZone = settings?.timezone || 'Africa/Dar_es_Salaam';
    const dateFormat = settings?.dateFormat || 'DD/MM/YYYY';
    const readable =
      filter.format === 'JSON' ? report : withBusinessDates(report, timeZone, dateFormat);
    const generated = `Generated ${formatBusinessDateTime(new Date(), timeZone, dateFormat, { alwaysTime: true })} (${timeZone})`;
    const content =
      filter.format === 'JSON'
        ? JSON.stringify(report, null, 2)
        : filter.format === 'EXCEL'
          ? this.toXlsx(readable)
          : filter.format === 'PDF'
            ? this.toPdf(readable, filter.reportType, generated)
            : this.toCsv(readable);
    return {
      fileName,
      contentType,
      content,
      generatedAt: new Date(),
      format: filter.format,
      reportType: filter.reportType,
    };
  }

  /** Time zone for the export file date; a lookup failure must not block the export. */
  private async exportTimeZone(businessId: string) {
    const settings = await this.getReportSettings(businessId).catch(() => null);
    return settings?.timezone || 'Africa/Dar_es_Salaam';
  }

  /**
   * Analytics aggregates every location (revenue, profit, cash, customers, stock), so the
   * Phase 11 owner decision applies: only owners/admins or staff with every location.
   */
  assertReportAccess(businessId: string, userId: string) {
    return this.payments.assertReportAccess(businessId, userId);
  }

  async recordReportAccess(
    businessId: string,
    userId: string,
    reportName: string,
    filter: unknown,
    resultSummary?: Record<string, unknown>,
  ) {
    await this.prisma.auditLog.create({
      data: {
        businessId,
        userId,
        entityType: 'AnalyticsReport',
        entityId: reportName,
        action: 'VIEW',
        beforeData: null,
        afterData: JSON.stringify({ filter, ...resultSummary }),
        description: `Viewed analytics report: ${reportName}`,
      },
    });
  }

  private async context(businessId: string, filter: PeriodFilterDto): Promise<ReportContext> {
    const [range, business] = await Promise.all([
      this.getDateRange(businessId, filter),
      this.businessInfo(businessId),
    ]);
    return { range, currency: business.currency };
  }

  private async businessInfo(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true, currency: true },
    });
    if (!business) throw new NotFoundException('Business not found');
    return business;
  }

  private async getDateRange(businessId: string, filter: PeriodFilterDto): Promise<DateRange> {
    const reportSettings = await this.getReportSettings(businessId);
    const timeZone = reportSettings.timezone || 'Africa/Dar_es_Salaam';
    if (filter.periodId && (filter.dateFrom || filter.dateTo)) {
      throw new BadRequestException('Use periodId or dateFrom/dateTo, not both');
    }
    if (filter.periodId) {
      const period = await this.prisma.accountingPeriod.findFirst({
        where: { id: filter.periodId, businessId },
      });
      if (!period) throw new NotFoundException('Accounting period not found');
      return {
        startDate: period.startDate,
        endDate: period.endDate,
        periodName: period.period,
        weekStartsOn: reportSettings.weekStartsOn,
        timeZone,
      };
    }
    // Calendar days are business days (EAT), exactly like the Payments reports and
    // accounting periods, so the same dates give the same numbers everywhere.
    const now = new Date();
    const startDate = filter.dateFrom
      ? this.parseBoundary(filter.dateFrom, timeZone, 'start')
      : businessDayBounds(`${businessLocalDay(now, timeZone).slice(0, 8)}01`, timeZone).start;
    const endDate = filter.dateTo ? this.parseBoundary(filter.dateTo, timeZone, 'end') : now;
    if (startDate > endDate) throw new BadRequestException('dateFrom must be on or before dateTo');
    return {
      startDate,
      endDate,
      weekStartsOn: reportSettings.weekStartsOn,
      timeZone,
      periodName: `${businessLocalDay(startDate, timeZone)} to ${businessLocalDay(endDate, timeZone)}`,
    };
  }

  private async trendRange(
    businessId: string,
    filter: PeriodFilterDto,
    groupBy: AnalyticsGroup,
    defaultPeriods: number,
  ): Promise<DateRange> {
    if (filter.periodId || filter.dateFrom || filter.dateTo)
      return this.getDateRange(businessId, filter);
    const end = new Date();
    const { weekStartsOn, timezone } = await this.getReportSettings(businessId);
    const timeZone = timezone || 'Africa/Dar_es_Salaam';
    const currentBucket = this.floorBucket(end, groupBy, weekStartsOn, timeZone);
    const start = this.addBucket(currentBucket, groupBy, -(defaultPeriods - 1), timeZone);
    return {
      startDate: start,
      endDate: end,
      weekStartsOn,
      timeZone,
      periodName: `${this.bucketLabel(start, groupBy, timeZone)} to ${this.bucketLabel(currentBucket, groupBy, timeZone)}`,
    };
  }

  /** YYYY-MM-DD is a whole business day (must be a real date); a full timestamp is used as-is. */
  private parseBoundary(input: string, timeZone: string, edge: 'start' | 'end') {
    const field = edge === 'start' ? 'dateFrom' : 'dateTo';
    if (/^\d{4}-\d{2}-\d{2}$/.test(input)) {
      if (!isRealCalendarDay(input))
        throw new BadRequestException(`${field} must be a real calendar date (YYYY-MM-DD)`);
      return businessDayBounds(input, timeZone)[edge];
    }
    const parsed = new Date(input);
    if (!Number.isFinite(parsed.getTime()))
      throw new BadRequestException(`${field} must be a valid date`);
    return parsed;
  }

  private previousRange(range: DateRange): DateRange {
    return this.shiftRange(range, -1);
  }

  /**
   * The range `steps` periods earlier. Whole business months (e.g. 1–31 Dec) step by calendar
   * months, so "the previous period" of December is November; any other range steps back by
   * its exact length. Labels are business (EAT) days.
   */
  private shiftRange(range: DateRange, steps: number): DateRange {
    const timeZone = range.timeZone || 'UTC';
    const months = this.wholeMonthCount(range, timeZone);
    let startDate: Date;
    let endDate: Date;
    if (months) {
      startDate = this.addBucket(range.startDate, 'MONTHLY', months * steps, timeZone);
      endDate = new Date(this.addBucket(startDate, 'MONTHLY', months, timeZone).getTime() - 1);
    } else {
      const duration = range.endDate.getTime() - range.startDate.getTime() + 1;
      startDate = new Date(range.startDate.getTime() + duration * steps);
      endDate = new Date(startDate.getTime() + duration - 1);
    }
    return {
      startDate,
      endDate,
      weekStartsOn: range.weekStartsOn,
      timeZone: range.timeZone,
      periodName: `${businessLocalDay(startDate, timeZone)} to ${businessLocalDay(endDate, timeZone)}`,
    };
  }

  /** Number of whole business months the range covers exactly, or 0 if it is not month-aligned. */
  private wholeMonthCount(range: DateRange, timeZone: string) {
    const firstDay = businessLocalDay(range.startDate, timeZone);
    if (!firstDay.endsWith('-01')) return 0;
    if (businessDayBounds(firstDay, timeZone).start.getTime() !== range.startDate.getTime())
      return 0;
    let months = 0;
    let cursor = range.startDate;
    while (months < 120) {
      const next = this.addBucket(cursor, 'MONTHLY', 1, timeZone);
      months += 1;
      if (next.getTime() - 1 === range.endDate.getTime()) return months;
      if (next.getTime() - 1 > range.endDate.getTime()) return 0;
      cursor = next;
    }
    return 0;
  }

  private asFinancialFilter(range: DateRange) {
    return { dateFrom: range.startDate.toISOString(), dateTo: range.endDate.toISOString() };
  }

  private financialGroup(groupBy: AnalyticsGroup): 'DAILY' | 'WEEKLY' | 'MONTHLY' {
    return groupBy === 'DAILY' || groupBy === 'WEEKLY' ? groupBy : 'MONTHLY';
  }

  private metric(
    name: string,
    value: number,
    unit: string,
    previousValue: number,
    formula?: string,
  ) {
    const changePercent = percentChange(value, previousValue);
    const direction = trend(value, previousValue);
    const status =
      name.toLowerCase().includes('profit') && value < 0
        ? 'CRITICAL'
        : Math.abs(value) < MONEY_EPSILON
          ? 'WARNING'
          : 'GOOD';
    return {
      name,
      label: name,
      value: round(value),
      unit,
      previousValue: round(previousValue),
      changePercent,
      trend: direction,
      status,
      // Costs and amounts still owed are better when they go down; the UI colours changes by this.
      higherIsBetter: !LOWER_IS_BETTER.test(name),
      ...(formula ? { formula } : {}),
    };
  }

  private async calculateKpis(
    businessId: string,
    range: DateRange,
    currency: string,
    category: KPIFilterDto['category'] | string,
  ) {
    const previousRange = this.previousRange(range);
    const [
      statement,
      previousStatement,
      balance,
      previousBalance,
      valuation,
      invoiceCount,
      previousInvoiceCount,
      soldQuantity,
    ] = await Promise.all([
      this.payments.getIncomeStatement(businessId, this.asFinancialFilter(range)),
      this.payments.getIncomeStatement(businessId, this.asFinancialFilter(previousRange)),
      this.payments.getFinancialSummary(businessId, { dateAs: range.endDate.toISOString() }),
      this.payments.getFinancialSummary(businessId, {
        dateAs: previousRange.endDate.toISOString(),
      }),
      this.inventory.getStockValuationReport(businessId, '', { page: 1, limit: 100 }),
      this.prisma.salesInvoice.count({
        where: {
          businessId,
          status: { in: RECOGNIZED_INVOICE_STATUSES },
          issuedDate: { gte: range.startDate, lte: range.endDate },
        },
      }),
      this.prisma.salesInvoice.count({
        where: {
          businessId,
          status: { in: RECOGNIZED_INVOICE_STATUSES },
          issuedDate: { gte: previousRange.startDate, lte: previousRange.endDate },
        },
      }),
      Promise.all([
        this.series(businessId, 'SALES_QUANTITY', range, 'MONTHLY'),
        this.series(businessId, 'SALES_QUANTITY', previousRange, 'MONTHLY'),
      ]),
    ]);
    const sold = round(soldQuantity[0].reduce((sum, point) => sum + point.value, 0));
    const previousSold = round(soldQuantity[1].reduce((sum, point) => sum + point.value, 0));
    const grossProfit = round(statement.revenue - statement.costOfGoodsSold);
    const previousGross = round(previousStatement.revenue - previousStatement.costOfGoodsSold);
    const inventoryTurnover =
      valuation.totalValue > MONEY_EPSILON
        ? round(statement.costOfGoodsSold / valuation.totalValue)
        : 0;
    const previousInventoryTurnover =
      valuation.totalValue > MONEY_EPSILON
        ? round(previousStatement.costOfGoodsSold / valuation.totalValue)
        : 0;
    const all = [
      this.metric(
        'Total Revenue',
        statement.revenue,
        currency,
        previousStatement.revenue,
        'Issued invoice totals excluding sales tax, less received/completed customer returns (net of tax) in the date range.',
      ),
      this.metric(
        'Invoice Count',
        invoiceCount,
        'Invoices',
        previousInvoiceCount,
        'Count of non-draft, non-cancelled invoices by issued date.',
      ),
      this.metric(
        'Average Invoice Value',
        invoiceCount ? statement.revenue / invoiceCount : 0,
        currency,
        previousInvoiceCount ? previousStatement.revenue / previousInvoiceCount : 0,
        'Net revenue divided by issued invoice count.',
      ),
      this.metric(
        'Units Sold',
        sold,
        'Units',
        previousSold,
        'Issued invoice quantities less accepted return quantities.',
      ),
      this.metric(
        'Cost of Goods Sold',
        statement.costOfGoodsSold,
        currency,
        previousStatement.costOfGoodsSold,
        'Cost from inventory sale/reversal movements in the selected period.',
      ),
      this.metric(
        'Gross Profit',
        grossProfit,
        currency,
        previousGross,
        'Net revenue less cost of goods sold.',
      ),
      this.metric(
        'Recognized Expenses',
        statement.operatingExpenses,
        currency,
        previousStatement.operatingExpenses,
        'Approved and paid expenses by expense date.',
      ),
      this.metric(
        'Net Profit',
        statement.netIncome,
        currency,
        previousStatement.netIncome,
        'Net revenue less cost of goods sold and recognized expenses.',
      ),
      this.metric(
        'Net Profit Margin',
        statement.netMarginPercentage,
        '%',
        previousStatement.netMarginPercentage,
        'Net profit divided by revenue.',
      ),
      this.metric(
        'Inventory Turnover',
        inventoryTurnover,
        'Times',
        previousInventoryTurnover,
        'Period COGS divided by current inventory value; an operational proxy, not average-inventory accounting turnover.',
      ),
      this.metric(
        'Outstanding Receivables',
        balance.totalReceivables,
        currency,
        previousBalance.totalReceivables,
        'Open issued sales invoices as of period end.',
      ),
      this.metric(
        'Outstanding Payables',
        balance.totalPayables,
        currency,
        previousBalance.totalPayables,
        'Open non-draft purchase orders as of period end.',
      ),
      this.metric(
        'Net Cash Position',
        balance.cashOnHand,
        currency,
        previousBalance.cashOnHand,
        'Cumulative active payment-ledger inflows less outflows as of period end.',
      ),
      this.growthMetric(statement.revenue, previousStatement.revenue),
    ];
    if (!category || category === 'ALL') return all;
    const groups: Record<string, string[]> = {
      SALES: ['Total Revenue', 'Invoice Count', 'Average Invoice Value', 'Units Sold'],
      PROFITABILITY: [
        'Cost of Goods Sold',
        'Gross Profit',
        'Recognized Expenses',
        'Net Profit',
        'Net Profit Margin',
      ],
      EFFICIENCY: ['Inventory Turnover', 'Units Sold'],
      LIQUIDITY: ['Outstanding Receivables', 'Outstanding Payables', 'Net Cash Position'],
      GROWTH: ['Revenue Growth'],
    };
    return all.filter((item) => groups[category]?.includes(item.name));
  }

  /**
   * Revenue growth is not measurable when the previous range had no revenue: return
   * `value: null` (shown as "—") instead of a misleading 0% or Infinity.
   */
  private growthMetric(current: number, previous: number) {
    const growth = percentChange(current, previous);
    const formula = 'Percent change against the immediately preceding range of equal duration.';
    if (growth === null)
      return {
        name: 'Revenue Growth',
        label: 'Revenue Growth',
        value: null,
        unit: '%',
        previousValue: 0,
        changePercent: null,
        trend: trend(current, previous),
        status: 'WARNING' as const,
        formula: `${formula} Not measurable: the previous range had no revenue.`,
      };
    return this.metric('Revenue Growth', growth, '%', 0, formula);
  }

  private kpiHistoryRanges(current: DateRange): DateRange[] {
    return Array.from({ length: 11 }, (_, index) => this.shiftRange(current, index - 11));
  }

  private async series(
    businessId: string,
    metric: string,
    range: DateRange,
    groupBy: AnalyticsGroup,
  ): Promise<TrendPoint[]> {
    const buckets = this.buckets(range, groupBy);
    if (!buckets.length) return [];
    const [invoices, returns, expenses, movements, stockRows] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          status: { in: RECOGNIZED_INVOICE_STATUSES },
          issuedDate: { gte: range.startDate, lte: range.endDate },
        },
        include: { items: metric === 'SALES_QUANTITY' ? true : false },
      }),
      this.prisma.salesReturn.findMany({
        where: {
          businessId,
          status: { in: RECOGNIZED_RETURN_STATUSES },
          returnDate: { gte: range.startDate, lte: range.endDate },
        },
        include: {
          items: metric === 'SALES_QUANTITY' ? true : false,
          invoice: { select: { totalAmount: true, taxAmount: true } },
        },
      }),
      this.prisma.expense.findMany({
        where: {
          businessId,
          status: { in: RECOGNIZED_EXPENSE_STATUSES },
          expenseDate: { gte: range.startDate, lte: range.endDate },
        },
        select: { amount: true, expenseDate: true },
      }),
      this.prisma.inventoryMovement.findMany({
        where: { businessId, createdAt: { gte: buckets[0].start, lte: new Date() } },
        include: { product: { select: { buyingPrice: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      metric === 'INVENTORY'
        ? this.prisma.stockBalance.findMany({ where: { location: { businessId } } })
        : Promise.resolve([]),
    ]);
    const timeZone = range.timeZone || 'UTC';
    const label = (date: Date) => this.bucketLabel(date, groupBy, timeZone);
    const values = new Map(buckets.map((bucket) => [label(bucket.start), 0]));
    const bucketFor = (date: Date) =>
      label(this.floorBucket(date, groupBy, range.weekStartsOn, timeZone));
    if (metric === 'REVENUE' || metric === 'PROFIT' || metric === 'CUSTOMER_COUNT') {
      for (const invoice of invoices) {
        if (!invoice.issuedDate) continue;
        const key = bucketFor(invoice.issuedDate);
        if (!values.has(key)) continue;
        if (metric !== 'CUSTOMER_COUNT') values.set(key, values.get(key)! + invoiceNet(invoice));
      }
      if (metric === 'CUSTOMER_COUNT') {
        for (const bucket of buckets) {
          const key = label(bucket.start);
          const customers = new Set(
            invoices
              .filter((row) => row.issuedDate && bucketFor(row.issuedDate) === key)
              .map((row) => row.customerId),
          );
          values.set(key, customers.size);
        }
      } else {
        for (const item of returns) {
          const key = bucketFor(item.returnDate);
          if (values.has(key))
            values.set(key, values.get(key)! - returnNet(item.totalAmount, item.invoice));
        }
      }
    }
    if (metric === 'EXPENSES' || metric === 'PROFIT') {
      for (const expense of expenses) {
        const key = bucketFor(expense.expenseDate);
        if (values.has(key)) {
          const sign = metric === 'PROFIT' ? -1 : 1;
          values.set(key, values.get(key)! + expense.amount * sign);
        }
      }
    }
    if (metric === 'SALES_QUANTITY') {
      for (const invoice of invoices) {
        const key = invoice.issuedDate && bucketFor(invoice.issuedDate);
        if (key && values.has(key))
          values.set(
            key,
            values.get(key)! + invoice.items.reduce((sum, item) => sum + item.quantity, 0),
          );
      }
      for (const item of returns) {
        const key = bucketFor(item.returnDate);
        if (values.has(key))
          values.set(
            key,
            values.get(key)! - item.items.reduce((sum, line) => sum + line.quantity, 0),
          );
      }
    }
    if (metric === 'PROFIT') {
      for (const movement of movements) {
        if (!['SALE', 'SALE_REVERSAL', 'CUSTOMER_RETURN'].includes(movement.type)) continue;
        const key = bucketFor(movement.createdAt);
        if (!values.has(key)) continue;
        const signedCogs =
          Math.abs(movement.quantity) *
          (movement.unitCost ?? movement.product.buyingPrice) *
          (movement.type === 'SALE' ? 1 : -1);
        values.set(key, values.get(key)! - signedCogs);
      }
    }
    if (metric === 'INVENTORY') {
      const currentQty = stockRows.reduce((sum, row) => sum + row.quantity, 0);
      for (const bucket of buckets) {
        const laterDelta = movements
          .filter((movement) => movement.createdAt > bucket.end)
          .reduce((sum, movement) => sum + movement.quantity, 0);
        values.set(label(bucket.start), round(currentQty - laterDelta));
      }
    }
    let prior: number | null = null;
    const ordered = buckets.map((bucket) => {
      const period = label(bucket.start);
      const value = round(values.get(period) || 0);
      const point: TrendPoint = {
        period,
        date: bucket.end,
        value,
        percentChange: prior === null ? null : percentChange(value, prior),
        movingAverage: 0,
      };
      prior = value;
      return point;
    });
    return ordered.map((point, index) => ({
      ...point,
      movingAverage: round(
        ordered
          .slice(Math.max(0, index - 2), index + 1)
          .reduce((sum, current) => sum + current.value, 0) / Math.min(3, index + 1),
      ),
    }));
  }

  private buckets(range: DateRange, groupBy: AnalyticsGroup) {
    const buckets: Array<{ start: Date; end: Date }> = [];
    const timeZone = range.timeZone || 'UTC';
    let current = this.floorBucket(range.startDate, groupBy, range.weekStartsOn, timeZone);
    const final = this.floorBucket(range.endDate, groupBy, range.weekStartsOn, timeZone);
    while (current <= final && buckets.length < 120) {
      const next = this.addBucket(current, groupBy, 1, timeZone);
      buckets.push({ start: current, end: new Date(next.getTime() - 1) });
      current = next;
    }
    return buckets;
  }

  /** Midnight (as a UTC date) of the business-local calendar day containing `date`. */
  private localDay(date: Date, timeZone: string) {
    return new Date(`${businessLocalDay(date, timeZone)}T00:00:00.000Z`);
  }

  /** Real instant at which a business-local calendar day (given as a UTC-midnight date) starts. */
  private dayStart(localDay: Date, timeZone: string) {
    return businessDayBounds(localDay.toISOString().slice(0, 10), timeZone).start;
  }

  private floorBucket(
    date: Date,
    groupBy: AnalyticsGroup,
    weekStartsOn = 'MONDAY',
    timeZone = 'UTC',
  ) {
    const day = this.localDay(date, timeZone);
    let bucket: Date;
    if (groupBy === 'DAILY') bucket = day;
    else if (groupBy === 'WEEKLY') {
      const startDay = weekStartsOn === 'SUNDAY' ? 0 : 1;
      bucket = new Date(day);
      bucket.setUTCDate(bucket.getUTCDate() - ((bucket.getUTCDay() - startDay + 7) % 7));
    } else if (groupBy === 'MONTHLY')
      bucket = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1));
    else if (groupBy === 'QUARTERLY')
      bucket = new Date(Date.UTC(day.getUTCFullYear(), Math.floor(day.getUTCMonth() / 3) * 3, 1));
    else bucket = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
    return this.dayStart(bucket, timeZone);
  }

  private addBucket(date: Date, groupBy: AnalyticsGroup, amount: number, timeZone = 'UTC') {
    const next = this.localDay(date, timeZone);
    if (groupBy === 'DAILY') next.setUTCDate(next.getUTCDate() + amount);
    else if (groupBy === 'WEEKLY') next.setUTCDate(next.getUTCDate() + amount * 7);
    else if (groupBy === 'MONTHLY') next.setUTCMonth(next.getUTCMonth() + amount);
    else if (groupBy === 'QUARTERLY') next.setUTCMonth(next.getUTCMonth() + amount * 3);
    else next.setUTCFullYear(next.getUTCFullYear() + amount);
    return this.dayStart(next, timeZone);
  }

  private bucketLabel(date: Date, groupBy: AnalyticsGroup, timeZone = 'UTC') {
    const day = businessLocalDay(date, timeZone);
    if (groupBy === 'DAILY' || groupBy === 'WEEKLY') return day;
    if (groupBy === 'MONTHLY') return day.slice(0, 7);
    if (groupBy === 'QUARTERLY')
      return `${day.slice(0, 4)}-Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`;
    return day.slice(0, 4);
  }

  private regression(values: number[]) {
    const n = values.length;
    if (n < 2) return { slope: 0, intercept: values[0] || 0, rSquared: 0 };
    const meanX = (n - 1) / 2;
    const meanY = values.reduce((sum, value) => sum + value, 0) / n;
    let numerator = 0;
    let denominator = 0;
    for (let index = 0; index < n; index += 1) {
      numerator += (index - meanX) * (values[index] - meanY);
      denominator += (index - meanX) ** 2;
    }
    const slope = denominator ? numerator / denominator : 0;
    const intercept = meanY - slope * meanX;
    const total = values.reduce((sum, value) => sum + (value - meanY) ** 2, 0);
    const residual = values.reduce(
      (sum, value, index) => sum + (value - (slope * index + intercept)) ** 2,
      0,
    );
    const rSquared =
      total <= MONEY_EPSILON
        ? residual <= MONEY_EPSILON
          ? 1
          : 0
        : Math.max(0, Math.min(1, 1 - residual / total));
    return { slope: round(slope), intercept: round(intercept), rSquared: round(rSquared) };
  }

  private detectSeasonality(values: number[]) {
    if (values.length < 24) return false;
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const denominator = values.reduce((sum, value) => sum + (value - mean) ** 2, 0);
    if (denominator <= MONEY_EPSILON) return false;
    const lag = 12;
    const covariance = values
      .slice(lag)
      .reduce((sum, value, index) => sum + (value - mean) * (values[index] - mean), 0);
    return covariance / denominator > 0.5;
  }

  private async comparisonRanges(
    businessId: string,
    filter: ComparisonFilterDto,
  ): Promise<[DateRange, DateRange]> {
    const ids = Boolean(filter.period1Id || filter.period2Id);
    const dates = Boolean(filter.dateFrom1 || filter.dateTo1 || filter.dateFrom2 || filter.dateTo2);
    if (ids === dates)
      throw new BadRequestException('Provide either both period IDs or two complete date ranges');
    if (ids) {
      if (!filter.period1Id || !filter.period2Id)
        throw new BadRequestException('Both period1Id and period2Id are required');
      const [first, second] = await Promise.all([
        this.prisma.accountingPeriod.findFirst({ where: { id: filter.period1Id, businessId } }),
        this.prisma.accountingPeriod.findFirst({ where: { id: filter.period2Id, businessId } }),
      ]);
      if (!first || !second) throw new NotFoundException('Accounting period not found');
      return [
        { startDate: first.startDate, endDate: first.endDate, periodName: first.period },
        { startDate: second.startDate, endDate: second.endDate, periodName: second.period },
      ];
    }
    if (!filter.dateFrom1 || !filter.dateTo1 || !filter.dateFrom2 || !filter.dateTo2) {
      throw new BadRequestException('Both comparison date ranges need dateFrom and dateTo');
    }
    const [first, second] = await Promise.all([
      this.getDateRange(businessId, { dateFrom: filter.dateFrom1, dateTo: filter.dateTo1 }),
      this.getDateRange(businessId, { dateFrom: filter.dateFrom2, dateTo: filter.dateTo2 }),
    ]);
    return [first, second];
  }

  private async aggregateChannels(
    businessId: string,
    range: DateRange,
    channelBy: 'LOCATION' | 'SALESPERSON' | 'CUSTOMER_TYPE',
  ) {
    const [invoices, returns] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          status: { in: RECOGNIZED_INVOICE_STATUSES },
          issuedDate: { gte: range.startDate, lte: range.endDate },
        },
        include: { location: true, customer: true, items: true },
      }),
      this.prisma.salesReturn.findMany({
        where: {
          businessId,
          status: { in: RECOGNIZED_RETURN_STATUSES },
          returnDate: { gte: range.startDate, lte: range.endDate },
        },
        include: {
          items: true,
          invoice: { include: { location: true, customer: true, items: true } },
        },
      }),
    ]);
    if (!invoices.length && !returns.length) return [];
    const invoiceIds = invoices.map((invoice) => invoice.id);
    const relatedInvoices = new Map(invoices.map((invoice) => [invoice.id, invoice]));
    for (const returned of returns) relatedInvoices.set(returned.invoiceId, returned.invoice);
    const userIds = [
      ...new Set(
        [...relatedInvoices.values()]
          .map((invoice) => invoice.salespersonId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const users = userIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: userIds }, businessId },
          select: { id: true, firstName: true, lastName: true },
        })
      : [];
    const userNames = new Map(
      users.map((user) => [user.id, [user.firstName, user.lastName].filter(Boolean).join(' ')]),
    );
    const invoiceToChannel = new Map<string, { id: string; name: string }>();
    for (const invoice of relatedInvoices.values()) {
      let id: string;
      let name: string;
      if (channelBy === 'LOCATION') {
        id = invoice.locationId;
        name = invoice.location.name;
      } else if (channelBy === 'CUSTOMER_TYPE') {
        id = invoice.customer.customerType || 'UNKNOWN';
        name = id;
      } else {
        id = invoice.salespersonId || 'UNASSIGNED';
        name = invoice.salespersonId
          ? userNames.get(invoice.salespersonId) || 'Unknown salesperson'
          : 'Unassigned';
      }
      invoiceToChannel.set(invoice.id, { id, name });
    }
    const movements = await this.prisma.inventoryMovement.findMany({
      where: {
        businessId,
        createdAt: { gte: range.startDate, lte: range.endDate },
        OR: [
          { referenceType: 'SalesInvoice', referenceId: { in: invoiceIds } },
          { referenceType: 'SalesReturn', referenceId: { in: returns.map((item) => item.id) } },
        ],
        type: { in: ['SALE', 'SALE_REVERSAL', 'CUSTOMER_RETURN'] },
      },
      include: { product: { select: { buyingPrice: true } } },
    });
    const returnToInvoice = new Map(returns.map((item) => [item.id, item.invoiceId]));
    const grouped = new Map<
      string,
      {
        channelId: string;
        channel: string;
        revenue: number;
        quantity: number;
        profit: number;
        transactionCount: number;
      }
    >();
    const getChannelRow = (channel: { id: string; name: string }) => {
      const row = grouped.get(channel.id) || {
        channelId: channel.id,
        channel: channel.name,
        revenue: 0,
        quantity: 0,
        profit: 0,
        transactionCount: 0,
      };
      grouped.set(channel.id, row);
      return row;
    };
    for (const invoice of invoices) {
      const channel = invoiceToChannel.get(invoice.id)!;
      const row = getChannelRow(channel);
      row.revenue += invoiceNet(invoice);
      row.quantity += invoice.items.reduce((sum, item) => sum + item.quantity, 0);
      row.transactionCount += 1;
    }
    for (const returned of returns) {
      const channel = invoiceToChannel.get(returned.invoiceId);
      if (!channel) continue;
      const row = getChannelRow(channel);
      row.revenue -= returnNet(returned.totalAmount, returned.invoice);
      row.quantity -= returned.items.reduce((sum, item) => sum + item.quantity, 0);
    }
    for (const movement of movements) {
      const invoiceId =
        movement.referenceType === 'SalesReturn'
          ? returnToInvoice.get(movement.referenceId || '')
          : movement.referenceId;
      const channel = invoiceId ? invoiceToChannel.get(invoiceId) : undefined;
      if (!channel) continue;
      const cost =
        Math.abs(movement.quantity) * (movement.unitCost ?? movement.product.buyingPrice);
      const signedCost = movement.type === 'SALE' ? cost : -cost;
      getChannelRow(channel).profit -= signedCost;
    }
    for (const row of grouped.values()) row.profit += row.revenue;
    return [...grouped.values()].map((row) => ({
      ...row,
      revenue: round(row.revenue),
      quantity: round(row.quantity),
      profit: round(row.profit),
    }));
  }

  private async expenseTotalsByCategory(businessId: string, range: DateRange) {
    const expenses = await this.prisma.expense.findMany({
      where: {
        businessId,
        status: { in: RECOGNIZED_EXPENSE_STATUSES },
        expenseDate: { gte: range.startDate, lte: range.endDate },
      },
      include: { category: true, items: { include: { category: true } } },
    });
    const grouped = new Map<string, { categoryId: string; categoryName: string; amount: number }>();
    for (const expense of expenses) {
      const items = expense.items.length
        ? expense.items
        : [{ categoryId: expense.categoryId, category: expense.category, amount: expense.amount }];
      for (const item of items) {
        const entry = grouped.get(item.categoryId) || {
          categoryId: item.categoryId,
          categoryName: item.category.name,
          amount: 0,
        };
        entry.amount += item.amount;
        grouped.set(item.categoryId, entry);
      }
    }
    return [...grouped.values()].map((item) => ({ ...item, amount: round(item.amount) }));
  }

  private budgetWindows(range: DateRange, period: string) {
    const group: AnalyticsGroup =
      period === 'MONTHLY' ? 'MONTHLY' : period === 'QUARTERLY' ? 'QUARTERLY' : 'YEARLY';
    return this.buckets(range, group).length;
  }

  private sumBy<T>(rows: T[], key: (row: T) => string, value: (row: T) => number) {
    const map = new Map<string, number>();
    for (const row of rows) map.set(key(row), (map.get(key(row)) || 0) + value(row));
    return map;
  }

  private percentile(sortedValues: number[], value: number) {
    if (value <= MONEY_EPSILON) return 0;
    if (!sortedValues.length) return 0;
    if (sortedValues.length === 1) return 100;
    let low = 0;
    let high = sortedValues.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (sortedValues[middle] < value) low = middle + 1;
      else high = middle;
    }
    const firstEqualOrGreater = low;
    low = firstEqualOrGreater;
    high = sortedValues.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (sortedValues[middle] <= value) low = middle + 1;
      else high = middle;
    }
    const afterLastEqual = low;
    const midrank =
      firstEqualOrGreater < afterLastEqual
        ? (firstEqualOrGreater + afterLastEqual - 1) / 2
        : firstEqualOrGreater;
    return round((midrank / (sortedValues.length - 1)) * 100);
  }

  private paginate<T>(items: T[], page: number, limit: number) {
    const total = items.length;
    const start = (page - 1) * limit;
    return {
      data: items.slice(start, start + limit),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  private toCsv(report: unknown) {
    const cell = (raw: unknown) => {
      let value = raw === null || raw === undefined ? '—' : this.exportValue(raw);
      if (typeof raw !== 'number' && /^[=+@\-\t\r]/.test(value)) value = `'${value}`;
      return `"${value.replace(/"/g, '""')}"`;
    };
    const lines: string[] = [];
    for (const section of this.exportSections(report)) {
      lines.push(cell(section.title));
      lines.push(section.headers.map((header) => cell(this.exportLabel(header))).join(','));
      for (const row of section.rows)
        lines.push(section.headers.map((header) => cell(row[header])).join(','));
      lines.push('');
    }
    return `\uFEFF${lines.join('\r\n')}`;
  }

  private exportLabel(value: string) {
    return (
      value
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/[._-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^./, (letter) => letter.toUpperCase())
        // Whole words only ("Po" must not change "Position").
        .replace(/\b(Kpis?|Cogs|Sku|Aov|Grn|Po|Id|Vat)\b/g, (word) =>
          word.toLowerCase() === 'kpis' ? 'KPIs' : word.toUpperCase(),
        )
    );
  }

  private exportValue(value: unknown): string {
    if (value === null || value === undefined || value === '') return '';
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'object') return JSON.stringify(value);
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    return String(value).replace(/_/g, ' ');
  }

  private exportSections(report: unknown) {
    const sections: Array<{
      title: string;
      headers: string[];
      rows: Array<Record<string, unknown>>;
    }> = [];
    const details: Array<Record<string, unknown>> = [];
    const metrics: Array<Record<string, unknown>> = [];
    const addRows = (title: string, values: unknown[]) => {
      const rows = values.map((value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return { Value: value };
        return Object.fromEntries(
          Object.entries(value).map(([key, item]) => [
            this.exportLabel(key),
            item && typeof item === 'object' ? this.exportValue(item) : item,
          ]),
        );
      });
      const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
      sections.push({
        title: this.exportLabel(title),
        headers: headers.length ? headers : ['Value'],
        rows,
      });
    };
    const visit = (key: string, value: unknown, path: string[] = []) => {
      if (Array.isArray(value)) {
        if (value.every((item) => item && typeof item === 'object' && !Array.isArray(item)))
          addRows([...path, key].filter(Boolean).join(' '), value);
        else
          addRows(
            [...path, key].filter(Boolean).join(' '),
            value.map((item, index) => ({ Index: index + 1, Value: item })),
          );
        return;
      }
      if (value && typeof value === 'object' && !(value instanceof Date)) {
        const record = value as Record<string, unknown>;
        if ('value' in record && ('label' in record || 'name' in record)) {
          metrics.push({
            Metric: record.label ?? record.name ?? this.exportLabel(key),
            Value: record.value,
            Unit: record.unit ?? '',
            ...(record.previousValue !== undefined
              ? { 'Previous Value': record.previousValue }
              : {}),
            ...(record.changePercent !== undefined
              ? { 'Change Percent': record.changePercent }
              : {}),
            Trend: record.trend ?? '',
            Status: record.status ?? '',
          });
          return;
        }
        const labels = Array.isArray(record.labels)
          ? record.labels
          : Array.isArray(record.periods)
            ? record.periods
            : null;
        if (labels) {
          const series: Record<string, unknown[]> = {};
          const consumed = new Set(['labels', 'periods']);
          for (const [seriesKey, seriesValue] of Object.entries(record)) {
            if (seriesKey === 'labels' || seriesKey === 'periods') continue;
            if (
              Array.isArray(seriesValue) &&
              seriesValue.every(
                (item) => item && typeof item === 'object' && Array.isArray((item as any).data),
              )
            ) {
              consumed.add(seriesKey);
              for (const item of seriesValue as Array<{
                label?: string;
                name?: string;
                data: unknown[];
              }>)
                series[String(item.label ?? item.name ?? 'Series')] = item.data;
            } else if (Array.isArray(seriesValue) && seriesValue.length === labels.length) {
              consumed.add(seriesKey);
              series[seriesKey] = seriesValue;
            }
          }
          const columns = Object.keys(series);
          if (columns.length) {
            addRows(
              [...path, key].filter(Boolean).join(' '),
              labels.map((label, index) => ({
                Period: label,
                ...Object.fromEntries(
                  columns.map((column) => [this.exportLabel(column), series[column][index]]),
                ),
              })),
            );
          }
          for (const [childKey, child] of Object.entries(record)) {
            if (!consumed.has(childKey)) visit(childKey, child, [...path, key].filter(Boolean));
          }
          return;
        }
        for (const [childKey, child] of Object.entries(record))
          visit(childKey, child, [...path, key].filter(Boolean));
        return;
      }
      details.push({
        Field: [...path, key]
          .filter(Boolean)
          .map((part) => this.exportLabel(part))
          .join(' · '),
        Value: value,
      });
    };
    if (Array.isArray(report)) addRows('Report records', report);
    else if (report && typeof report === 'object')
      for (const [key, value] of Object.entries(report)) visit(key, value);
    else details.push({ Field: 'Value', Value: report });
    if (details.length)
      sections.unshift({
        title: 'Report details',
        headers: [...new Set(details.flatMap((row) => Object.keys(row)))],
        rows: details,
      });
    if (metrics.length)
      sections.unshift({
        title: 'Key figures',
        headers: [...new Set(metrics.flatMap((row) => Object.keys(row)))],
        rows: metrics,
      });
    if (!sections.length)
      sections.push({
        title: 'Report records',
        headers: ['Status'],
        rows: [{ Status: 'No data for the selected period' }],
      });
    return sections;
  }

  private flattenRows(report: unknown): Array<Record<string, unknown>> {
    const rows = Array.isArray(report)
      ? report
      : report && typeof report === 'object' && Array.isArray((report as any).data)
        ? (report as any).data
        : report && typeof report === 'object'
          ? [report]
          : [{ value: report }];
    const flatten = (value: any, prefix = '', result: Record<string, unknown> = {}) => {
      if (value === null || value === undefined) {
        result[prefix || 'value'] = '';
      } else if (Array.isArray(value) || typeof value !== 'object' || value instanceof Date) {
        result[prefix || 'value'] =
          Array.isArray(value) || value instanceof Date ? JSON.stringify(value) : value;
      } else {
        for (const [key, child] of Object.entries(value))
          flatten(child, prefix ? `${prefix}.${key}` : key, result);
      }
      return result;
    };
    return rows.map((row) => flatten(row));
  }

  private toXlsx(report: unknown): Buffer {
    const allRows: Array<{ values: unknown[]; style: number }> = [];
    for (const section of this.exportSections(report)) {
      allRows.push({ values: [section.title], style: 1 });
      allRows.push({ values: section.headers.map((header) => this.exportLabel(header)), style: 2 });
      for (const row of section.rows)
        allRows.push({ values: section.headers.map((header) => row[header] ?? '—'), style: 0 });
      allRows.push({ values: [], style: 0 });
    }
    const columnName = (index: number) => {
      let name = '';
      for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
        name = String.fromCharCode(65 + ((value - 1) % 26)) + name;
      }
      return name;
    };
    const maxColumns = allRows.reduce((max, row) => Math.max(max, row.values.length), 0);
    const columnWidths = Array.from({ length: maxColumns }, (_, colIndex) => {
      const maxLength = allRows.reduce((max, row) => {
        const value = row.values[colIndex];
        const text = value instanceof Date ? value.toISOString() : String(value ?? '');
        return Math.max(max, text.length);
      }, 0);
      return Math.min(48, Math.max(12, maxLength + 2));
    });
    const worksheetColumns = `<cols>${columnWidths
      .map(
        (width, index) =>
          `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`,
      )
      .join('')}</cols>`;
    const xmlEscape = (value: string) =>
      value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(
        /[<>&"']/g,
        (char) =>
          ({
            '<': '&lt;',
            '>': '&gt;',
            '&': '&amp;',
            '"': '&quot;',
            "'": '&apos;',
          })[char]!,
      );
    const sheetRows = allRows
      .map(({ values, style }, rowIndex) => {
        const cells = values
          .map((raw, colIndex) => {
            const address = `${columnName(colIndex)}${rowIndex + 1}`;
            if (typeof raw === 'number' && Number.isFinite(raw))
              return `<c r="${address}" s="${style === 2 ? 2 : 0}"><v>${raw}</v></c>`;
            if (typeof raw === 'boolean')
              return `<c r="${address}" t="b" s="${style === 2 ? 2 : 0}"><v>${raw ? 1 : 0}</v></c>`;
            const value =
              raw instanceof Date
                ? raw.toISOString()
                : typeof raw === 'string'
                  ? raw
                  : JSON.stringify(raw ?? '');
            return `<c r="${address}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
          })
          .join('');
        return `<row r="${rowIndex + 1}"${style === 1 ? ' ht="22" customHeight="1"' : ''}>${cells}</row>`;
      })
      .join('');
    const files: Array<[string, string]> = [
      [
        '[Content_Types].xml',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
      ],
      [
        '_rels/.rels',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      ],
      [
        'xl/workbook.xml',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ],
      [
        'xl/_rels/workbook.xml.rels',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
      ],
      [
        'xl/worksheets/sheet1.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="18"/>${worksheetColumns}<sheetData>${sheetRows}</sheetData></worksheet>`,
      ],
      [
        'xl/styles.xml',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="10"/><name val="Aptos"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Aptos Display"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF292B27"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF2D7"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf xfId="0" fontId="0" fillId="3" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
      ],
    ];
    return this.zipFiles(files);
  }

  private toPdf(report: unknown, title: string, generated?: string): Buffer {
    const width = 842;
    const height = 595;
    const margin = 36;
    // House style for every PDF: Times New Roman (PDF Times-Roman) 12pt, 1.5 line spacing.
    const FONT_SIZE = 12;
    const LINE = FONT_SIZE * 1.5;
    const contentWidth = width - margin * 2;
    const pages: string[][] = [[]];
    let commands = pages[0];
    let y = height - 42;
    const safe = (value: unknown) =>
      (value === null || value === undefined
        ? '—'
        : typeof value === 'number' && Number.isFinite(value)
          ? new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)
          : this.exportValue(value)
      )
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[·•]/g, ' / ')
        .replace(/[–—]/g, '-')
        .replace(/[^\x20-\x7E]/g, '');
    const escaped = (value: string) => value.replace(/([\\()])/g, '\\$1');
    const drawText = (
      value: string,
      x: number,
      baseline: number,
      size = FONT_SIZE,
      color = '0.16 0.18 0.15',
    ) =>
      commands.push(
        `${color} rg BT /F1 ${size} Tf ${x.toFixed(1)} ${baseline.toFixed(1)} Td (${escaped(value)}) Tj ET`,
      );
    const drawRect = (x: number, top: number, w: number, h: number, color: string) =>
      commands.push(
        `${color} rg ${x.toFixed(1)} ${(top - h).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`,
      );
    const newPage = () => {
      pages.push([]);
      commands = pages[pages.length - 1];
      y = height - 38;
    };
    // Wrap by real Times-Roman glyph widths so text always stays inside its cell.
    const wrap = (value: unknown, maxWidth: number) =>
      wrapByWidth(safe(value), maxWidth, FONT_SIZE);
    drawRect(0, height, width, 7, '0.98 0.58 0.04');
    drawText('MIZANIA  |  BUSINESS REPORT', margin, y, FONT_SIZE, '0.35 0.38 0.33');
    y -= 26;
    drawText(
      title === 'DASHBOARD' ? 'Executive Overview' : this.exportLabel(title),
      margin,
      y,
      22,
      '0.10 0.12 0.10',
    );
    y -= 20;
    if (generated) {
      drawText(generated, margin, y, FONT_SIZE, '0.40 0.43 0.38');
      y -= LINE;
    }
    if (
      title === 'CUSTOMER_ANALYTICS' &&
      report &&
      typeof report === 'object' &&
      !Array.isArray(report)
    ) {
      const customerReport = report as Record<string, unknown>;
      drawText(
        `Period ${safe(customerReport.period)}  |  Currency ${safe(customerReport.currency)}  |  Rank by ${safe(customerReport.segmentBy)}`,
        margin,
        y,
        FONT_SIZE,
        '0.24 0.27 0.23',
      );
      y -= LINE;
      drawText(
        `As of ${safe(customerReport.asOf).slice(0, 10)}  |  Active customers ${safe(customerReport.total)}`,
        margin,
        y,
        FONT_SIZE,
        '0.24 0.27 0.23',
      );
      y -= LINE + 4;
    } else if (
      title === 'SUPPLIER_ANALYTICS' &&
      report &&
      typeof report === 'object' &&
      !Array.isArray(report)
    ) {
      const supplierReport = report as Record<string, unknown>;
      drawText(
        `Period ${safe(supplierReport.period)}  |  Currency ${safe(supplierReport.currency)}`,
        margin,
        y,
        FONT_SIZE,
        '0.24 0.27 0.23',
      );
      y -= LINE;
      drawText(
        `As of ${safe(supplierReport.asOf).slice(0, 10)}  |  Suppliers ${safe(supplierReport.total)}`,
        margin,
        y,
        FONT_SIZE,
        '0.24 0.27 0.23',
      );
      y -= LINE + 4;
    } else if (
      title === 'INVENTORY_DASHBOARD' &&
      report &&
      typeof report === 'object' &&
      !Array.isArray(report)
    ) {
      const inventoryReport = report as Record<string, any>;
      const metrics = inventoryReport.metrics || {};
      drawText(
        `Period ${safe(inventoryReport.period)}  |  Currency ${safe(inventoryReport.currency)}  |  As of ${safe(inventoryReport.asOf).slice(0, 10)}`,
        margin,
        y,
        FONT_SIZE,
        '0.24 0.27 0.23',
      );
      y -= LINE;
      drawText(
        `Costing ${safe(inventoryReport.costingMethod)}  |  Active products ${safe(metrics.activeProducts)}  |  SKUs with stock ${safe(metrics.stockKeepingUnitsWithStock)}`,
        margin,
        y,
        FONT_SIZE,
        '0.24 0.27 0.23',
      );
      y -= LINE;
      drawText(
        `On hand ${safe(metrics.totalQuantity)}  |  Stock value ${safe(inventoryReport.currency)} ${safe(metrics.inventoryValue)}  |  Low-stock pairs ${safe(metrics.lowStockCount)}  |  Locations with stock ${safe(metrics.locationCount)}`,
        margin,
        y,
        FONT_SIZE,
        '0.24 0.27 0.23',
      );
      y -= LINE;
      const definitions = inventoryReport.definitions || {};
      const notes = [
        definitions.inventoryValue,
        definitions.lowStockItems,
        definitions.topMovingProducts,
      ].filter(Boolean);
      for (const note of notes) {
        for (const line of wrap(note, contentWidth)) {
          drawText(line, margin, y, FONT_SIZE, '0.35 0.38 0.33');
          y -= LINE;
        }
      }
      y -= 7;
    }
    let pdfReport = report;
    if (
      ['CUSTOMER_ANALYTICS', 'SUPPLIER_ANALYTICS'].includes(title) &&
      report &&
      typeof report === 'object' &&
      !Array.isArray(report)
    ) {
      const customerPdfReport = { ...(report as Record<string, unknown>) };
      delete customerPdfReport.definitions;
      pdfReport = customerPdfReport;
    }
    let sections = this.exportSections(pdfReport).map((section) => {
      const internalIdHeaders = new Set(
        section.headers.filter((header) =>
          /^(?:business|category|channel|customer|location|product|supplier)\s+id$/i.test(header),
        ),
      );
      if (!internalIdHeaders.size) return section;
      return {
        ...section,
        headers: section.headers.filter((header) => !internalIdHeaders.has(header)),
        rows: section.rows.map((row) =>
          Object.fromEntries(
            Object.entries(row).filter(([header]) => !internalIdHeaders.has(header)),
          ),
        ),
      };
    });
    if (title === 'DASHBOARD') {
      // The Executive Overview PDF follows the visible Overview report. Keep
      // its summary, definitions, revenue/expense series, and top products;
      // hidden cash/customer series and the duplicate internal KPI catalogue
      // remain available in structured exports and the dedicated report tabs.
      sections = sections.map((section) => {
        if (section.title.toLowerCase() === 'charts top products') {
          return {
            ...section,
            title: 'Top Products',
            headers: section.headers.map((header) => (header === 'Period' ? 'Product' : header)),
            rows: section.rows.map((row) => ({
              Product: row.Period,
              Revenue: row.Revenue,
              Quantity: row.Quantity,
            })),
          };
        }
        if (section.title === 'Charts') return { ...section, title: 'Revenue and Expenses' };
        return section;
      });
      sections = sections.filter((section) =>
        ['Key figures', 'Report details', 'Revenue and Expenses', 'Top Products'].includes(
          section.title,
        ),
      );
    }
    if (title === 'PRODUCT_PERFORMANCE') {
      const productLabels: Record<string, string> = {
        'Product Name': 'Product',
        'Product Sku': 'SKU',
        'Category Name': 'Category',
        'Current Stock': 'Stock',
        Quantity: 'Sold',
        Revenue: 'Revenue',
        Cogs: 'COGS',
        Profit: 'Profit',
        'Margin Percent': 'Margin',
        'Inventory Turnover': 'Turns',
        'Estimated Days Of Inventory': 'Days',
        Unit: 'Unit',
      };
      sections = sections.map((section) => {
        if (section.title !== 'Products') return section;
        const headers = section.headers
          .filter((header) => !/^(?:product|category) id$/i.test(header))
          .map((header) => productLabels[header] || header);
        const originalHeaders = section.headers.filter(
          (header) => !/^(?:product|category) id$/i.test(header),
        );
        return {
          ...section,
          headers,
          rows: section.rows.map((row) =>
            Object.fromEntries(
              originalHeaders.map((header, index) => [headers[index], row[header]]),
            ),
          ),
        };
      });
    }
    if (title === 'CUSTOMER_ANALYTICS') {
      const customerLabels: Record<string, string> = {
        'Customer Name': 'Customer',
        'Customer Code': 'Code',
        'Customer Type': 'Type',
        'Total Revenue': 'Revenue',
        'Invoice Count': 'Inv',
        'Average Order Value': 'Avg',
        'Last Purchase Date': 'Last Purchase',
        'Days Inactive': 'Idle Days',
        'Loyalty Score': 'Loyalty',
      };
      sections = sections.map((section) => {
        if (section.title !== 'Customers') return section;
        const headers = section.headers.map((header) => customerLabels[header] || header);
        return {
          ...section,
          headers,
          rows: section.rows.map((row) =>
            Object.fromEntries(
              section.headers.map((header, index) => {
                const value = row[header];
                if (headers[index] === 'Last Purchase' && typeof value === 'string')
                  return [headers[index], value.slice(0, 10)];
                if (headers[index] === 'Loyalty' && typeof value === 'number')
                  return [headers[index], `${value}%`];
                return [headers[index], value];
              }),
            ),
          ),
        };
      });
      sections.push({
        title: 'Metric guide',
        headers: ['Metric', 'Meaning'],
        rows: [
          {
            Metric: 'Revenue',
            Meaning:
              'Selected-period issued invoice totals including tax, less accepted returns dated in the period.',
          },
          {
            Metric: 'Invoices',
            Meaning:
              'Recognized invoices issued in the selected period; returns do not reduce the count.',
          },
          {
            Metric: 'Average order',
            Meaning:
              'Period net revenue divided by period invoices; unavailable when there are no invoices.',
          },
          {
            Metric: 'Last purchase / days idle',
            Meaning:
              'Latest recognized invoice on or before period end; whole days from that date to period end.',
          },
          {
            Metric: 'Loyalty score',
            Meaning:
              'Guide only: 50% revenue rank, 30% invoice-count rank, 20% recency. No purchase history scores 0.',
          },
          {
            Metric: 'Segment',
            Meaning:
              'Inactive: no purchase or over 180 days; At risk: over 90; VIP: score 80 or above; otherwise Regular.',
          },
        ],
      });
      sections = sections.filter((section) => section.title !== 'Report details');
    }
    if (title === 'SUPPLIER_ANALYTICS') {
      const supplierLabels: Record<string, string> = {
        'Supplier Name': 'Supplier',
        'Supplier Code': 'Code',
        'Purchase Order Count': 'POs',
        'Accepted Purchase Value': 'Accepted Value',
        'Accepted Quantity': 'Accept Qty',
        'Rejected Quantity': 'Reject Qty',
        'Damaged Quantity': 'Damage Qty',
        'On Time Delivery Percent': 'On-time %',
        'Quality Score': 'Quality %',
        'Average Lead Time Days': 'Lead Days',
        'Risk Level': 'Risk',
        'Data Coverage': 'Coverage',
      };
      sections = sections.map((section) => {
        if (section.title !== 'Suppliers') return section;
        const headers = section.headers.map((header) => supplierLabels[header] || header);
        return {
          ...section,
          headers,
          rows: section.rows.map((row) =>
            Object.fromEntries(
              section.headers.map((header, index) => {
                const value = row[header];
                if (
                  ['On-time %', 'Quality %'].includes(headers[index]) &&
                  typeof value === 'number'
                )
                  return [headers[index], `${value}%`];
                return [headers[index], value];
              }),
            ),
          ),
        };
      });
      sections.push({
        title: 'Metric guide',
        headers: ['Metric', 'Meaning'],
        rows: [
          {
            Metric: 'Purchase orders',
            Meaning:
              'Non-draft, non-cancelled orders dated in the selected period; this is an order cohort.',
          },
          {
            Metric: 'Accepted value',
            Meaning:
              'Accepted quantity at PO line value after line discount. Freight, tax, and later supplier returns are excluded.',
          },
          {
            Metric: 'Accepted / rejected / damaged',
            Meaning:
              'Item quantities on processed GRNs through the selected end date. Fully rejected GRNs never count accepted quantity.',
          },
          {
            Metric: 'On-time delivery',
            Meaning:
              'Share of accepted units received by their expected date; unavailable without expected dates. Coverage shows the share of accepted units with a due date.',
          },
          {
            Metric: 'Quality score',
            Meaning:
              'Accepted quantity divided by accepted, rejected, and damaged quantity; unavailable without inspected quantity.',
          },
          {
            Metric: 'Lead time',
            Meaning:
              'Average whole days from each order date to its first processed GRN; unavailable without a processed GRN.',
          },
          {
            Metric: 'Risk',
            Meaning:
              'HIGH if on-time is below 70% or quality below 85%; MEDIUM if on-time is below 90% or quality below 95%; otherwise LOW. UNKNOWN when measures or expected-date coverage are incomplete.',
          },
        ],
      });
      sections = sections.filter((section) => section.title !== 'Report details');
    }
    if (title === 'INVENTORY_DASHBOARD') {
      const inventoryLabels: Record<string, string> = {
        Sku: 'SKU',
        'Product Name': 'Product',
        'Location Name': 'Location',
        Quantity: 'Qty',
        'Minimum Stock': 'Min',
        'Reorder Level': 'Reorder',
        'Below Minimum': 'Below min',
        'At Or Below Reorder Level': 'At reorder',
        'Days To Stockout': 'Stockout',
      };
      sections = sections.map((section) => {
        if (section.title !== 'Low Stock Items') return section;
        const headers = section.headers.map((header) => inventoryLabels[header] || header);
        return {
          ...section,
          headers,
          rows: section.rows.map((row) =>
            Object.fromEntries(
              section.headers.map((header, index) => [headers[index], row[header]]),
            ),
          ),
        };
      });
      // Summary metrics and snapshot definitions are printed below the title;
      // keep the first data table with them instead of orphaning the title on
      // a mostly empty first page to fit the verbose flattened detail table.
      sections = sections.filter((section) => section.title !== 'Report details');
    }
    if (title === 'FORECAST' && report && typeof report === 'object') {
      const forecastReport = report as Record<string, unknown>;
      if (forecastReport.unit !== 'Units' && typeof forecastReport.currency === 'string') {
        const currencyCode = forecastReport.currency;
        const formatAmount = (value: unknown) =>
          typeof value === 'number'
            ? `${currencyCode} ${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)}`
            : value;
        sections = sections.map((section) => {
          if (section.title === 'Forecast') {
            return {
              ...section,
              rows: section.rows.map((row) => ({
                ...row,
                Predicted: formatAmount(row.Predicted),
                'Low Confidence': formatAmount(row['Low Confidence']),
                'High Confidence': formatAmount(row['High Confidence']),
              })),
            };
          }
          if (section.title === 'Historical Periods') {
            return {
              ...section,
              rows: section.rows.map((row) => ({ ...row, Value: formatAmount(row.Value) })),
            };
          }
          return section;
        });
      }
    }
    for (const section of sections) {
      const columnWeights = section.headers.map((header) => {
        const label = header.toLowerCase();
        if (title === 'PRODUCT_PERFORMANCE' && section.title === 'Products') {
          const productWeights: Record<string, number> = {
            product: 2.4,
            sku: 2.25,
            category: 1.65,
            stock: 0.8,
            sold: 0.75,
            revenue: 1.1,
            cogs: 1,
            profit: 0.95,
            margin: 0.9,
            turns: 0.85,
            days: 1,
            unit: 0.8,
          };
          return productWeights[label] || 0.9;
        }
        if (title === 'CUSTOMER_ANALYTICS' && section.title === 'Customers') {
          const customerWeights: Record<string, number> = {
            customer: 4.2,
            code: 1.5,
            type: 1.45,
            revenue: 1.25,
            inv: 0.6,
            avg: 0.85,
            'last purchase': 1.35,
            'idle days': 0.8,
            loyalty: 1.05,
            segment: 1.15,
          };
          return customerWeights[label] || 1;
        }
        if (title === 'SUPPLIER_ANALYTICS' && section.title === 'Suppliers') {
          const supplierWeights: Record<string, number> = {
            supplier: 3,
            code: 1.7,
            orders: 0.8,
            'accepted value': 1.5,
            'accept qty': 0.95,
            'reject qty': 0.95,
            'damage qty': 0.95,
            'on-time %': 1.2,
            'quality %': 1.1,
            'lead days': 0.9,
            risk: 1.8,
            coverage: 2.5,
          };
          return supplierWeights[label] || 1;
        }
        if (title === 'INVENTORY_DASHBOARD' && section.title === 'Low Stock Items') {
          const inventoryWeights: Record<string, number> = {
            sku: 1.6,
            product: 2.4,
            location: 1.7,
            qty: 0.65,
            min: 0.9,
            reorder: 1.25,
            'below min': 1.45,
            'at reorder': 1.7,
            stockout: 1.5,
          };
          return inventoryWeights[label] || 1;
        }
        if (/^channel$/.test(label)) return 2.5;
        if (/(formula|definition|description|message|notes|reason)/.test(label)) return 3;
        if (
          /(name|product|customer|supplier|account|field|metric|period|date|invoice|location|category)/.test(
            label,
          )
        )
          return 2;
        if (/(status|trend|unit|quantity|count|percent|margin|sku)/.test(label)) return 1.15;
        return 1.5;
      });
      const totalColumnWeight = columnWeights.reduce((sum, weight) => sum + weight, 0) || 1;
      const tableContentWidth = contentWidth - 10;
      const columnGap =
        title === 'SUPPLIER_ANALYTICS' && section.title === 'Suppliers'
          ? 10
          : title === 'INVENTORY_DASHBOARD' && section.title === 'Low Stock Items'
            ? 8
            : 0;
      const weightedColumnWidth = Math.max(
        0,
        tableContentWidth - columnGap * Math.max(0, columnWeights.length - 1),
      );
      const rows = section.rows.length
        ? section.rows
        : [{ Status: 'No data for the selected period' }];
      // Every column is at least as wide as its longest word (header included, measured in real
      // Times-Roman widths) so codes, statuses and amounts never break mid-word; the remaining
      // space is shared by weight. Very wide content falls back to the weighted split.
      const longestWord = (value: unknown) =>
        Math.max(
          0,
          ...safe(value)
            .split(/\s+/)
            .map((word) => textWidth(word, FONT_SIZE)),
        );
      const minimumWidths = section.headers.map((header) =>
        Math.min(
          weightedColumnWidth * 0.4,
          Math.max(
            longestWord(this.exportLabel(header)),
            ...rows.map((row) => longestWord(row[header])),
          ) + 12,
        ),
      );
      const minimumTotal = minimumWidths.reduce((sum, width) => sum + width, 0);
      const columnWidths =
        minimumTotal <= weightedColumnWidth
          ? minimumWidths.map(
              (width, index) =>
                width +
                ((weightedColumnWidth - minimumTotal) * columnWeights[index]) / totalColumnWeight,
            )
          : columnWeights.map((weight) => (weightedColumnWidth * weight) / totalColumnWeight);
      const preparedRows = rows.map((row, rowIndex) => {
        const cells = section.headers.map((header, index) =>
          wrap(row[header], columnWidths[index] - 10),
        );
        return {
          rowIndex,
          cells,
          height: Math.max(LINE + 8, Math.max(1, ...cells.map((cell) => cell.length)) * LINE + 8),
        };
      });
      const completeSectionHeight =
        28 + 29 + preparedRows.reduce((sum, row) => sum + row.height, 0) + 12;
      const remainingPageHeight = y - 42;
      const freshPageHeight = height - 38 - 42;
      if (
        !(title === 'INVENTORY_DASHBOARD' && section.title === 'Low Stock Items') &&
        completeSectionHeight <= freshPageHeight &&
        completeSectionHeight > remainingPageHeight
      )
        newPage();
      if (y < 75) newPage();
      drawRect(margin, y + 12, contentWidth, 22, '0.98 0.95 0.87');
      drawText(this.exportLabel(section.title), margin + 8, y - 3, 14, '0.42 0.24 0.02');
      y -= 28;
      const drawHeader = () => {
        if (y < 55) newPage();
        const headerCells = section.headers.map((header, index) =>
          wrap(this.exportLabel(header), columnWidths[index] - 10),
        );
        const headerHeight = Math.max(
          LINE + 10,
          Math.max(1, ...headerCells.map((cell) => cell.length)) * LINE + 10,
        );
        drawRect(margin, y + 13, contentWidth, headerHeight, '0.17 0.18 0.16');
        let x = margin + 5;
        headerCells.forEach((headerLines, index) => {
          headerLines.forEach((line, lineIndex) =>
            drawText(line, x, y - lineIndex * LINE, FONT_SIZE, '1 1 1'),
          );
          x += columnWidths[index] + columnGap;
        });
        y -= headerHeight + 2;
      };
      drawHeader();
      preparedRows.forEach(({ rowIndex, cells, height: rowHeight }) => {
        if (y - rowHeight < 42) {
          newPage();
          drawHeader();
        }
        if (rowIndex % 2) drawRect(margin, y + 10, contentWidth, rowHeight, '0.965 0.97 0.955');
        let x = margin + 5;
        cells.forEach((cell, index) => {
          cell.forEach((line, lineIndex) => drawText(line, x, y - lineIndex * LINE, FONT_SIZE));
          x += columnWidths[index] + columnGap;
        });
        y -= rowHeight;
      });
      y -= 12;
    }
    const objects: string[] = [];
    const addObject = (value: string) => {
      objects.push(value);
      return objects.length;
    };
    const catalogId = addObject('');
    const pagesId = addObject('');
    const fontId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>');
    const pageIds: number[] = [];
    pages.forEach((pageCommands, index) => {
      pageCommands.push(
        `0.42 0.45 0.40 rg BT /F1 12 Tf ${width - margin - 78} 20 Td (Page ${index + 1} of ${pages.length}) Tj ET`,
      );
      const stream = pageCommands.join('\n');
      const streamId = addObject(
        `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`,
      );
      pageIds.push(
        addObject(
          `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${streamId} 0 R >>`,
        ),
      );
    });
    objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] =
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
    let pdf = '%PDF-1.4\n';
    const offsets = [0];
    objects.forEach((object, index) => {
      offsets.push(Buffer.byteLength(pdf, 'ascii'));
      pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    });
    const xrefOffset = Buffer.byteLength(pdf, 'ascii');
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
    return Buffer.from(pdf, 'ascii');
  }

  private zipFiles(files: Array<[string, string]>): Buffer {
    const localParts: Buffer[] = [];
    const centralParts: Buffer[] = [];
    let offset = 0;
    const crc32 = (buffer: Buffer) => {
      let crc = 0xffffffff;
      for (const byte of buffer) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
      return (crc ^ 0xffffffff) >>> 0;
    };
    for (const [path, body] of files) {
      const name = Buffer.from(path, 'utf8');
      const uncompressed = Buffer.from(body, 'utf8');
      const compressed = deflateRawSync(uncompressed);
      const crc = crc32(uncompressed);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0x0800, 6);
      local.writeUInt16LE(8, 8);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(compressed.length, 18);
      local.writeUInt32LE(uncompressed.length, 22);
      local.writeUInt16LE(name.length, 26);
      localParts.push(local, name, compressed);
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(20, 4);
      central.writeUInt16LE(20, 6);
      central.writeUInt16LE(0x0800, 8);
      central.writeUInt16LE(8, 10);
      central.writeUInt32LE(crc, 16);
      central.writeUInt32LE(compressed.length, 20);
      central.writeUInt32LE(uncompressed.length, 24);
      central.writeUInt16LE(name.length, 28);
      central.writeUInt32LE(offset, 42);
      centralParts.push(central, name);
      offset += local.length + name.length + compressed.length;
    }
    const centralDirectory = Buffer.concat(centralParts);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(centralDirectory.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...localParts, centralDirectory, end]);
  }

  async getMyActivity(userId: string, days = 30) {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    // Activity days are the user's business calendar days (EAT), not UTC days.
    const owner = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { business: { select: { timezone: true } } },
    });
    const timeZone = owner?.business?.timezone || 'Africa/Dar_es_Salaam';
    const dayOf = (date: Date) => businessLocalDay(date, timeZone);
    // System/noise events (report views, sessions, authz checks) are excluded in
    // the query itself — otherwise they flood the newest rows and `take` would
    // cut off every genuine action, leaving only Ask AI visible.
    const NOISE_ENTITY_TYPES = ['AnalyticsReport', 'UserSession', 'Authorization'];
    const [sessions, actions, copilotMessages] = await Promise.all([
      this.prisma.userSession.findMany({
        where: { userId, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: { id: true, createdAt: true, ipAddress: true, userAgent: true },
      }),
      this.prisma.auditLog.findMany({
        where: {
          userId,
          createdAt: { gte: since },
          entityType: { notIn: NOISE_ENTITY_TYPES },
        },
        orderBy: { createdAt: 'desc' },
        take: 2000,
        select: {
          id: true,
          createdAt: true,
          action: true,
          entityType: true,
          entityId: true,
          description: true,
        },
      }),
      this.prisma.copilotConversation
        .findMany({
          where: { userId },
          select: { id: true },
        })
        .then((convos) =>
          this.prisma.copilotMessage.findMany({
            where: {
              conversationId: { in: convos.map((c) => c.id) },
              role: 'user',
              createdAt: { gte: since },
            },
            orderBy: { createdAt: 'desc' },
            take: 50,
            select: { id: true, createdAt: true, content: true },
          }),
        )
        .catch(() => [] as Array<{ id: string; createdAt: Date; content: string }>),
    ]);

    const meaningful = actions;

    const byDay = new Map<string, number>();
    const byModule = new Map<string, number>();
    const activeDates = new Set<string>();
    for (let i = days - 1; i >= 0; i -= 1) {
      byDay.set(dayOf(new Date(Date.now() - i * 24 * 60 * 60 * 1000)), 0);
    }
    for (const row of meaningful) {
      const day = dayOf(row.createdAt);
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
      activeDates.add(day);
      byModule.set(row.entityType, (byModule.get(row.entityType) ?? 0) + 1);
    }
    for (const msg of copilotMessages) {
      const day = dayOf(msg.createdAt);
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
      activeDates.add(day);
      byModule.set('Ask AI', (byModule.get('Ask AI') ?? 0) + 1);
    }
    for (const session of sessions) activeDates.add(dayOf(session.createdAt));

    const recentActions = [
      ...meaningful.slice(0, 15).map((row) => ({
        id: row.id,
        kind: 'ACTION' as const,
        label: row.description || `${row.action} ${row.entityType}`,
        module: row.entityType,
        createdAt: row.createdAt,
      })),
      ...copilotMessages.slice(0, 10).map((msg) => ({
        id: msg.id,
        kind: 'ASK_AI' as const,
        label: msg.content.length > 90 ? `${msg.content.slice(0, 90)}…` : msg.content,
        module: 'Ask AI',
        createdAt: msg.createdAt,
      })),
    ]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 20);

    return {
      days,
      summary: {
        sessions: sessions.length,
        actions: meaningful.length,
        activeDays: activeDates.size,
        topModule: [...byModule.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      },
      daily: [...byDay.entries()].map(([date, count]) => ({ date, count })),
      modules: [...byModule.entries()]
        .map(([module, count]) => ({ module, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
      sessions: sessions.map((s) => ({
        id: s.id,
        startedAt: s.createdAt,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
      })),
      recentActions,
    };
  }

  /** Forward-looking cash position: expected receipts from open invoices by due date; committed payables are supplier PO balances plus unpaid approved-expense balances. */
  async getCashFlowForecast(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { currency: true },
    });
    const currency = business?.currency || 'TZS';
    const now = Date.now();
    const DAY = 24 * 60 * 60 * 1000;

    // Payables use the same figures as the dashboard and Business position report:
    // supplier purchase-order balances plus the unpaid balance of approved expenses
    // (partial expense payments reduce what is still owed).
    const [invoices, position, unpaidExpenseCount] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          status: { in: ['ISSUED', 'PARTIALLY_PAID', 'OVERDUE'] },
          balance: { gt: 0 },
        },
        select: { balance: true, dueDate: true, invoiceNumber: true },
      }),
      this.payments.getFinancialSummary(businessId, {} as any),
      this.prisma.expense.count({ where: { businessId, status: 'APPROVED' } }),
    ]);

    const receivables = {
      overdue: 0,
      next7: 0,
      next14: 0,
      next30: 0,
      next60: 0,
      later: 0,
      undated: 0,
    };
    let receivableCount = 0;
    for (const inv of invoices) {
      const amt = inv.balance || 0;
      receivableCount += 1;
      if (!inv.dueDate) {
        receivables.undated += amt;
        continue;
      }
      const days = (inv.dueDate.getTime() - now) / DAY;
      if (days < 0) receivables.overdue += amt;
      else if (days <= 7) receivables.next7 += amt;
      else if (days <= 14) receivables.next14 += amt;
      else if (days <= 30) receivables.next30 += amt;
      else if (days <= 60) receivables.next60 += amt;
      else receivables.later += amt;
    }
    const r2 = (n: number) => Math.round(n * 100) / 100;
    // Receivables come from the same source as payables (the financial summary), so customer
    // opening balances count too; balances without a due date (opening balances, less customer
    // credits) are shown as undated instead of being left out of the forecast.
    const invoiceReceivables = r2(Object.values(receivables).reduce((a, b) => a + b, 0));
    const totalReceivables = r2(position.totalReceivables ?? invoiceReceivables);
    receivables.undated += totalReceivables - invoiceReceivables;
    const next30In = r2(
      receivables.next7 + receivables.next14 + receivables.next30 + receivables.overdue,
    );

    const supplierPayables = r2(position.totalPayables || 0);
    const unpaidExpenses = r2(position.unpaidExpenses || 0);
    const payablesTotal = r2(supplierPayables + unpaidExpenses);

    return {
      currency,
      receivables: {
        ...receivables,
        overdue: r2(receivables.overdue),
        next7: r2(receivables.next7),
        next14: r2(receivables.next14),
        next30: r2(receivables.next30),
        next60: r2(receivables.next60),
        later: r2(receivables.later),
        undated: r2(receivables.undated),
        total: totalReceivables,
        invoiceBalances: invoiceReceivables,
        count: receivableCount,
        definition:
          'Total matches the financial summary (open invoices plus customer opening balances, less customer credits); amounts without a due date are listed as undated and are not counted as expected within 60 days.',
      },
      expectedInflow: {
        next7: r2(receivables.next7 + receivables.overdue),
        next14: r2(receivables.next7 + receivables.next14 + receivables.overdue),
        next30: next30In,
        next60: r2(next30In + receivables.next60),
      },
      payables: {
        committedUnpaid: payablesTotal,
        supplierPayables,
        unpaidExpenses,
        count: unpaidExpenseCount,
      },
      netNext30: r2(next30In - payablesTotal),
    };
  }
}
