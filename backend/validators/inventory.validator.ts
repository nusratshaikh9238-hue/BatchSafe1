import { isValidIsoDate } from '../utils/date.ts';
import type { FieldError } from '../utils/errors.ts';
import { asTrimmedString } from '../utils/sanitize.ts';
import {
  asBodyObject,
  requireIsoDate,
  requirePositiveInt,
  requireString,
  throwIfErrors,
} from './common.ts';

export function parseCreateProductBody(raw: unknown) {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const name = requireString(body, 'name', 140, 'Product name and category are required.', errors);
  const category = requireString(
    body,
    'category',
    80,
    'Product name and category are required.',
    errors,
  );
  const sku = asTrimmedString(body.sku, 60).toUpperCase();
  const unit = asTrimmedString(body.unit, 30) || 'units';
  const description = asTrimmedString(body.description, 240) || undefined;
  throwIfErrors(errors, 'Product name and category are required.');
  return { name, category, sku, unit, description };
}

export function parseUpdateProductBody(raw: unknown) {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const name = body.name === undefined ? undefined : requireString(body, 'name', 140, 'Product name cannot be blank.', errors);
  const category = body.category === undefined ? undefined : requireString(body, 'category', 80, 'Product category cannot be blank.', errors);
  const unit = body.unit === undefined ? undefined : requireString(body, 'unit', 30, 'Product unit cannot be blank.', errors);
  let status: 'active' | 'archived' | undefined;
  if (body.status !== undefined) {
    if (body.status !== 'active' && body.status !== 'archived') {
      errors.push({ field: 'status', message: 'Status must be active or archived.' });
    } else status = body.status;
  }
  if (!['name', 'category', 'unit', 'status'].some((field) => body[field] !== undefined)) {
    errors.push({ field: 'body', message: 'At least one product field must be provided.' });
  }
  throwIfErrors(errors);
  return { name, category, unit, status };
}

export function parseCreateSupplierBody(raw: unknown) {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const name = requireString(body, 'name', 140, 'Supplier name is required.', errors);
  const categoryTag = asTrimmedString(body.categoryTag, 40) || 'General';
  const contactName = asTrimmedString(body.contactName, 100) || undefined;
  const contactPhone = asTrimmedString(body.contactPhone, 40) || undefined;
  throwIfErrors(errors);
  return { name, categoryTag, contactName, contactPhone };
}

export function parseUpdateSupplierBody(raw: unknown) {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const name = body.name === undefined ? undefined : requireString(body, 'name', 140, 'Supplier name is required.', errors);
  const categoryTag = body.categoryTag === undefined ? undefined : requireString(body, 'categoryTag', 40, 'Supplier category cannot be blank.', errors);
  const contactName = body.contactName === undefined ? undefined : requireString(body, 'contactName', 100, 'Contact name cannot be blank.', errors);
  const contactPhone = body.contactPhone === undefined ? undefined : requireString(body, 'contactPhone', 40, 'Contact phone cannot be blank.', errors);
  let status: 'active' | 'archived' | undefined;
  if (body.status !== undefined) {
    if (body.status !== 'active' && body.status !== 'archived') {
      errors.push({ field: 'status', message: 'Status must be active or archived.' });
    } else status = body.status;
  }
  if (!Object.keys(body).some((key) => ['name', 'categoryTag', 'contactName', 'contactPhone', 'status'].includes(key))) {
    errors.push({ field: 'body', message: 'At least one supplier field must be provided.' });
  }
  throwIfErrors(errors);
  return { name, categoryTag, contactName, contactPhone, status };
}

export function parseCreateBatchBody(raw: unknown) {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const productId = requireString(
    body,
    'productId',
    60,
    'Product and Batch / Lot # are required.',
    errors,
  );
  const batchNumber = requireString(
    body,
    'batchNumber',
    60,
    'Product and Batch / Lot # are required.',
    errors,
  ).toUpperCase();
  const supplierId = asTrimmedString(body.supplierId, 60) || undefined;
  const quantity = requirePositiveInt(
    body,
    'quantity',
    'Received quantity must be a positive whole number.',
    errors,
  );
  const expiryDate = requireIsoDate(
    body,
    'expiryDate',
    'A valid expiry date (YYYY-MM-DD) is required.',
    errors,
  );
  const mfgDate = asTrimmedString(body.mfgDate, 20);
  if (mfgDate && !isValidIsoDate(mfgDate)) {
    errors.push({
      field: 'mfgDate',
      message: 'Manufacturing date must be valid (YYYY-MM-DD) or left blank.',
    });
  }
  if (mfgDate && isValidIsoDate(mfgDate) && isValidIsoDate(expiryDate) && mfgDate > expiryDate) {
    errors.push({
      field: 'mfgDate',
      message: 'Manufacturing date cannot be later than expiry date.',
    });
  }
  const receivedDateRaw = asTrimmedString(body.receivedDate, 20);
  if (receivedDateRaw && !isValidIsoDate(receivedDateRaw)) {
    errors.push({
      field: 'receivedDate',
      message: 'Received date must be valid (YYYY-MM-DD).',
    });
  }
  const unitCostRaw = body.unitCost;
  let unitCost: number | undefined;
  if (unitCostRaw !== undefined && unitCostRaw !== '') {
    const parsed = Number(unitCostRaw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      errors.push({ field: 'unitCost', message: 'Unit cost cannot be negative.' });
    } else {
      unitCost = parsed;
    }
  }
  throwIfErrors(errors);
  return {
    productId,
    supplierId,
    batchNumber,
    quantity,
    expiryDate,
    mfgDate: mfgDate || undefined,
    receivedDate: receivedDateRaw || undefined,
    unitCost,
  };
}

export function parseCorrectBatchBody(raw: unknown) {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const reason = requireString(
    body,
    'reason',
    200,
    'A correction reason is required to audit batch edits.',
    errors,
  );
  const expiryDate = asTrimmedString(body.expiryDate, 20);
  const hasMfgField = body.mfgDate !== undefined;
  const mfgDate = body.mfgDate === '' ? '' : asTrimmedString(body.mfgDate, 20);
  if (expiryDate && !isValidIsoDate(expiryDate)) {
    errors.push({ field: 'expiryDate', message: 'Expiry date must be valid (YYYY-MM-DD).' });
  }
  if (mfgDate && !isValidIsoDate(mfgDate)) {
    errors.push({
      field: 'mfgDate',
      message: 'Manufacturing date must be valid (YYYY-MM-DD) or blank.',
    });
  }
  if (
    expiryDate &&
    mfgDate &&
    isValidIsoDate(expiryDate) &&
    isValidIsoDate(mfgDate) &&
    mfgDate > expiryDate
  ) {
    errors.push({
      field: 'mfgDate',
      message: 'Manufacturing date cannot be later than expiry date.',
    });
  }
  throwIfErrors(errors);
  return {
    reason,
    expiryDate: expiryDate || undefined,
    mfgDate: hasMfgField ? mfgDate : undefined,
  };
}

export function parseArchiveBatchBody(raw: unknown) {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const reason = requireString(
    body,
    'reason',
    200,
    'An archival reason is required for audit traceability.',
    errors,
  );
  throwIfErrors(errors);
  return { reason };
}

export function parseCreateMovementBody(raw: unknown) {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const batchId = asTrimmedString(body.batchId, 60);
  const movementType = body.movementType as 'receipt' | 'issue' | 'adjustment';
  if (!batchId || !['receipt', 'issue', 'adjustment'].includes(movementType)) {
    errors.push({
      field: 'movementType',
      message: 'Valid target batch and movement type are required.',
    });
  }
  const quantity = requirePositiveInt(
    body,
    'quantity',
    'Quantity must be a positive whole number.',
    errors,
  );
  const direction = body.direction === 'decrease' ? ('decrease' as const) : ('increase' as const);
  const reason = asTrimmedString(body.reason, 200);
  const idempotencyKey = asTrimmedString(body.idempotencyKey, 80) || undefined;
  const expectedVersion =
    body.expectedVersion !== undefined ? Number(body.expectedVersion) : undefined;
  if (expectedVersion !== undefined && (!Number.isInteger(expectedVersion) || expectedVersion < 1)) {
    errors.push({ field: 'expectedVersion', message: 'Invalid expectedVersion.' });
  }
  throwIfErrors(errors);
  return {
    batchId,
    movementType,
    quantity,
    direction,
    reason,
    idempotencyKey,
    expectedVersion,
  };
}
