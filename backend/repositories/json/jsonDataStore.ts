import fs from 'fs';
import path from 'path';
import crypto from 'node:crypto';
import type { BatchSafeDatabase } from '../../models/schemas.ts';
import type { DataStore } from '../interfaces.ts';
import { createSeedDatabase } from './seed.ts';
import { computeExpiryStatus, isValidIsoDate } from '../../utils/date.ts';

export class JsonDataStore implements DataStore {
  readonly kind = 'json' as const;
  private readonly filePath: string;
  private db: BatchSafeDatabase | null = null;
  private transactionTail: Promise<void> = Promise.resolve();
  private readonly rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  private load(): BatchSafeDatabase {
    if (this.db) return this.db;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed: unknown = JSON.parse(raw);
        const collections = [
          'workspaces', 'users', 'memberships', 'products', 'suppliers', 'batches',
          'stockMovements', 'recalls', 'wastageRecords', 'notifications', 'auditEvents', 'sessions',
        ];
        if (
          typeof parsed !== 'object' || parsed === null ||
          collections.some((name) => !Array.isArray((parsed as Record<string, unknown>)[name]))
        ) {
          throw new Error('Invalid database shape.');
        }
        this.db = parsed as BatchSafeDatabase;
        return this.db;
      } catch (error) {
        throw new Error(`JSON database at '${this.filePath}' is unreadable or invalid; refusing to replace it.`, { cause: error });
      }
    }
    this.db = createSeedDatabase();
    this.flush();
    return this.db;
  }

  private flush(): void {
    if (!this.db) return;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpFile = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(this.db, null, 2), 'utf8');
    fs.renameSync(tmpFile, this.filePath);
  }

  async transaction<T>(work: (store: DataStore) => Promise<T>): Promise<T> {
    let release!: () => void;
    const previous = this.transactionTail;
    this.transactionTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    const snapshotPath = `${this.filePath}.${process.pid}.${crypto.randomUUID()}.transaction`;
    const transactionStore = new JsonDataStore(snapshotPath);
    try {
      fs.writeFileSync(snapshotPath, JSON.stringify(this.load()), 'utf8');
      const result = await work(transactionStore);
      this.db = structuredClone(transactionStore.load());
      this.flush();
      return result;
    } finally {
      try {
        await transactionStore.close();
      } finally {
        try {
          fs.rmSync(snapshotPath, { force: true });
        } finally {
          release();
        }
      }
    }
  }

  rateLimits: DataStore['rateLimits'] = {
    consume: async (key, windowMs, maxRequests, nowMs) => {
      let bucket = this.rateLimitBuckets.get(key);
      if (!bucket || bucket.resetAt <= nowMs) {
        bucket = { count: 0, resetAt: nowMs + windowMs };
        this.rateLimitBuckets.set(key, bucket);
      }
      const allowed = bucket.count < maxRequests;
      if (allowed) bucket.count += 1;
      if (this.rateLimitBuckets.size > 5000) {
        for (const [bucketKey, value] of this.rateLimitBuckets) {
          if (value.resetAt <= nowMs) this.rateLimitBuckets.delete(bucketKey);
        }
      }
      return { allowed, remaining: Math.max(0, maxRequests - bucket.count), resetAt: bucket.resetAt };
    },
  };

  async ping(): Promise<boolean> {
    this.load();
    return true;
  }

  async close(): Promise<void> {
    this.flush();
    this.db = null;
  }

  workspaces: DataStore['workspaces'] = {
    findById: async (id) => {
      const db = this.load();
      return db.workspaces.find((w) => w.id === id) ?? null;
    },
    listActive: async () => {
      const db = this.load();
      return db.workspaces.filter((w) => w.status === 'active');
    },
    insert: async (workspace) => {
      const db = this.load();
      db.workspaces.push(workspace);
      this.flush();
    },
    update: async (id, patch) => {
      const db = this.load();
      const ws = db.workspaces.find((w) => w.id === id);
      if (!ws) return null;
      Object.assign(ws, patch);
      this.flush();
      return ws;
    },
  };

  users: DataStore['users'] = {
    findById: async (id) => {
      const db = this.load();
      return db.users.find((u) => u.id === id) ?? null;
    },
    findByEmail: async (emailLower) => {
      const db = this.load();
      return db.users.find((u) => u.email.toLowerCase() === emailLower.toLowerCase()) ?? null;
    },
    findByIds: async (ids) => {
      const db = this.load();
      const idSet = new Set(ids);
      return db.users.filter((u) => idSet.has(u.id));
    },
    insert: async (user) => {
      const db = this.load();
      db.users.push(user);
      this.flush();
    },
    update: async (id, patch) => {
      const db = this.load();
      const user = db.users.find((u) => u.id === id);
      if (!user) return null;
      Object.assign(user, patch);
      this.flush();
      return user;
    },
  };

  memberships: DataStore['memberships'] = {
    findByUserAndWorkspace: async (userId, workspaceId) => {
      const db = this.load();
      return (
        db.memberships.find((m) => m.userId === userId && m.workspaceId === workspaceId) ?? null
      );
    },
    findFirstByUser: async (userId) => {
      const db = this.load();
      return db.memberships.find((m) => m.userId === userId) ?? null;
    },
    listByWorkspace: async (workspaceId) => {
      const db = this.load();
      return db.memberships.filter((m) => m.workspaceId === workspaceId);
    },
    insert: async (membership) => {
      const db = this.load();
      db.memberships.push(membership);
      this.flush();
    },
    update: async (id, patch) => {
      const db = this.load();
      const m = db.memberships.find((item) => item.id === id);
      if (!m) return null;
      Object.assign(m, patch);
      this.flush();
      return m;
    },
  };

  sessions: DataStore['sessions'] = {
    findByTokenId: async (tokenId) => {
      const db = this.load();
      return db.sessions.find((s) => s.tokenId === tokenId) ?? null;
    },
    insert: async (session) => {
      const db = this.load();
      db.sessions.push(session);
      this.flush();
    },
    revoke: async (tokenId, revokedAt) => {
      const db = this.load();
      const s = db.sessions.find((ses) => ses.tokenId === tokenId);
      if (s && !s.revokedAt) {
        s.revokedAt = revokedAt;
        this.flush();
      }
    },
    revokeUserWorkspaceSessions: async (userId, workspaceId, revokedAt) => {
      const db = this.load();
      let changed = false;
      for (const s of db.sessions) {
        if (s.userId === userId && s.workspaceId === workspaceId && !s.revokedAt) {
          s.revokedAt = revokedAt;
          changed = true;
        }
      }
      if (changed) this.flush();
    },
  };

  products: DataStore['products'] = {
    listByWorkspace: async (workspaceId) => {
      const db = this.load();
      return db.products.filter((p) => p.workspaceId === workspaceId);
    },
    findByIdsAndWorkspace: async (ids, workspaceId) => {
      const idSet = new Set(ids);
      return this.load().products.filter((p) => p.workspaceId === workspaceId && idSet.has(p.id));
    },
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const q = filters.search?.trim().toLowerCase() ?? '';
      const matched = this.load().products.filter((p) => p.workspaceId === workspaceId)
        .filter((p) => !filters.status || p.status === filters.status)
        .filter((p) => !filters.category || p.category.toLowerCase() === filters.category.toLowerCase())
        .filter((p) => !q || [p.name, p.sku, p.category].some((value) => value.toLowerCase().includes(q)))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { items: matched.slice(page.offset, page.offset + page.limit), total: matched.length };
    },
    findByIdAndWorkspace: async (id, workspaceId) => {
      const db = this.load();
      return db.products.find((p) => p.id === id && p.workspaceId === workspaceId) ?? null;
    },
    findDuplicateInWorkspace: async (workspaceId, skuLower, nameLower) => {
      const db = this.load();
      return (
        db.products.find(
          (p) =>
            p.workspaceId === workspaceId &&
            (p.sku.toLowerCase() === skuLower || p.name.toLowerCase() === nameLower),
        ) ?? null
      );
    },
    insert: async (product) => {
      const db = this.load();
      db.products.unshift(product);
      this.flush();
    },
    update: async (id, workspaceId, patch) => {
      const db = this.load();
      const p = db.products.find((item) => item.id === id && item.workspaceId === workspaceId);
      if (!p) return null;
      Object.assign(p, patch);
      this.flush();
      return p;
    },
    deleteByIdAndWorkspace: async (id, workspaceId) => {
      const db = this.load();
      const idx = db.products.findIndex((p) => p.id === id && p.workspaceId === workspaceId);
      if (idx === -1) return false;
      db.products.splice(idx, 1);
      this.flush();
      return true;
    },
  };

  suppliers: DataStore['suppliers'] = {
    listByWorkspace: async (workspaceId) => {
      const db = this.load();
      return db.suppliers.filter((s) => s.workspaceId === workspaceId);
    },
    findByIdsAndWorkspace: async (ids, workspaceId) => {
      const idSet = new Set(ids);
      return this.load().suppliers.filter((s) => s.workspaceId === workspaceId && idSet.has(s.id));
    },
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const q = filters.search?.trim().toLowerCase() ?? '';
      const matched = this.load().suppliers.filter((s) => s.workspaceId === workspaceId)
        .filter((s) => !filters.status || s.status === filters.status)
        .filter((s) => !filters.categoryTag || s.categoryTag.toLowerCase() === filters.categoryTag.toLowerCase())
        .filter((s) => !q || [s.name, s.categoryTag, s.contactName ?? ''].some((value) => value.toLowerCase().includes(q)))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { items: matched.slice(page.offset, page.offset + page.limit), total: matched.length };
    },
    findByIdAndWorkspace: async (id, workspaceId) => {
      const db = this.load();
      return db.suppliers.find((s) => s.id === id && s.workspaceId === workspaceId) ?? null;
    },
    insert: async (supplier) => {
      const db = this.load();
      db.suppliers.unshift(supplier);
      this.flush();
    },
    update: async (id, workspaceId, patch) => {
      const db = this.load();
      const s = db.suppliers.find((item) => item.id === id && item.workspaceId === workspaceId);
      if (!s) return null;
      Object.assign(s, patch);
      this.flush();
      return s;
    },
  };

  batches: DataStore['batches'] = {
    listByWorkspace: async (workspaceId) => {
      const db = this.load();
      return db.batches.filter((b) => b.workspaceId === workspaceId);
    },
    listByProductIds: async (workspaceId, productIds) => {
      const idSet = new Set(productIds);
      return this.load().batches.filter((b) => b.workspaceId === workspaceId && idSet.has(b.productId));
    },
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const db = this.load();
      const productById = new Map(db.products.filter((p) => p.workspaceId === workspaceId).map((p) => [p.id, p]));
      const supplierById = new Map(db.suppliers.filter((s) => s.workspaceId === workspaceId).map((s) => [s.id, s]));
      const q = filters.search?.trim().toLowerCase() ?? '';
      let matched = db.batches.filter((b) => b.workspaceId === workspaceId)
        .filter((b) => !filters.productId || b.productId === filters.productId)
        .filter((b) => !filters.supplierId || b.supplierId === filters.supplierId)
        .filter((b) => !filters.status || b.status === filters.status)
        .filter((b) => {
          if (!filters.expiryFrom && !filters.expiryTo) return true;
          return isValidIsoDate(b.expiryDate) &&
            (!filters.expiryFrom || b.expiryDate >= filters.expiryFrom) &&
            (!filters.expiryTo || b.expiryDate <= filters.expiryTo);
        })
        .filter((b) => !filters.category || productById.get(b.productId)?.category.toLowerCase() === filters.category.toLowerCase())
        .filter((b) => !filters.expiryStatus || (filters.businessDate !== undefined && computeExpiryStatus(b.expiryDate, filters.alertWindowDays ?? 7, filters.businessDate).expiryStatus === filters.expiryStatus))
        .filter((b) => !q || b.batchNumber.toLowerCase().includes(q) || (productById.get(b.productId)?.name.toLowerCase().includes(q) ?? false) || (supplierById.get(b.supplierId ?? '')?.name.toLowerCase().includes(q) ?? false));
      if (filters.sort) {
        const direction = filters.sort === 'expiry_desc' ? -1 : 1;
        matched = matched.sort((a, b) => direction * (a.expiryDate ?? '9999-12-31').localeCompare(b.expiryDate ?? '9999-12-31'));
      } else {
        matched = matched.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      }
      const result = { items: matched.slice(page.offset, page.offset + page.limit), total: matched.length };
      if (!filters.includeSummary) return result;
      const activeRecallIds = new Set(filters.activeRecallIds ?? []);
      return {
        ...result,
        summary: {
          units: matched.reduce((sum, batch) => sum + batch.quantity, 0),
          eligible: matched.filter((batch) =>
            batch.status !== 'archived' && batch.quantity > 0 && !batch.quarantined &&
            !batch.recallIds.some((recallId) => activeRecallIds.has(recallId)) &&
            filters.businessDate !== undefined &&
            !['expired', 'incomplete_data'].includes(computeExpiryStatus(batch.expiryDate, filters.alertWindowDays ?? 7, filters.businessDate).expiryStatus),
          ).length,
        },
      };
    },
    findByIdAndWorkspace: async (id, workspaceId) => {
      const db = this.load();
      return db.batches.find((b) => b.id === id && b.workspaceId === workspaceId) ?? null;
    },
    findByIdsAndWorkspace: async (ids, workspaceId) => {
      const db = this.load();
      const idSet = new Set(ids);
      return db.batches.filter((b) => b.workspaceId === workspaceId && idSet.has(b.id));
    },
    findDuplicateInWorkspace: async (workspaceId, productId, batchNumberLower) => {
      const db = this.load();
      return (
        db.batches.find(
          (b) =>
            b.workspaceId === workspaceId &&
            b.productId === productId &&
            b.batchNumber.toLowerCase() === batchNumberLower,
        ) ?? null
      );
    },
    existsForProduct: async (workspaceId, productId) => {
      const db = this.load();
      return db.batches.some((b) => b.workspaceId === workspaceId && b.productId === productId);
    },
    insert: async (batch) => {
      const db = this.load();
      db.batches.unshift(batch);
      this.flush();
    },
    updateWithVersion: async (id, workspaceId, expectedVersion, patch) => {
      const db = this.load();
      const batch = db.batches.find((b) => b.id === id && b.workspaceId === workspaceId);
      if (!batch || batch.version !== expectedVersion) return null;
      Object.assign(batch, patch, { version: expectedVersion + 1 });
      this.flush();
      return batch;
    },
  };

  movements: DataStore['movements'] = {
    listByWorkspace: async (workspaceId) => {
      const db = this.load();
      return db.stockMovements.filter((m) => m.workspaceId === workspaceId);
    },
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const q = filters.search?.trim().toLowerCase() ?? '';
      const matched = this.load().stockMovements.filter((m) => m.workspaceId === workspaceId)
        .filter((m) => !filters.batchId || m.batchId === filters.batchId)
        .filter((m) => !filters.movementType || m.movementType === filters.movementType)
        .filter((m) => !filters.from || m.createdAt.slice(0, 10) >= filters.from)
        .filter((m) => !filters.to || m.createdAt.slice(0, 10) <= filters.to)
        .filter((m) => !q || [m.productName, m.batchNumber, m.actorName, m.reason].some((value) => value.toLowerCase().includes(q)))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { items: matched.slice(page.offset, page.offset + page.limit), total: matched.length };
    },
    findByIdempotencyKey: async (workspaceId, key) => {
      const db = this.load();
      return (
        db.stockMovements.find((m) => m.workspaceId === workspaceId && m.idempotencyKey === key) ??
        null
      );
    },
    insert: async (movement) => {
      const db = this.load();
      db.stockMovements.unshift(movement);
      this.flush();
    },
  };

  recalls: DataStore['recalls'] = {
    listByWorkspace: async (workspaceId) => {
      const db = this.load();
      return db.recalls.filter((r) => r.workspaceId === workspaceId);
    },
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const matched = this.load().recalls.filter((r) => r.workspaceId === workspaceId)
        .filter((r) => !filters.status || r.status.toLowerCase() === filters.status.toLowerCase())
        .filter((r) => !filters.from || r.noticeDate >= filters.from)
        .filter((r) => !filters.to || r.noticeDate <= filters.to)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { items: matched.slice(page.offset, page.offset + page.limit), total: matched.length };
    },
    findByIdAndWorkspace: async (id, workspaceId) => {
      const db = this.load();
      return db.recalls.find((r) => r.id === id && r.workspaceId === workspaceId) ?? null;
    },
    findByIdsAndWorkspace: async (ids, workspaceId) => {
      const db = this.load();
      const idSet = new Set(ids);
      return db.recalls.filter((r) => r.workspaceId === workspaceId && idSet.has(r.id));
    },
    insert: async (recall) => {
      const db = this.load();
      db.recalls.unshift(recall);
      this.flush();
    },
    update: async (id, workspaceId, patch) => {
      const db = this.load();
      const rec = db.recalls.find((r) => r.id === id && r.workspaceId === workspaceId);
      if (!rec) return null;
      Object.assign(rec, patch);
      this.flush();
      return rec;
    },
  };

  wastage: DataStore['wastage'] = {
    listByWorkspace: async (workspaceId) => {
      const db = this.load();
      return db.wastageRecords.filter((w) => w.workspaceId === workspaceId);
    },
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const db = this.load();
      const productByBatch = new Map(db.batches.filter((b) => b.workspaceId === workspaceId).map((b) => [b.id, b.productId]));
      const matched = db.wastageRecords.filter((w) => w.workspaceId === workspaceId)
        .filter((w) => !filters.reason || w.reason.toLowerCase() === filters.reason.toLowerCase())
        .filter((w) => !filters.from || w.date >= filters.from)
        .filter((w) => !filters.to || w.date <= filters.to)
        .filter((w) => !filters.productId || productByBatch.get(w.batchId) === filters.productId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return {
        items: matched.slice(page.offset, page.offset + page.limit),
        total: matched.length,
        totals: {
          quantity: matched.reduce((sum, record) => sum + record.quantity, 0),
          estimatedLoss: matched.reduce((sum, record) => sum + (record.estimatedLoss ?? 0), 0),
          partialCost: matched.some((record) => !record.unitCostAvailable),
        },
      };
    },
    insert: async (record) => {
      const db = this.load();
      db.wastageRecords.unshift(record);
      this.flush();
    },
  };

  notifications: DataStore['notifications'] = {
    listByWorkspace: async (workspaceId) => {
      const db = this.load();
      return db.notifications.filter((n) => n.workspaceId === workspaceId);
    },
    listPageByWorkspace: async (workspaceId, userId, page) => {
      const matched = this.load().notifications.filter((n) => n.workspaceId === workspaceId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return {
        items: matched.slice(page.offset, page.offset + page.limit),
        total: matched.length,
        unreadCount: matched.filter((n) => !n.readByUserIds.includes(userId)).length,
      };
    },
    findByIdAndWorkspace: async (id, workspaceId) => {
      const db = this.load();
      return db.notifications.find((n) => n.id === id && n.workspaceId === workspaceId) ?? null;
    },
    insertIfAbsent: async (notification) => {
      const db = this.load();
      const exists = db.notifications.some(
        (n) => n.workspaceId === notification.workspaceId && n.dedupeKey === notification.dedupeKey,
      );
      if (exists) return false;
      db.notifications.unshift(notification);
      this.flush();
      return true;
    },
    markRead: async (id, workspaceId, userId) => {
      const db = this.load();
      const ntf = db.notifications.find((n) => n.id === id && n.workspaceId === workspaceId);
      if (!ntf) return false;
      if (!ntf.readByUserIds.includes(userId)) {
        ntf.readByUserIds.push(userId);
        this.flush();
      }
      return true;
    },
    markAllRead: async (workspaceId, userId) => {
      const db = this.load();
      let changed = false;
      for (const n of db.notifications) {
        if (n.workspaceId === workspaceId && !n.readByUserIds.includes(userId)) {
          n.readByUserIds.push(userId);
          changed = true;
        }
      }
      if (changed) this.flush();
    },
  };

  auditEvents: DataStore['auditEvents'] = {
    listByWorkspace: async (workspaceId) => {
      const db = this.load();
      return db.auditEvents.filter((a) => a.workspaceId === workspaceId);
    },
    listPageByWorkspace: async (workspaceId, filters, page) => {
      const matched = this.load().auditEvents.filter((e) => e.workspaceId === workspaceId)
        .filter((e) => !filters.action || e.action.toLowerCase() === filters.action.toLowerCase())
        .filter((e) => !filters.actorId || e.actorId === filters.actorId)
        .filter((e) => !filters.entity || e.affectedEntity.toLowerCase().includes(filters.entity.toLowerCase()))
        .filter((e) => !filters.from || e.createdAt.slice(0, 10) >= filters.from)
        .filter((e) => !filters.to || e.createdAt.slice(0, 10) <= filters.to)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return { items: matched.slice(page.offset, page.offset + page.limit), total: matched.length };
    },
    insert: async (event) => {
      const db = this.load();
      db.auditEvents.unshift(event);
      this.flush();
    },
  };
}
