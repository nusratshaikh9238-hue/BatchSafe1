export type Role = 'Admin' | 'Manager' | 'Staff' | 'Auditor';

export type ExpiryStatus =
  | 'safe'
  | 'expiring_soon'
  | 'expires_today'
  | 'expired'
  | 'incomplete_data';

export type MovementType = 'receipt' | 'issue' | 'adjustment' | 'wastage';

export type WastageReason = 'Expired' | 'Damaged / Spoiled' | 'Recall Disposal';

export interface Workspace {
  id: string;
  name: string;
  location: string;
  timezone: string;
  expiryAlertWindowDays: number;
  status: 'active' | 'archived';
  createdAt: string;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: 'Active' | 'Suspended';
  isOwner: boolean;
  createdAt: string;
}

export interface Product {
  id: string;
  workspaceId: string;
  name: string;
  sku: string;
  category: string;
  unit: string;
  description?: string;
  status: 'active' | 'archived';
  createdAt: string;
}

export interface Supplier {
  id: string;
  workspaceId: string;
  name: string;
  categoryTag: string;
  contactName?: string;
  contactPhone?: string;
  status: 'active' | 'archived';
  createdAt: string;
}

export interface Batch {
  id: string;
  workspaceId: string;
  productId: string;
  supplierId?: string;
  batchNumber: string;
  quantity: number;
  initialQuantity: number;
  unit: string;
  unitCost?: number;
  receivedDate: string;
  mfgDate?: string;
  expiryDate?: string;
  recallIds: string[];
  quarantined: boolean;
  status: 'active' | 'depleted' | 'archived';
  version: number;
  createdAt: string;
}

export interface EnrichedBatch extends Batch {
  productName: string;
  productSku: string;
  productCategory: string;
  supplierName: string;
  expiryStatus: ExpiryStatus;
  daysRemaining: number | null;
  isRecalled: boolean;
  activeRecallRefs: string[];
  eligibleForFefo: boolean;
  eligibilityReason: string;
  fefoRank: number | null;
}

export interface StockMovement {
  id: string;
  workspaceId: string;
  batchId: string;
  productName: string;
  batchNumber: string;
  movementType: MovementType;
  quantityDelta: number;
  resultingQuantity: number;
  reason: string;
  actorId: string;
  actorName: string;
  actorRole: Role;
  idempotencyKey?: string;
  createdAt: string;
}

export interface RecallRecord {
  id: string;
  workspaceId: string;
  reference: string;
  noticeDate: string;
  description: string;
  affectedBatchIds: string[];
  status: 'Active' | 'Resolved';
  resolutionNote?: string;
  closedByName?: string;
  closedAt?: string;
  createdById: string;
  createdByName: string;
  createdAt: string;
}

export interface WastageRecord {
  id: string;
  workspaceId: string;
  batchId: string;
  productName: string;
  batchNumber: string;
  unit: string;
  quantity: number;
  reason: WastageReason;
  date: string;
  estimatedLoss?: number;
  unitCostAvailable: boolean;
  actorId: string;
  actorName: string;
  movementId: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  workspaceId: string;
  dedupeKey: string;
  type: 'recall' | 'expired' | 'expiring_soon' | 'incomplete_data';
  sourceType: 'user_entered' | 'system_generated';
  title: string;
  detail: string;
  batchId?: string;
  recallId?: string;
  actionRoute: string;
  actionLabel: string;
  isRead: boolean;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  workspaceId: string;
  actorId: string;
  actorName: string;
  actorRole: Role;
  action: string;
  affectedEntity: string;
  beforeAfter: string;
  reason?: string;
  outcome: 'success' | 'rejected';
  correlationRef?: string;
  createdAt: string;
}

export interface DashboardSummary {
  businessDate: string;
  activeBatchesCount: number;
  activeProductsCount: number;
  activeSuppliersCount: number;
  expiringCount: number;
  expiringSoon7dCount: number;
  expiredBatchesCount: number;
  expiredUnitsCount: number;
  recalledBatchesCount: number;
  recalledUnitsCount: number;
  wastage30dUnits: number;
  wastage30dEstimatedLoss: number;
  wastageCostPartial: boolean;
  batchDataCompletenessPct: number;
  activeRecallsBadgeCount: number;
  unreadNotificationsCount: number;
}

export interface WorkspaceBootstrap {
  workspace: Workspace;
  currentUser: UserProfile;
  summary: DashboardSummary;
  products: Product[];
  suppliers: Supplier[];
  batches: EnrichedBatch[];
  movements: StockMovement[];
  recalls: RecallRecord[];
  wastage: WastageRecord[];
  notifications: NotificationItem[];
  auditEvents: AuditEvent[];
  users: UserProfile[];
}
