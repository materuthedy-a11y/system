'use client';

import { ListSkeleton } from '@/components/ui/Skeleton';
import { useToastedError } from '@/components/ui/AppToaster';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowRight, ClipboardList, PackageCheck, Plus, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { getApiError } from '@/lib/api';
import { purchasesAPI, purchaseMoney, type GoodsReceivedNote, type PurchaseOrder, type PurchaseReturn, type PurchaseStatus } from '@/lib/api/purchases';
import { EmptyState } from '@/components/ui/EmptyState';
import { AnimatedNumber } from '@/components/ui/AnimatedNumber';
import { formatBusinessDate } from '@/lib/format/businessDate';
import { Input } from '@/components/ui/forms/input';
import { Select } from '@/components/ui/forms/select';

const statuses: PurchaseStatus[] = ['DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED', 'CLOSED', 'CANCELLED'];
const chip: Record<string, string> = { DRAFT: 'bg-amber-400 text-amber-950', ORDERED: 'bg-blue-600 text-white', PARTIALLY_RECEIVED: 'bg-amber-500 text-white', FULLY_RECEIVED: 'bg-emerald-600 text-white', ACCEPTED: 'bg-emerald-600 text-white', APPROVED: 'bg-emerald-600 text-white', REJECTED: 'bg-rose-600 text-white', CANCELLED: 'bg-rose-700 text-white', CLOSED: 'bg-slate-600 text-white' };
type Tab = 'orders' | 'receipts' | 'returns';

export default function PurchasesPage() {
  const permissions = useAuthStore((s) => s.user?.permissions ?? []);
  const canView = permissions.includes('purchases.view');
  const [tab, setTab] = useState<Tab>('orders');
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [grns, setGrns] = useState<GoodsReceivedNote[]>([]);
  const [returns, setReturns] = useState<PurchaseReturn[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState('orderDate');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [supplierOptions, setSupplierOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [locationOptions, setLocationOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [supplierOptionsError, setSupplierOptionsError] = useToastedError();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useToastedError();
  const load = useCallback(async () => {
    if (!canView) { setLoading(false); return; }
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setOrders([]); setTotal(0); setError('Start date must be on or before end date.'); setLoading(false);
      return;
    }
    setLoading(true); setError('');
    try {
      const [po, notes, ret] = await Promise.all([
        purchasesAPI.orders({ search: search.trim() || undefined, status: status || undefined, supplierId: supplierId || undefined, locationId: locationId || undefined, dateFrom: dateFrom || undefined, dateTo: dateTo || undefined, page, limit: 20, sortBy, sortOrder }),
        purchasesAPI.grns(), purchasesAPI.returns(),
      ]);
      setOrders(po.data); setTotal(po.total); setGrns(notes); setReturns(ret);
    } catch (e) { setError(getApiError(e, 'Could not load purchase records.')); }
    finally { setLoading(false); }
  }, [canView, search, status, supplierId, locationId, dateFrom, dateTo, sortBy, sortOrder, page, setError]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!canView) return;
    let active = true;
    Promise.all([purchasesAPI.orders({ page: 1, limit: 100 }), purchasesAPI.locations()]).then(([result, locations]) => {
      if (active) {
        const options = new Map<string, { id: string; name: string }>();
        result.data.forEach((po) => options.set(po.supplierId, { id: po.supplierId, name: po.supplierName }));
        setSupplierOptions([...options.values()].sort((a, b) => a.name.localeCompare(b.name)));
        setLocationOptions(locations.filter((location) => location.isActive).map(({ id, name }) => ({ id, name })));
      }
    }).catch((e) => {
      if (active) setSupplierOptionsError(getApiError(e, 'Could not load supplier or location filters.'));
    });
    return () => { active = false; };
  }, [canView, setSupplierOptionsError]);

  const refreshWithBrandLoader = async () => {
    window.dispatchEvent(new Event('genuine:workspace-refresh-start'));
    try { await load(); }
    finally { window.dispatchEvent(new Event('genuine:workspace-refresh-end')); }
  };

  if (!canView) return <section className="mx-auto max-w-2xl rounded-2xl border border-[#efd4cf] bg-white p-7 text-center"><AlertCircle className="mx-auto h-8 w-8 text-[#a63832]"/><h1 className="mt-3 text-xl font-semibold">Purchases access required</h1><p className="mt-2 text-sm text-[var(--text-3)]">Your account is not allowed to view purchases. Ask your administrator for access.</p></section>;
  const pageCount = Math.max(1, Math.ceil(total / 20));
  return <div className="mx-auto w-full max-w-7xl min-w-0 space-y-6">
    <header className="flex flex-col gap-4 rounded-2xl border border-[var(--border-1)] bg-white p-5 shadow-sm sm:flex-row sm:items-end sm:justify-between sm:p-7">
      <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--accent-strong)]">Procurement</p><h1 className="ui-page-title mt-2">Purchases</h1><p className="mt-2 text-sm text-[var(--text-3)]">Purchase orders, receiving notes, supplier returns and payments.</p></div>
      {permissions.includes('purchases.create') && <Link href="/dashboard/purchases/orders/new" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-transparent bg-[#ff7600] px-4 font-semibold text-white shadow-sm transition hover:bg-[#e96d00] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff7600]"><Plus size={18}/>New purchase order</Link>}
    </header>
    <div className="grid gap-3 sm:grid-cols-3"><Metric label="Purchase orders" value={total}/><Metric label="Goods received notes" value={grns.length}/><Metric label="Supplier returns" value={returns.length}/></div>
    <section className="overflow-hidden rounded-2xl border border-[var(--border-1)] bg-white shadow-sm">
      <div className="flex flex-wrap gap-2 border-b border-[var(--border-1)] p-4">
        {([['orders','Purchase orders',ClipboardList],['receipts','Goods received',PackageCheck],['returns','Returns',RotateCcw]] as const).map(([id,label,Icon])=><button key={id} aria-current={tab===id?'page':undefined} data-theme-tab-active={tab===id?'true':undefined} onClick={()=>setTab(id)} className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold ${tab===id?'bg-[#f5d788] text-[#5f4300] shadow-sm dark:bg-[#4b3716] dark:text-[var(--accent-strong)]':'text-[var(--text-3)] hover:bg-[var(--surface-2)] dark:text-white/75'}`}><Icon size={16}/>{label}</button>)}
        <button onClick={()=>void refreshWithBrandLoader()} disabled={loading} className="ml-auto inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#e2e4dd] px-3 text-sm font-medium text-[var(--text-2)] hover:bg-[var(--surface-2)] disabled:cursor-wait disabled:opacity-60"><RefreshCw size={15} className={loading?'animate-spin':''}/>Refresh</button>
      </div>
      {tab==='orders' && <div role="search" aria-label="Purchase order filters" className="ui-filter-surface grid gap-3 border-b border-[var(--border-1)] p-4 md:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-[minmax(220px,1fr)_150px_190px_190px_145px_145px_155px_130px]"><label className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-[var(--text-3)]"/><Input value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} placeholder="Search PO number or supplier" aria-label="Search purchase orders" className="min-h-10 w-full rounded-xl border border-[var(--border-2)] pl-9 pr-3 text-sm outline-none focus:border-[var(--accent-strong)]"/></label><Select value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}} aria-label="Filter by purchase status" className="min-h-10 rounded-xl border border-[var(--border-2)] px-3 text-sm"><option value="">All statuses</option>{statuses.map(s=><option key={s} value={s}>{s.replace(/_/g,' ')}</option>)}</Select><Select value={supplierId} onChange={e=>{setSupplierId(e.target.value);setPage(1)}} aria-label="Filter by supplier" className="min-h-10 rounded-xl border border-[var(--border-2)] px-3 text-sm"><option value="">All suppliers</option>{supplierOptions.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</Select><Select value={locationId} onChange={e=>{setLocationId(e.target.value);setPage(1)}} aria-label="Filter by location" className="min-h-10 rounded-xl border border-[var(--border-2)] px-3 text-sm"><option value="">All locations</option>{locationOptions.map((location)=><option key={location.id} value={location.id}>{location.name}</option>)}</Select><label className="grid gap-1 text-xs text-[var(--text-3)]">From date<Input type="date" value={dateFrom} onChange={e=>{setDateFrom(e.target.value);setPage(1)}} aria-label="Filter purchase orders from date" className="min-h-10 w-full rounded-xl border border-[var(--border-2)] px-3 text-sm text-[var(--text-1)] outline-none focus:border-[var(--accent-strong)]"/></label><label className="grid gap-1 text-xs text-[var(--text-3)]">To date<Input type="date" value={dateTo} onChange={e=>{setDateTo(e.target.value);setPage(1)}} aria-label="Filter purchase orders to date" className="min-h-10 w-full rounded-xl border border-[var(--border-2)] px-3 text-sm text-[var(--text-1)] outline-none focus:border-[var(--accent-strong)]"/></label><Select value={sortBy} onChange={e=>{setSortBy(e.target.value);setPage(1)}} aria-label="Sort purchase orders by" className="min-h-10 rounded-xl border border-[var(--border-2)] px-3 text-sm"><option value="poNumber">PO number</option><option value="totalAmount">Total amount</option><option value="orderDate">Order date</option><option value="createdAt">Date created</option></Select><Select value={sortOrder} onChange={e=>{setSortOrder(e.target.value as 'asc'|'desc');setPage(1)}} aria-label="Sort direction" className="min-h-10 rounded-xl border border-[var(--border-2)] px-3 text-sm"><option value="desc">Descending</option><option value="asc">Ascending</option></Select>{supplierOptionsError ? <p role="status" className="text-xs text-[#9b3730] md:col-span-full">Supplier filter unavailable: {supplierOptionsError}</p> : null}</div>}
      {error && <div className="m-4 flex items-center gap-2 rounded-xl border border-[#efd4cf] bg-[#fff7f5] p-4 text-sm text-[#9b3730]"><AlertCircle size={17}/><span>{error}</span><button onClick={()=>void load()} className="ml-auto font-semibold underline">Retry</button></div>}
      {loading ? <ListSkeleton label="Loading purchases" /> : tab==='orders' ? <>
        <div className="divide-y divide-[var(--border-1)]">{orders.map(po=><Link key={po.id} href={`/dashboard/purchases/orders/${po.id}`} className="group grid gap-3 p-4 transition hover:bg-[var(--surface-2)] sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center sm:px-6"><div className="min-w-0"><p className="truncate font-semibold text-[var(--text-1)] group-hover:underline group-hover:decoration-[var(--accent-strong)] group-hover:underline-offset-4 dark:group-hover:decoration-[#d8b454]">{po.poNumber} <span className={`ml-2 inline-flex rounded-md px-2.5 py-1 text-xs font-bold ${chip[po.status]||chip.DRAFT}`}>{po.status.replace(/_/g,' ')}</span></p><p className="mt-1 truncate text-sm text-[var(--text-3)]">{po.supplierName} · {po.locationName} · {formatBusinessDate(po.orderDate)}</p></div><div className="text-sm text-[var(--text-3)]">{po.items.length} items</div><div className="text-left font-semibold sm:text-right">{purchaseMoney(po.totalAmount)}<p className="mt-1 text-xs font-normal text-[var(--text-3)]">Due {purchaseMoney(po.balanceDue)}</p></div><ArrowRight className="hidden text-[var(--text-3)] transition-transform group-hover:translate-x-1 group-hover:text-[var(--accent-strong)] sm:block" size={16}/></Link>)}{!orders.length && <Empty title="No purchase orders" text="Create a draft order to start a supplier purchase." action={permissions.includes('purchases.create') ? <Link href="/dashboard/purchases/orders/new" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#ff7600] px-4 text-sm font-semibold text-white transition hover:bg-[#e96d00] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff7600]"><Plus size={16}/>Create purchase order</Link> : undefined}/>}</div>
        <Pagination page={page} pages={pageCount} setPage={setPage} shown={orders.length} total={total}/>
    </> : tab==='receipts' ? <div className="divide-y divide-[var(--border-1)]">{grns.map(grn=><Link key={grn.id} href={`/dashboard/purchases/grn/${grn.id}`} className="group flex flex-wrap items-center justify-between gap-3 p-4 transition hover:bg-[var(--surface-2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--accent)] sm:px-6"><div><p className="font-semibold text-[var(--text-1)] group-hover:underline group-hover:decoration-[var(--accent-strong)] group-hover:underline-offset-4 dark:group-hover:decoration-[#ffad66]">{grn.grnNumber} <span className={`ml-2 rounded-md px-2.5 py-1 text-xs font-bold ${chip[grn.status]}`}>{grn.status}</span></p><p className="mt-1 text-sm text-[var(--text-3)]">{grn.poNumber} · {grn.supplierName} · {formatBusinessDate(grn.receivedDate)}</p></div><p className="text-sm text-[var(--text-1)]">Received {grn.totalReceivedQty} · Accepted {grn.totalAcceptedQty} · Rejected {grn.totalRejectedQty} · Damaged {grn.totalDamageQty}</p><ArrowRight className="ml-auto text-[var(--text-3)] transition-transform group-hover:translate-x-1 group-hover:text-[var(--accent-strong)] dark:group-hover:text-[var(--accent-strong)]" size={16}/></Link>)}{!grns.length&&<Empty title="No goods received notes" text="Create a GRN from an approved purchase order when stock arrives."/>}</div> : <div className="divide-y divide-[var(--border-1)]">{returns.map(ret=><Link key={ret.id} href={`/dashboard/purchases/orders/${ret.purchaseOrderId}`} className="flex flex-wrap items-center justify-between gap-3 p-4 hover:bg-[var(--surface-2)] sm:px-6"><div><p className="font-semibold">{ret.returnNumber} <span className={`ml-2 rounded-md px-2.5 py-1 text-xs font-bold ${chip[ret.status]||chip.DRAFT}`}>{ret.status}</span></p><p className="mt-1 text-sm text-[var(--text-3)]">{ret.poNumber} · {ret.supplierName} · {ret.items.length} items</p></div><p className="font-semibold">{purchaseMoney(ret.totalReturnAmount)}</p></Link>)}{!returns.length&&<Empty title="No supplier returns" text="Returns can be raised from purchase orders after items have been received."/>}</div>}
    </section>
  </div>;
}

function Metric({label,value}:{label:string;value:number}) { return <div className="rounded-2xl border border-[var(--border-1)] bg-white p-5 shadow-sm"><p className="text-sm text-[var(--text-3)]">{label}</p><p className="mt-2 text-3xl font-semibold tabular-nums"><AnimatedNumber value={value} format={(number)=>Math.round(number).toLocaleString()}/></p></div>; }
function Empty({title,text,action}:{title:string;text:string;action?:React.ReactNode}) { return <div className="p-4 sm:p-6"><EmptyState compact title={title} description={text} action={action} /></div>; }
function Pagination({page,pages,setPage,shown,total}:{page:number;pages:number;setPage:(n:number)=>void;shown:number;total:number}) { return <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-1)] px-4 py-3 text-sm text-[var(--text-3)]"><span>Showing {total?((page-1)*20+1):0}–{(page-1)*20+shown} of {total}</span><div className="flex gap-2"><button disabled={page<=1} onClick={()=>setPage(page-1)} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Previous</button><span className="px-2 py-1.5">{page} / {pages}</span><button disabled={page>=pages} onClick={()=>setPage(page+1)} className="rounded-lg border px-3 py-1.5 disabled:opacity-40">Next</button></div></div>; }
