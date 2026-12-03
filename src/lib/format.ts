import type { ExpiryStatus, MovementType, Role } from '../types/batchsafe';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(isoDate?: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return '—';
  const year = isoDate.slice(0, 4);
  const monthIdx = Number(isoDate.slice(5, 7)) - 1;
  const day = isoDate.slice(8, 10);
  const month = MONTHS[monthIdx];
  if (!month) return isoDate;
  return `${day} ${month} ${year}`;
}

export function formatTimestampIst(isoTs?: string): string {
  if (!isoTs) return '—';
  try {
    const d = new Date(isoTs);
    if (Number.isNaN(d.getTime())) return isoTs;
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${get('day')} ${get('month')} ${get('year')}, ${get('hour')}:${get('minute')}`;
  } catch {
    return isoTs;
  }
}

export function formatRelativeDays(expiryStatus: ExpiryStatus, daysRemaining: number | null): string {
  if (expiryStatus === 'incomplete_data' || daysRemaining === null) return 'Date missing';
  if (daysRemaining < 0) return `Expired ${Math.abs(daysRemaining)}d ago`;
  if (daysRemaining === 0) return 'Expires today';
  if (daysRemaining <= 30) return `In ${daysRemaining} day${daysRemaining === 1 ? '' : 's'}`;
  return `${daysRemaining} days`;
}

export function formatCurrencyInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'BS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getRoleDisplayLabel(role: Role): string {
  switch (role) {
    case 'Admin':
      return 'Administrator';
    case 'Manager':
      return 'Inventory Manager';
    case 'Staff':
      return 'Staff Member';
    case 'Auditor':
      return 'Auditor (Read-Only)';
  }
}

export function getMovementTypeLabel(type: MovementType): string {
  switch (type) {
    case 'receipt':
      return 'Receipt';
    case 'issue':
      return 'FEFO Issue';
    case 'adjustment':
      return 'Adjustment';
    case 'wastage':
      return 'Wastage';
  }
}
