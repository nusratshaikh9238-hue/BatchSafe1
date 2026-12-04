import type {
  AuditEvent,
  Batch,
  NotificationItem,
  Product,
  RecallRecord,
  Role,
  StockMovement,
  Supplier,
  WastageRecord,
  WastageReason,
  Workspace,
} from '../../frontend/types/batchsafe.ts';

export type {
  AuditEvent,
  Batch,
  NotificationItem,
  Product,
  RecallRecord,
  Role,
  StockMovement,
  Supplier,
  WastageRecord,
  WastageReason,
  Workspace,
};

export interface StoredUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  salt: string;
  status: 'Active' | 'Suspended';
  createdAt: string;
}

export interface StoredMembership {
  id: string;
  workspaceId: string;
  userId: string;
  role: Role;
  isOwner: boolean;
  status: 'Active' | 'Suspended';
}

export interface StoredNotification extends Omit<NotificationItem, 'isRead'> {
  readByUserIds: string[];
}

export interface StoredSession {
  tokenId: string;
  userId: string;
  workspaceId: string;
  expiresAt: string;
  revokedAt?: string;
}

export interface BatchSafeDatabase {
  workspaces: Workspace[];
  users: StoredUser[];
  memberships: StoredMembership[];
  products: Product[];
  suppliers: Supplier[];
  batches: Batch[];
  stockMovements: StockMovement[];
  recalls: RecallRecord[];
  wastageRecords: WastageRecord[];
  notifications: StoredNotification[];
  auditEvents: AuditEvent[];
  sessions: StoredSession[];
}

export const COLLECTION_NAMES = {
  workspaces: 'workspaces',
  users: 'users',
  memberships: 'memberships',
  sessions: 'sessions',
  products: 'products',
  suppliers: 'suppliers',
  batches: 'batches',
  stockMovements: 'stockMovements',
  recalls: 'recalls',
  wastageRecords: 'wastageRecords',
  notifications: 'notifications',
  auditEvents: 'auditEvents',
} as const;

export interface IndexSpec {
  collection: (typeof COLLECTION_NAMES)[keyof typeof COLLECTION_NAMES];
  keys: Record<string, 1 | -1>;
  unique?: boolean;
  sparse?: boolean;
  partialFilterExpression?: Record<string, unknown>;
}

export const COLLECTION_INDEX_SPECS: IndexSpec[] = [
  { collection: 'workspaces', keys: { id: 1 }, unique: true },
  { collection: 'users', keys: { id: 1 }, unique: true },
  { collection: 'users', keys: { email: 1 }, unique: true },
  { collection: 'users', keys: { emailNormalized: 1 }, unique: true },
  { collection: 'memberships', keys: { id: 1 }, unique: true },
  { collection: 'memberships', keys: { workspaceId: 1, userId: 1 }, unique: true },
  { collection: 'sessions', keys: { tokenId: 1 }, unique: true },
  { collection: 'sessions', keys: { expiresAt: 1 } },
  { collection: 'products', keys: { id: 1 }, unique: true },
  { collection: 'products', keys: { workspaceId: 1, name: 1 } },
  { collection: 'products', keys: { workspaceId: 1, createdAt: -1 } },
  { collection: 'products', keys: { workspaceId: 1, status: 1, createdAt: -1 } },
  { collection: 'products', keys: { workspaceId: 1, sku: 1 }, unique: true },
  { collection: 'products', keys: { workspaceId: 1, nameNormalized: 1 }, unique: true },
  { collection: 'products', keys: { workspaceId: 1, skuNormalized: 1 }, unique: true },
  { collection: 'suppliers', keys: { id: 1 }, unique: true },
  { collection: 'suppliers', keys: { workspaceId: 1, name: 1 } },
  { collection: 'suppliers', keys: { workspaceId: 1, createdAt: -1 } },
  { collection: 'suppliers', keys: { workspaceId: 1, status: 1, createdAt: -1 } },
  { collection: 'batches', keys: { id: 1 }, unique: true },
  { collection: 'batches', keys: { workspaceId: 1, productId: 1, batchNumberNormalized: 1 }, unique: true },
  { collection: 'batches', keys: { workspaceId: 1, productId: 1, batchNumber: 1 }, unique: true },
  { collection: 'batches', keys: { workspaceId: 1, productId: 1, createdAt: -1 } },
  { collection: 'batches', keys: { workspaceId: 1, supplierId: 1, createdAt: -1 } },
  { collection: 'batches', keys: { workspaceId: 1, expiryDate: 1, status: 1 } },
  { collection: 'stockMovements', keys: { id: 1 }, unique: true },
  { collection: 'stockMovements', keys: { workspaceId: 1, createdAt: -1 } },
  { collection: 'stockMovements', keys: { workspaceId: 1, batchId: 1, createdAt: -1 } },
  {
    collection: 'stockMovements',
    keys: { workspaceId: 1, idempotencyKey: 1 },
    unique: true,
    partialFilterExpression: { idempotencyKey: { $exists: true } },
  },
  { collection: 'recalls', keys: { id: 1 }, unique: true },
  { collection: 'recalls', keys: { workspaceId: 1, status: 1, createdAt: -1 } },
  { collection: 'wastageRecords', keys: { id: 1 }, unique: true },
  { collection: 'wastageRecords', keys: { workspaceId: 1, date: -1 } },
  { collection: 'wastageRecords', keys: { workspaceId: 1, createdAt: -1 } },
  { collection: 'notifications', keys: { id: 1 }, unique: true },
  { collection: 'notifications', keys: { workspaceId: 1, dedupeKey: 1 }, unique: true },
  { collection: 'notifications', keys: { workspaceId: 1, createdAt: -1 } },
  { collection: 'auditEvents', keys: { id: 1 }, unique: true },
  { collection: 'auditEvents', keys: { workspaceId: 1, createdAt: -1 } },
];
