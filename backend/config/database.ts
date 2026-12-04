import { getConfig } from '../config/env.ts';
import { logger } from '../config/logger.ts';
import type { DataStore } from '../repositories/interfaces.ts';
import { JsonDataStore } from '../repositories/json/jsonDataStore.ts';
import { MongoDataStore } from '../repositories/mongo/mongoDataStore.ts';

let activeStore: DataStore | null = null;
let activeDbFilePath: string | null = null;

export async function initDatabase(): Promise<DataStore> {
  const config = getConfig();

  if (
    activeStore &&
    !(activeStore.kind === 'json' && activeDbFilePath !== config.dbFilePath)
  ) {
    return activeStore;
  }

  const wantsMongo =
    config.persistenceMode === 'mongodb' ||
    (config.persistenceMode === 'auto' && Boolean(config.mongodbUri));

  if (wantsMongo) {
    if (!config.mongodbUri) {
      throw new Error('PERSISTENCE_MODE=mongodb requires MONGODB_URI to be configured.');
    }
    try {
      activeStore = await MongoDataStore.connect(config.mongodbUri, config.mongodbDbName);
      activeDbFilePath = null;
      logger.info('database_connected', { kind: 'mongodb', dbName: config.mongodbDbName });
      return activeStore;
    } catch (err) {
      if (config.persistenceMode === 'mongodb' || config.nodeEnv === 'production') {
        throw err;
      }
      logger.warn('mongodb_fallback_to_json', {
        reason: 'MongoDB connection failed; using JSON persistence.',
      });
    }
  }

  activeStore = new JsonDataStore(config.dbFilePath);
  activeDbFilePath = config.dbFilePath;
  await activeStore.ping();
  logger.info('database_connected', { kind: 'json', filePath: config.dbFilePath });
  return activeStore;
}

export async function getDataStore(): Promise<DataStore> {
  if (!activeStore) {
    return initDatabase();
  }
  const config = getConfig();
  if (activeStore.kind === 'json' && activeDbFilePath !== config.dbFilePath) {
    return initDatabase();
  }
  return activeStore;
}

export async function closeDatabase(): Promise<void> {
  if (activeStore) {
    await activeStore.close();
    activeStore = null;
    activeDbFilePath = null;
  }
}
