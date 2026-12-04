import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config();

export type PersistenceMode = 'auto' | 'json' | 'mongodb';

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  persistenceMode: PersistenceMode;
  mongodbUri?: string;
  mongodbDbName: string;
  dbFilePath: string;
  sessionSecret: string;
  sessionTtlMs: number;
  cookieName: string;
  workspacePasscode?: string;
  corsOrigins: string[];
  expiryWorkerIntervalMs: number;
  rateLimitAuthMax: number;
  rateLimitWriteMax: number;
  metricsToken?: string;
}

let runtimeDevSecret: string | null = null;

function resolveSessionSecret(nodeEnv: AppConfig['nodeEnv']): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (nodeEnv === 'production') {
    throw new Error('SESSION_SECRET environment variable (min 16 characters) is required in production.');
  }
  if (!runtimeDevSecret) {
    runtimeDevSecret = crypto.randomBytes(32).toString('hex');
  }
  return runtimeDevSecret;
}

export function getConfig(): AppConfig {
  const rawEnv = process.env.NODE_ENV;
  const nodeEnv: AppConfig['nodeEnv'] =
    rawEnv === 'production' ? 'production' : rawEnv === 'test' ? 'test' : 'development';

  const rawPersistence = process.env.PERSISTENCE_MODE?.trim().toLowerCase();
  const persistenceMode: PersistenceMode =
    rawPersistence === 'mongodb' || rawPersistence === 'json' ? rawPersistence : 'auto';

  const port = Number(process.env.PORT) || 3000;
  const defaultDbFile = path.resolve(process.cwd(), 'data', 'batchsafe-db.json');
  const dbFilePath = process.env.BATCHSAFE_DB_FILE
    ? path.resolve(process.env.BATCHSAFE_DB_FILE)
    : defaultDbFile;

  const corsRaw = process.env.CORS_ORIGIN?.trim() ?? '';
  const corsOrigins = corsRaw
    ? corsRaw.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  const workerIntervalRaw = process.env.EXPIRY_WORKER_INTERVAL_MS;
  const expiryWorkerIntervalMs =
    workerIntervalRaw !== undefined && Number.isFinite(Number(workerIntervalRaw))
      ? Math.max(0, Number(workerIntervalRaw))
      : nodeEnv === 'test'
        ? 0
        : 15 * 60 * 1000;
  // MONGO_URL is retained for the existing Render setting; prefer the clearer name for new setups.
  const mongodbUri = process.env.MONGODB_URI?.trim() || process.env.MONGO_URL?.trim() || undefined;
  const metricsToken = process.env.METRICS_TOKEN?.trim() || undefined;
  if (metricsToken && metricsToken.length < 32) {
    throw new Error('METRICS_TOKEN must be at least 32 characters when configured.');
  }
  if (nodeEnv === 'production' && persistenceMode === 'auto' && !mongodbUri) {
    throw new Error('MONGODB_URI is required for automatic production persistence; use PERSISTENCE_MODE=json only when JSON storage is intentional.');
  }

  return {
    nodeEnv,
    port,
    persistenceMode,
    mongodbUri,
    mongodbDbName: process.env.MONGODB_DB_NAME?.trim() || 'batchsafe',
    dbFilePath,
    sessionSecret: resolveSessionSecret(nodeEnv),
    sessionTtlMs: 24 * 60 * 60 * 1000,
    cookieName: 'batchsafe_session',
    workspacePasscode: process.env.BATCHSAFE_WORKSPACE_PASSCODE?.trim() || undefined,
    corsOrigins,
    expiryWorkerIntervalMs,
    rateLimitAuthMax: Math.max(1, Number(process.env.RATE_LIMIT_AUTH_MAX) || 25),
    rateLimitWriteMax: Math.max(1, Number(process.env.RATE_LIMIT_WRITE_MAX) || 120),
    metricsToken,
  };
}
