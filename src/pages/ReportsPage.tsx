import { useMemo, useState } from 'react';
import { LayoutShell } from '../components/LayoutShell';
import { BatchStatusBadge } from '../components/StatusBadge';
import { useBatchSafe } from '../context/BatchSafeContext';
import { ApiError, downloadReportCsv } from '../lib/api';
import { formatCurrencyInr, formatDate, formatRelativeDays } from '../lib/format';

type ReportType = 'expiry' | 'inventory' | 'recalls' | 'wastage';
type DateRangeKey = 'window' | '7d' | 'all';

export function ReportsPage() {
  const { bootstrap } = useBatchSafe();
  const [reportType, setReportType] = useState<ReportType>('expiry');
  const [dateRange, setDateRange] = useState<DateRangeKey>('window');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const batches = bootstrap?.batches ?? [];
  const alertWindowDays = bootstrap?.workspace.expiryAlertWindowDays ?? 30;

  const expWithin7 = useMemo(
    () =>
      batches.filter(
        (b) =>
          b.quantity > 0 &&
          !b.isRecalled &&
          b.daysRemaining !== null &&
          b.daysRemaining >= 0 &&
          b.daysRemaining <= 7,
      ),
    [batches],
  );

  const exp8ToWindow = useMemo(
    () =>
      batches.filter(
        (b) =>
          b.quantity > 0 &&
          !b.isRecalled &&
          b.daysRemaining !== null &&
          b.daysRemaining > 7 &&
          b.daysRemaining <= alertWindowDays,
      ),
    [batches, alertWindowDays],
  );

  const reportBatches = useMemo(() => {
    if (reportType === 'expiry') {
      return batches.filter((b) => {
        if (b.quantity <= 0) return false;
        if (dateRange === '7d') {
          return b.daysRemaining !== null && b.daysRemaining <= 7;
        }
        if (dateRange === 'window') {
          return (
            b.expiryStatus === 'expired' ||
            b.expiryStatus === 'expires_today' ||
            b.expiryStatus === 'expiring_soon' ||
            b.expiryStatus === 'incomplete_data'
          );
        }
        return true;
      });
    }
    return batches;
  }, [batches, reportType, dateRange]);

  if (!bootstrap) return null;

  const { workspace, summary, recalls, wastage, currentUser } = bootstrap;
  const canExportCsv = currentUser.role !== 'Staff';

  const handleExport = async () => {
    setExportError(null);
    setExporting(true);
    try {
      await downloadReportCsv(reportType);
    } catch (err) {
      setExportError(err instanceof ApiError ? err.message : 'Unable to export CSV.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <LayoutShell
      title="Operational Reports"
      subtitle="Workspace-scoped summaries for inventory, expiry exposure, recalls, and wastage"
    >
      {/* Report Controls */}
      <section className="flex flex-wrap items-center justify-between gap-gutter-md bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-4">
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <select
            aria-label="Report type"
            value={reportType}
            onChange={(e) => setReportType(e.target.value as ReportType)}
            className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md font-label"
          >
            <option value="expiry">Expiry Exposure Report</option>
            <option value="inventory">Inventory Valuation &amp; Stock</option>
            <option value="recalls">Recall Summary</option>
            <option value="wastage">Wastage Breakdown</option>
          </select>

          <select
            aria-label="Date range"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as DateRangeKey)}
            className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
          >
            <option value="window">Alert window (&le;{workspace.expiryAlertWindowDays} days &amp; overdue)</option>
            <option value="7d">Next 7 days &amp; overdue</option>
            <option value="all">All workspace records</option>
          </select>
        </div>

        {canExportCsv ? (
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-gutter-sm px-4 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface font-label text-label-md hover:bg-light-surface-container-low disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              download
            </span>
            <span>{exporting ? 'Exporting...' : 'Export CSV'}</span>
          </button>
        ) : (
          <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            CSV export requires Manager, Admin, or Auditor role
          </span>
        )}
      </section>

      {exportError && (
        <div
          role="alert"
          className="p-3.5 rounded-sm bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container border border-light-error/40 font-body text-body-sm"
        >
          {exportError}
        </div>
      )}

      {/* Summary Breakdown */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
        <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5">
          <p className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Expiring Within 7 Days
          </p>
          <p className="font-headline text-headline-lg text-warning tabular-nums mt-1">
            {expWithin7.length} batch{expWithin7.length === 1 ? '' : 'es'}
          </p>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 tabular-nums">
            {expWithin7.reduce((s, b) => s + b.quantity, 0)} units across active catalogue
          </p>
        </article>

        <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5">
          <p className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Expiring 8–{workspace.expiryAlertWindowDays} Days
          </p>
          <p className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tabular-nums mt-1">
            {exp8ToWindow.length} batch{exp8ToWindow.length === 1 ? '' : 'es'}
          </p>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 tabular-nums">
            {exp8ToWindow.reduce((s, b) => s + b.quantity, 0)} units scheduled for FEFO pick
          </p>
        </article>

        <article className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5">
          <p className="font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Batch Data Completeness
          </p>
          <p className="font-headline text-headline-lg text-light-secondary dark:text-dark-secondary tabular-nums mt-1">
            {summary.batchDataCompletenessPct}%
          </p>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            North Star target: &ge;95% active batches
          </p>
        </article>
      </section>

      {/* Dynamic Report Table */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded overflow-x-auto">
        {reportType === 'expiry' || reportType === 'inventory' ? (
          reportBatches.length > 0 ? (
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
                <tr>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Batch / Lot
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Product &amp; Category
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Expiry
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right">
                    On-Hand
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right">
                    Est. Stock Value
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                {reportBatches.map((b) => (
                  <tr key={b.id} className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high">
                    <td className="px-4 py-3 font-mono text-mono-sm whitespace-nowrap">{b.batchNumber}</td>
                    <td className="px-4 py-3">
                      <p className="font-label text-label-md">{b.productName}</p>
                      <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {b.productCategory}
                      </p>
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
                    <td className="px-4 py-3 text-right font-body text-body-md tabular-nums whitespace-nowrap">
                      {b.unitCost !== undefined
                        ? `Est. ${formatCurrencyInr(b.unitCost * b.quantity)}`
                        : '— (Cost unavailable)'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <BatchStatusBadge batch={b} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="p-8 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              No records match the selected period (0 batches).
            </div>
          )
        ) : reportType === 'recalls' ? (
          recalls.length > 0 ? (
            <table className="w-full text-left border-collapse">
              <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
                <tr>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Reference
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Notice Date
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Affected Lots
                  </th>
                  <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Logged By &amp; Summary
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
                {recalls.map((r) => {
                  const linked = batches.filter((b) => r.affectedBatchIds.includes(b.id));
                  return (
                    <tr key={r.id}>
                      <td className="px-4 py-3 font-mono text-mono-sm whitespace-nowrap">{r.reference}</td>
                      <td className="px-4 py-3 tabular-nums whitespace-nowrap">{formatDate(r.noticeDate)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{r.status}</td>
                      <td className="px-4 py-3 font-mono text-mono-sm">
                        {linked.map((b) => `${b.batchNumber} (${b.quantity} ${b.unit})`).join(', ')}
                      </td>
                      <td className="px-4 py-3 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {r.createdByName} · {r.description}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="p-8 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              No recall notices logged in this workspace.
            </div>
          )
        ) : wastage.length > 0 ? (
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
              <tr>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Date
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Product &amp; Batch
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Reason
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right">
                  Qty
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right">
                  Est. Loss
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
              {wastage.map((w) => (
                <tr key={w.id}>
                  <td className="px-4 py-3 tabular-nums whitespace-nowrap">{formatDate(w.date)}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {w.productName} · <span className="font-mono text-mono-sm">{w.batchNumber}</span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">{w.reason}</td>
                  <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                    {w.quantity} {w.unit}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                    {w.unitCostAvailable && w.estimatedLoss !== undefined
                      ? `Est. ${formatCurrencyInr(w.estimatedLoss)}`
                      : '— (Cost unavailable)'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="p-8 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No wastage records match the selected period.
          </div>
        )}
      </section>
    </LayoutShell>
  );
}
