import type { Role, WastageReason } from '../models/schemas.ts';
import { isValidIsoDate } from '../utils/date.ts';
import { ValidationError, type FieldError } from '../utils/errors.ts';
import { asTrimmedString } from '../utils/sanitize.ts';

export const VALID_ROLES: readonly Role[] = ['Admin', 'Manager', 'Staff', 'Auditor'];
export const VALID_WASTAGE_REASONS: readonly WastageReason[] = [
  'Expired',
  'Damaged / Spoiled',
  'Recall Disposal',
];

export function asBodyObject(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('Request body must be a JSON object.');
  }
  return body as Record<string, unknown>;
}

export function throwIfErrors(errors: FieldError[], fallbackMessage?: string): void {
  if (errors.length === 0) return;
  throw new ValidationError(fallbackMessage ?? errors[0].message, errors);
}

export function requireString(
  obj: Record<string, unknown>,
  field: string,
  maxLen: number,
  message: string,
  errors: FieldError[],
): string {
  const val = asTrimmedString(obj[field], maxLen);
  if (!val) {
    errors.push({ field, message });
  }
  return val;
}

export function requireIsoDate(
  obj: Record<string, unknown>,
  field: string,
  message: string,
  errors: FieldError[],
): string {
  const val = asTrimmedString(obj[field], 20);
  if (!isValidIsoDate(val)) {
    errors.push({ field, message });
  }
  return val;
}

export function requirePositiveInt(
  obj: Record<string, unknown>,
  field: string,
  message: string,
  errors: FieldError[],
): number {
  const num = Number(obj[field]);
  if (!Number.isFinite(num) || num <= 0 || !Number.isInteger(num)) {
    errors.push({ field, message });
  }
  return num;
}
