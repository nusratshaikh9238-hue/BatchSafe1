import crypto from 'crypto';
import type { Product } from '../models/schemas.ts';
import type { DataStore } from '../repositories/interfaces.ts';
import type { PageRequest } from '../repositories/interfaces.ts';
import { ConflictError, NotFoundError } from '../utils/errors.ts';
import { recordAuditEvent } from './audit.service.ts';
import type { AuthContext } from './auth.service.ts';

export async function listProducts(
  store: DataStore,
  workspaceId: string,
  filters: { search?: string; category?: string; status?: string } = {},
): Promise<Product[]> {
  const products = await store.products.listByWorkspace(workspaceId);
  const q = filters.search?.trim().toLowerCase() ?? '';
  return products.filter((p) => {
    if (filters.status && p.status !== filters.status) return false;
    if (filters.category && p.category.toLowerCase() !== filters.category.toLowerCase()) return false;
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  });
}

export async function listProductsPage(
  store: DataStore,
  workspaceId: string,
  filters: { search?: string; category?: string; status?: string },
  page: PageRequest,
) {
  return store.products.listPageByWorkspace(workspaceId, filters, page);
}

async function createProductInTransaction(
  store: DataStore,
  auth: AuthContext,
  input: { name: string; category: string; sku: string; unit: string; description?: string },
): Promise<Product> {
  const sku = input.sku || `SKU-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const duplicate = await store.products.findDuplicateInWorkspace(
    auth.workspace.id,
    sku.toLowerCase(),
    input.name.toLowerCase(),
  );
  if (duplicate) {
    throw new ConflictError('A product with this name or SKU already exists in this workspace.');
  }

  const product: Product = {
    id: `prod_${crypto.randomUUID().slice(0, 8)}`,
    workspaceId: auth.workspace.id,
    name: input.name,
    sku,
    category: input.category,
    unit: input.unit,
    description: input.description,
    status: 'active',
    createdAt: new Date().toISOString(),
  };
  await store.products.insert(product);

  await recordAuditEvent(store, {
    workspaceId: auth.workspace.id,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'PRODUCT_CREATED',
    affectedEntity: `${product.name} (${product.sku})`,
    beforeAfter: `Category: ${product.category}`,
    outcome: 'success',
  });

  return product;
}

export async function createProduct(
  store: DataStore,
  auth: AuthContext,
  input: Parameters<typeof createProductInTransaction>[2],
): ReturnType<typeof createProductInTransaction> {
  return store.transaction((transactionStore) => createProductInTransaction(transactionStore, auth, input));
}

async function updateProductInTransaction(
  store: DataStore,
  auth: AuthContext,
  id: string,
  input: { name?: string; category?: string; unit?: string; status?: 'active' | 'archived' },
): Promise<Product> {
  const existing = await store.products.findByIdAndWorkspace(id, auth.workspace.id);
  if (!existing) {
    throw new NotFoundError('Product not found in this workspace.');
  }

  const nextName = input.name || existing.name;
  const nextCategory = input.category || existing.category;
  const nextUnit = input.unit || existing.unit;
  const nextStatus = input.status ?? existing.status;
  const duplicate = await store.products.findDuplicateInWorkspace(
    auth.workspace.id,
    existing.sku.toLowerCase(),
    nextName.toLowerCase(),
  );
  if (duplicate && duplicate.id !== existing.id) {
    throw new ConflictError('A product with this name or SKU already exists in this workspace.');
  }
  const prev = `${existing.name} · ${existing.category} · ${existing.status}`;

  const updated = await store.products.update(id, auth.workspace.id, {
    name: nextName,
    category: nextCategory,
    unit: nextUnit,
    status: nextStatus,
  });
  if (!updated) throw new NotFoundError('Product not found in this workspace.');

  await recordAuditEvent(store, {
    workspaceId: auth.workspace.id,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'PRODUCT_UPDATED',
    affectedEntity: `${updated.name} (${updated.sku})`,
    beforeAfter: `${prev} → ${nextName} · ${nextCategory} · ${nextStatus}`,
    outcome: 'success',
  });

  return updated;
}

export async function updateProduct(
  store: DataStore,
  auth: AuthContext,
  id: string,
  input: Parameters<typeof updateProductInTransaction>[3],
): ReturnType<typeof updateProductInTransaction> {
  return store.transaction((transactionStore) => updateProductInTransaction(transactionStore, auth, id, input));
}

async function deleteProductInTransaction(
  store: DataStore,
  auth: AuthContext,
  id: string,
): Promise<void> {
  const product = await store.products.findByIdAndWorkspace(id, auth.workspace.id);
  if (!product) {
    throw new NotFoundError('Product not found in this workspace.');
  }
  const hasLinkedBatches = await store.batches.existsForProduct(auth.workspace.id, product.id);
  if (hasLinkedBatches) {
    throw new ConflictError(
      'Cannot delete a product with linked batch stock or history (FR-PROD-04). Archive it instead to preserve traceability.',
    );
  }
  await store.products.deleteByIdAndWorkspace(id, auth.workspace.id);
  await recordAuditEvent(store, {
    workspaceId: auth.workspace.id,
    actorId: auth.user.id,
    actorName: auth.user.name,
    actorRole: auth.membership.role,
    action: 'PRODUCT_DELETED',
    affectedEntity: `${product.name} (${product.sku})`,
    beforeAfter: 'Removed unused catalogue item',
    outcome: 'success',
  });
}

export async function deleteProduct(
  store: DataStore,
  auth: AuthContext,
  id: string,
): ReturnType<typeof deleteProductInTransaction> {
  return store.transaction((transactionStore) => deleteProductInTransaction(transactionStore, auth, id));
}
