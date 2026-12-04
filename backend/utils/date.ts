import type { ExpiryStatus } from '../../frontend/types/batchsafe.ts';

export function getBusinessDate(timezoneLabel: string, now: Date = new Date()): string {
  const tz = timezoneLabel.includes('Kolkata') ? 'Asia/Kolkata' : 'UTC';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function isValidIsoDate(dateStr?: string): dateStr is string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
}

export function diffDaysDateOnly(targetDate: string, businessDate: string): number {
  const a = Date.UTC(
    Number(targetDate.slice(0, 4)),
    Number(targetDate.slice(5, 7)) - 1,
    Number(targetDate.slice(8, 10)),
  );
  const b = Date.UTC(
    Number(businessDate.slice(0, 4)),
    Number(businessDate.slice(5, 7)) - 1,
    Number(businessDate.slice(8, 10)),
  );
  return Math.round((a - b) / 86_400_000);
}

export function computeExpiryStatus(
  expiryDate: string | undefined,
  alertWindowDays: number,
  businessDate: string,
): { expiryStatus: ExpiryStatus; daysRemaining: number | null } {
  if (!isValidIsoDate(expiryDate)) {
    return { expiryStatus: 'incomplete_data', daysRemaining: null };
  }
  const daysRemaining = diffDaysDateOnly(expiryDate, businessDate);
  if (daysRemaining < 0) return { expiryStatus: 'expired', daysRemaining };
  if (daysRemaining === 0) return { expiryStatus: 'expires_today', daysRemaining };
  if (daysRemaining <= alertWindowDays) return { expiryStatus: 'expiring_soon', daysRemaining };
  return { expiryStatus: 'safe', daysRemaining };
}
