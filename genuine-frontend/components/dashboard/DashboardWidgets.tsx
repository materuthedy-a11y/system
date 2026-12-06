'use client';

import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  Boxes,
  CircleDollarSign,
  CreditCard,
  Minus,
  PackageSearch,
  Receipt,
  ShoppingBag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import type {
  DashboardExecutiveData,
  DashboardMetric,
  DashboardTransaction,
  ExpenseBreakdownRow,
  LowStockRow,
} from '@/lib/api/dashboard';
import { EmptyState } from '@/components/ui/EmptyState';
import { AnimatedNumber } from '@/components/ui/AnimatedNumber';
import { formatBusinessDate } from '@/lib/format/businessDate';

const panel = 'min-w-0 max-w-full rounded-2xl border border-amber-200/80 bg-amber-50/80 p-5 shadow-sm shadow-amber-950/[0.03] dark:border-[var(--border-1)] dark:bg-[var(--surface-1)] sm:p-6';
const performancePanel = 'min-w-0 max-w-full rounded-2xl border border-amber-200/80 bg-amber-50/80 p-5 shadow-sm shadow-amber-950/[0.03] dark:border-[var(--border-1)] dark:bg-[var(--surface-1)] dark:shadow-black/20 sm:p-6';
const spendingPanel = 'min-w-0 max-w-full rounded-2xl border border-amber-200/80 bg-amber-50/80 p-5 shadow-sm shadow-amber-950/[0.03] dark:border-[var(--border-1)] dark:bg-[var(--surface-1)] dark:shadow-black/20 sm:p-6';
const lavenderPanel = 'min-w-0 max-w-full rounded-2xl border border-violet-200/80 bg-violet-50/80 p-5 shadow-sm shadow-violet-950/[0.03] dark:border-[var(--border-1)] dark:bg-[var(--surface-1)] dark:shadow-black/20 sm:p-6';

export function formatMoney(value: number, currency: string) {
  const amount = new Intl.NumberFormat('en-TZ', {
    notation: 'standard',
    maximumFractionDigits: 2,
  }).format(value);
  return `${amount} ${currency}`;
}

function formatDate(value: string) {
  return formatBusinessDate(value);
}

function formatPeriod(value: string) {
  if (/^\d{4}-\d{2}$/.test(value)) {
    const [year, month] = value.split('-').map(Number);
    return new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit' }).format(new Date(year, month - 1, 1));
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(new Date(year, month - 1, day));
  }
  return value;
}

function IconForMetric({ name }: { name: string }) {
  const normalized = name.toLowerCase();
  const Icon = normalized.includes('expense') ? Receipt
    : normalized.includes('profit') ? TrendingUp
      : normalized.includes('margin') ? CircleDollarSign
        : normalized.includes('cash') ? Wallet
          : normalized.includes('receivable') || normalized.includes('payable') ? CreditCard
            : normalized.includes('inventory') ? Boxes
              : normalized.includes('purchase') ? ShoppingBag
                : Banknote;
  return <Icon size={18} strokeWidth={1.8} />;
}

function formatMetric(metric: DashboardMetric, currency: string, value = metric.value) {
  if (metric.unit === '%') return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value)}%`;
  if (metric.unit === 'Invoices' || metric.unit === 'Units' || metric.unit === 'Times') {
    return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value)} ${metric.unit.toLowerCase()}`;
  }
  return formatMoney(value, currency);
}

export function MetricCard({
  metric,
  currency,
  invertTrend = false,
  href,
}: {
  metric: DashboardMetric;
  currency: string;
  invertTrend?: boolean;
  href: string;
}) {
  const delta = metric.changePercent;
  const positive = metric.trend === 'UP';
  const negative = metric.trend === 'DOWN';
  const favorable = (positive && !invertTrend) || (negative && invertTrend);
  const unfavorable = (negative && !invertTrend) || (positive && invertTrend);
  const changeClass = favorable ? 'text-emerald-700 dark:text-emerald-300' : unfavorable ? 'text-rose-700 dark:text-rose-300' : 'text-[#777b73] dark:text-[#afb5ac]';
  const TrendIcon = positive ? ArrowUpRight : negative ? ArrowDownRight : Minus;

  return (
    <Link href={href} aria-label={`View details for ${metric.label || metric.name}`} className="group block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 dark:focus-visible:ring-emerald-400 dark:focus-visible:ring-offset-[var(--surface-0)]">
    <article className="relative isolate flex h-full min-h-[168px] flex-col overflow-hidden rounded-2xl border border-amber-200/80 bg-amber-50/80 p-4 shadow-sm shadow-amber-950/[0.03] transition hover:-translate-y-0.5 hover:border-amber-300 hover:shadow-md group-hover:border-amber-300 dark:border-[var(--border-1)] dark:bg-[var(--surface-1)] dark:shadow-black/20 dark:group-hover:border-[#638b70] sm:min-h-[176px] sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-[#777b73]">{metric.label || metric.name}</p>
          <p className="mt-3 text-xl font-semibold tracking-tight tabular-nums text-[#20211f] dark:text-white sm:text-2xl"><AnimatedNumber value={metric.value} format={(value) => formatMetric(metric, currency, value)} /></p>
        </div>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e8f5ee] text-[#087b59] dark:bg-[var(--success-soft)] dark:text-[#7dd3a7]"><IconForMetric name={metric.name} /></span>
      </div>
      <div className="mt-4 flex min-h-5 items-center gap-1.5 text-xs">
        {delta === null ? (
          <span className="text-[#777b73]">No previous-period baseline</span>
        ) : (
          <>
            <TrendIcon size={15} className={changeClass} />
            <span className={`font-semibold ${changeClass}`}>{delta > 0 ? '+' : ''}{delta.toFixed(1)}%</span>
            <span className="text-[#95988f]">vs previous period</span>
          </>
        )}
      </div>
      <span className="mt-auto pt-3 inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300">View details <span aria-hidden="true">→</span></span>
    </article>
    </Link>
  );
}

export function ProfitMarginSphere({ metric }: { metric: DashboardMetric }) {
  const margin = Math.max(0, Math.min(100, metric.value));
  return (
    <section className="relative isolate flex min-h-[190px] min-w-0 items-center justify-between gap-4 overflow-hidden rounded-2xl border border-amber-200/80 bg-amber-50/80 p-5 shadow-sm dark:border-[var(--border-1)] dark:bg-[var(--surface-1)] sm:p-6" aria-label={`${metric.label || metric.name}: ${formatMetric(metric, '')}`}>
      <div className="relative z-10 min-w-0 self-start">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#315c45] dark:text-emerald-300">Business health</p>
        <h2 className="mt-1 text-base font-semibold text-[#292d27] dark:text-white">Net profit margin</h2>
        <p className="mt-2 max-w-[15rem] text-xs leading-5 text-[#626b61] dark:text-white/60">Net income as a share of revenue for the selected period.</p>
      </div>
      <div className="relative grid h-32 w-32 shrink-0 place-items-center sm:h-36 sm:w-36" role="img" aria-label={`Net profit margin ${formatMetric(metric, '')}`}>
        <span aria-hidden="true" className="absolute inset-0 rounded-full blur-xl" style={{ background: `radial-gradient(circle, rgba(217,166,54,${0.16 + margin / 500}) 0%, rgba(49,92,69,${0.1 + margin / 700}) 48%, transparent 75%)` }} />
        <span aria-hidden="true" className="absolute inset-[12%] rounded-full border border-[#c69a31]/50 shadow-[0_0_24px_rgba(198,154,49,0.18)]" />
        <span aria-hidden="true" className="absolute inset-[24%] rounded-full" style={{ background: 'radial-gradient(circle at 34% 28%, #fff4c7 0%, #d9a636 30%, #8a6b2a 67%, #315c45 100%)', boxShadow: 'inset -10px -12px 22px rgba(24,31,26,.38), inset 7px 6px 14px rgba(255,255,255,.5), 0 0 20px rgba(217,166,54,.38)' }} />
        <span className="relative z-10 text-xl font-bold tracking-tight tabular-nums text-white drop-shadow-[0_1px_3px_rgba(0,0,0,.55)] sm:text-2xl">{formatMetric(metric, '')}</span>
      </div>
    </section>
  );
}

function EmptyPanel({ children }: { children: string }) {
  return <p className="rounded-xl border border-dashed border-[#d9ddd4] px-4 py-8 text-center text-sm text-[#858880]">{children}</p>;
}

export function RevenueExpenseChart({ data, currency }: { data: DashboardExecutiveData; currency: string }) {
  const [activePoint, setActivePoint] = useState<number | null>(null);
  const labels = data.charts.periods;
  const series = data.charts.revenueVsExpenses;
  const revenue = series.find((row) => row.label.toLowerCase() === 'revenue')?.data || [];
  const expenses = series.find((row) => row.label.toLowerCase() === 'expenses')?.data || [];
  const max = Math.max(0, ...revenue, ...expenses);
  // Returns can exceed sales in a period, so the scale includes negative values too.
  const min = Math.min(0, ...revenue, ...expenses);
  const span = max - min;
  const width = 680;
  const height = 260;
  const padX = 34;
  const padTop = 18;
  const padBottom = 38;
  const chartBottom = height - padBottom;
  const pointsFor = (values: number[]) => labels.map((label, index) => ({
    x: labels.length <= 1 ? width / 2 : padX + (index / (labels.length - 1)) * (width - padX * 2),
    y: span === 0 ? chartBottom : padTop + ((max - (values[index] || 0)) / span) * (chartBottom - padTop),
    value: values[index] || 0,
    label,
  }));
  const revenuePoints = pointsFor(revenue);
  const expensePoints = pointsFor(expenses);
  const linePath = (points: Array<{ x: number; y: number }>) => points.map((point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`;
    const previous = points[index - 1];
    const controlOffset = (point.x - previous.x) * 0.38;
    return `C ${previous.x + controlOffset} ${previous.y}, ${point.x - controlOffset} ${point.y}, ${point.x} ${point.y}`;
  }).join(' ');
  const baseline = span === 0 ? chartBottom : padTop + (max / span) * (chartBottom - padTop);
  const areaPath = (points: Array<{ x: number; y: number }>) => points.length
    ? `${linePath(points)} L ${points[points.length - 1].x} ${baseline} L ${points[0].x} ${baseline} Z`
    : '';
  const visibleLabelIndexes = labels.map((_, index) => index).filter((index) => index === 0 || index === labels.length - 1 || index % Math.max(1, Math.ceil(labels.length / 5)) === 0);

  return (
    <section className={performancePanel} aria-labelledby="revenue-chart-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-[#c24e00]">Performance</p><h2 id="revenue-chart-title" className="mt-1 text-base font-semibold text-[#292d27]">Revenue and expenses</h2></div>
        <div className="flex gap-4 text-xs"><span className="flex items-center gap-1.5 font-semibold text-[#167346]"><i className="h-2 w-2 rounded-full bg-[#167346]" />Revenue</span><span className="flex items-center gap-1.5 font-semibold text-[#c24e00]"><i className="h-2 w-2 rounded-full bg-[#ff7600]" />Expenses</span></div>
      </div>
      {labels.length === 0 ? <div className="mt-5"><EmptyState compact title="No periods are available for the selected range." /></div> : (
        <div className="relative mt-5 min-w-0">
          {span === 0 ? <div className="mb-3"><EmptyState compact title="No revenue or expense activity in this range; chart values are zero." /></div> : null}
            {activePoint !== null && revenuePoints[activePoint] ? <div role="status" className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-xl border border-white/15 bg-[#20211f]/95 px-3 py-2 text-xs text-white shadow-xl backdrop-blur-md" style={{ left: `${(revenuePoints[activePoint].x / width) * 100}%`, top: `${(revenuePoints[activePoint].y / height) * 100}%` }}><p className="font-semibold">{formatPeriod(labels[activePoint])}</p><p className="mt-1 text-emerald-300">Revenue · {formatMoney(revenuePoints[activePoint].value, currency)}</p><p className="text-amber-300">Expenses · {formatMoney(expensePoints[activePoint]?.value || 0, currency)}</p></div> : null}
            <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="Revenue and expenses area chart by period" className="h-48 w-full max-w-full sm:h-64" onMouseLeave={() => setActivePoint(null)}>
              <defs>
                <linearGradient id="revenue-area-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#167346" stopOpacity="0.24" /><stop offset="100%" stopColor="#167346" stopOpacity="0.015" /></linearGradient>
                <linearGradient id="expenses-area-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#ff7600" stopOpacity="0.24" /><stop offset="100%" stopColor="#ff7600" stopOpacity="0.015" /></linearGradient>
              </defs>
              {[0, 1, 2, 3].map((step) => {
                const y = padTop + (step / 3) * (chartBottom - padTop);
                return <line key={step} x1={padX} x2={width - padX} y1={y} y2={y} style={{ stroke: 'var(--border-1)' }} strokeDasharray="4 6" />;
              })}
              <path key={`expense-area-${linePath(expensePoints)}`} className="chart-area-reveal" d={areaPath(expensePoints)} fill="url(#expenses-area-fill)" />
              <path key={`revenue-area-${linePath(revenuePoints)}`} className="chart-area-reveal" d={areaPath(revenuePoints)} fill="url(#revenue-area-fill)" />
              <path key={`expense-line-${linePath(expensePoints)}`} pathLength={1} className="chart-line-draw" d={linePath(expensePoints)} fill="none" stroke="#ff7600" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              <path key={`revenue-line-${linePath(revenuePoints)}`} pathLength={1} className="chart-line-draw" d={linePath(revenuePoints)} fill="none" stroke="#167346" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" style={{ animationDelay: '140ms' }} />
              {activePoint !== null && revenuePoints[activePoint] ? <line x1={revenuePoints[activePoint].x} x2={revenuePoints[activePoint].x} y1={padTop} y2={chartBottom} stroke="#8b9187" strokeOpacity=".55" strokeDasharray="3 4"/> : null}
              {revenuePoints.map((point, index) => <circle key={`revenue-point-${point.label}-${point.value}`} tabIndex={0} aria-label={`${formatPeriod(point.label)} · Revenue ${formatMoney(point.value, currency)} · Expenses ${formatMoney(expensePoints[index]?.value || 0, currency)}`} onPointerEnter={() => setActivePoint(index)} onFocus={() => setActivePoint(index)} onBlur={() => setActivePoint(null)} className="chart-point-appear cursor-crosshair outline-none focus-visible:stroke-[#c99d39]" style={{ animationDelay: `${350 + index * 55}ms` }} cx={point.x} cy={point.y} r={activePoint === index ? 6 : labels.length <= 10 ? 4 : 2.5} fill="white" stroke="#167346" strokeWidth="2"><title>{`${formatPeriod(point.label)} · Revenue ${formatMoney(point.value, currency)} · Expenses ${formatMoney(expensePoints[index]?.value || 0, currency)}`}</title></circle>)}
              {expensePoints.map((point, index) => <circle key={`expense-point-${point.label}-${point.value}`} tabIndex={0} aria-label={`${formatPeriod(point.label)} · Expenses ${formatMoney(point.value, currency)} · Revenue ${formatMoney(revenuePoints[index]?.value || 0, currency)}`} onPointerEnter={() => setActivePoint(index)} onFocus={() => setActivePoint(index)} onBlur={() => setActivePoint(null)} className="chart-point-appear cursor-crosshair outline-none focus-visible:stroke-[#c99d39]" style={{ animationDelay: `${450 + index * 55}ms` }} cx={point.x} cy={point.y} r={activePoint === index ? 5.5 : labels.length <= 10 ? 3.5 : 2} fill="#ff7600" stroke="#c24e00" strokeWidth="1.5"><title>{`${formatPeriod(point.label)} · Expenses ${formatMoney(point.value, currency)} · Revenue ${formatMoney(revenuePoints[index]?.value || 0, currency)}`}</title></circle>)}
              {visibleLabelIndexes.map((index) => <text key={`period-label-${index}`} x={revenuePoints[index]?.x || padX} y={height - 8} textAnchor={index === 0 ? 'start' : index === labels.length - 1 ? 'end' : 'middle'} fill="#747a68" fontSize="11">{formatPeriod(labels[index])}</text>)}
            </svg>
          <ul className="sr-only" aria-label="Revenue and expenses by period">
            {labels.map((label, index) => <li key={`${label}-accessible-${index}`}>{formatPeriod(label)}: revenue {formatMoney(revenue[index] || 0, currency)}, expenses {formatMoney(expenses[index] || 0, currency)}.</li>)}
          </ul>
          <p className="mt-2 text-right text-xs text-[#747a68]">Values use {currency}; hover a point for its exact amount.</p>
        </div>
      )}
    </section>
  );
}

export function SalesTrendChart({ data, currency }: { data: DashboardExecutiveData; currency: string }) {
  const { labels, values } = data.charts.salesTrend;
  const width = 640;
  const height = 220;
  const padX = 24;
  const padTop = 18;
  const padBottom = 28;
  const max = Math.max(0, ...values);
  const points = values.map((value, index) => ({
    x: labels.length <= 1 ? width / 2 : padX + (index / (labels.length - 1)) * (width - padX * 2),
    y: max === 0 ? height - padBottom : padTop + (1 - value / max) * (height - padTop - padBottom),
    value,
    label: labels[index] || '',
  }));
  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(' ');

  return (
    <section className={performancePanel} aria-labelledby="sales-trend-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-[#c24e00]">Sales performance</p><h2 id="sales-trend-title" className="mt-1 text-base font-semibold text-[#292d27]">Revenue trend</h2></div>
        <span className="text-xs text-[#858880]">{labels.length} periods · {currency}</span>
      </div>
      {points.length === 0 ? <div className="mt-5"><EmptyState compact title="No periods are available for the selected range." /></div> : <>
        {max <= 0 ? <div className="mt-4"><EmptyState compact title="No issued sales in this range; the trend is at zero." /></div> : null}
        <div className="mt-5 min-w-0">
          <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={`Revenue trend across ${points.length} periods`} className="h-48 w-full max-w-full sm:h-56">
            {[0, 1, 2, 3].map((step) => {
              const y = padTop + (step / 3) * (height - padTop - padBottom);
              return <line key={step} x1={padX} x2={width - padX} y1={y} y2={y} style={{ stroke: 'var(--border-1)' }} strokeDasharray="4 5" />;
            })}
            <path key={path} pathLength={1} className="chart-line-draw" d={path} fill="none" stroke="#167346" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            {points.map((point, index) => <g key={`${point.label}-${point.value}-${index}`}><circle className="chart-point-appear" style={{ animationDelay: `${260 + index * 65}ms` }} cx={point.x} cy={point.y} r="5" fill="#fff" stroke="#167346" strokeWidth="3"><title>{`${formatPeriod(point.label)}: ${formatMoney(point.value, currency)}`}</title></circle>{(index === 0 || index === points.length - 1 || points.length <= 7) ? <text x={point.x} y={height - 5} textAnchor={index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'} fill="#858880" fontSize="11">{formatPeriod(point.label)}</text> : null}</g>)}
          </svg>
          <ul className="sr-only" aria-label="Revenue by period">{points.map((point, index) => <li key={`${point.label}-trend-${index}`}>{formatPeriod(point.label)}: {formatMoney(point.value, currency)}.</li>)}</ul>
        </div>
        <p className="mt-1 text-right text-xs text-[#a0a39b]">Revenue from issued invoices, net of accepted returns.</p>
      </>}
    </section>
  );
}

export function ExpenseBreakdown({ rows, currency, unavailable = false }: { rows: ExpenseBreakdownRow[]; currency: string; unavailable?: boolean }) {
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  const colors = ['#315c45', '#ffad66', '#71869b', '#a96c54', '#89749a', '#7c8c65'];
  const circumference = 2 * Math.PI * 43;
  let offset = 0;
  return (
    <section className={spendingPanel} aria-labelledby="expense-breakdown-title">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-[#c24e00]">Spending</p><h2 id="expense-breakdown-title" className="mt-1 text-base font-semibold text-[#292d27]">Expenses by category</h2></div><span className="text-sm font-semibold text-[#30342e]">{formatMoney(total, currency)}</span></div>
      {!unavailable && rows.length === 0 ? <div className="mt-5"><EmptyState compact title="No approved or paid expenses in this period." /></div> : null}
      {total <= 0 && !unavailable && rows.length > 0 ? <div className="mt-5"><EmptyState compact title="No expense amounts to chart for this period." /></div> : null}
      {total > 0 && rows.length > 0 ? <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center"><svg viewBox="0 0 120 120" role="img" aria-label={`Expense breakdown totaling ${formatMoney(total, currency)}`} className="mx-auto h-32 w-32 shrink-0 sm:mx-0"><g key={rows.slice(0, 6).map((row) => `${row.categoryId}:${row.amount}`).join('|')} className="chart-donut-reveal" transform="rotate(-90 60 60)">{rows.slice(0, 6).map((row, index) => { const length = (row.amount / total) * circumference; const segment = <circle key={row.categoryId} tabIndex={0} aria-label={`${row.category}: ${formatMoney(row.amount, currency)} (${row.percentage.toFixed(1)}%)`} className="outline-none focus-visible:stroke-[#c99d39]" cx="60" cy="60" r="43" fill="none" stroke={colors[index % colors.length]} strokeWidth="16" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset}><title>{`${row.category}: ${formatMoney(row.amount, currency)} (${row.percentage.toFixed(1)}%)`}</title></circle>; offset += length; return segment; })}</g><circle cx="60" cy="60" r="31" fill="white" /><text x="60" y="54" textAnchor="middle" style={{ fill: 'var(--text-3)' }} fontSize="9" fontWeight="600" letterSpacing="0.08em">TOTAL</text>{(() => { const label = new Intl.NumberFormat('en-TZ', { maximumFractionDigits: 2 }).format(total); return <text x="60" y="71" textAnchor="middle" style={{ fill: 'var(--text-1)' }} fontSize={label.length > 9 ? 10 : 13} fontWeight="700">{label}</text>; })()}</svg><ul className="sr-only" aria-label="Expense amounts by category">{rows.slice(0, 6).map((row) => <li key={row.categoryId}>{row.category}: {formatMoney(row.amount, currency)}, {row.percentage.toFixed(1)} percent.</li>)}</ul><div className="min-w-0 flex-1 space-y-3">{rows.slice(0, 6).map((row, index) => <div key={row.categoryId}><div className="mb-1 flex items-center justify-between gap-3 text-xs"><span className="flex min-w-0 items-center gap-2 truncate text-[#4d514a]"><i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: colors[index % colors.length] }} />{row.category}</span><span className="shrink-0 font-medium text-[#30342e]">{row.percentage.toFixed(1)}% · {formatMoney(row.amount, currency)}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-[#f0f1ed]"><div className="chart-progress-fill h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, row.percentage))}%`, backgroundColor: colors[index % colors.length], animationDelay: `${index * 90}ms` }} /></div></div>)}</div></div> : null}
      {unavailable ? <div className="mt-5"><EmptyPanel>Expense categories could not be loaded. Refresh to try again.</EmptyPanel></div> : null}
    </section>
  );
}

export function CashFlowPanel({ data, currency }: { data: DashboardExecutiveData; currency: string }) {
  const flow = data.charts.cashFlow;
  const max = Math.max(0, ...flow.inflows, ...flow.outflows);
  return (
    <section className={spendingPanel} aria-labelledby="cash-flow-title">
      <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-[#c24e00]">Liquidity</p><h2 id="cash-flow-title" className="mt-1 text-base font-semibold text-[#292d27]">Cash flow</h2></div>
      {flow.labels.length === 0 || max === 0 ? <div className="mt-5"><EmptyState compact title="No payment activity in this period yet." /></div> : <div className="mt-5 space-y-3">{flow.labels.map((label, index) => <div key={`${label}-${index}`}><div className="mb-1 flex items-center justify-between gap-3 text-xs"><span className="text-[#777b73]">{formatPeriod(label)}</span><span className="font-medium text-[#40443d]">Net {formatMoney(flow.netFlow[index] || 0, currency)}</span></div><div className="grid grid-cols-2 gap-2"><div className="h-1.5 overflow-hidden rounded-full bg-[#f0f1ed]"><div className="chart-progress-fill h-full rounded-full bg-[#315c45]" style={{ width: `${Math.max(0, ((flow.inflows[index] || 0) / max) * 100)}%`, animationDelay: `${index * 75}ms` }} /></div><div className="h-1.5 overflow-hidden rounded-full bg-[#f0f1ed]"><div className="chart-progress-fill h-full rounded-full bg-[#c56b5f]" style={{ width: `${Math.max(0, ((flow.outflows[index] || 0) / max) * 100)}%`, animationDelay: `${index * 75 + 45}ms` }} /></div></div></div>)}</div>}
      <div className="mt-4 flex gap-4 text-xs text-[#858880]"><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#315c45]" />Inflows</span><span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#c56b5f]" />Outflows</span></div>
    </section>
  );
}

export function InventoryAlerts({ rows, total, canView, canViewProducts, unavailable = false }: { rows: LowStockRow[]; total: number; canView: boolean; canViewProducts: boolean; unavailable?: boolean }) {
  return (
    <section className={panel} aria-labelledby="inventory-alerts-title">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-[#c24e00]">Stock health</p><h2 id="inventory-alerts-title" className="mt-1 text-base font-semibold text-[#292d27]">Reorder watch</h2></div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${total ? 'bg-[#ffe0b8] text-[#874400]' : 'bg-[#fff0e3] text-[#245d20]'}`} title="Product and location pairs at or below the reorder level">{!canView || unavailable ? '—' : `${total} alert${total === 1 ? '' : 's'}`}</span></div>
      {!canView ? <div className="mt-5"><EmptyPanel>Your role does not include inventory viewing.</EmptyPanel></div> : unavailable ? <div className="mt-5"><EmptyPanel>Stock alerts could not be loaded. Refresh to try again.</EmptyPanel></div> : rows.length === 0 ? <div className="mt-5"><EmptyState compact title="No active products are currently at or below their reorder thresholds." /></div> : <div className="mt-4 divide-y divide-[var(--border-1)]">{rows.slice(0, 6).map((row) => <Link key={`${row.productId}:${row.locationId}`} href={canViewProducts ? `/dashboard/products/${row.productId}` : '/dashboard/inventory'} aria-label={canViewProducts ? `View ${row.productName} product details` : `View inventory for ${row.productName} at ${row.locationName}`} className="flex items-center gap-3 rounded-lg py-3 outline-none transition hover:bg-emerald-50/70 focus-visible:ring-2 focus-visible:ring-emerald-600 first:pt-0 last:pb-0 dark:hover:bg-emerald-950/20 dark:focus-visible:ring-emerald-400"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${row.belowMinimum ? 'bg-[#ffd9d3] text-[#a62f24]' : 'bg-[#fff0e3] text-[#c24e00]'}`}><PackageSearch size={16} /></span><div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-[#343832]">{row.productName}</p><p className="mt-0.5 truncate text-xs text-[#747a68]">{row.sku} · {row.locationName}</p></div><div className="text-right"><p className={`text-xs font-semibold ${row.belowMinimum ? 'text-[#b54742]' : 'text-[#c24e00]'}`}>{row.quantity} on hand</p><p className="text-xs text-[#747a68]">reorder at {Math.max(row.reorderLevel, row.minimumStock)}</p>{row.daysToStockout !== null ? <p className="text-xs text-[#747a68]">~{row.daysToStockout} days at recent use</p> : null}</div><span className="ml-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300" aria-hidden="true">→</span></Link>)}</div>}
    </section>
  );
}

const activityConfig = {
  sale: { label: 'Sale', icon: Banknote, tone: 'bg-[#ff7600] text-[#693100]', labelTone: 'text-[#24713c]' },
  purchase: { label: 'Purchase', icon: ShoppingBag, tone: 'bg-[#a8ccff] text-[#214e88]', labelTone: 'text-[#315fa5]' },
  expense: { label: 'Expense', icon: Receipt, tone: 'bg-[#ffb4a8] text-[#842a20]', labelTone: 'text-[#b43f31]' },
  payment: { label: 'Payment', icon: CreditCard, tone: 'bg-[#ffd541] text-[#624500]', labelTone: 'text-[#926100]' },
};

function humanizeStatus(status: string) {
  return status.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function RecentActivity({ transactions, unavailableSources, currency }: { transactions: DashboardTransaction[]; unavailableSources: string[]; currency: string }) {
  return (
    <section className={lavenderPanel} aria-labelledby="recent-activity-title">
      <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-[#c24e00]">Latest records</p><h2 id="recent-activity-title" className="mt-1 text-base font-semibold text-[#292d27]">Recent activity</h2></div><span className="text-xs text-[#858880]">Latest 8 · by time recorded</span></div>
      {unavailableSources.length > 0 ? <p className="mt-3 rounded-lg bg-[#fff8e9] px-3 py-2 text-xs text-[#8a6822] dark:bg-[var(--warning-soft)] dark:text-[var(--warning)]">Some activity sources could not be loaded ({unavailableSources.join(', ')}). Use refresh to try again.</p> : null}
      {transactions.length === 0 ? <div className="mt-4"><EmptyState compact title="No recent records are available for the permissions on this account." /></div> : <div className="mt-3 divide-y divide-[var(--border-1)]">{transactions.map((row) => { const config = activityConfig[row.type]; const Icon = config.icon; return <Link key={row.id} href={row.href} aria-label={`Open ${config.label.toLowerCase()} ${row.reference}`} className="flex items-center gap-3 rounded-lg py-3 outline-none transition hover:bg-violet-50/70 focus-visible:ring-2 focus-visible:ring-emerald-600 first:pt-1 dark:hover:bg-white/[0.03] dark:focus-visible:ring-emerald-400"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${config.tone}`}><Icon size={16} /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><p className="truncate text-xs font-semibold text-[#30342e]">{row.reference}</p><span className={`text-xs font-semibold ${config.labelTone}`}>{config.label}</span></div><p className="truncate text-xs text-[#747a68]">{row.description} · {humanizeStatus(row.status)}</p><p className="truncate text-xs text-[#858880]">{row.locationName || 'Location not recorded'}</p></div><div className="shrink-0 text-right"><p className="text-xs font-semibold text-[#30342e]">{formatMoney(row.amount, currency)}</p><p className="mt-0.5 text-xs text-[#747a68]">{formatDate(row.date)}</p></div><span className="ml-1 text-xs font-semibold text-violet-700 dark:text-violet-300" aria-hidden="true">→</span></Link>; })}</div>}
    </section>
  );
}

export function TopProducts({ data, currency }: { data: DashboardExecutiveData; currency: string }) {
  const rows = data.charts.topProducts.labels.map((name, index) => ({ name, revenue: data.charts.topProducts.revenue[index] || 0, quantity: data.charts.topProducts.quantity[index] || 0 }));
  const max = Math.max(0, ...rows.map((row) => row.revenue));
  return (
    <section className={panel} aria-labelledby="top-products-title">
      <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-[#c24e00]">Sales mix</p><h2 id="top-products-title" className="mt-1 text-base font-semibold text-[#292d27]">Top products</h2></div>
      {rows.length === 0 ? <div className="mt-5"><EmptyState compact title="No issued sales for this period yet." /></div> : <div className="mt-4 space-y-4">{rows.map((row, index) => <div key={`${row.name}:${index}`}><div className="mb-1.5 flex items-center justify-between gap-3 text-xs"><span className="truncate font-medium text-[#4b5048]">{index + 1}. {row.name}</span><span className="shrink-0 text-[#30342e]">{formatMoney(row.revenue, currency)}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-[#f0f1ed]"><div className="chart-progress-fill h-full rounded-full bg-[#315c45]" style={{ width: `${max ? Math.max(3, (row.revenue / max) * 100) : 0}%`, animationDelay: `${index * 90}ms` }} /></div><p className="mt-1 text-xs text-[#9a9d95]">{row.quantity} units sold</p></div>)}</div>}
    </section>
  );
}

export function DashboardSkeleton() {
  return <div className="min-w-0 space-y-6" aria-label="Loading dashboard"><div className="h-24 animate-pulse rounded-2xl bg-[#e9ebe5]" /><div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, index) => <div key={index} className="h-36 min-w-0 rounded-2xl bg-[#e9ebe5]" />)}</div><div className="grid min-w-0 gap-5 xl:grid-cols-2"><div className="h-80 rounded-2xl bg-[#e9ebe5]" /><div className="h-80 rounded-2xl bg-[#e9ebe5]" /></div></div>;
}
