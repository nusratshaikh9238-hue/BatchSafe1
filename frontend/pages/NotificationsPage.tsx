import { useMemo, useState } from 'react';
import { LayoutShell } from '../components/LayoutShell';
import { type RouteKey, useBatchSafe } from '../context/BatchSafeContext';
import { markAllNotificationsRead, markNotificationRead } from '../lib/api';

type NotifTab = 'all' | 'unread' | 'user_entered' | 'system_generated';

export function NotificationsPage() {
  const { bootstrap, navigate, refreshWorkspace } = useBatchSafe();
  const [tab, setTab] = useState<NotifTab>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const notifications = bootstrap?.notifications ?? [];

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (tab === 'unread' && n.isRead) return false;
      if (tab === 'user_entered' && n.sourceType !== 'user_entered') return false;
      if (tab === 'system_generated' && n.sourceType !== 'system_generated') return false;
      return true;
    });
  }, [notifications, tab]);

  if (!bootstrap) return null;

  const { summary, currentUser } = bootstrap;
  const isAuditor = currentUser.role === 'Auditor';

  const handleMarkRead = async (id: string) => {
    setBusyId(id);
    try {
      await markNotificationRead(id);
      await refreshWorkspace();
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAll = async () => {
    setBusyId('all');
    try {
      await markAllNotificationsRead();
      await refreshWorkspace();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <LayoutShell
      title="In-App Notifications"
      subtitle="System-generated expiry alerts and user-entered recall events (in-app only in MVP)"
    >
      {/* Controls */}
      <section className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div
          role="tablist"
          aria-label="Notification filter"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant"
        >
          {(
            [
              { key: 'all', label: `All (${notifications.length})` },
              { key: 'unread', label: `Unread (${summary.unreadNotificationsCount})` },
              { key: 'user_entered', label: 'Recalls (User-Entered)' },
              { key: 'system_generated', label: 'Expiry Alerts (System)' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`px-3 py-1.5 rounded-xs font-label text-label-md transition-colors duration-state-change ${
                tab === t.key
                  ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {summary.unreadNotificationsCount > 0 && (
          <button
            type="button"
            disabled={busyId === 'all'}
            onClick={() => void handleMarkAll()}
            className="px-3.5 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container font-label text-label-md text-light-primary dark:text-dark-primary hover:bg-light-surface-container-low disabled:opacity-60"
          >
            Mark all read
          </button>
        )}
      </section>

      {/* Notifications List */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
        {filtered.length > 0 ? (
          filtered.map((n) => {
            const icon =
              n.type === 'recall'
                ? 'gpp_bad'
                : n.type === 'expired'
                  ? 'event_busy'
                  : 'schedule';
            const iconColor =
              n.type === 'recall' || n.type === 'expired'
                ? 'text-light-error dark:text-dark-error'
                : 'text-warning';

            const targetRoute: RouteKey =
              n.actionRoute === '/wastage' && isAuditor
                ? '/expiry-fefo'
                : ((n.actionRoute as RouteKey) || '/dashboard');

            return (
              <div
                key={n.id}
                className={`p-4 flex flex-wrap items-center justify-between gap-gutter-md ${
                  !n.isRead ? 'bg-light-surface-container-low/40 dark:bg-dark-surface-container-high/40' : ''
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <span className={`material-symbols-outlined text-[20px] mt-0.5 shrink-0 ${iconColor}`} aria-hidden="true">
                    {icon}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                        {n.title}
                      </p>
                      <span
                        className={`px-2 py-0.5 rounded-xs font-label text-label-sm ${
                          n.sourceType === 'user_entered'
                            ? 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container'
                            : 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
                        }`}
                      >
                        {n.sourceType === 'user_entered' ? 'User-Entered' : 'System-Generated'}
                      </span>
                      {!n.isRead && (
                        <span className="px-2 py-0.5 rounded-xs bg-warning-container text-on-warning-container font-label text-label-sm">
                          Unread
                        </span>
                      )}
                    </div>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                      {n.detail}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-gutter-sm shrink-0">
                  {!n.isRead && (
                    <button
                      type="button"
                      disabled={busyId === n.id}
                      onClick={() => void handleMarkRead(n.id)}
                      className="px-3 py-1.5 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container"
                    >
                      Mark read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      navigate(
                        targetRoute,
                        targetRoute === '/wastage' && n.batchId
                          ? { batchIdForWastage: n.batchId }
                          : undefined,
                      )
                    }
                    className="px-3 py-1.5 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-primary dark:text-dark-primary hover:bg-light-surface-container-low"
                  >
                    {n.actionLabel}
                  </button>
                </div>
              </div>
            );
          })
        ) : (
          <div className="p-8 text-center font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            No notifications match this filter.
          </div>
        )}
      </section>
    </LayoutShell>
  );
}
