'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import {
  inventoryAPI,
  type InventoryLocationOption,
  type InventoryProductOption,
} from '@/lib/api/inventory';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { getApiError } from '@/lib/api';
import { notify } from '@/components/ui/AppToaster';
import {
  ErrorNotice,
  InventoryDenied,
  InventoryHeading,
  Panel,
  fieldClass,
  labelClass,
  useInventoryPermissions,
} from './InventoryPrimitives';
import { Input } from '@/components/ui/forms/input';
import { Select } from '@/components/ui/forms/select';
import { Textarea } from '@/components/ui/forms/textarea';

type Kind = 'adjustments' | 'transfers' | 'counts';
const MIN_TRANSFER_QUANTITY = 0.0001;
type Line = {
  productId: string;
  quantity: string;
  reason: string;
  batchNumber: string;
  expiryDate: string;
  notes: string;
};
const initialLine = (): Line => ({
  productId: '',
  quantity: '',
  reason: 'INVENTORY_COUNT',
  batchNumber: '',
  expiryDate: '',
  notes: '',
});
const pageCopy = {
  adjustments: {
    title: 'New stock adjustment',
    description:
      'Enter a signed quantity change. Positive adds stock; negative removes it. Stock changes only after an authorized user approves the adjustment.',
  },
  transfers: {
    title: 'New stock transfer',
    description:
      'Choose two different active locations and the quantities to move. Stock leaves the source when you send the transfer.',
  },
  counts: {
    title: 'New physical count',
    description:
      'Record actual shelf quantities against a system snapshot. Review the variance, complete the count, then post it to stock.',
  },
} as const;

export function InventoryCreateForm({ kind }: { kind: Kind }) {
  const permissions = useInventoryPermissions();
  const router = useRouter();
  const activeLocation = useWorkspaceStore((s) => s.activeLocation);
  const [products, setProducts] = useState<InventoryProductOption[]>([]);
  const [locations, setLocations] = useState<InventoryLocationOption[]>([]);
  const [locationId, setLocationId] = useState('');
  const [toLocationId, setToLocationId] = useState('');
  const [lines, setLines] = useState<Line[]>([initialLine()]);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const canCreate = kind === 'transfers' ? permissions.canTransfer : permissions.canAdjust;
  useEffect(() => {
    let live = true;
    inventoryAPI
      .options()
      .then(({ products: p, locations: l }) => {
        if (!live) return;
        setProducts(p);
        setLocations(l);
        setLoading(false);
        const selected =
          activeLocation && l.some((x) => x.id === activeLocation.id)
            ? activeLocation.id
            : l[0]?.id || '';
        setLocationId(selected);
        setToLocationId(l.find((x) => x.id !== selected)?.id || '');
      })
      .catch((cause) => {
        if (live) {
          setError(getApiError(cause, 'Could not load products and locations.'));
          setLoading(false);
        }
      });
    return () => {
      live = false;
    };
  }, [activeLocation]);
  if (!permissions.canView) return <InventoryDenied />;
  if (!canCreate)
    return (
      <Panel className="mx-auto max-w-2xl p-7 text-center">
        <h1 className="text-xl font-semibold">Inventory action access required</h1>
        <p className="mt-2 text-sm text-[var(--text-3)]">
          Your account is not allowed to create this inventory record.
        </p>
      </Panel>
    );
  const copy = pageCopy[kind];
  const updateLine = (index: number, patch: Partial<Line>) =>
    setLines((current) => current.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  const addLine = () => setLines((current) => [...current, initialLine()]);
  const removeLine = (index: number) =>
    setLines((current) => current.filter((_, i) => i !== index));
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (
      !lines.length ||
      lines.some(
        (line) =>
          !line.productId || line.quantity.trim() === '' || !Number.isFinite(Number(line.quantity))
      )
    ) {
      setError('Choose a product and enter a valid quantity for every line.');
      return;
    }
    const keys = lines.map((line) =>
      kind === 'adjustments'
        ? `${line.productId}:${locationId}:${line.batchNumber}`
        : kind === 'counts'
          ? `${line.productId}:${line.batchNumber}`
          : line.productId
    );
    if (new Set(keys).size !== keys.length) {
      setError(
        kind === 'transfers'
          ? 'Each product can appear once per transfer.'
          : 'Combine duplicate product lines before saving.'
      );
      return;
    }
    if (kind === 'adjustments' && lines.some((x) => Number(x.quantity) === 0)) {
      setError('Adjustment quantity cannot be zero.');
      return;
    }
    if (
      kind === 'transfers' &&
      lines.some((line) => Number(line.quantity) < MIN_TRANSFER_QUANTITY)
    ) {
      setError(`Transfer quantities must be at least ${MIN_TRANSFER_QUANTITY}.`);
      return;
    }
    if (kind === 'transfers' && (!locationId || !toLocationId || locationId === toLocationId)) {
      setError('Choose different source and destination locations.');
      return;
    }
    if (kind !== 'transfers' && !locationId) {
      setError('Choose an active location.');
      return;
    }
    setSaving(true);
    try {
      if (kind === 'adjustments') {
        const created = await inventoryAPI.createAdjustment({
          notes: notes.trim() || undefined,
          items: lines.map((x) => ({
            productId: x.productId,
            locationId,
            quantity: Number(x.quantity),
            reason: x.reason,
            batchNumber: x.batchNumber.trim() || undefined,
            expiryDate: x.expiryDate || undefined,
            notes: x.notes.trim() || undefined,
          })),
        });
        notify.success(`Adjustment ${created.adjustmentNumber} saved for review.`);
        router.push(`/dashboard/inventory/adjustments/${created.id}`);
      } else if (kind === 'transfers') {
        const created = await inventoryAPI.createTransfer({
          fromLocationId: locationId,
          toLocationId,
          notes: notes.trim() || undefined,
          items: lines.map((x) => ({
            productId: x.productId,
            quantity: Number(x.quantity),
            batchNumber: x.batchNumber.trim() || undefined,
            notes: x.notes.trim() || undefined,
          })),
        });
        notify.success(`Transfer ${created.transferNumber} saved as draft.`);
        router.push(`/dashboard/inventory/transfers/${created.id}`);
      } else {
        const created = await inventoryAPI.createCount({
          locationId,
          notes: notes.trim() || undefined,
          items: lines.map((x) => ({
            productId: x.productId,
            countedQuantity: Number(x.quantity),
            batchNumber: x.batchNumber.trim() || undefined,
            expiryDate: x.expiryDate || undefined,
            notes: x.notes.trim() || undefined,
          })),
        });
        notify.success(`Physical count ${created.countNumber} created.`);
        router.push(`/dashboard/inventory/counts/${created.id}`);
      }
    } catch (cause) {
      const message = getApiError(cause, 'Could not save the inventory record.');
      setError(message);
      notify.error(message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="min-w-0 space-y-6">
      <InventoryHeading
        title={copy.title}
        description={copy.description}
        actions={
          <Link className="ui-back-link" href={`/dashboard/inventory/${kind}`}>
            <ArrowLeft size={15} />
            Back to {kind}
          </Link>
        }
      />
      {error ? <ErrorNotice message={error} /> : null}
      <form onSubmit={submit} className="space-y-5">
        <Panel className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
          <label className={labelClass}>
            Location{kind === 'transfers' ? ' · Source' : ''}
            <Select
              disabled={loading}
              className={`${fieldClass} pr-8`}
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
            >
              <option value="">Choose location</option>
              {locations.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </Select>
          </label>
          {kind === 'transfers' ? (
            <label className={labelClass}>
              Destination location
              <Select
                disabled={loading}
                className={`${fieldClass} pr-8`}
                value={toLocationId}
                onChange={(e) => setToLocationId(e.target.value)}
              >
                <option value="">Choose destination</option>
                {locations
                  .filter((x) => x.id !== locationId)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </Select>
            </label>
          ) : null}
          <label className={`${labelClass} sm:col-span-2`}>
            Record notes (optional)
            <Textarea
              className={`${fieldClass} min-h-20 py-2`}
              maxLength={1000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add context for the review or audit trail"
            />
          </label>
        </Panel>
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border-1)] p-4 dark:border-white/[0.08]">
            <div>
              <h2 className="font-semibold text-[var(--text-1)]">Items</h2>
              <p className="mt-1 text-xs text-[var(--text-3)]">
                {kind === 'adjustments'
                  ? 'Adjustment quantities are deltas, not target stock totals. For expiry-tracked stock, select its batch and expiry date.'
                  : kind === 'counts'
                    ? 'The snapshot uses the selected batch quantity for expiry-tracked products. Enter the physical quantity for that batch.'
                    : 'Each item may be listed once; batch is optional.'}
              </p>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={addLine}
              className="ui-add-line-button inline-flex min-h-9 items-center gap-2 rounded-xl border px-3 text-sm font-semibold transition-colors"
            >
              <Plus size={15} />
              Add product
            </button>
          </div>
          {loading ? (
            <div className="p-8 text-center text-sm text-[var(--text-3)]">
              Loading active products and locations…
            </div>
          ) : !products.length ? (
            <div className="p-8 text-center text-sm text-[var(--text-3)]">
              No active products found. Add or activate products first.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-1)] dark:divide-white/[0.07]">
              {lines.map((line, index) => {
                const selectedProduct = products.find((product) => product.id === line.productId);
                const unit =
                  selectedProduct?.defaultUnit?.symbol ||
                  selectedProduct?.defaultUnit?.name ||
                  'UNIT';
                return (
                  <div
                    key={index}
                    className="grid min-w-0 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-[minmax(220px,1.5fr)_minmax(130px,.6fr)_minmax(150px,.8fr)_minmax(160px,.8fr)_minmax(150px,.8fr)_auto]"
                  >
                    <label className={labelClass}>
                      Product
                      <Select
                        className={`${fieldClass} pr-8`}
                        value={line.productId}
                        onChange={(e) => updateLine(index, { productId: e.target.value })}
                      >
                        <option value="">Choose active product</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} · {p.sku}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <label className={labelClass}>
                      {kind === 'adjustments'
                        ? 'Quantity change'
                        : kind === 'counts'
                          ? 'Physical quantity'
                          : 'Quantity'}{' '}
                      <span className="text-xs font-medium text-[var(--text-3)]">
                        ({selectedProduct ? unit : 'unit after product selection'})
                      </span>
                      <Input
                        type="number"
                        min={
                          kind === 'adjustments'
                            ? undefined
                            : kind === 'transfers'
                              ? MIN_TRANSFER_QUANTITY
                              : 0
                        }
                        step="0.0001"
                        className={fieldClass}
                        value={line.quantity}
                        onChange={(e) => updateLine(index, { quantity: e.target.value })}
                        placeholder={
                          kind === 'adjustments'
                            ? '+5 or -2'
                            : kind === 'transfers'
                              ? '0.0001'
                              : '0'
                        }
                      />
                    </label>
                    {kind === 'adjustments' ? (
                      <label className={labelClass}>
                        Reason
                        <Select
                          className={`${fieldClass} pr-8`}
                          value={line.reason}
                          onChange={(e) => updateLine(index, { reason: e.target.value })}
                        >
                          {[
                            'INVENTORY_COUNT',
                            'DAMAGE',
                            'EXPIRY',
                            'THEFT',
                            'SYSTEM_CORRECTION',
                            'OTHER',
                          ].map((x) => (
                            <option key={x} value={x}>
                              {x.replace(/_/g, ' ')}
                            </option>
                          ))}
                        </Select>
                      </label>
                    ) : null}
                    {kind !== 'transfers' ? (
                      <>
                        <label className={labelClass}>
                          Batch / lot{kind === 'counts' ? ' (when variance exists)' : ''}
                          <Input
                            className={fieldClass}
                            value={line.batchNumber}
                            onChange={(e) => updateLine(index, { batchNumber: e.target.value })}
                            maxLength={80}
                            placeholder="Batch / lot"
                          />
                        </label>
                        <label className={labelClass}>
                          Expiry date{kind === 'counts' ? ' (when adding stock)' : ''}
                          <Input
                            type="date"
                            className={fieldClass}
                            value={line.expiryDate}
                            onChange={(e) => updateLine(index, { expiryDate: e.target.value })}
                          />
                        </label>
                      </>
                    ) : (
                      <label className={labelClass}>
                        Batch number (optional)
                        <Input
                          className={fieldClass}
                          value={line.batchNumber}
                          onChange={(e) => updateLine(index, { batchNumber: e.target.value })}
                          maxLength={80}
                          placeholder="Batch / lot"
                        />
                      </label>
                    )}
                    <label className={labelClass}>
                      Line notes (optional)
                      <Input
                        className={fieldClass}
                        value={line.notes}
                        onChange={(e) => updateLine(index, { notes: e.target.value })}
                        maxLength={500}
                        placeholder="Short reason"
                      />
                    </label>
                    <button
                      type="button"
                      aria-label={`Remove line ${index + 1}`}
                      disabled={lines.length === 1}
                      onClick={() => removeLine(index)}
                      className="mt-auto grid min-h-10 w-10 place-items-center rounded-xl text-rose-700 hover:bg-rose-50 disabled:opacity-40 dark:text-rose-300 dark:hover:bg-rose-400/10"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
        <div className="flex flex-wrap justify-end gap-2">
          <Link
            href={`/dashboard/inventory/${kind}`}
            className="inline-flex min-h-10 items-center rounded-xl border border-[var(--border-2)] px-4 text-sm font-semibold text-[var(--text-2)] hover:bg-white dark:border-white/10 dark:text-[var(--text-1)] dark:hover:bg-white/5"
          >
            Cancel
          </Link>
          <button
            disabled={saving || loading || !products.length}
            className="min-h-10 rounded-xl bg-[var(--brand-charcoal)] px-5 text-sm font-semibold text-white hover:bg-[#3c3522] disabled:cursor-wait disabled:opacity-60 dark:border dark:border-[#8b702d] dark:bg-[var(--surface-0)]"
          >
            {saving
              ? 'Saving…'
              : kind === 'adjustments'
                ? 'Submit for approval'
                : kind === 'transfers'
                  ? 'Save transfer draft'
                  : 'Create count snapshot'}
          </button>
        </div>
      </form>
    </div>
  );
}
