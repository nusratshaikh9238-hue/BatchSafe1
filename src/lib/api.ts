import type {
  Batch,
  Product,
  RecallRecord,
  Role,
  StockMovement,
  Supplier,
  WastageReason,
  WastageRecord,
  Workspace,
  WorkspaceBootstrap,
} from '../types/batchsafe';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let inMemoryToken: string | null = null;
const apiBaseUrl = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${apiBaseUrl}${path}`;
}

export function setInMemoryAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function getInMemoryAuthToken(): string | null {
  return inMemoryToken;
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  let response: Response;
  try {
    response = await fetch(apiUrl(path), { ...init, headers });
  } catch {
    throw new ApiError(
      'Network connection interrupted. Refresh the workspace to confirm whether the action completed before retrying.',
      0,
    );
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    if (contentType.includes('application/json')) {
      try {
        const body = (await response.json()) as { error?: string };
        if (body.error) message = body.error;
      } catch {
        // ignore JSON parse fallback
      }
    }
    throw new ApiError(message, response.status);
  }

  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }
  return undefined as T;
}

export function fetchAuthStatus() {
  return apiRequest<{ needsWorkspaceClaim: boolean }>('/api/auth/status');
}

export function loginUser(email: string, password: string) {
  return apiRequest<{ token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function registerWorkspace(payload: {
  businessName: string;
  adminName: string;
  email: string;
  password: string;
  expiryAlertWindowDays: number;
}) {
  return apiRequest<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function logoutUser() {
  return apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
}

export function fetchWorkspaceBootstrap() {
  return apiRequest<WorkspaceBootstrap>('/api/workspace/bootstrap');
}

export function updateWorkspaceSettings(payload: {
  name: string;
  location: string;
  expiryAlertWindowDays: number;
}) {
  return apiRequest<{ workspace: Workspace }>('/api/workspace/settings', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function createWorkspaceUser(payload: {
  name: string;
  email: string;
  role: Role;
  password: string;
}) {
  return apiRequest<{ ok: boolean; userId: string }>('/api/workspace/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateUserStatus(userId: string, status: 'Active' | 'Suspended') {
  return apiRequest<{ ok: boolean }>(`/api/workspace/users/${encodeURIComponent(userId)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export function updateUserRole(userId: string, role: Role) {
  return apiRequest<{ ok: boolean }>(`/api/workspace/users/${encodeURIComponent(userId)}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export function createProduct(payload: {
  name: string;
  category: string;
  sku?: string;
  unit: string;
  description?: string;
}) {
  return apiRequest<{ product: Product }>('/api/products', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateProduct(
  id: string,
  payload: { name?: string; category?: string; unit?: string; status?: 'active' | 'archived' },
) {
  return apiRequest<{ product: Product }>(`/api/products/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function deleteProduct(id: string) {
  return apiRequest<{ ok: boolean }>(`/api/products/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function createSupplier(payload: {
  name: string;
  categoryTag: string;
  contactName?: string;
  contactPhone?: string;
}) {
  return apiRequest<{ supplier: Supplier }>('/api/suppliers', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateSupplier(
  id: string,
  payload: { name: string; categoryTag: string; contactName?: string; contactPhone?: string },
) {
  return apiRequest<{ supplier: Supplier }>(`/api/suppliers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function receiveBatch(payload: {
  productId: string;
  supplierId?: string;
  batchNumber: string;
  quantity: number;
  receivedDate?: string;
  mfgDate?: string;
  expiryDate: string;
  unitCost?: number | '';
}) {
  return apiRequest<{ batch: Batch }>('/api/batches', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function correctBatch(
  id: string,
  payload: { expiryDate?: string; mfgDate?: string; reason: string },
) {
  return apiRequest<{ batch: Batch }>(`/api/batches/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function recordStockMovement(payload: {
  batchId: string;
  movementType: 'receipt' | 'issue' | 'adjustment';
  quantity: number;
  direction?: 'increase' | 'decrease';
  reason?: string;
  idempotencyKey: string;
  expectedVersion?: number;
}) {
  return apiRequest<{ movement: StockMovement; deduplicated?: boolean }>('/api/movements', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createRecall(payload: {
  reference: string;
  noticeDate: string;
  description: string;
  affectedBatchIds: string[];
}) {
  return apiRequest<{ recall: RecallRecord }>('/api/recalls', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function resolveRecall(id: string, resolutionNote: string) {
  return apiRequest<{ recall: RecallRecord }>(`/api/recalls/${encodeURIComponent(id)}/resolve`, {
    method: 'POST',
    body: JSON.stringify({ resolutionNote }),
  });
}

export function recordWastage(payload: {
  batchId: string;
  quantity: number;
  reason: WastageReason;
  notes?: string;
  idempotencyKey: string;
}) {
  return apiRequest<{ wastageRecord: WastageRecord; deduplicated?: boolean }>('/api/wastage', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function markNotificationRead(id: string) {
  return apiRequest<{ ok: boolean }>(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
  });
}

export function markAllNotificationsRead() {
  return apiRequest<{ ok: boolean }>('/api/notifications/read-all', {
    method: 'POST',
  });
}

export async function downloadReportCsv(type: 'expiry' | 'inventory' | 'recalls' | 'wastage'): Promise<void> {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const response = await fetch(apiUrl(`/api/reports/export?type=${encodeURIComponent(type)}`), { headers });
  if (!response.ok) {
    let message = 'Failed to export CSV report.';
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // ignore
    }
    throw new ApiError(message, response.status);
  }
  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] ?? `batchsafe-${type}.csv`;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
