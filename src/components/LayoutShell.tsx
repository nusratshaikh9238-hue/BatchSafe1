import React, { useState } from 'react';
import { type RouteKey, useBatchSafe } from '../context/BatchSafeContext';
import { getInitials, getRoleDisplayLabel } from '../lib/format';

interface LayoutShellProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

export function LayoutShell({ title, subtitle, children }: LayoutShellProps) {
  const { route, navigate, bootstrap, signOut, darkMode, toggleDarkMode } = useBatchSafe();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  if (!bootstrap) return null;

  const { workspace, currentUser, summary } = bootstrap;
  const canRecordMovement = currentUser.role !== 'Auditor';
  const canReceiveBatch = currentUser.role !== 'Auditor';
  const showAuditLink = currentUser.role !== 'Staff';
  const showSettingsLink = currentUser.role === 'Admin';

  const handleNav = (target: RouteKey) => {
    setSidebarOpen(false);
    navigate(target);
  };

  const navLinkClass = (target: RouteKey) =>
    route === target
      ? 'flex items-center justify-between gap-gutter-sm px-3 py-2 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary font-label text-label-lg w-full text-left'
      : 'flex items-center justify-between gap-gutter-sm px-3 py-2 rounded-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-on-surface dark:hover:text-dark-on-surface font-label text-label-lg transition-colors duration-state-change w-full text-left';

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface font-body antialiased">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-light-inverse-surface/40 z-30 lg:hidden"
          aria-hidden="true"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Collapsible Left Navigation Rail */}
      <aside
        aria-label="Sidebar"
        className={`fixed lg:static inset-y-0 left-0 z-40 w-64 shrink-0 bg-light-surface-container-low dark:bg-dark-surface-container-low border-r border-light-outline-variant dark:border-dark-outline-variant min-h-screen flex flex-col justify-between transform transition-transform duration-surface-enter ease-surface-enter ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col gap-gutter-md p-4">
          {/* Brand Header */}
          <div className="flex items-center justify-between gap-gutter-sm px-2 py-1">
            <div className="flex items-center gap-gutter-sm">
              <div className="w-8 h-8 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  inventory_2
                </span>
              </div>
              <div>
                <span className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface block leading-tight">
                  BatchSafe
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant block">
                  Expiry &amp; Recall Ledger
                </span>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setSidebarOpen(false)}
              className="lg:hidden p-1.5 rounded-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                close
              </span>
            </button>
          </div>

          {/* Workspace Selector Badge */}
          <div className="px-3 py-2.5 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-gutter-sm">
            <div className="min-w-0">
              <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface truncate">
                {workspace.name}
              </p>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {workspace.location} · Single Workspace
              </p>
            </div>
            <span
              className="material-symbols-outlined text-[18px] text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0"
              aria-hidden="true"
            >
              storefront
            </span>
          </div>

          {/* Primary Navigation (PRD Section 13.1) */}
          <nav aria-label="Workspace navigation" className="flex flex-col gap-1">
            <button
              type="button"
              onClick={() => handleNav('/dashboard')}
              aria-current={route === '/dashboard' ? 'page' : undefined}
              className={navLinkClass('/dashboard')}
            >
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  dashboard
                </span>
                <span>Dashboard</span>
              </span>
            </button>

            <div className="pt-3 pb-1 px-3">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-wider">
                Inventory
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleNav('/products')}
              aria-current={route === '/products' ? 'page' : undefined}
              className={navLinkClass('/products')}
            >
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  category
                </span>
                <span>Products</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleNav('/batches')}
              aria-current={route === '/batches' ? 'page' : undefined}
              className={navLinkClass('/batches')}
            >
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  qr_code_2
                </span>
                <span>Batches</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleNav('/suppliers')}
              aria-current={route === '/suppliers' ? 'page' : undefined}
              className={navLinkClass('/suppliers')}
            >
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  local_shipping
                </span>
                <span>Suppliers</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleNav('/stock-movements')}
              aria-current={route === '/stock-movements' ? 'page' : undefined}
              className={navLinkClass('/stock-movements')}
            >
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  swap_horiz
                </span>
                <span>Stock movements</span>
              </span>
            </button>

            <div className="pt-3 pb-1 px-3">
              <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant uppercase tracking-wider">
                Safety &amp; Compliance
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleNav('/expiry-fefo')}
              aria-current={route === '/expiry-fefo' ? 'page' : undefined}
              className={navLinkClass('/expiry-fefo')}
            >
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  event_upcoming
                </span>
                <span>Expiry &amp; FEFO</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleNav('/recalls')}
              aria-current={route === '/recalls' ? 'page' : undefined}
              className={navLinkClass('/recalls')}
            >
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  gpp_bad
                </span>
                <span>Recalls</span>
              </span>
              {summary.activeRecallsBadgeCount > 0 && (
                <span
                  role="status"
                  className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-light-error text-light-on-error font-label text-label-sm tabular-nums"
                >
                  {summary.activeRecallsBadgeCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNav('/wastage')}
              aria-current={route === '/wastage' ? 'page' : undefined}
              className={navLinkClass('/wastage')}
            >
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  delete_sweep
                </span>
                <span>Wastage</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleNav('/reports')}
              aria-current={route === '/reports' ? 'page' : undefined}
              className={navLinkClass('/reports')}
            >
              <span className="flex items-center gap-gutter-sm">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  analytics
                </span>
                <span>Reports</span>
              </span>
            </button>

            {showAuditLink && (
              <button
                type="button"
                onClick={() => handleNav('/activity-history')}
                aria-current={route === '/activity-history' ? 'page' : undefined}
                className={navLinkClass('/activity-history')}
              >
                <span className="flex items-center gap-gutter-sm">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    history
                  </span>
                  <span>Activity history</span>
                </span>
              </button>
            )}

            {showSettingsLink && (
              <button
                type="button"
                onClick={() => handleNav('/settings')}
                aria-current={route === '/settings' ? 'page' : undefined}
                className={navLinkClass('/settings')}
              >
                <span className="flex items-center gap-gutter-sm">
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    tune
                  </span>
                  <span>Workspace settings</span>
                </span>
              </button>
            )}
          </nav>
        </div>

        {/* Signed-in User Footer */}
        <div className="p-4 border-t border-light-outline-variant dark:border-dark-outline-variant flex items-center gap-gutter-sm">
          <div className="w-9 h-9 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center font-headline text-label-lg shrink-0">
            {getInitials(currentUser.name)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface truncate">
              {currentUser.name}
            </p>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
              {getRoleDisplayLabel(currentUser.role)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            aria-label="Sign out"
            title="Sign out"
            className="p-1.5 rounded-sm text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-on-surface transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              logout
            </span>
          </button>
        </div>
      </aside>

      {/* Main Workspace Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Utility Bar */}
        <header className="sticky top-0 z-20 bg-light-surface dark:bg-dark-surface border-b border-light-outline-variant dark:border-dark-outline-variant px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-md">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                menu
              </span>
            </button>
            <div>
              <h1 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface">
                {title}
              </h1>
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {subtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-gutter-sm">
            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              title={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center justify-center w-10 h-10 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface transition-colors duration-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                {darkMode ? 'light_mode' : 'dark_mode'}
              </span>
            </button>

            {/* Notification Bell */}
            <button
              type="button"
              onClick={() => handleNav('/notifications')}
              aria-label={`Open notifications (${summary.unreadNotificationsCount} unread)`}
              className="relative inline-flex items-center justify-center w-10 h-10 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface transition-colors duration-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                notifications
              </span>
              {summary.unreadNotificationsCount > 0 && (
                <span
                  className="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full bg-light-error text-light-on-error font-label text-label-sm tabular-nums"
                  aria-hidden="true"
                >
                  {summary.unreadNotificationsCount}
                </span>
              )}
            </button>

            {/* Secondary CTA */}
            {canRecordMovement && (
              <button
                type="button"
                onClick={() => handleNav('/stock-movements')}
                className="inline-flex items-center justify-center gap-gutter-sm px-4 py-2.5 rounded-sm bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-label-lg transition-colors duration-state-change hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high"
              >
                <span>Record movement</span>
              </button>
            )}

            {/* Primary CTA */}
            {canReceiveBatch && (
              <button
                type="button"
                onClick={() => handleNav('/batches')}
                className="inline-flex items-center justify-center gap-gutter-sm px-4 py-2.5 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg transition-colors duration-state-change hover:bg-light-primary-container"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  add
                </span>
                <span>Receive batch</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 p-4 sm:p-6 flex flex-col gap-section max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
