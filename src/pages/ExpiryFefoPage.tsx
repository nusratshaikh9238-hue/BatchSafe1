import { useEffect, useMemo, useState } from 'react';
import { LayoutShell } from '../components/LayoutShell';
import { BatchStatusBadge } from '../components/StatusBadge';
import { useBatchSafe } from '../context/BatchSafeContext';
import { formatDate, formatRelativeDays } from '../lib/format';

export function ExpiryFefoPage() {
  const { bootstrap, prefill, navigate } = useBatchSafe();
  const [selectedProductId, setSelectedProductId] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [sortAsc, setSortAsc] = useState(true);

  useEffect(() => {
    if (!bootstrap) return;
    if (prefill.fefoProductId) {
      setSelectedProductId(prefill.fefoProductId);
      return;
    }
    if (!selectedProductId && bootstrap.products.length > 0) {
      // Prefer a product with both eligible and blocked/multiple batches for clarity
      const cetirizine = bootstrap.products.find((p) => p.name.toLowerCase().includes('cetirizine'));
      setSelectedProductId(cetirizine?.id ?? bootstrap.products[0].id);
    }
  }, [bootstrap, prefill.fefoProductId, selectedProductId]);

  const products = bootstrap?.products ?? [];
  const batches = bootstrap?.batches ?? [];

  const productBatchCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of batches) {
      map.set(b.productId, (map.get(b.productId) ?? 0) + 1);
    }
    return map;
  }, [batches]);

  const productBatches = useMemo(
    () => batches.filter((b) => b.productId === selectedProductId),
    [batches, selectedProductId],
  );

  const eligibleBatches = useMemo(
    () =>
      productBatches
        .filter((b) => b.eligibleForFefo)
        .sort((a, b) => (a.fefoRank ?? 999) - (b.fefoRank ?? 999)),
    [productBatches],
  );

  const excludedBatches = useMemo(
    () => productBatches.filter((b) => !b.eligibleForFefo),
    [productBatches],
  );

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category))),
    [products],
  );

  const expiryList = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = batches.filter((b) => {
      if (statusFilter === 'expiring_soon' && b.expiryStatus !== 'expiring_soon') return false;
      if (statusFilter === 'expires_today' && b.expiryStatus !== 'expires_today') return false;
      if (statusFilter === 'expired' && b.expiryStatus !== 'expired') return false;
      if (statusFilter === 'recalled' && !b.isRecalled) return false;
      if (statusFilter === 'safe' && b.expiryStatus !== 'safe') return false;
      if (statusFilter === 'incomplete_data' && b.expiryStatus !== 'incomplete_data') return false;
      if (categoryFilter !== 'all' && b.productCategory !== categoryFilter) return false;
      if (!q) return true;
      return (
        b.productName.toLowerCase().includes(q) ||
        b.batchNumber.toLowerCase().includes(q) ||
        b.supplierName.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      const da = a.expiryDate ?? '9999-12-31';
      const db = b.expiryDate ?? '9999-12-31';
      return sortAsc ? da.localeCompare(db) : db.localeCompare(da);
    });
  }, [batches, statusFilter, categoryFilter, search, sortAsc]);

  if (!bootstrap) return null;

  const { currentUser } = bootstrap;
  const isAuditor = currentUser.role === 'Auditor';

  return (
    <LayoutShell
      title="Expiry & FEFO Engine"
      subtitle="Explainable First-Expiry-First-Out ordering · Expired, recalled, and incomplete-date lots excluded"
    >
      {/* Product FEFO Selector */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-wrap items-center justify-between gap-gutter-md">
        <div>
          <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            FEFO Recommendation Inspector
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Select a product to inspect eligible batches in ascending expiry order and see why blocked lots are excluded. Recommendations never auto-issue stock.
          </p>
        </div>
        <select
          aria-label="Select product for FEFO check"
          value={selectedProductId}
          onChange={(e) => setSelectedProductId(e.target.value)}
          className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md font-label text-light-on-surface dark:text-dark-on-surface"
        >
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({productBatchCounts.get(p.id) ?? 0} batches)
            </option>
          ))}
        </select>
      </section>

      {/* Explainable FEFO Comparison */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-lg">
        {/* Eligible Batches */}
        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              Eligible Batches (Pick Order)
            </h3>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xs bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm">
              FEFO Ordered
            </span>
          </div>

          {eligibleBatches.length > 0 ? (
            eligibleBatches.map((batch) => (
              <div
                key={batch.id}
                className="p-4 rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-gutter-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface">
                    #{batch.fefoRank} · {batch.batchNumber}
                  </span>
                  <span className="font-body text-body-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                    {batch.quantity} {batch.unit}
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                  Expiry: {formatDate(batch.expiryDate)} ({formatRelativeDays(batch.expiryStatus, batch.daysRemaining)}) · Received:{' '}
                  {formatDate(batch.receivedDate)}
                </p>
                <p className="font-body text-body-sm text-light-secondary dark:text-dark-secondary mt-1">
                  {batch.eligibilityReason}
                </p>
                {!isAuditor && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => navigate('/stock-movements', { batchIdForMovement: batch.id })}
                      className="inline-flex items-center px-3 py-1.5 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:bg-light-primary-container"
                    >
                      Proceed to issue stock
                    </button>
                  </div>
                )}
              </div>
            ))
          ) : (
            <div className="p-4 rounded bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant">
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                No FEFO-eligible batches currently available for this product.
              </p>
            </div>
          )}
        </div>

        {/* Excluded Batches */}
        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
              Excluded Batches
            </h3>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xs bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container font-label text-label-sm">
              Blocked / Zero-Stock
            </span>
          </div>

          {excludedBatches.length > 0 ? (
            excludedBatches.map((batch) => (
              <div
                key={batch.id}
                className="p-4 rounded bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-gutter-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-mono-md text-light-on-surface dark:text-dark-on-surface">
                    {batch.batchNumber}
                  </span>
                  <span className="font-body text-body-md text-light-error dark:text-dark-error tabular-nums">
                    {batch.quantity} {batch.unit}
                  </span>
                </div>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                  Expiry: {batch.expiryDate ? formatDate(batch.expiryDate) : 'Missing / Invalid'}
                </p>
                <p className="font-body text-body-sm text-light-error dark:text-dark-error mt-1">
                  {batch.eligibilityReason}
                </p>
                <div className="pt-2">
                  {batch.isRecalled ? (
                    <button
                      type="button"
                      onClick={() => navigate('/recalls')}
                      className="inline-flex items-center px-3 py-1.5 rounded-sm bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container font-label text-label-sm hover:opacity-90"
                    >
                      Inspect recall
                    </button>
                  ) : batch.expiryStatus === 'expired' && !isAuditor && batch.quantity > 0 ? (
                    <button
                      type="button"
                      onClick={() => navigate('/wastage', { batchIdForWastage: batch.id })}
                      className="inline-flex items-center px-3 py-1.5 rounded-sm bg-light-error text-light-on-error font-label text-label-sm hover:opacity-90"
                    >
                      Record wastage
                    </button>
                  ) : batch.expiryStatus === 'incomplete_data' ? (
                    <button
                      type="button"
                      onClick={() => navigate('/batches', { batchFilterProductId: batch.productId })}
                      className="inline-flex items-center px-3 py-1.5 rounded-sm bg-warning-container text-on-warning-container font-label text-label-sm"
                    >
                      Correct expiry date
                    </button>
                  ) : null}
                </div>
              </div>
            ))
          ) : (
            <div className="p-4 rounded bg-light-surface dark:bg-dark-surface border border-light-outline-variant dark:border-dark-outline-variant">
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                No excluded batches for this product.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Expiry-Focused Workspace Batch List (FR-EXP-04) */}
      <section className="flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-gutter-md">
          <div>
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Workspace Expiry Monitor
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Filter all workspace batches by expiry status, category, or lot identifier.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSortAsc((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container font-label text-label-sm"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              swap_vert
            </span>
            <span>Expiry: {sortAsc ? 'Earliest first' : 'Latest first'}</span>
          </button>
        </div>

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
              placeholder="Search batch or product..."
              aria-label="Search expiry list"
              className="w-full pl-9 pr-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-body-md"
            />
          </div>

          <select
            aria-label="Filter by expiry status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-body-md"
          >
            <option value="all">All statuses</option>
            <option value="expires_today">Expires Today</option>
            <option value="expiring_soon">Expiring Soon</option>
            <option value="expired">Expired</option>
            <option value="recalled">Recalled / Quarantined</option>
            <option value="safe">Safe (&gt; alert window)</option>
            <option value="incomplete_data">Incomplete Date</option>
          </select>

          <select
            aria-label="Filter by product category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-body-md"
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded overflow-x-auto">
          {expiryList.length > 0 ? (
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
                <tr>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Product &amp; Lot
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Category
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Expiry Date
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right">
                    On-Hand
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Status &amp; Explanation
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                {expiryList.map((b) => (
                  <tr key={b.id} className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high">
                    <td className="px-4 py-3">
                      <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                        {b.productName}
                      </p>
                      <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {b.batchNumber}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                      {b.productCategory}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                      <p className="font-body text-body-md">{formatDate(b.expiryDate)}</p>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {formatRelativeDays(b.expiryStatus, b.daysRemaining)}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right font-body text-body-md tabular-nums whitespace-nowrap">
                      {b.quantity} {b.unit}
                    </td>
                    <td className="px-4 py-3">
                      <BatchStatusBadge batch={b} />
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                        {b.eligibilityReason}
                      </p>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-8 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              No batches match the selected expiry filters.
            </div>
          )}
        </div>
      </section>
    </LayoutShell>
  );
}
