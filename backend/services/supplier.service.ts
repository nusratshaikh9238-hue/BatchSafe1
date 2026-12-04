import crypto from 'crypto';
import type { Supplier } from '../models/schemas.ts';
import type { DataStore } from '../repositories/interfaces.ts';
import type { PageRequest } from '../repositories/interfaces.ts';
import { NotFoundError } from '../utils/errors.ts';
import { recordAuditEvent } from './audit.service.ts';
import type { AuthContext } from './auth.service.ts';

export async function listSuppliers(
  store: DataStore,
  workspaceId: string,
  filters: { search?: string; categoryTag?: string; status?: string } = {},
): Promise<Supplier[]> {
  const suppliers = await store.suppliers.listByWorkspace(workspaceId);
  const q = filters.search?.trim().toLowerCase() ?? '';
  return suppliers.filter((s) => {
    if (filters.status && s.status !== filters.status) return false;
    if (
      filters.categoryTag &&
      s.categoryTag.toLowerCase() !== filters.categoryTag.toLowerCase()
    ) {
      return false;
    }
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) ||
      s.categoryTag.toLowerCase().includes(q) ||
      (s.contactName?.toLowerCase().includes(q) ?? false)
    );
  });
}

export async function listSuppliersPage(
  store: DataStore,
  workspaceId: string,
  filters: { search?: string; categoryTag?: string; status?: string },
  page: PageRequest,
) {
  return store.suppliers.listPageByWorkspace(workspaceId, filters, page);
}

async function createSupplierInTransaction(
  store: DataStore,
  auth: AuthContext,
  input: {
    name: string;
    categoryTag: string;
    contactName?: string;
    contactPhone?: string;
  },
): Promise<Supplier> {
  const supplier: Supplier = {
    id: `sup_${crypto.randomUUID().slice(0, 8)}`,
    workspaceId: auth.workspace.id,
    name: input.name,
    categoryTag: input.categoryTag,
    contactName: input.contactName,
    contactPhone: input.contactPhone,
    status: 'active',
    createdAt: new Date().toISOString(),
  };
  await store.suppliers.insert(supplier);

  await recordAuditEvent(store, {
    workspaceId: auth.workspace.id,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'SUPPLIER_CREATED',
    affectedEntity: supplier.name,
    beforeAfter: `Tag: ${supplier.categoryTag}`,
    outcome: 'success',
  });

  return supplier;
}

export async function createSupplier(
  store: DataStore,
  auth: AuthContext,
  input: Parameters<typeof createSupplierInTransaction>[2],
): ReturnType<typeof createSupplierInTransaction> {
  return store.transaction((transactionStore) => createSupplierInTransaction(transactionStore, auth, input));
}

async function updateSupplierInTransaction(
  store: DataStore,
  auth: AuthContext,
  id: string,
  input: {
    name?: string;
    categoryTag?: string;
    contactName?: string;
    contactPhone?: string;
    status?: 'active' | 'archived';
  },
): Promise<Supplier> {
  const existing = await store.suppliers.findByIdAndWorkspace(id, auth.workspace.id);
  if (!existing) {
    throw new NotFoundError('Supplier not found.');
  }

  const updated = await store.suppliers.update(id, auth.workspace.id, {
    name: input.name ?? existing.name,
    categoryTag: input.categoryTag || existing.categoryTag,
    contactName: input.contactName ?? existing.contactName,
    contactPhone: input.contactPhone ?? existing.contactPhone,
    status: input.status ?? existing.status,
  });
  if (!updated) throw new NotFoundError('Supplier not found.');

  await recordAuditEvent(store, {
    workspaceId: auth.workspace.id,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'SUPPLIER_UPDATED',
    affectedEntity: updated.name,
    beforeAfter: 'Updated supplier contact/details',
    outcome: 'success',
  });

  return updated;
}

export async function updateSupplier(
  store: DataStore,
  auth: AuthContext,
  id: string,
  input: Parameters<typeof updateSupplierInTransaction>[3],
): ReturnType<typeof updateSupplierInTransaction> {
  return store.transaction((transactionStore) => updateSupplierInTransaction(transactionStore, auth, id, input));
}
