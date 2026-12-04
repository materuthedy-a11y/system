'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { AlertCircle, ArrowRight, Clock3, Moon, RefreshCw, Sun, Sunrise, Sunset } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { useBusinessProfileStore } from '@/store/businessProfileStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { formatBusinessCalendarDate, formatBusinessDateTime, getBusinessFinancialYear, getBusinessLanguage, getBusinessTimezone, getBusinessWeekStart } from '@/lib/format/businessDate';
import { dashboardAPI, type CashFlowForecast, type DashboardExecutiveData, type DashboardFilter, type DashboardMetric, type DashboardTransaction, type ExpenseBreakdownRow, type LowStockRow } from '@/lib/api/dashboard';
import { getApiError } from '@/lib/api';
import { AuthLoadingOverlay } from '@/components/auth/AuthLoadingOverlay';
import { CashFlowPanel, ExpenseBreakdown, InventoryAlerts, MetricCard, ProfitMarginSphere, RecentActivity, RevenueExpenseChart, TopProducts } from '@/components/dashboard/DashboardWidgets';
import { notify } from '@/components/ui/AppToaster';
import { intelligenceAPI } from '@/lib/api/intelligence';
import { collectionsAPI } from '@/lib/api/collections';
import { Select } from '@/components/ui/forms/select';

type PeriodKey = 'week' | 'month' | 'quarter' | 'year';
type BusinessDateSettings = {
  timezone: string;
  weekStartsOn: ReturnType<typeof getBusinessWeekStart>;
  financialYear: ReturnType<typeof getBusinessFinancialYear>;
};
const EMPTY_PERMISSIONS: string[] = [];

const periods: Array<{ value: PeriodKey; label: string }> = [
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'quarter', label: 'This quarter' },
  { value: 'year', label: 'This year' },
];

function dateInput(date: Date) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function periodFilter(
  period: PeriodKey,
  asOfTime: number,
  businessDateSettings: {
    timezone: string;
    weekStartsOn: ReturnType<typeof getBusinessWeekStart>;
    financialYear: ReturnType<typeof getBusinessFinancialYear>;
  },
): DashboardFilter {
  const now = new Date(asOfTime || Date.now());
  const dateParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: businessDateSettings.timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => Number(dateParts.find((item) => item.type === type)?.value || 0);
  const year = part('year');
  const month = part('month');
  const day = part('day');
  const start = new Date(Date.UTC(year, month - 1, day));
  let groupBy: DashboardFilter['groupBy'] = 'DAILY';

  if (period === 'week') {
    const firstDay = businessDateSettings.weekStartsOn === 'SUNDAY' ? 0 : 1;
    const daysSinceStart = (start.getUTCDay() - firstDay + 7) % 7;
    start.setUTCDate(start.getUTCDate() - daysSinceStart);
  } else if (period === 'month') {
    start.setUTCDate(1);
  } else if (period === 'quarter') {
    start.setUTCMonth(Math.floor((month - 1) / 3) * 3, 1);
    groupBy = 'WEEKLY';
  } else {
    const financialYear = businessDateSettings.financialYear;
    const startMonth = financialYear === 'JULY' ? 6 : financialYear === 'APRIL' ? 3 : 0;
    const startYear = month - 1 < startMonth ? year - 1 : year;
    start.setUTCFullYear(startYear, startMonth, 1);
    groupBy = 'MONTHLY';
  }

  return { dateFrom: dateInput(start), dateTo: dateInput(new Date(Date.UTC(year, month - 1, day))), groupBy };
}

function dateRangeLabel(filter: DashboardFilter) {
  return `${formatBusinessCalendarDate(filter.dateFrom)} – ${formatBusinessCalendarDate(filter.dateTo)}`;
}

function greetingFor(timestamp: number, language: 'sw' | 'en', timezone: string) {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', hourCycle: 'h23' }).format(new Date(timestamp)));
  const period = hour >= 5 && hour < 11 ? 'morning' : hour >= 11 && hour < 16 ? 'afternoon' : hour >= 16 && hour < 21 ? 'evening' : 'night';
  const Icon = period === 'morning' ? Sunrise : period === 'afternoon' ? Sun : period === 'evening' ? Sunset : Moon;
  const swahili = { morning: 'Habari za asubuhi', afternoon: 'Habari za mchana', evening: 'Habari za jioni', night: 'Habari za usiku' };
  const english = { morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening', night: 'Welcome back tonight' };
  return { text: (language === 'sw' ? swahili : english)[period], Icon };
}

function useTypewriter(text: string, speed = 26, delay = 0) {
  const [out, setOut] = useState('');
  useEffect(() => {
    setOut('');
    if (!text) return;
    let i = 0;
    let interval: number | undefined;
    const timeout = window.setTimeout(() => {
      interval = window.setInterval(() => {
        i += 1;
        setOut(text.slice(0, i));
        if (i >= text.length && interval !== undefined) window.clearInterval(interval);
      }, speed);
    }, delay);
    return () => { window.clearTimeout(timeout); if (interval !== undefined) window.clearInterval(interval); };
  }, [text, speed, delay]);
  return out;
}

export default function DashboardPage() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const activeLocation = useWorkspaceStore((state) => state.activeLocation);
  // Profile refreshes replace the user object; key on the permission set so the dashboard
  // does not reload every panel when nothing actually changed.
  const permissionsKey = (user?.permissions ?? EMPTY_PERMISSIONS).join('|');
  const permissions = useMemo(() => (permissionsKey ? permissionsKey.split('|') : EMPTY_PERMISSIONS), [permissionsKey]);
  const canViewReports = permissions.includes('reports.view');
  const canViewInventory = permissions.includes('inventory.view');
  const canViewProducts = permissions.includes('products.view');

  useEffect(() => {
    if (!user || canViewReports) return;
    const destination = permissions.includes('sales.view') || permissions.includes('sales.create') ? (permissions.includes('sales.view') ? '/dashboard/sales/invoices' : '/dashboard/sales/invoices/new')
      : permissions.includes('products.view') || permissions.includes('products.create') ? (permissions.includes('products.view') ? '/dashboard/products' : '/dashboard/products/new')
      : permissions.includes('inventory.view') ? '/dashboard/inventory'
      : permissions.includes('inventory.adjust') ? '/dashboard/inventory/adjustments/new'
      : permissions.includes('inventory.transfer') ? '/dashboard/inventory/transfers/new'
      : permissions.includes('purchases.view') || permissions.includes('purchases.create') ? (permissions.includes('purchases.view') ? '/dashboard/purchases' : '/dashboard/purchases/orders/new')
      : permissions.includes('customers.view') || permissions.includes('customers.create') ? (permissions.includes('customers.view') ? '/dashboard/customers' : '/dashboard/customers/new')
      : permissions.includes('suppliers.view') || permissions.includes('suppliers.create') ? (permissions.includes('suppliers.view') ? '/dashboard/suppliers' : '/dashboard/suppliers/new')
      : permissions.includes('expenses.view') || permissions.includes('expenses.create') ? (permissions.includes('expenses.view') ? '/dashboard/expenses' : '/dashboard/expenses/new')
      : permissions.includes('payments.view') ? '/dashboard/finance'
      : permissions.includes('settings.view') || permissions.includes('settings.edit') ? '/dashboard/settings'
      : permissions.some((permission) => permission.startsWith('users.') || permission === 'roles.manage') ? '/dashboard/settings/users'
      : '/dashboard/security';
    router.replace(destination);
  }, [user, canViewReports, permissions, router]);
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [definitionsLanguage, setDefinitionsLanguage] = useState<'sw' | 'en'>('sw');
  const [businessDateSettings, setBusinessDateSettings] = useState<BusinessDateSettings>(() => ({
    timezone: getBusinessTimezone(),
    weekStartsOn: getBusinessWeekStart(),
    financialYear: getBusinessFinancialYear(),
  }));
  const [greetingTime, setGreetingTime] = useState(0);
  const [attention, setAttention] = useState<{ overdueDebt: number; debtorCount: number; currency: string } | null>(null);
  const [cashFlow, setCashFlow] = useState<CashFlowForecast | null>(null);
  const [asOfTime, setAsOfTime] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [executive, setExecutive] = useState<DashboardExecutiveData | null>(null);
  const [expenseRows, setExpenseRows] = useState<ExpenseBreakdownRow[]>([]);
  const [lowStockRows, setLowStockRows] = useState<LowStockRow[]>([]);
  const [lowStockTotal, setLowStockTotal] = useState(0);
  const [lowStockScope, setLowStockScope] = useState<{ products: number; locations: number }>({ products: 0, locations: 0 });
  const [activeInsights, setActiveInsights] = useState<number | null>(null);
  const brand = useBusinessProfileStore((st) => st.brand);
  const [askLogoFailed, setAskLogoFailed] = useState(false);
  const [inventoryUnavailable, setInventoryUnavailable] = useState(false);
  const [transactions, setTransactions] = useState<DashboardTransaction[]>([]);
  const [unavailableActivitySources, setUnavailableActivitySources] = useState<string[]>([]);
  const [expenseUnavailable, setExpenseUnavailable] = useState(false);
  const [optionalDataWarning, setOptionalDataWarning] = useState(false);

  useEffect(() => {
    const syncLanguage = () => {
      setDefinitionsLanguage(getBusinessLanguage());
      setBusinessDateSettings({
        timezone: getBusinessTimezone(),
        weekStartsOn: getBusinessWeekStart(),
        financialYear: getBusinessFinancialYear(),
      });
    };
    syncLanguage();
    window.addEventListener('mizania-business-settings-updated', syncLanguage);
    return () => window.removeEventListener('mizania-business-settings-updated', syncLanguage);
  }, [user?.businessId]);
  useEffect(() => {
    setGreetingTime(Date.now());
    const timer = window.setInterval(() => setGreetingTime(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const hasData = useRef(false);
  const manualRefreshPending = useRef(false);
  // Same dates → same filter object, so re-reading identical settings does not refetch.
  const filterKey = JSON.stringify(periodFilter(period, asOfTime, businessDateSettings));
  const filter = useMemo<DashboardFilter>(() => JSON.parse(filterKey), [filterKey]);
  const greeting = greetingTime ? greetingFor(greetingTime, definitionsLanguage, businessDateSettings.timezone) : null;
  const firstName = user?.firstName?.trim() || user?.name?.trim().split(/\s+/)[0] || '';

  const canViewCollections = permissions.includes('collections.view');
  useEffect(() => {
    if (!canViewCollections) { setAttention(null); return; }
    collectionsAPI.debtors({ limit: 1 })
      .then((res) => setAttention({ overdueDebt: res.summary.overdueDebt, debtorCount: res.summary.debtorCount, currency: res.summary.currency }))
      .catch(() => setAttention(null));
  }, [canViewCollections, refreshVersion]);

  const canViewCashFlow = canViewReports || canViewCollections;
  useEffect(() => {
    if (!canViewCashFlow) { setCashFlow(null); return; }
    dashboardAPI.getCashFlow().then(setCashFlow).catch(() => setCashFlow(null));
  }, [canViewCashFlow, refreshVersion]);


  useEffect(() => {
    if (!permissions.includes('insights.view')) return;
    intelligenceAPI.summary().then((sum) => setActiveInsights(sum.byStatus?.find((r) => r.status === 'ACTIVE')?._count?._all ?? null)).catch(() => setActiveInsights(null));
  }, [permissions]);

  const hasStockAttention = canViewInventory && lowStockTotal > 0;

  useEffect(() => {
    let active = true;
    if (!canViewReports) {
      hasData.current = false;
      setExecutive(null);
      setExpenseRows([]);
      setLowStockRows([]);
      setLowStockTotal(0);
      setTransactions([]);
      setIsLoading(false);
      setError('Your account does not have permission to view business reports. Contact your business administrator.');
      return () => { active = false; };
    }

    setError('');
    setIsLoading(!hasData.current);
    setIsRefreshing(hasData.current);

    const load = async () => {
      try {
        const [executiveResult, expenseResult, stockResult, activityResult] = await Promise.allSettled([
          dashboardAPI.getExecutive(filter),
          dashboardAPI.getExpenseBreakdown(filter),
          canViewInventory ? dashboardAPI.getLowStock(8) : Promise.resolve({ data: [] as LowStockRow[], total: 0, productCount: 0, locationCount: 0 }),
          dashboardAPI.getRecentTransactions(permissions),
        ]);

        if (!active) return;
        if (executiveResult.status === 'rejected') throw executiveResult.reason;
        setExecutive(executiveResult.value);
        hasData.current = true;

        const expenseFailed = expenseResult.status === 'rejected';
        setExpenseUnavailable(expenseFailed);
        setExpenseRows(expenseResult.status === 'fulfilled' ? expenseResult.value : []);
        const stockFailed = canViewInventory && stockResult.status === 'rejected';
        setInventoryUnavailable(stockFailed);
        if (stockResult.status === 'fulfilled') {
          setLowStockRows(stockResult.value.data || []);
          setLowStockTotal(stockResult.value.total || 0);
          setLowStockScope({ products: stockResult.value.productCount ?? stockResult.value.total ?? 0, locations: stockResult.value.locationCount ?? 0 });
        } else {
          setLowStockRows([]);
          setLowStockTotal(0);
          setLowStockScope({ products: 0, locations: 0 });
        }
        const activityFailed = activityResult.status === 'rejected';
        setTransactions(activityResult.status === 'fulfilled' ? activityResult.value.transactions : []);
        setUnavailableActivitySources(activityResult.status === 'fulfilled' ? activityResult.value.unavailableSources : ['recent activity']);
        setOptionalDataWarning(expenseFailed || stockFailed || activityFailed || (activityResult.status === 'fulfilled' && activityResult.value.unavailableSources.length > 0));
        if (manualRefreshPending.current) {
          manualRefreshPending.current = false;
          if (expenseFailed || stockFailed || activityFailed || (activityResult.status === 'fulfilled' && activityResult.value.unavailableSources.length > 0)) {
            notify.warning('Dashboard summary updated, but some panels could not refresh.');
          } else {
            notify.success('Dashboard updated.');
          }
        }
      } catch (cause) {
        if (active) {
          const message = getApiError(cause, 'We could not load the dashboard. Try again.');
          setError(message);
          // The summary itself failed: the optional-panel note no longer describes what is shown.
          setOptionalDataWarning(false);
          if (manualRefreshPending.current) {
            manualRefreshPending.current = false;
            notify.error(message);
          }
        }
      } finally {
        if (active) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    };

    void load();
    return () => { active = false; };
  }, [canViewReports, canViewInventory, filter, permissions, refreshVersion]);

  const availableMetrics = executive?.summary;
  const costingMethod = executive?.definitions.inventoryValue.match(/using\s+(.+?)(?:\.|$)/i)?.[1]?.trim().toUpperCase() || '';
  const costingMethodExplanation = definitionsLanguage === 'sw'
    ? costingMethod === 'FIFO'
      ? 'FIFO: bidhaa zilizonunuliwa kwanza huhesabiwa kuwa ndizo zimeuzwa kwanza.'
      : costingMethod === 'WEIGHTED_AVERAGE'
        ? 'Wastani wa gharama: thamani hukokotolewa kwa kutumia wastani wa bei za manunuzi ya bidhaa.'
        : `Njia ya kukokotoa stock: ${costingMethod || 'inatolewa na mfumo wa hesabu za stock.'}`
    : costingMethod === 'FIFO'
      ? 'FIFO: items bought first are counted as sold first.'
      : costingMethod === 'WEIGHTED_AVERAGE'
        ? 'Weighted average: stock value uses the average purchase cost of the items.'
        : `Stock valuation method: ${costingMethod || 'provided by the inventory service.'}`;
  const metricCards: Array<{ metric: DashboardMetric; href: string; invertTrend?: boolean }> = availableMetrics ? [
    { metric: availableMetrics.totalRevenue, href: permissions.includes('sales.view') ? '/dashboard/sales/invoices' : '/dashboard/reports?tab=sales' },
    { metric: availableMetrics.totalExpenses, href: permissions.includes('expenses.view') ? '/dashboard/expenses' : '/dashboard/reports?tab=finance', invertTrend: true },
    { metric: availableMetrics.totalProfit, href: '/dashboard/reports?tab=finance' },
    { metric: availableMetrics.cashOnHand, href: permissions.includes('payments.view') ? '/dashboard/finance' : '/dashboard/reports?tab=finance' },
    { metric: availableMetrics.outstandingReceivables, href: permissions.includes('collections.view') ? '/dashboard/collections' : '/dashboard/reports?tab=finance', invertTrend: true },
    { metric: availableMetrics.outstandingPayables, href: permissions.includes('payments.view') ? '/dashboard/finance' : '/dashboard/reports?tab=finance', invertTrend: true },
    { metric: { ...availableMetrics.inventoryValue, changePercent: null }, href: canViewInventory ? '/dashboard/inventory' : '/dashboard/reports?tab=inventory' },
  ] : [];

  const greetingLine = `${greeting?.text || (definitionsLanguage === 'sw' ? 'Karibu' : 'Welcome')}${firstName ? `, ${firstName}` : ''}`;
  const typedGreeting = useTypewriter(greeting ? greetingLine : '', 24, 150);
  const typedBusiness = useTypewriter(user?.businessName ? `${user.businessName} · ${dateRangeLabel(filter)}` : '', 14, 650);
  const typedLocation = useTypewriter(activeLocation?.name ? (definitionsLanguage === 'sw' ? `Takwimu za biashara nzima. Location ya shughuli mpya: ${activeLocation.name}` : `Business-wide totals across locations. Active location for new activity: ${activeLocation.name}`) : '', 12, 1100);

  if (isLoading && !executive) return <AuthLoadingOverlay message="Loading your dashboard…" />;

  return (
    <div className="min-w-0 space-y-6 sm:space-y-8">
      <section className="flex flex-col gap-5 rounded-2xl border border-amber-200/80 bg-amber-50/80 p-5 shadow-sm shadow-amber-950/[0.03] sm:flex-row sm:items-end sm:justify-between sm:p-7 dark:border-amber-900/60 dark:bg-[#282317] dark:shadow-black/20">
        <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-[0.15em] text-[var(--accent-strong)]">Mizania · {definitionsLanguage === 'sw' ? 'muhtasari wa biashara' : 'business pulse'}</p><h1 className="mt-1.5 flex flex-wrap items-center gap-x-2.5 text-2xl font-semibold tracking-tight text-[var(--text-1)] sm:text-3xl">{greeting ? <greeting.Icon aria-hidden="true" size={25} className="shrink-0 text-amber-600 dark:text-amber-300" /> : null}<span>{typedGreeting}<span className="ml-0.5 inline-block h-[1em] w-[2px] animate-pulse bg-amber-600 align-[-0.15em] dark:bg-amber-300" aria-hidden="true" /></span></h1><p className="mt-2 text-sm font-medium text-[var(--text-3)]">{typedBusiness}<span className="ml-0.5 inline-block h-[1em] w-[2px] bg-[var(--text-3)]/40 align-[-0.15em]" aria-hidden="true" /></p><p className="mt-1 text-xs text-[var(--text-3)]">{typedLocation}<span className="ml-0.5 inline-block h-[1em] w-[2px] bg-[var(--text-3)]/40 align-[-0.15em]" aria-hidden="true" /></p></div>
        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="dashboard-period" className="sr-only">Dashboard date range</label>
          <Select id="dashboard-period" value={period} onChange={(event) => setPeriod(event.target.value as PeriodKey)} disabled={isRefreshing} className="h-10 rounded-xl border border-[#e1e4dc] bg-white px-3 text-sm font-medium text-[var(--text-2)] outline-none transition focus:border-[#315c45] focus:ring-2 focus:ring-[#315c45]/10 disabled:opacity-60">
            {periods.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </Select>
          <button type="button" onClick={() => { manualRefreshPending.current = true; setIsRefreshing(true); setAsOfTime(Date.now()); setRefreshVersion((version) => version + 1); }} disabled={isRefreshing} className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#20211f] px-3.5 text-sm font-semibold text-white transition hover:bg-[#245543] disabled:cursor-not-allowed disabled:opacity-60" aria-label="Refresh dashboard">
            <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} /> <span className="hidden sm:inline">{isRefreshing ? 'Updating' : 'Refresh'}</span>
          </button>
        </div>
      </section>

      {error ? <div role="alert" className="flex items-start gap-3 rounded-xl border border-[#efcfcb] bg-[#fff5f3] p-4 text-sm text-[#9d443e]"><AlertCircle size={18} className="mt-0.5 shrink-0" /><div className="flex-1"><p className="font-semibold">{executive ? 'Dashboard could not refresh' : 'Dashboard unavailable'}</p><p className="mt-1">{error}</p>{executive ? <p className="mt-1 text-xs">The figures below are from the last successful load ({formatBusinessDateTime(executive.asOf)}).</p> : null}<button type="button" onClick={() => { manualRefreshPending.current = true; setIsRefreshing(true); setAsOfTime(Date.now()); setRefreshVersion((version) => version + 1); }} className="mt-2 font-semibold underline underline-offset-2">Try again</button></div></div> : null}
      {optionalDataWarning && executive ? <p role="status" className="rounded-xl border border-[#eadfbf] bg-[#fffaf0] px-4 py-3 text-xs leading-5 text-[#806522]">Some optional panels could not be loaded. The summary remains based on the analytics service; refresh to retry the missing panels.</p> : null}

      {(attention && (attention.overdueDebt > 0 || attention.debtorCount > 0)) || hasStockAttention ? (
        <section aria-label="Needs attention" className="rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4 shadow-sm sm:p-5 dark:border-amber-900/50 dark:bg-amber-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-amber-800 dark:text-amber-300">Needs attention</p>
            <p className="text-[11px] text-[var(--text-3)]">Before moving on to other work</p>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {attention && (attention.overdueDebt > 0 || attention.debtorCount > 0) ? (
              <Link href="/dashboard/collections" className="group flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white/80 px-4 py-3 transition hover:border-amber-300 hover:shadow-sm dark:border-amber-900/60 dark:bg-black/20">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[var(--text-1)] dark:text-white">Overdue receivables</p>
                  <p className="mt-0.5 text-xs text-[var(--text-3)]">{attention.currency} {attention.overdueDebt.toLocaleString(undefined, { maximumFractionDigits: 0 })} overdue · {attention.debtorCount} customer{attention.debtorCount === 1 ? '' : 's'} with balances</p>
                </div>
                <ArrowRight size={16} className="shrink-0 text-amber-700 transition group-hover:translate-x-0.5 dark:text-amber-300" />
              </Link>
            ) : null}
            {hasStockAttention ? (
              <Link href="/dashboard/inventory" className="group flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white/80 px-4 py-3 transition hover:border-amber-300 hover:shadow-sm dark:border-amber-900/60 dark:bg-black/20">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[var(--text-1)] dark:text-white">Low stock alerts</p>
                  <p className="mt-0.5 text-xs text-[var(--text-3)]">{lowStockScope.products} product{lowStockScope.products === 1 ? '' : 's'}{lowStockScope.locations ? ` at ${lowStockScope.locations} location${lowStockScope.locations === 1 ? '' : 's'}` : ''} at or below the reorder level</p>
                </div>
                <ArrowRight size={16} className="shrink-0 text-amber-700 transition group-hover:translate-x-0.5 dark:text-amber-300" />
              </Link>
            ) : null}
          </div>
        </section>
      ) : null}

      {cashFlow && (cashFlow.receivables.total > 0 || cashFlow.payables.committedUnpaid > 0) ? (
        <section aria-label="Cash flow forecast" className="rounded-2xl border border-[var(--border-1)] bg-white p-4 shadow-sm sm:p-5 dark:border-white/10 dark:bg-[var(--surface-1)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#315c45] dark:text-emerald-300">Cash flow forecast</p>
            <Link href="/dashboard/collections" className="text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-300">Open collections →</Link>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div><p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)]">Expected in 7 days <span className="normal-case tracking-normal">(incl. overdue)</span></p><p className="mt-1 text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{cashFlow.currency} {cashFlow.expectedInflow.next7.toLocaleString(undefined, { maximumFractionDigits: 0 })}</p></div>
            <div><p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)]">Expected in 30 days <span className="normal-case tracking-normal">(incl. overdue)</span></p><p className="mt-1 text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{cashFlow.currency} {cashFlow.expectedInflow.next30.toLocaleString(undefined, { maximumFractionDigits: 0 })}</p></div>
            <div><p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)]">To pay <span className="normal-case tracking-normal">(suppliers + expenses)</span></p><p className="mt-1 text-lg font-bold tabular-nums text-rose-700 dark:text-rose-300">{cashFlow.currency} {cashFlow.payables.committedUnpaid.toLocaleString(undefined, { maximumFractionDigits: 0 })}</p></div>
            <div><p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-3)]">Net next 30 days</p><p className={`mt-1 text-lg font-bold tabular-nums ${cashFlow.netNext30 >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'}`}>{cashFlow.currency} {cashFlow.netNext30.toLocaleString(undefined, { maximumFractionDigits: 0 })}</p></div>
          </div>
          <p className="mt-3 text-[11px] text-[var(--text-3)]">Receivables: {cashFlow.currency} {cashFlow.receivables.total.toLocaleString(undefined, { maximumFractionDigits: 0 })} in total ({cashFlow.receivables.count} open invoice{cashFlow.receivables.count === 1 ? '' : 's'} {cashFlow.currency} {(cashFlow.receivables.invoiceBalances ?? cashFlow.receivables.total).toLocaleString(undefined, { maximumFractionDigits: 0 })}; opening balances and credits without a due date are not counted as expected within 30 days). Payables: {cashFlow.currency} {(cashFlow.payables.supplierPayables ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })} owed to suppliers + {cashFlow.currency} {(cashFlow.payables.unpaidExpenses ?? 0).toLocaleString(undefined, { maximumFractionDigits: 0 })} unpaid on {cashFlow.payables.count} approved expense{cashFlow.payables.count === 1 ? '' : 's'}.</p>
        </section>
      ) : null}

      {executive ? <>
        <Link href="/dashboard/uliza" className="group flex min-w-0 items-center gap-3 rounded-2xl border border-emerald-200/80 bg-gradient-to-r from-emerald-50 to-teal-50/50 px-4 py-3 shadow-sm transition hover:border-emerald-300 hover:shadow-md dark:border-emerald-900/50 dark:from-emerald-950/20 dark:to-teal-950/10">
          <span className="relative grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-emerald-800 text-xs font-bold text-white shadow-sm transition group-hover:scale-105 dark:bg-emerald-700">
            {brand?.logoUrl && !askLogoFailed ? (
              <Image src={brand.logoUrl} alt={brand.name || 'Business'} width={36} height={36} unoptimized onError={() => setAskLogoFailed(true)} className="h-full w-full object-cover" />
            ) : (
              (brand?.name || 'B').trim().charAt(0).toUpperCase()
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-[var(--text-1)] dark:text-white">Ask your business anything</span>
            <span className="mt-0.5 block truncate text-xs text-[var(--text-3)] dark:text-white/55">
              {activeInsights !== null && activeInsights > 0
                ? `${activeInsights} active insight${activeInsights === 1 ? '' : 's'} — Ask can explain them`
                : 'Sales, stock, cash flow, risks — answered from your live data'}
            </span>
          </span>
          <ArrowRight size={16} className="shrink-0 text-emerald-700 transition group-hover:translate-x-1 dark:text-emerald-300" />
        </Link>

        <section aria-labelledby="kpi-heading">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2"><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--accent-strong)]">Key indicators</p><h2 id="kpi-heading" className="mt-1 text-lg font-semibold text-[var(--text-1)]">Financial and stock position</h2></div><p className="text-[11px] text-[var(--text-3)]">Based on {executive.period}</p></div>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{metricCards.map(({ metric, href, invertTrend }) => <MetricCard key={metric.name} metric={metric} currency={executive.currency} href={href} invertTrend={invertTrend} />)}</div>
          <p className="mt-3 text-[11px] leading-5 text-[var(--text-3)]">Revenue, expenses and profit use the selected period. Inventory value is a current snapshot as of {formatBusinessDateTime(executive.inventoryAsOf)}; it is not a historical comparison.</p>
        </section>

        <section className="grid min-w-0 gap-5 xl:grid-cols-[1.4fr_1fr]">
          <RevenueExpenseChart data={executive} currency={executive.currency} />
          <div className="grid min-w-0 gap-5">
            <ExpenseBreakdown rows={expenseRows} currency={executive.currency} unavailable={expenseUnavailable} />
            <ProfitMarginSphere metric={availableMetrics!.profitMargin} />
          </div>
        </section>

        <section className="grid min-w-0 gap-5 xl:grid-cols-3">
          <CashFlowPanel data={executive} currency={executive.currency} />
          <TopProducts data={executive} currency={executive.currency} />
          <InventoryAlerts rows={lowStockRows} total={lowStockTotal} canView={canViewInventory} canViewProducts={canViewProducts} unavailable={inventoryUnavailable} />
        </section>

        <section className="grid min-w-0 gap-5 xl:grid-cols-2">
          <div className="xl:col-span-2"><RecentActivity transactions={transactions} unavailableSources={unavailableActivitySources} currency={executive.currency} /></div>
          <section className="rounded-2xl border border-violet-200/80 bg-violet-50/80 p-5 shadow-sm shadow-violet-950/[0.03] sm:p-6 xl:col-span-2 dark:border-[#343b33] dark:bg-[#191d19] dark:shadow-black/20" aria-label="Dashboard data definitions">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-800 dark:text-emerald-300">{definitionsLanguage === 'sw' ? 'Mwongozo wa takwimu' : 'About these figures'}</p><h2 className="mt-1 text-base font-semibold text-[var(--text-1)] dark:text-[#f0f1ed]">{definitionsLanguage === 'sw' ? 'Hesabu kwa lugha rahisi' : 'Clear numbers, real rules'}</h2><p className="mt-1 text-xs text-[var(--text-3)]">{definitionsLanguage === 'sw' ? 'Takwimu hizi zinamaanisha nini kwenye biashara yako.' : 'What each figure means for your business.'}</p></div>
              <div role="group" aria-label="Choose explanation language" className="inline-flex items-center gap-1 border-b border-violet-200 dark:border-violet-900/60">
                <button type="button" aria-pressed={definitionsLanguage === 'sw'} onClick={() => setDefinitionsLanguage('sw')} className={`language-switch-button min-h-9 border-b-2 px-3 text-xs font-semibold transition ${definitionsLanguage === 'sw' ? 'border-emerald-700 text-emerald-800 dark:border-emerald-400 dark:text-emerald-300' : 'border-transparent text-[var(--text-3)] hover:text-emerald-800 dark:text-white/65 dark:hover:text-emerald-300'}`}>Kiswahili</button>
                <button type="button" aria-pressed={definitionsLanguage === 'en'} onClick={() => setDefinitionsLanguage('en')} className={`language-switch-button min-h-9 border-b-2 px-3 text-xs font-semibold transition ${definitionsLanguage === 'en' ? 'border-emerald-700 text-emerald-800 dark:border-emerald-400 dark:text-emerald-300' : 'border-transparent text-[var(--text-3)] hover:text-emerald-800 dark:text-white/65 dark:hover:text-emerald-300'}`}>English</button>
              </div>
            </div>
            <dl className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--border-1)] bg-white/80 p-3.5 dark:border-white/[0.07] dark:bg-white/[0.03]"><dt className="text-xs font-bold text-emerald-800 dark:text-emerald-300">{definitionsLanguage === 'sw' ? 'Mapato' : 'Revenue'}</dt><dd className="mt-1.5 text-xs leading-5 text-[var(--text-2)] dark:text-[var(--text-3)]">{definitionsLanguage === 'sw' ? 'Jumla ya ankara zilizotolewa ndani ya kipindi bila kodi (VAT), ukitoa marejesho ya bidhaa yaliyokubaliwa. Ni sawa na taarifa ya mapato kwenye Reports.' : 'Issued invoice totals for the selected period excluding sales tax (VAT), minus accepted customer returns. Same figure as the Reports income statement.'}</dd></div>
              <div className="rounded-xl border border-[var(--border-1)] bg-white/80 p-3.5 dark:border-white/[0.07] dark:bg-white/[0.03]"><dt className="text-xs font-bold text-emerald-800 dark:text-emerald-300">{definitionsLanguage === 'sw' ? 'Faida halisi' : 'Net profit'}</dt><dd className="mt-1.5 text-xs leading-5 text-[var(--text-2)] dark:text-[var(--text-3)]">{definitionsLanguage === 'sw' ? 'Mapato yakitoa gharama ya bidhaa zilizouzwa na matumizi yanayotambuliwa kwenye taarifa ya mapato.' : 'Revenue minus the cost of goods sold and expenses recognized in the income statement.'}</dd></div>
              <div className="rounded-xl border border-[var(--border-1)] bg-white/80 p-3.5 dark:border-white/[0.07] dark:bg-white/[0.03]"><dt className="text-xs font-bold text-emerald-800 dark:text-emerald-300">{definitionsLanguage === 'sw' ? 'Hali ya fedha' : 'Cash position'}</dt><dd className="mt-1.5 text-xs leading-5 text-[var(--text-2)] dark:text-[var(--text-3)]">{definitionsLanguage === 'sw' ? 'Fedha zilizoingia kwenye kumbukumbu za biashara ukitoa zilizotoka, hadi tarehe ya mwisho. Hii ni hesabu ya mfumo, si lazima iwe salio la benki.' : 'Money recorded in the business ledger in minus money out, through the period end. It may differ from the bank balance.'}</dd></div>
              <div className="rounded-xl border border-[var(--border-1)] bg-white/80 p-3.5 dark:border-white/[0.07] dark:bg-white/[0.03]"><dt className="text-xs font-bold text-emerald-800 dark:text-emerald-300">{definitionsLanguage === 'sw' ? 'Thamani ya stock' : 'Stock value'}</dt><dd className="mt-1.5 text-xs leading-5 text-[var(--text-2)] dark:text-[var(--text-3)]">{definitionsLanguage === 'sw' ? 'Thamani ya bidhaa zilizopo sasa. Kipindi ulichochagua hakionyeshi stock ya tarehe za zamani.' : 'The value of stock currently on hand. The selected date range does not show historical stock value.'}</dd></div>
            </dl>
            <p className="mt-3 rounded-xl bg-emerald-50 px-3.5 py-3 text-xs leading-5 text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-100"><span className="font-bold">{definitionsLanguage === 'sw' ? 'Namna ya kukokotoa stock: ' : 'Stock costing: '}</span>{costingMethodExplanation}</p>
            <p className="mt-4 flex items-center gap-1.5 border-t border-violet-200 pt-4 text-[11px] text-[var(--text-3)] dark:border-violet-900/60"><Clock3 size={13} />{definitionsLanguage === 'sw' ? 'Takwimu zimekokotolewa hadi' : 'Figures calculated as of'} {formatBusinessDateTime(executive.asOf)}</p>
          </section>
        </section>
      </> : !error ? <AuthLoadingOverlay message="Loading your dashboard…" /> : null}
    </div>
  );
}
