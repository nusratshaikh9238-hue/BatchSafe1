import {
  COLLECTION_INDEX_SPECS,
  COLLECTION_NAMES,
  type AuditEvent,
  type Batch,
  type Product,
  type RecallRecord,
  type StockMovement,
  type StoredMembership,
  type StoredNotification,
  type StoredSession,
  type StoredUser,
  type Supplier,
  type WastageRecord,
  type Workspace,
} from '../../models/schemas.ts';
import type { DataStore } from '../interfaces.ts';
import { createSeedDatabase } from '../json/seed.ts';
import { ConflictError } from '../../utils/errors.ts';

interface MongoCollectionLike<T> {
  findOne(filter: Record<string, unknown>, options?: Record<string, unknown>): Promise<T | null>;
  find(filter: Record<string, unknown>, options?: Record<string, unknown>): {
    sort(spec: Record<string, 1 | -1>): {
      skip(amount: number): { limit(amount: number): { toArray(): Promise<T[]> } };
      toArray(): Promise<T[]>;
    };
    skip(amount: number): { limit(amount: number): { toArray(): Promise<T[]> } };
    toArray(): Promise<T[]>;
  };
  insertOne(doc: T, options?: Record<string, unknown>): Promise<unknown>;
  insertMany(docs: T[], options?: Record<string, unknown>): Promise<unknown>;
  updateOne(filter: Record<string, unknown>, update: Record<string, unknown>, options?: Record<string, unknown>): Promise<{ modifiedCount?: number; upsertedCount?: number }>;
  updateMany(filter: Record<string, unknown>, update: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>;
  findOneAndUpdate(
    filter: Record<string, unknown>,
    update: Record<string, unknown> | Record<string, unknown>[],
    options?: Record<string, unknown>,
  ): Promise<T | null>;
  deleteOne(filter: Record<string, unknown>, options?: Record<string, unknown>): Promise<{ deletedCount?: number }>;
  countDocuments(filter?: Record<string, unknown>, options?: Record<string, unknown>): Promise<number>;
  aggregate(pipeline: Record<string, unknown>[], options?: Record<string, unknown>): { toArray(): Promise<Record<string, unknown>[]> };
  createIndex(keys: Record<string, 1 | -1>, options?: Record<string, unknown>): Promise<string>;
}

interface MongoDbLike {
  collection<T>(name: string): MongoCollectionLike<T>;
  command(cmd: Record<string, unknown>): Promise<unknown>;
}

interface MongoClientLike {
  connect(): Promise<MongoClientLike>;
  db(name: string): MongoDbLike;
  startSession(): MongoSessionLike;
  close(): Promise<void>;
}

interface MongoSessionLike {
  withTransaction<T>(work: () => Promise<T>): Promise<T>;
  endSession(): Promise<void>;
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripMongoId<T>(doc: (T & { _id?: unknown }) | null): T | null {
  if (!doc) return null;
  const copy = { ...doc };
  delete copy._id;
  delete (copy as Record<string, unknown>).nameNormalized;
  delete (copy as Record<string, unknown>).skuNormalized;
  delete (copy as Record<string, unknown>).batchNumberNormalized;
  delete (copy as Record<string, unknown>).emailNormalized;
  return copy as T;
}

function stripMongoIds<T>(docs: (T & { _id?: unknown })[]): T[] {
  return docs.map((d) => stripMongoId(d)!);
}

export class MongoDataStore implements DataStore {
  readonly kind = 'mongodb' as const;
  private readonly client: MongoClientLike;
  private readonly db: MongoDbLike;
  private readonly session?: MongoSessionLike;

  private constructor(client: MongoClientLike, db: MongoDbLike, session?: MongoSessionLike) {
    this.client = client;
    this.db = db;
    this.session = session;
  }

  static async connect(uri: string, dbName: string): Promise<MongoDataStore> {
    const dynamicImport = new Function('mod', 'return import(mod)') as (
      mod: string,
    ) => Promise<{ MongoClient: new (u: string) => MongoClientLike }>;
    const mod = await dynamicImport('mongodb');
    const client = new mod.MongoClient(uri);
    await client.connect();
    const db = client.db(dbName);
    const store = new MongoDataStore(client, db);
    try {
      await store.migrateNormalizedKeys();
      await store.ensureIndexes();
      await store.seedIfEmpty();
      return store;
    } catch (error) {
      await client.close();
      throw error;
    }
  }

  private col<T>(name: string): MongoCollectionLike<T> {
    const collection = this.db.collection<T>(name);
    if (!this.session) return collection;
    const session = this.session;
    return {
      findOne: (filter) => collection.findOne(filter, { session }),
      find: (filter) => collection.find(filter, { session }),
      insertOne: (doc) => collection.insertOne(doc, { session }),
      insertMany: (docs) => collection.insertMany(docs, { session }),
      updateOne: (filter, update, options = {}) => collection.updateOne(filter, update, { ...options, session }),
      updateMany: (filter, update) => collection.updateMany(filter, update, { session }),
      findOneAndUpdate: (filter, update, options = {}) => collection.findOneAndUpdate(filter, update, { ...options, session }),
      deleteOne: (filter) => collection.deleteOne(filter, { session }),
      countDocuments: (filter) => collection.countDocuments(filter, { session }),
      aggregate: (pipeline, options = {}) => collection.aggregate(pipeline, { ...options, session }),
      createIndex: (keys, options) => collection.createIndex(keys, options),
    };
  }

  private async migrateNormalizedKeys(): Promise<void> {
    const users = await this.db.collection<StoredUser>(COLLECTION_NAMES.users)
      .find({ emailNormalized: { $exists: false } })
      .toArray();
    for (const user of users) {
      const email = user.email.toLowerCase();
      await this.db.collection<StoredUser>(COLLECTION_NAMES.users).updateOne(
        { id: user.id },
        { $set: { email, emailNormalized: email } },
      );
    }
    const products = await this.db.collection<Product>(COLLECTION_NAMES.products)
      .find({ $or: [{ nameNormalized: { $exists: false } }, { skuNormalized: { $exists: false } }] })
      .toArray();
    for (const product of products) {
      await this.db.collection<Product>(COLLECTION_NAMES.products).updateOne(
        { id: product.id, workspaceId: product.workspaceId },
        { $set: { nameNormalized: product.name.toLowerCase(), skuNormalized: product.sku.toLowerCase() } },
      );
    }
    const batches = await this.db.collection<Batch>(COLLECTION_NAMES.batches)
      .find({ batchNumberNormalized: { $exists: false } })
      .toArray();
    for (const batch of batches) {
      await this.db.collection<Batch>(COLLECTION_NAMES.batches).updateOne(
        { id: batch.id, workspaceId: batch.workspaceId },
        { $set: { batchNumberNormalized: batch.batchNumber.toLowerCase() } },
      );
    }
  }

  private async ensureIndexes(): Promise<void> {
    for (const spec of COLLECTION_INDEX_SPECS) {
      await this.col(spec.collection).createIndex(spec.keys, {
        unique: Boolean(spec.unique),
        sparse: Boolean(spec.sparse),
        ...(spec.partialFilterExpression
          ? { partialFilterExpression: spec.partialFilterExpression }
          : {}),
      });
    }
    await this.col<{ id: string; count: number; resetAt: Date }>('rateLimits').createIndex({ id: 1 }, { unique: true });
    await this.col<{ id: string; count: number; resetAt: Date }>('rateLimits').createIndex({ resetAt: 1 }, { expireAfterSeconds: 0 });
  }

  private async seedIfEmpty(): Promise<void> {
    const session = this.client.startSession();
    try {
      await session.withTransaction(async () => {
        const options = { session };
        const count = await this.db.collection<Workspace>(COLLECTION_NAMES.workspaces).countDocuments({}, options);
        if (count > 0) return;
        const seed = createSeedDatabase();
        if (seed.workspaces.length) await this.db.collection(COLLECTION_NAMES.workspaces).insertMany(seed.workspaces, options);
        if (seed.users.length) await this.db.collection(COLLECTION_NAMES.users).insertMany(seed.users.map((user) => ({ ...user, emailNormalized: user.email.toLowerCase() })), options);
        if (seed.memberships.length) await this.db.collection(COLLECTION_NAMES.memberships).insertMany(seed.memberships, options);
        if (seed.products.length) await this.db.collection(COLLECTION_NAMES.products).insertMany(seed.products.map((product) => ({ ...product, nameNormalized: product.name.toLowerCase(), skuNormalized: product.sku.toLowerCase() })), options);
        if (seed.suppliers.length) await this.db.collection(COLLECTION_NAMES.suppliers).insertMany(seed.suppliers, options);
        if (seed.batches.length) await this.db.collection(COLLECTION_NAMES.batches).insertMany(seed.batches.map((batch) => ({ ...batch, batchNumberNormalized: batch.batchNumber.toLowerCase() })), options);
        if (seed.stockMovements.length) await this.db.collection(COLLECTION_NAMES.stockMovements).insertMany(seed.stockMovements, options);
        if (seed.recalls.length) await this.db.collection(COLLECTION_NAMES.recalls).insertMany(seed.recalls, options);
        if (seed.wastageRecords.length) await this.db.collection(COLLECTION_NAMES.wastageRecords).insertMany(seed.wastageRecords, options);
        if (seed.notifications.length) await this.db.collection(COLLECTION_NAMES.notifications).insertMany(seed.notifications, options);
        if (seed.auditEvents.length) await this.db.collection(COLLECTION_NAMES.auditEvents).insertMany(seed.auditEvents, options);
      });
    } catch (error) {
      if (!isDuplicateKey(error) || await this.col<Workspace>(COLLECTION_NAMES.workspaces).countDocuments({}) === 0) {
        throw error;
      }
    } finally {
      await session.endSession();
    }
  }

  async ping(): Promise<boolean> {
    await this.db.command({ ping: 1 });
    return true;
  }

  async close(): Promise<void> {
    await this.client.close();
  }

  async transaction<T>(work: (store: DataStore) => Promise<T>): Promise<T> {
    const session = this.client.startSession();
    try {
      let result!: T;
      await session.withTransaction(async () => {
        result = await work(new MongoDataStore(this.client, this.db, session));
        return result;
      });
      return result;
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw new ConflictError('A record with conflicting unique values already exists.');
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }

  rateLimits: DataStore['rateLimits'] = {
    consume: async (key, windowMs, maxRequests, nowMs) => {
      const now = new Date(nowMs);
      const resetAt = new Date(nowMs + windowMs);
      const expired = { $lte: [{ $ifNull: ['$resetAt', new Date(0)] }, now] };
      const counters = this.col<{ id: string; count: number; resetAt: Date }>('rateLimits');
      const update = [{
        $set: {
          count: { $cond: [expired, 1, { $add: [{ $ifNull: ['$count', 0] }, 1] }] },
          resetAt: { $cond: [expired, resetAt, '$resetAt'] },
        },
      }];
      let bucket: { id: string; count: number; resetAt: Date } | null;
      try {
        bucket = await counters.findOneAndUpdate(
          { id: key },
          update,
          { upsert: true, returnDocument: 'after' },
        );
      } catch (error) {
        // Concurrent first requests can race to create the same unique counter.
        if (!isDuplicateKey(error)) throw error;
        bucket = await counters.findOneAndUpdate(
          { id: key },
          update,
          { returnDocument: 'after' },
        );
      }
      if (!bucket) throw new Error('Rate limit counter could not be updated.');
      return {
        allowed: bucket.count <= maxRequests,
        remaining: Math.max(0, maxRequests - bucket.count),
        resetAt: bucket.resetAt.getTime(),
      };
    },
  };

  workspaces: DataStore['workspaces'] = {
    findById: async (id) =>
      stripMongoId(await this.col<Workspace>(COLLECTION_NAMES.workspaces).findOne({ id })),
    listActive: async () =>
      stripMongoIds(
        await this.col<Workspace>(COLLECTION_NAMES.workspaces).find({ status: 'active' }).toArray(),
      ),
    insert: async (workspace) => {
      await this.col<Workspace>(COLLECTION_NAMES.workspaces).insertOne({ ...workspace });
    },
    update: async (id, patch) =>
      stripMongoId(
        await this.col<Workspace>(COLLECTION_NAMES.workspaces).findOneAndUpdate(
          { id },
          { $set: patch },
          { returnDocument: 'after' },
        ),
      ),
  };

  users: DataStore['users'] = {
    findById: async (id) =>
      stripMongoId(await this.col<StoredUser>(COLLECTION_NAMES.users).findOne({ id })),
    findByEmail: async (emailLower) =>
      stripMongoId(
        await this.col<StoredUser>(COLLECTION_NAMES.users).findOne({ emailNormalized: emailLower.toLowerCase() }),
      ),
    findByIds: async (ids) =>
      stripMongoIds(
        await this.col<StoredUser>(COLLECTION_NAMES.users).find({ id: { $in: ids } }).toArray(),
      ),
    insert: async (user) => {
      const storedUser = {
        ...user,
        email: user.email.toLowerCase(),
        emailNormalized: user.email.toLowerCase(),
      } as StoredUser;
      await this.col<StoredUser>(COLLECTION_NAMES.users).insertOne(storedUser);
    },
    update: async (id, patch) =>
      stripMongoId(
        await this.col<StoredUser>(COLLECTION_NAMES.users).findOneAndUpdate(
          { id },
          { $set: patch },
          { returnDocument: 'after' },
        ),
      ),
  };

  memberships: DataStore['memberships'] = {
    findByUserAndWorkspace: async (userId, workspaceId) =>
      stripMongoId(
        await this.col<StoredMembership>(COLLECTION_NAMES.memberships).findOne({
          userId,
          workspaceId,
        }),
      ),
    findFirstByUser: async (userId) =>
      stripMongoId(await this.col<StoredMembership>(COLLECTION_NAMES.memberships).findOne({ userId })),
    listByWorkspace: async (workspaceId) =>
      stripMongoIds(
        await this.col<StoredMembership>(COLLECTION_NAMES.memberships).find({ workspaceId }).toArray(),
      ),
    insert: async (membership) => {
      await this.col<StoredMembership>(COLLECTION_NAMES.memberships).insertOne({ ...membership });
    },
    update: async (id, patch) =>
      stripMongoId(
        await this.col<StoredMembership>(COLLECTION_NAMES.memberships).findOneAndUpdate(
          { id },
          { $set: patch },
          { returnDocument: 'after' },
        ),
      ),
  };

  sessions: DataStore['sessions'] = {
    findByTokenId: async (tokenId) =>
      stripMongoId(await this.col<StoredSession>(COLLECTION_NAMES.sessions).findOne({ tokenId })),
    insert: async (session) => {
      await this.col<StoredSession>(COLLECTION_NAMES.sessions).insertOne({ ...session });
    },
    revoke: async (tokenId, revokedAt) => {
      await this.col<StoredSession>(COLLECTION_NAMES.sessions).updateOne(
        { tokenId, revokedAt: { $exists: false } },
        { $set: { revokedAt } },
      );
    },
    revokeUserWorkspaceSessions: async (userId, workspaceId, revokedAt) => {
      await this.col<StoredSession>(COLLECTION_NAMES.sessions).updateMany(
        { userId, workspaceId, revokedAt: { $exists: false } },
        { $set: { revokedAt } },
      );
    },
  };

  products: DataStore['products'] = {
    listByWorkspace: async (workspaceId) =>
      stripMongoIds(
        await this.col<Product>(COLLECTION_NAMES.products)
          .find({ workspaceId })
          .sort({ createdAt: -1 })
          .toArray(),
      ),
    findByIdsAndWorkspace: async (ids, workspaceId) =>
      stripMongoIds(await this.col<Product>(COLLECTION_NAMES.products).find({ workspaceId, id: { $in: ids } }).toArray()),
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const query: Record<string, unknown> = { workspaceId };
      if (filters.status) query.status = filters.status;
      if (filters.category) query.category = { $regex: `^${escapeRegex(filters.category)}$`, $options: 'i' };
      const search = filters.search?.trim();
      if (search) {
        const regex = { $regex: escapeRegex(search), $options: 'i' };
        query.$or = [{ name: regex }, { sku: regex }, { category: regex }];
      }
      const collection = this.col<Product>(COLLECTION_NAMES.products);
      const total = await collection.countDocuments(query);
      const docs = await collection.find(query).sort({ createdAt: -1 }).skip(page.offset).limit(page.limit).toArray();
      return { items: stripMongoIds(docs), total };
    },
    findByIdAndWorkspace: async (id, workspaceId) =>
      stripMongoId(
        await this.col<Product>(COLLECTION_NAMES.products).findOne({ id, workspaceId }),
      ),
    findDuplicateInWorkspace: async (workspaceId, skuLower, nameLower) =>
      stripMongoId(
        await this.col<Product>(COLLECTION_NAMES.products).findOne({
          workspaceId,
          $or: [
            { skuNormalized: skuLower },
            { nameNormalized: nameLower },
          ],
        }),
      ),
    insert: async (product) => {
      const storedProduct = {
        ...product,
        nameNormalized: product.name.toLowerCase(),
        skuNormalized: product.sku.toLowerCase(),
      } as Product;
      await this.col<Product>(COLLECTION_NAMES.products).insertOne(storedProduct);
    },
    update: async (id, workspaceId, patch) =>
      stripMongoId(
        await this.col<Product>(COLLECTION_NAMES.products).findOneAndUpdate(
          { id, workspaceId },
          { $set: { ...patch, ...(patch.name ? { nameNormalized: patch.name.toLowerCase() } : {}) } },
          { returnDocument: 'after' },
        ),
      ),
    deleteByIdAndWorkspace: async (id, workspaceId) => {
      const res = await this.col<Product>(COLLECTION_NAMES.products).deleteOne({ id, workspaceId });
      return (res.deletedCount ?? 0) > 0;
    },
  };

  suppliers: DataStore['suppliers'] = {
    listByWorkspace: async (workspaceId) =>
      stripMongoIds(
        await this.col<Supplier>(COLLECTION_NAMES.suppliers)
          .find({ workspaceId })
          .sort({ createdAt: -1 })
          .toArray(),
      ),
    findByIdsAndWorkspace: async (ids, workspaceId) =>
      stripMongoIds(await this.col<Supplier>(COLLECTION_NAMES.suppliers).find({ workspaceId, id: { $in: ids } }).toArray()),
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const query: Record<string, unknown> = { workspaceId };
      if (filters.status) query.status = filters.status;
      if (filters.categoryTag) query.categoryTag = { $regex: `^${escapeRegex(filters.categoryTag)}$`, $options: 'i' };
      const search = filters.search?.trim();
      if (search) {
        const regex = { $regex: escapeRegex(search), $options: 'i' };
        query.$or = [{ name: regex }, { categoryTag: regex }, { contactName: regex }];
      }
      const collection = this.col<Supplier>(COLLECTION_NAMES.suppliers);
      const total = await collection.countDocuments(query);
      const docs = await collection.find(query).sort({ createdAt: -1 }).skip(page.offset).limit(page.limit).toArray();
      return { items: stripMongoIds(docs), total };
    },
    findByIdAndWorkspace: async (id, workspaceId) =>
      stripMongoId(
        await this.col<Supplier>(COLLECTION_NAMES.suppliers).findOne({ id, workspaceId }),
      ),
    insert: async (supplier) => {
      await this.col<Supplier>(COLLECTION_NAMES.suppliers).insertOne({ ...supplier });
    },
    update: async (id, workspaceId, patch) =>
      stripMongoId(
        await this.col<Supplier>(COLLECTION_NAMES.suppliers).findOneAndUpdate(
          { id, workspaceId },
          { $set: patch },
          { returnDocument: 'after' },
        ),
      ),
  };

  batches: DataStore['batches'] = {
    listByWorkspace: async (workspaceId) =>
      stripMongoIds(
        await this.col<Batch>(COLLECTION_NAMES.batches)
          .find({ workspaceId })
          .sort({ createdAt: -1 })
          .toArray(),
      ),
    listByProductIds: async (workspaceId, productIds) =>
      stripMongoIds(await this.col<Batch>(COLLECTION_NAMES.batches)
        .find({ workspaceId, productId: { $in: productIds } }).toArray()),
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const query: Record<string, unknown> = { workspaceId };
      const productConstraints: Record<string, unknown>[] = [];
      if (filters.productId) productConstraints.push({ productId: filters.productId });
      if (filters.category) {
        const categoryRegex = { $regex: `^${escapeRegex(filters.category)}$`, $options: 'i' };
        const products = await this.col<Product>(COLLECTION_NAMES.products)
          .find({ workspaceId, category: categoryRegex }).toArray();
        productConstraints.push({ productId: { $in: products.map((product) => product.id) } });
      }
      if (productConstraints.length === 1) Object.assign(query, productConstraints[0]);
      else if (productConstraints.length > 1) query.$and = productConstraints;
      if (filters.supplierId) query.supplierId = filters.supplierId;
      if (filters.status) query.status = filters.status;
      const expiryExpressions: Record<string, unknown>[] = [];
      const parsedExpiry = { $dateFromString: {
        dateString: { $ifNull: ['$expiryDate', ''] }, format: '%Y-%m-%d', onError: null, onNull: null,
      } };
      const parseDate = (date: string) => ({ $dateFromString: { dateString: date, format: '%Y-%m-%d' } });
      if (filters.expiryFrom || filters.expiryTo) expiryExpressions.push({ $ne: [parsedExpiry, null] });
      if (filters.expiryFrom) expiryExpressions.push({ $gte: [parsedExpiry, parseDate(filters.expiryFrom)] });
      if (filters.expiryTo) expiryExpressions.push({ $lte: [parsedExpiry, parseDate(filters.expiryTo)] });
      if (filters.expiryStatus && filters.businessDate) {
        const date = filters.businessDate;
        const alertEnd = new Date(Date.parse(`${date}T00:00:00.000Z`) + (filters.alertWindowDays ?? 7) * 86_400_000)
          .toISOString().slice(0, 10);
        if (filters.expiryStatus === 'expired') expiryExpressions.push({ $lt: [parsedExpiry, parseDate(date)] });
        if (filters.expiryStatus === 'expires_today') expiryExpressions.push({ $eq: [parsedExpiry, parseDate(date)] });
        if (filters.expiryStatus === 'expiring_soon') expiryExpressions.push({ $and: [
          { $gt: [parsedExpiry, parseDate(date)] }, { $lte: [parsedExpiry, parseDate(alertEnd)] },
        ] });
        if (filters.expiryStatus === 'safe') expiryExpressions.push({ $gt: [parsedExpiry, parseDate(alertEnd)] });
        if (filters.expiryStatus === 'incomplete_data') expiryExpressions.push({ $eq: [parsedExpiry, null] });
      }
      if (expiryExpressions.length) {
        const existingAnd = Array.isArray(query.$and) ? query.$and as Record<string, unknown>[] : [];
        query.$and = [...existingAnd, { $expr: { $and: expiryExpressions } }];
      }
      const search = filters.search?.trim();
      if (search) {
        const regex = { $regex: escapeRegex(search), $options: 'i' };
        const products = await this.col<Product>(COLLECTION_NAMES.products).find({ workspaceId, name: regex }).toArray();
        const suppliers = await this.col<Supplier>(COLLECTION_NAMES.suppliers).find({ workspaceId, name: regex }).toArray();
        const alternatives = [
          { batchNumber: regex },
          { productId: { $in: products.map((product) => product.id) } },
          { supplierId: { $in: suppliers.map((supplier) => supplier.id) } },
        ];
        query.$or = alternatives;
      }
      const collection = this.col<Batch>(COLLECTION_NAMES.batches);
      const total = await collection.countDocuments(query);
      let summary: { units: number; eligible: number } | undefined;
      if (filters.includeSummary && filters.businessDate) {
        const activeRecallIds = filters.activeRecallIds ?? [];
        const [row] = await collection.aggregate([
          { $match: query },
          { $group: {
            _id: null,
            units: { $sum: '$quantity' },
            eligible: { $sum: { $cond: [{ $and: [
              { $ne: ['$status', 'archived'] },
              { $gt: ['$quantity', 0] },
              { $ne: ['$quarantined', true] },
              { $eq: [{ $size: { $setIntersection: [{ $ifNull: ['$recallIds', []] }, activeRecallIds] } }, 0] },
              { $gte: [
                { $dateFromString: { dateString: { $ifNull: ['$expiryDate', ''] }, format: '%Y-%m-%d', onError: null, onNull: null } },
                { $dateFromString: { dateString: filters.businessDate, format: '%Y-%m-%d' } },
              ] },
            ] }, 1, 0] } },
          } },
        ]).toArray();
        summary = { units: Number(row?.units ?? 0), eligible: Number(row?.eligible ?? 0) };
      }
      let docs: Batch[];
      if (filters.sort) {
        const direction = filters.sort === 'expiry_desc' ? -1 : 1;
        docs = await collection.aggregate([
          { $match: query },
          { $addFields: { __expirySort: { $ifNull: ['$expiryDate', '9999-12-31'] } } },
          { $sort: { __expirySort: direction, createdAt: -1 } },
          { $skip: page.offset },
          { $limit: page.limit },
          { $project: { __expirySort: 0 } },
        ]).toArray() as unknown as Batch[];
      } else {
        docs = await collection.find(query).sort({ createdAt: -1 }).skip(page.offset).limit(page.limit).toArray();
      }
      return { items: stripMongoIds(docs), total, ...(summary ? { summary } : {}) };
    },
    findByIdAndWorkspace: async (id, workspaceId) =>
      stripMongoId(
        await this.col<Batch>(COLLECTION_NAMES.batches).findOne({ id, workspaceId }),
      ),
    findByIdsAndWorkspace: async (ids, workspaceId) =>
      stripMongoIds(
        await this.col<Batch>(COLLECTION_NAMES.batches)
          .find({ workspaceId, id: { $in: ids } })
          .toArray(),
      ),
    findDuplicateInWorkspace: async (workspaceId, productId, batchNumberLower) =>
      stripMongoId(
        await this.col<Batch>(COLLECTION_NAMES.batches).findOne({
          workspaceId,
          productId,
          batchNumberNormalized: batchNumberLower,
        }),
      ),
    existsForProduct: async (workspaceId, productId) => {
      const doc = await this.col<Batch>(COLLECTION_NAMES.batches).findOne({
        workspaceId,
        productId,
      });
      return Boolean(doc);
    },
    insert: async (batch) => {
      const storedBatch = {
        ...batch,
        batchNumberNormalized: batch.batchNumber.toLowerCase(),
      } as Batch;
      await this.col<Batch>(COLLECTION_NAMES.batches).insertOne(storedBatch);
    },
    updateWithVersion: async (id, workspaceId, expectedVersion, patch) => {
      const updateDoc: Record<string, unknown> = {
        $set: { ...patch, version: expectedVersion + 1 },
      };
      return stripMongoId(
        await this.col<Batch>(COLLECTION_NAMES.batches).findOneAndUpdate(
          { id, workspaceId, version: expectedVersion },
          updateDoc,
          { returnDocument: 'after' },
        ),
      );
    },
  };

  movements: DataStore['movements'] = {
    listByWorkspace: async (workspaceId) =>
      stripMongoIds(
        await this.col<StockMovement>(COLLECTION_NAMES.stockMovements)
          .find({ workspaceId })
          .sort({ createdAt: -1 })
          .toArray(),
      ),
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const query: Record<string, unknown> = { workspaceId };
      if (filters.batchId) query.batchId = filters.batchId;
      if (filters.movementType) query.movementType = filters.movementType;
      if (filters.from || filters.to) {
        query.createdAt = {
          ...(filters.from ? { $gte: filters.from } : {}),
          ...(filters.to ? { $lte: `${filters.to}\uffff` } : {}),
        };
      }
      const search = filters.search?.trim();
      if (search) {
        const regex = { $regex: escapeRegex(search), $options: 'i' };
        query.$or = [{ productName: regex }, { batchNumber: regex }, { actorName: regex }, { reason: regex }];
      }
      const collection = this.col<StockMovement>(COLLECTION_NAMES.stockMovements);
      const total = await collection.countDocuments(query);
      const docs = await collection.find(query).sort({ createdAt: -1 }).skip(page.offset).limit(page.limit).toArray();
      return { items: stripMongoIds(docs), total };
    },
    findByIdempotencyKey: async (workspaceId, key) =>
      stripMongoId(
        await this.col<StockMovement>(COLLECTION_NAMES.stockMovements).findOne({
          workspaceId,
          idempotencyKey: key,
        }),
      ),
    insert: async (movement) => {
      await this.col<StockMovement>(COLLECTION_NAMES.stockMovements).insertOne({ ...movement });
    },
  };

  recalls: DataStore['recalls'] = {
    listByWorkspace: async (workspaceId) =>
      stripMongoIds(
        await this.col<RecallRecord>(COLLECTION_NAMES.recalls)
          .find({ workspaceId })
          .sort({ createdAt: -1 })
          .toArray(),
      ),
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const query: Record<string, unknown> = { workspaceId };
      if (filters.status) query.status = { $regex: `^${escapeRegex(filters.status)}$`, $options: 'i' };
      if (filters.from || filters.to) {
        query.noticeDate = {
          ...(filters.from ? { $gte: filters.from } : {}),
          ...(filters.to ? { $lte: filters.to } : {}),
        };
      }
      const collection = this.col<RecallRecord>(COLLECTION_NAMES.recalls);
      const total = await collection.countDocuments(query);
      const docs = await collection.find(query).sort({ createdAt: -1 }).skip(page.offset).limit(page.limit).toArray();
      return { items: stripMongoIds(docs), total };
    },
    findByIdAndWorkspace: async (id, workspaceId) =>
      stripMongoId(
        await this.col<RecallRecord>(COLLECTION_NAMES.recalls).findOne({ id, workspaceId }),
      ),
    findByIdsAndWorkspace: async (ids, workspaceId) =>
      stripMongoIds(
        await this.col<RecallRecord>(COLLECTION_NAMES.recalls)
          .find({ workspaceId, id: { $in: ids } })
          .toArray(),
      ),
    insert: async (recall) => {
      await this.col<RecallRecord>(COLLECTION_NAMES.recalls).insertOne({ ...recall });
    },
    update: async (id, workspaceId, patch) =>
      stripMongoId(
        await this.col<RecallRecord>(COLLECTION_NAMES.recalls).findOneAndUpdate(
          { id, workspaceId },
          { $set: patch },
          { returnDocument: 'after' },
        ),
      ),
  };

  wastage: DataStore['wastage'] = {
    listByWorkspace: async (workspaceId) =>
      stripMongoIds(
        await this.col<WastageRecord>(COLLECTION_NAMES.wastageRecords)
          .find({ workspaceId })
          .sort({ createdAt: -1 })
          .toArray(),
      ),
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const query: Record<string, unknown> = { workspaceId };
      if (filters.reason) query.reason = { $regex: `^${escapeRegex(filters.reason)}$`, $options: 'i' };
      if (filters.from || filters.to) {
        query.date = {
          ...(filters.from ? { $gte: filters.from } : {}),
          ...(filters.to ? { $lte: filters.to } : {}),
        };
      }
      if (filters.productId) {
        const batches = await this.col<Batch>(COLLECTION_NAMES.batches)
          .find({ workspaceId, productId: filters.productId }).toArray();
        const batchIds = batches.map((batch) => batch.id);
        if (batchIds.length === 0) return { items: [], total: 0, totals: { quantity: 0, estimatedLoss: 0, partialCost: false } };
        query.batchId = { $in: batchIds };
      }
      const collection = this.col<WastageRecord>(COLLECTION_NAMES.wastageRecords);
      const total = await collection.countDocuments(query);
      const [summary] = await collection.aggregate([
        { $match: query },
        { $group: {
          _id: null,
          quantity: { $sum: '$quantity' },
          estimatedLoss: { $sum: { $ifNull: ['$estimatedLoss', 0] } },
          missingCost: { $sum: { $cond: [{ $ne: ['$unitCostAvailable', true] }, 1, 0] } },
        } },
      ]).toArray();
      const docs = await collection.find(query).sort({ createdAt: -1 }).skip(page.offset).limit(page.limit).toArray();
      return {
        items: stripMongoIds(docs),
        total,
        totals: {
          quantity: Number(summary?.quantity ?? 0),
          estimatedLoss: Number(summary?.estimatedLoss ?? 0),
          partialCost: Number(summary?.missingCost ?? 0) > 0,
        },
      };
    },
    insert: async (record) => {
      await this.col<WastageRecord>(COLLECTION_NAMES.wastageRecords).insertOne({ ...record });
    },
  };

  notifications: DataStore['notifications'] = {
    listByWorkspace: async (workspaceId) =>
      stripMongoIds(
        await this.col<StoredNotification>(COLLECTION_NAMES.notifications)
          .find({ workspaceId })
          .sort({ createdAt: -1 })
          .toArray(),
      ),
    listPageByWorkspace: async (workspaceId, userId, page) => {
      const collection = this.col<StoredNotification>(COLLECTION_NAMES.notifications);
      const total = await collection.countDocuments({ workspaceId });
      const unreadCount = await collection.countDocuments({ workspaceId, readByUserIds: { $ne: userId } });
      const docs = await collection.find({ workspaceId }).sort({ createdAt: -1 })
        .skip(page.offset).limit(page.limit).toArray();
      return { items: stripMongoIds(docs), total, unreadCount };
    },
    findByIdAndWorkspace: async (id, workspaceId) =>
      stripMongoId(
        await this.col<StoredNotification>(COLLECTION_NAMES.notifications).findOne({
          id,
          workspaceId,
        }),
      ),
    insertIfAbsent: async (notification) => {
      const result = await this.col<StoredNotification>(COLLECTION_NAMES.notifications).updateOne(
        { workspaceId: notification.workspaceId, dedupeKey: notification.dedupeKey },
        { $setOnInsert: { ...notification } },
        { upsert: true },
      );
      return (result.upsertedCount ?? 0) > 0;
    },
    markRead: async (id, workspaceId, userId) => {
      const existing = await this.col<StoredNotification>(
        COLLECTION_NAMES.notifications,
      ).findOne({ id, workspaceId });
      if (!existing) return false;
      await this.col<StoredNotification>(COLLECTION_NAMES.notifications).updateOne(
        { id, workspaceId },
        { $addToSet: { readByUserIds: userId } },
      );
      return true;
    },
    markAllRead: async (workspaceId, userId) => {
      await this.col<StoredNotification>(COLLECTION_NAMES.notifications).updateMany(
        { workspaceId },
        { $addToSet: { readByUserIds: userId } },
      );
    },
  };

  auditEvents: DataStore['auditEvents'] = {
    listByWorkspace: async (workspaceId) =>
      stripMongoIds(
        await this.col<AuditEvent>(COLLECTION_NAMES.auditEvents)
          .find({ workspaceId })
          .sort({ createdAt: -1 })
          .toArray(),
      ),
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const query: Record<string, unknown> = { workspaceId };
      if (filters.action) query.action = { $regex: `^${escapeRegex(filters.action)}$`, $options: 'i' };
      if (filters.actorId) query.actorId = filters.actorId;
      if (filters.entity) query.affectedEntity = { $regex: escapeRegex(filters.entity), $options: 'i' };
      if (filters.from || filters.to) {
        query.createdAt = {
          ...(filters.from ? { $gte: filters.from } : {}),
          ...(filters.to ? { $lte: `${filters.to}\uffff` } : {}),
        };
      }
      const collection = this.col<AuditEvent>(COLLECTION_NAMES.auditEvents);
      const total = await collection.countDocuments(query);
      const docs = await collection.find(query).sort({ createdAt: -1 }).skip(page.offset).limit(page.limit).toArray();
      return { items: stripMongoIds(docs), total };
    },
    insert: async (event) => {
      await this.col<AuditEvent>(COLLECTION_NAMES.auditEvents).insertOne({ ...event });
    },
  };
}
