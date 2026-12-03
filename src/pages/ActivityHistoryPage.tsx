import { useMemo, useState } from 'react';
import { LayoutShell } from '../components/LayoutShell';
import { useBatchSafe } from '../context/BatchSafeContext';
import { formatTimestampIst } from '../lib/format';

export function ActivityHistoryPage() {
  const { bootstrap, navigate } = useBatchSafe();
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [actorFilter, setActorFilter] = useState('all');

  const auditEvents = bootstrap?.auditEvents ?? [];

  const uniqueActions = useMemo(
    () => Array.from(new Set(auditEvents.map((a) => a.action))).sort(),
    [auditEvents],
  );
  const uniqueActors = useMemo(
    () => Array.from(new Set(auditEvents.map((a) => a.actorName))).sort(),
    [auditEvents],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditEvents.filter((ev) => {
      if (actionFilter !== 'all' && ev.action !== actionFilter) return false;
      if (actorFilter !== 'all' && ev.actorName !== actorFilter) return false;
      if (!q) return true;
      return (
        ev.action.toLowerCase().includes(q) ||
        ev.actorName.toLowerCase().includes(q) ||
        ev.affectedEntity.toLowerCase().includes(q) ||
        ev.beforeAfter.toLowerCase().includes(q) ||
        (ev.reason ?? '').toLowerCase().includes(q)
      );
    });
  }, [auditEvents, search, actionFilter, actorFilter]);

  if (!bootstrap) return null;

  const { currentUser } = bootstrap;

  if (currentUser.role === 'Staff') {
    return (
      <LayoutShell
        title="Activity & Audit History"
        subtitle="Append-only audit trail for sensitive stock, recall, wastage, and role actions"
      >
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-8 text-center flex flex-col items-center gap-gutter-sm">
          <span className="material-symbols-outlined text-[32px] text-light-error dark:text-dark-error" aria-hidden="true">
            lock
          </span>
          <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            Unauthorized for Staff role
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-md">
            Full workspace audit history is restricted to Administrator, Inventory Manager, and Auditor accounts (FR-AUDIT-04).
          </p>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="mt-2 px-4 py-2 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md"
          >
            Return to dashboard
          </button>
        </section>
      </LayoutShell>
    );
  }

  return (
    <LayoutShell
      title="Activity & Audit History"
      subtitle="Append-only audit trail for sensitive stock, recall, wastage, and role actions (FR-AUDIT-01 to 04)"
    >
      {/* Filter Toolbar */}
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
              placeholder="Search entity, actor, reason..."
              aria-label="Search audit events"
              className="w-full pl-9 pr-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-body-md"
            />
          </div>

          <select
            aria-label="Filter by action"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-body-md"
          >
            <option value="all">All actions</option>
            {uniqueActions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by actor"
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-body-md"
          >
            <option value="all">All actors</option>
            {uniqueActors.map((actor) => (
              <option key={actor} value={actor}>
                {actor}
              </option>
            ))}
          </select>
        </div>

        <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
          Immutable log · {filtered.length} event{filtered.length === 1 ? '' : 's'}
        </span>
      </section>

      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded overflow-x-auto">
        {filtered.length > 0 ? (
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
              <tr>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Timestamp (IST)
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Actor &amp; Role
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Action
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Affected Entity
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Before &rarr; After / Reason
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
              {filtered.map((ev) => {
                const isAlertAction =
                  ev.action.includes('RECALL') ||
                  ev.action.includes('WASTAGE') ||
                  ev.action.includes('SUSPENDED') ||
                  ev.outcome === 'rejected';
                const badgeClass = isAlertAction
                  ? 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container'
                  : 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container';

                return (
                  <tr key={ev.id} className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high">
                    <td className="px-4 py-3 font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums whitespace-nowrap">
                      {formatTimestampIst(ev.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-body text-body-md whitespace-nowrap">
                      {ev.actorName} ({ev.actorRole})
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={`inline-flex px-2 py-0.5 rounded-xs font-mono text-mono-sm ${badgeClass}`}>
                        {ev.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-mono-sm whitespace-nowrap">
                      {ev.affectedEntity}
                    </td>
                    <td className="px-4 py-3 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {ev.beforeAfter}
                      {ev.reason ? ` · ${ev.reason}` : ''}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="p-8 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No audit events match your search filters.
          </div>
        )}
      </section>
    </LayoutShell>
  );
}
