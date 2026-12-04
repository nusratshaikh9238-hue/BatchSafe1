import type {
  AuditEvent,
  Batch,
  Product,
  RecallRecord,
  StockMovement,
  StoredMembership,
  StoredNotification,
  StoredSession,
  StoredUser,
  Supplier,
  WastageRecord,
  Workspace,
} from '../models/schemas.ts';

export interface PageRequest { offset: number; limit: number }
export interface PageResult<T> { items: T[]; total: number }
export interface BatchPageSummary { units: number; eligible: number }

export interface DataStore {
  readonly kind: 'json' | 'mongodb';
  ping(): Promise<boolean>;
  close(): Promise<void>;
  transaction<T>(work: (store: DataStore) => Promise<T>): Promise<T>;
  rateLimits: {
    consume(key: string, windowMs: number, maxRequests: number, nowMs: number): Promise<{
      allowed: boolean;
      remaining: number;
      resetAt: number;
    }>;
  };

  workspaces: {
    findById(id: string): Promise<Workspace | null>;
    listActive(): Promise<Workspace[]>;
    insert(workspace: Workspace): Promise<void>;
    update(id: string, patch: Partial<Workspace>): Promise<Workspace | null>;
  };

  users: {
    findById(id: string): Promise<StoredUser | null>;
    findByEmail(emailLower: string): Promise<StoredUser | null>;
    findByIds(ids: string[]): Promise<StoredUser[]>;
    insert(user: StoredUser): Promise<void>;
    update(id: string, patch: Partial<StoredUser>): Promise<StoredUser | null>;
  };

  memberships: {
    findByUserAndWorkspace(userId: string, workspaceId: string): Promise<StoredMembership | null>;
    findFirstByUser(userId: string): Promise<StoredMembership | null>;
    listByWorkspace(workspaceId: string): Promise<StoredMembership[]>;
    insert(membership: StoredMembership): Promise<void>;
    update(id: string, patch: Partial<StoredMembership>): Promise<StoredMembership | null>;
  };

  sessions: {
    findByTokenId(tokenId: string): Promise<StoredSession | null>;
    insert(session: StoredSession): Promise<void>;
    revoke(tokenId: string, revokedAt: string): Promise<void>;
    revokeUserWorkspaceSessions(userId: string, workspaceId: string, revokedAt: string): Promise<void>;
  };

  products: {
    listByWorkspace(workspaceId: string): Promise<Product[]>;
    findByIdsAndWorkspace(ids: string[], workspaceId: string): Promise<Product[]>;
    listPageByWorkspace(workspaceId: string, filters: { search?: string; category?: string; status?: string }, page: PageRequest): Promise<PageResult<Product>>;
    findByIdAndWorkspace(id: string, workspaceId: string): Promise<Product | null>;
    findDuplicateInWorkspace(workspaceId: string, skuLower: string, nameLower: string): Promise<Product | null>;
    insert(product: Product): Promise<void>;
    update(id: string, workspaceId: string, patch: Partial<Product>): Promise<Product | null>;
    deleteByIdAndWorkspace(id: string, workspaceId: string): Promise<boolean>;
  };

  suppliers: {
    listByWorkspace(workspaceId: string): Promise<Supplier[]>;
    findByIdsAndWorkspace(ids: string[], workspaceId: string): Promise<Supplier[]>;
    listPageByWorkspace(workspaceId: string, filters: { search?: string; categoryTag?: string; status?: string }, page: PageRequest): Promise<PageResult<Supplier>>;
    findByIdAndWorkspace(id: string, workspaceId: string): Promise<Supplier | null>;
    insert(supplier: Supplier): Promise<void>;
    update(id: string, workspaceId: string, patch: Partial<Supplier>): Promise<Supplier | null>;
  };

  batches: {
    listByWorkspace(workspaceId: string): Promise<Batch[]>;
    listByProductIds(workspaceId: string, productIds: string[]): Promise<Batch[]>;
    listPageByWorkspace(workspaceId: string, filters: {
      productId?: string; supplierId?: string; status?: string; search?: string; category?: string;
      expiryStatus?: string; expiryFrom?: string; expiryTo?: string; businessDate?: string; alertWindowDays?: number;
      sort?: 'expiry_asc' | 'expiry_desc'; includeSummary?: boolean; activeRecallIds?: string[];
    }, page: PageRequest): Promise<PageResult<Batch> & { summary?: BatchPageSummary }>;
    findByIdAndWorkspace(id: string, workspaceId: string): Promise<Batch | null>;
    findByIdsAndWorkspace(ids: string[], workspaceId: string): Promise<Batch[]>;
    findDuplicateInWorkspace(
      workspaceId: string,
      productId: string,
      batchNumberLower: string,
    ): Promise<Batch | null>;
    existsForProduct(workspaceId: string, productId: string): Promise<boolean>;
    insert(batch: Batch): Promise<void>;
    updateWithVersion(
      id: string,
      workspaceId: string,
      expectedVersion: number,
      patch: Partial<Batch>,
    ): Promise<Batch | null>;
  };

  movements: {
    listByWorkspace(workspaceId: string): Promise<StockMovement[]>;
    listPageByWorkspace(workspaceId: string, filters: { batchId?: string; movementType?: string; search?: string; from?: string; to?: string }, page: PageRequest): Promise<PageResult<StockMovement>>;
    findByIdempotencyKey(workspaceId: string, key: string): Promise<StockMovement | null>;
    insert(movement: StockMovement): Promise<void>;
  };

  recalls: {
    listByWorkspace(workspaceId: string): Promise<RecallRecord[]>;
    listPageByWorkspace(workspaceId: string, filters: { status?: string; from?: string; to?: string }, page: PageRequest): Promise<PageResult<RecallRecord>>;
    findByIdAndWorkspace(id: string, workspaceId: string): Promise<RecallRecord | null>;
    findByIdsAndWorkspace(ids: string[], workspaceId: string): Promise<RecallRecord[]>;
    insert(recall: RecallRecord): Promise<void>;
    update(id: string, workspaceId: string, patch: Partial<RecallRecord>): Promise<RecallRecord | null>;
  };

  wastage: {
    listByWorkspace(workspaceId: string): Promise<WastageRecord[]>;
    listPageByWorkspace(workspaceId: string, filters: { reason?: string; from?: string; to?: string; productId?: string }, page: PageRequest): Promise<PageResult<WastageRecord> & { totals: { quantity: number; estimatedLoss: number; partialCost: boolean } }>;
    insert(record: WastageRecord): Promise<void>;
  };

  notifications: {
    listByWorkspace(workspaceId: string): Promise<StoredNotification[]>;
    listPageByWorkspace(workspaceId: string, userId: string, page: PageRequest): Promise<PageResult<StoredNotification> & { unreadCount: number }>;
    findByIdAndWorkspace(id: string, workspaceId: string): Promise<StoredNotification | null>;
    insertIfAbsent(notification: StoredNotification): Promise<boolean>;
    markRead(id: string, workspaceId: string, userId: string): Promise<boolean>;
    markAllRead(workspaceId: string, userId: string): Promise<void>;
  };

  auditEvents: {
    listByWorkspace(workspaceId: string): Promise<AuditEvent[]>;
    listPageByWorkspace(workspaceId: string, filters: { action?: string; actorId?: string; entity?: string; from?: string; to?: string }, page: PageRequest): Promise<PageResult<AuditEvent>>;
    insert(event: AuditEvent): Promise<void>;
  };
}
