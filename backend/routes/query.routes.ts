import { Router } from 'express';
import { requireAuth, requireRole } from '../middlewares/auth.middleware.ts';
import {
  getBatchRoute,
  getDashboardSummaryRoute,
  getRecallRoute,
  getReportRoute,
  listAuditEventsRoute,
  listBatchesRoute,
  listExpiryRoute,
  listFefoRoute,
  listMovementsRoute,
  listNotificationsRoute,
  listProductsRoute,
  listRecallsRoute,
  listSuppliersRoute,
  listWastageRoute,
} from '../controllers/query.controller.ts';

export const queryRoutes = Router();

queryRoutes.get('/dashboard/summary', requireAuth, getDashboardSummaryRoute);
queryRoutes.get('/products', requireAuth, listProductsRoute);
queryRoutes.get('/suppliers', requireAuth, listSuppliersRoute);
queryRoutes.get('/batches', requireAuth, listBatchesRoute);
queryRoutes.get('/batches/:id', requireAuth, getBatchRoute);
queryRoutes.get('/expiry', requireAuth, listExpiryRoute);
queryRoutes.get('/fefo', requireAuth, listFefoRoute);
queryRoutes.get('/movements', requireAuth, listMovementsRoute);
queryRoutes.get('/recalls', requireAuth, listRecallsRoute);
queryRoutes.get('/recalls/:id', requireAuth, getRecallRoute);
queryRoutes.get('/wastage', requireAuth, listWastageRoute);
queryRoutes.get('/notifications', requireAuth, listNotificationsRoute);
queryRoutes.get('/audit-events', requireAuth, requireRole(['Admin', 'Manager', 'Auditor']), listAuditEventsRoute);
queryRoutes.get('/reports', requireAuth, requireRole(['Admin', 'Manager', 'Auditor']), getReportRoute);
