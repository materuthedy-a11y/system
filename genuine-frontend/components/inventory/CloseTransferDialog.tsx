'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2 } from 'lucide-react';
import { getApiError } from '@/lib/api';
import { inventoryAPI, type StockTransfer, type TransferCloseResolution } from '@/lib/api/inventory';
import { notify, toastInvalidField, useToastedError } from '@/components/ui/AppToaster';
import { Textarea } from '@/components/ui/forms/textarea';
import { useScrollLock } from '@/components/ui/useScrollLock';

/**
 * Close a SENT/PARTIAL transfer whose remaining stock will not arrive: put it back at the source
 * or record it as lost in transit. Without this the undelivered stock silently disappeared.
 */
export function CloseTransferDialog({
  transfer,
  onClose,
  onDone,
}: {
  transfer: StockTransfer;
  onClose: () => void;
  onDone: (updated: StockTransfer) => void;
}) {
  const dialogRef = useRef<HTMLFormElement>(null);
  useScrollLock(true, dialogRef);
  const [resolution, setResolution] = useState<TransferCloseResolution>('RETURNED_TO_SOURCE');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useToastedError();
  const outstanding = transfer.items
    .map((item) => ({ item, quantity: Math.max(0, (item.quantity || 0) - (item.receivedQuantity || 0)) }))
    .filter((line) => line.quantity > 0);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (reason.trim().length < 3) {
      setError('Enter a reason of at least 3 characters.');
      return;
    }
    setBusy(true);
    try {
      const updated = await inventoryAPI.closeTransfer(transfer.id, { resolution, reason: reason.trim() });
      notify.success(
        resolution === 'RETURNED_TO_SOURCE'
          ? `Transfer closed; undelivered stock returned to ${transfer.fromLocation.name}.`
          : 'Transfer closed; undelivered stock recorded as lost in transit.',
      );
      onDone(updated);
    } catch (cause) {
      setError(getApiError(cause, 'Could not close this transfer.'));
    } finally {
      setBusy(false);
    }
  }

  if (typeof document === 'undefined') return null;
  const option = (value: TransferCloseResolution, title: string, detail: string) => (
    <label className={`flex cursor-pointer gap-3 rounded-xl border p-3 text-sm ${resolution === value ? 'border-[#ff7600] bg-[#fff6ec] dark:bg-[#ff7600]/10' : 'border-[var(--border-2)] dark:border-white/10'}`}>
      <input type="radio" name="close-resolution" value={value} checked={resolution === value} onChange={() => setResolution(value)} className="mt-1 accent-[#ff7600]" />
      <span>
        <span className="block font-semibold text-[var(--text-1)]">{title}</span>
        <span className="block text-xs leading-5 text-[var(--text-3)]">{detail}</span>
      </span>
    </label>
  );

  return createPortal(
    <div className="fixed inset-0 ui-modal-backdrop z-[200] flex min-h-[100dvh] items-center justify-center overflow-y-auto p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <form ref={dialogRef} onSubmit={submit} onInvalidCapture={toastInvalidField} role="dialog" aria-modal="true" aria-labelledby="close-transfer-title" className="my-auto w-full max-w-lg space-y-4 rounded-2xl border border-[var(--border-1)] bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[var(--surface-1)]">
        <div>
          <h2 id="close-transfer-title" className="text-lg font-semibold text-[var(--text-1)]">Close transfer {transfer.transferNumber}?</h2>
          <p className="mt-1 text-sm text-[var(--text-3)]">
            {outstanding.length
              ? `Not yet received: ${outstanding.map(({ item, quantity }) => `${quantity} × ${item.product.name}`).join(', ')}.`
              : 'Everything has been received.'}
          </p>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-xs font-semibold text-[var(--text-2)]">What happened to the undelivered stock?</legend>
          {option('RETURNED_TO_SOURCE', `Returned to ${transfer.fromLocation.name}`, 'The goods came back. Stock is added back at the source location.')}
          {option('LOST_IN_TRANSIT', 'Lost in transit', 'The goods will not arrive (lost, stolen or damaged). The loss is recorded; stock does not change.')}
        </fieldset>
        <label className="grid gap-1.5 text-xs font-semibold text-[var(--text-2)]">
          Reason
          <Textarea required minLength={3} maxLength={500} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Driver returned the remaining cartons" className="min-h-20 rounded-xl border border-[var(--border-2)] bg-white px-3 py-2 text-sm dark:border-white/10 dark:bg-[var(--surface-0)]" />
        </label>
        {error ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="min-h-10 rounded-xl border border-[var(--border-2)] px-4 text-sm font-semibold dark:border-white/10 dark:text-[var(--text-1)]">Keep open</button>
          <button type="submit" disabled={busy || !outstanding.length} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[var(--brand-charcoal)] px-4 text-sm font-semibold text-white disabled:opacity-50">
            {busy ? <Loader2 size={15} className="animate-spin" /> : null}
            {busy ? 'Closing…' : 'Close transfer'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
