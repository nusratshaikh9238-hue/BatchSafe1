import React, { useMemo, useState } from 'react';
import { LayoutShell } from '../components/LayoutShell';
import { useBatchSafe } from '../context/BatchSafeContext';
import { ApiError, createProduct, deleteProduct, updateProduct } from '../lib/api';
import { formatDate } from '../lib/format';
import type { Product } from '../types/batchsafe';

const DEFAULT_CATEGORIES = [
  'Pharmacy & OTC',
  'Dairy & Cold Chain',
  'Packaged Grocery',
  'Beverages',
];

export function ProductsPage() {
  const { bootstrap, navigate, refreshWorkspace } = useBatchSafe();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [showAddForm, setShowAddForm] = useState(false);

  // Create form state
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Pharmacy & OTC');
  const [sku, setSku] = useState('');
  const [unit, setUnit] = useState('strips');
  const [description, setDescription] = useState('');

  // Edit / Delete inline state
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editUnit, setEditUnit] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const products = bootstrap?.products ?? [];
  const batches = bootstrap?.batches ?? [];

  const categories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const p of products) set.add(p.category);
    return Array.from(set);
  }, [products]);

  const enrichedProducts = useMemo(() => {
    return products.map((product) => {
      const prodBatches = batches.filter((b) => b.productId === product.id);
      const activeBatches = prodBatches.filter((b) => b.quantity > 0 && b.status === 'active');
      const totalOnHand = activeBatches.reduce((sum, b) => sum + b.quantity, 0);
      const recalledCount = activeBatches.filter((b) => b.isRecalled).length;
      const eligibleSorted = activeBatches
        .filter((b) => b.eligibleForFefo)
        .sort((a, b) => (a.expiryDate ?? '').localeCompare(b.expiryDate ?? ''));
      const earliestEligible = eligibleSorted[0] ?? null;

      return {
        product,
        activeBatchCount: activeBatches.length,
        totalOnHand,
        recalledCount,
        eligibleCount: eligibleSorted.length,
        earliestEligible,
      };
    });
  }, [products, batches]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedProducts.filter(({ product }) => {
      if (categoryFilter !== 'all' && product.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        product.name.toLowerCase().includes(q) ||
        product.sku.toLowerCase().includes(q) ||
        product.category.toLowerCase().includes(q)
      );
    });
  }, [enrichedProducts, search, categoryFilter]);

  if (!bootstrap) return null;

  const { currentUser } = bootstrap;
  const canManageProducts = currentUser.role === 'Admin' || currentUser.role === 'Manager';

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!name.trim()) {
      setFeedback({ kind: 'error', text: 'Product name is required.' });
      return;
    }
    setSubmitting(true);
    try {
      await createProduct({
        name: name.trim(),
        category,
        sku: sku.trim() || undefined,
        unit: unit.trim() || 'units',
        description: description.trim() || undefined,
      });
      await refreshWorkspace();
      setName('');
      setSku('');
      setDescription('');
      setShowAddForm(false);
      setFeedback({ kind: 'success', text: 'Product created and added to workspace catalogue.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to create product.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = (prod: Product) => {
    setEditingProduct(prod);
    setEditName(prod.name);
    setEditCategory(prod.category);
    setEditUnit(prod.unit);
    setConfirmDeleteId(null);
    setFeedback(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await updateProduct(editingProduct.id, {
        name: editName.trim(),
        category: editCategory,
        unit: editUnit.trim(),
      });
      await refreshWorkspace();
      setEditingProduct(null);
      setFeedback({ kind: 'success', text: 'Product updated while preserving linked batch history.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to update product.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleArchive = async (prod: Product) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const nextStatus = prod.status === 'active' ? 'archived' : 'active';
      await updateProduct(prod.id, { status: nextStatus });
      await refreshWorkspace();
      setFeedback({
        kind: 'success',
        text: `${prod.name} marked as ${nextStatus}. Existing batches remain traceable.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to update product status.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setSubmitting(true);
    setFeedback(null);
    try {
      await deleteProduct(id);
      await refreshWorkspace();
      setConfirmDeleteId(null);
      setFeedback({ kind: 'success', text: 'Unused product deleted from catalogue.' });
    } catch (err) {
      setConfirmDeleteId(null);
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to delete product.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const activeProductsCount = products.filter((p) => p.status === 'active').length;

  return (
    <LayoutShell
      title="Product Catalogue"
      subtitle={`${activeProductsCount} active products · Aggregate on-hand derived from individual batches`}
    >
      {/* Toolbar & Add Product Action */}
      <section className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <div className="relative w-full sm:w-72">
            <span
              className="material-symbols-outlined text-[18px] text-light-outline dark:text-dark-outline absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            >
              search
            </span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product name or SKU..."
              aria-label="Search product name or SKU"
              className="w-full pl-9 pr-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary"
            />
          </div>
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
          >
            <option value="all">All categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        {canManageProducts && (
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-gutter-sm px-4 py-2 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary font-label text-label-md hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              add_box
            </span>
            <span>{showAddForm ? 'Close form' : 'Add product'}</span>
          </button>
        )}
      </section>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-sm border font-body text-body-sm ${
            feedback.kind === 'error'
              ? 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container border-light-error/40'
              : 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container border-light-secondary/40'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Collapsible Create Product Form (FR-PROD-01) */}
      {showAddForm && canManageProducts && (
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Create New Product
            </h2>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface font-label text-label-md"
            >
              Cancel
            </button>
          </div>
          <form onSubmit={(e) => void handleCreate(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="prod-name" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Product name *
              </label>
              <input
                id="prod-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Paracetamol 500mg"
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="prod-cat" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Category *
              </label>
              <select
                id="prod-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              >
                {DEFAULT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="prod-sku" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                SKU / Identifier
              </label>
              <input
                id="prod-sku"
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="Optional internal code"
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md font-mono text-light-on-surface dark:text-dark-on-surface"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="prod-unit" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Unit of measure *
              </label>
              <input
                id="prod-unit"
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="e.g., strips, tubs, packs"
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex flex-col gap-gutter-xs">
              <label htmlFor="prod-desc" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Description (optional)
              </label>
              <input
                id="prod-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Storage notes or pack specification"
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-end gap-gutter-sm">
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
              >
                {submitting ? 'Saving...' : 'Save product'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Edit Product Panel (FR-PROD-02) */}
      {editingProduct && canManageProducts && (
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Edit Product · {editingProduct.sku}
            </h2>
            <button
              type="button"
              onClick={() => setEditingProduct(null)}
              className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface font-label text-label-md"
            >
              Cancel
            </button>
          </div>
          <form onSubmit={(e) => void handleSaveEdit(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md items-end">
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="edit-prod-name" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Product name *
              </label>
              <input
                id="edit-prod-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="edit-prod-cat" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Category *
              </label>
              <select
                id="edit-prod-cat"
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="edit-prod-unit" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Unit *
              </label>
              <input
                id="edit-prod-unit"
                type="text"
                value={editUnit}
                onChange={(e) => setEditUnit(e.target.value)}
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface"
              />
            </div>
            <div className="sm:col-span-3 flex justify-end gap-gutter-sm">
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
              >
                Save changes
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Product Catalogue Table */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded overflow-x-auto">
        {filteredProducts.length > 0 ? (
          <table className="w-full text-left border-collapse">
            <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
              <tr>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Product &amp; SKU
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Category
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right whitespace-nowrap">
                  Active Batches
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right whitespace-nowrap">
                  Total On-Hand
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                  Earliest Eligible Expiry
                </th>
                <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right whitespace-nowrap">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
              {filteredProducts.map(
                ({ product, activeBatchCount, totalOnHand, recalledCount, eligibleCount, earliestEligible }) => {
                  const isSoon =
                    earliestEligible?.daysRemaining !== null &&
                    earliestEligible?.daysRemaining !== undefined &&
                    earliestEligible.daysRemaining <= 7;

                  return (
                    <tr
                      key={product.id}
                      className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high transition-colors duration-state-change"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <p className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
                            {product.name}
                          </p>
                          {product.status === 'archived' && (
                            <span className="px-2 py-0.5 rounded-xs bg-light-surface-variant dark:bg-dark-surface-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm">
                              Archived
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-mono-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {product.sku}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant whitespace-nowrap">
                        {product.category}
                      </td>
                      <td className="px-4 py-3.5 text-right font-body text-body-md tabular-nums">
                        {activeBatchCount}
                      </td>
                      <td className="px-4 py-3.5 text-right font-body text-body-md tabular-nums whitespace-nowrap">
                        {totalOnHand} {product.unit}
                      </td>
                      <td className="px-4 py-3.5 font-body text-body-md tabular-nums whitespace-nowrap">
                        {recalledCount > 0 ? (
                          <span className="text-light-error dark:text-dark-error">
                            {recalledCount} lot{recalledCount === 1 ? '' : 's'} recalled · {eligibleCount} eligible
                          </span>
                        ) : earliestEligible ? (
                          <span className={isSoon ? 'text-warning' : 'text-light-on-surface dark:text-dark-on-surface'}>
                            {formatDate(earliestEligible.expiryDate)} ({earliestEligible.daysRemaining}d)
                          </span>
                        ) : (
                          <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            No eligible stock
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => navigate('/batches', { batchFilterProductId: product.id })}
                            className="px-3 py-1.5 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary font-label text-label-md hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high"
                          >
                            View batches
                          </button>
                          {canManageProducts && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleStartEdit(product)}
                                className="px-2.5 py-1.5 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm hover:bg-light-surface-container"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleArchive(product)}
                                className="px-2.5 py-1.5 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant font-label text-label-sm hover:bg-light-surface-container"
                              >
                                {product.status === 'active' ? 'Archive' : 'Restore'}
                              </button>
                              {confirmDeleteId === product.id ? (
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(product.id)}
                                  className="px-2.5 py-1.5 rounded-sm bg-light-error text-light-on-error font-label text-label-sm"
                                >
                                  Confirm delete
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(product.id)}
                                  className="px-2.5 py-1.5 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant text-light-error dark:text-dark-error font-label text-label-sm hover:bg-light-error-container/40"
                                >
                                  Delete
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                },
              )}
            </tbody>
          </table>
        ) : (
          <div className="p-8 text-center">
            <p className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
              No matching products found
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
              Clear your search filter or add a new product to the catalogue.
            </p>
          </div>
        )}
      </section>
    </LayoutShell>
  );
}
