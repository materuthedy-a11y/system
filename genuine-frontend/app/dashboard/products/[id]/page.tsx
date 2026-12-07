'use client';

import { canSeeCost } from '@/lib/auth/access';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Barcode,
  Boxes,
  CalendarClock,
  Loader2,
  Package,
  Pencil,
  Warehouse,
} from 'lucide-react';
import { getApiError } from '@/lib/api';
import {
  formatProductMoney,
  productsAPI,
  type Product,
  type ProductStock,
} from '@/lib/api/products';
import { useAuthStore } from '@/store/authStore';
import { ProductPhoto } from '@/components/products/ProductImages';
import { EmptyState } from '@/components/ui/EmptyState';
import { formatBusinessDate } from '@/lib/format/businessDate';
import { formatSignedChange, signedChangeClass } from '@/lib/ui/signed-change';

const panel = 'min-w-0 rounded-2xl border border-[var(--border-1)] bg-white p-4 shadow-sm sm:p-6';
const statusStyles: Record<Product['status'], string> = {
  ACTIVE: 'bg-emerald-600 text-white',
  INACTIVE: 'bg-amber-400 text-amber-950',
  DISCONTINUED: 'bg-rose-600 text-white',
};

export default function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const permissions = useAuthStore((state) => state.user?.permissions ?? []);
  const showCost = canSeeCost({ permissions });
  const [product, setProduct] = useState<Product | null>(null);
  const [stock, setStock] = useState<ProductStock | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stockError, setStockError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setStockError('');
    Promise.allSettled([productsAPI.get(id), productsAPI.stock(id)])
      .then(([productResult, stockResult]) => {
        if (!active) return;
        if (productResult.status === 'fulfilled') setProduct(productResult.value);
        else setError(getApiError(productResult.reason, 'We could not load this product.'));
        if (stockResult.status === 'fulfilled') setStock(stockResult.value);
        else setStockError(getApiError(stockResult.reason, 'Stock by location is unavailable.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  if (!permissions.includes('products.view'))
    return (
      <section className={`${panel} mx-auto max-w-xl text-center`}>
        <AlertCircle className="mx-auto text-[#a63832]" />
        <h1 className="mt-3 text-lg font-bold text-[var(--text-1)]">Products access required</h1>
        <p className="mt-2 text-sm text-[var(--text-3)]">
          Your account does not have permission to view products.
        </p>
      </section>
    );
  if (loading)
    return (
      <div className="grid min-h-64 place-items-center text-sm text-[var(--text-3)]">
        <span className="flex items-center gap-2">
          <Loader2 className="animate-spin" size={18} />
          Loading product…
        </span>
      </div>
    );
  if (error || !product)
    return (
      <section role="alert" className={`${panel} mx-auto max-w-xl text-center`}>
        <AlertCircle className="mx-auto text-[#a63832]" />
        <h1 className="mt-3 text-lg font-bold text-[var(--text-1)]">Product unavailable</h1>
        <p className="mt-2 text-sm text-[var(--text-3)]">{error || 'Product not found.'}</p>
        <Link
          href="/dashboard/products"
          className="ui-back-link mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--border-2)] px-4 text-sm font-semibold text-[#46523a]"
        >
          <ArrowLeft size={16} />
          Back to products
        </Link>
      </section>
    );

  const margin =
    product.buyingPrice != null && product.sellingPrice > 0
      ? ((product.sellingPrice - product.buyingPrice) / product.sellingPrice) * 100
      : 0;
  return (
    <div className="min-w-0 space-y-5">
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/dashboard/products"
            className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-3)] hover:text-[var(--text-1)]"
          >
            <ArrowLeft size={16} />
            Products
          </Link>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <h1 className="ui-page-title break-words">{product.name}</h1>
            <span
              className={`rounded-md px-2.5 py-1 text-xs font-bold ${statusStyles[product.status]}`}
            >
              {product.status.replace('_', ' ')}
            </span>
          </div>
          <p className="mt-1 text-sm text-[var(--text-3)]">
            SKU {product.sku}
            {product.barcode ? ` · Barcode ${product.barcode}` : ''}
          </p>
        </div>
        {permissions.includes('products.edit') ? (
          <Link
            href={`/dashboard/products/${product.id}/edit`}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--brand-charcoal)] px-4 text-sm font-bold text-white hover:bg-[#315c45]"
          >
            <Pencil size={16} />
            Edit product
          </Link>
        ) : null}
      </header>

      {product.images?.length ? (
        <section
          className="grid min-w-0 gap-3 rounded-2xl border border-[var(--border-1)] bg-white p-4 shadow-sm sm:grid-cols-2 sm:p-6 lg:grid-cols-4"
          aria-label="Product photos"
        >
          {product.images
            .slice()
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .map((image) => (
              <ProductPhoto
                key={image.id}
                productId={product.id}
                image={image}
                className="aspect-square w-full rounded-xl"
              />
            ))}
        </section>
      ) : null}
      <section
        className={`grid min-w-0 gap-3 sm:grid-cols-2 ${showCost ? 'xl:grid-cols-4' : 'xl:grid-cols-2'}`}
      >
        <div className="rounded-2xl border border-[var(--border-1)] bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
            Selling price
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-[var(--text-1)]">
            {formatProductMoney(product.sellingPrice, product.currency)}
          </p>
        </div>
        {showCost && product.buyingPrice != null ? (
          <>
            <div className="rounded-2xl border border-[var(--border-1)] bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                Buying price
              </p>
              <p className="mt-1 text-xl font-bold tabular-nums text-[var(--text-1)]">
                {formatProductMoney(product.buyingPrice, product.currency)}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--border-1)] bg-white p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                Gross margin
              </p>
              <p className="mt-1 text-xl font-bold tabular-nums text-[#16734a]">
                {margin.toFixed(2)}%
              </p>
              <p className="mt-1 text-xs text-[var(--text-3)]">
                Price spread before operating costs
              </p>
            </div>
          </>
        ) : null}
        <div className="rounded-2xl border border-[var(--border-1)] bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
            Total stock
          </p>
          <p className="mt-1 text-xl font-bold tabular-nums text-[var(--text-1)]">
            {stock?.totalQuantity ?? product.currentStock ?? '—'}{' '}
            <span className="text-sm font-medium">{product.defaultUnit}</span>
          </p>
        </div>
      </section>

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.85fr)]">
        <section className={panel}>
          <div className="flex items-center gap-2">
            <Package className="text-[var(--accent-strong)]" size={18} />
            <h2 className="text-base font-bold text-[var(--text-1)]">Product details</h2>
          </div>
          <dl className="mt-5 grid min-w-0 gap-4 sm:grid-cols-2">
            {[
              ['Category', product.categoryName],
              ['Brand', product.brandName || '—'],
              ['Preferred supplier', product.supplierName || '—'],
              ['Barcode', product.barcode || '—'],
              [
                'Wholesale price',
                product.wholesalePrice == null
                  ? '—'
                  : formatProductMoney(product.wholesalePrice, product.currency),
              ],
              ['Manufacturer', product.manufacturer || '—'],
              ['Weight', product.weight == null ? '—' : `${product.weight}`],
              ['Color', product.color || '—'],
              ['Size', product.size || '—'],
              [
                'Expiry handling',
                product.requiresExpiry
                  ? `Required${product.expiryDays != null ? ` · ${product.expiryDays} days` : ''}`
                  : 'Not required',
              ],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
                  {label}
                </dt>
                <dd className="mt-1 break-words text-sm font-medium text-[var(--text-1)]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="mt-5 border-t border-[var(--border-1)] pt-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">
              Description
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-[var(--text-2)]">
              {product.description || 'No description provided.'}
            </p>
          </div>
        </section>

        <section className={panel}>
          <div className="flex items-center gap-2">
            <Warehouse className="text-[#3468a8]" size={18} />
            <h2 className="text-base font-bold text-[var(--text-1)]">Stock by location</h2>
          </div>
          {stockError ? (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-amber-300/60 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-[var(--warning-soft)] dark:text-[var(--warning)]"
            >
              {stockError}
            </div>
          ) : stock?.locations.length ? (
            <div className="mt-4 divide-y divide-[var(--border-1)]">
              {stock.locations.map((location) => (
                <div
                  key={location.locationId}
                  className="flex min-w-0 items-center justify-between gap-3 py-3 first:pt-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--text-1)]">
                      {location.locationName}
                    </p>
                    <p className="text-xs text-[var(--text-3)]">{location.locationCode}</p>
                  </div>
                  <p className="shrink-0 text-sm font-bold tabular-nums text-[var(--text-1)]">
                    {location.quantity} {product.defaultUnit}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-4">
              <EmptyState compact title="No active location balances were returned." />
            </div>
          )}
          <div className="mt-5 border-t border-[var(--border-1)] pt-4">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-1)]">
              <Boxes size={16} className="text-[var(--accent-strong)]" />
              Units for this product
            </h3>
            <div className="mt-2 space-y-2">
              {product.productUnits.map((unit) => (
                <div key={unit.id} className="flex justify-between gap-2 text-sm">
                  <span className="truncate text-[var(--text-2)]">
                    {unit.unitName} ({unit.unitSymbol}){' '}
                    {unit.isDefault ? (
                      <span className="text-xs text-[var(--accent-strong)]">Base</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 tabular-nums text-[var(--text-3)]">
                    × {unit.conversionFactor}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      <section className={panel}>
        <div className="flex items-center gap-2">
          <CalendarClock className="text-[#a56a08]" size={18} />
          <h2 className="text-base font-bold text-[var(--text-1)]">Recent inventory movements</h2>
        </div>
        {stockError ? (
          <p className="mt-3 text-sm text-[var(--text-3)]">Movement history could not be loaded.</p>
        ) : stock?.recentMovements.length ? (
          <div className="mt-3 divide-y divide-[var(--border-1)]">
            {stock.recentMovements.map((movement) => (
              <div
                key={movement.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-1)]">
                    {movement.type.replace(/_/g, ' ')} · {movement.locationName}
                  </p>
                  <p className="break-words text-xs text-[var(--text-3)]">
                    {movement.referenceType || 'Movement'}
                    {movement.referenceId ? ` · ${movement.referenceId}` : ''}
                    {movement.notes ? ` · ${movement.notes}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-right">
                  <span className={`text-sm tabular-nums ${signedChangeClass(movement.quantity)}`}>
                    {formatSignedChange(movement.quantity)} {product.defaultUnit}
                  </span>
                  <time className="text-xs text-[var(--text-3)]">
                    {formatBusinessDate(movement.createdAt)}
                  </time>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-3">
            <EmptyState
              compact
              title="No inventory movements have been recorded for this product."
            />
          </div>
        )}
      </section>
      <div className="flex items-center gap-2 text-xs text-[var(--text-3)]">
        <Barcode size={14} />
        Created {formatBusinessDate(product.createdAt)}; updated{' '}
        {formatBusinessDate(product.updatedAt)}
      </div>
    </div>
  );
}
