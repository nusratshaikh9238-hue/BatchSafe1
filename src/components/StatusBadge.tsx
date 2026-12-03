import type { EnrichedBatch } from '../types/batchsafe';

export function BatchStatusBadge({ batch }: { batch: EnrichedBatch }) {
  if (batch.isRecalled) {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-xs bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container font-label text-label-sm whitespace-nowrap"
      >
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
          gpp_bad
        </span>
        <span>Recalled · Blocked</span>
      </span>
    );
  }

  if (batch.expiryStatus === 'expired') {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-xs bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container font-label text-label-sm whitespace-nowrap"
      >
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
          event_busy
        </span>
        <span>Expired · Blocked</span>
      </span>
    );
  }

  if (batch.expiryStatus === 'incomplete_data') {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-xs bg-warning-container text-on-warning-container font-label text-label-sm whitespace-nowrap"
      >
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
          warning
        </span>
        <span>Incomplete Data</span>
      </span>
    );
  }

  if (batch.quantity <= 0 || batch.status === 'depleted') {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-xs bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm whitespace-nowrap"
      >
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
          inventory_2
        </span>
        <span>Depleted</span>
      </span>
    );
  }

  if (!batch.mfgDate) {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-xs bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm whitespace-nowrap"
      >
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
          help
        </span>
        <span>Mfg Date Absent</span>
      </span>
    );
  }

  if (batch.expiryStatus === 'expires_today' || (batch.expiryStatus === 'expiring_soon' && batch.fefoRank !== 1)) {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-xs bg-warning-container text-on-warning-container font-label text-label-sm whitespace-nowrap"
      >
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
          schedule
        </span>
        <span>{batch.expiryStatus === 'expires_today' ? 'Expires Today' : 'Expiring Soon'}</span>
      </span>
    );
  }

  if (batch.fefoRank === 1) {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-xs bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm whitespace-nowrap"
      >
        <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
          check_circle
        </span>
        <span>FEFO #1 Eligible</span>
      </span>
    );
  }

  return (
    <span
      role="status"
      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-xs bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-label-sm whitespace-nowrap"
    >
      <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
        check_circle
      </span>
      <span>{batch.fefoRank ? `FEFO #${batch.fefoRank}` : 'FEFO Eligible'}</span>
    </span>
  );
}
