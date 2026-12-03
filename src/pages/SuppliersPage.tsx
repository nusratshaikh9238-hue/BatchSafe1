import React, { useMemo, useState } from 'react';
import { LayoutShell } from '../components/LayoutShell';
import { useBatchSafe } from '../context/BatchSafeContext';
import { ApiError, createSupplier, updateSupplier } from '../lib/api';
import type { Supplier } from '../types/batchsafe';

export function SuppliersPage() {
  const { bootstrap, navigate, refreshWorkspace } = useBatchSafe();
  const [search, setSearch] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  // Create form
  const [name, setName] = useState('');
  const [categoryTag, setCategoryTag] = useState('Pharma');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  // Edit form
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [editName, setEditName] = useState('');
  const [editTag, setEditTag] = useState('');
  const [editContactName, setEditContactName] = useState('');
  const [editContactPhone, setEditContactPhone] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const suppliers = bootstrap?.suppliers ?? [];
  const batches = bootstrap?.batches ?? [];

  const supplierCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers
      .filter((s) => {
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.categoryTag.toLowerCase().includes(q) ||
          (s.contactName ?? '').toLowerCase().includes(q)
        );
      })
      .map((supplier) => {
        const linked = batches.filter((b) => b.supplierId === supplier.id);
        const activeCount = linked.filter((b) => b.quantity > 0 && b.status === 'active').length;
        const recalledCount = linked.filter((b) => b.isRecalled).length;
        const expiringSoon7d = linked.filter(
          (b) =>
            b.quantity > 0 &&
            !b.isRecalled &&
            b.daysRemaining !== null &&
            b.daysRemaining >= 0 &&
            b.daysRemaining <= 7,
        ).length;
        return { supplier, activeCount, recalledCount, expiringSoon7d };
      });
  }, [suppliers, batches, search]);

  if (!bootstrap) return null;

  const { currentUser } = bootstrap;
  const canManage = currentUser.role === 'Admin' || currentUser.role === 'Manager';

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!name.trim()) {
      setFeedback({ kind: 'error', text: 'Supplier name is required.' });
      return;
    }
    setSubmitting(true);
    try {
      await createSupplier({
        name: name.trim(),
        categoryTag: categoryTag.trim() || 'General',
        contactName: contactName.trim() || undefined,
        contactPhone: contactPhone.trim() || undefined,
      });
      await refreshWorkspace();
      setName('');
      setContactName('');
      setContactPhone('');
      setShowAddForm(false);
      setFeedback({ kind: 'success', text: 'Supplier created and linked to workspace.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to create supplier.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEdit = (sup: Supplier) => {
    setEditing(sup);
    setEditName(sup.name);
    setEditTag(sup.categoryTag);
    setEditContactName(sup.contactName ?? '');
    setEditContactPhone(sup.contactPhone ?? '');
    setFeedback(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await updateSupplier(editing.id, {
        name: editName.trim(),
        categoryTag: editTag.trim() || 'General',
        contactName: editContactName.trim() || undefined,
        contactPhone: editContactPhone.trim() || undefined,
      });
      await refreshWorkspace();
      setEditing(null);
      setFeedback({ kind: 'success', text: 'Supplier record updated.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to update supplier.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <LayoutShell
      title="Suppliers Directory"
      subtitle={`${suppliers.length} active vendors linked to workspace batches`}
    >
      {/* Toolbar */}
      <section className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div className="relative w-full sm:w-80">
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
            placeholder="Search supplier name, tag, or contact..."
            aria-label="Search suppliers"
            className="w-full pl-9 pr-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-body-md text-light-on-surface dark:text-dark-on-surface"
          />
        </div>

        {canManage && (
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-gutter-sm px-4 py-2 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary font-label text-label-md hover:bg-light-surface-container-low"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              add_business
            </span>
            <span>{showAddForm ? 'Close form' : 'Add supplier'}</span>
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

      {showAddForm && canManage && (
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Add Supplier Record
            </h2>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface"
            >
              Cancel
            </button>
          </div>
          <form onSubmit={(e) => void handleCreate(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md items-end">
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="sup-name" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Supplier name *
              </label>
              <input
                id="sup-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Apollo Wholesale"
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="sup-tag" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Category tag
              </label>
              <input
                id="sup-tag"
                type="text"
                value={categoryTag}
                onChange={(e) => setCategoryTag(e.target.value)}
                placeholder="Pharma, Cold Chain, Grocery..."
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="sup-contact" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Contact name (optional)
              </label>
              <input
                id="sup-contact"
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Leave blank if unavailable"
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="sup-phone" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Phone (optional)
              </label>
              <input
                id="sup-phone"
                type="text"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+91 ..."
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:bg-light-primary-container"
              >
                {submitting ? 'Saving...' : 'Save supplier'}
              </button>
            </div>
          </form>
        </section>
      )}

      {editing && canManage && (
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-primary rounded p-5 flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Edit Supplier · {editing.name}
            </h2>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface"
            >
              Cancel
            </button>
          </div>
          <form onSubmit={(e) => void handleSaveEdit(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md items-end">
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="edit-sup-name" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Supplier name *
              </label>
              <input
                id="edit-sup-name"
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="edit-sup-tag" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Category tag
              </label>
              <input
                id="edit-sup-tag"
                type="text"
                value={editTag}
                onChange={(e) => setEditTag(e.target.value)}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="edit-sup-contact" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Contact name
              </label>
              <input
                id="edit-sup-contact"
                type="text"
                value={editContactName}
                onChange={(e) => setEditContactName(e.target.value)}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="edit-sup-phone" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                Contact phone
              </label>
              <input
                id="edit-sup-phone"
                type="text"
                value={editContactPhone}
                onChange={(e) => setEditContactPhone(e.target.value)}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:bg-light-primary-container"
              >
                Save changes
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Supplier Cards Grid */}
      {supplierCards.length > 0 ? (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter-md">
          {supplierCards.map(({ supplier, activeCount, recalledCount, expiringSoon7d }) => {
            const hasContact = Boolean(supplier.contactName || supplier.contactPhone);
            const contactLine = hasContact
              ? [supplier.contactName, supplier.contactPhone].filter(Boolean).join(' · ')
              : 'Unavailable (optional field blank)';
            const isPharma = supplier.categoryTag.toLowerCase().includes('pharma');

            return (
              <article
                key={supplier.id}
                className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col justify-between gap-gutter-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-gutter-sm">
                    <h2 className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
                      {supplier.name}
                    </h2>
                    <span
                      className={`font-label text-label-sm px-2 py-0.5 rounded-xs shrink-0 ${
                        isPharma
                          ? 'text-light-on-secondary-container dark:text-dark-on-secondary-container bg-light-secondary-container dark:bg-dark-secondary-container'
                          : 'text-light-on-surface-variant dark:text-dark-on-surface-variant bg-light-surface-container dark:bg-dark-surface-container-high'
                      }`}
                    >
                      {supplier.categoryTag}
                    </span>
                  </div>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                    Contact: {contactLine}
                  </p>
                  <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-2 tabular-nums">
                    {activeCount} active batch{activeCount === 1 ? '' : 'es'} ·{' '}
                    {recalledCount > 0
                      ? `${recalledCount} recalled lot${recalledCount === 1 ? '' : 's'}`
                      : expiringSoon7d > 0
                        ? `${expiringSoon7d} expiring ≤7d`
                        : '0 recalls'}
                  </p>
                </div>

                <footer className="pt-3 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('/batches', { batchFilterSupplierId: supplier.id })}
                    className="font-label text-label-md text-light-primary dark:text-dark-primary hover:underline"
                  >
                    View linked batches
                  </button>
                  <div className="flex items-center gap-3">
                    {recalledCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => navigate('/recalls')}
                        className="font-label text-label-sm text-light-error dark:text-dark-error hover:underline"
                      >
                        {recalledCount} active recall{recalledCount === 1 ? '' : 's'}
                      </button>
                    ) : (
                      <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        0 recalls
                      </span>
                    )}
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => handleStartEdit(supplier)}
                        className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-primary"
                      >
                        Edit
                      </button>
                    )}
                  </div>
                </footer>
              </article>
            );
          })}
        </section>
      ) : (
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-8 text-center">
          <p className="font-label text-label-lg text-light-on-surface dark:text-dark-on-surface">
            No matching suppliers found
          </p>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            Adjust your search query or add a new vendor record.
          </p>
        </section>
      )}
    </LayoutShell>
  );
}
