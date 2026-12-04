import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import type { Role, WastageReason } from './src/types/batchsafe.ts';
import {
  createSessionForUser,
  hashPassword,
  needsSeedWorkspaceClaim,
  requireAuth,
  requireRole,
  verifyEnvPasscode,
  verifyPassword,
} from './server/auth.ts';
import {
  appendAuditEvent,
  computeDashboardSummary,
  enrichWorkspaceBatches,
  getBusinessDate,
  isValidIsoDate,
  syncExpiryNotifications,
} from './server/domain.ts';
import { getDb, saveDb } from './server/store.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const VALID_ROLES: Role[] = ['Admin', 'Manager', 'Staff', 'Auditor'];
const VALID_WASTAGE_REASONS: WastageReason[] = ['Expired', 'Damaged / Spoiled', 'Recall Disposal'];

// Basic in-memory login rate limiter (NFR-SEC-05)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function checkLoginRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 25) return false;
  entry.count += 1;
  return true;
}

function asTrimmedString(val: unknown, maxLen = 200): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const sanitized = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${sanitized.replace(/"/g, '""')}"`;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const corsOrigins = (process.env.CORS_ORIGIN ?? '').split(',').map((origin) => origin.trim()).filter(Boolean);
  app.use((req, res, next) => {
    const origin = req.header('origin');
    if (origin && corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '256kb' }));

  // Initialize DB & run startup expiry notification scan
  const bootDb = getDb();
  let bootDirty = false;
  for (const ws of bootDb.workspaces) {
    if (syncExpiryNotifications(bootDb, ws.id)) bootDirty = true;
  }
  if (bootDirty) saveDb(bootDb);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'BatchSafe API' });
  });

  // Auth status (non-sensitive)
  app.get('/api/auth/status', (_req, res) => {
    res.json({
      needsWorkspaceClaim: needsSeedWorkspaceClaim(),
    });
  });

  // Login (FR-AUTH-02, FR-AUTH-06)
  app.post('/api/auth/login', (req, res) => {
    const clientIp = req.ip || 'local';
    if (!checkLoginRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many login attempts. Please wait a minute and try again.' });
      return;
    }

    const email = asTrimmedString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const db = getDb();
    const user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const membership = db.memberships.find((m) => m.userId === user.id);
    if (!membership) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.status === 'Suspended' || membership.status === 'Suspended') {
      res.status(403).json({ error: 'Account is suspended. Contact your workspace administrator.' });
      return;
    }

    const envPasscode = process.env.BATCHSAFE_WORKSPACE_PASSCODE?.trim();
    const isSeedWorkspace = membership.workspaceId === 'ws_freshbasket';
    const claimNeeded = isSeedWorkspace && needsSeedWorkspaceClaim();

    if (envPasscode && isSeedWorkspace) {
      if (!verifyEnvPasscode(password, envPasscode)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
    } else if (claimNeeded) {
      if (password.length < 4) {
        res.status(400).json({ error: 'Choose a workspace passcode of at least 4 characters to activate.' });
        return;
      }
      // Atomically claim and scrypt-hash passcode for seeded workspace users
      const seedMembers = db.memberships.filter((m) => m.workspaceId === 'ws_freshbasket');
      for (const m of seedMembers) {
        const seedUser = db.users.find((u) => u.id === m.userId);
        if (seedUser && !seedUser.passwordHash) {
          const { salt, hash } = hashPassword(password);
          seedUser.salt = salt;
          seedUser.passwordHash = hash;
        }
      }
      saveDb(db);
    } else {
      if (!verifyPassword(password, user.salt, user.passwordHash)) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
    }

    appendAuditEvent(db, {
      workspaceId: membership.workspaceId,
      actorId: user.id,
      actorName: user.name,
      actorRole: membership.role,
      action: 'USER_LOGIN',
      affectedEntity: `User ${user.email}`,
      beforeAfter: `Signed in as ${membership.role}`,
      outcome: 'success',
    });
    saveDb(db);

    const token = createSessionForUser(user.id, membership.workspaceId);
    res.json({ token });
  });

  // Register new workspace (FR-AUTH-01, FR-ORG-01)
  app.post('/api/auth/register', (req, res) => {
    const businessName = asTrimmedString(req.body?.businessName, 120);
    const adminName = asTrimmedString(req.body?.adminName, 100);
    const email = asTrimmedString(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const rawWindow = Number(req.body?.expiryAlertWindowDays ?? 30);

    if (!businessName || !adminName || !email || !email.includes('@')) {
      res.status(400).json({ error: 'Business name, administrator name, and valid email are required.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    if (!Number.isFinite(rawWindow) || rawWindow < 1 || rawWindow > 180) {
      res.status(400).json({ error: 'Expiry alert window must be between 1 and 180 days.' });
      return;
    }

    const db = getDb();
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const wsId = `ws_${crypto.randomUUID().slice(0, 8)}`;
    const userId = `usr_${crypto.randomUUID().slice(0, 8)}`;
    const { salt, hash } = hashPassword(password);
    const now = new Date().toISOString();

    db.workspaces.push({
      id: wsId,
      name: businessName,
      location: 'India',
      timezone: 'Asia/Kolkata (IST)',
      expiryAlertWindowDays: Math.round(rawWindow),
      status: 'active',
      createdAt: now,
    });

    db.users.push({
      id: userId,
      name: adminName,
      email,
      passwordHash: hash,
      salt,
      status: 'Active',
      createdAt: now,
    });

    db.memberships.push({
      id: `mem_${crypto.randomUUID().slice(0, 8)}`,
      workspaceId: wsId,
      userId,
      role: 'Admin',
      isOwner: true,
      status: 'Active',
    });

    appendAuditEvent(db, {
      workspaceId: wsId,
      actorId: userId,
      actorName: adminName,
      actorRole: 'Admin',
      action: 'WORKSPACE_CREATED',
      affectedEntity: businessName,
      beforeAfter: `Alert window: ${Math.round(rawWindow)} days`,
      outcome: 'success',
    });

    saveDb(db);
    const token = createSessionForUser(userId, wsId);
    res.status(201).json({ token });
  });

  // Logout (FR-AUTH-03)
  app.post('/api/auth/logout', requireAuth, (req, res) => {
    const db = getDb();
    const auth = req.auth!;
    const ses = db.sessions.find((s) => s.tokenId === auth.tokenId);
    if (ses) {
      ses.revokedAt = new Date().toISOString();
    }
    appendAuditEvent(db, {
      workspaceId: auth.workspace.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'USER_LOGOUT',
      affectedEntity: `User ${auth.user.email}`,
      beforeAfter: 'Session invalidated',
      outcome: 'success',
    });
    saveDb(db);
    res.json({ ok: true });
  });

  // Workspace bootstrap (strictly scoped to req.auth.workspace.id)
  app.get('/api/workspace/bootstrap', requireAuth, (req, res) => {
    const auth = req.auth!;
    const wsId = auth.workspace.id;
    const db = getDb();

    if (syncExpiryNotifications(db, wsId)) {
      saveDb(db);
    }

    const businessDate = getBusinessDate(auth.workspace.timezone);
    const products = db.products.filter((p) => p.workspaceId === wsId);
    const suppliers = db.suppliers.filter((s) => s.workspaceId === wsId);
    const batches = db.batches.filter((b) => b.workspaceId === wsId);
    const recalls = db.recalls.filter((r) => r.workspaceId === wsId);
    const movements = db.stockMovements.filter((m) => m.workspaceId === wsId);
    const wastage = db.wastageRecords.filter((w) => w.workspaceId === wsId);

    const enrichedBatches = enrichWorkspaceBatches(
      auth.workspace,
      batches,
      products,
      suppliers,
      recalls,
      businessDate,
    );

    const notifications = db.notifications
      .filter((n) => n.workspaceId === wsId)
      .map((n) => ({
        id: n.id,
        workspaceId: n.workspaceId,
        dedupeKey: n.dedupeKey,
        type: n.type,
        sourceType: n.sourceType,
        title: n.title,
        detail: n.detail,
        batchId: n.batchId,
        recallId: n.recallId,
        actionRoute: n.actionRoute,
        actionLabel: n.actionLabel,
        isRead: n.readByUserIds.includes(auth.user.id),
        createdAt: n.createdAt,
      }));

    const unreadNotificationsCount = notifications.filter((n) => !n.isRead).length;

    const summary = computeDashboardSummary(
      auth.workspace,
      products,
      suppliers,
      enrichedBatches,
      recalls,
      wastage,
      unreadNotificationsCount,
      businessDate,
    );

    const auditEvents =
      auth.membership.role === 'Staff'
        ? []
        : db.auditEvents.filter((a) => a.workspaceId === wsId);

    const users = db.memberships
      .filter((m) => m.workspaceId === wsId)
      .map((m) => {
        const u = db.users.find((usr) => usr.id === m.userId);
        return u
          ? {
              id: u.id,
              name: u.name,
              email: u.email,
              role: m.role,
              status: m.status,
              isOwner: m.isOwner,
              createdAt: u.createdAt,
            }
          : null;
      })
      .filter((u): u is NonNullable<typeof u> => Boolean(u));

    const currentUser = {
      id: auth.user.id,
      name: auth.user.name,
      email: auth.user.email,
      role: auth.membership.role,
      status: auth.membership.status,
      isOwner: auth.membership.isOwner,
      createdAt: auth.user.createdAt,
    };

    res.json({
      workspace: auth.workspace,
      currentUser,
      summary,
      products,
      suppliers,
      batches: enrichedBatches,
      movements,
      recalls,
      wastage,
      notifications,
      auditEvents,
      users: auth.membership.role === 'Admin' ? users : [],
    });
  });

  // Update Workspace Settings (Admin only — FR-ORG-01, FR-ORG-02)
  app.patch('/api/workspace/settings', requireAuth, requireRole(['Admin']), (req, res) => {
    const auth = req.auth!;
    const name = asTrimmedString(req.body?.name, 120);
    const location = asTrimmedString(req.body?.location, 80);
    const windowDays = Number(req.body?.expiryAlertWindowDays);

    if (!name) {
      res.status(400).json({ error: 'Business name is required.' });
      return;
    }
    if (!Number.isFinite(windowDays) || windowDays < 1 || windowDays > 180) {
      res.status(400).json({ error: 'Expiry alert window must be between 1 and 180 days.' });
      return;
    }

    const db = getDb();
    const ws = db.workspaces.find((w) => w.id === auth.workspace.id);
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found.' });
      return;
    }

    const prevName = ws.name;
    const prevWindow = ws.expiryAlertWindowDays;
    ws.name = name;
    if (location) ws.location = location;
    ws.expiryAlertWindowDays = Math.round(windowDays);

    syncExpiryNotifications(db, ws.id);
    appendAuditEvent(db, {
      workspaceId: ws.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'WORKSPACE_SETTINGS_UPDATED',
      affectedEntity: ws.name,
      beforeAfter: `Name: ${prevName} → ${ws.name}; Alert window: ${prevWindow}d → ${ws.expiryAlertWindowDays}d`,
      outcome: 'success',
    });

    saveDb(db);
    res.json({ workspace: ws });
  });

  // Invite / Create User (Admin only — FR-AUTH-01, FR-AUTH-05)
  app.post('/api/workspace/users', requireAuth, requireRole(['Admin']), (req, res) => {
    const auth = req.auth!;
    const name = asTrimmedString(req.body?.name, 100);
    const email = asTrimmedString(req.body?.email, 160).toLowerCase();
    const role = req.body?.role as Role;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!name || !email || !email.includes('@')) {
      res.status(400).json({ error: 'Valid name and email are required.' });
      return;
    }
    if (!VALID_ROLES.includes(role)) {
      res.status(400).json({ error: 'Invalid role selected.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Initial password must be at least 6 characters.' });
      return;
    }

    const db = getDb();
    if (db.users.some((u) => u.email.toLowerCase() === email)) {
      res.status(409).json({ error: 'A user with this email already exists.' });
      return;
    }

    const userId = `usr_${crypto.randomUUID().slice(0, 8)}`;
    const { salt, hash } = hashPassword(password);
    const now = new Date().toISOString();

    db.users.push({
      id: userId,
      name,
      email,
      passwordHash: hash,
      salt,
      status: 'Active',
      createdAt: now,
    });

    db.memberships.push({
      id: `mem_${crypto.randomUUID().slice(0, 8)}`,
      workspaceId: auth.workspace.id,
      userId,
      role,
      isOwner: false,
      status: 'Active',
    });

    appendAuditEvent(db, {
      workspaceId: auth.workspace.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'USER_PROVISIONED',
      affectedEntity: `${name} (${email})`,
      beforeAfter: `Role assigned: ${role}`,
      outcome: 'success',
    });

    saveDb(db);
    res.status(201).json({ ok: true, userId });
  });

  // Activate / Suspend User (Admin only — FR-AUTH-06)
  app.patch('/api/workspace/users/:id/status', requireAuth, requireRole(['Admin']), (req, res) => {
    const auth = req.auth!;
    const targetUserId = req.params.id;
    const status = req.body?.status === 'Suspended' ? 'Suspended' : 'Active';

    const db = getDb();
    const membership = db.memberships.find(
      (m) => m.workspaceId === auth.workspace.id && m.userId === targetUserId,
    );
    const user = db.users.find((u) => u.id === targetUserId);
    if (!membership || !user) {
      res.status(404).json({ error: 'Workspace user not found.' });
      return;
    }
    if (membership.isOwner) {
      res.status(400).json({ error: 'Workspace owner cannot be suspended.' });
      return;
    }
    if (targetUserId === auth.user.id && status === 'Suspended') {
      res.status(400).json({ error: 'You cannot suspend your own active administrator account.' });
      return;
    }

    const prevStatus = membership.status;
    membership.status = status;
    user.status = status;

    if (status === 'Suspended') {
      for (const s of db.sessions) {
        if (s.userId === targetUserId && s.workspaceId === auth.workspace.id && !s.revokedAt) {
          s.revokedAt = new Date().toISOString();
        }
      }
    }

    appendAuditEvent(db, {
      workspaceId: auth.workspace.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: status === 'Suspended' ? 'USER_SUSPENDED' : 'USER_ACTIVATED',
      affectedEntity: `${user.name} (${user.email})`,
      beforeAfter: `Status: ${prevStatus} → ${status}`,
      outcome: 'success',
    });

    saveDb(db);
    res.json({ ok: true });
  });

  // Update User Role (Admin only — FR-AUTH-05)
  app.patch('/api/workspace/users/:id/role', requireAuth, requireRole(['Admin']), (req, res) => {
    const auth = req.auth!;
    const targetUserId = req.params.id;
    const role = req.body?.role as Role;
    if (!VALID_ROLES.includes(role)) {
      res.status(400).json({ error: 'Unsupported role.' });
      return;
    }

    const db = getDb();
    const membership = db.memberships.find(
      (m) => m.workspaceId === auth.workspace.id && m.userId === targetUserId,
    );
    const user = db.users.find((u) => u.id === targetUserId);
    if (!membership || !user) {
      res.status(404).json({ error: 'Workspace user not found.' });
      return;
    }
    if (membership.isOwner) {
      res.status(400).json({ error: 'Workspace owner role cannot be changed.' });
      return;
    }

    const prevRole = membership.role;
    membership.role = role;

    appendAuditEvent(db, {
      workspaceId: auth.workspace.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'USER_ROLE_CHANGED',
      affectedEntity: `${user.name} (${user.email})`,
      beforeAfter: `Role: ${prevRole} → ${role}`,
      outcome: 'success',
    });

    saveDb(db);
    res.json({ ok: true });
  });

  // Products (FR-PROD-01 to 04)
  app.post('/api/products', requireAuth, requireRole(['Admin', 'Manager']), (req, res) => {
    const auth = req.auth!;
    const name = asTrimmedString(req.body?.name, 140);
    const category = asTrimmedString(req.body?.category, 80);
    const sku =
      asTrimmedString(req.body?.sku, 60).toUpperCase() ||
      `SKU-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const unit = asTrimmedString(req.body?.unit, 30) || 'units';
    const description = asTrimmedString(req.body?.description, 240);

    if (!name || !category) {
      res.status(400).json({ error: 'Product name and category are required.' });
      return;
    }

    const db = getDb();
    const duplicate = db.products.find(
      (p) =>
        p.workspaceId === auth.workspace.id &&
        (p.sku.toLowerCase() === sku.toLowerCase() || p.name.toLowerCase() === name.toLowerCase()),
    );
    if (duplicate) {
      res.status(409).json({ error: 'A product with this name or SKU already exists in this workspace.' });
      return;
    }

    const product = {
      id: `prod_${crypto.randomUUID().slice(0, 8)}`,
      workspaceId: auth.workspace.id,
      name,
      sku,
      category,
      unit,
      description: description || undefined,
      status: 'active' as const,
      createdAt: new Date().toISOString(),
    };
    db.products.unshift(product);

    appendAuditEvent(db, {
      workspaceId: auth.workspace.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'PRODUCT_CREATED',
      affectedEntity: `${product.name} (${product.sku})`,
      beforeAfter: `Category: ${product.category}`,
      outcome: 'success',
    });

    saveDb(db);
    res.status(201).json({ product });
  });

  app.patch('/api/products/:id', requireAuth, requireRole(['Admin', 'Manager']), (req, res) => {
    const auth = req.auth!;
    const db = getDb();
    const product = db.products.find(
      (p) => p.id === req.params.id && p.workspaceId === auth.workspace.id,
    );
    if (!product) {
      res.status(404).json({ error: 'Product not found in this workspace.' });
      return;
    }

    const name = asTrimmedString(req.body?.name, 140) || product.name;
    const category = asTrimmedString(req.body?.category, 80) || product.category;
    const unit = asTrimmedString(req.body?.unit, 30) || product.unit;
    const status = req.body?.status === 'archived' ? 'archived' : 'active';

    const prev = `${product.name} · ${product.category} · ${product.status}`;
    product.name = name;
    product.category = category;
    product.unit = unit;
    product.status = status;

    appendAuditEvent(db, {
      workspaceId: auth.workspace.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'PRODUCT_UPDATED',
      affectedEntity: `${product.name} (${product.sku})`,
      beforeAfter: `${prev} → ${name} · ${category} · ${status}`,
      outcome: 'success',
    });

    saveDb(db);
    res.json({ product });
  });

  app.delete('/api/products/:id', requireAuth, requireRole(['Admin', 'Manager']), (req, res) => {
    const auth = req.auth!;
    const db = getDb();
    const idx = db.products.findIndex(
      (p) => p.id === req.params.id && p.workspaceId === auth.workspace.id,
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Product not found in this workspace.' });
      return;
    }
    const product = db.products[idx];
    const hasLinkedBatches = db.batches.some(
      (b) => b.workspaceId === auth.workspace.id && b.productId === product.id,
    );
    if (hasLinkedBatches) {
      res.status(409).json({
        error:
          'Cannot delete a product with linked batch stock or history (FR-PROD-04). Archive it instead to preserve traceability.',
      });
      return;
    }

    db.products.splice(idx, 1);
    appendAuditEvent(db, {
      workspaceId: auth.workspace.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'PRODUCT_DELETED',
      affectedEntity: `${product.name} (${product.sku})`,
      beforeAfter: 'Removed unused catalogue item',
      outcome: 'success',
    });
    saveDb(db);
    res.json({ ok: true });
  });

  // Suppliers (FR-SUP-01 to 03)
  app.post('/api/suppliers', requireAuth, requireRole(['Admin', 'Manager']), (req, res) => {
    const auth = req.auth!;
    const name = asTrimmedString(req.body?.name, 140);
    const categoryTag = asTrimmedString(req.body?.categoryTag, 40) || 'General';
    const contactName = asTrimmedString(req.body?.contactName, 100);
    const contactPhone = asTrimmedString(req.body?.contactPhone, 40);

    if (!name) {
      res.status(400).json({ error: 'Supplier name is required.' });
      return;
    }

    const db = getDb();
    const supplier = {
      id: `sup_${crypto.randomUUID().slice(0, 8)}`,
      workspaceId: auth.workspace.id,
      name,
      categoryTag,
      contactName: contactName || undefined,
      contactPhone: contactPhone || undefined,
      status: 'active' as const,
      createdAt: new Date().toISOString(),
    };
    db.suppliers.unshift(supplier);

    appendAuditEvent(db, {
      workspaceId: auth.workspace.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'SUPPLIER_CREATED',
      affectedEntity: supplier.name,
      beforeAfter: `Tag: ${supplier.categoryTag}`,
      outcome: 'success',
    });

    saveDb(db);
    res.status(201).json({ supplier });
  });

  app.patch('/api/suppliers/:id', requireAuth, requireRole(['Admin', 'Manager']), (req, res) => {
    const auth = req.auth!;
    const db = getDb();
    const supplier = db.suppliers.find(
      (s) => s.id === req.params.id && s.workspaceId === auth.workspace.id,
    );
    if (!supplier) {
      res.status(404).json({ error: 'Supplier not found.' });
      return;
    }
    const name = asTrimmedString(req.body?.name, 140);
    if (!name) {
      res.status(400).json({ error: 'Supplier name is required.' });
      return;
    }
    supplier.name = name;
    supplier.categoryTag = asTrimmedString(req.body?.categoryTag, 40) || supplier.categoryTag;
    supplier.contactName = asTrimmedString(req.body?.contactName, 100) || undefined;
    supplier.contactPhone = asTrimmedString(req.body?.contactPhone, 40) || undefined;

    appendAuditEvent(db, {
      workspaceId: auth.workspace.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'SUPPLIER_UPDATED',
      affectedEntity: supplier.name,
      beforeAfter: `Updated supplier contact/details`,
      outcome: 'success',
    });
    saveDb(db);
    res.json({ supplier });
  });

  // Receive / Create Batch (FR-BATCH-01 to 05)
  app.post('/api/batches', requireAuth, requireRole(['Admin', 'Manager', 'Staff']), (req, res) => {
    const auth = req.auth!;
    const productId = asTrimmedString(req.body?.productId, 60);
    const supplierId = asTrimmedString(req.body?.supplierId, 60);
    const batchNumber = asTrimmedString(req.body?.batchNumber, 60).toUpperCase();
    const quantity = Number(req.body?.quantity);
    const expiryDate = asTrimmedString(req.body?.expiryDate, 20);
    const mfgDate = asTrimmedString(req.body?.mfgDate, 20);
    const receivedDate =
      asTrimmedString(req.body?.receivedDate, 20) || getBusinessDate(auth.workspace.timezone);
    const unitCostRaw = req.body?.unitCost;
    const unitCost =
      unitCostRaw !== undefined && unitCostRaw !== '' && Number.isFinite(Number(unitCostRaw))
        ? Number(unitCostRaw)
        : undefined;

    if (!productId || !batchNumber) {
      res.status(400).json({ error: 'Product and Batch / Lot # are required.' });
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isInteger(quantity)) {
      res.status(400).json({ error: 'Received quantity must be a positive whole number.' });
      return;
    }
    if (!isValidIsoDate(expiryDate)) {
      res.status(400).json({ error: 'A valid expiry date (YYYY-MM-DD) is required.' });
      return;
    }
    if (mfgDate && !isValidIsoDate(mfgDate)) {
      res.status(400).json({ error: 'Manufacturing date must be valid (YYYY-MM-DD) or left blank.' });
      return;
    }
    if (mfgDate && mfgDate > expiryDate) {
      res.status(400).json({ error: 'Manufacturing date cannot be later than expiry date.' });
      return;
    }
    if (unitCost !== undefined && unitCost < 0) {
      res.status(400).json({ error: 'Unit cost cannot be negative.' });
      return;
    }

    const db = getDb();
    const product = db.products.find(
      (p) => p.id === productId && p.workspaceId === auth.workspace.id,
    );
    if (!product) {
      res.status(404).json({ error: 'Selected product was not found in this workspace.' });
      return;
    }
    if (supplierId) {
      const supplier = db.suppliers.find(
        (s) => s.id === supplierId && s.workspaceId === auth.workspace.id,
      );
      if (!supplier) {
        res.status(404).json({ error: 'Selected supplier was not found in this workspace.' });
        return;
      }
    }

    // Duplicate check scoped to workspace + product + batchNumber (FR-BATCH-05)
    const duplicate = db.batches.find(
      (b) =>
        b.workspaceId === auth.workspace.id &&
        b.productId === productId &&
        b.batchNumber.toLowerCase() === batchNumber.toLowerCase(),
    );
    if (duplicate) {
      res.status(409).json({
        error: `Batch ${batchNumber} already exists for ${product.name}. Use Stock Movements to receive additional stock into an existing lot or enter a distinct lot number.`,
      });
      return;
    }

    const now = new Date().toISOString();
    const batchId = `bat_${crypto.randomUUID().slice(0, 8)}`;
    const movementId = `mov_${crypto.randomUUID().slice(0, 8)}`;

    const batch = {
      id: batchId,
      workspaceId: auth.workspace.id,
      productId,
      supplierId: supplierId || undefined,
      batchNumber,
      quantity,
      initialQuantity: quantity,
      unit: product.unit,
      unitCost,
      receivedDate,
      mfgDate: mfgDate || undefined,
      expiryDate,
      recallIds: [],
      quarantined: false,
      status: 'active' as const,
      version: 1,
      createdAt: now,
    };

    const movement = {
      id: movementId,
      workspaceId: auth.workspace.id,
      batchId,
      productName: product.name,
      batchNumber,
      movementType: 'receipt' as const,
      quantityDelta: quantity,
      resultingQuantity: quantity,
      reason: 'Initial batch receipt',
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      createdAt: now,
    };

    db.batches.unshift(batch);
    db.stockMovements.unshift(movement);
    syncExpiryNotifications(db, auth.workspace.id);

    appendAuditEvent(db, {
      workspaceId: auth.workspace.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'STOCK_RECEIPT',
      affectedEntity: `Batch ${batchNumber}`,
      beforeAfter: `Qty: 0 → ${quantity} ${product.unit}; Expiry: ${expiryDate}`,
      reason: 'Initial batch receipt',
      outcome: 'success',
      correlationRef: movementId,
    });

    saveDb(db);
    res.status(201).json({ batch });
  });

  // Correct Batch Details (Admin / Manager only — FR-BATCH-06)
  app.patch('/api/batches/:id', requireAuth, requireRole(['Admin', 'Manager']), (req, res) => {
    const auth = req.auth!;
    const reason = asTrimmedString(req.body?.reason, 200);
    if (!reason) {
      res.status(400).json({ error: 'A correction reason is required to audit batch edits.' });
      return;
    }

    const db = getDb();
    const batch = db.batches.find(
      (b) => b.id === req.params.id && b.workspaceId === auth.workspace.id,
    );
    if (!batch) {
      res.status(404).json({ error: 'Batch not found in this workspace.' });
      return;
    }

    const nextExpiry = asTrimmedString(req.body?.expiryDate, 20);
    const nextMfg = req.body?.mfgDate === '' ? '' : asTrimmedString(req.body?.mfgDate, 20);

    if (nextExpiry && !isValidIsoDate(nextExpiry)) {
      res.status(400).json({ error: 'Expiry date must be valid (YYYY-MM-DD).' });
      return;
    }
    if (nextMfg && !isValidIsoDate(nextMfg)) {
      res.status(400).json({ error: 'Manufacturing date must be valid (YYYY-MM-DD) or blank.' });
      return;
    }

    const prevExpiry = batch.expiryDate ?? 'Absent';
    const prevMfg = batch.mfgDate ?? 'Absent';
    if (nextExpiry) batch.expiryDate = nextExpiry;
    if (req.body?.mfgDate !== undefined) batch.mfgDate = nextMfg || undefined;
    batch.version += 1;

    syncExpiryNotifications(db, auth.workspace.id);
    appendAuditEvent(db, {
      workspaceId: auth.workspace.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'BATCH_CORRECTED',
      affectedEntity: `Batch ${batch.batchNumber}`,
      beforeAfter: `Expiry: ${prevExpiry} → ${batch.expiryDate ?? 'Absent'}; Mfg: ${prevMfg} → ${batch.mfgDate ?? 'Absent'}`,
      reason,
      outcome: 'success',
    });

    saveDb(db);
    res.json({ batch });
  });

  // Record Stock Movement (FR-STOCK-01 to 06)
  app.post(
    '/api/movements',
    requireAuth,
    requireRole(['Admin', 'Manager', 'Staff']),
    (req, res) => {
      const auth = req.auth!;
      const batchId = asTrimmedString(req.body?.batchId, 60);
      const movementType = req.body?.movementType as 'receipt' | 'issue' | 'adjustment';
      const rawQuantity = Number(req.body?.quantity);
      const direction = req.body?.direction === 'decrease' ? 'decrease' : 'increase';
      const reason = asTrimmedString(req.body?.reason, 200);
      const idempotencyKey = asTrimmedString(req.body?.idempotencyKey, 80);
      const expectedVersion =
        req.body?.expectedVersion !== undefined ? Number(req.body.expectedVersion) : undefined;

      if (!batchId || !['receipt', 'issue', 'adjustment'].includes(movementType)) {
        res.status(400).json({ error: 'Valid target batch and movement type are required.' });
        return;
      }

      // Staff cannot perform privileged manual adjustments (PRD Section 15)
      if (movementType === 'adjustment' && auth.membership.role === 'Staff') {
        res.status(403).json({
          error: 'Permission denied: Staff cannot submit manual stock adjustments. Contact a Manager or Admin.',
        });
        return;
      }

      if (!Number.isFinite(rawQuantity) || rawQuantity <= 0 || !Number.isInteger(rawQuantity)) {
        res.status(400).json({ error: 'Quantity must be a positive whole number.' });
        return;
      }

      if (movementType === 'adjustment' && !reason) {
        res.status(400).json({
          error: 'Validation error: A reason is required for manual stock adjustments (FR-STOCK-04).',
        });
        return;
      }

      const db = getDb();
      if (idempotencyKey) {
        const existing = db.stockMovements.find(
          (m) => m.workspaceId === auth.workspace.id && m.idempotencyKey === idempotencyKey,
        );
        if (existing) {
          res.json({ movement: existing, deduplicated: true });
          return;
        }
      }

      const batch = db.batches.find(
        (b) => b.id === batchId && b.workspaceId === auth.workspace.id,
      );
      if (!batch) {
        res.status(404).json({ error: 'Batch not found in this workspace.' });
        return;
      }

      if (expectedVersion !== undefined && batch.version !== expectedVersion) {
        res.status(409).json({
          error: `Batch ${batch.batchNumber} was updated concurrently (current on-hand: ${batch.quantity} ${batch.unit}). Please review latest stock and retry.`,
        });
        return;
      }

      const product = db.products.find(
        (p) => p.id === batch.productId && p.workspaceId === auth.workspace.id,
      );
      const recalls = db.recalls.filter((r) => r.workspaceId === auth.workspace.id);
      const businessDate = getBusinessDate(auth.workspace.timezone);
      const [enriched] = enrichWorkspaceBatches(
        auth.workspace,
        [batch],
        product ? [product] : [],
        [],
        recalls,
        businessDate,
      );

      // Block normal issue for recalled, quarantined, expired, or incomplete-date batches (FR-STOCK-05)
      if (movementType === 'issue') {
        if (enriched.isRecalled) {
          res.status(400).json({
            error: `Blocked: Normal issue is not permitted for recalled/quarantined batch ${batch.batchNumber} (FR-STOCK-05).`,
          });
          return;
        }
        if (enriched.expiryStatus === 'expired') {
          res.status(400).json({
            error: `Blocked: Normal issue is not permitted for expired batch ${batch.batchNumber} (FR-STOCK-05). Use Wastage to record disposal.`,
          });
          return;
        }
        if (enriched.expiryStatus === 'incomplete_data') {
          res.status(400).json({
            error: `Blocked: Batch ${batch.batchNumber} has a missing/invalid expiry date and cannot be issued until corrected.`,
          });
          return;
        }
      }

      const delta =
        movementType === 'receipt'
          ? rawQuantity
          : movementType === 'issue'
            ? -rawQuantity
            : direction === 'decrease'
              ? -rawQuantity
              : rawQuantity;

      const nextQty = batch.quantity + delta;
      if (nextQty < 0) {
        res.status(400).json({
          error: `Rejected: Requested reduction (${Math.abs(delta)}) exceeds on-hand stock (${batch.quantity} ${batch.unit}).`,
        });
        return;
      }

      const prevQty = batch.quantity;
      batch.quantity = nextQty;
      batch.status = nextQty === 0 ? 'depleted' : 'active';
      batch.version += 1;

      const movement = {
        id: `mov_${crypto.randomUUID().slice(0, 8)}`,
        workspaceId: auth.workspace.id,
        batchId: batch.id,
        productName: product?.name ?? 'Unknown Product',
        batchNumber: batch.batchNumber,
        movementType,
        quantityDelta: delta,
        resultingQuantity: nextQty,
        reason:
          reason ||
          (movementType === 'receipt' ? 'Stock receipt' : 'FEFO counter/shelf issue'),
        actorId: auth.user.id,
        actorName: auth.user.name,
        actorRole: auth.membership.role,
        idempotencyKey: idempotencyKey || undefined,
        createdAt: new Date().toISOString(),
      };

      db.stockMovements.unshift(movement);
      syncExpiryNotifications(db, auth.workspace.id);

      const actionName =
        movementType === 'receipt'
          ? 'STOCK_RECEIPT'
          : movementType === 'issue'
            ? 'STOCK_ISSUED'
            : 'STOCK_ADJUSTED';

      appendAuditEvent(db, {
        workspaceId: auth.workspace.id,
        actorId: auth.user.id,
        actorName: auth.user.name,
        actorRole: auth.membership.role,
        action: actionName,
        affectedEntity: `Batch ${batch.batchNumber}`,
        beforeAfter: `Qty: ${prevQty} → ${nextQty} ${batch.unit}`,
        reason: movement.reason,
        outcome: 'success',
        correlationRef: movement.id,
      });

      saveDb(db);
      res.status(201).json({ movement, batch });
    },
  );

  // Create Recall Notice (Admin / Manager — FR-RECALL-01 to 04)
  app.post('/api/recalls', requireAuth, requireRole(['Admin', 'Manager']), (req, res) => {
    const auth = req.auth!;
    const reference = asTrimmedString(req.body?.reference, 80);
    const noticeDate = asTrimmedString(req.body?.noticeDate, 20);
    const description = asTrimmedString(req.body?.description, 300);
    const affectedBatchIdsRaw = Array.isArray(req.body?.affectedBatchIds)
      ? req.body.affectedBatchIds
      : req.body?.batchId
        ? [req.body.batchId]
        : [];
    const affectedBatchIds = affectedBatchIdsRaw
      .map((id: unknown) => asTrimmedString(id, 60))
      .filter(Boolean);

    if (!reference || !isValidIsoDate(noticeDate) || affectedBatchIds.length === 0) {
      res.status(400).json({
        error: 'Source reference, valid notice date, and at least one affected batch are required.',
      });
      return;
    }

    const db = getDb();
    const matchedBatches = db.batches.filter(
      (b) => b.workspaceId === auth.workspace.id && affectedBatchIds.includes(b.id),
    );
    if (matchedBatches.length === 0) {
      res.status(404).json({ error: 'Selected affected batch was not found in this workspace.' });
      return;
    }

    const recallId = `rec_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const recall = {
      id: recallId,
      workspaceId: auth.workspace.id,
      reference,
      noticeDate,
      description: description || 'User-entered recall notice requiring quarantine.',
      affectedBatchIds: matchedBatches.map((b) => b.id),
      status: 'Active' as const,
      createdById: auth.user.id,
      createdByName: auth.user.name,
      createdAt: now,
    };

    db.recalls.unshift(recall);

    for (const batch of matchedBatches) {
      if (!batch.recallIds.includes(recallId)) {
        batch.recallIds.push(recallId);
      }
      batch.quarantined = true;
      batch.version += 1;

      const product = db.products.find((p) => p.id === batch.productId);
      db.notifications.unshift({
        id: `ntf_${crypto.randomUUID().slice(0, 8)}`,
        workspaceId: auth.workspace.id,
        dedupeKey: `${auth.workspace.id}:${recallId}:${batch.id}:recall`,
        type: 'recall',
        sourceType: 'user_entered',
        title: `User-Entered Recall: ${product?.name ?? 'Product'} (${batch.batchNumber})`,
        detail: `Ref: ${reference} · ${batch.quantity} ${batch.unit} quarantined · ${noticeDate}`,
        batchId: batch.id,
        recallId,
        actionRoute: '/recalls',
        actionLabel: 'Open recall',
        readByUserIds: [],
        createdAt: now,
      });

      appendAuditEvent(db, {
        workspaceId: auth.workspace.id,
        actorId: auth.user.id,
        actorName: auth.user.name,
        actorRole: auth.membership.role,
        action: 'RECALL_CREATED',
        affectedEntity: `Batch ${batch.batchNumber}`,
        beforeAfter: 'Status: Eligible → Quarantined',
        reason: `Ref ${reference}`,
        outcome: 'success',
        correlationRef: recallId,
      });
    }

    saveDb(db);
    res.status(201).json({ recall });
  });

  // Resolve & Close Recall (Admin / Manager — FR-RECALL-05, FR-RECALL-06)
  app.post(
    '/api/recalls/:id/resolve',
    requireAuth,
    requireRole(['Admin', 'Manager']),
    (req, res) => {
      const auth = req.auth!;
      const resolutionNote = asTrimmedString(req.body?.resolutionNote, 300);
      if (!resolutionNote) {
        res.status(400).json({ error: 'Resolution details are required before closing a recall.' });
        return;
      }

      const db = getDb();
      const recall = db.recalls.find(
        (r) => r.id === req.params.id && r.workspaceId === auth.workspace.id,
      );
      if (!recall) {
        res.status(404).json({ error: 'Recall record not found.' });
        return;
      }
      if (recall.status === 'Resolved') {
        res.status(400).json({ error: 'This recall is already resolved and closed.' });
        return;
      }

      recall.status = 'Resolved';
      recall.resolutionNote = resolutionNote;
      recall.closedByName = auth.user.name;
      recall.closedAt = new Date().toISOString();

      // Re-evaluate quarantine only if no other active recall affects those batches
      for (const batchId of recall.affectedBatchIds) {
        const batch = db.batches.find(
          (b) => b.id === batchId && b.workspaceId === auth.workspace.id,
        );
        if (batch) {
          const otherActiveRecall = batch.recallIds.some((rid) => {
            if (rid === recall.id) return false;
            const r = db.recalls.find((rec) => rec.id === rid && rec.workspaceId === auth.workspace.id);
            return Boolean(r && r.status === 'Active');
          });
          batch.quarantined = otherActiveRecall;
          batch.version += 1;
        }
      }

      appendAuditEvent(db, {
        workspaceId: auth.workspace.id,
        actorId: auth.user.id,
        actorName: auth.user.name,
        actorRole: auth.membership.role,
        action: 'RECALL_CLOSED',
        affectedEntity: `Recall ${recall.reference}`,
        beforeAfter: 'Status: Active → Resolved',
        reason: resolutionNote,
        outcome: 'success',
        correlationRef: recall.id,
      });

      saveDb(db);
      res.json({ recall });
    },
  );

  // Record Wastage / Disposal (FR-WASTE-01 to 04)
  app.post('/api/wastage', requireAuth, requireRole(['Admin', 'Manager', 'Staff']), (req, res) => {
    const auth = req.auth!;
    const batchId = asTrimmedString(req.body?.batchId, 60);
    const quantity = Number(req.body?.quantity);
    const reason = req.body?.reason as WastageReason;
    const notes = asTrimmedString(req.body?.notes, 200);
    const idempotencyKey = asTrimmedString(req.body?.idempotencyKey, 80);

    if (!batchId || !VALID_WASTAGE_REASONS.includes(reason)) {
      res.status(400).json({ error: 'Valid batch and disposal reason are required.' });
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isInteger(quantity)) {
      res.status(400).json({ error: 'Disposed quantity must be a positive whole number.' });
      return;
    }

    const db = getDb();
    if (idempotencyKey) {
      const existing = db.stockMovements.find(
        (m) => m.workspaceId === auth.workspace.id && m.idempotencyKey === idempotencyKey,
      );
      if (existing) {
        res.json({ deduplicated: true });
        return;
      }
    }

    const batch = db.batches.find((b) => b.id === batchId && b.workspaceId === auth.workspace.id);
    if (!batch) {
      res.status(404).json({ error: 'Batch not found in this workspace.' });
      return;
    }
    if (quantity > batch.quantity) {
      res.status(400).json({
        error: `Rejected: Disposed quantity (${quantity}) exceeds on-hand stock (${batch.quantity} ${batch.unit}).`,
      });
      return;
    }

    const product = db.products.find((p) => p.id === batch.productId);
    const businessDate = getBusinessDate(auth.workspace.timezone);
    const now = new Date().toISOString();
    const prevQty = batch.quantity;
    const nextQty = prevQty - quantity;

    batch.quantity = nextQty;
    batch.status = nextQty === 0 ? 'depleted' : 'active';
    batch.version += 1;

    const movementId = `mov_${crypto.randomUUID().slice(0, 8)}`;
    const wastageId = `wst_${crypto.randomUUID().slice(0, 8)}`;
    const fullReason = notes ? `${reason} — ${notes}` : reason;

    db.stockMovements.unshift({
      id: movementId,
      workspaceId: auth.workspace.id,
      batchId: batch.id,
      productName: product?.name ?? 'Unknown Product',
      batchNumber: batch.batchNumber,
      movementType: 'wastage',
      quantityDelta: -quantity,
      resultingQuantity: nextQty,
      reason: fullReason,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      idempotencyKey: idempotencyKey || undefined,
      createdAt: now,
    });

    const unitCostAvailable = batch.unitCost !== undefined && Number.isFinite(batch.unitCost);
    const estimatedLoss = unitCostAvailable ? Math.round(batch.unitCost! * quantity) : undefined;

    const wastageRecord = {
      id: wastageId,
      workspaceId: auth.workspace.id,
      batchId: batch.id,
      productName: product?.name ?? 'Unknown Product',
      batchNumber: batch.batchNumber,
      unit: batch.unit,
      quantity,
      reason,
      date: businessDate,
      estimatedLoss,
      unitCostAvailable,
      actorId: auth.user.id,
      actorName: auth.user.name,
      movementId,
      createdAt: now,
    };
    db.wastageRecords.unshift(wastageRecord);

    appendAuditEvent(db, {
      workspaceId: auth.workspace.id,
      actorId: auth.user.id,
      actorName: auth.user.name,
      actorRole: auth.membership.role,
      action: 'WASTAGE_RECORDED',
      affectedEntity: `Batch ${batch.batchNumber}`,
      beforeAfter: `Qty: ${prevQty} → ${nextQty} ${batch.unit}`,
      reason: fullReason,
      outcome: 'success',
      correlationRef: wastageId,
    });

    saveDb(db);
    res.status(201).json({ wastageRecord, batch });
  });

  // Notifications read state (FR-NOTIF-03)
  app.patch('/api/notifications/:id/read', requireAuth, (req, res) => {
    const auth = req.auth!;
    const db = getDb();
    const ntf = db.notifications.find(
      (n) => n.id === req.params.id && n.workspaceId === auth.workspace.id,
    );
    if (!ntf) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    if (!ntf.readByUserIds.includes(auth.user.id)) {
      ntf.readByUserIds.push(auth.user.id);
      saveDb(db);
    }
    res.json({ ok: true });
  });

  app.post('/api/notifications/read-all', requireAuth, (req, res) => {
    const auth = req.auth!;
    const db = getDb();
    for (const n of db.notifications) {
      if (n.workspaceId === auth.workspace.id && !n.readByUserIds.includes(auth.user.id)) {
        n.readByUserIds.push(auth.user.id);
      }
    }
    saveDb(db);
    res.json({ ok: true });
  });

  // CSV Export (FR-REPORT-04 — Admin, Manager, Auditor)
  app.get(
    '/api/reports/export',
    requireAuth,
    requireRole(['Admin', 'Manager', 'Auditor']),
    (req, res) => {
      const auth = req.auth!;
      const reportType = asTrimmedString(req.query.type as string, 40) || 'expiry';
      const db = getDb();
      const wsId = auth.workspace.id;
      const businessDate = getBusinessDate(auth.workspace.timezone);

      const products = db.products.filter((p) => p.workspaceId === wsId);
      const suppliers = db.suppliers.filter((s) => s.workspaceId === wsId);
      const batches = db.batches.filter((b) => b.workspaceId === wsId);
      const recalls = db.recalls.filter((r) => r.workspaceId === wsId);
      const enriched = enrichWorkspaceBatches(
        auth.workspace,
        batches,
        products,
        suppliers,
        recalls,
        businessDate,
      );

      let rows: string[][] = [];
      if (reportType === 'wastage') {
        rows = [
          ['Date', 'Product', 'Batch', 'Reason', 'Quantity', 'Unit', 'Est Loss (INR)', 'Actor'],
          ...db.wastageRecords
            .filter((w) => w.workspaceId === wsId)
            .map((w) => [
              w.date,
              w.productName,
              w.batchNumber,
              w.reason,
              String(w.quantity),
              w.unit,
              w.unitCostAvailable ? String(w.estimatedLoss ?? 0) : 'Cost unavailable',
              w.actorName,
            ]),
        ];
      } else if (reportType === 'recalls') {
        rows = [
          ['Reference', 'Notice Date', 'Status', 'Affected Batches', 'Description', 'Logged By'],
          ...recalls.map((r) => [
            r.reference,
            r.noticeDate,
            r.status,
            String(r.affectedBatchIds.length),
            r.description,
            r.createdByName,
          ]),
        ];
      } else {
        rows = [
          [
            'Batch Number',
            'Product',
            'Category',
            'Supplier',
            'On-Hand',
            'Unit',
            'Expiry Date',
            'Expiry Status',
            'FEFO Eligible',
            'Eligibility Reason',
          ],
          ...enriched.map((b) => [
            b.batchNumber,
            b.productName,
            b.productCategory,
            b.supplierName,
            String(b.quantity),
            b.unit,
            b.expiryDate ?? 'Missing',
            b.expiryStatus,
            b.eligibleForFefo ? 'Yes' : 'No',
            b.eligibilityReason,
          ]),
        ];
      }

      const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');

      appendAuditEvent(db, {
        workspaceId: wsId,
        actorId: auth.user.id,
        actorName: auth.user.name,
        actorRole: auth.membership.role,
        action: 'CSV_EXPORTED',
        affectedEntity: `Report (${reportType})`,
        beforeAfter: `Exported ${rows.length - 1} rows`,
        outcome: 'success',
      });
      saveDb(db);

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="batchsafe-${reportType}-${businessDate}.csv"`,
      );
      res.send(csv);
    },
  );

  // Vite dev middleware or static dist serving
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BatchSafe server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
