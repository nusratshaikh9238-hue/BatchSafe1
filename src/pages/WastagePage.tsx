import React, { useEffect, useMemo, useState } from 'react';
import { LayoutShell } from '../components/LayoutShell';
import { useBatchSafe } from '../context/BatchSafeContext';
import { ApiError, recordWastage } from '../lib/api';
import { formatCurrencyInr, formatDate } from '../lib/format';
import type { WastageReason } from '../types/batchsafe';

function makeKey(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `wst_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function WastagePage() {
  const { bootstrap, prefill, refreshWorkspace } = useBatchSafe();

  const [batchId, setBatchId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState<WastageReason>('Expired');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeKey());

  const [reasonFilter, setReasonFilter] = useState<'all' | WastageReason>('all');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!bootstrap) return;
    const withStock = bootstrap.batches.filter((b) => b.quantity > 0);
    if (prefill.batchIdForWastage) {
      const target = bootstrap.batches.find((b) => b.id === prefill.batchIdForWastage);
      setBatchId(prefill.batchIdForWastage);
      if (target) {
        setQuantity(String(Math.max(1, target.quantity)));
        if (target.isRecalled) setReason('Recall Disposal');
        else if (target.expiryStatus === 'expired') setReason('Expired');
      }
      return;
    }
    if (!batchId && withStock.length > 0) {
      const firstExpired = withStock.find((b) => b.expiryStatus === 'expired') ?? withStock[0];
      setBatchId(firstExpired.id);
      setQuantity(String(Math.min(firstExpired.quantity, 7)));
    }
  }, [bootstrap, prefill.batchIdForWastage, batchId]);

  const wastage = bootstrap?.wastage ?? [];

  const filteredWastage = useMemo(() => {
    if (reasonFilter === 'all') return wastage;
    return wastage.filter((w) => w.reason === reasonFilter);
  }, [wastage, reasonFilter]);

  if (!bootstrap) return null;

  const { batches, summary, currentUser } = bootstrap;
  const canRecord = currentUser.role !== 'Auditor';
  const availableBatches = batches.filter((b) => b.quantity > 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const parsedQty = Number(quantity);
    if (!batchId) {
      setFeedback({ kind: 'error', text: 'Select a batch with available stock.' });
      return;
    }
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      setFeedback({ kind: 'error', text: 'Disposed quantity must be a positive whole number.' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await recordWastage({
        batchId,
        quantity: parsedQty,
        reason,
        notes: notes.trim() || undefined,
        idempotencyKey,
      });
      await refreshWorkspace();
      setNotes('');
      setIdempotencyKey(makeKey());
      setFeedback({
        kind: 'success',
        text: res.deduplicated
          ? 'Duplicate disposal submission prevented — existing wastage record preserved.'
          : 'Disposal confirmed, batch on-hand reduced, and audit entry created.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to confirm disposal.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <LayoutShell
      title="Wastage & Disposal"
      subtitle={`${summary.wastage30dUnits} units disposed in the last 30 days · Estimated value shown only when unit cost is recorded`}
    >
      {/* Record Wastage Form (FR-WASTE-01 to 02) */}
      {canRecord ? (
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col gap-gutter-md">
          <div>
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Record Wastage / Disposal
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Reduces batch on-hand quantity and creates an audit-logged stock movement.
            </p>
          </div>

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-gutter-md items-end"
          >
            <div className="flex flex-col gap-gutter-xs lg:col-span-2">
              <label htmlFor="wst-batch" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Batch *
              </label>
              <select
                id="wst-batch"
                value={batchId}
                onChange={(e) => {
                  setBatchId(e.target.value);
                  setIdempotencyKey(makeKey());
                }}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              >
                {availableBatches.length > 0 ? (
                  availableBatches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.batchNumber} — {b.productName} ({b.quantity} {b.unit})
                    </option>
                  ))
                ) : (
                  <option value="">No batches with remaining stock</option>
                )}
              </select>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="wst-qty" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Disposed Qty *
              </label>
              <input
                id="wst-qty"
                type="number"
                min={1}
                step={1}
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                  setIdempotencyKey(makeKey());
                }}
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md tabular-nums"
              />
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="wst-reason" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Reason *
              </label>
              <select
                id="wst-reason"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value as WastageReason);
                  setIdempotencyKey(makeKey());
                }}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              >
                <option value="Expired">Expired</option>
                <option value="Damaged / Spoiled">Damaged / Spoiled</option>
                <option value="Recall Disposal">Recall Disposal</option>
              </select>
            </div>

            <div>
              <button
                type="submit"
                disabled={submitting || availableBatches.length === 0}
                className="w-full px-4 py-2 rounded-sm bg-light-error text-light-on-error font-label text-label-md hover:opacity-90 disabled:opacity-60"
              >
                {submitting ? 'Recording...' : 'Confirm disposal'}
              </button>
            </div>

            <div className="sm:col-span-2 lg:col-span-5 flex flex-col gap-gutter-xs">
              <label htmlFor="wst-notes" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Disposal notes (optional)
              </label>
              <input
                id="wst-notes"
                type="text"
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  setIdempotencyKey(makeKey());
                }}
                placeholder="e.g., Disposed at end-of-day shelf check"
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
          </form>

          {feedback && (
            <div
              role="status"
              className={`p-3 rounded-sm border font-body text-body-sm ${
                feedback.kind === 'error'
                  ? 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container border-light-error/40'
                  : 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container border-light-secondary/40'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </section>
      ) : (
        <section className="p-4 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Read-only view: Auditor accounts may review disposal records without submitting wastage entries.
        </section>
      )}

      {/* Reason Filter Toolbar */}
      <section className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div
          role="tablist"
          aria-label="Filter wastage by reason"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant"
        >
          {(['all', 'Expired', 'Damaged / Spoiled', 'Recall Disposal'] as const).map((r) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={reasonFilter === r}
              onClick={() => setReasonFilter(r)}
              className={`px-3 py-1.5 rounded-xs font-label text-label-md transition-colors duration-state-change ${
                reasonFilter === r
                  ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              {r === 'all' ? 'All reasons' : r}
            </button>
          ))}
        </div>
        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
          {filteredWastage.length} record{filteredWastage.length === 1 ? '' : 's'}
        </span>
      </section>

      {/* Wastage History Table */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded overflow-x-auto">
        {filteredWastage.length > 0 ? (
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
              <tr>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Date
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Product &amp; Batch
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Reason
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right whitespace-nowrap">
                  Qty Disposed
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right whitespace-nowrap">
                  Est. Loss
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Actor
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
              {filteredWastage.map((w) => (
                <tr key={w.id} className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high">
                  <td className="px-4 py-3 font-body text-body-md tabular-nums whitespace-nowrap">
                    {formatDate(w.date)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {w.productName} ·{' '}
                    <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {w.batchNumber}
                    </span>
                  </td>
                  <td
                    className={`px-4 py-3 font-body text-body-sm whitespace-nowrap ${
                      w.reason === 'Expired' || w.reason === 'Recall Disposal'
                        ? 'text-light-error dark:text-dark-error'
                        : 'text-warning'
                    }`}
                  >
                    {w.reason}
                  </td>
                  <td className="px-4 py-3 text-right font-body text-body-md tabular-nums whitespace-nowrap">
                    {w.quantity} {w.unit}
                  </td>
                  <td className="px-4 py-3 text-right font-body text-body-md tabular-nums whitespace-nowrap">
                    {w.unitCostAvailable && w.estimatedLoss !== undefined ? (
                      `Est. ${formatCurrencyInr(w.estimatedLoss)}`
                    ) : (
                      <span className="text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        — (Cost unavailable)
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                    {w.actorName}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="p-8 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No wastage records match the selected reason.
          </div>
        )}
      </section>
    </LayoutShell>
  );
}
