import React, { useEffect, useState } from 'react';
import { LayoutShell } from '../components/LayoutShell';
import { useBatchSafe } from '../context/BatchSafeContext';
import { ApiError, createRecall, resolveRecall } from '../lib/api';
import { formatDate } from '../lib/format';

export function RecallsPage() {
  const { bootstrap, refreshWorkspace } = useBatchSafe();

  const [reference, setReference] = useState('');
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [extraBatchIds, setExtraBatchIds] = useState<string[]>([]);
  const [noticeDate, setNoticeDate] = useState('');
  const [description, setDescription] = useState('');

  // Resolution state
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!bootstrap) return;
    if (!noticeDate) {
      setNoticeDate(bootstrap.summary.businessDate);
    }
    if (!selectedBatchId && bootstrap.batches.length > 0) {
      const candidate = bootstrap.batches.find((b) => !b.isRecalled) ?? bootstrap.batches[0];
      setSelectedBatchId(candidate.id);
    }
  }, [bootstrap, noticeDate, selectedBatchId]);

  if (!bootstrap) return null;

  const { recalls, batches, currentUser } = bootstrap;
  const canManageRecalls = currentUser.role === 'Admin' || currentUser.role === 'Manager';

  const toggleExtraBatch = (id: string) => {
    setExtraBatchIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleCreateRecall = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const affected = Array.from(new Set([selectedBatchId, ...extraBatchIds].filter(Boolean)));
    if (!reference.trim() || !noticeDate || affected.length === 0) {
      setFeedback({
        kind: 'error',
        text: 'Source reference, notice date, and at least one affected batch are required.',
      });
      return;
    }

    setSubmitting(true);
    try {
      await createRecall({
        reference: reference.trim(),
        noticeDate,
        description: description.trim() || 'User-entered recall notice requiring quarantine.',
        affectedBatchIds: affected,
      });
      await refreshWorkspace();
      setReference('');
      setDescription('');
      setExtraBatchIds([]);
      setFeedback({
        kind: 'success',
        text: 'User-entered recall logged. Linked batches are quarantined and excluded from FEFO immediately.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to log recall notice.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolveRecall = async (e: React.FormEvent, recallId: string) => {
    e.preventDefault();
    setFeedback(null);
    if (!resolutionNote.trim()) {
      setFeedback({ kind: 'error', text: 'Resolution details are required before closing a recall.' });
      return;
    }
    setSubmitting(true);
    try {
      await resolveRecall(recallId, resolutionNote.trim());
      await refreshWorkspace();
      setResolvingId(null);
      setResolutionNote('');
      setFeedback({
        kind: 'success',
        text: 'Recall closed and resolution note preserved in audit history.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to resolve recall.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <LayoutShell
      title="Recall Management"
      subtitle="User-entered recall notices · Linked batches are immediately quarantined and excluded from FEFO"
    >
      {/* Log Recall Notice Form (FR-RECALL-01 to 04) */}
      {canManageRecalls ? (
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div>
              <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                Log User-Entered Recall Notice
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Verify recall details outside BatchSafe before quarantining affected lots (FR-RECALL-01 to 04).
              </p>
            </div>
            <span className="font-label text-label-sm bg-light-surface-container dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant px-2 py-0.5 rounded-xs">
              Manual Entry
            </span>
          </div>

          <form
            onSubmit={(e) => void handleCreateRecall(e)}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md items-end"
          >
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="rec-ref" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Source / Reference *
              </label>
              <input
                id="rec-ref"
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g., CDSCO-2026-140"
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md font-mono"
              />
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="rec-batch" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Primary Affected Batch *
              </label>
              <select
                id="rec-batch"
                value={selectedBatchId}
                onChange={(e) => setSelectedBatchId(e.target.value)}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              >
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batchNumber} — {b.productName} ({b.quantity} {b.unit})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="rec-date" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Notice Date *
              </label>
              <input
                id="rec-date"
                type="date"
                value={noticeDate}
                onChange={(e) => setNoticeDate(e.target.value)}
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>

            <div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full px-4 py-2 rounded-sm bg-light-error text-light-on-error font-label text-label-md hover:opacity-90 disabled:opacity-60"
              >
                {submitting ? 'Quarantining...' : 'Quarantine & log recall'}
              </button>
            </div>

            <div className="sm:col-span-2 lg:col-span-4 flex flex-col gap-gutter-xs">
              <label htmlFor="rec-desc" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Notice Summary &amp; Reason *
              </label>
              <input
                id="rec-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g., Manufacturer safety notice — packaging seal defect reported by supplier"
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>

            {batches.length > 1 && (
              <div className="sm:col-span-2 lg:col-span-4 flex flex-col gap-1.5">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Link additional batches to this recall (optional):
                </span>
                <div className="flex flex-wrap gap-2">
                  {batches
                    .filter((b) => b.id !== selectedBatchId)
                    .slice(0, 8)
                    .map((b) => (
                      <label
                        key={b.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-sm cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={extraBatchIds.includes(b.id)}
                          onChange={() => toggleExtraBatch(b.id)}
                        />
                        <span className="font-mono text-mono-sm">{b.batchNumber}</span>
                        <span>· {b.productName}</span>
                      </label>
                    ))}
                </div>
              </div>
            )}
          </form>
        </section>
      ) : (
        <section className="p-4 rounded bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
          {currentUser.role === 'Auditor'
            ? 'Read-only view: Auditor accounts can review recall notices and resolution history.'
            : 'Staff accounts can view active recall quarantine notices; creating or resolving recalls requires a Manager or Admin.'}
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

      {/* Active & Resolved Recalls */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-gutter-md">
        {recalls.map((rec) => {
          const linkedBatches = batches.filter((b) => rec.affectedBatchIds.includes(b.id));
          const isResolved = rec.status === 'Resolved';
          const isResolvingThis = resolvingId === rec.id;

          return (
            <article
              key={rec.id}
              className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col gap-gutter-sm"
            >
              <header className="flex items-start justify-between gap-gutter-sm">
                <div className="min-w-0">
                  <h3 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                    {linkedBatches.length > 0
                      ? linkedBatches.map((b) => b.productName).join(', ')
                      : `Recall ${rec.reference}`}
                  </h3>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                    {linkedBatches.map((b) => (
                      <p key={b.id} className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Lot #{b.batchNumber} ·{' '}
                        {b.quantity > 0
                          ? `${b.quantity} ${b.unit} ${isResolved ? 'on-hand' : 'quarantined'}`
                          : '0 remaining (history preserved)'}
                      </p>
                    ))}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xs font-label text-label-sm shrink-0 ${
                    isResolved
                      ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
                      : 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container'
                  }`}
                >
                  {isResolved ? 'Resolved' : 'Active Recall'}
                </span>
              </header>

              <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Ref: <span className="font-mono">{rec.reference}</span> · User-entered notice logged by{' '}
                {rec.createdByName} on {formatDate(rec.noticeDate)}. {rec.description}
              </p>

              {isResolved && rec.resolutionNote && (
                <div className="p-3 rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant font-body text-body-sm">
                  <p className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                    Resolution ({rec.closedByName ?? 'Authorized user'}):
                  </p>
                  <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                    {rec.resolutionNote}
                  </p>
                </div>
              )}

              {isResolvingThis && canManageRecalls && (
                <form onSubmit={(e) => void handleResolveRecall(e, rec.id)} className="flex flex-col gap-2 pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant">
                  <label htmlFor={`res-${rec.id}`} className="font-label text-label-sm text-light-on-surface dark:text-dark-on-surface">
                    Resolution &amp; Closure Note *
                  </label>
                  <input
                    id={`res-${rec.id}`}
                    type="text"
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    placeholder="e.g., Supplier pickup completed with credit note #CN-402"
                    required
                    className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-sm"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setResolvingId(null);
                        setResolutionNote('');
                      }}
                      className="px-3 py-1.5 rounded-sm border border-light-outline-variant font-label text-label-sm"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-3 py-1.5 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm"
                    >
                      Confirm &amp; close recall
                    </button>
                  </div>
                </form>
              )}

              <footer className="pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-2">
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Supplier: {linkedBatches[0]?.supplierName ?? 'Unavailable'}
                </span>
                {!isResolved && canManageRecalls && !isResolvingThis && (
                  <button
                    type="button"
                    onClick={() => {
                      setResolvingId(rec.id);
                      setResolutionNote('');
                    }}
                    className="px-3 py-1.5 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-sm hover:bg-light-surface-container"
                  >
                    Record resolution &amp; close
                  </button>
                )}
              </footer>
            </article>
          );
        })}
      </section>
    </LayoutShell>
  );
}
