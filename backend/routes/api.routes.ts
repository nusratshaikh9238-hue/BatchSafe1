import { Router } from 'express';
import { getConfig } from '../config/env.ts';
import { createRateLimiter } from '../middlewares/rateLimit.middleware.ts';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.ts';
import { queryRoutes } from './query.routes.ts';
import { getDashboardSummaryRoute } from '../controllers/query.controller.ts';
import {
  archiveBatchRoute,
  authStatus,
  correctBatchRoute,
  createProductRoute,
  createRecallRoute,
  createSupplierRoute,
  createWorkspaceUser,
  deleteProductRoute,
  exportReportRoute,
  login,
  logout,
  markAllNotificationsReadRoute,
  markNotificationReadRoute,
  receiveBatchRoute,
  recordMovementRoute,
  recordWastageRoute,
  register,
  resolveRecallRoute,
  updateProductRoute,
  updateSupplierRoute,
  workspaceSettings,
  updateWorkspaceUserRole,
  updateWorkspaceUserStatus,
  workspaceBootstrap,
} from '../controllers/api.controller.ts';

export const apiRoutes = Router();
const authLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: () => getConfig().rateLimitAuthMax,
  keyPrefix: 'auth',
});

apiRoutes.get('/auth/status', authStatus);
apiRoutes.post('/auth/login', authLimiter, login);
apiRoutes.post('/auth/register', authLimiter, register);
apiRoutes.post('/auth/logout', requireAuth, logout);

apiRoutes.get('/workspace/bootstrap', requireAuth, workspaceBootstrap);
apiRoutes.get('/dashboard/summary', requireAuth, getDashboardSummaryRoute);
apiRoutes.patch('/workspace/settings', requireAuth, requireRole(['Admin']), workspaceSettings);
apiRoutes.post('/workspace/users', requireAuth, requireRole(['Admin']), createWorkspaceUser);
apiRoutes.patch('/workspace/users/:id/status', requireAuth, requireRole(['Admin']), updateWorkspaceUserStatus);
apiRoutes.patch('/workspace/users/:id/role', requireAuth, requireRole(['Admin']), updateWorkspaceUserRole);

apiRoutes.post('/products', requireAuth, requireRole(['Admin', 'Manager']), createProductRoute);
apiRoutes.patch('/products/:id', requireAuth, requireRole(['Admin', 'Manager']), updateProductRoute);
apiRoutes.delete('/products/:id', requireAuth, requireRole(['Admin', 'Manager']), deleteProductRoute);
apiRoutes.post('/suppliers', requireAuth, requireRole(['Admin', 'Manager']), createSupplierRoute);
apiRoutes.patch('/suppliers/:id', requireAuth, requireRole(['Admin', 'Manager']), updateSupplierRoute);

apiRoutes.post('/batches', requireAuth, requireRole(['Admin', 'Manager', 'Staff']), receiveBatchRoute);
apiRoutes.patch('/batches/:id/archive', requireAuth, requireRole(['Admin', 'Manager']), archiveBatchRoute);
apiRoutes.patch('/batches/:id', requireAuth, requireRole(['Admin', 'Manager']), correctBatchRoute);
apiRoutes.post('/movements', requireAuth, requireRole(['Admin', 'Manager', 'Staff']), recordMovementRoute);

apiRoutes.post('/recalls', requireAuth, requireRole(['Admin', 'Manager']), createRecallRoute);
apiRoutes.post('/recalls/:id/resolve', requireAuth, requireRole(['Admin', 'Manager']), resolveRecallRoute);
apiRoutes.post('/wastage', requireAuth, requireRole(['Admin', 'Manager', 'Staff']), recordWastageRoute);
apiRoutes.patch('/notifications/:id/read', requireAuth, markNotificationReadRoute);
apiRoutes.post('/notifications/read-all', requireAuth, markAllNotificationsReadRoute);
apiRoutes.get('/reports/export', requireAuth, requireRole(['Admin', 'Manager', 'Auditor']), exportReportRoute);

apiRoutes.use(queryRoutes);
