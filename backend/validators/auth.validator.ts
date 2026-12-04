import { asTrimmedString } from '../utils/sanitize.ts';
import type { FieldError } from '../utils/errors.ts';
import { asBodyObject, requireString, throwIfErrors } from './common.ts';

export interface LoginDto {
  email: string;
  password: string;
}

export interface RegisterWorkspaceDto {
  businessName: string;
  adminName: string;
  email: string;
  password: string;
  expiryAlertWindowDays: number;
}

export function parseLoginBody(raw: unknown): LoginDto {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const email = requireString(body, 'email', 160, 'Email and password are required.', errors).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password && errors.length === 0) {
    errors.push({ field: 'password', message: 'Email and password are required.' });
  }
  throwIfErrors(errors, 'Email and password are required.');
  return { email, password };
}

export function parseRegisterBody(raw: unknown): RegisterWorkspaceDto {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const businessName = requireString(
    body,
    'businessName',
    120,
    'Business name, administrator name, and valid email are required.',
    errors,
  );
  const adminName = requireString(
    body,
    'adminName',
    100,
    'Business name, administrator name, and valid email are required.',
    errors,
  );
  const email = asTrimmedString(body.email, 160).toLowerCase();
  if (!email || !email.includes('@')) {
    errors.push({
      field: 'email',
      message: 'Business name, administrator name, and valid email are required.',
    });
  }
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 6) {
    errors.push({ field: 'password', message: 'Password must be at least 6 characters.' });
  }
  const rawWindow = Number(body.expiryAlertWindowDays ?? 30);
  if (!Number.isFinite(rawWindow) || rawWindow < 1 || rawWindow > 180) {
    errors.push({
      field: 'expiryAlertWindowDays',
      message: 'Expiry alert window must be between 1 and 180 days.',
    });
  }
  throwIfErrors(errors);
  return {
    businessName,
    adminName,
    email,
    password,
    expiryAlertWindowDays: Math.round(rawWindow),
  };
}
