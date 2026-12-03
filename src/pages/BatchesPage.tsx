import React, { useEffect, useMemo, useState } from 'react';
import { LayoutShell } from '../components/LayoutShell';
import { BatchStatusBadge } from '../components/StatusBadge';
import { useBatchSafe } from '../context/BatchSafeContext';
import { ApiError, correctBatch, receiveBatch } from '../lib/api';
import { formatDate } from '../lib/format';
import type { EnrichedBatch } from '../types/batchsafe';

export function BatchesPage() {
  const { bootstrap, prefill, clearPrefill, navigate, refreshWorkspace } = useBatchSafe();

  const [productId, setProductId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [batchNumber, setBatchNumber] = useState('');
  const [quantity, setQuantity] = useState('');
  const [expiryDate, setExpiryDate] = useState('2026-12-28');
  const [mfgDate, setMfgDate] = useState('');
  const [receivedDate, setReceivedDate] = useState('');
  const [unitCost, setUnitCost] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Correction modal/panel state (FR-BATCH-06)
  const [correctingBatch, setCorrectingBatch] = useState<EnrichedBatch | null>(null);
  const [correctExpiry, setCorrectExpiry] = useState('');
  const [correctMfg, setCorrectMfg] = useState('');
  const [correctReason, setCorrectReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!bootstrap) return;
    const activeProducts = bootstrap.products.filter((p) => p.status === 'active');
    if (!productId && activeProducts.length > 0) {
      setProductId(prefill.batchFilterProductId ?? activeProducts[0].id);
    }
    if (!receivedDate) {
      setReceivedDate(bootstrap.summary.businessDate);
    }
  }, [bootstrap, productId, receivedDate, prefill.batchFilterProductId]);

  const batches = bootstrap?.batches ?? [];

  const filteredBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return batches.filter((b) => {
      if (prefill.batchFilterProductId && b.productId !== prefill.batchFilterProductId) return false;
      if (prefill.batchFilterSupplierId && b.supplierId !== prefill.batchFilterSupplierId) return false;
      if (statusFilter === 'eligible' && !b.eligibleForFefo) return false;
      if (statusFilter === 'recalled' && !b.isRecalled) return false;
      if (statusFilter === 'expired' && b.expiryStatus !== 'expired') return false;
      if (statusFilter === 'depleted' && b.quantity > 0) return false;
      if (!q) return true;
      return (
        b.batchNumber.toLowerCase().includes(q) ||
        b.productName.toLowerCase().includes(q) ||
        b.supplierName.toLowerCase().includes(q)
      );
    });
  }, [batches, prefill, statusFilter, search]);

  if (!bootstrap) return null;

  const { products, suppliers, currentUser } = bootstrap;
  const canReceive = currentUser.role !== 'Auditor';
  const canCorrect = currentUser.role === 'Admin' || currentUser.role === 'Manager';
  const activeProducts = products.filter((p) => p.status === 'active');

  const filterProduct = prefill.batchFilterProductId
    ? products.find((p) => p.id === prefill.batchFilterProductId)
    : null;
  const filterSupplier = prefill.batchFilterSupplierId
    ? suppliers.find((s) => s.id === prefill.batchFilterSupplierId)
    : null;

  const handleReceive = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const parsedQty = Number(quantity);
    if (!productId || !batchNumber.trim()) {
      setFeedback({ kind: 'error', text: 'Product and Batch / Lot # are required.' });
      return;
    }
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      setFeedback({ kind: 'error', text: 'Received quantity must be a positive whole number.' });
      return;
    }
    setSubmitting(true);
    try {
      await receiveBatch({
        productId,
        supplierId: supplierId || undefined,
        batchNumber: batchNumber.trim().toUpperCase(),
        quantity: parsedQty,
        receivedDate: receivedDate || undefined,
        mfgDate: mfgDate || undefined,
        expiryDate,
        unitCost: unitCost.trim() !== '' ? Number(unitCost) : '',
      });
      await refreshWorkspace();
      setBatchNumber('');
      setQuantity('');
      setMfgDate('');
      setUnitCost('');
      setFeedback({
        kind: 'success',
        text: 'Batch received, initial receipt movement recorded, and audit trail updated.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to register batch receipt.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const openCorrection = (batch: EnrichedBatch) => {
    setCorrectingBatch(batch);
    setCorrectExpiry(batch.expiryDate ?? '');
    setCorrectMfg(batch.mfgDate ?? '');
    setCorrectReason('');
    setFeedback(null);
  };

  const handleCorrectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctingBatch) return;
    if (!correctReason.trim()) {
      setFeedback({ kind: 'error', text: 'A correction reason is required to audit batch edits.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await correctBatch(correctingBatch.id, {
        expiryDate: correctExpiry || undefined,
        mfgDate: correctMfg,
        reason: correctReason.trim(),
      });
      await refreshWorkspace();
      setCorrectingBatch(null);
      setFeedback({
        kind: 'success',
        text: `Batch ${correctingBatch.batchNumber} dates corrected and audit-logged.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to correct batch.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <LayoutShell
      title="Batches & Lot Registry"
      subtitle="Independent batch tracking with dates, supplier provenance, and audit-logged corrections"
    >
      {/* Receive New Batch Card (FR-BATCH-01, FR-BATCH-02) */}
      {canReceive ? (
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div>
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Register Received Batch
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Creates a distinct batch record and initial receipt movement. Manufacturing date and unit cost are optional.
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => void handleReceive(e)}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-gutter-md items-end"
          >
            <div className="flex flex-col gap-gutter-xs lg:col-span-2">
              <label htmlFor="rx-prod" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Product *
              </label>
              <select
                id="rx-prod"
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              >
                {activeProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.unit})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="rx-lot" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Batch / Lot # *
              </label>
              <input
                id="rx-lot"
                type="text"
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                placeholder="e.g., MD-2612-B4"
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md font-mono text-light-on-surface dark:text-dark-on-surface"
              />
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="rx-qty" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Received Qty *
              </label>
              <input
                id="rx-qty"
                type="number"
                min={1}
                step={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="24"
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md tabular-nums text-light-on-surface dark:text-dark-on-surface"
              />
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="rx-exp" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Expiry Date *
              </label>
              <input
                id="rx-exp"
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
            </div>

            <div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full px-4 py-2 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60 transition-colors duration-state-change"
              >
                {submitting ? 'Saving...' : 'Save receipt'}
              </button>
            </div>

            {/* Optional metadata row */}
            <div className="flex flex-col gap-gutter-xs lg:col-span-2">
              <label htmlFor="rx-sup" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Supplier (optional)
              </label>
              <select
                id="rx-sup"
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              >
                <option value="">Unavailable / unspecified</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="rx-mfg" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Mfg Date (optional)
              </label>
              <input
                id="rx-mfg"
                type="date"
                value={mfgDate}
                onChange={(e) => setMfgDate(e.target.value)}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="rx-rec" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Received Date
              </label>
              <input
                id="rx-rec"
                type="date"
                value={receivedDate}
                onChange={(e) => setReceivedDate(e.target.value)}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
            </div>

            <div className="flex flex-col gap-gutter-xs lg:col-span-2">
              <label htmlFor="rx-cost" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Unit Cost in ₹ (optional)
              </label>
              <input
                id="rx-cost"
                type="number"
                min={0}
                step="0.01"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                placeholder="Leave blank if cost unavailable"
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md tabular-nums text-light-on-surface dark:text-dark-on-surface"
              />
            </div>
          </form>
        </section>
      ) : (
        <section className="p-4 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Read-only view: Auditor accounts can inspect batch provenance and status history without receiving or modifying stock.
        </section>
      )}

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-sm border font-body text-body-sm ${
            feedback.kind === 'error'
              ? 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container border-light-error/40'
              : 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container border-light-secondary/40'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Audit-logged Batch Correction Form (FR-BATCH-06) */}
      {correctingBatch && canCorrect && (
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-primary rounded p-5 flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Correct Batch Dates · <span className="font-mono">{correctingBatch.batchNumber}</span>
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Previous values are preserved in audit history (FR-BATCH-06).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCorrectingBatch(null)}
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface"
            >
              Cancel
            </button>
          </div>
          <form onSubmit={(e) => void handleCorrectSubmit(e)} className="grid grid-cols-1 sm:grid-cols-4 gap-gutter-md items-end">
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="cor-exp" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Expiry Date
              </label>
              <input
                id="cor-exp"
                type="date"
                value={correctExpiry}
                onChange={(e) => setCorrectExpiry(e.target.value)}
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="cor-mfg" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Mfg Date (optional)
              </label>
              <input
                id="cor-mfg"
                type="date"
                value={correctMfg}
                onChange={(e) => setCorrectMfg(e.target.value)}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs sm:col-span-2">
              <label htmlFor="cor-reason" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Audit Reason *
              </label>
              <input
                id="cor-reason"
                type="text"
                value={correctReason}
                onChange={(e) => setCorrectReason(e.target.value)}
                placeholder="e.g., Supplier label re-verified upon inspection"
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="sm:col-span-4 flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:bg-light-primary-container"
              >
                Save correction &amp; audit
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Filter Bar */}
      <section className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex flex-wrap items-center gap-gutter-sm">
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
              placeholder="Search lot #, product, supplier..."
              aria-label="Search batches"
              className="w-full pl-9 pr-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-body-md text-light-on-surface dark:text-dark-on-surface"
            />
          </div>

          <select
            aria-label="Filter by batch status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-body-md text-light-on-surface dark:text-dark-on-surface"
          >
            <option value="all">All statuses</option>
            <option value="eligible">FEFO Eligible</option>
            <option value="recalled">Recalled / Quarantined</option>
            <option value="expired">Expired</option>
            <option value="depleted">Depleted (0 stock)</option>
          </select>

          {(filterProduct || filterSupplier) && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-sm bg-light-surface-container dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm">
              <span>
                Filtered by: {filterProduct?.name ?? filterSupplier?.name}
              </span>
              <button
                type="button"
                onClick={clearPrefill}
                className="text-light-primary dark:text-dark-primary hover:underline"
              >
                Clear
              </button>
            </div>
          )}
        </div>
        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
          Showing {filteredBatches.length} batch{filteredBatches.length === 1 ? '' : 'es'}
        </span>
      </section>

      {/* Batches Table */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded overflow-x-auto">
        {filteredBatches.length > 0 ? (
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
              <tr>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Batch / Lot
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Product &amp; Supplier
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Mfg / Received
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Expiry Date
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right whitespace-nowrap">
                  On-Hand
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Status
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right whitespace-nowrap">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
              {filteredBatches.map((batch) => (
                <tr
                  key={batch.id}
                  className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
                >
                  <td className="px-4 py-3.5 font-mono text-mono-sm text-light-on-surface dark:text-dark-on-surface whitespace-nowrap">
                    {batch.batchNumber}
                  </td>
                  <td className="px-4 py-3.5">
                    <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                      {batch.productName}
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {batch.supplierName}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums whitespace-nowrap">
                    <p>Mfg: {batch.mfgDate ? formatDate(batch.mfgDate) : '— (Absent)'}</p>
                    <p>Rec: {formatDate(batch.receivedDate)}</p>
                  </td>
                  <td
                    className={`px-4 py-3.5 font-body text-body-md tabular-nums whitespace-nowrap ${
                      batch.expiryStatus === 'expired' || batch.expiryStatus === 'incomplete_data'
                        ? 'text-light-error dark:text-dark-error'
                        : batch.expiryStatus === 'expiring_soon' || batch.expiryStatus === 'expires_today'
                          ? 'text-warning'
                          : 'text-light-on-surface dark:text-dark-on-surface'
                    }`}
                  >
                    {batch.expiryDate ? formatDate(batch.expiryDate) : '— (Missing)'}
                  </td>
                  <td className="px-4 py-3.5 text-right font-body text-body-md tabular-nums whitespace-nowrap">
                    {batch.quantity} {batch.unit}
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    <BatchStatusBadge batch={batch} />
                  </td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      {batch.isRecalled ? (
                        <button
                          type="button"
                          onClick={() => navigate('/recalls')}
                          className="px-3 py-1.5 rounded-sm bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container font-label text-label-sm hover:opacity-90"
                        >
                          Inspect recall
                        </button>
                      ) : batch.expiryStatus === 'expired' && canReceive ? (
                        <button
                          type="button"
                          onClick={() => navigate('/wastage', { batchIdForWastage: batch.id })}
                          className="px-3 py-1.5 rounded-sm bg-light-error text-light-on-error font-label text-label-sm hover:opacity-90"
                        >
                          Record wastage
                        </button>
                      ) : canReceive ? (
                        <button
                          type="button"
                          onClick={() => navigate('/stock-movements', { batchIdForMovement: batch.id })}
                          className="px-3 py-1.5 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm hover:bg-light-surface-container"
                        >
                          Move stock
                        </button>
                      ) : null}

                      {canCorrect && (
                        <button
                          type="button"
                          onClick={() => openCorrection(batch)}
                          className="px-2.5 py-1.5 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm hover:bg-light-surface-container"
                        >
                          Correct date
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="p-8 text-center">
            <p className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
              No batches match the active filters
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
              Clear your search or register a new batch receipt above.
            </p>
          </div>
        )}
      </section>
    </LayoutShell>
  );
}
