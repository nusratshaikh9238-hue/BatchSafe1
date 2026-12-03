import React, { useState } from 'react';
import { useBatchSafe } from '../context/BatchSafeContext';
import { ApiError } from '../lib/api';

const SEEDED_PERSONAS = [
  { name: 'Ananya Rao', role: 'Admin', email: 'ananya.rao@freshbasket.in' },
  { name: 'Vikram Nair', role: 'Manager', email: 'vikram.nair@freshbasket.in' },
  { name: 'Meera Krishnan', role: 'Staff', email: 'meera.k@freshbasket.in' },
  { name: 'Rohan Menon', role: 'Auditor', email: 'rohan.m@freshbasket.in' },
] as const;

export function LoginPage() {
  const { signIn, createWorkspace, needsWorkspaceClaim, authError, loading } = useBatchSafe();
  const [mode, setMode] = useState<'signin' | 'register'>('signin');

  // Sign in fields
  const [email, setEmail] = useState('vikram.nair@freshbasket.in');
  const [password, setPassword] = useState('');

  // Register workspace fields
  const [businessName, setBusinessName] = useState('');
  const [adminName, setAdminName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [alertWindowDays, setAlertWindowDays] = useState('30');

  const [errorMsg, setErrorMsg] = useState<string | null>(authError);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!email.trim() || !password) {
      setErrorMsg('Email and password are required.');
      return;
    }
    try {
      await signIn(email.trim(), password);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to sign in. Please try again.');
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsedWindow = Number.parseInt(alertWindowDays, 10);
    if (!businessName.trim() || !adminName.trim() || !regEmail.trim() || !regPassword) {
      setErrorMsg('All workspace registration fields are required.');
      return;
    }
    if (!Number.isFinite(parsedWindow) || parsedWindow < 1 || parsedWindow > 180) {
      setErrorMsg('Expiry alert window must be between 1 and 180 days.');
      return;
    }
    try {
      await createWorkspace({
        businessName: businessName.trim(),
        adminName: adminName.trim(),
        email: regEmail.trim(),
        password: regPassword,
        expiryAlertWindowDays: parsedWindow,
      });
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Unable to create workspace.');
    }
  };

  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-4 sm:p-6 bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface font-body antialiased">
      <div className="w-full max-w-md flex flex-col gap-gutter-lg">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center gap-gutter-sm">
          <div className="w-12 h-12 rounded bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
              inventory_2
            </span>
          </div>
          <div>
            <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface">
              BatchSafe
            </h1>
            <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Product Batch Safety &amp; Expiry Intelligence
            </p>
          </div>
        </div>

        {/* Auth Card */}
        <section className="bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded p-6 flex flex-col gap-gutter-md">
          {/* Auth Mode Tabs */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 gap-1 p-1 rounded-sm bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant"
          >
            <button
              type="button"
              role="tab"
              id="tab-signin"
              aria-selected={mode === 'signin'}
              aria-controls="panel-signin"
              onClick={() => {
                setMode('signin');
                setErrorMsg(null);
              }}
              className={`px-3 py-2 rounded-xs font-label text-label-md transition-colors duration-state-change ${
                mode === 'signin'
                  ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              id="tab-register"
              aria-selected={mode === 'register'}
              aria-controls="panel-register"
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
              }}
              className={`px-3 py-2 rounded-xs font-label text-label-md transition-colors duration-state-change ${
                mode === 'register'
                  ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant dark:border-dark-outline-variant'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              Create workspace
            </button>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-sm bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container border border-light-error/30 font-body text-body-sm"
            >
              {errorMsg}
            </div>
          )}

          {mode === 'signin' ? (
            <form
              id="panel-signin"
              role="tabpanel"
              aria-labelledby="tab-signin"
              onSubmit={(e) => void handleSignIn(e)}
              className="flex flex-col gap-gutter-md"
            >
              {needsWorkspaceClaim && (
                <div className="p-3 rounded-sm bg-warning-container text-on-warning-container border border-warning/30 flex flex-col gap-1">
                  <p className="font-label text-label-md">First-run workspace activation</p>
                  <p className="font-body text-body-sm">
                    FreshBasket Pharmacy (Kochi) is seeded and unclaimed. Enter any passcode (min 4 characters) to set the workspace passcode and sign in.
                  </p>
                </div>
              )}

              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="signin-email"
                  className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                >
                  Email or login ID
                </label>
                <input
                  id="signin-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  FreshBasket Pharmacy accounts (select role email):
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {SEEDED_PERSONAS.map((persona) => {
                    const active = email.toLowerCase() === persona.email.toLowerCase();
                    return (
                      <button
                        key={persona.email}
                        type="button"
                        onClick={() => setEmail(persona.email)}
                        className={`px-2.5 py-1.5 rounded-xs border text-left transition-colors duration-state-change ${
                          active
                            ? 'bg-light-surface-container-low dark:bg-dark-surface-container-high border-light-primary text-light-primary dark:text-dark-primary'
                            : 'bg-light-surface dark:bg-dark-surface border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-low'
                        }`}
                      >
                        <span className="block font-label text-label-sm truncate">{persona.name}</span>
                        <span className="block font-body text-body-sm opacity-80">{persona.role}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="signin-password"
                    className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                  >
                    Password
                  </label>
                  <span className="font-body text-body-sm text-light-primary dark:text-dark-primary">
                    Contact Admin to reset
                  </span>
                </div>
                <input
                  id="signin-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={needsWorkspaceClaim ? 'Choose a workspace passcode (min 4 chars)' : 'Enter workspace password'}
                  required
                  className="w-full px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-gutter-sm px-4 py-2.5 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60 transition-colors duration-state-change"
              >
                <span>{loading ? 'Signing in...' : 'Sign in to workspace'}</span>
              </button>
            </form>
          ) : (
            <form
              id="panel-register"
              role="tabpanel"
              aria-labelledby="tab-register"
              onSubmit={(e) => void handleRegister(e)}
              className="flex flex-col gap-gutter-md"
            >
              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="reg-business"
                  className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                >
                  Business / Pharmacy name *
                </label>
                <input
                  id="reg-business"
                  type="text"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g., CareWell Pharmacy"
                  required
                  className="w-full px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="reg-admin"
                  className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                >
                  Administrator full name *
                </label>
                <input
                  id="reg-admin"
                  type="text"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="e.g., Rajesh Kulkarni"
                  required
                  className="w-full px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="reg-email"
                  className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                >
                  Work email *
                </label>
                <input
                  id="reg-email"
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="owner@store.in"
                  required
                  className="w-full px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="reg-password"
                  className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                >
                  Administrator password (min 6 chars) *
                </label>
                <input
                  id="reg-password"
                  type="password"
                  minLength={6}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Create a strong password"
                  required
                  className="w-full px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-md text-light-on-surface dark:text-dark-on-surface focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-gutter-sm">
                <div className="flex flex-col gap-gutter-xs">
                  <label
                    htmlFor="reg-tz"
                    className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                  >
                    Timezone
                  </label>
                  <input
                    id="reg-tz"
                    type="text"
                    value="Asia/Kolkata (IST)"
                    readOnly
                    className="w-full px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  />
                </div>
                <div className="flex flex-col gap-gutter-xs">
                  <label
                    htmlFor="reg-window"
                    className="font-label text-label-md text-light-on-surface dark:text-dark-on-surface"
                  >
                    Alert window (days)
                  </label>
                  <input
                    id="reg-window"
                    type="number"
                    min={1}
                    max={180}
                    value={alertWindowDays}
                    onChange={(e) => setAlertWindowDays(e.target.value)}
                    className="w-full px-3 py-2 rounded-sm border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface text-body-sm text-light-on-surface dark:text-dark-on-surface tabular-nums"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-gutter-sm px-4 py-2.5 rounded-sm bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60 transition-colors duration-state-change"
              >
                <span>{loading ? 'Creating workspace...' : 'Create workspace & continue'}</span>
              </button>
            </form>
          )}
        </section>

        <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-center text-balance">
          Single-workspace operational prototype. BatchSafe does not replace official regulatory or manufacturer recall channels.
        </p>
      </div>
    </main>
  );
}
