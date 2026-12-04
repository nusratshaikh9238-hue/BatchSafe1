import type { Role } from '../models/schemas.ts';
import type { FieldError } from '../utils/errors.ts';
import { asTrimmedString } from '../utils/sanitize.ts';
import { asBodyObject, requireString, throwIfErrors, VALID_ROLES } from './common.ts';

export function parseWorkspaceSettingsBody(raw: unknown): {
  name: string;
  location: string;
  expiryAlertWindowDays: number;
} {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const name = requireString(body, 'name', 120, 'Business name is required.', errors);
  const location = asTrimmedString(body.location, 80);
  const windowDays = Number(body.expiryAlertWindowDays);
  if (!Number.isInteger(windowDays) || windowDays < 1 || windowDays > 180) {
    errors.push({
      field: 'expiryAlertWindowDays',
      message: 'Expiry alert window must be between 1 and 180 days.',
    });
  }
  throwIfErrors(errors);
  return {
    name,
    location,
    expiryAlertWindowDays: Math.round(windowDays),
  };
}

export function parseProvisionUserBody(raw: unknown): {
  name: string;
  email: string;
  role: Role;
  password: string;
} {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const name = requireString(body, 'name', 100, 'Valid name and email are required.', errors);
  const email = asTrimmedString(body.email, 160).toLowerCase();
  if (!email || !email.includes('@')) {
    errors.push({ field: 'email', message: 'Valid name and email are required.' });
  }
  const role = body.role as Role;
  if (!VALID_ROLES.includes(role)) {
    errors.push({ field: 'role', message: 'Invalid role selected.' });
  }
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 6) {
    errors.push({ field: 'password', message: 'Initial password must be at least 6 characters.' });
  }
  throwIfErrors(errors);
  return { name, email, role, password };
}

export function parseUserStatusBody(raw: unknown): { status: 'Active' | 'Suspended' } {
  const body = asBodyObject(raw);
  const status = body.status === 'Suspended' ? 'Suspended' : body.status === 'Active' ? 'Active' : null;
  if (!status) {
    throwIfErrors([{ field: 'status', message: 'Status must be Active or Suspended.' }]);
  }
  return { status: status! };
}

export function parseUserRoleBody(raw: unknown): { role: Role } {
  const body = asBodyObject(raw);
  const role = body.role as Role;
  if (!VALID_ROLES.includes(role)) {
    throwIfErrors([{ field: 'role', message: 'Unsupported role.' }]);
  }
  return { role };
}
