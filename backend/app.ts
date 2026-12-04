import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { closeDatabase, initDatabase, getDataStore } from './config/database.ts';
import { getConfig } from './config/env.ts';
import { logger } from './config/logger.ts';
import { errorHandler, notFoundHandler, requestLoggerMiddleware } from './middlewares/error.middleware.ts';
import { createRateLimiter } from './middlewares/rateLimit.middleware.ts';
import { securityHeadersMiddleware } from './middlewares/security.middleware.ts';
import { apiRoutes } from './routes/api.routes.ts';
import { syncWorkspaceExpiryNotifications } from './services/expiry.service.ts';
import { createHttpMetrics, isMetricsAuthorized } from './monitoring/metrics.ts';

export async function createApp(options: { serveFrontend?: boolean } = {}) {
  const config = getConfig();
  const app = express();
  const httpMetrics = createHttpMetrics();
  const trustedProxyHops = process.env.TRUST_PROXY_HOPS;
  app.set(
    'trust proxy',
    trustedProxyHops !== undefined && /^\d+$/.test(trustedProxyHops)
      ? Number(trustedProxyHops)
      : false,
  );
  app.use(requestLoggerMiddleware);
  app.use(httpMetrics.middleware);
  app.use(securityHeadersMiddleware);
  app.use(express.json({ limit: '256kb' }));
  app.use((req, _res, next) => {
    if (req.path === '/api/v1' || req.path.startsWith('/api/v1/')) {
      req.url = req.url.replace(/^\/api\/v1(?=\/|$)/, '/api');
    }
    next();
  });
  const writeRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: () => getConfig().rateLimitWriteMax,
    keyPrefix: 'write',
  });
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    return writeRateLimiter(req, res, next);
  });

  const store = await initDatabase();
  for (const workspace of await store.workspaces.listActive()) {
    await store.transaction((transactionStore) =>
      syncWorkspaceExpiryNotifications(transactionStore, workspace.id),
    );
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'BatchSafe API', persistence: store.kind });
  });
  app.get('/api/health/ready', async (_req, res, next) => {
    try {
      await (await getDataStore()).ping();
      res.json({ status: 'ready', dbConnected: true, persistence: store.kind });
    } catch (error) {
      logger.warn('database_not_ready', { errorType: error instanceof Error ? error.name : 'UnknownError' });
      res.status(503).json({ status: 'not_ready', dbConnected: false });
    }
  });

  app.get('/api/metrics', async (req, res) => {
    const metricsToken = getConfig().metricsToken;
    if (!metricsToken || !isMetricsAuthorized(req, metricsToken)) {
      res.status(404).end();
      return;
    }
    let databaseUp = true;
    try {
      await (await getDataStore()).ping();
    } catch {
      databaseUp = false;
    }
    res.status(databaseUp ? 200 : 503)
      .set('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
      .send(httpMetrics.render(databaseUp));
  });

  app.use('/api', apiRoutes);
  app.use('/api', notFoundHandler);

  if (options.serveFrontend) {
    if (config.nodeEnv !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        const indexFile = path.join(distDir, 'index.html');
        if (fs.existsSync(indexFile)) res.sendFile(indexFile);
        else res.status(404).send('Build output not found.');
      });
    }
  }
  app.use(errorHandler);
  return app;
}

export async function startServer(): Promise<void> {
  const config = getConfig();
  const app = await createApp({ serveFrontend: true });
  const store = await getDataStore();
  const expiryWorker = (await import('./jobs/expiryWorker.ts')).startExpiryWorker(async () => {
    for (const workspace of await store.workspaces.listActive()) {
      await store.transaction((transactionStore) =>
        syncWorkspaceExpiryNotifications(transactionStore, workspace.id),
      );
    }
  }, config.expiryWorkerIntervalMs);
  const server = app.listen(config.port, '0.0.0.0', () => {
    logger.info('server_listening', { port: config.port });
  });
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const httpClosed = new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    void Promise.all([expiryWorker.stop(), httpClosed])
      .then(closeDatabase)
      .then(() => process.exit(0))
      .catch((error: unknown) => {
        logger.error('graceful_shutdown_failed', { errorType: error instanceof Error ? error.name : 'UnknownError' });
        process.exit(1);
      });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
