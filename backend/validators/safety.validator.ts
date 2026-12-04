import type { WastageReason } from '../models/schemas.ts';
import type { FieldError } from '../utils/errors.ts';
import { asTrimmedString } from '../utils/sanitize.ts';
import {
  asBodyObject,
  requireIsoDate,
  requirePositiveInt,
  requireString,
  throwIfErrors,
  VALID_WASTAGE_REASONS,
} from './common.ts';

export function parseCreateRecallBody(raw: unknown) {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const reference = requireString(
    body,
    'reference',
    80,
    'Source reference, valid notice date, and at least one affected batch are required.',
    errors,
  );
  const noticeDate = requireIsoDate(
    body,
    'noticeDate',
    'Source reference, valid notice date, and at least one affected batch are required.',
    errors,
  );
  const description = asTrimmedString(body.description, 300);
  const rawIds = Array.isArray(body.affectedBatchIds)
    ? body.affectedBatchIds
    : body.batchId
      ? [body.batchId]
      : [];
  const affectedBatchIds = Array.from(
    new Set(rawIds.map((id: unknown) => asTrimmedString(id, 60)).filter(Boolean)),
  );
  if (affectedBatchIds.length === 0) {
    errors.push({
      field: 'affectedBatchIds',
      message: 'Source reference, valid notice date, and at least one affected batch are required.',
    });
  }
  throwIfErrors(
    errors,
    'Source reference, valid notice date, and at least one affected batch are required.',
  );
  return { reference, noticeDate, description, affectedBatchIds };
}

export function parseResolveRecallBody(raw: unknown) {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const resolutionNote = requireString(
    body,
    'resolutionNote',
    300,
    'Resolution details are required before closing a recall.',
    errors,
  );
  throwIfErrors(errors);
  return { resolutionNote };
}

export function parseCreateWastageBody(raw: unknown) {
  const body = asBodyObject(raw);
  const errors: FieldError[] = [];
  const batchId = asTrimmedString(body.batchId, 60);
  const reason = body.reason as WastageReason;
  if (!batchId || !VALID_WASTAGE_REASONS.includes(reason)) {
    errors.push({ field: 'reason', message: 'Valid batch and disposal reason are required.' });
  }
  const quantity = requirePositiveInt(
    body,
    'quantity',
    'Disposed quantity must be a positive whole number.',
    errors,
  );
  const notes = asTrimmedString(body.notes, 200) || undefined;
  const idempotencyKey = asTrimmedString(body.idempotencyKey, 80) || undefined;
  throwIfErrors(errors);
  return { batchId, quantity, reason, notes, idempotencyKey };
}
