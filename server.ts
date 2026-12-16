import { AsyncLocalStorage } from 'async_hooks';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createInitialState, createTenantStarterState } from './src/data/seed.ts';
import type {
  AppSettings,
  AppState,
  ComboOffer,
  CustomizationGroup,
  FloorInfo,
  MenuItem,
  MenuSchedule,
  MenuTag,
  OrderItem,
  PagerButtonConfig,
  PaymentMethod,
  PortionOption,
  Promotion,
  RoomInfo,
  StaffUserRole,
  StaffUserSummary,
  StockStatus,
  TableInfo,
  TenantAdminRecord,
  TenantBillingCycle,
  TenantEffectiveStatus,
  TenantPlan,
  TenantProfileMetadata,
  TenantStatus,
  TenantSummary,
  ZoneConfig,
  ZoneId,
} from './src/types.ts';

import { getTableLocationLabel } from './src/utils/location.ts';
import { formatTimeWindow, resolveActiveSchedule } from './src/utils/schedule.ts';

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : process.cwd();
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
const TENANTS_DATA_FILE = path.join(DATA_DIR, '.dinelink-tenants.json');
const SYSADMIN_AUTH_FILE = path.join(DATA_DIR, '.dinelink-sysadmin.json');
const LEGACY_DATA_FILE = path.join(DATA_DIR, '.dinelink-state.json');
const LEGACY_AUTH_FILE = path.join(DATA_DIR, '.dinelink-auth.json');
const DEFAULT_TENANT_SLUG = 'cafe-nook';

interface ClaimedStaffAuth {
  salt: string;
  hash: string;
  createdAt: number;
}

interface ClaimedSysAdminAuth extends ClaimedStaffAuth {
  username: string;
}

interface StaffUserRecord {
  id: string;
  username: string;
  email?: string;
  name: string;
  role: StaffUserRole;
  tenantSlug: string;
  salt: string;
  hash: string;
  createdAt: number;
}

interface StaffSessionInfo {
  tenantSlug: string;
  userId: string;
  username: string;
  email?: string;
  name: string;
  role: StaffUserRole;
  expiresAt: number;
}

interface QrContext {
  tenantSlug: string;
  zoneId: string;
  tableId: string;
}

interface PersistedTenantRecord {
  summary: TenantSummary;
  profile?: TenantProfileMetadata;
  state: AppState;
  auth: ClaimedStaffAuth | null;
  staffUsers?: StaffUserRecord[];
}

interface TenantRecord {
  summary: TenantSummary;
  profile: TenantProfileMetadata;
  state: AppState;
  auth: ClaimedStaffAuth | null;
  staffUsers: StaffUserRecord[];
  sseClients: Map<Response, { isStaff: boolean; qrTableId?: string }>;
}

const tenantStorage = new AsyncLocalStorage<TenantRecord>();
const staffSessions = new Map<string, StaffSessionInfo>();
const adminSessions = new Map<string, { username: string; expiresAt: number }>();
const sseTickets = new Map<string, { tenantSlug: string; expiresAt: number }>();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const SSE_TICKET_TTL_MS = 30 * 1000; // 30 seconds single-use

// AES-256-GCM encryption key for tamper-proof table QR URLs (/q/<token>)
const QR_ENCRYPTION_KEY: Buffer = (() => {
  const envKey = process.env.QR_ENCRYPTION_KEY?.trim();
  if (envKey && envKey.length > 0) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  return crypto.randomBytes(32);
})();

function encryptQrToken(payload: QrContext): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', QR_ENCRYPTION_KEY, iv);
  const plaintext = Buffer.from(
    JSON.stringify({ v: 1, t: payload.tenantSlug, z: payload.zoneId, tb: payload.tableId }),
    'utf-8'
  );
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, encrypted, authTag]).toString('base64url');
}

function decryptQrToken(token: string): QrContext | null {
  if (!token || typeof token !== 'string' || token.length < 24 || token.length > 512) {
    return null;
  }
  try {
    const raw = Buffer.from(token.trim(), 'base64url');
    if (raw.length < 29) return null; // 12-byte IV + min 1 byte + 16-byte GCM tag
    const iv = raw.subarray(0, 12);
    const authTag = raw.subarray(raw.length - 16);
    const ciphertext = raw.subarray(12, raw.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', QR_ENCRYPTION_KEY, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf-8');
    const parsed = JSON.parse(decrypted) as { v?: number; t?: string; z?: string; tb?: string };
    if (
      parsed.v !== 1 ||
      typeof parsed.t !== 'string' ||
      typeof parsed.z !== 'string' ||
      typeof parsed.tb !== 'string' ||
      !parsed.t ||
      !parsed.z ||
      !parsed.tb
    ) {
      return null;
    }
    return { tenantSlug: parsed.t, zoneId: parsed.z, tableId: parsed.tb };
  } catch {
    return null;
  }
}

function normalizeEmail(raw: string | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().slice(0, 140);
}

function normalizeUsername(raw: string | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().slice(0, 64);
}

function isValidUsername(username: string): boolean {
  return /^[a-z0-9][a-z0-9._@-]{2,63}$/.test(username);
}

function toStaffUserSummary(user: StaffUserRecord): StaffUserSummary {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    name: user.name,
    role: user.role,
    tenantSlug: user.tenantSlug,
    createdAt: user.createdAt,
  };
}

let claimedSysAdminAuth: ClaimedSysAdminAuth | null = (() => {
  try {
    if (fs.existsSync(SYSADMIN_AUTH_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SYSADMIN_AUTH_FILE, 'utf-8')) as Partial<ClaimedSysAdminAuth>;
      if (parsed && typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
        return {
          username: normalizeUsername(parsed.username) || 'sysadmin',
          salt: parsed.salt,
          hash: parsed.hash,
          createdAt: parsed.createdAt || Date.now(),
        };
      }
    }
  } catch {
    // Ignore corrupt sysadmin auth file
  }
  return null;
})();

function saveSysAdminAuth(auth: ClaimedSysAdminAuth) {
  claimedSysAdminAuth = auth;
  try {
    fs.writeFileSync(SYSADMIN_AUTH_FILE, JSON.stringify(auth), { encoding: 'utf-8', mode: 0o600 });
  } catch (err) {
    console.warn('Could not persist system admin auth file:', err);
  }
}

function defaultProfileMetadata(
  overrides: Partial<TenantProfileMetadata> = {},
  isDefaultTenant = false
): TenantProfileMetadata {
  const now = Date.now();
  return {
    ownerName: overrides.ownerName ?? (isDefaultTenant ? 'Cafe Nook Management' : ''),
    ownerEmail: overrides.ownerEmail ?? (isDefaultTenant ? 'owner@cafenook.example' : ''),
    ownerPhone: overrides.ownerPhone ?? '',
    city: overrides.city ?? (isDefaultTenant ? 'Bengaluru' : ''),
    country: overrides.country ?? (isDefaultTenant ? 'India' : ''),
    address: overrides.address ?? '',
    taxId: overrides.taxId ?? '',
    plan: overrides.plan ?? (isDefaultTenant ? 'enterprise' : 'trial'),
    billingCycle: overrides.billingCycle ?? (isDefaultTenant ? 'annual' : 'monthly'),
    status: overrides.status === 'suspended' ? 'suspended' : 'active',
    expiresAt:
      overrides.expiresAt !== undefined
        ? overrides.expiresAt
        : isDefaultTenant
          ? null
          : now + 14 * 24 * 60 * 60 * 1000,
    maxZones: Math.max(1, Number(overrides.maxZones) || (isDefaultTenant ? 10 : 3)),
    maxTables: Math.max(1, Number(overrides.maxTables) || (isDefaultTenant ? 100 : 25)),
    notes: overrides.notes ?? '',
    suspendedReason: overrides.suspendedReason ?? '',
    suspendedAt: overrides.suspendedAt ?? null,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function computeEffectiveStatus(profile: TenantProfileMetadata): TenantEffectiveStatus {
  if (profile.status === 'suspended') return 'suspended';
  if (typeof profile.expiresAt === 'number' && profile.expiresAt > 0 && Date.now() > profile.expiresAt) {
    return 'expired';
  }
  return 'active';
}

function syncTenantSummaryMeta(tenant: TenantRecord): TenantSummary {
  const effectiveStatus = computeEffectiveStatus(tenant.profile);
  tenant.summary = {
    ...tenant.summary,
    status: tenant.profile.status,
    effectiveStatus,
    plan: tenant.profile.plan,
    expiresAt: tenant.profile.expiresAt,
  };
  tenant.state.tenant = tenant.summary;
  return tenant.summary;
}

function buildTenantAdminRecord(tenant: TenantRecord): TenantAdminRecord {
  const summary = syncTenantSummaryMeta(tenant);
  const effectiveStatus = computeEffectiveStatus(tenant.profile);
  const zonesList = Object.values(tenant.state.zones || {});
  const tablesCount = zonesList.reduce((sum, z) => sum + (z.tables?.length || 0), 0);
  const totalRevenue = (tenant.state.orders || []).reduce(
    (sum, o) => sum + (Number(o.totalAmount) || 0),
    0
  );
  const unpaidOrdersCount = (tenant.state.orders || []).filter(
    (o) => o.paymentStatus !== 'paid'
  ).length;
  const daysRemaining =
    typeof tenant.profile.expiresAt === 'number' && tenant.profile.expiresAt > 0
      ? Math.ceil((tenant.profile.expiresAt - Date.now()) / (24 * 60 * 60 * 1000))
      : null;

  return {
    ...summary,
    ...tenant.profile,
    effectiveStatus,
    daysRemaining,
    metrics: {
      zonesCount: zonesList.length,
      tablesCount,
      menuItemsCount: tenant.state.menuItems?.length || 0,
      activePingsCount: tenant.state.pings?.length || 0,
      totalOrdersCount: tenant.state.orders?.length || 0,
      unpaidOrdersCount,
      totalRevenue,
      hasStaffPasscode: getAuthSource(tenant) !== 'unconfigured',
    },
    staffUsers: tenant.staffUsers.map(toStaffUserSummary),
  };
}

function revokeTenantSessionsAndStreams(tenant: TenantRecord, blockPayload?: Record<string, unknown>) {
  const slug = tenant.summary.slug;
  for (const [tok, sess] of staffSessions.entries()) {
    if (sess.tenantSlug === slug) staffSessions.delete(tok);
  }
  for (const [ticket, entry] of sseTickets.entries()) {
    if (entry.tenantSlug === slug) sseTickets.delete(ticket);
  }
  if (blockPayload) {
    const msg = `event: tenant_blocked\ndata: ${JSON.stringify(blockPayload)}\n\n`;
    for (const client of tenant.sseClients.keys()) {
      try {
        client.write(msg);
        client.end();
      } catch {
        // Ignore closed stream
      }
    }
    tenant.sseClients.clear();
  }
}

function sanitizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function hydrateAppState(parsed: AppState, summary: TenantSummary): AppState {
  const seed = createInitialState();
  parsed.tenant = summary;
  parsed.settings = {
    ...seed.settings,
    ...parsed.settings,
  };
  parsed.schedules = (parsed.schedules || seed.schedules).map((s) => {
    const def = seed.schedules.find((d) => d.id === s.id);
    const startMinutes =
      typeof s.startMinutes === 'number'
        ? s.startMinutes
        : def?.startMinutes ?? (typeof s.startHour === 'number' ? s.startHour * 60 : 420);
    const endMinutes =
      typeof s.endMinutes === 'number'
        ? s.endMinutes
        : def?.endMinutes ?? (typeof s.endHour === 'number' ? s.endHour * 60 : 660);
    return {
      ...def,
      ...s,
      startHour: Math.floor(startMinutes / 60),
      endHour: Math.floor(endMinutes / 60),
      startMinutes,
      endMinutes,
      timeWindow: formatTimeWindow(startMinutes, endMinutes),
      enabled: typeof s.enabled === 'boolean' ? s.enabled : true,
      keepUntilSoldOut:
        typeof s.keepUntilSoldOut === 'boolean'
          ? s.keepUntilSoldOut
          : def?.keepUntilSoldOut ?? false,
      extendedUntilMinutes:
        typeof s.extendedUntilMinutes === 'number' ? s.extendedUntilMinutes : null,
    };
  });
  if (!Array.isArray(parsed.menuItems)) parsed.menuItems = [];
  if (!Array.isArray(parsed.tags) || parsed.tags.length === 0) parsed.tags = seed.tags;
  if (!Array.isArray(parsed.promotions)) parsed.promotions = [];
  for (const z of Object.values(parsed.zones || {})) {
    const seedZone = seed.zones[z.id];
    if (typeof z.supportsRoomCharge !== 'boolean') {
      z.supportsRoomCharge = z.id === 'cabana';
    }
    if (!z.menuTemplate) {
      z.menuTemplate = z.id === 'cabana' ? 'cabana' : 'dining';
    }
    if (!Array.isArray(z.floors) || z.floors.length === 0) {
      z.floors = seedZone?.floors
        ? JSON.parse(JSON.stringify(seedZone.floors))
        : [{ id: `fl-${z.id}-1`, name: 'Ground Floor', level: 'G', description: `${z.venueName} main level` }];
    }
    if (!Array.isArray(z.rooms) || z.rooms.length === 0) {
      z.rooms = seedZone?.rooms
        ? JSON.parse(JSON.stringify(seedZone.rooms))
        : [{ id: `rm-${z.id}-1`, floorId: z.floors[0].id, name: 'Main Hall', description: `${z.venueName} seating` }];
    }
    const defaultFloorId = z.floors[0].id;
    const defaultRoomId = z.rooms[0].id;
    for (const tb of z.tables || []) {
      const seedTb = seedZone?.tables.find((st) => st.id === tb.id);
      if (!tb.floorId) tb.floorId = seedTb?.floorId || defaultFloorId;
      if (!tb.roomId) tb.roomId = seedTb?.roomId || defaultRoomId;
      if (typeof tb.seats !== 'number') tb.seats = seedTb?.seats || 4;
    }
  }
  if (!parsed.tableSessions || typeof parsed.tableSessions !== 'object') {
    parsed.tableSessions = {};
  }
  return parsed;
}

function createDefaultTenantRecord(): TenantRecord {
  const summary: TenantSummary = {
    slug: DEFAULT_TENANT_SLUG,
    name: 'Cafe Nook & Palma',
    tagline: 'All-Day Artisanal Dining & Poolside Cabana Service',
    currencySymbol: '₹',
    createdAt: Date.now(),
  };
  let initialState = createInitialState();
  let legacyAuth: ClaimedStaffAuth | null = null;
  try {
    if (fs.existsSync(LEGACY_DATA_FILE)) {
      initialState = JSON.parse(fs.readFileSync(LEGACY_DATA_FILE, 'utf-8')) as AppState;
    }
  } catch {
    // Ignore corrupt legacy state
  }
  try {
    if (fs.existsSync(LEGACY_AUTH_FILE)) {
      const parsedAuth = JSON.parse(fs.readFileSync(LEGACY_AUTH_FILE, 'utf-8')) as ClaimedStaffAuth;
      if (parsedAuth && typeof parsedAuth.salt === 'string' && typeof parsedAuth.hash === 'string') {
        legacyAuth = parsedAuth;
      }
    }
  } catch {
    // Ignore corrupt legacy auth
  }
  const profile = defaultProfileMetadata({}, true);
  const staffUsers: StaffUserRecord[] = [];
  if (legacyAuth) {
    staffUsers.push({
      id: 'usr-cafe-nook-owner',
      username: 'cafenook',
      email: normalizeEmail(profile.ownerEmail) || 'owner@cafenook.example',
      name: profile.ownerName || 'Cafe Nook Owner',
      role: 'owner',
      tenantSlug: DEFAULT_TENANT_SLUG,
      salt: legacyAuth.salt,
      hash: legacyAuth.hash,
      createdAt: legacyAuth.createdAt,
    });
  }
  const rec: TenantRecord = {
    summary,
    profile,
    state: hydrateAppState(initialState, summary),
    auth: legacyAuth,
    staffUsers,
    sseClients: new Map(),
  };
  syncTenantSummaryMeta(rec);
  return rec;
}

function loadAllTenants(): Map<string, TenantRecord> {
  const map = new Map<string, TenantRecord>();
  try {
    if (fs.existsSync(TENANTS_DATA_FILE)) {
      const raw = fs.readFileSync(TENANTS_DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Record<string, PersistedTenantRecord>;
      for (const [slug, rec] of Object.entries(parsed)) {
        if (rec && rec.summary && rec.state) {
          const isDef = slug === DEFAULT_TENANT_SLUG;
          const profile = defaultProfileMetadata(rec.profile || {}, isDef);
          const staffUsers: StaffUserRecord[] = Array.isArray(rec.staffUsers)
            ? rec.staffUsers.map((u, idx) => ({
                ...u,
                username:
                  normalizeUsername(u.username) ||
                  normalizeUsername(u.email) ||
                  `${slug.replace(/-/g, '_')}_${idx === 0 ? 'owner' : idx}`,
              }))
            : [];
          if (staffUsers.length === 0 && rec.auth) {
            staffUsers.push({
              id: `usr-${slug}-owner`,
              username: isDef ? 'cafenook' : `${slug.replace(/-/g, '_')}_owner`,
              email: normalizeEmail(profile.ownerEmail) || undefined,
              name: profile.ownerName || `${rec.summary.name} Owner`,
              role: 'owner',
              tenantSlug: slug,
              salt: rec.auth.salt,
              hash: rec.auth.hash,
              createdAt: rec.auth.createdAt || Date.now(),
            });
          }
          const loaded: TenantRecord = {
            summary: rec.summary,
            profile,
            state: hydrateAppState(rec.state, rec.summary),
            auth: rec.auth || null,
            staffUsers,
            sseClients: new Map(),
          };
          syncTenantSummaryMeta(loaded);
          map.set(slug, loaded);
        }
      }
    }
  } catch (err) {
    console.warn('Could not read persisted tenants file, initializing default tenant:', err);
  }
  if (!map.has(DEFAULT_TENANT_SLUG)) {
    map.set(DEFAULT_TENANT_SLUG, createDefaultTenantRecord());
  }
  return map;
}

const tenants = loadAllTenants();

function currentTenant(): TenantRecord {
  const ctx = tenantStorage.getStore();
  if (ctx) return ctx;
  return tenants.get(DEFAULT_TENANT_SLUG)!;
}

// Tenant-scoped Proxy so all route handlers seamlessly operate on the active tenant's isolated AppState
const state: AppState = new Proxy({} as AppState, {
  get(_target, prop) {
    const active = currentTenant().state as unknown as Record<PropertyKey, unknown>;
    return active[prop];
  },
  set(_target, prop, value) {
    const active = currentTenant().state as unknown as Record<PropertyKey, unknown>;
    active[prop] = value;
    return true;
  },
  ownKeys() {
    return Reflect.ownKeys(currentTenant().state);
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(currentTenant().state, prop);
  },
});

let savePending = false;
let saveInFlight = false;

async function flushStateToDisk() {
  if (saveInFlight) {
    savePending = true;
    return;
  }
  saveInFlight = true;
  try {
    do {
      savePending = false;
      const serializable: Record<string, PersistedTenantRecord> = {};
      for (const [slug, rec] of tenants.entries()) {
        serializable[slug] = {
          summary: rec.summary,
          profile: rec.profile,
          state: rec.state,
          auth: rec.auth,
          staffUsers: rec.staffUsers,
        };
      }
      await fs.promises.writeFile(TENANTS_DATA_FILE, JSON.stringify(serializable), {
        encoding: 'utf-8',
        mode: 0o600,
      });
    } while (savePending);
  } catch (err) {
    console.warn('Could not persist multi-tenant state file:', err);
  } finally {
    saveInFlight = false;
  }
}

function saveState() {
  void flushStateToDisk();
}

function getAuthSource(tenant: TenantRecord): 'env' | 'claimed' | 'unconfigured' {
  if (tenant.staffUsers.length > 0 || tenant.auth) return 'claimed';
  if (
    tenant.summary.slug === DEFAULT_TENANT_SLUG &&
    process.env.STAFF_PASSCODE &&
    process.env.STAFF_PASSCODE.trim().length > 0
  ) {
    return 'env';
  }
  return 'unconfigured';
}

function hashPasscode(passcode: string, salt: string): Buffer {
  return crypto.scryptSync(passcode, salt, 64);
}

function verifyPasswordHash(input: string, salt: string, hexHash: string): boolean {
  const derived = hashPasscode(input, salt);
  const stored = Buffer.from(hexHash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function verifyStaffPasscode(tenant: TenantRecord, input: string): boolean {
  for (const user of tenant.staffUsers) {
    if (verifyPasswordHash(input, user.salt, user.hash)) return true;
  }
  if (tenant.auth && verifyPasswordHash(input, tenant.auth.salt, tenant.auth.hash)) {
    return true;
  }
  const envPass =
    tenant.summary.slug === DEFAULT_TENANT_SLUG ? process.env.STAFF_PASSCODE?.trim() : undefined;
  if (envPass) {
    const a = crypto.createHash('sha256').update(input).digest();
    const b = crypto.createHash('sha256').update(envPass).digest();
    return crypto.timingSafeEqual(a, b);
  }
  return false;
}

function findStaffUserByUsername(
  rawIdentifier: string
): { user: StaffUserRecord; tenant: TenantRecord } | null {
  const ident = normalizeUsername(rawIdentifier);
  if (!ident) return null;
  for (const tenant of tenants.values()) {
    const match = tenant.staffUsers.find(
      (u) =>
        u.username.toLowerCase() === ident ||
        (u.email && u.email.toLowerCase() === ident)
    );
    if (match) return { user: match, tenant };
  }
  return null;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

function getValidStaffSession(req: Request, expectedSlug?: string): StaffSessionInfo | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  const session = staffSessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    staffSessions.delete(token);
    return null;
  }
  if (expectedSlug && session.tenantSlug !== expectedSlug) return null;
  return session;
}

function isValidStaffRequest(req: Request, tenantSlug?: string): boolean {
  const expectedSlug = tenantSlug || currentTenant().summary.slug;
  return Boolean(getValidStaffSession(req, expectedSlug));
}

function issueStaffToken(
  tenantSlug: string,
  user?: { id: string; username: string; email?: string; name: string; role: StaffUserRole }
): string {
  const token = crypto.randomBytes(32).toString('hex');
  staffSessions.set(token, {
    tenantSlug,
    userId: user?.id || `sys-${tenantSlug}`,
    username: user?.username || `${tenantSlug}_owner`,
    email: user?.email,
    name: user?.name || 'Venue Owner',
    role: user?.role || 'owner',
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

function extractQrTokenFromRequest(req: Request): string | null {
  const hdr = req.headers['x-dinelink-qr'];
  if (typeof hdr === 'string' && hdr.trim()) return hdr.trim();
  if (typeof req.query.qr === 'string' && req.query.qr.trim()) return req.query.qr.trim();
  return null;
}

function resolveVerifiedQrContext(
  req: Request,
  tenant: TenantRecord
): { ok: true; ctx: QrContext } | { ok: false; code: 'QR_REQUIRED' | 'INVALID_QR_TOKEN'; error: string } {
  const rawToken = extractQrTokenFromRequest(req);
  if (!rawToken) {
    return {
      ok: false,
      code: 'QR_REQUIRED',
      error: 'Scan a valid table QR code to access this restaurant menu.',
    };
  }
  const decoded = decryptQrToken(rawToken);
  if (!decoded || decoded.tenantSlug !== tenant.summary.slug) {
    return {
      ok: false,
      code: 'INVALID_QR_TOKEN',
      error: 'Invalid or tampered table QR code. Please re-scan the QR code on your table.',
    };
  }
  const zone = tenant.state.zones[decoded.zoneId];
  const table = zone?.tables?.find((t) => t.id === decoded.tableId);
  if (!zone || !table) {
    return {
      ok: false,
      code: 'INVALID_QR_TOKEN',
      error: 'This table QR code is no longer active. Please ask staff for an updated QR.',
    };
  }
  return { ok: true, ctx: decoded };
}

// --- System Admin (Application Owner) Auth Helpers (Strict RBAC Separation) ---
function getEnvSysAdminPassword(): string {
  return (process.env.SYSTEM_ADMIN_PASSWORD || process.env.SYSTEM_ADMIN_PASSCODE || '').trim();
}

function getEnvSysAdminUsername(): string {
  return normalizeUsername(process.env.SYSTEM_ADMIN_USERNAME) || 'sysadmin';
}

function getSysAdminAuthSource(): 'env' | 'claimed' | 'unconfigured' {
  if (getEnvSysAdminPassword().length > 0) {
    return 'env';
  }
  if (claimedSysAdminAuth) return 'claimed';
  return 'unconfigured';
}

function timingSafeStringEqual(aStr: string, bStr: string): boolean {
  const a = crypto.createHash('sha256').update(aStr).digest();
  const b = crypto.createHash('sha256').update(bStr).digest();
  return crypto.timingSafeEqual(a, b);
}

function verifySysAdminCredentials(inputUsername: string, inputPassword: string): { ok: boolean; username: string } {
  const cleanUser = normalizeUsername(inputUsername);
  if (!cleanUser || !inputPassword) return { ok: false, username: '' };

  const envPass = getEnvSysAdminPassword();
  if (envPass) {
    const envUser = getEnvSysAdminUsername();
    const userOk = timingSafeStringEqual(cleanUser, envUser);
    const passOk = timingSafeStringEqual(inputPassword, envPass);
    return { ok: userOk && passOk, username: envUser };
  }
  if (claimedSysAdminAuth) {
    const storedUser = normalizeUsername(claimedSysAdminAuth.username) || 'sysadmin';
    const userOk = timingSafeStringEqual(cleanUser, storedUser);
    const passOk = verifyPasswordHash(inputPassword, claimedSysAdminAuth.salt, claimedSysAdminAuth.hash);
    return { ok: userOk && passOk, username: storedUser };
  }
  return { ok: false, username: '' };
}

function issueSysAdminToken(username: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  adminSessions.set(token, { username, expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

function getValidSysAdminSession(req: Request): { username: string; expiresAt: number } | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  const session = adminSessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    adminSessions.delete(token);
    return null;
  }
  return session;
}

function isValidSysAdminRequest(req: Request): boolean {
  return Boolean(getValidSysAdminSession(req));
}

function enforceTenantActive(tenant: TenantRecord, res: Response): boolean {
  const eff = computeEffectiveStatus(tenant.profile);
  if (eff === 'active') return true;
  if (eff === 'suspended') {
    res.status(403).json({
      error: `Service for ${tenant.summary.name} is currently paused by the platform administrator.`,
      code: 'TENANT_SUSPENDED',
      tenantSlug: tenant.summary.slug,
      tenantName: tenant.summary.name,
      reason: tenant.profile.suspendedReason || undefined,
      expiresAt: tenant.profile.expiresAt,
    });
    return false;
  }
  res.status(403).json({
    error: `Subscription for ${tenant.summary.name} has expired. Contact platform admin to renew.`,
    code: 'TENANT_EXPIRED',
    tenantSlug: tenant.summary.slug,
    tenantName: tenant.summary.name,
    expiresAt: tenant.profile.expiresAt,
  });
  return false;
}

// Lightweight sliding-window rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) return false;
  bucket.count += 1;
  return true;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function sanitizeImageUrl(raw: string | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/assets/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function validateWebhookUrl(raw: string): { ok: boolean; url?: string; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, url: '' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Webhook URL must use HTTPS.' };
    }
    const host = parsed.hostname.toLowerCase();
    const isPrivateHost =
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);
    if (isPrivateHost) {
      return { ok: false, error: 'Private or loopback webhook addresses are not permitted.' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: 'Enter a valid HTTPS webhook URL.' };
  }
}

function getOrCreateTableSession(tableId: string) {
  if (!state.tableSessions) state.tableSessions = {};
  if (!state.tableSessions[tableId]) {
    state.tableSessions[tableId] = {
      sessionId: `sess-${tableId}-${Date.now()}`,
      startedAt: Date.now(),
    };
  }
  return state.tableSessions[tableId];
}

function rotateTableSession(tableId: string, paymentMethod?: PaymentMethod) {
  if (!state.tableSessions) state.tableSessions = {};
  const now = Date.now();
  state.tableSessions[tableId] = {
    sessionId: `sess-${tableId}-${now}-${Math.random().toString(36).slice(2, 6)}`,
    startedAt: now,
    clearedAt: now,
    lastSettledMethod: paymentMethod,
  };
  return state.tableSessions[tableId];
}

function getPublicStateSnapshot(full: AppState, qrTableId?: string): AppState {
  return {
    ...full,
    orders: qrTableId
      ? (full.orders || []).filter((o) => o.tableId === qrTableId)
      : full.orders,
    pings: qrTableId
      ? (full.pings || []).filter((p) => p.tableId === qrTableId)
      : full.pings,
    settings: {
      ...full.settings,
      webhookUrl: '',
    },
    webhookEvents: [],
    analytics: {
      upsellLiftAmount: 0,
      upsellAttachPercent: 0,
      avgResponseSeconds: full.analytics.avgResponseSeconds,
      resolvedCount: 0,
      totalResponseSeconds: 0,
      peakHours: [],
    },
  };
}

function broadcastState(eventName = 'state') {
  const tenant = currentTenant();
  const fullState = tenant.state;
  let staffPayload: string | null = null;
  const publicCache = new Map<string, string>();
  for (const [client, meta] of tenant.sseClients.entries()) {
    try {
      if (meta.isStaff) {
        if (!staffPayload) staffPayload = `event: ${eventName}\ndata: ${JSON.stringify(fullState)}\n\n`;
        client.write(staffPayload);
      } else {
        const cacheKey = meta.qrTableId || '__all__';
        let payload = publicCache.get(cacheKey);
        if (!payload) {
          payload = `event: ${eventName}\ndata: ${JSON.stringify(getPublicStateSnapshot(fullState, meta.qrTableId))}\n\n`;
          publicCache.set(cacheKey, payload);
        }
        client.write(payload);
      }
    } catch {
      tenant.sseClients.delete(client);
    }
  }
  saveState();
}

function formatTimeNow(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function pushWebhookEvent(
  summary: string,
  payload: Record<string, unknown>,
  direction: 'outbound' | 'inbound' = 'outbound'
) {
  state.webhookEvents.unshift({
    id: `wh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    direction,
    statusCode: 200,
    summary,
    payload,
    timestamp: formatTimeNow(),
  });
  if (state.webhookEvents.length > 20) {
    state.webhookEvents = state.webhookEvents.slice(0, 20);
  }
}

function isPublicCustomerApiRoute(method: string, routePath: string): boolean {
  if (method === 'GET' && (routePath === '/state' || routePath === '/stream' || routePath === '/auth/status')) {
    return true;
  }
  if (
    method === 'POST' &&
    (routePath === '/auth/setup' ||
      routePath === '/auth/login' ||
      routePath === '/auth/logout' ||
      routePath === '/pings' ||
      routePath === '/orders' ||
      routePath === '/bill/request' ||
      routePath === '/vouchers' ||
      /^\/menu\/[^/]+\/vote$/.test(routePath))
  ) {
    return true;
  }
  return false;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  // Baseline security headers (omitting X-Frame-Options to preserve iframe preview support)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // --- Platform Health, Unified User-to-Tenant Login & Encrypted QR Endpoints ---
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, engine: 'node-express' });
  });

  // Restrict tenant directory to System Admin ONLY so diners & restaurant staff cannot enumerate other restaurants
  app.get('/api/tenants', (req: Request, res: Response) => {
    if (!isValidSysAdminRequest(req)) {
      res.status(403).json({ error: 'Platform administrator access required.' });
      return;
    }
    const list: TenantSummary[] = Array.from(tenants.values()).map((t) => syncTenantSummaryMeta(t));
    res.json(list);
  });

  // Unified Staff Session Check (resolves tenant directly from the authenticated user's session)
  app.get('/api/auth/session', (req: Request, res: Response) => {
    const session = getValidStaffSession(req);
    if (session) {
      const tenant = tenants.get(session.tenantSlug);
      if (tenant && computeEffectiveStatus(tenant.profile) === 'active') {
        res.json({
          authenticated: true,
          user: {
            id: session.userId,
            username: session.username,
            email: session.email,
            name: session.name,
            role: session.role,
            tenantSlug: session.tenantSlug,
          },
          tenant: syncTenantSummaryMeta(tenant),
        });
        return;
      }
    }
    const defaultTenant = tenants.get(DEFAULT_TENANT_SLUG);
    const needsFirstOwnerSetup = Boolean(
      defaultTenant && getAuthSource(defaultTenant) === 'unconfigured'
    );
    res.json({
      authenticated: false,
      needsFirstOwnerSetup,
      defaultOwnerUsername: 'cafenook',
    });
  });

  // One-time first-run owner claim for default venue (locks permanently once claimed)
  app.post('/api/auth/setup', (req: Request, res: Response) => {
    const ok = checkRateLimit(`staff-auth:${getClientIp(req)}`, 10, 5 * 60_000);
    if (!ok) {
      res.status(429).json({ error: 'Too many setup attempts. Please wait a few minutes.' });
      return;
    }
    const defaultTenant = tenants.get(DEFAULT_TENANT_SLUG);
    if (!defaultTenant || getAuthSource(defaultTenant) !== 'unconfigured') {
      res.status(409).json({ error: 'Default owner account is already configured. Please sign in.' });
      return;
    }
    const body = (req.body || {}) as {
      username?: string;
      email?: string;
      name?: string;
      password?: string;
      passcode?: string;
    };
    const cleanUsername = normalizeUsername(body.username || body.email) || 'cafenook';
    if (!isValidUsername(cleanUsername)) {
      res.status(400).json({
        error: 'Username must be 3-64 characters (letters, numbers, dot, underscore, hyphen).',
      });
      return;
    }
    if (findStaffUserByUsername(cleanUsername)) {
      res.status(409).json({ error: 'This username is already assigned to another restaurant.' });
      return;
    }
    const cleanPass = String(body.password ?? body.passcode ?? '').trim();
    if (cleanPass.length < 6 || cleanPass.length > 64) {
      res.status(400).json({ error: 'Password must be between 6 and 64 characters.' });
      return;
    }
    const cleanName =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 80)
        : defaultTenant.profile.ownerName || `${defaultTenant.summary.name} Owner`;
    const cleanEmail = normalizeEmail(body.email) || normalizeEmail(defaultTenant.profile.ownerEmail) || undefined;

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasscode(cleanPass, salt).toString('hex');
    const now = Date.now();
    const ownerUser: StaffUserRecord = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      username: cleanUsername,
      email: cleanEmail,
      name: cleanName,
      role: 'owner',
      tenantSlug: defaultTenant.summary.slug,
      salt,
      hash,
      createdAt: now,
    };
    defaultTenant.staffUsers.push(ownerUser);
    defaultTenant.auth = { salt, hash, createdAt: now };
    if (cleanEmail) defaultTenant.profile.ownerEmail = cleanEmail;
    defaultTenant.profile.ownerName = cleanName;
    saveState();

    const token = issueStaffToken(defaultTenant.summary.slug, ownerUser);
    res.status(201).json({
      ok: true,
      token,
      user: toStaffUserSummary(ownerUser),
      tenant: syncTenantSummaryMeta(defaultTenant),
    });
  });

  // Unified Tenant-Mapped Staff Login (username + password -> server resolves user's exact tenant!)
  app.post('/api/auth/login', (req: Request, res: Response) => {
    const ok = checkRateLimit(`staff-auth:${getClientIp(req)}`, 15, 5 * 60_000);
    if (!ok) {
      res.status(429).json({ error: 'Too many login attempts. Please wait 5 minutes.' });
      return;
    }
    const body = (req.body || {}) as {
      username?: string;
      email?: string;
      password?: string;
      passcode?: string;
    };
    const cleanUsername = normalizeUsername(body.username || body.email);
    const cleanPass = String(body.password ?? body.passcode ?? '').trim();
    if (!cleanUsername || !cleanPass) {
      res.status(400).json({ error: 'Enter both your restaurant username and password.' });
      return;
    }

    const found = findStaffUserByUsername(cleanUsername);
    if (found) {
      if (!verifyPasswordHash(cleanPass, found.user.salt, found.user.hash)) {
        res.status(401).json({ error: 'Invalid username or password.' });
        return;
      }
      if (!enforceTenantActive(found.tenant, res)) return;
      const token = issueStaffToken(found.tenant.summary.slug, found.user);
      res.json({
        ok: true,
        token,
        user: toStaffUserSummary(found.user),
        tenant: syncTenantSummaryMeta(found.tenant),
      });
      return;
    }

    // Fallback for env STAFF_USERNAME + STAFF_PASSCODE on default venue
    const defaultTenant = tenants.get(DEFAULT_TENANT_SLUG);
    const envStaffUser = normalizeUsername(process.env.STAFF_USERNAME) || 'cafenook';
    if (
      defaultTenant &&
      cleanUsername === envStaffUser &&
      process.env.STAFF_PASSCODE?.trim() &&
      verifyStaffPasscode(defaultTenant, cleanPass)
    ) {
      if (!enforceTenantActive(defaultTenant, res)) return;
      const envUser = {
        id: 'usr-cafe-nook-env',
        username: envStaffUser,
        email: defaultTenant.profile.ownerEmail || undefined,
        name: defaultTenant.profile.ownerName || 'Cafe Nook Owner',
        role: 'owner' as StaffUserRole,
        tenantSlug: defaultTenant.summary.slug,
        createdAt: defaultTenant.summary.createdAt,
      };
      const token = issueStaffToken(defaultTenant.summary.slug, envUser);
      res.json({
        ok: true,
        token,
        user: envUser,
        tenant: syncTenantSummaryMeta(defaultTenant),
      });
      return;
    }

    res.status(401).json({ error: 'Invalid username or password.' });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) staffSessions.delete(token);
    res.json({ ok: true });
  });

  // --- Encrypted QR Token Minting (strictly scoped to authenticated staff user's mapped tenant!) ---
  app.post('/api/qr/mint', (req: Request, res: Response) => {
    const session = getValidStaffSession(req);
    if (!session) {
      res.status(401).json({ error: 'Staff authentication required to generate table QR codes.' });
      return;
    }
    const tenant = tenants.get(session.tenantSlug);
    if (!tenant) {
      res.status(404).json({ error: 'Mapped restaurant not found.' });
      return;
    }
    if (!enforceTenantActive(tenant, res)) return;

    const { zoneId, tableId } = (req.body || {}) as { zoneId?: string; tableId?: string };
    const zone = typeof zoneId === 'string' ? tenant.state.zones[zoneId] : undefined;
    const table = zone && typeof tableId === 'string'
      ? zone.tables.find((t) => t.id === tableId)
      : undefined;
    if (!zone || !table) {
      res.status(404).json({ error: 'Table or zone not found inside your restaurant.' });
      return;
    }
    const token = encryptQrToken({
      tenantSlug: session.tenantSlug,
      zoneId: zone.id,
      tableId: table.id,
    });
    res.json({
      ok: true,
      token,
      path: `/q/${token}`,
      tenantSlug: session.tenantSlug,
      zoneId: zone.id,
      tableId: table.id,
    });
  });

  app.post('/api/qr/mint-batch', (req: Request, res: Response) => {
    const session = getValidStaffSession(req);
    if (!session) {
      res.status(401).json({ error: 'Staff authentication required to generate table QR codes.' });
      return;
    }
    const tenant = tenants.get(session.tenantSlug);
    if (!tenant) {
      res.status(404).json({ error: 'Mapped restaurant not found.' });
      return;
    }
    if (!enforceTenantActive(tenant, res)) return;

    const { zoneId, tableIds } = (req.body || {}) as { zoneId?: string; tableIds?: string[] };
    const zone = typeof zoneId === 'string' ? tenant.state.zones[zoneId] : undefined;
    if (!zone) {
      res.status(404).json({ error: 'Zone not found inside your restaurant.' });
      return;
    }
    const filterSet = Array.isArray(tableIds) && tableIds.length > 0 ? new Set(tableIds) : null;
    const tokens: Record<string, { token: string; path: string }> = {};
    for (const tb of zone.tables) {
      if (filterSet && !filterSet.has(tb.id)) continue;
      const token = encryptQrToken({
        tenantSlug: session.tenantSlug,
        zoneId: zone.id,
        tableId: tb.id,
      });
      tokens[tb.id] = { token, path: `/q/${token}` };
    }
    res.json({ ok: true, tenantSlug: session.tenantSlug, zoneId: zone.id, tokens });
  });

  // Public Diner Encrypted QR Resolver (/q/<encryptedToken>)
  app.get('/api/qr/resolve/:token', (req: Request, res: Response) => {
    const ok = checkRateLimit(`qr-resolve:${getClientIp(req)}`, 90, 60_000);
    if (!ok) {
      res.status(429).json({ error: 'Too many QR requests. Please wait a moment.' });
      return;
    }
    const rawToken = String(req.params.token || '');
    const decoded = decryptQrToken(rawToken);
    if (!decoded) {
      res.status(403).json({
        error: 'Invalid or tampered table QR code. Please re-scan the QR code on your table.',
        code: 'INVALID_QR_TOKEN',
      });
      return;
    }
    const tenant = tenants.get(decoded.tenantSlug);
    if (!tenant) {
      res.status(403).json({
        error: 'Invalid or expired table QR code.',
        code: 'INVALID_QR_TOKEN',
      });
      return;
    }
    if (!enforceTenantActive(tenant, res)) return;

    const zone = tenant.state.zones[decoded.zoneId];
    const table = zone?.tables?.find((t) => t.id === decoded.tableId);
    if (!zone || !table) {
      res.status(404).json({
        error: 'This table QR code is no longer active. Please ask staff for an updated QR code.',
        code: 'QR_TABLE_NOT_FOUND',
      });
      return;
    }

    res.json({
      ok: true,
      token: rawToken,
      tenantSlug: tenant.summary.slug,
      tenantName: tenant.summary.name,
      zoneId: zone.id,
      zoneName: zone.venueName,
      tableId: table.id,
      tableCode: table.code,
      tableName: table.name,
      currencySymbol: zone.currencySymbol || tenant.summary.currencySymbol,
    });
  });

  // Default Showcase Demo Bootstrap (ONLY issues an encrypted QR token for the default showcase table on bare /)
  app.get('/api/qr/demo', (_req: Request, res: Response) => {
    const defaultTenant = tenants.get(DEFAULT_TENANT_SLUG);
    if (!defaultTenant) {
      res.status(404).json({ error: 'Default demo venue not available.' });
      return;
    }
    if (!enforceTenantActive(defaultTenant, res)) return;
    const zonesList = Object.values(defaultTenant.state.zones || {});
    const zone = defaultTenant.state.zones.dining || zonesList[0];
    if (!zone) {
      res.status(404).json({ error: 'No zones configured.' });
      return;
    }
    const table = zone.tables.find((t) => t.id === zone.defaultTableId) || zone.tables[0];
    if (!table) {
      res.status(404).json({ error: 'No tables configured.' });
      return;
    }
    const token = encryptQrToken({
      tenantSlug: defaultTenant.summary.slug,
      zoneId: zone.id,
      tableId: table.id,
    });
    res.json({
      ok: true,
      token,
      tenantSlug: defaultTenant.summary.slug,
      tenantName: defaultTenant.summary.name,
      zoneId: zone.id,
      zoneName: zone.venueName,
      tableId: table.id,
      tableCode: table.code,
      tableName: table.name,
      currencySymbol: zone.currencySymbol || defaultTenant.summary.currencySymbol,
    });
  });

  // --- System Admin (Application Owner) Control APIs (/api/admin/*) ---
  const adminRouter = express.Router();

  adminRouter.get('/auth/status', (req: Request, res: Response) => {
    const source = getSysAdminAuthSource();
    const session = getValidSysAdminSession(req);
    res.json({
      configured: source !== 'unconfigured',
      source,
      authenticated: Boolean(session),
      ...(session ? { username: session.username } : {}),
    });
  });

  adminRouter.post('/auth/setup', (req: Request, res: Response) => {
    const ok = checkRateLimit(`sysadmin-auth:${getClientIp(req)}`, 10, 5 * 60_000);
    if (!ok) {
      res.status(429).json({ error: 'Too many setup attempts. Please wait a few minutes.' });
      return;
    }
    if (getSysAdminAuthSource() !== 'unconfigured') {
      res.status(409).json({ error: 'System Admin credentials are already configured.' });
      return;
    }
    const { username, password, passcode } = (req.body || {}) as {
      username?: string;
      password?: string;
      passcode?: string;
    };
    const cleanUser = normalizeUsername(username);
    if (!isValidUsername(cleanUser)) {
      res.status(400).json({
        error: 'System Admin username must be 3-64 characters (letters, numbers, dot, underscore, hyphen).',
      });
      return;
    }
    const cleanPass = String(password ?? passcode ?? '').trim();
    if (cleanPass.length < 8 || cleanPass.length > 64) {
      res.status(400).json({ error: 'System Admin password must be between 8 and 64 characters.' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasscode(cleanPass, salt).toString('hex');
    saveSysAdminAuth({ username: cleanUser, salt, hash, createdAt: Date.now() });
    const token = issueSysAdminToken(cleanUser);
    res.status(201).json({ ok: true, token, source: 'claimed', username: cleanUser });
  });

  adminRouter.post('/auth/login', (req: Request, res: Response) => {
    const ok = checkRateLimit(`sysadmin-auth:${getClientIp(req)}`, 10, 5 * 60_000);
    if (!ok) {
      res.status(429).json({ error: 'Too many login attempts. Please wait 5 minutes.' });
      return;
    }
    const source = getSysAdminAuthSource();
    if (source === 'unconfigured') {
      res.status(409).json({
        error: 'System Admin credentials are not configured yet. Complete first-time setup.',
      });
      return;
    }
    const { username, password, passcode } = (req.body || {}) as {
      username?: string;
      password?: string;
      passcode?: string;
    };
    const cleanUser = normalizeUsername(username);
    const cleanPass = String(password ?? passcode ?? '').trim();
    if (!cleanUser || !cleanPass) {
      res.status(400).json({ error: 'Enter both System Admin username and password.' });
      return;
    }
    const check = verifySysAdminCredentials(cleanUser, cleanPass);
    if (!check.ok) {
      res.status(401).json({ error: 'Invalid System Admin username or password.' });
      return;
    }
    const token = issueSysAdminToken(check.username);
    res.json({ ok: true, token, source, username: check.username });
  });

  adminRouter.post('/auth/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) adminSessions.delete(token);
    res.json({ ok: true });
  });

  // Strict System Admin Bearer guard for all tenant control endpoints below
  adminRouter.use((req: Request, res: Response, next: NextFunction) => {
    if (!isValidSysAdminRequest(req)) {
      res.status(401).json({ error: 'System Admin authentication required.' });
      return;
    }
    next();
  });

  adminRouter.get('/tenants', (_req: Request, res: Response) => {
    const list = Array.from(tenants.values())
      .map((t) => buildTenantAdminRecord(t))
      .sort((a, b) => b.createdAt - a.createdAt);
    res.json({ tenants: list });
  });

  adminRouter.post('/tenants', (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      name?: string;
      slug?: string;
      tagline?: string;
      currencySymbol?: string;
      staffPasscode?: string;
      ownerUsername?: string;
      ownerName?: string;
      ownerEmail?: string;
      ownerPhone?: string;
      city?: string;
      country?: string;
      address?: string;
      taxId?: string;
      plan?: TenantPlan;
      billingCycle?: TenantBillingCycle;
      status?: TenantStatus;
      expiresAt?: number | null;
      maxZones?: number;
      maxTables?: number;
      notes?: string;
    };

    const cleanName = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
    if (cleanName.length < 2) {
      res.status(400).json({ error: 'Restaurant / tenant name must be at least 2 characters.' });
      return;
    }
    const cleanPass = typeof body.staffPasscode === 'string' ? body.staffPasscode.trim() : '';
    if (cleanPass.length < 6 || cleanPass.length > 64) {
      res.status(400).json({ error: 'Initial staff passcode must be between 6 and 64 characters.' });
      return;
    }
    const slug = sanitizeSlug(body.slug || cleanName);
    if (!slug || slug.length < 2) {
      res.status(400).json({ error: 'Provide a valid URL slug (letters, numbers, hyphens).' });
      return;
    }
    if (tenants.has(slug)) {
      res.status(409).json({ error: `Tenant URL slug "${slug}" already exists.` });
      return;
    }

    const currency =
      typeof body.currencySymbol === 'string' && body.currencySymbol.trim()
        ? body.currencySymbol.trim().slice(0, 4)
        : '₹';
    const validPlan: TenantPlan =
      body.plan === 'starter' || body.plan === 'pro' || body.plan === 'enterprise'
        ? body.plan
        : 'trial';
    const validBilling: TenantBillingCycle =
      body.billingCycle === 'annual' || body.billingCycle === 'custom'
        ? body.billingCycle
        : 'monthly';
    const validStatus: TenantStatus = body.status === 'suspended' ? 'suspended' : 'active';
    const expiresAt =
      body.expiresAt === null
        ? null
        : typeof body.expiresAt === 'number' && Number.isFinite(body.expiresAt) && body.expiresAt > 0
          ? Math.round(body.expiresAt)
          : Date.now() + 30 * 24 * 60 * 60 * 1000;

    const cleanOwnerUsername =
      normalizeUsername(body.ownerUsername) ||
      `${slug.replace(/-/g, '_')}_owner`;
    if (!isValidUsername(cleanOwnerUsername)) {
      res.status(400).json({
        error: 'Owner username must be 3-64 characters (letters, numbers, dot, underscore, hyphen).',
      });
      return;
    }
    if (findStaffUserByUsername(cleanOwnerUsername)) {
      res.status(409).json({
        error: `Username "${cleanOwnerUsername}" is already assigned to another restaurant.`,
      });
      return;
    }
    const cleanOwnerEmail = normalizeEmail(body.ownerEmail);

    const now = Date.now();
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasscode(cleanPass, salt).toString('hex');
    const starter = createTenantStarterState(cleanName, slug, currency);
    if (typeof body.tagline === 'string' && body.tagline.trim()) {
      starter.tenant!.tagline = body.tagline.trim().slice(0, 160);
    }

    const cleanOwnerName =
      typeof body.ownerName === 'string' && body.ownerName.trim()
        ? body.ownerName.trim().slice(0, 80)
        : `${cleanName} Owner`;

    const profile = defaultProfileMetadata(
      {
        ownerName: cleanOwnerName,
        ownerEmail: cleanOwnerEmail,
        ownerPhone: typeof body.ownerPhone === 'string' ? body.ownerPhone.trim().slice(0, 40) : '',
        city: typeof body.city === 'string' ? body.city.trim().slice(0, 60) : '',
        country: typeof body.country === 'string' ? body.country.trim().slice(0, 60) : '',
        address: typeof body.address === 'string' ? body.address.trim().slice(0, 220) : '',
        taxId: typeof body.taxId === 'string' ? body.taxId.trim().slice(0, 60) : '',
        plan: validPlan,
        billingCycle: validBilling,
        status: validStatus,
        expiresAt,
        maxZones: Math.min(50, Math.max(1, Math.round(Number(body.maxZones) || 4))),
        maxTables: Math.min(500, Math.max(1, Math.round(Number(body.maxTables) || 40))),
        notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 600) : '',
        suspendedAt: validStatus === 'suspended' ? now : null,
      },
      false
    );

    const ownerUser: StaffUserRecord = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      username: cleanOwnerUsername,
      email: cleanOwnerEmail || undefined,
      name: cleanOwnerName,
      role: 'owner',
      tenantSlug: slug,
      salt,
      hash,
      createdAt: now,
    };

    const record: TenantRecord = {
      summary: starter.tenant!,
      profile,
      state: starter,
      auth: { salt, hash, createdAt: now },
      staffUsers: [ownerUser],
      sseClients: new Map(),
    };
    syncTenantSummaryMeta(record);
    tenants.set(slug, record);
    saveState();

    res.status(201).json({ ok: true, tenant: buildTenantAdminRecord(record) });
  });

  adminRouter.put('/tenants/:slug', (req: Request, res: Response) => {
    const slug = sanitizeSlug(String(req.params.slug || ''));
    const tenant = tenants.get(slug);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
    const body = (req.body || {}) as Partial<TenantAdminRecord>;
    if (typeof body.name === 'string' && body.name.trim().length >= 2) {
      tenant.summary.name = body.name.trim().slice(0, 80);
    }
    if (typeof body.tagline === 'string') {
      tenant.summary.tagline = body.tagline.trim().slice(0, 160);
    }
    if (typeof body.currencySymbol === 'string' && body.currencySymbol.trim()) {
      tenant.summary.currencySymbol = body.currencySymbol.trim().slice(0, 4);
    }
    if (typeof body.ownerName === 'string') tenant.profile.ownerName = body.ownerName.trim().slice(0, 80);
    if (typeof body.ownerEmail === 'string') tenant.profile.ownerEmail = body.ownerEmail.trim().slice(0, 120);
    if (typeof body.ownerPhone === 'string') tenant.profile.ownerPhone = body.ownerPhone.trim().slice(0, 40);
    if (typeof body.city === 'string') tenant.profile.city = body.city.trim().slice(0, 60);
    if (typeof body.country === 'string') tenant.profile.country = body.country.trim().slice(0, 60);
    if (typeof body.address === 'string') tenant.profile.address = body.address.trim().slice(0, 220);
    if (typeof body.taxId === 'string') tenant.profile.taxId = body.taxId.trim().slice(0, 60);
    if (
      body.plan === 'trial' ||
      body.plan === 'starter' ||
      body.plan === 'pro' ||
      body.plan === 'enterprise'
    ) {
      tenant.profile.plan = body.plan;
    }
    if (
      body.billingCycle === 'monthly' ||
      body.billingCycle === 'annual' ||
      body.billingCycle === 'custom'
    ) {
      tenant.profile.billingCycle = body.billingCycle;
    }
    if (body.expiresAt === null) {
      tenant.profile.expiresAt = null;
    } else if (typeof body.expiresAt === 'number' && Number.isFinite(body.expiresAt) && body.expiresAt > 0) {
      tenant.profile.expiresAt = Math.round(body.expiresAt);
    }
    if (typeof body.maxZones === 'number' && Number.isFinite(body.maxZones)) {
      tenant.profile.maxZones = Math.min(50, Math.max(1, Math.round(body.maxZones)));
    }
    if (typeof body.maxTables === 'number' && Number.isFinite(body.maxTables)) {
      tenant.profile.maxTables = Math.min(500, Math.max(1, Math.round(body.maxTables)));
    }
    if (typeof body.notes === 'string') {
      tenant.profile.notes = body.notes.trim().slice(0, 600);
    }
    tenant.profile.updatedAt = Date.now();
    syncTenantSummaryMeta(tenant);

    // If updated expiry puts tenant in expired state, immediately disconnect active streams
    if (computeEffectiveStatus(tenant.profile) === 'expired') {
      revokeTenantSessionsAndStreams(tenant, {
        code: 'TENANT_EXPIRED',
        tenantSlug: tenant.summary.slug,
        tenantName: tenant.summary.name,
        message: `Subscription for ${tenant.summary.name} has expired.`,
        expiresAt: tenant.profile.expiresAt,
      });
    }

    saveState();
    res.json({ ok: true, tenant: buildTenantAdminRecord(tenant) });
  });

  adminRouter.post('/tenants/:slug/status', (req: Request, res: Response) => {
    const slug = sanitizeSlug(String(req.params.slug || ''));
    const tenant = tenants.get(slug);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
    const { status, reason } = (req.body || {}) as { status?: TenantStatus; reason?: string };
    if (status !== 'active' && status !== 'suspended') {
      res.status(400).json({ error: 'Status must be "active" or "suspended".' });
      return;
    }
    tenant.profile.status = status;
    tenant.profile.updatedAt = Date.now();
    if (status === 'suspended') {
      tenant.profile.suspendedAt = Date.now();
      tenant.profile.suspendedReason =
        typeof reason === 'string' ? reason.trim().slice(0, 200) : '';
      revokeTenantSessionsAndStreams(tenant, {
        code: 'TENANT_SUSPENDED',
        tenantSlug: tenant.summary.slug,
        tenantName: tenant.summary.name,
        message: `Service for ${tenant.summary.name} has been paused by the platform administrator.`,
        reason: tenant.profile.suspendedReason || undefined,
      });
    } else {
      tenant.profile.suspendedAt = null;
      tenant.profile.suspendedReason = '';
    }
    syncTenantSummaryMeta(tenant);
    saveState();
    res.json({ ok: true, tenant: buildTenantAdminRecord(tenant) });
  });

  adminRouter.post('/tenants/:slug/passcode', (req: Request, res: Response) => {
    const slug = sanitizeSlug(String(req.params.slug || ''));
    const tenant = tenants.get(slug);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
    const { passcode } = (req.body || {}) as { passcode?: string };
    const clean = typeof passcode === 'string' ? passcode.trim() : '';
    if (clean.length < 6 || clean.length > 64) {
      res.status(400).json({ error: 'New staff passcode must be between 6 and 64 characters.' });
      return;
    }
    const now = Date.now();
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasscode(clean, salt).toString('hex');
    tenant.auth = { salt, hash, createdAt: now };
    const primaryOwner = tenant.staffUsers.find((u) => u.role === 'owner') || tenant.staffUsers[0];
    if (primaryOwner) {
      primaryOwner.salt = salt;
      primaryOwner.hash = hash;
    } else {
      const username = `${slug.replace(/-/g, '_')}_owner`;
      tenant.staffUsers.push({
        id: `usr-${crypto.randomBytes(6).toString('hex')}`,
        username,
        email: normalizeEmail(tenant.profile.ownerEmail) || undefined,
        name: tenant.profile.ownerName || `${tenant.summary.name} Owner`,
        role: 'owner',
        tenantSlug: slug,
        salt,
        hash,
        createdAt: now,
      });
    }
    tenant.profile.updatedAt = now;
    revokeTenantSessionsAndStreams(tenant);
    saveState();
    res.json({ ok: true, tenant: buildTenantAdminRecord(tenant) });
  });

  // Manage Staff User Accounts Mapped to a Specific Tenant
  adminRouter.get('/tenants/:slug/users', (req: Request, res: Response) => {
    const slug = sanitizeSlug(String(req.params.slug || ''));
    const tenant = tenants.get(slug);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
    res.json({ users: tenant.staffUsers.map(toStaffUserSummary) });
  });

  adminRouter.post('/tenants/:slug/users', (req: Request, res: Response) => {
    const slug = sanitizeSlug(String(req.params.slug || ''));
    const tenant = tenants.get(slug);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
    const body = (req.body || {}) as {
      username?: string;
      email?: string;
      name?: string;
      role?: StaffUserRole;
      password?: string;
    };
    const cleanUsername = normalizeUsername(body.username || body.email);
    if (!isValidUsername(cleanUsername)) {
      res.status(400).json({
        error: 'Username must be 3-64 characters (letters, numbers, dot, underscore, hyphen).',
      });
      return;
    }
    if (findStaffUserByUsername(cleanUsername)) {
      res.status(409).json({
        error: `Username "${cleanUsername}" is already assigned to a restaurant user.`,
      });
      return;
    }
    const cleanPass = typeof body.password === 'string' ? body.password.trim() : '';
    if (cleanPass.length < 6 || cleanPass.length > 64) {
      res.status(400).json({ error: 'Password must be between 6 and 64 characters.' });
      return;
    }
    const role: StaffUserRole =
      body.role === 'owner' || body.role === 'manager' || body.role === 'staff'
        ? body.role
        : 'staff';
    const cleanName =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 80)
        : cleanUsername;
    const cleanEmail = normalizeEmail(body.email) || undefined;
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasscode(cleanPass, salt).toString('hex');
    const newUser: StaffUserRecord = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      username: cleanUsername,
      email: cleanEmail,
      name: cleanName,
      role,
      tenantSlug: slug,
      salt,
      hash,
      createdAt: Date.now(),
    };
    tenant.staffUsers.push(newUser);
    tenant.profile.updatedAt = Date.now();
    saveState();
    res.status(201).json({
      ok: true,
      user: toStaffUserSummary(newUser),
      tenant: buildTenantAdminRecord(tenant),
    });
  });

  adminRouter.delete('/tenants/:slug/users/:userId', (req: Request, res: Response) => {
    const slug = sanitizeSlug(String(req.params.slug || ''));
    const tenant = tenants.get(slug);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
    const userId = String(req.params.userId || '');
    const idx = tenant.staffUsers.findIndex((u) => u.id === userId);
    if (idx === -1) {
      res.status(404).json({ error: 'Staff user not found.' });
      return;
    }
    const [removed] = tenant.staffUsers.splice(idx, 1);
    for (const [tok, sess] of staffSessions.entries()) {
      if (sess.userId === removed.id) staffSessions.delete(tok);
    }
    tenant.profile.updatedAt = Date.now();
    saveState();
    res.json({ ok: true, tenant: buildTenantAdminRecord(tenant) });
  });

  adminRouter.post('/tenants/:slug/impersonate', (req: Request, res: Response) => {
    const slug = sanitizeSlug(String(req.params.slug || ''));
    const tenant = tenants.get(slug);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
    if (computeEffectiveStatus(tenant.profile) !== 'active') {
      res.status(409).json({
        error: 'Activate or renew this tenant before launching its live staff workspace.',
      });
      return;
    }
    const primaryOwner = tenant.staffUsers.find((u) => u.role === 'owner') || tenant.staffUsers[0];
    const impUser = primaryOwner
      ? toStaffUserSummary(primaryOwner)
      : {
          id: `sys-imp-${slug}`,
          username: `${slug.replace(/-/g, '_')}_owner`,
          email: tenant.profile.ownerEmail || undefined,
          name: `${tenant.summary.name} (System Admin)`,
          role: 'owner' as StaffUserRole,
          tenantSlug: slug,
          createdAt: Date.now(),
        };
    const token = issueStaffToken(slug, impUser);
    res.json({ ok: true, tenantSlug: slug, tenantName: tenant.summary.name, token, user: impUser });
  });

  adminRouter.post('/tenants/:slug/preview-qr', (req: Request, res: Response) => {
    const slug = sanitizeSlug(String(req.params.slug || ''));
    const tenant = tenants.get(slug);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
    const firstZone = Object.values(tenant.state.zones)[0];
    const firstTable = firstZone?.tables.find((tb) => tb.id === firstZone.defaultTableId) || firstZone?.tables[0];
    if (!firstZone || !firstTable) {
      res.status(404).json({ error: 'No tables configured for this restaurant.' });
      return;
    }
    const token = encryptQrToken({ tenantSlug: slug, zoneId: firstZone.id, tableId: firstTable.id });
    res.json({
      ok: true,
      token,
      path: `/q/${token}`,
      tenantSlug: slug,
      zoneId: firstZone.id,
      tableId: firstTable.id,
    });
  });

  adminRouter.post('/tenants/:slug/reset', (req: Request, res: Response) => {
    const slug = sanitizeSlug(String(req.params.slug || ''));
    const tenant = tenants.get(slug);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
    tenant.state =
      slug === DEFAULT_TENANT_SLUG
        ? hydrateAppState(createInitialState(), tenant.summary)
        : createTenantStarterState(
            tenant.summary.name,
            tenant.summary.slug,
            tenant.summary.currencySymbol
          );
    tenant.profile.updatedAt = Date.now();
    syncTenantSummaryMeta(tenant);
    tenantStorage.run(tenant, () => broadcastState());
    res.json({ ok: true, tenant: buildTenantAdminRecord(tenant) });
  });

  adminRouter.delete('/tenants/:slug', (req: Request, res: Response) => {
    const slug = sanitizeSlug(String(req.params.slug || ''));
    const tenant = tenants.get(slug);
    if (!tenant) {
      res.status(404).json({ error: 'Tenant not found.' });
      return;
    }
    if (tenants.size <= 1) {
      res.status(400).json({ error: 'Cannot delete the last remaining restaurant on the platform.' });
      return;
    }
    revokeTenantSessionsAndStreams(tenant, {
      code: 'TENANT_SUSPENDED',
      tenantSlug: slug,
      tenantName: tenant.summary.name,
      message: 'This restaurant workspace has been removed.',
    });
    tenants.delete(slug);
    saveState();
    res.json({ ok: true, deletedSlug: slug });
  });

  app.use('/api/admin', adminRouter);

  // --- Tenant-Scoped Router (strictly isolated per restaurant slug) ---
  const tenantRouter = express.Router();

  // Default-deny Staff Auth Guard + Strict Encrypted QR Enforcement for Diners per tenant
  tenantRouter.use((req: Request, res: Response, next: NextFunction) => {
    const tenant = currentTenant();
    const isAuthPath = req.path.startsWith('/auth/');
    if (isPublicCustomerApiRoute(req.method, req.path)) {
      if (req.method === 'POST' && !isAuthPath) {
        const ok = checkRateLimit(`pub:${tenant.summary.slug}:${getClientIp(req)}`, 45, 60_000);
        if (!ok) {
          res.status(429).json({ error: 'Too many requests. Please try again in a moment.' });
          return;
        }
      }
      // Enforce encrypted QR token on all unauthenticated diner data/order routes
      if (!isAuthPath) {
        const hasStaffBearer = isValidStaffRequest(req, tenant.summary.slug);
        const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : '';
        const hasValidSseTicket =
          req.path === '/stream' &&
          Boolean(
            ticket &&
              sseTickets.get(ticket)?.tenantSlug === tenant.summary.slug &&
              Date.now() <= (sseTickets.get(ticket)?.expiresAt || 0)
          );
        if (!hasStaffBearer && !hasValidSseTicket) {
          const verifiedQr = resolveVerifiedQrContext(req, tenant);
          if (!verifiedQr.ok) {
            res.status(403).json({ error: verifiedQr.error, code: verifiedQr.code });
            return;
          }
          (req as Request & { qrContext?: QrContext }).qrContext = verifiedQr.ctx;
        }
      }
      next();
      return;
    }
    if (!isValidStaffRequest(req, tenant.summary.slug)) {
      res.status(401).json({ error: 'Staff authentication required for this restaurant' });
      return;
    }
    next();
  });

  // --- Tenant Staff Authentication Endpoints ---
  tenantRouter.get('/auth/status', (req: Request, res: Response) => {
    const tenant = currentTenant();
    const source = getAuthSource(tenant);
    const session = getValidStaffSession(req, tenant.summary.slug);
    res.json({
      tenantSlug: tenant.summary.slug,
      tenantName: tenant.summary.name,
      configured: source !== 'unconfigured',
      source,
      authenticated: Boolean(session),
      user: session
        ? {
            id: session.userId,
            email: session.email,
            name: session.name,
            role: session.role,
            tenantSlug: session.tenantSlug,
          }
        : undefined,
    });
  });

  tenantRouter.post('/auth/setup', (req: Request, res: Response) => {
    const tenant = currentTenant();
    const ok = checkRateLimit(`auth:${tenant.summary.slug}:${getClientIp(req)}`, 10, 5 * 60_000);
    if (!ok) {
      res.status(429).json({ error: 'Too many setup attempts. Please wait a few minutes.' });
      return;
    }
    if (getAuthSource(tenant) !== 'unconfigured') {
      res.status(409).json({ error: 'Staff credentials are already configured for this restaurant.' });
      return;
    }
    const { passcode, password, username, email, name } = (req.body || {}) as {
      passcode?: string;
      password?: string;
      username?: string;
      email?: string;
      name?: string;
    };
    const clean = String(password ?? passcode ?? '').trim();
    if (clean.length < 6 || clean.length > 64) {
      res.status(400).json({ error: 'Password must be between 6 and 64 characters.' });
      return;
    }
    const cleanUsername =
      normalizeUsername(username) ||
      normalizeUsername(email) ||
      `${tenant.summary.slug.replace(/-/g, '_')}_owner`;
    if (!isValidUsername(cleanUsername)) {
      res.status(400).json({
        error: 'Username must be 3–64 characters (letters, numbers, dot, underscore, or hyphen).',
      });
      return;
    }
    if (findStaffUserByUsername(cleanUsername)) {
      res.status(409).json({ error: 'This username is already assigned to another restaurant.' });
      return;
    }
    const cleanEmail = normalizeEmail(email) || normalizeEmail(tenant.profile.ownerEmail) || undefined;
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasscode(clean, salt).toString('hex');
    const now = Date.now();
    const ownerUser: StaffUserRecord = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      username: cleanUsername,
      email: cleanEmail,
      name:
        typeof name === 'string' && name.trim()
          ? name.trim().slice(0, 80)
          : tenant.profile.ownerName || `${tenant.summary.name} Owner`,
      role: 'owner',
      tenantSlug: tenant.summary.slug,
      salt,
      hash,
      createdAt: now,
    };
    tenant.staffUsers.push(ownerUser);
    tenant.auth = { salt, hash, createdAt: now };
    if (cleanEmail) {
      tenant.profile.ownerEmail = cleanEmail;
    }
    saveState();
    const token = issueStaffToken(tenant.summary.slug, ownerUser);
    res.status(201).json({
      ok: true,
      token,
      source: 'claimed',
      tenantSlug: tenant.summary.slug,
      user: toStaffUserSummary(ownerUser),
    });
  });

  tenantRouter.post('/auth/login', (req: Request, res: Response) => {
    const tenant = currentTenant();
    const ok = checkRateLimit(`auth:${tenant.summary.slug}:${getClientIp(req)}`, 10, 5 * 60_000);
    if (!ok) {
      res.status(429).json({ error: 'Too many login attempts. Please wait 5 minutes.' });
      return;
    }
    if (getAuthSource(tenant) === 'unconfigured') {
      res.status(409).json({ error: 'Staff login not set up yet. Please complete first-time setup.' });
      return;
    }
    const { username, email, passcode, password } = (req.body || {}) as {
      username?: string;
      email?: string;
      passcode?: string;
      password?: string;
    };
    const clean = String(password ?? passcode ?? '').trim();
    const cleanIdentity = normalizeUsername(username || email);
    let matchedUser: StaffUserRecord | undefined;
    if (cleanIdentity) {
      matchedUser = tenant.staffUsers.find(
        (u) =>
          (u.username.toLowerCase() === cleanIdentity ||
            (u.email && u.email.toLowerCase() === cleanIdentity)) &&
          verifyPasswordHash(clean, u.salt, u.hash)
      );
      if (!matchedUser) {
        res.status(401).json({ error: 'Invalid username or password for this restaurant.' });
        return;
      }
    } else if (!clean || !verifyStaffPasscode(tenant, clean)) {
      res.status(401).json({ error: 'Invalid staff credentials.' });
      return;
    } else {
      matchedUser = tenant.staffUsers[0];
    }
    const token = issueStaffToken(tenant.summary.slug, matchedUser);
    res.json({
      ok: true,
      token,
      source: getAuthSource(tenant),
      tenantSlug: tenant.summary.slug,
      user: matchedUser ? toStaffUserSummary(matchedUser) : undefined,
    });
  });

  tenantRouter.post('/auth/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) staffSessions.delete(token);
    res.json({ ok: true });
  });

  tenantRouter.post('/auth/stream-ticket', (_req: Request, res: Response) => {
    const tenant = currentTenant();
    const ticket = crypto.randomBytes(24).toString('hex');
    sseTickets.set(ticket, {
      tenantSlug: tenant.summary.slug,
      expiresAt: Date.now() + SSE_TICKET_TTL_MS,
    });
    res.json({ ticket });
  });

  // Tenant-Scoped SSE Real-time Stream (table-isolated for diners, full venue for staff)
  tenantRouter.get('/stream', (req: Request, res: Response) => {
    const tenant = currentTenant();
    let isStaff = isValidStaffRequest(req, tenant.summary.slug);
    const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : '';
    if (!isStaff && ticket) {
      const entry = sseTickets.get(ticket);
      sseTickets.delete(ticket);
      if (entry && entry.tenantSlug === tenant.summary.slug && Date.now() <= entry.expiresAt) {
        isStaff = true;
      }
    }
    const qrCtx = (req as Request & { qrContext?: QrContext }).qrContext;

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const initialPayload = isStaff
      ? tenant.state
      : getPublicStateSnapshot(tenant.state, qrCtx?.tableId);
    res.write(`event: state\ndata: ${JSON.stringify(initialPayload)}\n\n`);
    tenant.sseClients.set(res, { isStaff, qrTableId: isStaff ? undefined : qrCtx?.tableId });

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
        tenant.sseClients.delete(res);
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      tenant.sseClients.delete(res);
    });
  });

  tenantRouter.get('/state', (req: Request, res: Response) => {
    const tenant = currentTenant();
    const isStaff = isValidStaffRequest(req, tenant.summary.slug);
    const qrCtx = (req as Request & { qrContext?: QrContext }).qrContext;
    res.json(isStaff ? tenant.state : getPublicStateSnapshot(tenant.state, qrCtx?.tableId));
  });

  tenantRouter.post('/reset', (_req: Request, res: Response) => {
    const tenant = currentTenant();
    tenant.state =
      tenant.summary.slug === DEFAULT_TENANT_SLUG
        ? hydrateAppState(createInitialState(), tenant.summary)
        : createTenantStarterState(
            tenant.summary.name,
            tenant.summary.slug,
            tenant.summary.currencySymbol
          );
    broadcastState();
    res.json(tenant.state);
  });

  // Table Service Ping (locked to encrypted QR table when submitted by a diner)
  tenantRouter.post('/pings', (req: Request, res: Response) => {
    const qrCtx = (req as Request & { qrContext?: QrContext }).qrContext;
    const { zoneId, tableId, actionLabel, detailText, priority } = req.body as {
      zoneId: ZoneId;
      tableId: string;
      actionLabel: string;
      detailText?: string;
      priority?: 'high' | 'normal';
    };

    if (qrCtx && ((zoneId && zoneId !== qrCtx.zoneId) || (tableId && tableId !== qrCtx.tableId))) {
      res.status(403).json({
        error: 'Table mismatch: service requests are locked to your scanned table QR code.',
        code: 'QR_TABLE_MISMATCH',
      });
      return;
    }

    const effectiveZoneId = qrCtx ? qrCtx.zoneId : zoneId;
    const effectiveTableId = qrCtx ? qrCtx.tableId : tableId;
    const zone = state.zones[effectiveZoneId] || state.zones.dining;
    const table = zone.tables.find((t) => t.id === effectiveTableId) || zone.tables[0];

    const locLabel = getTableLocationLabel(zone, table);
    const newPing = {
      id: `ping-${Date.now()}`,
      zoneId: zone.id,
      tableId: table.id,
      tableCode: table.code,
      tableLabel: `${table.name} • ${locLabel}`,
      actionLabel,
      detailText:
        detailText ||
        (table.roomNumber ? `Room ${table.roomNumber} • ${locLabel}` : locLabel),
      priority: priority || (actionLabel.toLowerCase().includes('bill') ? 'high' : 'normal'),
      createdAt: Date.now(),
    };

    state.pings.unshift(newPing);

    pushWebhookEvent(`${table.code} • ${actionLabel}`, {
      event: 'table.service_ping',
      venue_id: zone.venueSlug.replace('-', '_'),
      zone: zone.id === 'cabana' ? 'poolside_cabana' : 'cafe_dining',
      table_id: table.id,
      action_label: actionLabel,
      ...(table.roomNumber ? { room_charge: table.roomNumber } : {}),
      kot_route: zone.kotTarget,
      timestamp: new Date().toISOString(),
    });

    broadcastState();
    res.status(201).json(newPing);
  });

  // Resolve Ping & update response time analytics
  tenantRouter.post('/pings/:id/resolve', (req: Request, res: Response) => {
    const idx = state.pings.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Ping not found' });
      return;
    }

    const ping = state.pings[idx];
    const responseSecs = Math.max(4, Math.round((Date.now() - ping.createdAt) / 1000));
    state.pings.splice(idx, 1);

    state.analytics.resolvedCount += 1;
    state.analytics.totalResponseSeconds += responseSecs;
    state.analytics.avgResponseSeconds = Math.round(
      state.analytics.totalResponseSeconds / state.analytics.resolvedCount
    );

    if (ping.actionLabel.toLowerCase().includes('bill')) {
      let settledMethod: PaymentMethod | undefined;
      state.orders.forEach((o) => {
        if (o.tableId === ping.tableId && o.paymentStatus !== 'paid') {
          o.paymentStatus = 'paid';
          if (o.stage !== 'Served') {
            o.stage = 'Served';
            o.servedAt = Date.now();
          }
          if (o.paymentMethod) settledMethod = o.paymentMethod;
        }
      });
      rotateTableSession(ping.tableId, settledMethod);
    }

    broadcastState();
    res.json({ ok: true, responseSecs });
  });

  // Walk-up Counter Payment & Clear Table Session (for guests who pay directly at counter or leave)
  tenantRouter.post('/tables/:tableId/settle', (req: Request, res: Response) => {
    const tableId = decodeURIComponent(req.params.tableId);
    const { paymentMethod } = (req.body || {}) as { paymentMethod?: PaymentMethod };
    const method: PaymentMethod = paymentMethod || 'Cash';

    // Find zone & table info for webhook context
    let matchedZone: ZoneConfig | undefined;
    let matchedTable: TableInfo | undefined;
    for (const z of Object.values(state.zones)) {
      const tb = z.tables.find((t) => t.id === tableId);
      if (tb) {
        matchedZone = z;
        matchedTable = tb;
        break;
      }
    }

    let settledOrders = 0;
    let settledTotal = 0;
    const now = Date.now();

    state.orders.forEach((o) => {
      if (o.tableId === tableId && o.paymentStatus !== 'paid') {
        o.paymentStatus = 'paid';
        o.paymentMethod = o.paymentMethod || method;
        if (o.stage !== 'Served') {
          o.stage = 'Served';
          o.servedAt = now;
        }
        settledOrders += 1;
        settledTotal += o.totalAmount;
      }
    });

    // Clear any remaining active pings for this table
    const remainingPings = state.pings.filter((p) => p.tableId !== tableId);
    const clearedPings = state.pings.length - remainingPings.length;
    state.pings = remainingPings;

    const newSession = rotateTableSession(tableId, method);

    pushWebhookEvent(
      `${matchedTable?.code || tableId} • Settled at Counter (${method}) & Table Cleared`,
      {
        event: 'table.settled_and_cleared',
        venue_id: matchedZone ? matchedZone.venueSlug.replace('-', '_') : 'venue',
        zone: matchedZone?.id || 'dining',
        table_id: tableId,
        payment_method: method,
        settled_orders: settledOrders,
        settled_total: settledTotal,
        cleared_pings: clearedPings,
        next_session_id: newSession.sessionId,
        timestamp: new Date().toISOString(),
      }
    );

    broadcastState();
    res.json({
      ok: true,
      tableId,
      settledOrders,
      settledTotal,
      clearedPings,
      session: newSession,
    });
  });

  // Place Self-Order (server-authoritative price & quantity verification + encrypted QR table lock)
  tenantRouter.post('/orders', (req: Request, res: Response) => {
    const qrCtx = (req as Request & { qrContext?: QrContext }).qrContext;
    const { zoneId, tableId, items, note } = req.body as {
      zoneId: ZoneId;
      tableId: string;
      items: OrderItem[];
      note?: string;
    };

    if (qrCtx && ((zoneId && zoneId !== qrCtx.zoneId) || (tableId && tableId !== qrCtx.tableId))) {
      res.status(403).json({
        error: 'Table mismatch: orders are locked to your scanned table QR code.',
        code: 'QR_TABLE_MISMATCH',
      });
      return;
    }

    if (!Array.isArray(items) || items.length === 0 || items.length > 40) {
      res.status(400).json({ error: 'Order items required (1–40 lines).' });
      return;
    }

    const effectiveZoneId = qrCtx ? qrCtx.zoneId : zoneId;
    const effectiveTableId = qrCtx ? qrCtx.tableId : tableId;
    const zone = state.zones[effectiveZoneId] || state.zones.dining;
    const table = zone.tables.find((t) => t.id === effectiveTableId) || zone.tables[0];
    const scheduleInfo = resolveActiveSchedule(state, new Date());
    const activeSchedule = scheduleInfo.activeSchedule;
    const scheduleDisc =
      scheduleInfo.mode !== 'disabled' && (activeSchedule?.discountPercent ?? 0) > 0
        ? activeSchedule?.discountPercent || 0
        : 0;

    const validatedItems: OrderItem[] = [];
    for (const rawItem of items) {
      const qty = Math.min(50, Math.max(1, Math.round(Number(rawItem.qty) || 1)));
      const dish = rawItem.menuItemId
        ? state.menuItems.find((m) => m.id === rawItem.menuItemId)
        : undefined;

      if (rawItem.menuItemId && !dish) {
        res.status(400).json({ error: 'One or more menu items no longer exist.' });
        return;
      }
      if (dish && dish.stockStatus === 'out_of_stock') {
        res.status(409).json({ error: `${dish.name} is currently out of stock.` });
        return;
      }

      let verifiedPrice = Math.max(1, Math.round(Number(rawItem.price) || 1));
      if (dish) {
        // Compute authoritative price from server menu catalog
        let bestPct = dish.promoDiscountPercent ?? 0;
        if (scheduleDisc > bestPct && activeSchedule) {
          const matchesSchedule =
            activeSchedule.id === 'happy_hour'
              ? dish.categoryTags.includes('drinks') || dish.id === 'dish-iced-latte'
              : dish.scheduleId === activeSchedule.id || dish.scheduleId === 'all';
          if (matchesSchedule) bestPct = scheduleDisc;
        }
        for (const p of state.promotions || []) {
          if (!p.active || p.promoType !== 'percent_off' || p.discountValue <= 0) continue;
          const matches =
            p.scope === 'all' ||
            (p.scope === 'zone' && p.zoneId === zone.id) ||
            (p.scope === 'tag' && Boolean(p.tagId) && dish.categoryTags.includes(p.tagId!));
          if (matches && p.discountValue > bestPct) bestPct = p.discountValue;
        }

        let base = dish.price;
        if (rawItem.isCombo && dish.comboOffer) {
          base = dish.comboOffer.bundlePrice;
        } else if (dish.portions && dish.portions.length > 0) {
          const matchedPortion =
            dish.portions.find((po) =>
              typeof rawItem.name === 'string' && rawItem.name.includes(`(${po.name})`)
            ) ||
            dish.portions.find((po) => po.isDefault) ||
            dish.portions[0];
          base =
            bestPct > 0
              ? Math.max(1, Math.round(matchedPortion.price * (1 - bestPct / 100)))
              : matchedPortion.price;
        } else if (bestPct > 0) {
          base = Math.max(1, Math.round(dish.price * (1 - bestPct / 100)));
        }

        let extras = 0;
        const cleanMods = Array.isArray(rawItem.modifiers)
          ? rawItem.modifiers
              .filter((m): m is string => typeof m === 'string')
              .map((m) => m.trim().slice(0, 120))
              .filter(Boolean)
          : [];
        for (const modStr of cleanMods) {
          if (dish.optionGroups && dish.optionGroups.length > 0) {
            let matchedChoicePrice: number | null = null;
            for (const g of dish.optionGroups) {
              for (const c of g.choices) {
                if (modStr.startsWith(`${g.name}: ${c.label}`)) {
                  matchedChoicePrice = Math.max(0, Number(c.extraPrice) || 0);
                  break;
                }
              }
              if (matchedChoicePrice !== null) break;
            }
            if (matchedChoicePrice !== null) {
              extras += matchedChoicePrice;
              continue;
            }
          }
          // Legacy flat modifier match
          if (dish.modifiers.includes(modStr)) {
            const match = modStr.match(/\+[₹$](\d+)/);
            if (match) extras += Number(match[1]);
          }
        }
        verifiedPrice = base + extras;
      }

      validatedItems.push({
        menuItemId: rawItem.menuItemId,
        name: String(rawItem.name || dish?.name || 'Menu Item').trim().slice(0, 140),
        qty,
        price: verifiedPrice,
        modifiers: Array.isArray(rawItem.modifiers)
          ? rawItem.modifiers
              .filter((m): m is string => typeof m === 'string')
              .map((m) => m.trim().slice(0, 120))
              .filter(Boolean)
          : undefined,
        isCombo: Boolean(rawItem.isCombo),
        comboSavingsText:
          typeof rawItem.comboSavingsText === 'string'
            ? rawItem.comboSavingsText.slice(0, 120)
            : undefined,
      });
    }

    const totalAmount = validatedItems.reduce((sum, i) => sum + i.price * i.qty, 0);
    const hasCombo = validatedItems.some((i) => i.isCombo);
    const cleanNote = typeof note === 'string' ? note.trim().slice(0, 240) : undefined;

    const session = getOrCreateTableSession(table.id);
    const nextNum = 1043 + state.orders.length;
    const ticket = {
      id: `ord-${Date.now()}`,
      ticketNumber: `#${nextNum}`,
      zoneId: zone.id,
      tableId: table.id,
      tableCode: table.code,
      sessionId: session.sessionId,
      timestampLabel: formatTimeNow(),
      createdAt: Date.now(),
      stage: 'New' as const,
      kotTarget: zone.kotTarget,
      items: validatedItems,
      note: cleanNote || undefined,
      upsellTag: hasCombo ? `★ Smart Combo Upsell` : undefined,
      totalAmount,
      paymentStatus: 'unpaid' as const,
    };

    state.orders.unshift(ticket);

    // Update dish orderedToday & upsell lift analytics
    for (const oi of validatedItems) {
      if (oi.menuItemId) {
        const dish = state.menuItems.find((m) => m.id === oi.menuItemId);
        if (dish) dish.orderedToday += oi.qty;
      }
      if (oi.isCombo) {
        state.analytics.upsellLiftAmount += zone.id === 'dining' ? 80 * oi.qty : 6 * oi.qty;
      }
    }

    pushWebhookEvent(`${table.code} • Order ${ticket.ticketNumber} → Counter Verification`, {
      event: 'order.pending_verification',
      venue_id: zone.venueSlug.replace('-', '_'),
      zone: zone.id,
      table_id: table.id,
      ticket_number: ticket.ticketNumber,
      kot_route: state.settings.zoneKotRouting ? zone.kotTarget : 'Main Counter',
      items: validatedItems.map((i) => ({ name: i.name, qty: i.qty, price: i.price })),
      total: totalAmount,
      currency: zone.currencySymbol,
      timestamp: new Date().toISOString(),
    });

    broadcastState();
    res.status(201).json(ticket);
  });

  // Advance Ticket Stage (New -> Sent to Kitchen -> Preparing -> Served)
  tenantRouter.post('/orders/:id/advance', (req: Request, res: Response) => {
    const order = state.orders.find((o) => o.id === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const zone = state.zones[order.zoneId] || state.zones.dining;

    if (order.stage === 'New') {
      order.stage = 'Sent to Kitchen';
      order.verifiedAt = Date.now();
      pushWebhookEvent(`${order.tableCode} • Verified ${order.ticketNumber} → ${order.kotTarget}`, {
        event: 'order.sent_to_kitchen',
        venue_id: zone.venueSlug.replace('-', '_'),
        zone: zone.id,
        table_id: order.tableId,
        ticket_number: order.ticketNumber,
        kot_route: state.settings.zoneKotRouting ? order.kotTarget : 'Main Counter',
        items: order.items.map((i) => ({ name: i.name, qty: i.qty, price: i.price })),
        total: order.totalAmount,
        timestamp: new Date().toISOString(),
      });
    } else if (order.stage === 'Sent to Kitchen') {
      order.stage = 'Preparing';
      order.preparingAt = Date.now();
      pushWebhookEvent(`${order.tableCode} • ${order.ticketNumber} Preparing`, {
        event: 'order.preparing',
        venue_id: zone.venueSlug.replace('-', '_'),
        zone: zone.id,
        table_id: order.tableId,
        ticket_number: order.ticketNumber,
        kot_route: order.kotTarget,
        timestamp: new Date().toISOString(),
      });
    } else if (order.stage === 'Preparing') {
      order.stage = 'Served';
      order.servedAt = Date.now();
    }

    broadcastState();
    res.json(order);
  });

  // Request Bill for Table (locked to encrypted QR table when submitted by a diner)
  tenantRouter.post('/bill/request', (req: Request, res: Response) => {
    const qrCtx = (req as Request & { qrContext?: QrContext }).qrContext;
    const { zoneId, tableId, paymentMethod, voucherCode } = req.body as {
      zoneId: ZoneId;
      tableId: string;
      paymentMethod: PaymentMethod;
      voucherCode?: string;
    };

    if (qrCtx && ((zoneId && zoneId !== qrCtx.zoneId) || (tableId && tableId !== qrCtx.tableId))) {
      res.status(403).json({
        error: 'Table mismatch: bill requests are locked to your scanned table QR code.',
        code: 'QR_TABLE_MISMATCH',
      });
      return;
    }

    const effectiveZoneId = qrCtx ? qrCtx.zoneId : zoneId;
    const effectiveTableId = qrCtx ? qrCtx.tableId : tableId;
    const zone = state.zones[effectiveZoneId] || state.zones.dining;
    const table = zone.tables.find((t) => t.id === effectiveTableId) || zone.tables[0];

    let discount = 0;
    let appliedCode: string | undefined;
    if (voucherCode) {
      const voucher = state.vouchers.find(
        (v) => v.code.toUpperCase() === voucherCode.trim().toUpperCase() && v.status === 'active'
      );
      if (voucher) {
        voucher.status = 'redeemed';
        voucher.redeemedTable = table.code;
        voucher.redeemedAt = formatTimeNow();
        discount = voucher.discountAmount;
        appliedCode = voucher.code;
      }
    }

    const tableOrders = state.orders.filter(
      (o) => o.tableId === table.id && o.paymentStatus !== 'paid'
    );
    const subtotal = tableOrders.reduce((s, o) => s + o.totalAmount, 0);
    const finalTotal = Math.max(0, subtotal - discount);

    tableOrders.forEach((o) => {
      o.paymentStatus = 'bill_requested';
      o.paymentMethod = paymentMethod;
      if (appliedCode) {
        o.voucherCode = appliedCode;
        o.discountAmount = discount;
      }
    });

    const billLocLabel = getTableLocationLabel(zone, table);
    const billPing = {
      id: `ping-bill-${Date.now()}`,
      zoneId: zone.id,
      tableId: table.id,
      tableCode: table.code,
      tableLabel: `${table.name} • ${billLocLabel}`,
      actionLabel: `Requesting Bill (${paymentMethod})`,
      detailText: `${zone.currencySymbol}${finalTotal}${appliedCode ? ` (Voucher ${appliedCode})` : ''} • Google Review nudge queued`,
      priority: 'high' as const,
      createdAt: Date.now(),
    };

    state.pings.unshift(billPing);

    pushWebhookEvent(`${table.code} • Bill Requested (${paymentMethod})`, {
      event: 'table.bill_requested',
      venue_id: zone.venueSlug.replace('-', '_'),
      zone: zone.id,
      table_id: table.id,
      payment_method: paymentMethod,
      ...(table.roomNumber && paymentMethod === 'Room Charge'
        ? { room_charge: table.roomNumber }
        : {}),
      ...(appliedCode ? { voucher_redeemed: appliedCode, discount } : {}),
      amount_due: finalTotal,
      timestamp: new Date().toISOString(),
    });

    broadcastState();
    res.json({ ok: true, finalTotal, discount, appliedCode });
  });

  // 2-Second Stock & 86 Toggle
  tenantRouter.post('/menu/:id/stock', (req: Request, res: Response) => {
    const { stockStatus, scarcityLabel } = req.body as {
      stockStatus: StockStatus;
      scarcityLabel?: string;
    };
    const item = state.menuItems.find((m) => m.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Menu item not found' });
      return;
    }

    item.stockStatus = stockStatus;
    if (typeof scarcityLabel === 'string') {
      item.scarcityLabel = scarcityLabel;
    } else if (stockStatus === 'low_stock' && !item.scarcityLabel) {
      item.scarcityLabel = 'Only 3 left';
    }

    pushWebhookEvent(`2-Way Stock Sync • ${item.name} → ${stockStatus}`, {
      event: 'menu.stock_updated',
      item_id: item.id,
      item_name: item.name,
      zone: item.zoneId,
      stock_status: stockStatus,
      two_way_pos_sync: state.settings.twoWay86Sync,
      timestamp: new Date().toISOString(),
    });

    broadcastState();
    res.json(item);
  });

  // Dish Vote / Micro-Review
  tenantRouter.post('/menu/:id/vote', (req: Request, res: Response) => {
    const { rating, author, comment } = req.body as {
      rating?: number;
      author?: string;
      comment?: string;
    };
    const item = state.menuItems.find((m) => m.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Menu item not found' });
      return;
    }

    const r = Math.min(5, Math.max(1, rating ?? 5));
    const totalScore = item.rating * item.votesCount + r;
    item.votesCount += 1;
    item.rating = Number((totalScore / item.votesCount).toFixed(1));

    if (comment && comment.trim()) {
      item.reviews.unshift({
        id: `rev-${Date.now()}`,
        author: author?.trim() || 'Table Guest',
        rating: r,
        comment: comment.trim(),
        createdAt: formatTimeNow(),
      });
    }

    broadcastState();
    res.json(item);
  });

  // Create a New Menu Item (for any zone, with optional schedule, promo discount & combo offer)
  tenantRouter.post('/menu', (req: Request, res: Response) => {
    const body = req.body as {
      zoneId?: ZoneId;
      name?: string;
      description?: string;
      price?: number;
      imageUrl?: string;
      categoryTags?: string[];
      badgeLabel?: string;
      scarcityLabel?: string;
      restockNote?: string;
      stockStatus?: StockStatus;
      isGoldenPick?: boolean;
      scheduleId?: string;
      modifiers?: string[];
      portions?: PortionOption[];
      optionGroups?: CustomizationGroup[];
      promoDiscountPercent?: number;
      promoLabel?: string;
      comboOffer?: ComboOffer | null;
    };

    const cleanName = (body.name || '').trim();
    if (!cleanName) {
      res.status(400).json({ error: 'Dish name is required' });
      return;
    }

    const zoneId =
      body.zoneId && state.zones[body.zoneId]
        ? body.zoneId
        : Object.keys(state.zones)[0] || 'dining';

    const cleanPortions: PortionOption[] = Array.isArray(body.portions)
      ? body.portions
          .filter((p) => p && typeof p.name === 'string' && p.name.trim())
          .map((p, idx) => ({
            id: p.id || `por-${Date.now()}-${idx}`,
            name: p.name.trim(),
            price: Math.max(1, Number(p.price) || 1),
            ...(typeof p.cost === 'number' && p.cost >= 0 ? { cost: p.cost } : {}),
            isDefault: Boolean(p.isDefault),
          }))
      : [];
    if (cleanPortions.length > 0 && !cleanPortions.some((p) => p.isDefault)) {
      cleanPortions[0].isDefault = true;
    }

    const cleanOptionGroups: CustomizationGroup[] = Array.isArray(body.optionGroups)
      ? body.optionGroups
          .filter((g) => g && typeof g.name === 'string' && g.name.trim())
          .map((g, gIdx) => ({
            id: g.id || `optgrp-${Date.now()}-${gIdx}`,
            name: g.name.trim(),
            required: Boolean(g.required),
            multiSelect: Boolean(g.multiSelect),
            choices: Array.isArray(g.choices)
              ? g.choices
                  .filter((c) => c && typeof c.label === 'string' && c.label.trim())
                  .map((c, cIdx) => ({
                    id: c.id || `optc-${Date.now()}-${gIdx}-${cIdx}`,
                    label: c.label.trim(),
                    extraPrice: Math.max(0, Number(c.extraPrice) || 0),
                  }))
              : [],
          }))
          .filter((g) => g.choices.length > 0)
      : [];

    const defaultPortionPrice = cleanPortions.find((p) => p.isDefault)?.price;
    const price = defaultPortionPrice || Math.max(1, Number(body.price) || 100);
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 28) || 'dish';
    let id = `dish-${slug}`;
    while (state.menuItems.some((m) => m.id === id)) {
      id = `dish-${slug}-${Math.floor(100 + Math.random() * 899)}`;
    }

    const promoPct = Math.min(80, Math.max(0, Math.round(Number(body.promoDiscountPercent) || 0)));

    if (body.isGoldenPick) {
      state.menuItems.forEach((m) => {
        if (m.zoneId === zoneId) m.isGoldenPick = false;
      });
    }

    const newItem: MenuItem = {
      id,
      zoneId,
      name: cleanName,
      description: (body.description || '').trim() || 'Freshly prepared to order.',
      price,
      imageUrl:
        sanitizeImageUrl(body.imageUrl) ||
        'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=900&auto=format&fit=crop&q=80',
      categoryTags:
        Array.isArray(body.categoryTags) && body.categoryTags.length > 0
          ? body.categoryTags
          : ['signature'],
      badgeLabel: (body.badgeLabel || '').trim() || 'Chef Special',
      scarcityLabel: (body.scarcityLabel || '').trim() || 'Only 4 left',
      restockNote: (body.restockNote || '').trim() || 'Restocking soon',
      stockStatus: body.stockStatus || 'in_stock',
      isGoldenPick: Boolean(body.isGoldenPick),
      rating: 4.8,
      votesCount: 1,
      orderedToday: 0,
      viewsCount: 1,
      scheduleId: body.scheduleId || 'all',
      modifiers: Array.isArray(body.modifiers)
        ? body.modifiers.map((s) => s.trim()).filter(Boolean)
        : [],
      ...(cleanPortions.length > 0 ? { portions: cleanPortions } : {}),
      ...(cleanOptionGroups.length > 0 ? { optionGroups: cleanOptionGroups } : {}),
      ...(promoPct > 0
        ? {
            promoDiscountPercent: promoPct,
            promoLabel: (body.promoLabel || '').trim() || `${promoPct}% Off`,
          }
        : {}),
      ...(body.comboOffer && body.comboOffer.addonName?.trim()
        ? {
            comboOffer: {
              title: body.comboOffer.title?.trim() || `Pair with ${body.comboOffer.addonName.trim()}`,
              subtitle: body.comboOffer.subtitle?.trim() || 'Combo Deal',
              addonName: body.comboOffer.addonName.trim(),
              addonPrice: Math.max(0, Number(body.comboOffer.addonPrice) || 0),
              bundlePrice: Math.max(1, Number(body.comboOffer.bundlePrice) || price),
              icon: body.comboOffer.icon?.trim() || 'local_cafe',
            },
          }
        : {}),
      reviews: [],
    };

    state.menuItems.unshift(newItem);
    broadcastState();
    res.status(201).json(newItem);
  });

  // Update an Existing Menu Item (details, zone, schedule, promo discount, combo offer)
  tenantRouter.put('/menu/:id', (req: Request, res: Response) => {
    const item = state.menuItems.find((m) => m.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Menu item not found' });
      return;
    }

    const body = req.body as {
      zoneId?: ZoneId;
      name?: string;
      description?: string;
      price?: number;
      imageUrl?: string;
      categoryTags?: string[];
      badgeLabel?: string;
      scarcityLabel?: string;
      restockNote?: string;
      stockStatus?: StockStatus;
      isGoldenPick?: boolean;
      scheduleId?: string;
      modifiers?: string[];
      portions?: PortionOption[];
      optionGroups?: CustomizationGroup[];
      promoDiscountPercent?: number;
      promoLabel?: string;
      comboOffer?: ComboOffer | null;
    };

    if (typeof body.name === 'string' && body.name.trim()) {
      item.name = body.name.trim();
    }
    if (typeof body.description === 'string') {
      item.description = body.description.trim();
    }
    if (typeof body.price === 'number' && body.price > 0) {
      item.price = body.price;
    }
    if (body.zoneId && state.zones[body.zoneId]) {
      item.zoneId = body.zoneId;
    }
    if (typeof body.imageUrl === 'string' && body.imageUrl.trim()) {
      const safeImg = sanitizeImageUrl(body.imageUrl);
      if (safeImg) item.imageUrl = safeImg;
    }
    if (Array.isArray(body.categoryTags)) {
      item.categoryTags = body.categoryTags.length > 0 ? body.categoryTags : ['signature'];
    }
    if (typeof body.badgeLabel === 'string' && body.badgeLabel.trim()) {
      item.badgeLabel = body.badgeLabel.trim();
    }
    if (typeof body.scarcityLabel === 'string') {
      item.scarcityLabel = body.scarcityLabel.trim();
    }
    if (typeof body.restockNote === 'string') {
      item.restockNote = body.restockNote.trim();
    }
    if (body.stockStatus) {
      item.stockStatus = body.stockStatus;
    }
    if (typeof body.isGoldenPick === 'boolean') {
      if (body.isGoldenPick) {
        state.menuItems.forEach((m) => {
          if (m.zoneId === item.zoneId && m.id !== item.id) m.isGoldenPick = false;
        });
      }
      item.isGoldenPick = body.isGoldenPick;
    }
    if (
      typeof body.scheduleId === 'string' &&
      (body.scheduleId === 'all' || state.schedules.some((s) => s.id === body.scheduleId))
    ) {
      item.scheduleId = body.scheduleId;
    }
    if (Array.isArray(body.modifiers)) {
      item.modifiers = body.modifiers.map((s) => s.trim()).filter(Boolean);
    }
    if (Array.isArray(body.portions)) {
      const cleanPortions: PortionOption[] = body.portions
        .filter((p) => p && typeof p.name === 'string' && p.name.trim())
        .map((p, idx) => ({
          id: p.id || `por-${Date.now()}-${idx}`,
          name: p.name.trim(),
          price: Math.max(1, Number(p.price) || 1),
          ...(typeof p.cost === 'number' && p.cost >= 0 ? { cost: p.cost } : {}),
          isDefault: Boolean(p.isDefault),
        }));
      if (cleanPortions.length > 0) {
        if (!cleanPortions.some((p) => p.isDefault)) cleanPortions[0].isDefault = true;
        item.portions = cleanPortions;
        const defPrice = cleanPortions.find((p) => p.isDefault)?.price;
        if (defPrice) item.price = defPrice;
      } else {
        delete item.portions;
      }
    }
    if (Array.isArray(body.optionGroups)) {
      const cleanGroups: CustomizationGroup[] = body.optionGroups
        .filter((g) => g && typeof g.name === 'string' && g.name.trim())
        .map((g, gIdx) => ({
          id: g.id || `optgrp-${Date.now()}-${gIdx}`,
          name: g.name.trim(),
          required: Boolean(g.required),
          multiSelect: Boolean(g.multiSelect),
          choices: Array.isArray(g.choices)
            ? g.choices
                .filter((c) => c && typeof c.label === 'string' && c.label.trim())
                .map((c, cIdx) => ({
                  id: c.id || `optc-${Date.now()}-${gIdx}-${cIdx}`,
                  label: c.label.trim(),
                  extraPrice: Math.max(0, Number(c.extraPrice) || 0),
                }))
            : [],
        }))
        .filter((g) => g.choices.length > 0);
      if (cleanGroups.length > 0) {
        item.optionGroups = cleanGroups;
      } else {
        delete item.optionGroups;
      }
    }
    if (typeof body.promoDiscountPercent === 'number') {
      const pct = Math.min(80, Math.max(0, Math.round(body.promoDiscountPercent)));
      if (pct > 0) {
        item.promoDiscountPercent = pct;
        item.promoLabel = (body.promoLabel || '').trim() || `${pct}% Off`;
      } else {
        delete item.promoDiscountPercent;
        delete item.promoLabel;
      }
    } else if (typeof body.promoLabel === 'string' && item.promoDiscountPercent) {
      item.promoLabel = body.promoLabel.trim() || `${item.promoDiscountPercent}% Off`;
    }
    if (body.comboOffer === null) {
      delete item.comboOffer;
    } else if (body.comboOffer && body.comboOffer.addonName?.trim()) {
      item.comboOffer = {
        title: body.comboOffer.title?.trim() || `Pair with ${body.comboOffer.addonName.trim()}`,
        subtitle: body.comboOffer.subtitle?.trim() || 'Combo Deal',
        addonName: body.comboOffer.addonName.trim(),
        addonPrice: Math.max(0, Number(body.comboOffer.addonPrice) || 0),
        bundlePrice: Math.max(1, Number(body.comboOffer.bundlePrice) || item.price),
        icon: body.comboOffer.icon?.trim() || 'local_cafe',
      };
    }

    broadcastState();
    res.json(item);
  });

  // Delete a Menu Item
  tenantRouter.delete('/menu/:id', (req: Request, res: Response) => {
    const idx = state.menuItems.findIndex((m) => m.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Menu item not found' });
      return;
    }
    state.menuItems.splice(idx, 1);
    broadcastState();
    res.json({ ok: true });
  });

  // Create a New Custom Zone (with starter floor, room, tables & pager preset)
  tenantRouter.post('/zones', (req: Request, res: Response) => {
    const {
      venueName,
      zoneLabel,
      currencySymbol,
      kotTarget,
      supportsRoomCharge,
      menuTemplate,
      tablePrefix,
      tableNamePrefix,
      tableCount,
      presetName,
      pagerButtons,
    } = req.body as {
      venueName: string;
      zoneLabel?: string;
      currencySymbol?: string;
      kotTarget?: 'Kitchen' | 'Bar';
      supportsRoomCharge?: boolean;
      menuTemplate?: 'dining' | 'cabana' | 'all';
      tablePrefix?: string;
      tableNamePrefix?: string;
      tableCount?: number;
      presetName?: string;
      pagerButtons?: PagerButtonConfig[];
    };

    const cleanVenue = (venueName || '').trim();
    if (!cleanVenue) {
      res.status(400).json({ error: 'Zone / Venue name is required' });
      return;
    }
    const activeTenant = currentTenant();
    if (Object.keys(state.zones).length >= activeTenant.profile.maxZones) {
      res.status(403).json({
        error: `Zone limit reached (${activeTenant.profile.maxZones}). Ask your System Admin to upgrade your plan.`,
      });
      return;
    }

    const baseSlug =
      cleanVenue
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'zone';

    let zoneId = baseSlug;
    let suffix = 2;
    while (state.zones[zoneId]) {
      zoneId = `${baseSlug}-${suffix++}`;
    }

    const count = Math.min(30, Math.max(1, Number(tableCount) || 4));
    const codePrefix = (tablePrefix || 'T').trim().toUpperCase().slice(0, 4) || 'T';
    const labelPrefix = (tableNamePrefix || 'Table').trim() || 'Table';
    const idPrefix = labelPrefix.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 't';

    const starterFloor: FloorInfo = {
      id: `fl-${zoneId}-1`,
      name: 'Ground Floor',
      level: 'G',
      description: `${cleanVenue} main level`,
    };
    const starterRoom: RoomInfo = {
      id: `rm-${zoneId}-1`,
      floorId: starterFloor.id,
      name: 'Main Hall',
      description: `${cleanVenue} primary seating`,
    };

    const tables: TableInfo[] = Array.from({ length: count }, (_, idx) => {
      const n = idx + 1;
      return {
        id: `${idPrefix}-${n}`,
        code: `${codePrefix}${n}`,
        name: `${labelPrefix} ${n}`,
        subtitle: starterRoom.name,
        floorId: starterFloor.id,
        roomId: starterRoom.id,
        seats: 4,
        ...(supportsRoomCharge ? { roomNumber: String(300 + n) } : {}),
      };
    });

    const newZone: ZoneConfig = {
      id: zoneId,
      venueName: cleanVenue,
      venueSlug: zoneId,
      zoneLabel:
        zoneLabel?.trim() || `${cleanVenue} (${codePrefix}1–${codePrefix}${count})`,
      currencySymbol: currencySymbol || '₹',
      defaultTableId: tables[0].id,
      floors: [starterFloor],
      rooms: [starterRoom],
      tables,
      pagerButtons:
        Array.isArray(pagerButtons) && pagerButtons.length >= 2
          ? pagerButtons.slice(0, 3)
          : kotTarget === 'Bar'
          ? [
              { id: 'btn-1', label: 'Attendant', icon: 'local_bar', colorTone: 'terracotta' },
              { id: 'btn-2', label: 'Ice / Water', icon: 'ac_unit', colorTone: 'basil' },
            ]
          : [
              { id: 'btn-1', label: 'Waiter', icon: 'room_service', colorTone: 'terracotta' },
              { id: 'btn-2', label: 'Water', icon: 'water_drop', colorTone: 'basil' },
            ],
      presetName: presetName || (kotTarget === 'Bar' ? 'Bar / Lounge' : 'Dining Preset'),
      kotTarget: kotTarget === 'Bar' ? 'Bar' : 'Kitchen',
      openStatus: 'Live Menu',
      subHeaderSuffix: supportsRoomCharge
        ? 'Instant QR Menu • Room Charge Ready'
        : 'All-Day Live QR Menu',
      supportsRoomCharge: Boolean(supportsRoomCharge),
      menuTemplate: menuTemplate || (kotTarget === 'Bar' ? 'cabana' : 'dining'),
    };

    state.zones[zoneId] = newZone;
    broadcastState();
    res.status(201).json(newZone);
  });

  // Edit Existing Zone
  tenantRouter.put('/zones/:id', (req: Request, res: Response) => {
    const zoneId = String(req.params.id);
    const zone = state.zones[zoneId];
    if (!zone) {
      res.status(404).json({ error: 'Zone not found' });
      return;
    }
    const { venueName, zoneLabel, currencySymbol, kotTarget, supportsRoomCharge, menuTemplate } =
      req.body as Partial<ZoneConfig>;

    if (typeof venueName === 'string' && venueName.trim()) {
      zone.venueName = venueName.trim();
    }
    if (typeof zoneLabel === 'string' && zoneLabel.trim()) {
      zone.zoneLabel = zoneLabel.trim();
    }
    if (typeof currencySymbol === 'string' && currencySymbol.trim()) {
      zone.currencySymbol = currencySymbol;
    }
    if (kotTarget === 'Kitchen' || kotTarget === 'Bar') {
      zone.kotTarget = kotTarget;
    }
    if (typeof supportsRoomCharge === 'boolean') {
      zone.supportsRoomCharge = supportsRoomCharge;
    }
    if (menuTemplate === 'dining' || menuTemplate === 'cabana' || menuTemplate === 'all') {
      zone.menuTemplate = menuTemplate;
    }

    broadcastState();
    res.json(zone);
  });

  // Delete Zone (keep at least 1 zone)
  tenantRouter.delete('/zones/:id', (req: Request, res: Response) => {
    const zoneId = String(req.params.id);
    if (!state.zones[zoneId]) {
      res.status(404).json({ error: 'Zone not found' });
      return;
    }
    if (Object.keys(state.zones).length <= 1) {
      res.status(400).json({ error: 'At least one zone must remain active' });
      return;
    }
    delete state.zones[zoneId];
    broadcastState();
    res.json({ ok: true });
  });

  // ---------------- FLOORS UNDER ZONE (Add / Edit / Delete) ----------------
  tenantRouter.post('/zones/:id/floors', (req: Request, res: Response) => {
    const zone = state.zones[String(req.params.id)];
    if (!zone) {
      res.status(404).json({ error: 'Zone not found' });
      return;
    }
    const { name, level, description } = req.body as Partial<FloorInfo>;
    const cleanName = (name || '').trim();
    if (!cleanName) {
      res.status(400).json({ error: 'Floor name is required' });
      return;
    }
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 20) || 'floor';
    let id = `fl-${slug}`;
    while (zone.floors.some((f) => f.id === id)) {
      id = `fl-${slug}-${Math.floor(10 + Math.random() * 89)}`;
    }
    const newFloor: FloorInfo = {
      id,
      name: cleanName,
      level: (level || '').trim() || `F${zone.floors.length + 1}`,
      description: (description || '').trim(),
    };
    zone.floors.push(newFloor);
    broadcastState();
    res.status(201).json(newFloor);
  });

  tenantRouter.put('/zones/:id/floors/:floorId', (req: Request, res: Response) => {
    const zone = state.zones[String(req.params.id)];
    if (!zone) {
      res.status(404).json({ error: 'Zone not found' });
      return;
    }
    const floor = zone.floors.find((f) => f.id === req.params.floorId);
    if (!floor) {
      res.status(404).json({ error: 'Floor not found' });
      return;
    }
    const { name, level, description } = req.body as Partial<FloorInfo>;
    if (typeof name === 'string' && name.trim()) floor.name = name.trim();
    if (typeof level === 'string') floor.level = level.trim();
    if (typeof description === 'string') floor.description = description.trim();
    broadcastState();
    res.json(floor);
  });

  tenantRouter.delete('/zones/:id/floors/:floorId', (req: Request, res: Response) => {
    const zone = state.zones[String(req.params.id)];
    if (!zone) {
      res.status(404).json({ error: 'Zone not found' });
      return;
    }
    const floorId = String(req.params.floorId);
    const idx = zone.floors.findIndex((f) => f.id === floorId);
    if (idx === -1) {
      res.status(404).json({ error: 'Floor not found' });
      return;
    }
    if (zone.floors.length <= 1) {
      res.status(400).json({ error: 'A zone must keep at least one floor' });
      return;
    }
    const remainingTables = zone.tables.filter((t) => t.floorId !== floorId);
    if (remainingTables.length === 0) {
      res.status(400).json({ error: 'Keep at least one table on another floor before deleting this floor' });
      return;
    }
    zone.floors.splice(idx, 1);
    zone.rooms = zone.rooms.filter((r) => r.floorId !== floorId);
    zone.tables = remainingTables;
    if (!zone.tables.some((t) => t.id === zone.defaultTableId) && zone.tables[0]) {
      zone.defaultTableId = zone.tables[0].id;
    }
    broadcastState();
    res.json({ ok: true });
  });

  // ---------------- ROOMS UNDER FLOOR (Add / Edit / Delete) ----------------
  tenantRouter.post('/zones/:id/rooms', (req: Request, res: Response) => {
    const zone = state.zones[String(req.params.id)];
    if (!zone) {
      res.status(404).json({ error: 'Zone not found' });
      return;
    }
    const { floorId, name, description } = req.body as Partial<RoomInfo>;
    const cleanName = (name || '').trim();
    if (!cleanName) {
      res.status(400).json({ error: 'Room name is required' });
      return;
    }
    const targetFloorId =
      floorId && zone.floors.some((f) => f.id === floorId)
        ? floorId
        : zone.floors[0]?.id;
    if (!targetFloorId) {
      res.status(400).json({ error: 'Create a floor first before adding a room' });
      return;
    }
    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 20) || 'room';
    let id = `rm-${slug}`;
    while (zone.rooms.some((r) => r.id === id)) {
      id = `rm-${slug}-${Math.floor(10 + Math.random() * 89)}`;
    }
    const newRoom: RoomInfo = {
      id,
      floorId: targetFloorId,
      name: cleanName,
      description: (description || '').trim(),
    };
    zone.rooms.push(newRoom);
    broadcastState();
    res.status(201).json(newRoom);
  });

  tenantRouter.put('/zones/:id/rooms/:roomId', (req: Request, res: Response) => {
    const zone = state.zones[String(req.params.id)];
    if (!zone) {
      res.status(404).json({ error: 'Zone not found' });
      return;
    }
    const room = zone.rooms.find((r) => r.id === req.params.roomId);
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    const { floorId, name, description } = req.body as Partial<RoomInfo>;
    if (typeof name === 'string' && name.trim()) room.name = name.trim();
    if (typeof description === 'string') room.description = description.trim();
    if (floorId && zone.floors.some((f) => f.id === floorId) && floorId !== room.floorId) {
      room.floorId = floorId;
      // Keep tables in this room synced to the new floorId
      zone.tables.forEach((t) => {
        if (t.roomId === room.id) t.floorId = floorId;
      });
    }
    broadcastState();
    res.json(room);
  });

  tenantRouter.delete('/zones/:id/rooms/:roomId', (req: Request, res: Response) => {
    const zone = state.zones[String(req.params.id)];
    if (!zone) {
      res.status(404).json({ error: 'Zone not found' });
      return;
    }
    const roomId = String(req.params.roomId);
    const idx = zone.rooms.findIndex((r) => r.id === roomId);
    if (idx === -1) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    const remainingTables = zone.tables.filter((t) => t.roomId !== roomId);
    if (remainingTables.length === 0) {
      res.status(400).json({ error: 'Keep at least one table in another room before deleting this room' });
      return;
    }
    zone.rooms.splice(idx, 1);
    zone.tables = remainingTables;
    if (!zone.tables.some((t) => t.id === zone.defaultTableId) && zone.tables[0]) {
      zone.defaultTableId = zone.tables[0].id;
    }
    broadcastState();
    res.json({ ok: true });
  });

  // ---------------- TABLES UNDER ROOM (Add / Edit / Delete) ----------------
  tenantRouter.post('/zones/:id/tables', (req: Request, res: Response) => {
    const zoneId = String(req.params.id);
    const zone = state.zones[zoneId];
    if (!zone) {
      res.status(404).json({ error: 'Zone not found' });
      return;
    }

    const {
      mode,
      code,
      name,
      subtitle,
      roomNumber,
      seats,
      floorId,
      roomId,
      prefix,
      namePrefix,
      count,
    } = req.body as {
      mode?: 'single' | 'batch';
      code?: string;
      name?: string;
      subtitle?: string;
      roomNumber?: string;
      seats?: number;
      floorId?: string;
      roomId?: string;
      prefix?: string;
      namePrefix?: string;
      count?: number;
    };

    const resolvedRoom =
      (roomId && zone.rooms.find((r) => r.id === roomId)) ||
      (floorId && zone.rooms.find((r) => r.floorId === floorId)) ||
      zone.rooms[0];
    const resolvedFloorId = resolvedRoom?.floorId || floorId || zone.floors[0]?.id;
    const resolvedRoomId = resolvedRoom?.id;
    const defaultSubtitle = resolvedRoom?.name || zone.venueName;

    const activeTenantForTables = currentTenant();
    const currentTotalTables = Object.values(state.zones).reduce(
      (sum, z) => sum + (z.tables?.length || 0),
      0
    );

    if (mode === 'batch') {
      const batchCount = Math.min(25, Math.max(1, Number(count) || 4));
      if (currentTotalTables + batchCount > activeTenantForTables.profile.maxTables) {
        res.status(403).json({
          error: `Table limit (${activeTenantForTables.profile.maxTables}) would be exceeded. Ask your System Admin to upgrade your plan.`,
        });
        return;
      }
      const codePfx = (prefix || 'T').trim().toUpperCase().slice(0, 4) || 'T';
      const labelPfx = (namePrefix || 'Table').trim() || 'Table';
      const idPfx = labelPfx.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 't';

      let startNum = 1;
      for (const tb of zone.tables) {
        const m = tb.code.match(/(\d+)$/);
        if (m) startNum = Math.max(startNum, Number(m[1]) + 1);
      }

      const added: TableInfo[] = [];
      for (let i = 0; i < batchCount; i++) {
        const n = startNum + i;
        let id = `${idPfx}-${n}`;
        while (zone.tables.some((t) => t.id === id)) {
          id = `${idPfx}-${n}-${Math.random().toString(36).slice(2, 4)}`;
        }
        const tb: TableInfo = {
          id,
          code: `${codePfx}${n}`,
          name: `${labelPfx} ${n}`,
          subtitle: subtitle?.trim() || defaultSubtitle,
          floorId: resolvedFloorId,
          roomId: resolvedRoomId,
          seats: Math.max(1, Number(seats) || 4),
          ...(zone.supportsRoomCharge ? { roomNumber: String(400 + n) } : {}),
        };
        zone.tables.push(tb);
        added.push(tb);
      }

      broadcastState();
      res.status(201).json({ added, tables: zone.tables });
      return;
    }

    if (currentTotalTables + 1 > activeTenantForTables.profile.maxTables) {
      res.status(403).json({
        error: `Table limit (${activeTenantForTables.profile.maxTables}) reached. Ask your System Admin to upgrade your plan.`,
      });
      return;
    }
    const cleanName = (name || '').trim();
    const cleanCode = (code || '').trim().toUpperCase();
    if (!cleanName && !cleanCode) {
      res.status(400).json({ error: 'Table code or name is required' });
      return;
    }

    const finalCode = cleanCode || cleanName.slice(0, 4).toUpperCase();
    const finalName = cleanName || `Table ${finalCode}`;
    let id =
      (finalCode || finalName)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || `t-${Date.now()}`;

    while (zone.tables.some((t) => t.id === id)) {
      id = `${id}-${Math.floor(10 + Math.random() * 89)}`;
    }

    const newTable: TableInfo = {
      id,
      code: finalCode,
      name: finalName,
      subtitle: subtitle?.trim() || defaultSubtitle,
      floorId: resolvedFloorId,
      roomId: resolvedRoomId,
      seats: Math.max(1, Number(seats) || 4),
      ...(roomNumber?.trim() ? { roomNumber: roomNumber.trim() } : {}),
    };

    zone.tables.push(newTable);
    broadcastState();
    res.status(201).json(newTable);
  });

  // Edit Existing Table (code, name, seats, subtitle, roomNumber, or move to another room/floor)
  tenantRouter.put('/zones/:id/tables/:tableId', (req: Request, res: Response) => {
    const zone = state.zones[String(req.params.id)];
    if (!zone) {
      res.status(404).json({ error: 'Zone not found' });
      return;
    }
    const table = zone.tables.find((t) => t.id === req.params.tableId);
    if (!table) {
      res.status(404).json({ error: 'Table not found' });
      return;
    }
    const { code, name, subtitle, seats, roomNumber, floorId, roomId } = req.body as Partial<TableInfo>;
    if (typeof code === 'string' && code.trim()) table.code = code.trim().toUpperCase();
    if (typeof name === 'string' && name.trim()) table.name = name.trim();
    if (typeof subtitle === 'string') table.subtitle = subtitle.trim();
    if (typeof seats === 'number' && seats >= 1) table.seats = Math.round(seats);
    if (typeof roomNumber === 'string') {
      if (roomNumber.trim()) table.roomNumber = roomNumber.trim();
      else delete table.roomNumber;
    }
    if (roomId && zone.rooms.some((r) => r.id === roomId)) {
      const targetRoom = zone.rooms.find((r) => r.id === roomId)!;
      table.roomId = targetRoom.id;
      table.floorId = targetRoom.floorId;
    } else if (floorId && zone.floors.some((f) => f.id === floorId)) {
      table.floorId = floorId;
    }

    broadcastState();
    res.json(table);
  });

  // Remove a Table / Cabana from a Zone
  tenantRouter.delete('/zones/:id/tables/:tableId', (req: Request, res: Response) => {
    const zoneId = String(req.params.id);
    const tableId = String(req.params.tableId);
    const zone = state.zones[zoneId];
    if (!zone) {
      res.status(404).json({ error: 'Zone not found' });
      return;
    }
    if (zone.tables.length <= 1) {
      res.status(400).json({ error: 'A zone must keep at least one table' });
      return;
    }
    const idx = zone.tables.findIndex((t) => t.id === tableId);
    if (idx === -1) {
      res.status(404).json({ error: 'Table not found' });
      return;
    }
    zone.tables.splice(idx, 1);
    if (zone.defaultTableId === tableId) {
      zone.defaultTableId = zone.tables[0].id;
    }
    broadcastState();
    res.json({ ok: true, tables: zone.tables });
  });

  // Update Zone Quick Service Pager Buttons
  tenantRouter.post('/zones/:id/buttons', (req: Request, res: Response) => {
    const zoneId = String(req.params.id) as ZoneId;
    const zone = state.zones[zoneId];
    if (!zone) {
      res.status(404).json({ error: 'Zone not found' });
      return;
    }
    const { pagerButtons, presetName } = req.body as {
      pagerButtons: PagerButtonConfig[];
      presetName?: string;
    };
    if (Array.isArray(pagerButtons) && pagerButtons.length >= 2) {
      zone.pagerButtons = pagerButtons.slice(0, 3);
    }
    if (presetName) {
      zone.presetName = presetName;
    }

    broadcastState();
    res.json(zone);
  });

  // Update Settings (allowlisted keys + HTTPS/public webhookUrl validation)
  tenantRouter.post('/settings', (req: Request, res: Response) => {
    const body = (req.body || {}) as Partial<AppSettings>;
    const patch: Partial<AppSettings> = {};
    if (body.dinerMode === 'self_order' || body.dinerMode === 'browse_pager') {
      patch.dinerMode = body.dinerMode;
    }
    if (body.posMode === 'bundled' || body.posMode === 'standalone') {
      patch.posMode = body.posMode;
    }
    if (
      body.timeMenuMode === 'auto' ||
      body.timeMenuMode === 'manual' ||
      body.timeMenuMode === 'disabled'
    ) {
      patch.timeMenuMode = body.timeMenuMode;
    }
    if (typeof body.webhookUrl === 'string') {
      const checked = validateWebhookUrl(body.webhookUrl);
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }
      patch.webhookUrl = checked.url ?? '';
    }
    if (typeof body.twoWay86Sync === 'boolean') patch.twoWay86Sync = body.twoWay86Sync;
    if (typeof body.zoneKotRouting === 'boolean') patch.zoneKotRouting = body.zoneKotRouting;
    if (typeof body.autoTranslate === 'boolean') patch.autoTranslate = body.autoTranslate;
    if (typeof body.googleReviewNudge === 'boolean') {
      patch.googleReviewNudge = body.googleReviewNudge;
    }
    state.settings = { ...state.settings, ...patch };
    broadcastState();
    res.json(state.settings);
  });

  // Update Top Announcement Banner
  tenantRouter.post('/announcements', (req: Request, res: Response) => {
    const { text, active } = req.body as { text?: string; active?: boolean };
    if (typeof text === 'string') state.announcement.text = text;
    if (typeof active === 'boolean') state.announcement.active = active;
    state.announcement.updatedAt = formatTimeNow();
    broadcastState();
    res.json(state.announcement);
  });

  // Assign Dish to Time-of-Day Menu Schedule
  tenantRouter.post('/menu/:id/schedule', (req: Request, res: Response) => {
    const { scheduleId } = req.body as { scheduleId: string };
    const item = state.menuItems.find((m) => m.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Menu item not found' });
      return;
    }
    if (scheduleId === 'all' || state.schedules.some((s) => s.id === scheduleId)) {
      item.scheduleId = scheduleId;
    }
    broadcastState();
    res.json(item);
  });

  // Create a Custom Menu Tag
  tenantRouter.post('/tags', (req: Request, res: Response) => {
    const { label, icon, colorTone } = req.body as {
      label?: string;
      icon?: string;
      colorTone?: MenuTag['colorTone'];
    };
    const cleanLabel = (label || '').trim();
    if (!cleanLabel) {
      res.status(400).json({ error: 'Tag label is required' });
      return;
    }
    const baseId =
      cleanLabel
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 24) || 'tag';
    if (state.tags.some((t) => t.id === baseId || t.label.toLowerCase() === cleanLabel.toLowerCase())) {
      res.status(409).json({ error: 'A tag with this name already exists' });
      return;
    }
    const newTag: MenuTag = {
      id: baseId,
      label: cleanLabel,
      icon: (icon || '').trim() || 'sell',
      colorTone: colorTone || 'terracotta',
    };
    state.tags.push(newTag);
    broadcastState();
    res.status(201).json(newTag);
  });

  // Delete a Custom Menu Tag
  tenantRouter.delete('/tags/:id', (req: Request, res: Response) => {
    const tagId = String(req.params.id);
    const idx = state.tags.findIndex((t) => t.id === tagId);
    if (idx === -1) {
      res.status(404).json({ error: 'Tag not found' });
      return;
    }
    if (state.tags.length <= 1) {
      res.status(400).json({ error: 'At least one tag must remain' });
      return;
    }
    state.tags.splice(idx, 1);
    state.menuItems.forEach((m) => {
      m.categoryTags = m.categoryTags.filter((t) => t !== tagId);
    });
    broadcastState();
    res.json({ ok: true });
  });

  // Create a Custom Time-of-Day Menu Schedule
  tenantRouter.post('/schedules', (req: Request, res: Response) => {
    const {
      name,
      description,
      startMinutes,
      endMinutes,
      keepUntilSoldOut,
      discountPercent,
    } = req.body as {
      name?: string;
      description?: string;
      startMinutes?: number;
      endMinutes?: number;
      keepUntilSoldOut?: boolean;
      discountPercent?: number;
    };

    const cleanName = (name || '').trim();
    if (!cleanName) {
      res.status(400).json({ error: 'Schedule name is required' });
      return;
    }

    const baseId =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 24) || 'schedule';
    let id = baseId;
    let suffix = 2;
    while (id === 'all' || state.schedules.some((s) => s.id === id)) {
      id = `${baseId}_${suffix++}`;
    }

    const startM =
      typeof startMinutes === 'number' && startMinutes >= 0 && startMinutes < 1440
        ? startMinutes
        : 600;
    const endM =
      typeof endMinutes === 'number' && endMinutes >= 0 && endMinutes <= 1440
        ? endMinutes
        : 840;
    const disc = Math.min(80, Math.max(0, Math.round(Number(discountPercent) || 0)));

    const newSched: MenuSchedule = {
      id,
      name: cleanName,
      timeWindow: formatTimeWindow(startM, endM),
      startHour: Math.floor(startM / 60),
      endHour: Math.floor(endM / 60),
      startMinutes: startM,
      endMinutes: endM,
      enabled: true,
      keepUntilSoldOut: Boolean(keepUntilSoldOut),
      extendedUntilMinutes: null,
      description: (description || '').trim() || `Scheduled menu (${formatTimeWindow(startM, endM)})`,
      isActive: false,
      ...(disc > 0 ? { discountPercent: disc } : {}),
    };

    state.schedules.push(newSched);
    broadcastState();
    res.status(201).json(newSched);
  });

  // Delete a Time-of-Day Menu Schedule
  tenantRouter.delete('/schedules/:id', (req: Request, res: Response) => {
    const targetId = String(req.params.id);
    const idx = state.schedules.findIndex((s) => s.id === targetId);
    if (idx === -1) {
      res.status(404).json({ error: 'Schedule not found' });
      return;
    }
    if (state.schedules.length <= 1) {
      res.status(400).json({ error: 'At least one schedule must remain' });
      return;
    }
    state.schedules.splice(idx, 1);
    state.menuItems.forEach((m) => {
      if (m.scheduleId === targetId) m.scheduleId = 'all';
    });
    broadcastState();
    res.json({ ok: true });
  });

  // Activate Time-Based Menu Schedule (Manual Override)
  tenantRouter.post('/schedules/:id/activate', (req: Request, res: Response) => {
    const targetId = String(req.params.id);
    const found = state.schedules.find((s) => s.id === targetId);
    if (!found) {
      res.status(404).json({ error: 'Schedule not found' });
      return;
    }
    found.enabled = true;
    state.settings.timeMenuMode = 'manual';
    state.schedules.forEach((s) => {
      s.isActive = s.id === targetId;
    });
    if (state.zones.dining) {
      state.zones.dining.subHeaderSuffix = `${found.name} (${found.timeWindow})`;
    }
    broadcastState();
    res.json(state.schedules);
  });

  // Update Schedule Times (30-min precision), Keep Until Sold Out, Today Extension, Enable/Disable, Discount
  tenantRouter.post('/schedules/:id/update', (req: Request, res: Response) => {
    const targetId = String(req.params.id);
    const found = state.schedules.find((s) => s.id === targetId);
    if (!found) {
      res.status(404).json({ error: 'Schedule not found' });
      return;
    }
    const {
      name,
      startMinutes,
      endMinutes,
      startHour,
      endHour,
      enabled,
      keepUntilSoldOut,
      extendedUntilMinutes,
      description,
      discountPercent,
    } = req.body as Partial<MenuSchedule>;

    if (typeof name === 'string' && name.trim()) {
      found.name = name.trim();
    }

    if (typeof startMinutes === 'number' && startMinutes >= 0 && startMinutes < 1440) {
      found.startMinutes = startMinutes;
      found.startHour = Math.floor(startMinutes / 60);
    } else if (typeof startHour === 'number' && startHour >= 0 && startHour <= 23) {
      found.startHour = startHour;
      found.startMinutes = startHour * 60;
    }

    if (typeof endMinutes === 'number' && endMinutes >= 0 && endMinutes <= 1440) {
      found.endMinutes = endMinutes;
      found.endHour = Math.floor(endMinutes / 60);
      if (
        typeof found.extendedUntilMinutes === 'number' &&
        found.extendedUntilMinutes <= found.endMinutes
      ) {
        found.extendedUntilMinutes = null;
      }
    } else if (typeof endHour === 'number' && endHour >= 0 && endHour <= 23) {
      found.endHour = endHour;
      found.endMinutes = endHour * 60;
    }

    if (typeof enabled === 'boolean') {
      found.enabled = enabled;
      if (!enabled && found.isActive) {
        found.isActive = false;
      }
    }

    if (typeof keepUntilSoldOut === 'boolean') {
      found.keepUntilSoldOut = keepUntilSoldOut;
    }

    if (extendedUntilMinutes === null) {
      found.extendedUntilMinutes = null;
    } else if (
      typeof extendedUntilMinutes === 'number' &&
      extendedUntilMinutes >= 0 &&
      extendedUntilMinutes <= 1440
    ) {
      found.extendedUntilMinutes = extendedUntilMinutes;
    }

    if (typeof description === 'string') {
      found.description = description;
    }

    if (typeof discountPercent === 'number') {
      const disc = Math.min(80, Math.max(0, Math.round(discountPercent)));
      if (disc > 0) found.discountPercent = disc;
      else delete found.discountPercent;
    }

    found.timeWindow = formatTimeWindow(found.startMinutes, found.endMinutes);
    broadcastState();
    res.json(found);
  });

  // Create a Storewide / Zone / Tag Promotion
  tenantRouter.post('/promotions', (req: Request, res: Response) => {
    const body = req.body as Partial<Promotion>;
    const cleanTitle = (body.title || '').trim();
    if (!cleanTitle) {
      res.status(400).json({ error: 'Promotion title is required' });
      return;
    }
    const promoType: Promotion['promoType'] =
      body.promoType === 'flat_off' || body.promoType === 'special_deal'
        ? body.promoType
        : 'percent_off';
    const discountValue =
      promoType === 'percent_off'
        ? Math.min(80, Math.max(1, Math.round(Number(body.discountValue) || 10)))
        : promoType === 'flat_off'
        ? Math.max(1, Math.round(Number(body.discountValue) || 50))
        : 0;
    const scope: Promotion['scope'] =
      body.scope === 'zone' || body.scope === 'tag' ? body.scope : 'all';

    const newPromo: Promotion = {
      id: `promo-${Date.now()}`,
      title: cleanTitle,
      subtitle: (body.subtitle || '').trim() || 'Limited-time venue offer',
      badgeText:
        (body.badgeText || '').trim() ||
        (promoType === 'percent_off'
          ? `${discountValue}% Off`
          : promoType === 'flat_off'
          ? `Flat ${discountValue} Off`
          : 'Special Offer'),
      promoType,
      discountValue,
      scope,
      ...(scope === 'zone' && body.zoneId ? { zoneId: body.zoneId } : {}),
      ...(scope === 'tag' && body.tagId ? { tagId: body.tagId } : {}),
      ...(body.minOrderAmount && Number(body.minOrderAmount) > 0
        ? { minOrderAmount: Math.round(Number(body.minOrderAmount)) }
        : {}),
      active: body.active !== false,
      createdAt: formatTimeNow(),
    };

    state.promotions.unshift(newPromo);
    broadcastState();
    res.status(201).json(newPromo);
  });

  // Update / Toggle a Promotion
  tenantRouter.put('/promotions/:id', (req: Request, res: Response) => {
    const promo = state.promotions.find((p) => p.id === req.params.id);
    if (!promo) {
      res.status(404).json({ error: 'Promotion not found' });
      return;
    }
    const body = req.body as Partial<Promotion>;
    if (typeof body.title === 'string' && body.title.trim()) promo.title = body.title.trim();
    if (typeof body.subtitle === 'string') promo.subtitle = body.subtitle.trim();
    if (typeof body.badgeText === 'string' && body.badgeText.trim()) {
      promo.badgeText = body.badgeText.trim();
    }
    if (typeof body.active === 'boolean') promo.active = body.active;
    if (typeof body.discountValue === 'number') {
      promo.discountValue = Math.max(0, Math.round(body.discountValue));
    }
    if (typeof body.minOrderAmount === 'number') {
      if (body.minOrderAmount > 0) promo.minOrderAmount = Math.round(body.minOrderAmount);
      else delete promo.minOrderAmount;
    }
    broadcastState();
    res.json(promo);
  });

  // Delete a Promotion
  tenantRouter.delete('/promotions/:id', (req: Request, res: Response) => {
    const idx = state.promotions.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Promotion not found' });
      return;
    }
    state.promotions.splice(idx, 1);
    broadcastState();
    res.json({ ok: true });
  });

  // Create Prepaid Voucher
  tenantRouter.post('/vouchers', (req: Request, res: Response) => {
    const { code, title, discountAmount, currencySymbol, buyerName } = req.body as {
      code: string;
      title: string;
      discountAmount: number;
      currencySymbol: string;
      buyerName: string;
    };
    if (!code || !discountAmount) {
      res.status(400).json({ error: 'Voucher code and amount required' });
      return;
    }
    const parsedAmount = Math.round(Number(discountAmount));
    if (!Number.isFinite(parsedAmount) || parsedAmount < 1 || parsedAmount > 50000) {
      res.status(400).json({ error: 'Voucher amount must be between 1 and 50,000.' });
      return;
    }
    const cleanCode = String(code).trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
    if (!cleanCode) {
      res.status(400).json({ error: 'Valid voucher code required.' });
      return;
    }
    const existing = state.vouchers.find((v) => v.code === cleanCode);
    if (existing) {
      res.status(409).json({ error: 'Voucher code already exists' });
      return;
    }
    const voucher = {
      code: cleanCode,
      title: String(title || 'Prepaid Dining Voucher').trim().slice(0, 80),
      discountAmount: parsedAmount,
      currencySymbol: String(currencySymbol || '₹').slice(0, 4),
      status: 'active' as const,
      buyerName: String(buyerName || 'Online Guest').trim().slice(0, 60),
    };
    state.vouchers.unshift(voucher);
    broadcastState();
    res.status(201).json(voucher);
  });

  // Redeem Voucher at Counter
  tenantRouter.post('/vouchers/:code/redeem', (req: Request, res: Response) => {
    const code = String(req.params.code).toUpperCase();
    const voucher = state.vouchers.find((v) => v.code === code);
    if (!voucher) {
      res.status(404).json({ error: 'Voucher not found' });
      return;
    }
    if (voucher.status === 'redeemed') {
      res.status(400).json({ error: 'Voucher already redeemed' });
      return;
    }
    voucher.status = 'redeemed';
    voucher.redeemedTable = req.body?.tableCode || 'Counter';
    voucher.redeemedAt = formatTimeNow();
    pushWebhookEvent(`Voucher ${voucher.code} Redeemed`, {
      event: 'voucher.redeemed',
      code: voucher.code,
      amount: voucher.discountAmount,
      currency: voucher.currencySymbol,
      table: voucher.redeemedTable,
      timestamp: new Date().toISOString(),
    });
    broadcastState();
    res.json(voucher);
  });

  // POS Webhook Test & Inbound 86 Simulation
  tenantRouter.post('/webhooks/test', (_req: Request, res: Response) => {
    const payload = {
      event: 'table.service_ping.test',
      venue_id: 'cafe_nook',
      zone: 'cafe_dining',
      table_id: 't4',
      action_label: 'Test POS Handshake',
      webhook_target: state.settings.webhookUrl,
      timestamp: new Date().toISOString(),
    };
    pushWebhookEvent('200 OK • Test Table 4 ping delivered to POS', payload, 'outbound');
    broadcastState();
    res.json({ ok: true, statusCode: 200, payload });
  });

  tenantRouter.post('/webhooks/inbound-86', (req: Request, res: Response) => {
    const { menuItemId } = req.body as { menuItemId?: string };
    const target =
      state.menuItems.find((m) => m.id === menuItemId) ||
      state.menuItems.find((m) => m.stockStatus !== 'out_of_stock') ||
      state.menuItems[0];

    const nextStatus: StockStatus =
      target.stockStatus === 'out_of_stock' ? 'in_stock' : 'out_of_stock';
    target.stockStatus = nextStatus;

    const payload = {
      event: 'pos.inventory_sync',
      source: 'external_pos_webhook',
      item_id: target.id,
      item_name: target.name,
      stock_status: nextStatus,
      timestamp: new Date().toISOString(),
    };
    pushWebhookEvent(`Inbound POS Sync • ${target.name} → ${nextStatus}`, payload, 'inbound');
    broadcastState();
    res.json({ ok: true, item: target, payload });
  });

  // Mount tenantRouter with strict AsyncLocalStorage isolation + active/expiry enforcement
  app.use('/api/t/:slug', (req: Request, res: Response, next: NextFunction) => {
    const slug = sanitizeSlug(String(req.params.slug || ''));
    const tenant = tenants.get(slug);
    if (!tenant) {
      res.status(404).json({ error: `Restaurant "${req.params.slug}" not found.` });
      return;
    }
    if (!enforceTenantActive(tenant, res)) return;
    tenantStorage.run(tenant, () => tenantRouter(req, res, next));
  });

  // Backward-compatible default tenant mount (/api/* -> default restaurant)
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const tenant = tenants.get(DEFAULT_TENANT_SLUG) || Array.from(tenants.values())[0];
    if (!tenant) {
      res.status(404).json({ error: 'No restaurant configured.' });
      return;
    }
    if (!enforceTenantActive(tenant, res)) return;
    tenantStorage.run(tenant, () => tenantRouter(req, res, next));
  });

  // Vite middleware in dev, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DineLink server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
