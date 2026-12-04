import assert from 'node:assert/strict';
import test from 'node:test';
import { getConfig } from '../../backend/config/env.ts';

test('production auto persistence requires MongoDB configuration', () => {
  const previous = {
    nodeEnv: process.env.NODE_ENV,
    persistenceMode: process.env.PERSISTENCE_MODE,
    mongodbUri: process.env.MONGODB_URI,
    mongoUrl: process.env.MONGO_URL,
  };
  process.env.NODE_ENV = 'production';
  process.env.PERSISTENCE_MODE = 'auto';
  delete process.env.MONGODB_URI;
  delete process.env.MONGO_URL;

  try {
    assert.throws(getConfig, /MONGODB_URI is required for automatic production persistence/);
  } finally {
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.nodeEnv;
    if (previous.persistenceMode === undefined) delete process.env.PERSISTENCE_MODE;
    else process.env.PERSISTENCE_MODE = previous.persistenceMode;
    if (previous.mongodbUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previous.mongodbUri;
    if (previous.mongoUrl === undefined) delete process.env.MONGO_URL;
    else process.env.MONGO_URL = previous.mongoUrl;
  }
});

test('production Mongo persistence can use the existing Render MONGO_URL variable', () => {
  const previous = {
    nodeEnv: process.env.NODE_ENV,
    persistenceMode: process.env.PERSISTENCE_MODE,
    mongodbUri: process.env.MONGODB_URI,
    mongoUrl: process.env.MONGO_URL,
    sessionSecret: process.env.SESSION_SECRET,
  };
  process.env.NODE_ENV = 'production';
  process.env.PERSISTENCE_MODE = 'mongodb';
  process.env.MONGO_URL = 'mongodb://example.invalid/batchsafe-test';
  delete process.env.MONGODB_URI;
  process.env.SESSION_SECRET = 'config-test-secret-long-enough';

  try {
    assert.equal(getConfig().mongodbUri, 'mongodb://example.invalid/batchsafe-test');
  } finally {
    if (previous.nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous.nodeEnv;
    if (previous.persistenceMode === undefined) delete process.env.PERSISTENCE_MODE;
    else process.env.PERSISTENCE_MODE = previous.persistenceMode;
    if (previous.mongodbUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previous.mongodbUri;
    if (previous.mongoUrl === undefined) delete process.env.MONGO_URL;
    else process.env.MONGO_URL = previous.mongoUrl;
    if (previous.sessionSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = previous.sessionSecret;
  }
});
