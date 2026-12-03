import React, { useEffect, useState } from 'react';
import { LayoutShell } from '../components/LayoutShell';
import { useBatchSafe } from '../context/BatchSafeContext';
import {
  ApiError,
  createWorkspaceUser,
  updateUserRole,
  updateUserStatus,
  updateWorkspaceSettings,
} from '../lib/api';
import type { Role } from '../types/batchsafe';

export function SettingsPage() {
  const { bootstrap, navigate, refreshWorkspace } = useBatchSafe();

  const [wsName, setWsName] = useState('');
  const [wsLocation, setWsLocation] = useState('');
  const [alertWindow, setAlertWindow] = useState('30');

  // Invite user form
  const [showInvite, setShowInvite] = useState(false);
  const [invName, setInvName] = useState('');
  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<Role>('Staff');
  const [invPassword, setInvPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!bootstrap) return;
    setWsName(bootstrap.workspace.name);
    setWsLocation(bootstrap.workspace.location);
    setAlertWindow(String(bootstrap.workspace.expiryAlertWindowDays));
  }, [bootstrap]);

  if (!bootstrap) return null;

  const { workspace, users, currentUser } = bootstrap;

  if (currentUser.role !== 'Admin') {
    return (
      <LayoutShell
        title="Workspace Settings & Users"
        subtitle="Configure expiry alert windows, business timezone, and role-based access (Admin only)"
      >
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-8 text-center flex flex-col items-center gap-gutter-sm">
          <span className="material-symbols-outlined text-[32px] text-light-error dark:text-dark-error" aria-hidden="true">
            admin_panel_settings
          </span>
          <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            Administrator access required
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-md">
            Workspace settings, expiry thresholds, and user role administration are restricted to Administrators (NFR-SEC-02).
          </p>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="mt-2 px-4 py-2 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md"
          >
            Return to dashboard
          </button>
        </section>
      </LayoutShell>
    );
  }

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const days = Number(alertWindow);
    if (!wsName.trim()) {
      setFeedback({ kind: 'error', text: 'Business name is required.' });
      return;
    }
    if (!Number.isInteger(days) || days < 1 || days > 180) {
      setFeedback({ kind: 'error', text: 'Expiry alert window must be between 1 and 180 days.' });
      return;
    }
    setSubmitting(true);
    try {
      await updateWorkspaceSettings({
        name: wsName.trim(),
        location: wsLocation.trim() || 'India',
        expiryAlertWindowDays: days,
      });
      await refreshWorkspace();
      setFeedback({
        kind: 'success',
        text: 'Workspace settings saved. Expiry statuses and notifications recalculated.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to save workspace settings.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!invName.trim() || !invEmail.trim() || invPassword.length < 6) {
      setFeedback({
        kind: 'error',
        text: 'Name, valid email, and initial password (min 6 characters) are required.',
      });
      return;
    }
    setSubmitting(true);
    try {
      await createWorkspaceUser({
        name: invName.trim(),
        email: invEmail.trim(),
        role: invRole,
        password: invPassword,
      });
      await refreshWorkspace();
      setInvName('');
      setInvEmail('');
      setInvPassword('');
      setShowInvite(false);
      setFeedback({ kind: 'success', text: 'User provisioned into workspace and logged to audit trail.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to provision user.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (userId: string, nextStatus: 'Active' | 'Suspended') => {
    setFeedback(null);
    setSubmitting(true);
    try {
      await updateUserStatus(userId, nextStatus);
      await refreshWorkspace();
      setFeedback({
        kind: 'success',
        text: `User account ${nextStatus === 'Suspended' ? 'suspended (active sessions revoked)' : 'activated'}.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to update user status.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (userId: string, role: Role) => {
    setFeedback(null);
    setSubmitting(true);
    try {
      await updateUserRole(userId, role);
      await refreshWorkspace();
      setFeedback({ kind: 'success', text: `User role updated to ${role} and audit-logged.` });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Unable to update user role.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <LayoutShell
      title="Workspace Settings & Users"
      subtitle="Configure expiry alert windows, business timezone, and role-based access (Admin only)"
    >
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

      {/* Workspace Profile & Expiry Window (FR-ORG-01 to 03) */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-5 flex flex-col gap-gutter-md">
        <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
          Workspace Configuration
        </h2>
        <form onSubmit={(e) => void handleSaveSettings(e)} className="grid grid-cols-1 sm:grid-cols-4 gap-gutter-md items-end">
          <div className="flex flex-col gap-gutter-xs sm:col-span-2">
            <label htmlFor="ws-name" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Business name *
            </label>
            <input
              id="ws-name"
              type="text"
              value={wsName}
              onChange={(e) => setWsName(e.target.value)}
              required
              className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
            />
          </div>

          <div className="flex flex-col gap-gutter-xs">
            <label htmlFor="ws-loc" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Location
            </label>
            <input
              id="ws-loc"
              type="text"
              value={wsLocation}
              onChange={(e) => setWsLocation(e.target.value)}
              className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
            />
          </div>

          <div className="flex flex-col gap-gutter-xs">
            <label htmlFor="ws-window" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Expiry alert window (days) *
            </label>
            <input
              id="ws-window"
              type="number"
              min={1}
              max={180}
              value={alertWindow}
              onChange={(e) => setAlertWindow(e.target.value)}
              required
              className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md tabular-nums"
            />
          </div>

          <div className="flex flex-col gap-gutter-xs sm:col-span-2">
            <label htmlFor="ws-tz" className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
              Business timezone
            </label>
            <input
              id="ws-tz"
              type="text"
              value={workspace.timezone}
              readOnly
              className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant"
            />
          </div>

          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
            >
              Save settings
            </button>
          </div>
        </form>
      </section>

      {/* Invite User Panel */}
      {showInvite && (
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-primary rounded p-5 flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
              Provision Workspace User
            </h2>
            <button
              type="button"
              onClick={() => setShowInvite(false)}
              className="font-label text-label-md text-light-on-surface-variant hover:text-light-on-surface"
            >
              Cancel
            </button>
          </div>
          <form onSubmit={(e) => void handleInviteUser(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md items-end">
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="inv-name" className="font-label text-label-md">Full name *</label>
              <input
                id="inv-name"
                type="text"
                value={invName}
                onChange={(e) => setInvName(e.target.value)}
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="inv-email" className="font-label text-label-md">Email *</label>
              <input
                id="inv-email"
                type="email"
                value={invEmail}
                onChange={(e) => setInvEmail(e.target.value)}
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="inv-role" className="font-label text-label-md">Role *</label>
              <select
                id="inv-role"
                value={invRole}
                onChange={(e) => setInvRole(e.target.value as Role)}
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              >
                <option value="Admin">Admin</option>
                <option value="Manager">Manager</option>
                <option value="Staff">Staff</option>
                <option value="Auditor">Auditor</option>
              </select>
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="inv-pass" className="font-label text-label-md">Initial password *</label>
              <input
                id="inv-pass"
                type="password"
                minLength={6}
                value={invPassword}
                onChange={(e) => setInvPassword(e.target.value)}
                required
                className="px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-md"
              >
                Create user account
              </button>
            </div>
          </form>
        </section>
      )}

      {/* User & Role Management (FR-AUTH-05, FR-AUTH-06) */}
      <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded overflow-x-auto">
        <div className="p-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between">
          <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
            Workspace Users &amp; Roles
          </h2>
          <button
            type="button"
            onClick={() => setShowInvite((prev) => !prev)}
            className="px-3 py-1.5 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary font-label text-label-md hover:bg-light-surface-container-low"
          >
            {showInvite ? 'Close invite' : 'Invite user'}
          </button>
        </div>

        <table className="w-full text-left border-collapse">
          <thead className="bg-light-surface-container-low dark:bg-dark-surface-container-low border-b border-light-outline-variant dark:border-dark-outline-variant">
            <tr>
              <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Name &amp; Email
              </th>
              <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Role
              </th>
              <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Status
              </th>
              <th scope="col" className="px-4 py-3 font-label text-label-md text-light-on-surface-variant dark:text-dark-on-surface-variant text-right">
                Action
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
            {users.map((u) => {
              const isSuspended = u.status === 'Suspended';
              return (
                <tr key={u.id} className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high">
                  <td className="px-4 py-3">
                    <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface">
                      {u.name}
                    </p>
                    <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {u.email}
                    </p>
                  </td>
                  <td className="px-4 py-3 font-label text-label-md">
                    {u.isOwner ? (
                      <span>{u.role}</span>
                    ) : (
                      <select
                        aria-label={`Role for ${u.name}`}
                        value={u.role}
                        disabled={submitting}
                        onChange={(e) => void handleRoleChange(u.id, e.target.value as Role)}
                        className="px-2.5 py-1 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-sm font-label"
                      >
                        <option value="Admin">Admin</option>
                        <option value="Manager">Manager</option>
                        <option value="Staff">Staff</option>
                        <option value="Auditor">Auditor</option>
                      </select>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-xs font-label text-label-sm ${
                        isSuspended
                          ? 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container'
                          : 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
                      }`}
                    >
                      {u.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {u.isOwner ? (
                      <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Owner
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          void handleToggleStatus(u.id, isSuspended ? 'Active' : 'Suspended')
                        }
                        className={`font-label text-label-sm hover:underline ${
                          isSuspended
                            ? 'text-light-secondary dark:text-dark-secondary'
                            : 'text-light-error dark:text-dark-error'
                        }`}
                      >
                        {isSuspended ? 'Activate' : 'Suspend'}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </LayoutShell>
  );
}
