import React, { useEffect, useMemo, useState } from 'react';
import { LayoutShell } from '../components/LayoutShell';
import { useBatchSafe } from '../context/BatchSafeContext';
import { ApiError, recordStockMovement } from '../lib/api';
import { formatTimestampIst, getMovementTypeLabel } from '../lib/format';
import type { MovementType } from '../types/batchsafe';

function makeKey(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `mv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function StockMovementsPage() {
  const { bootstrap, prefill, refreshWorkspace } = useBatchSafe();

  const [batchId, setBatchId] = useState('');
  const [movementType, setMovementType] = useState<'issue' | 'receipt' | 'adjustment'>('issue');
  const [direction, setDirection] = useState<'increase' | 'decrease'>('decrease');
  const [quantity, setQuantity] = useState('6');
  const [reason, setReason] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeKey());

  const [typeFilter, setTypeFilter] = useState<'all' | MovementType>('all');
  const [search, setSearch] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!bootstrap) return;
    if (prefill.batchIdForMovement) {
      setBatchId(prefill.batchIdForMovement);
      return;
    }
    if (!batchId && bootstrap.batches.length > 0) {
      const firstEligible = bootstrap.batches.find((b) => b.eligibleForFefo);
      setBatchId(firstEligible?.id ?? bootstrap.batches[0].id);
    }
  }, [bootstrap, prefill.batchIdForMovement, batchId]);

  const movements = bootstrap?.movements ?? [];

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movements.filter((m) => {
      if (typeFilter !== 'all' && m.movementType !== typeFilter) return false;
      if (!q) return true;
      return (
        m.productName.toLowerCase().includes(q) ||
        m.batchNumber.toLowerCase().includes(q) ||
        m.actorName.toLowerCase().includes(q) ||
        m.reason.toLowerCase().includes(q)
      );
    });
  }, [movements, typeFilter, search]);

  if (!bootstrap) return null;

  const { batches, currentUser } = bootstrap;
  const isAuditor = currentUser.role === 'Auditor';
  const canAdjust = currentUser.role === 'Admin' || currentUser.role === 'Manager';
  const selectedBatch = batches.find((b) => b.id === batchId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const parsedQty = Number(quantity);
    if (!batchId) {
      setFeedback({ kind: 'error', text: 'Select a target batch.' });
      return;
    }
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      setFeedback({ kind: 'error', text: 'Quantity must be a positive whole number.' });
      return;
    }
    if (movementType === 'adjustment' && !reason.trim()) {
      setFeedback({
        kind: 'error',
        text: 'Validation error: A reason is required for manual stock adjustments (FR-STOCK-04).',
      });
      return;
    }

    setSubmitting(true);
    try {
      const result = await recordStockMovement({
        batchId,
        movementType,
        quantity: parsedQty,
        direction: movementType === 'adjustment' ? direction : undefined,
        reason: reason.trim() || undefined,
        idempotencyKey,
        expectedVersion: selectedBatch?.version,
      });
      await refreshWorkspace();
      setReason('');
      setIdempotencyKey(makeKey());
      setFeedback({
        kind: 'success',
        text: result.deduplicated
          ? 'Duplicate submission prevented — existing stock movement was already recorded.'
          : 'Movement recorded, batch on-hand updated, and added to audit history.',
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        await refreshWorkspace();
      }
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to submit stock movement.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <LayoutShell
      title="Stock Movements"
      subtitle="Traceable receipts, FEFO issues, and reason-required adjustments (non-negative enforced)"
    >
      {/* Record Stock Movement Form (FR-STOCK-01 to 06) */}
      {!isAuditor ? (
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div>
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Record Stock Movement
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Recalled, quarantined, and expired batches are blocked from normal issue. Requests are idempotent and version-checked.
              </p>
            </div>
            {currentUser.role === 'Staff' && (
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant bg-light-surface-container dark:bg-dark-surface-container-high px-2.5 py-1 rounded-xs">
                Staff role: Receipt &amp; Issue permitted (Adjustments require Manager/Admin)
              </span>
            )}
          </div>

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-gutter-md items-end"
          >
            <div className="flex flex-col gap-gutter-xs lg:col-span-2">
              <label htmlFor="mv-batch" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Target Batch *
              </label>
              <select
                id="mv-batch"
                value={batchId}
                onChange={(e) => {
                  setBatchId(e.target.value);
                  setIdempotencyKey(makeKey());
                  setFeedback(null);
                }}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              >
                {batches.map((b) => {
                  const tag = b.isRecalled
                    ? 'Recalled · Blocked'
                    : b.expiryStatus === 'expired'
                      ? 'Expired · Blocked'
                      : b.expiryStatus === 'incomplete_data'
                        ? 'Incomplete Expiry'
                        : `${b.quantity} ${b.unit}`;
                  return (
                    <option key={b.id} value={b.id}>
                      {b.batchNumber} — {b.productName} ({tag})
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="mv-type" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Movement Type *
              </label>
              <select
                id="mv-type"
                value={movementType}
                onChange={(e) => {
                  setMovementType(e.target.value as 'issue' | 'receipt' | 'adjustment');
                  setIdempotencyKey(makeKey());
                }}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              >
                <option value="issue">Issue / Consumption (-)</option>
                <option value="receipt">Receipt (+)</option>
                {canAdjust && <option value="adjustment">Manual Adjustment</option>}
              </select>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="mv-qty" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Quantity *
              </label>
              <input
                id="mv-qty"
                type="number"
                min={1}
                step={1}
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                  setIdempotencyKey(makeKey());
                }}
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md tabular-nums text-light-on-surface dark:text-dark-on-surface"
              />
            </div>

            <div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full px-4 py-2 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60 transition-colors duration-state-change"
              >
                {submitting ? 'Submitting...' : 'Submit movement'}
              </button>
            </div>

            {movementType === 'adjustment' && canAdjust && (
              <div className="flex flex-col gap-gutter-xs">
                <label htmlFor="mv-dir" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                  Adjustment Direction *
                </label>
                <select
                  id="mv-dir"
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as 'increase' | 'decrease')}
                  className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
                >
                  <option value="decrease">Decrease (-)</option>
                  <option value="increase">Increase (+)</option>
                </select>
              </div>
            )}

            <div
              className={`flex flex-col gap-gutter-xs ${
                movementType === 'adjustment' && canAdjust
                  ? 'sm:col-span-1 lg:col-span-4'
                  : 'sm:col-span-2 lg:col-span-5'
              }`}
            >
              <label htmlFor="mv-reason" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Reason / Reference {movementType === 'adjustment' ? '* (Required for adjustments)' : '(Optional)'}
              </label>
              <input
                id="mv-reason"
                type="text"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setIdempotencyKey(makeKey());
                }}
                placeholder="e.g., Counter shelf replenishment or physical count reconciliation"
                required={movementType === 'adjustment'}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
            </div>
          </form>

          {selectedBatch && (
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              Selected lot: <span className="font-mono">{selectedBatch.batchNumber}</span> · On-hand:{' '}
              {selectedBatch.quantity} {selectedBatch.unit} · {selectedBatch.eligibilityReason}
            </p>
          )}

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
          Read-only ledger: Auditor accounts may inspect movement history without recording stock changes.
        </section>
      )}

      {/* Ledger Filter Bar */}
      <section className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div
          role="tablist"
          aria-label="Movement type filter"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant"
        >
          {(
            [
              { key: 'all', label: 'All' },
              { key: 'receipt', label: 'Receipt' },
              { key: 'issue', label: 'FEFO Issue' },
              { key: 'adjustment', label: 'Adjustment' },
              { key: 'wastage', label: 'Wastage' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={typeFilter === t.key}
              onClick={() => setTypeFilter(t.key)}
              className={`px-3 py-1.5 rounded-xs font-label text-label-md transition-colors duration-state-change ${
                typeFilter === t.key
                  ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <span
            className="material-symbols-outlined text-[18px] text-light-outline dark:text-dark-outline absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          >
            search
          </span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter ledger..."
            aria-label="Filter stock movement ledger"
            className="w-full pl-9 pr-3 py-1.5 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-body-md"
          />
        </div>
      </section>

      {/* Full Movement Ledger */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded overflow-x-auto">
        {filteredMovements.length > 0 ? (
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
              <tr>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Timestamp (IST)
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Type
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Product &amp; Batch
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right whitespace-nowrap">
                  Delta
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right whitespace-nowrap">
                  Resulting Qty
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Actor &amp; Reason
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
              {filteredMovements.map((mv) => {
                const badgeClass =
                  mv.movementType === 'receipt'
                    ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
                    : mv.movementType === 'wastage'
                      ? 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container'
                      : mv.movementType === 'adjustment'
                        ? 'bg-warning-container text-on-warning-container'
                        : 'bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface-variant dark:text-dark-on-surface-variant';
                return (
                  <tr key={mv.id} className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high">
                    <td className="px-4 py-3 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums whitespace-nowrap">
                      {formatTimestampIst(mv.createdAt)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`inline-flex px-2 py-0.5 rounded-xs font-label text-label-sm ${badgeClass}`}>
                        {getMovementTypeLabel(mv.movementType)}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-body text-body-md whitespace-nowrap">
                      {mv.productName} ·{' '}
                      <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {mv.batchNumber}
                      </span>
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono text-mono-md tabular-nums whitespace-nowrap ${
                        mv.quantityDelta > 0
                          ? 'text-light-secondary dark:text-dark-secondary'
                          : mv.movementType === 'wastage'
                            ? 'text-light-error dark:text-dark-error'
                            : 'text-light-on-surface dark:text-dark-on-surface'
                      }`}
                    >
                      {mv.quantityDelta > 0 ? `+${mv.quantityDelta}` : mv.quantityDelta}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums whitespace-nowrap">
                      {mv.resultingQuantity}
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {mv.actorName} ({mv.actorRole}) · {mv.reason}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="p-8 text-center">
            <p className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
              No stock movements match your filter
            </p>
          </div>
        )}
      </section>
    </LayoutShell>
  );
}
