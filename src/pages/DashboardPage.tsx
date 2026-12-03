import { useMemo, useState } from 'react';
import { LayoutShell } from '../components/LayoutShell';
import { BatchStatusBadge } from '../components/StatusBadge';
import { useBatchSafe } from '../context/BatchSafeContext';
import {
  formatCurrencyInr,
  formatDate,
  formatRelativeDays,
  formatTimestampIst,
  getMovementTypeLabel,
} from '../lib/format';
import type { EnrichedBatch } from '../types/batchsafe';

type QueueFilter = 'all' | 'eligible' | 'expiring' | 'blocked';

export function DashboardPage() {
  const { bootstrap, navigate } = useBatchSafe();
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const batches = bootstrap?.batches ?? [];
  const recalls = bootstrap?.recalls ?? [];
  const notifications = bootstrap?.notifications ?? [];
  const movements = bootstrap?.movements ?? [];

  // Operational queue focuses on batches with on-hand stock or active blocks
  const queuePool = useMemo(() => {
    const activeStock = batches.filter((b) => b.quantity > 0 || b.isRecalled);
    return [...activeStock].sort((a, b) => {
      // Blocked or urgent items surface cleanly; eligible sorted by expiry date
      if (!a.expiryDate && !b.expiryDate) return 0;
      if (!a.expiryDate) return -1;
      if (!b.expiryDate) return 1;
      return a.expiryDate.localeCompare(b.expiryDate);
    });
  }, [batches]);

  const counts = useMemo(() => {
    return {
      all: queuePool.length,
      eligible: queuePool.filter((b) => b.eligibleForFefo).length,
      expiring: queuePool.filter(
        (b) => b.expiryStatus === 'expiring_soon' || b.expiryStatus === 'expires_today',
      ).length,
      blocked: queuePool.filter(
        (b) =>
          b.isRecalled ||
          b.expiryStatus === 'expired' ||
          b.expiryStatus === 'incomplete_data',
      ).length,
    };
  }, [queuePool]);

  const filteredQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return queuePool
      .filter((b) => {
        if (filter === 'eligible' && !b.eligibleForFefo) return false;
        if (
          filter === 'expiring' &&
          b.expiryStatus !== 'expiring_soon' &&
          b.expiryStatus !== 'expires_today'
        ) {
          return false;
        }
        if (
          filter === 'blocked' &&
          !b.isRecalled &&
          b.expiryStatus !== 'expired' &&
          b.expiryStatus !== 'incomplete_data'
        ) {
          return false;
        }
        if (!q) return true;
        return (
          b.productName.toLowerCase().includes(q) ||
          b.batchNumber.toLowerCase().includes(q) ||
          b.supplierName.toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [queuePool, filter, searchQuery]);

  const activeRecalls = useMemo(
    () => recalls.filter((r) => r.status === 'Active'),
    [recalls],
  );

  const systemExpiryAlerts = useMemo(
    () => notifications.filter((n) => n.sourceType === 'system_generated').slice(0, 4),
    [notifications],
  );

  const recentMovements = useMemo(() => movements.slice(0, 5), [movements]);

  if (!bootstrap) return null;

  const { workspace, currentUser, summary } = bootstrap;
  const isAuditor = currentUser.role === 'Auditor';

  const renderBatchAction = (batch: EnrichedBatch) => {
    if (isAuditor) {
      return (
        <button
          type="button"
          onClick={() => navigate('/expiry-fefo', { fefoProductId: batch.productId })}
          className="px-2.5 py-1 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm hover:bg-light-surface-container transition-colors duration-state-change whitespace-nowrap"
        >
          Inspect
        </button>
      );
    }

    if (batch.isRecalled) {
      return (
        <button
          type="button"
          onClick={() => navigate('/recalls')}
          className="px-2.5 py-1 rounded-sm bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container font-label text-label-sm hover:opacity-90 transition-opacity duration-state-change whitespace-nowrap"
        >
          Resolve recall
        </button>
      );
    }

    if (batch.expiryStatus === 'expired') {
      return (
        <button
          type="button"
          onClick={() => navigate('/wastage', { batchIdForWastage: batch.id })}
          className="px-2.5 py-1 rounded-sm bg-light-error text-light-on-error font-label text-label-sm hover:opacity-90 transition-opacity duration-state-change whitespace-nowrap"
        >
          Record wastage
        </button>
      );
    }

    if (batch.expiryStatus === 'incomplete_data') {
      return (
        <button
          type="button"
          onClick={() => navigate('/batches', { batchFilterProductId: batch.productId })}
          className="px-2.5 py-1 rounded-sm bg-warning-container text-on-warning-container font-label text-label-sm hover:opacity-90 transition-opacity duration-state-change whitespace-nowrap"
        >
          Fix expiry date
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => navigate('/stock-movements', { batchIdForMovement: batch.id })}
        className="px-2.5 py-1 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm hover:bg-light-surface-container transition-colors duration-state-change whitespace-nowrap"
      >
        Issue stock
      </button>
    );
  };

  return (
    <LayoutShell
      title="Operational Dashboard"
      subtitle={`Business date: ${formatDate(summary.businessDate)} (IST) · Expiry alert window: ${workspace.expiryAlertWindowDays} days`}
    >
      {/* 5-Metric KPI Strip (FR-REPORT-01) */}
      <section
        aria-label="Workspace inventory summary"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-gutter-md items-stretch"
      >
        <article className="h-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col justify-between gap-gutter-sm">
          <header className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
              Active Batches
            </span>
            <span className="material-symbols-outlined text-[20px] text-light-primary dark:text-dark-primary shrink-0" aria-hidden="true">
              inventory
            </span>
          </header>
          <div>
            <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
              {summary.activeBatchesCount}
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-balance">
              {summary.activeProductsCount} products · {summary.activeSuppliersCount} suppliers
            </p>
          </div>
        </article>

        <article className="h-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col justify-between gap-gutter-sm">
          <header className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
              Expiring (&le;{workspace.expiryAlertWindowDays}d)
            </span>
            <span className="material-symbols-outlined text-[20px] text-warning shrink-0" aria-hidden="true">
              schedule
            </span>
          </header>
          <div>
            <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
              {summary.expiringCount}
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-balance">
              {summary.expiringSoon7dCount} batch{summary.expiringSoon7dCount === 1 ? '' : 'es'} due within 7 days
            </p>
          </div>
        </article>

        <article className="h-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col justify-between gap-gutter-sm">
          <header className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
              Expired Stock
            </span>
            <span className="material-symbols-outlined text-[20px] text-light-error dark:text-dark-error shrink-0" aria-hidden="true">
              event_busy
            </span>
          </header>
          <div>
            <p className="font-headline text-headline-lg text-light-error dark:text-dark-error tabular-nums">
              {summary.expiredBatchesCount}
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-balance">
              {summary.expiredUnitsCount} units blocked from FEFO
            </p>
          </div>
        </article>

        <article className="h-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col justify-between gap-gutter-sm">
          <header className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
              Recalled Stock
            </span>
            <span className="material-symbols-outlined text-[20px] text-light-error dark:text-dark-error shrink-0" aria-hidden="true">
              gpp_bad
            </span>
          </header>
          <div>
            <p className="font-headline text-headline-lg text-light-error dark:text-dark-error tabular-nums">
              {summary.recalledBatchesCount}
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-balance">
              {summary.recalledUnitsCount} units quarantined
            </p>
          </div>
        </article>

        <article className="h-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col justify-between gap-gutter-sm">
          <header className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
              Wastage (30d)
            </span>
            <span className="material-symbols-outlined text-[20px] text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" aria-hidden="true">
              delete_sweep
            </span>
          </header>
          <div>
            <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums">
              {summary.wastage30dUnits} units
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums text-balance">
              {summary.wastage30dEstimatedLoss > 0
                ? `Est. ${formatCurrencyInr(summary.wastage30dEstimatedLoss)}${summary.wastageCostPartial ? ' (cost partial)' : ''}`
                : 'Cost unavailable'}
            </p>
          </div>
        </article>
      </section>

      {/* Primary 2-Column Operational Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start">
        {/* Left 2/3: Priority Expiry & Explainable FEFO Queue */}
        <section aria-labelledby="fefo-queue-heading" className="lg:col-span-8 flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div>
              <h2 id="fefo-queue-heading" className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Priority Expiry &amp; FEFO Queue
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Recommendations only — stock quantities change only when an authorized movement is submitted.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/expiry-fefo')}
              className="font-label text-label-md text-light-primary dark:text-dark-primary hover:underline flex items-center gap-1"
            >
              <span>Open full FEFO view</span>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          </div>

          <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded overflow-hidden">
            {/* Filter Tabs & Search Toolbar */}
            <div className="p-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
              <div
                role="tablist"
                aria-label="Batch queue filter"
                className="inline-flex flex-wrap items-center gap-1 p-1 rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant"
              >
                {(
                  [
                    { key: 'all', label: `All (${counts.all})` },
                    { key: 'eligible', label: `FEFO Eligible (${counts.eligible})` },
                    { key: 'expiring', label: `Expiring Soon (${counts.expiring})` },
                    { key: 'blocked', label: `Blocked (${counts.blocked})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={filter === tab.key}
                    onClick={() => setFilter(tab.key)}
                    className={`px-3 py-1.5 rounded-xs font-label text-label-md transition-colors duration-state-change ${
                      filter === tab.key
                        ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
                    }`}
                  >
                    {tab.label}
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
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter by product or batch..."
                  aria-label="Filter batches by product or batch number"
                  className="w-full pl-9 pr-3 py-1.5 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </div>
            </div>

            {filteredQueue.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                        Product &amp; Lot
                      </th>
                      <th scope="col" aria-sort="ascending" className="px-3 py-3 font-label text-label-md text-light-on-surface dark:text-dark-on-surface whitespace-nowrap">
                        Expiry
                      </th>
                      <th scope="col" className="px-3 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right whitespace-nowrap">
                        On-Hand
                      </th>
                      <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                        FEFO Status &amp; Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                    {filteredQueue.map((batch) => {
                      const isCriticalDate =
                        batch.expiryStatus === 'expired' || batch.expiryStatus === 'incomplete_data';
                      const isWarningDate =
                        batch.expiryStatus === 'expiring_soon' || batch.expiryStatus === 'expires_today';
                      return (
                        <tr
                          key={batch.id}
                          className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
                        >
                          <td className="px-4 py-3.5 align-top">
                            <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface text-balance">
                              {batch.productName}
                            </p>
                            <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                              {batch.batchNumber} · {batch.supplierName}
                            </p>
                          </td>
                          <td className="px-3 py-3.5 align-top whitespace-nowrap">
                            <p
                              className={`font-body text-body-md tabular-nums ${
                                isCriticalDate
                                  ? 'text-light-error dark:text-dark-error'
                                  : 'text-light-on-surface dark:text-dark-on-surface'
                              }`}
                            >
                              {formatDate(batch.expiryDate)}
                            </p>
                            <p
                              className={`font-body text-body-sm tabular-nums ${
                                isCriticalDate
                                  ? 'text-light-error dark:text-dark-error'
                                  : isWarningDate
                                    ? 'text-warning'
                                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                              }`}
                            >
                              {formatRelativeDays(batch.expiryStatus, batch.daysRemaining)}
                            </p>
                          </td>
                          <td className="px-3 py-3.5 align-top text-right whitespace-nowrap font-body text-body-md text-light-on-surface dark:text-dark-on-surface tabular-nums">
                            {batch.quantity} {batch.unit}
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                              <BatchStatusBadge batch={batch} />
                              {renderBatchAction(batch)}
                            </div>
                            <p
                              className={`font-body text-body-sm mt-1.5 ${
                                batch.isRecalled || batch.expiryStatus === 'expired'
                                  ? 'text-light-error dark:text-dark-error'
                                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                              }`}
                            >
                              {batch.eligibilityReason}
                            </p>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-8 text-center">
                <p className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  No matching batches found
                </p>
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                  Try clearing your search query or switching to All batches.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Right 1/3: Active Recalls & System Expiry Alerts */}
        <aside aria-label="Active recalls and expiry alerts" className="lg:col-span-4 flex flex-col gap-gutter-lg">
          {/* User-Entered Recall Notices (FR-RECALL-04) */}
          <section className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Active Recalls
              </h2>
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant bg-light-surface-container dark:bg-dark-surface-container-high px-2 py-0.5 rounded-xs whitespace-nowrap">
                User-Entered
              </span>
            </div>

            {activeRecalls.length > 0 ? (
              activeRecalls.slice(0, 3).map((rec) => {
                const linkedBatches = batches.filter((b) => rec.affectedBatchIds.includes(b.id));
                const firstBatch = linkedBatches[0];
                const totalUnits = linkedBatches.reduce((sum, b) => sum + b.quantity, 0);
                return (
                  <article
                    key={rec.id}
                    className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-4 flex flex-col gap-gutter-sm"
                  >
                    <header className="flex items-start justify-between gap-gutter-sm">
                      <div className="min-w-0">
                        <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface truncate">
                          {firstBatch ? firstBatch.productName : rec.reference}
                        </h3>
                        <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {firstBatch
                            ? `Lot #${firstBatch.batchNumber} · ${totalUnits} ${firstBatch.unit}`
                            : `${linkedBatches.length} batch(es)`}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container font-label text-label-sm shrink-0">
                        Quarantined
                      </span>
                    </header>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Ref: {rec.reference} · Logged by {rec.createdByName} on {formatDate(rec.noticeDate)}.
                    </p>
                    <footer className="flex items-center justify-between pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant">
                      <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {linkedBatches.length} batch{linkedBatches.length === 1 ? '' : 'es'} linked
                      </span>
                      <button
                        type="button"
                        onClick={() => navigate('/recalls')}
                        className="px-2.5 py-1 rounded-sm text-light-primary dark:text-dark-primary font-label text-label-md hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
                      >
                        Inspect recall
                      </button>
                    </footer>
                  </article>
                );
              })
            ) : (
              <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-4">
                <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  No active user-entered recalls in this workspace.
                </p>
              </div>
            )}
          </section>

          {/* System-Generated Expiry Alerts (FR-NOTIF-01/02) */}
          <section className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between gap-gutter-sm">
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Expiry Alerts
              </h2>
              <span className="font-label text-label-sm text-light-on-secondary-container dark:text-dark-on-secondary-container bg-light-secondary-container dark:bg-dark-secondary-container px-2 py-0.5 rounded-xs whitespace-nowrap">
                System-Generated
              </span>
            </div>

            <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
              {systemExpiryAlerts.length > 0 ? (
                systemExpiryAlerts.map((alert) => (
                  <div key={alert.id} className="p-3.5 flex items-start justify-between gap-gutter-sm">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`material-symbols-outlined text-[18px] mt-0.5 shrink-0 ${
                          alert.type === 'expired'
                            ? 'text-light-error dark:text-dark-error'
                            : 'text-warning'
                        }`}
                        aria-hidden="true"
                      >
                        {alert.type === 'expired' ? 'error' : 'schedule'}
                      </span>
                      <div className="min-w-0">
                        <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                          {alert.title}
                        </p>
                        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-balance">
                          {alert.detail}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          alert.type === 'expired' && !isAuditor ? '/wastage' : '/expiry-fefo',
                          alert.type === 'expired' && !isAuditor && alert.batchId
                            ? { batchIdForWastage: alert.batchId }
                            : undefined,
                        )
                      }
                      className="font-label text-label-sm text-light-primary dark:text-dark-primary hover:underline shrink-0"
                    >
                      Review
                    </button>
                  </div>
                ))
              ) : (
                <div className="p-4">
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    No active system expiry alerts within {workspace.expiryAlertWindowDays} days.
                  </p>
                </div>
              )}
            </div>
          </section>
        </aside>
      </div>

      {/* Bottom Section: Recent Traceable Stock Movements */}
      <section aria-labelledby="movements-heading" className="flex flex-col gap-gutter-sm">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div>
            <h2 id="movements-heading" className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Recent Stock Movements
            </h2>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Traceable receipts, FEFO issues, adjustments, and wastage entries.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/stock-movements')}
            className="font-label text-label-md text-light-primary dark:text-dark-primary hover:underline flex items-center gap-1"
          >
            <span>View full ledger</span>
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_forward
            </span>
          </button>
        </div>

        <div className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded overflow-x-auto">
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
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Actor &amp; Reason
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
              {recentMovements.length > 0 ? (
                recentMovements.map((mv) => {
                  const badgeClass =
                    mv.movementType === 'receipt'
                      ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
                      : mv.movementType === 'wastage'
                        ? 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container'
                        : mv.movementType === 'adjustment'
                          ? 'bg-warning-container text-on-warning-container'
                          : 'bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface-variant dark:text-dark-on-surface-variant';
                  return (
                    <tr
                      key={mv.id}
                      className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
                    >
                      <td className="px-4 py-3 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap tabular-nums">
                        {formatTimestampIst(mv.createdAt)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-xs font-label text-label-sm ${badgeClass}`}>
                          {getMovementTypeLabel(mv.movementType)}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-body text-body-md text-light-on-surface dark:text-dark-on-surface whitespace-nowrap">
                        {mv.productName} ·{' '}
                        <span className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {mv.batchNumber}
                        </span>
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono text-mono-md whitespace-nowrap tabular-nums ${
                          mv.quantityDelta > 0
                            ? 'text-light-secondary dark:text-dark-secondary'
                            : mv.movementType === 'wastage'
                              ? 'text-light-error dark:text-dark-error'
                              : 'text-light-on-surface dark:text-dark-on-surface'
                        }`}
                      >
                        {mv.quantityDelta > 0 ? `+${mv.quantityDelta}` : mv.quantityDelta}
                      </td>
                      <td className="px-4 py-3 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {mv.actorName} · {mv.reason}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    No stock movements recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </LayoutShell>
  );
}
