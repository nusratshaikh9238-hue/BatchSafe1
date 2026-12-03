import { BatchSafeProvider, useBatchSafe } from './context/BatchSafeContext';
import { getInMemoryAuthToken } from './lib/api';
import { ActivityHistoryPage } from './pages/ActivityHistoryPage';
import { BatchesPage } from './pages/BatchesPage';
import { DashboardPage } from './pages/DashboardPage';
import { ExpiryFefoPage } from './pages/ExpiryFefoPage';
import { LoginPage } from './pages/LoginPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { ProductsPage } from './pages/ProductsPage';
import { RecallsPage } from './pages/RecallsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { StockMovementsPage } from './pages/StockMovementsPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { WastagePage } from './pages/WastagePage';

function AppRouter() {
  const { route, bootstrap, loading } = useBatchSafe();
  const hasToken = Boolean(getInMemoryAuthToken());

  if (!hasToken || route === '/login') {
    return <LoginPage />;
  }

  if (!bootstrap) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface font-body">
        <div className="flex flex-col items-center gap-2">
          <span className="material-symbols-outlined text-[28px] text-light-primary dark:text-dark-primary" aria-hidden="true">
            inventory_2
          </span>
          <p className="font-label text-label-md">
            {loading ? 'Loading workspace...' : 'Initializing BatchSafe...'}
          </p>
        </div>
      </main>
    );
  }

  switch (route) {
    case '/dashboard':
      return <DashboardPage />;
    case '/products':
      return <ProductsPage />;
    case '/batches':
      return <BatchesPage />;
    case '/suppliers':
      return <SuppliersPage />;
    case '/stock-movements':
      return <StockMovementsPage />;
    case '/expiry-fefo':
      return <ExpiryFefoPage />;
    case '/recalls':
      return <RecallsPage />;
    case '/wastage':
      return <WastagePage />;
    case '/reports':
      return <ReportsPage />;
    case '/activity-history':
      return <ActivityHistoryPage />;
    case '/notifications':
      return <NotificationsPage />;
    case '/settings':
      return <SettingsPage />;
    default:
      return <DashboardPage />;
  }
}

export default function App() {
  return (
    <BatchSafeProvider>
      <AppRouter />
    </BatchSafeProvider>
  );
}
