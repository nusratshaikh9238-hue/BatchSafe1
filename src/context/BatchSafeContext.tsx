import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { WorkspaceBootstrap } from '../types/batchsafe';
import {
  ApiError,
  fetchAuthStatus,
  fetchWorkspaceBootstrap,
  getInMemoryAuthToken,
  loginUser,
  logoutUser,
  registerWorkspace,
  setInMemoryAuthToken,
} from '../lib/api';

export type RouteKey =
  | '/login'
  | '/dashboard'
  | '/products'
  | '/batches'
  | '/suppliers'
  | '/stock-movements'
  | '/expiry-fefo'
  | '/recalls'
  | '/wastage'
  | '/reports'
  | '/activity-history'
  | '/notifications'
  | '/settings';

const VALID_ROUTES: RouteKey[] = [
  '/login',
  '/dashboard',
  '/products',
  '/batches',
  '/suppliers',
  '/stock-movements',
  '/expiry-fefo',
  '/recalls',
  '/wastage',
  '/reports',
  '/activity-history',
  '/notifications',
  '/settings',
];

export interface NavigationPrefill {
  batchIdForMovement?: string;
  batchIdForWastage?: string;
  batchFilterProductId?: string;
  batchFilterSupplierId?: string;
  fefoProductId?: string;
}

interface BatchSafeContextValue {
  route: RouteKey;
  navigate: (nextRoute: RouteKey, prefill?: NavigationPrefill) => void;
  prefill: NavigationPrefill;
  clearPrefill: () => void;
  bootstrap: WorkspaceBootstrap | null;
  loading: boolean;
  needsWorkspaceClaim: boolean;
  authError: string | null;
  darkMode: boolean;
  toggleDarkMode: () => void;
  signIn: (email: string, password: string) => Promise<void>;
  createWorkspace: (payload: {
    businessName: string;
    adminName: string;
    email: string;
    password: string;
    expiryAlertWindowDays: number;
  }) => Promise<void>;
  signOut: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
}

const BatchSafeContext = createContext<BatchSafeContextValue | null>(null);

function normalizePathToRoute(pathname: string): RouteKey {
  if (pathname === '/' || pathname === '') return '/login';
  const match = VALID_ROUTES.find((r) => r === pathname);
  return match ?? '/dashboard';
}

export function BatchSafeProvider({ children }: { children: React.ReactNode }) {
  const [route, setRoute] = useState<RouteKey>(() => normalizePathToRoute(window.location.pathname));
  const [prefill, setPrefill] = useState<NavigationPrefill>({});
  const [bootstrap, setBootstrap] = useState<WorkspaceBootstrap | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [needsWorkspaceClaim, setNeedsWorkspaceClaim] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    const onPopState = () => {
      const next = normalizePathToRoute(window.location.pathname);
      if (!getInMemoryAuthToken() && next !== '/login') {
        setRoute('/login');
        return;
      }
      setRoute(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    fetchAuthStatus()
      .then((res) => setNeedsWorkspaceClaim(res.needsWorkspaceClaim))
      .catch(() => {
        // ignore initial status probe failure
      });
  }, []);

  const navigate = useCallback((nextRoute: RouteKey, nextPrefill?: NavigationPrefill) => {
    if (!getInMemoryAuthToken() && nextRoute !== '/login') {
      setRoute('/login');
      return;
    }
    setPrefill(nextPrefill ?? {});
    setRoute(nextRoute);
    if (window.location.pathname !== nextRoute) {
      window.history.pushState(null, '', nextRoute);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const clearPrefill = useCallback(() => setPrefill({}), []);

  const refreshWorkspace = useCallback(async () => {
    if (!getInMemoryAuthToken()) {
      setBootstrap(null);
      setRoute('/login');
      return;
    }
    setLoading(true);
    try {
      const data = await fetchWorkspaceBootstrap();
      setBootstrap(data);
      setAuthError(null);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setInMemoryAuthToken(null);
        setBootstrap(null);
        setAuthError(err.message);
        setRoute('/login');
        window.history.replaceState(null, '', '/login');
      } else {
        throw err;
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    setLoading(true);
    setAuthError(null);
    try {
      const { token } = await loginUser(email, password);
      setInMemoryAuthToken(token);
      setNeedsWorkspaceClaim(false);
      const data = await fetchWorkspaceBootstrap();
      setBootstrap(data);
      setRoute('/dashboard');
      window.history.pushState(null, '', '/dashboard');
    } catch (err) {
      setInMemoryAuthToken(null);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const createWorkspace = useCallback(
    async (payload: {
      businessName: string;
      adminName: string;
      email: string;
      password: string;
      expiryAlertWindowDays: number;
    }) => {
      setLoading(true);
      setAuthError(null);
      try {
        const { token } = await registerWorkspace(payload);
        setInMemoryAuthToken(token);
        const data = await fetchWorkspaceBootstrap();
        setBootstrap(data);
        setRoute('/dashboard');
        window.history.pushState(null, '', '/dashboard');
      } catch (err) {
        setInMemoryAuthToken(null);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const signOut = useCallback(async () => {
    try {
      if (getInMemoryAuthToken()) {
        await logoutUser();
      }
    } catch {
      // always clear local session even if server already expired
    } finally {
      setInMemoryAuthToken(null);
      setBootstrap(null);
      setPrefill({});
      setRoute('/login');
      window.history.pushState(null, '', '/login');
      fetchAuthStatus()
        .then((res) => setNeedsWorkspaceClaim(res.needsWorkspaceClaim))
        .catch(() => {});
    }
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  return (
    <BatchSafeContext.Provider
      value={{
        route,
        navigate,
        prefill,
        clearPrefill,
        bootstrap,
        loading,
        needsWorkspaceClaim,
        authError,
        darkMode,
        toggleDarkMode,
        signIn,
        createWorkspace,
        signOut,
        refreshWorkspace,
      }}
    >
      {children}
    </BatchSafeContext.Provider>
  );
}

export function useBatchSafe(): BatchSafeContextValue {
  const ctx = useContext(BatchSafeContext);
  if (!ctx) {
    throw new Error('useBatchSafe must be used within BatchSafeProvider');
  }
  return ctx;
}
