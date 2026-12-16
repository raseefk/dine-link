import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createInitialState } from '../data/seed';
import { detectBrowserLanguage } from '../data/translations';
import {
  AppSettings,
  AppState,
  ComboOffer,
  CustomizationGroup,
  FloorInfo,
  LanguageCode,
  MenuItem,
  MenuSchedule,
  MenuTag,
  OrderItem,
  OrderTicket,
  PagerButtonConfig,
  PaymentMethod,
  PortionOption,
  Promotion,
  QrErrorInfo,
  QrResolveResult,
  RoomInfo,
  ServicePing,
  StaffUserSummary,
  StockStatus,
  TableInfo,
  TenantBlockedInfo,
  TenantSummary,
  Voucher,
  ZoneConfig,
  ZoneId,
} from '../types';

export interface MenuItemPayload {
  zoneId: ZoneId;
  name: string;
  description?: string;
  price: number;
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
}

export type ActiveTab =
  | 'diner'
  | 'bill'
  | 'counter'
  | 'owner'
  | 'zones'
  | 'pos';

export const STAFF_TABS: ActiveTab[] = ['counter', 'owner', 'zones', 'pos'];
export const CUSTOMER_TABS: ActiveTab[] = ['diner', 'bill'];

export function isStaffTab(tab: ActiveTab): boolean {
  return STAFF_TABS.includes(tab);
}

export interface StaffAuthStatus {
  tenantSlug?: string;
  tenantName?: string;
  configured: boolean;
  source: 'env' | 'claimed' | 'unconfigured';
  authenticated: boolean;
  loaded: boolean;
}

interface CartEntry {
  key: string;
  menuItemId?: string;
  name: string;
  qty: number;
  price: number;
  modifiers?: string[];
  isCombo?: boolean;
  comboSavingsText?: string;
}

interface DineLinkContextValue {
  state: AppState;
  loading: boolean;
  tenantSlug: string;
  tenantNotFound: boolean;
  tenantBlocked: TenantBlockedInfo | null;
  qrToken: string | null;
  qrError: QrErrorInfo | null;
  resolvingQr: boolean;
  isSystemAdminView: boolean;
  openSystemAdmin: () => void;
  exitSystemAdmin: () => void;
  goToRestaurantLogin: () => void;
  impersonateTenantSession: (slug: string, token: string, user?: StaffUserSummary | null) => void;
  openEncryptedQr: (token: string) => Promise<void>;
  mintQrToken: (
    zoneId: ZoneId,
    tableId: string
  ) => Promise<{ ok: boolean; token?: string; path?: string; error?: string }>;
  mintQrBatch: (
    zoneId: ZoneId,
    tableIds?: string[]
  ) => Promise<{ ok: boolean; tokens?: Record<string, { token: string; path: string }>; error?: string }>;
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  activeZone: ZoneId;
  setActiveZone: (zone: ZoneId) => void;
  activeTableId: string;
  setActiveTableId: (tableId: string) => void;
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  // Staff Auth (Bearer token stored strictly in JS memory, mapped to user's assigned tenant)
  isStaffAuthenticated: boolean;
  staffUser: StaffUserSummary | null;
  staffAuthStatus: StaffAuthStatus;
  needsFirstOwnerSetup: boolean;
  defaultOwnerUsername: string;
  staffLoginOpen: boolean;
  setStaffLoginOpen: (open: boolean) => void;
  requestStaffAccess: (targetTab?: ActiveTab) => void;
  setupStaffOwner: (
    username: string,
    name: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
  loginStaff: (
    username: string,
    password: string
  ) => Promise<{ ok: boolean; tenant?: TenantSummary; user?: StaffUserSummary; error?: string }>;
  logoutStaff: () => Promise<void>;
  refreshState: () => Promise<void>;
  // Cart
  cartByTable: Record<string, CartEntry[]>;
  addToCart: (tableId: string, item: Omit<CartEntry, 'key' | 'qty'>) => void;
  updateCartQty: (tableId: string, key: string, delta: number) => void;
  clearCart: (tableId: string) => void;
  chimeMuted: boolean;
  setChimeMuted: (muted: boolean) => void;
  playChime: () => void;
  // Actions
  sendPing: (
    zoneId: ZoneId,
    tableId: string,
    actionLabel: string,
    detailText?: string,
    priority?: 'high' | 'normal'
  ) => Promise<void>;
  resolvePing: (pingId: string) => Promise<void>;
  submitOrder: (
    zoneId: ZoneId,
    tableId: string,
    note?: string
  ) => Promise<{ ok: boolean; order?: OrderTicket; error?: string }>;
  advanceOrder: (orderId: string) => Promise<void>;
  settleTable: (
    tableId: string,
    paymentMethod?: PaymentMethod
  ) => Promise<{ ok: boolean; settledOrders: number; settledTotal: number }>;
  requestBill: (
    zoneId: ZoneId,
    tableId: string,
    paymentMethod: PaymentMethod,
    voucherCode?: string
  ) => Promise<{ finalTotal: number; discount: number; appliedCode?: string }>;
  setItemStock: (
    menuItemId: string,
    stockStatus: StockStatus,
    scarcityLabel?: string
  ) => Promise<void>;
  createMenuItem: (
    payload: MenuItemPayload
  ) => Promise<{ ok: boolean; item?: MenuItem; error?: string }>;
  updateMenuItem: (
    menuItemId: string,
    payload: Partial<MenuItemPayload>
  ) => Promise<{ ok: boolean; item?: MenuItem; error?: string }>;
  deleteMenuItem: (menuItemId: string) => Promise<{ ok: boolean; error?: string }>;
  voteDish: (
    menuItemId: string,
    rating: number,
    author?: string,
    comment?: string
  ) => Promise<void>;
  saveZoneButtons: (
    zoneId: ZoneId,
    pagerButtons: PagerButtonConfig[],
    presetName?: string
  ) => Promise<void>;
  createZone: (payload: {
    venueName: string;
    zoneLabel?: string;
    currencySymbol?: string;
    kotTarget?: 'Kitchen' | 'Bar';
    supportsRoomCharge?: boolean;
    menuTemplate?: 'dining' | 'cabana' | 'all';
    tablePrefix?: string;
    tableNamePrefix?: string;
    tableCount?: number;
  }) => Promise<{ ok: boolean; zone?: ZoneConfig; error?: string }>;
  updateZone: (
    zoneId: ZoneId,
    patch: Partial<
      Pick<
        ZoneConfig,
        'venueName' | 'zoneLabel' | 'currencySymbol' | 'kotTarget' | 'supportsRoomCharge' | 'menuTemplate'
      >
    >
  ) => Promise<{ ok: boolean; zone?: ZoneConfig; error?: string }>;
  deleteZone: (zoneId: ZoneId) => Promise<{ ok: boolean; error?: string }>;
  createFloor: (
    zoneId: ZoneId,
    payload: { name: string; level?: string; description?: string }
  ) => Promise<{ ok: boolean; floor?: FloorInfo; error?: string }>;
  updateFloor: (
    zoneId: ZoneId,
    floorId: string,
    patch: Partial<Pick<FloorInfo, 'name' | 'level' | 'description'>>
  ) => Promise<{ ok: boolean; floor?: FloorInfo; error?: string }>;
  deleteFloor: (
    zoneId: ZoneId,
    floorId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  createRoom: (
    zoneId: ZoneId,
    payload: { floorId: string; name: string; description?: string }
  ) => Promise<{ ok: boolean; room?: RoomInfo; error?: string }>;
  updateRoom: (
    zoneId: ZoneId,
    roomId: string,
    patch: Partial<Pick<RoomInfo, 'floorId' | 'name' | 'description'>>
  ) => Promise<{ ok: boolean; room?: RoomInfo; error?: string }>;
  deleteRoom: (
    zoneId: ZoneId,
    roomId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  addTablesToZone: (
    zoneId: ZoneId,
    payload: {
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
    }
  ) => Promise<{ ok: boolean; table?: TableInfo; error?: string }>;
  updateTable: (
    zoneId: ZoneId,
    tableId: string,
    patch: Partial<Pick<TableInfo, 'code' | 'name' | 'subtitle' | 'seats' | 'roomNumber' | 'floorId' | 'roomId'>>
  ) => Promise<{ ok: boolean; table?: TableInfo; error?: string }>;
  removeTableFromZone: (
    zoneId: ZoneId,
    tableId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<{ ok: boolean; error?: string }>;
  updateAnnouncement: (text: string, active: boolean) => Promise<void>;
  activateSchedule: (scheduleId: string) => Promise<void>;
  createSchedule: (payload: {
    name: string;
    description?: string;
    startMinutes: number;
    endMinutes: number;
    keepUntilSoldOut?: boolean;
    discountPercent?: number;
  }) => Promise<{ ok: boolean; schedule?: MenuSchedule; error?: string }>;
  deleteSchedule: (scheduleId: string) => Promise<{ ok: boolean; error?: string }>;
  updateSchedule: (
    scheduleId: string,
    patch: Partial<
      Pick<
        MenuSchedule,
        | 'name'
        | 'startHour'
        | 'endHour'
        | 'startMinutes'
        | 'endMinutes'
        | 'enabled'
        | 'keepUntilSoldOut'
        | 'extendedUntilMinutes'
        | 'description'
        | 'discountPercent'
      >
    >
  ) => Promise<void>;
  setItemSchedule: (menuItemId: string, scheduleId: string) => Promise<void>;
  createTag: (payload: {
    label: string;
    icon?: string;
    colorTone?: MenuTag['colorTone'];
  }) => Promise<{ ok: boolean; tag?: MenuTag; error?: string }>;
  deleteTag: (tagId: string) => Promise<{ ok: boolean; error?: string }>;
  createPromotion: (
    payload: Omit<Promotion, 'id' | 'createdAt'>
  ) => Promise<{ ok: boolean; promotion?: Promotion; error?: string }>;
  updatePromotion: (
    promoId: string,
    patch: Partial<Promotion>
  ) => Promise<{ ok: boolean; error?: string }>;
  deletePromotion: (promoId: string) => Promise<{ ok: boolean; error?: string }>;
  createVoucher: (payload: {
    code: string;
    title: string;
    discountAmount: number;
    currencySymbol: string;
    buyerName: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  redeemVoucherAtCounter: (code: string, tableCode?: string) => Promise<void>;
  sendTestWebhook: () => Promise<void>;
  simulateInbound86: (menuItemId?: string) => Promise<void>;
  resetDemoState: () => Promise<void>;
}

const DineLinkContext = createContext<DineLinkContextValue | null>(null);

function parseInitialRoute(): {
  isSystemAdmin: boolean;
  initialQrToken: string | null;
  explicitTenantPath: boolean;
  tenantSlug: string;
  tab: ActiveTab;
  requestedStaffTab: ActiveTab | null;
  zone: ZoneId;
  tableId: string;
} {
  if (typeof window === 'undefined') {
    return {
      isSystemAdmin: false,
      initialQrToken: null,
      explicitTenantPath: false,
      tenantSlug: 'cafe-nook',
      tab: 'diner',
      requestedStaffTab: null,
      zone: 'dining',
      tableId: 't4',
    };
  }
  const rawPath = window.location.pathname;
  const path = rawPath.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const isSystemAdmin = path === '/admin' || path.startsWith('/admin/');

  // Encrypted QR URL: /q/<base64urlToken> (preserve exact token casing!)
  let initialQrToken: string | null = null;
  const qrMatch = rawPath.match(/^\/q\/([A-Za-z0-9_-]+)/);
  if (qrMatch) {
    initialQrToken = qrMatch[1];
  } else if (params.get('qr')) {
    initialQrToken = params.get('qr')!.trim();
  }

  let tenantSlug = 'cafe-nook';
  let explicitTenantPath = false;
  const tenantMatch = path.match(/^\/r\/([a-z0-9-]+)/);
  if (tenantMatch) {
    tenantSlug = tenantMatch[1];
    explicitTenantPath = true;
  } else if (params.get('r')) {
    tenantSlug = params.get('r')!.toLowerCase().replace(/[^a-z0-9-]/g, '') || 'cafe-nook';
    explicitTenantPath = true;
  }

  let requestedTab: ActiveTab = 'diner';
  let requestedStaffTab: ActiveTab | null = null;
  let zone: ZoneId = 'dining';
  let tableId = 't4';

  const paramTab = params.get('tab') as ActiveTab | null;
  if (paramTab && ['diner', 'bill', 'counter', 'owner', 'zones', 'pos'].includes(paramTab)) {
    requestedTab = paramTab;
  }

  if (path.includes('/staff')) requestedStaffTab = 'counter';
  else if (path.includes('/counter')) requestedTab = 'counter';
  else if (path.includes('/owner')) requestedTab = 'owner';
  else if (path.includes('/zones')) requestedTab = 'zones';
  else if (path.includes('/pos')) requestedTab = 'pos';
  else if (path.includes('/bill')) requestedTab = 'bill';

  if (isStaffTab(requestedTab)) {
    requestedStaffTab = requestedTab;
    requestedTab = 'diner';
  }

  return {
    isSystemAdmin,
    initialQrToken,
    explicitTenantPath,
    tenantSlug,
    tab: requestedTab,
    requestedStaffTab,
    zone,
    tableId,
  };
}

function upsertById<T extends { id: string }>(list: T[], item: T, position: 'start' | 'end' = 'start'): T[] {
  const idx = list.findIndex((entry) => entry.id === item.id);
  if (idx !== -1) {
    const copy = [...list];
    copy[idx] = item;
    return copy;
  }
  return position === 'start' ? [item, ...list] : [...list, item];
}

export const DineLinkProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialRoute = useRef(parseInitialRoute()).current;
  const [tenantSlug, setTenantSlug] = useState<string>(initialRoute.tenantSlug);
  const tenantSlugRef = useRef<string>(initialRoute.tenantSlug);
  useEffect(() => {
    tenantSlugRef.current = tenantSlug;
  }, [tenantSlug]);

  const [isSystemAdminView, setIsSystemAdminView] = useState<boolean>(initialRoute.isSystemAdmin);
  const [tenantNotFound, setTenantNotFound] = useState(false);
  const [tenantBlocked, setTenantBlocked] = useState<TenantBlockedInfo | null>(null);

  // Encrypted QR token state for diners (prevents URL parameter tampering)
  const [qrToken, setQrToken] = useState<string | null>(null);
  const qrTokenRef = useRef<string | null>(null);
  useEffect(() => {
    qrTokenRef.current = qrToken;
  }, [qrToken]);
  const [qrError, setQrError] = useState<QrErrorInfo | null>(null);
  const [qrBootResolved, setQrBootResolved] = useState<boolean>(!initialRoute.initialQrToken);

  const [state, setState] = useState<AppState>(() => createInitialState());
  const [loading, setLoading] = useState(Boolean(initialRoute.initialQrToken));
  const [activeTab, setActiveTabState] = useState<ActiveTab>(initialRoute.tab);
  const [activeZone, setActiveZoneState] = useState<ZoneId>(initialRoute.zone);
  const [activeTableId, setActiveTableId] = useState<string>(initialRoute.tableId);
  const [language, setLanguage] = useState<LanguageCode>(() => detectBrowserLanguage());
  const [chimeMuted, setChimeMuted] = useState(false);

  // Staff session token & mapped user kept strictly in JS memory
  const [staffToken, setStaffToken] = useState<string | null>(null);
  const staffTokenRef = useRef<string | null>(null);
  useEffect(() => {
    staffTokenRef.current = staffToken;
  }, [staffToken]);
  const [staffUser, setStaffUser] = useState<StaffUserSummary | null>(null);
  const [needsFirstOwnerSetup, setNeedsFirstOwnerSetup] = useState<boolean>(false);
  const [defaultOwnerUsername, setDefaultOwnerUsername] = useState<string>('cafenook');

  const [staffAuthStatus, setStaffAuthStatus] = useState<StaffAuthStatus>({
    configured: true,
    source: 'unconfigured',
    authenticated: false,
    loaded: false,
  });
  const [staffLoginOpen, setStaffLoginOpen] = useState<boolean>(false);
  const pendingStaffTabRef = useRef<ActiveTab | null>(initialRoute.requestedStaffTab);

  const isStaffAuthenticated = Boolean(staffToken);

  const CART_TTL_MS = 2 * 60 * 60 * 1000;
  const getCartStorageKey = (slug: string) => `dinelink_table_carts_v2_${slug}`;

  interface StoredTableCart {
    items: CartEntry[];
    sessionId?: string;
    updatedAt: number;
  }

  const readStoredCarts = (slug: string): Record<string, StoredTableCart> => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(getCartStorageKey(slug));
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, StoredTableCart>;
      const now = Date.now();
      const fresh: Record<string, StoredTableCart> = {};
      for (const [tid, entry] of Object.entries(parsed)) {
        if (entry && Array.isArray(entry.items) && now - (entry.updatedAt || 0) < CART_TTL_MS) {
          fresh[tid] = entry;
        }
      }
      return fresh;
    } catch {
      return {};
    }
  };

  const [storedCarts, setStoredCarts] = useState<Record<string, StoredTableCart>>(() =>
    readStoredCarts(initialRoute.tenantSlug)
  );

  // Reload tenant-scoped cart whenever switching restaurants
  useEffect(() => {
    setStoredCarts(readStoredCarts(tenantSlug));
  }, [tenantSlug]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(getCartStorageKey(tenantSlug), JSON.stringify(storedCarts));
    } catch {
      // Ignore storage quota errors
    }
  }, [storedCarts, tenantSlug]);

  const cartByTable: Record<string, CartEntry[]> = {};
  for (const [tid, entry] of Object.entries(storedCarts)) {
    cartByTable[tid] = entry.items;
  }

  const reconcileCartsWithSessions = useCallback(
    (tableSessions?: Record<string, { sessionId: string; startedAt: number; clearedAt?: number }>) => {
      const now = Date.now();
      setStoredCarts((prev) => {
        let changed = false;
        const next: Record<string, StoredTableCart> = {};
        for (const [tid, entry] of Object.entries(prev)) {
          const isExpired = now - (entry.updatedAt || 0) >= CART_TTL_MS;
          const srv = tableSessions?.[tid];
          const wasClearedAfterCart =
            Boolean(srv?.clearedAt && entry.updatedAt <= srv.clearedAt);
          const sessionMismatch =
            Boolean(srv?.sessionId && entry.sessionId && entry.sessionId !== srv.sessionId);

          if (isExpired || wasClearedAfterCart || sessionMismatch) {
            changed = true;
            continue;
          }
          next[tid] = entry;
        }
        return changed ? next : prev;
      });
    },
    []
  );

  const prevPingCountRef = useRef<number>(state.pings.length);
  const prevOrderCountRef = useRef<number>(state.orders.length);

  const playChime = useCallback(() => {
    if (chimeMuted || typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const freqs = [659.25, 880];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + idx * 0.11);
        gain.gain.setValueAtTime(0.001, now + idx * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.11);
        osc.stop(now + idx * 0.11 + 0.38);
      });
    } catch {
      // Ignore autoplay errors before user gesture
    }
  }, [chimeMuted]);

  // Rewrite tenant-scoped /api/... URLs to /api/t/:slug/... (skip platform auth, QR, admin, health routes)
  const resolveTenantApiUrl = useCallback((url: string) => {
    if (
      url.startsWith('/api/t/') ||
      url.startsWith('/api/tenants') ||
      url.startsWith('/api/admin') ||
      url.startsWith('/api/health') ||
      url.startsWith('/api/qr/') ||
      url === '/api/auth/session' ||
      url === '/api/auth/login' ||
      url === '/api/auth/setup' ||
      url === '/api/auth/logout'
    ) {
      return url;
    }
    if (url.startsWith('/api/')) {
      return `/api/t/${encodeURIComponent(tenantSlugRef.current)}${url.slice(4)}`;
    }
    return url;
  }, []);

  // Build headers for diner requests (attaches Staff Bearer if signed in, or X-DineLink-QR for guests)
  const buildDinerHeaders = useCallback((extra?: Record<string, string>) => {
    const headers: Record<string, string> = { ...(extra || {}) };
    if (staffTokenRef.current) {
      headers.Authorization = `Bearer ${staffTokenRef.current}`;
    } else if (qrTokenRef.current) {
      headers['X-DineLink-QR'] = qrTokenRef.current;
    }
    return headers;
  }, []);

  // Authenticated fetch helper (attaches Bearer token from memory & handles 401 cleanly)
  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const resolvedUrl = resolveTenantApiUrl(url);
      const headers = new Headers(init.headers || {});
      if (staffTokenRef.current) {
        headers.set('Authorization', `Bearer ${staffTokenRef.current}`);
      }
      const res = await fetch(resolvedUrl, { ...init, headers });
      if (
        res.status === 401 &&
        !url.startsWith('/api/auth/login') &&
        !url.startsWith('/api/auth/setup')
      ) {
        staffTokenRef.current = null;
        setStaffToken(null);
        setStaffUser(null);
        setStaffAuthStatus((prev) => ({ ...prev, authenticated: false }));
        setStaffLoginOpen(true);
      }
      return res;
    },
    [resolveTenantApiUrl]
  );

  // Check unified platform auth session & first-owner setup status
  const refreshAuthStatus = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (staffTokenRef.current) {
        headers.Authorization = `Bearer ${staffTokenRef.current}`;
      }
      const res = await fetch('/api/auth/session', { headers });
      if (!res.ok) return;
      const data = (await res.json()) as {
        authenticated: boolean;
        user?: StaffUserSummary;
        tenant?: TenantSummary;
        needsFirstOwnerSetup?: boolean;
        defaultOwnerUsername?: string;
      };
      setNeedsFirstOwnerSetup(Boolean(data.needsFirstOwnerSetup));
      if (data.defaultOwnerUsername) {
        setDefaultOwnerUsername(data.defaultOwnerUsername);
      }
      if (data.authenticated && data.user && data.tenant) {
        setStaffUser(data.user);
        setStaffAuthStatus({
          tenantSlug: data.tenant.slug,
          tenantName: data.tenant.name,
          configured: true,
          source: 'claimed',
          authenticated: true,
          loaded: true,
        });
      } else {
        setStaffAuthStatus({
          configured: !data.needsFirstOwnerSetup,
          source: data.needsFirstOwnerSetup ? 'unconfigured' : 'claimed',
          authenticated: false,
          loaded: true,
        });
        if (staffTokenRef.current) {
          staffTokenRef.current = null;
          setStaffToken(null);
          setStaffUser(null);
        }
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const syncZoneAndTableWithState = useCallback((nextState: AppState) => {
    const zonesList = Object.values(nextState.zones || {});
    if (zonesList.length === 0) return;
    setActiveZoneState((currZone) => {
      const targetZone = nextState.zones[currZone] ? currZone : zonesList[0].id;
      const zObj = nextState.zones[targetZone];
      setActiveTableId((currTable) => {
        if (zObj?.tables.some((tb) => tb.id === currTable)) return currTable;
        return zObj?.defaultTableId || zObj?.tables[0]?.id || currTable;
      });
      return targetZone;
    });
  }, []);

  const resolveEncryptedQr = useCallback(async (rawToken: string, updateUrl = false) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/qr/resolve/${encodeURIComponent(rawToken)}`);
      const data = (await res.json().catch(() => null)) as
        | (Partial<QrResolveResult> &
            Partial<TenantBlockedInfo> & { code?: string; error?: string })
        | null;

      if (!res.ok || !data?.ok || !data.tenantSlug || !data.zoneId || !data.tableId) {
        qrTokenRef.current = null;
        setQrToken(null);
        if (data?.code === 'TENANT_SUSPENDED' || data?.code === 'TENANT_EXPIRED') {
          setQrError(null);
          setTenantNotFound(false);
          setTenantBlocked({
            code: data.code,
            tenantSlug: data.tenantSlug || tenantSlugRef.current,
            tenantName: data.tenantName || data.tenantSlug || 'Restaurant',
            message: data.message || data.error || 'This venue is currently unavailable.',
            reason: data.reason,
            expiresAt: data.expiresAt,
          });
        } else {
          setTenantBlocked(null);
          setTenantNotFound(false);
          setQrError({
            code:
              data?.code === 'QR_TABLE_NOT_FOUND'
                ? 'QR_TABLE_NOT_FOUND'
                : data?.code === 'QR_REQUIRED'
                  ? 'QR_REQUIRED'
                  : 'INVALID_QR_TOKEN',
            message:
              data?.error ||
              'Invalid or tampered table QR code. Please scan the QR code placed on your table.',
          });
        }
        setQrBootResolved(true);
        setLoading(false);
        return;
      }

      // Valid AES-256-GCM table QR: lock guest exclusively to this tenant, zone, and table
      staffTokenRef.current = null;
      setStaffToken(null);
      setStaffUser(null);
      setTenantNotFound(false);
      setTenantBlocked(null);
      setQrError(null);
      setIsSystemAdminView(false);
      qrTokenRef.current = rawToken;
      setQrToken(rawToken);
      tenantSlugRef.current = data.tenantSlug;
      setTenantSlug(data.tenantSlug);
      setActiveZoneState(data.zoneId);
      setActiveTableId(data.tableId);
      setActiveTabState('diner');
      setQrBootResolved(true);
      if (updateUrl && typeof window !== 'undefined') {
        window.history.pushState({}, '', `/q/${encodeURIComponent(rawToken)}`);
      }
    } catch {
      setQrError({
        code: 'INVALID_QR_TOKEN',
        message: 'Could not verify table QR code. Please scan again.',
      });
      setQrBootResolved(true);
      setLoading(false);
    }
  }, []);

  const openEncryptedQr = useCallback(
    async (token: string) => {
      await resolveEncryptedQr(token, true);
    },
    [resolveEncryptedQr]
  );

  const goToRestaurantLogin = useCallback(() => {
    qrTokenRef.current = null;
    staffTokenRef.current = null;
    setQrToken(null);
    setStaffToken(null);
    setStaffUser(null);
    setQrError(null);
    setTenantBlocked(null);
    setTenantNotFound(false);
    setIsSystemAdminView(false);
    setStaffLoginOpen(false);
    setQrBootResolved(true);
    setLoading(false);
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
  }, []);

  // Boot sequence: ONLY resolve encrypted QR URLs (/q/<token>). All other entry paths show Restaurant Login first.
  useEffect(() => {
    if (initialRoute.isSystemAdmin) return;
    if (initialRoute.initialQrToken) {
      void resolveEncryptedQr(initialRoute.initialQrToken, false);
    }
  }, [initialRoute, resolveEncryptedQr]);

  const refreshState = useCallback(async () => {
    if (!qrBootResolved) return;
    if (!staffTokenRef.current && !qrTokenRef.current) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(resolveTenantApiUrl('/api/state'), {
        headers: buildDinerHeaders(),
      });
      if (res.status === 404) {
        const body = (await res.json().catch(() => null)) as { code?: string; error?: string } | null;
        if (body?.code === 'QR_TABLE_NOT_FOUND') {
          setQrError({
            code: 'QR_TABLE_NOT_FOUND',
            message: body.error || 'This table QR code is outdated.',
          });
          setTenantNotFound(false);
        } else {
          setTenantNotFound(true);
          setQrError(null);
        }
        setTenantBlocked(null);
        setLoading(false);
        return;
      }
      if (res.status === 403) {
        const errBody = (await res.json().catch(() => null)) as
          | (Partial<TenantBlockedInfo> & { code?: string; error?: string })
          | null;
        if (errBody?.code === 'TENANT_SUSPENDED' || errBody?.code === 'TENANT_EXPIRED') {
          staffTokenRef.current = null;
          setStaffToken(null);
          setStaffUser(null);
          setTenantNotFound(false);
          setQrError(null);
          setTenantBlocked({
            code: errBody.code,
            tenantSlug: errBody.tenantSlug || tenantSlugRef.current,
            tenantName: errBody.tenantName || tenantSlugRef.current,
            message: errBody.message || errBody.error || 'This venue is currently unavailable.',
            reason: errBody.reason,
            expiresAt: errBody.expiresAt,
          });
        } else {
          setTenantNotFound(false);
          setTenantBlocked(null);
          setQrError({
            code:
              errBody?.code === 'INVALID_QR_TOKEN'
                ? 'INVALID_QR_TOKEN'
                : errBody?.code === 'QR_TABLE_MISMATCH'
                  ? 'QR_TABLE_MISMATCH'
                  : 'QR_REQUIRED',
            message:
              errBody?.error ||
              'Please scan the encrypted QR code on your table to access this restaurant menu.',
          });
        }
        setLoading(false);
        return;
      }
      if (!res.ok) return;
      setTenantNotFound(false);
      setTenantBlocked(null);
      setQrError(null);
      const data = (await res.json()) as AppState;
      setState(data);
      syncZoneAndTableWithState(data);
      reconcileCartsWithSessions(data.tableSessions);
      prevPingCountRef.current = data.pings.length;
      prevOrderCountRef.current = data.orders.length;
      setLoading(false);
    } catch {
      setLoading(false);
    }
  }, [qrBootResolved, resolveTenantApiUrl, buildDinerHeaders, reconcileCartsWithSessions, syncZoneAndTableWithState]);

  const openSystemAdmin = useCallback(() => {
    setStaffLoginOpen(false);
    setIsSystemAdminView(true);
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/admin')) {
      window.history.pushState({}, '', '/admin');
    }
  }, []);

  const exitSystemAdmin = useCallback(() => {
    setIsSystemAdminView(false);
    if (staffTokenRef.current) {
      if (typeof window !== 'undefined') {
        window.history.pushState({}, '', `/r/${encodeURIComponent(tenantSlugRef.current)}`);
      }
    } else if (qrTokenRef.current) {
      if (typeof window !== 'undefined') {
        window.history.pushState({}, '', `/q/${encodeURIComponent(qrTokenRef.current)}`);
      }
    } else {
      goToRestaurantLogin();
    }
  }, [goToRestaurantLogin]);

  const impersonateTenantSession = useCallback(
    (slug: string, token: string, user?: StaffUserSummary | null) => {
      const clean = slug.toLowerCase().replace(/[^a-z0-9-]/g, '');
      if (!clean || !token) return;
      qrTokenRef.current = null;
      setQrToken(null);
      setQrError(null);
      tenantSlugRef.current = clean;
      staffTokenRef.current = token;
      setTenantNotFound(false);
      setTenantBlocked(null);
      setTenantSlug(clean);
      setStaffToken(token);
      setStaffUser(
        user || {
          id: `sys-imp-${clean}`,
          username: `${clean.replace(/-/g, '_')}_owner`,
          name: 'System Admin Session',
          role: 'owner',
          tenantSlug: clean,
          createdAt: Date.now(),
        }
      );
      setStaffAuthStatus({
        tenantSlug: clean,
        configured: true,
        source: 'claimed',
        authenticated: true,
        loaded: true,
      });
      setQrBootResolved(true);
      setStaffLoginOpen(false);
      setActiveTabState('owner');
      setIsSystemAdminView(false);
      if (typeof window !== 'undefined') {
        window.history.pushState({}, '', `/r/${encodeURIComponent(clean)}`);
      }
    },
    []
  );

  // Keep /admin, /q/<token>, and /r/:slug synchronized on browser Back/Forward
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const rawPath = window.location.pathname;
      const path = rawPath.toLowerCase();
      if (path === '/admin' || path.startsWith('/admin/')) {
        setIsSystemAdminView(true);
        return;
      }
      setIsSystemAdminView(false);
      const qMatch = rawPath.match(/^\/q\/([A-Za-z0-9_-]+)/);
      if (qMatch) {
        void resolveEncryptedQr(qMatch[1], false);
        return;
      }
      const rMatch = path.match(/^\/r\/([a-z0-9-]+)/);
      if (rMatch && rMatch[1] !== tenantSlugRef.current) {
        staffTokenRef.current = null;
        qrTokenRef.current = null;
        setStaffToken(null);
        setStaffUser(null);
        setQrToken(null);
        setTenantNotFound(false);
        setTenantBlocked(null);
        setQrError(null);
        tenantSlugRef.current = rMatch[1];
        setTenantSlug(rMatch[1]);
        setQrBootResolved(true);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [resolveEncryptedQr]);

  const setActiveTab = useCallback((tab: ActiveTab) => {
    if (isStaffTab(tab) && !staffTokenRef.current) {
      pendingStaffTabRef.current = tab;
      setStaffLoginOpen(true);
      return;
    }
    setActiveTabState(tab);
  }, []);

  const requestStaffAccess = useCallback(
    (targetTab: ActiveTab = 'counter') => {
      if (staffTokenRef.current) {
        setActiveTabState(targetTab);
        return;
      }
      pendingStaffTabRef.current = targetTab;
      setStaffLoginOpen(true);
      void refreshAuthStatus();
    },
    [refreshAuthStatus]
  );

  // One-time first-run owner claim for default restaurant
  const setupStaffOwner = useCallback(
    async (
      username: string,
      name: string,
      password: string
    ): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/auth/setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, name, password }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          token?: string;
          user?: StaffUserSummary;
          tenant?: TenantSummary;
          error?: string;
        };
        if (!res.ok || !data.token || !data.user || !data.tenant) {
          return { ok: false, error: data.error || 'Could not complete owner setup.' };
        }
        qrTokenRef.current = null;
        setQrToken(null);
        setQrError(null);
        setTenantBlocked(null);
        setTenantNotFound(false);
        tenantSlugRef.current = data.tenant.slug;
        staffTokenRef.current = data.token;
        setTenantSlug(data.tenant.slug);
        setStaffToken(data.token);
        setStaffUser(data.user);
        setNeedsFirstOwnerSetup(false);
        setStaffAuthStatus({
          tenantSlug: data.tenant.slug,
          tenantName: data.tenant.name,
          configured: true,
          source: 'claimed',
          authenticated: true,
          loaded: true,
        });
        setQrBootResolved(true);
        setStaffLoginOpen(false);
        const target = pendingStaffTabRef.current || 'counter';
        pendingStaffTabRef.current = null;
        setActiveTabState(target);
        if (typeof window !== 'undefined') {
          window.history.pushState({}, '', `/r/${encodeURIComponent(data.tenant.slug)}`);
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Network error. Please try again.' };
      }
    },
    []
  );

  // Unified tenant-mapped login: server looks up username -> returns user's mapped restaurant tenant ONLY
  const loginStaff = useCallback(
    async (
      username: string,
      password: string
    ): Promise<{ ok: boolean; tenant?: TenantSummary; user?: StaffUserSummary; error?: string }> => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          token?: string;
          user?: StaffUserSummary;
          tenant?: TenantSummary;
          error?: string;
        };
        if (!res.ok || !data.token || !data.user || !data.tenant) {
          return { ok: false, error: data.error || 'Invalid username or password.' };
        }

        // Automatically bind workspace strictly to the user's mapped restaurant
        qrTokenRef.current = null;
        setQrToken(null);
        setQrError(null);
        setTenantBlocked(null);
        setTenantNotFound(false);
        tenantSlugRef.current = data.tenant.slug;
        staffTokenRef.current = data.token;
        setTenantSlug(data.tenant.slug);
        setStaffToken(data.token);
        setStaffUser(data.user);
        setStaffAuthStatus({
          tenantSlug: data.tenant.slug,
          tenantName: data.tenant.name,
          configured: true,
          source: 'claimed',
          authenticated: true,
          loaded: true,
        });
        setQrBootResolved(true);
        setStaffLoginOpen(false);
        const target = pendingStaffTabRef.current || 'counter';
        pendingStaffTabRef.current = null;
        setActiveTabState(target);
        if (typeof window !== 'undefined') {
          window.history.pushState({}, '', `/r/${encodeURIComponent(data.tenant.slug)}`);
        }
        return { ok: true, tenant: data.tenant, user: data.user };
      } catch {
        return { ok: false, error: 'Network error. Please try again.' };
      }
    },
    []
  );

  const logoutStaff = useCallback(async () => {
    const token = staffTokenRef.current;
    staffTokenRef.current = null;
    qrTokenRef.current = null;
    setStaffToken(null);
    setStaffUser(null);
    setQrToken(null);
    setQrError(null);
    setTenantBlocked(null);
    setTenantNotFound(false);
    setStaffAuthStatus((prev) => ({ ...prev, authenticated: false }));
    setActiveTabState('diner');
    if (token) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // Ignore logout network error
      }
    }
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
  }, []);

  // Mint AES-256-GCM encrypted QR token strictly for the signed-in staff user's mapped restaurant
  const mintQrToken = useCallback(
    async (
      zoneId: ZoneId,
      tableId: string
    ): Promise<{ ok: boolean; token?: string; path?: string; error?: string }> => {
      try {
        const res = await authFetch('/api/qr/mint', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ zoneId, tableId }),
        });
        const data = (await res.json().catch(() => null)) as
          | { ok?: boolean; token?: string; path?: string; error?: string }
          | null;
        if (!res.ok || !data?.ok || !data.token) {
          return { ok: false, error: data?.error || 'Could not generate encrypted table QR.' };
        }
        return { ok: true, token: data.token, path: data.path || `/q/${data.token}` };
      } catch {
        return { ok: false, error: 'Network error while generating encrypted QR.' };
      }
    },
    [authFetch]
  );

  const mintQrBatch = useCallback(
    async (
      zoneId: ZoneId,
      tableIds?: string[]
    ): Promise<{
      ok: boolean;
      tokens?: Record<string, { token: string; path: string }>;
      error?: string;
    }> => {
      try {
        const res = await authFetch('/api/qr/mint-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ zoneId, tableIds }),
        });
        const data = (await res.json().catch(() => null)) as
          | { ok?: boolean; tokens?: Record<string, { token: string; path: string }>; error?: string }
          | null;
        if (!res.ok || !data?.ok || !data.tokens) {
          return { ok: false, error: data?.error || 'Could not generate encrypted table QRs.' };
        }
        return { ok: true, tokens: data.tokens };
      } catch {
        return { ok: false, error: 'Network error while generating batch table QRs.' };
      }
    },
    [authFetch]
  );

  const setActiveZone = useCallback(
    (zone: ZoneId) => {
      setActiveZoneState(zone);
      const defaultTable = state.zones[zone]?.defaultTableId || state.zones[zone]?.tables[0]?.id || 't1';
      setActiveTableId(defaultTable);
    },
    [state.zones]
  );

  // Check unified auth session on initial mount
  useEffect(() => {
    if (isSystemAdminView) return;
    void refreshAuthStatus();
  }, [isSystemAdminView, refreshAuthStatus]);

  // Fetch state & subscribe to tenant-scoped real-time SSE stream ONLY when staff logged in OR guest scanned encrypted QR
  useEffect(() => {
    if (isSystemAdminView || !qrBootResolved) return;
    if (!staffToken && !qrToken) {
      return;
    }
    let active = true;
    let es: EventSource | null = null;
    let lastErrorResync = 0;

    void refreshState();

    const connectStream = async () => {
      let streamUrl = resolveTenantApiUrl('/api/stream');
      if (staffToken) {
        try {
          const ticketRes = await fetch(resolveTenantApiUrl('/api/auth/stream-ticket'), {
            method: 'POST',
            headers: { Authorization: `Bearer ${staffToken}` },
          });
          if (ticketRes.ok) {
            const { ticket } = (await ticketRes.json()) as { ticket?: string };
            if (ticket) {
              streamUrl = `${resolveTenantApiUrl('/api/stream')}?ticket=${encodeURIComponent(ticket)}`;
            }
          }
        } catch {
          // Ignore ticket fetch failure
        }
      } else if (qrToken) {
        streamUrl = `${resolveTenantApiUrl('/api/stream')}?qr=${encodeURIComponent(qrToken)}`;
      }
      if (!active) return;

      es = new EventSource(streamUrl);
      es.addEventListener('state', (evt) => {
        if (!active) return;
        try {
          const next: AppState = JSON.parse((evt as MessageEvent).data);
          if (
            staffTokenRef.current &&
            (next.pings.length > prevPingCountRef.current ||
              next.orders.length > prevOrderCountRef.current)
          ) {
            playChime();
          }
          prevPingCountRef.current = next.pings.length;
          prevOrderCountRef.current = next.orders.length;
          setTenantBlocked(null);
          setQrError(null);
          setState(next);
          reconcileCartsWithSessions(next.tableSessions);
        } catch {
          // Ignore parse error
        }
      });

      es.addEventListener('tenant_blocked', (evt) => {
        if (!active) return;
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as Partial<TenantBlockedInfo>;
          staffTokenRef.current = null;
          setStaffToken(null);
          setStaffUser(null);
          setStaffAuthStatus((prev) => ({ ...prev, authenticated: false }));
          setActiveTabState('diner');
          setTenantBlocked({
            code: payload.code === 'TENANT_EXPIRED' ? 'TENANT_EXPIRED' : 'TENANT_SUSPENDED',
            tenantSlug: payload.tenantSlug || tenantSlugRef.current,
            tenantName: payload.tenantName || tenantSlugRef.current,
            message: payload.message || 'This restaurant workspace is currently paused.',
            reason: payload.reason,
            expiresAt: payload.expiresAt,
          });
          es?.close();
        } catch {
          // Ignore parse error
        }
      });

      es.onerror = () => {
        const now = Date.now();
        if (active && now - lastErrorResync > 4000) {
          lastErrorResync = now;
          void refreshState();
        }
      };
    };

    void connectStream();

    return () => {
      active = false;
      es?.close();
    };
  }, [
    tenantSlug,
    staffToken,
    qrToken,
    qrBootResolved,
    isSystemAdminView,
    resolveTenantApiUrl,
    playChime,
    reconcileCartsWithSessions,
    refreshState,
  ]);

  // Instant resync when waking a mobile tab or regaining network connectivity
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshState();
      }
    };
    const handleOnline = () => {
      void refreshState();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
    };
  }, [refreshState]);

  // Periodic expiry sweep for abandoned carts
  useEffect(() => {
    const id = window.setInterval(() => {
      reconcileCartsWithSessions(state.tableSessions);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [reconcileCartsWithSessions, state.tableSessions]);

  const addToCart = useCallback(
    (tableId: string, item: Omit<CartEntry, 'key' | 'qty'>) => {
      const key = `${item.menuItemId || item.name}-${(item.modifiers || []).join(',')}-${item.isCombo ? 'combo' : 'std'}`;
      const currentSessionId = state.tableSessions?.[tableId]?.sessionId;
      setStoredCarts((prev) => {
        const list = prev[tableId]?.items || [];
        const existing = list.find((c) => c.key === key);
        const nextItems = existing
          ? list.map((c) => (c.key === key ? { ...c, qty: c.qty + 1 } : c))
          : [...list, { ...item, key, qty: 1 }];
        return {
          ...prev,
          [tableId]: {
            items: nextItems,
            sessionId: currentSessionId,
            updatedAt: Date.now(),
          },
        };
      });
    },
    [state.tableSessions]
  );

  const updateCartQty = useCallback(
    (tableId: string, key: string, delta: number) => {
      const currentSessionId = state.tableSessions?.[tableId]?.sessionId;
      setStoredCarts((prev) => {
        const list = prev[tableId]?.items || [];
        const updated = list
          .map((c) => (c.key === key ? { ...c, qty: c.qty + delta } : c))
          .filter((c) => c.qty > 0);
        if (updated.length === 0) {
          const rest = { ...prev };
          delete rest[tableId];
          return rest;
        }
        return {
          ...prev,
          [tableId]: {
            items: updated,
            sessionId: currentSessionId || prev[tableId]?.sessionId,
            updatedAt: Date.now(),
          },
        };
      });
    },
    [state.tableSessions]
  );

  const clearCart = useCallback((tableId: string) => {
    setStoredCarts((prev) => {
      if (!prev[tableId]) return prev;
      const rest = { ...prev };
      delete rest[tableId];
      return rest;
    });
  }, []);

  // --- Customer & Staff Actions (ALL reflect immediately on screen without reload) ---

  const sendPing = useCallback(
    async (
      zoneId: ZoneId,
      tableId: string,
      actionLabel: string,
      detailText?: string,
      priority?: 'high' | 'normal'
    ) => {
      const res = await fetch(resolveTenantApiUrl('/api/pings'), {
        method: 'POST',
        headers: buildDinerHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ zoneId, tableId, actionLabel, detailText, priority }),
      });
      if (res.ok) {
        const newPing = (await res.json()) as ServicePing;
        setState((prev) => ({
          ...prev,
          pings: upsertById(prev.pings, newPing, 'start'),
        }));
      }
    },
    [resolveTenantApiUrl, buildDinerHeaders]
  );

  const resolvePing = useCallback(
    async (pingId: string) => {
      setState((prev) => {
        const target = prev.pings.find((p) => p.id === pingId);
        const nextPings = prev.pings.filter((p) => p.id !== pingId);
        if (!target || !target.actionLabel.toLowerCase().includes('bill')) {
          return { ...prev, pings: nextPings };
        }
        const now = Date.now();
        return {
          ...prev,
          pings: nextPings,
          orders: prev.orders.map((o) =>
            o.tableId === target.tableId && o.paymentStatus !== 'paid'
              ? { ...o, paymentStatus: 'paid', stage: 'Served', servedAt: o.servedAt ?? now }
              : o
          ),
        };
      });
      const res = await authFetch(`/api/pings/${encodeURIComponent(pingId)}/resolve`, {
        method: 'POST',
      });
      if (!res.ok) {
        void refreshState();
      }
    },
    [authFetch, refreshState]
  );

  const submitOrder = useCallback(
    async (
      zoneId: ZoneId,
      tableId: string,
      note?: string
    ): Promise<{ ok: boolean; order?: OrderTicket; error?: string }> => {
      const cart = storedCarts[tableId]?.items || [];
      if (!cart.length) return { ok: false, error: 'Your cart is empty.' };
      const previousEntry = storedCarts[tableId];
      const items: OrderItem[] = cart.map((c) => ({
        menuItemId: c.menuItemId,
        name: c.name,
        qty: c.qty,
        price: c.price,
        modifiers: c.modifiers,
        isCombo: c.isCombo,
        comboSavingsText: c.comboSavingsText,
      }));
      clearCart(tableId);
      const res = await fetch(resolveTenantApiUrl('/api/orders'), {
        method: 'POST',
        headers: buildDinerHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ zoneId, tableId, items, note }),
      });
      if (!res.ok) {
        if (previousEntry) {
          setStoredCarts((prev) => ({ ...prev, [tableId]: previousEntry }));
        }
        const err = await res.json().catch(() => ({ error: 'Could not place order' }));
        void refreshState();
        return { ok: false, error: err.error || 'Could not place order' };
      }
      const order = (await res.json()) as OrderTicket;
      setState((prev) => ({
        ...prev,
        orders: upsertById(prev.orders, order, 'start'),
      }));
      return { ok: true, order };
    },
    [storedCarts, clearCart, refreshState, resolveTenantApiUrl, buildDinerHeaders]
  );

  const advanceOrder = useCallback(
    async (orderId: string) => {
      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          if (o.stage === 'New') return { ...o, stage: 'Sent to Kitchen', verifiedAt: Date.now() };
          if (o.stage === 'Sent to Kitchen')
            return { ...o, stage: 'Preparing', preparingAt: Date.now() };
          if (o.stage === 'Preparing') return { ...o, stage: 'Served', servedAt: Date.now() };
          return o;
        }),
      }));
      const res = await authFetch(`/api/orders/${encodeURIComponent(orderId)}/advance`, {
        method: 'POST',
      });
      if (res.ok) {
        const updated = (await res.json()) as OrderTicket;
        setState((prev) => ({
          ...prev,
          orders: upsertById(prev.orders, updated, 'start'),
        }));
      } else {
        void refreshState();
      }
    },
    [authFetch, refreshState]
  );

  const settleTable = useCallback(
    async (tableId: string, paymentMethod: PaymentMethod = 'Cash') => {
      const now = Date.now();
      clearCart(tableId);
      setState((prev) => ({
        ...prev,
        pings: prev.pings.filter((p) => p.tableId !== tableId),
        orders: prev.orders.map((o) =>
          o.tableId === tableId && o.paymentStatus !== 'paid'
            ? {
                ...o,
                paymentStatus: 'paid',
                paymentMethod: o.paymentMethod || paymentMethod,
                stage: 'Served',
                servedAt: o.servedAt ?? now,
              }
            : o
        ),
        tableSessions: {
          ...(prev.tableSessions || {}),
          [tableId]: {
            sessionId: `sess-${tableId}-${now}`,
            startedAt: now,
            clearedAt: now,
            lastSettledMethod: paymentMethod,
          },
        },
      }));

      const res = await authFetch(`/api/tables/${encodeURIComponent(tableId)}/settle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentMethod }),
      });
      if (!res.ok) {
        void refreshState();
        return { ok: false, settledOrders: 0, settledTotal: 0 };
      }
      return res.json();
    },
    [clearCart, authFetch, refreshState]
  );

  const requestBill = useCallback(
    async (
      zoneId: ZoneId,
      tableId: string,
      paymentMethod: PaymentMethod,
      voucherCode?: string
    ) => {
      const res = await fetch(resolveTenantApiUrl('/api/bill/request'), {
        method: 'POST',
        headers: buildDinerHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ zoneId, tableId, paymentMethod, voucherCode }),
      });
      const data = await res.json();
      if (res.ok) {
        setState((prev) => ({
          ...prev,
          orders: prev.orders.map((o) =>
            o.tableId === tableId && o.paymentStatus !== 'paid'
              ? {
                  ...o,
                  paymentMethod,
                  ...(data.appliedCode
                    ? { voucherCode: data.appliedCode, voucherDiscount: data.discount }
                    : {}),
                }
              : o
          ),
          vouchers: data.appliedCode
            ? prev.vouchers.map((v) =>
                v.code.toUpperCase() === String(data.appliedCode).toUpperCase()
                  ? { ...v, status: 'redeemed' }
                  : v
              )
            : prev.vouchers,
        }));
        void refreshState();
      }
      return data;
    },
    [refreshState, resolveTenantApiUrl, buildDinerHeaders]
  );

  const setItemStock = useCallback(
    async (menuItemId: string, stockStatus: StockStatus, scarcityLabel?: string) => {
      setState((prev) => ({
        ...prev,
        menuItems: prev.menuItems.map((m) =>
          m.id === menuItemId
            ? { ...m, stockStatus, scarcityLabel: scarcityLabel ?? m.scarcityLabel }
            : m
        ),
      }));
      const res = await authFetch(`/api/menu/${encodeURIComponent(menuItemId)}/stock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stockStatus, scarcityLabel }),
      });
      if (res.ok) {
        const updated = (await res.json()) as MenuItem;
        setState((prev) => ({
          ...prev,
          menuItems: upsertById(prev.menuItems, updated, 'end'),
        }));
      } else {
        void refreshState();
      }
    },
    [authFetch, refreshState]
  );

  const createMenuItem = useCallback(
    async (payload: MenuItemPayload) => {
      const res = await authFetch('/api/menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not create menu item' }));
        return { ok: false, error: err.error || 'Could not create menu item' };
      }
      const item = (await res.json()) as MenuItem;
      setState((prev) => ({
        ...prev,
        menuItems: upsertById(prev.menuItems, item, 'start'),
      }));
      return { ok: true, item };
    },
    [authFetch]
  );

  const updateMenuItem = useCallback(
    async (menuItemId: string, payload: Partial<MenuItemPayload>) => {
      const res = await authFetch(`/api/menu/${encodeURIComponent(menuItemId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not update menu item' }));
        return { ok: false, error: err.error || 'Could not update menu item' };
      }
      const item = (await res.json()) as MenuItem;
      setState((prev) => ({
        ...prev,
        menuItems: upsertById(prev.menuItems, item, 'end'),
      }));
      return { ok: true, item };
    },
    [authFetch]
  );

  const deleteMenuItem = useCallback(
    async (menuItemId: string) => {
      setState((prev) => ({
        ...prev,
        menuItems: prev.menuItems.filter((m) => m.id !== menuItemId),
      }));
      const res = await authFetch(`/api/menu/${encodeURIComponent(menuItemId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        void refreshState();
        const err = await res.json().catch(() => ({ error: 'Could not delete menu item' }));
        return { ok: false, error: err.error || 'Could not delete menu item' };
      }
      return { ok: true };
    },
    [authFetch, refreshState]
  );

  const voteDish = useCallback(
    async (menuItemId: string, rating: number, author?: string, comment?: string) => {
      const res = await fetch(resolveTenantApiUrl(`/api/menu/${encodeURIComponent(menuItemId)}/vote`), {
        method: 'POST',
        headers: buildDinerHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ rating, author, comment }),
      });
      if (res.ok) {
        const updated = (await res.json()) as MenuItem;
        setState((prev) => ({
          ...prev,
          menuItems: upsertById(prev.menuItems, updated, 'end'),
        }));
      }
    },
    [resolveTenantApiUrl, buildDinerHeaders]
  );

  const saveZoneButtons = useCallback(
    async (zoneId: ZoneId, pagerButtons: PagerButtonConfig[], presetName?: string) => {
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        return {
          ...prev,
          zones: {
            ...prev.zones,
            [zoneId]: { ...z, pagerButtons, presetName: presetName ?? z.presetName },
          },
        };
      });
      const res = await authFetch(`/api/zones/${encodeURIComponent(zoneId)}/buttons`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pagerButtons, presetName }),
      });
      if (res.ok) {
        const updatedZone = (await res.json()) as ZoneConfig;
        setState((prev) => ({
          ...prev,
          zones: { ...prev.zones, [updatedZone.id]: updatedZone },
        }));
      } else {
        void refreshState();
      }
    },
    [authFetch, refreshState]
  );

  const createZone = useCallback(
    async (payload: {
      venueName: string;
      zoneLabel?: string;
      currencySymbol?: string;
      kotTarget?: 'Kitchen' | 'Bar';
      supportsRoomCharge?: boolean;
      menuTemplate?: 'dining' | 'cabana' | 'all';
      tablePrefix?: string;
      tableNamePrefix?: string;
      tableCount?: number;
    }) => {
      const res = await authFetch('/api/zones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not create zone' }));
        return { ok: false, error: err.error || 'Could not create zone' };
      }
      const zone = (await res.json()) as ZoneConfig;
      setState((prev) => ({
        ...prev,
        zones: { ...prev.zones, [zone.id]: zone },
      }));
      return { ok: true, zone };
    },
    [authFetch]
  );

  const updateZone = useCallback(
    async (
      zoneId: ZoneId,
      patch: Partial<
        Pick<
          ZoneConfig,
          'venueName' | 'zoneLabel' | 'currencySymbol' | 'kotTarget' | 'supportsRoomCharge' | 'menuTemplate'
        >
      >
    ) => {
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        return { ...prev, zones: { ...prev.zones, [zoneId]: { ...z, ...patch } } };
      });
      const res = await authFetch(`/api/zones/${encodeURIComponent(zoneId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        void refreshState();
        const err = await res.json().catch(() => ({ error: 'Could not update zone' }));
        return { ok: false, error: err.error || 'Could not update zone' };
      }
      const zone = (await res.json()) as ZoneConfig;
      setState((prev) => ({
        ...prev,
        zones: { ...prev.zones, [zone.id]: zone },
      }));
      return { ok: true, zone };
    },
    [authFetch, refreshState]
  );

  const deleteZone = useCallback(
    async (zoneId: ZoneId) => {
      const res = await authFetch(`/api/zones/${encodeURIComponent(zoneId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not delete zone' }));
        return { ok: false, error: err.error || 'Could not delete zone' };
      }
      setState((prev) => {
        const nextZones = { ...prev.zones };
        delete nextZones[zoneId];
        return { ...prev, zones: nextZones };
      });
      return { ok: true };
    },
    [authFetch]
  );

  const createFloor = useCallback(
    async (zoneId: ZoneId, payload: { name: string; level?: string; description?: string }) => {
      const res = await authFetch(`/api/zones/${encodeURIComponent(zoneId)}/floors`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not create floor' }));
        return { ok: false, error: err.error || 'Could not create floor' };
      }
      const floor = (await res.json()) as FloorInfo;
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        return {
          ...prev,
          zones: {
            ...prev.zones,
            [zoneId]: { ...z, floors: upsertById(z.floors || [], floor, 'end') },
          },
        };
      });
      return { ok: true, floor };
    },
    [authFetch]
  );

  const updateFloor = useCallback(
    async (
      zoneId: ZoneId,
      floorId: string,
      patch: Partial<Pick<FloorInfo, 'name' | 'level' | 'description'>>
    ) => {
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        return {
          ...prev,
          zones: {
            ...prev.zones,
            [zoneId]: {
              ...z,
              floors: (z.floors || []).map((f) => (f.id === floorId ? { ...f, ...patch } : f)),
            },
          },
        };
      });
      const res = await authFetch(
        `/api/zones/${encodeURIComponent(zoneId)}/floors/${encodeURIComponent(floorId)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }
      );
      if (!res.ok) {
        void refreshState();
        const err = await res.json().catch(() => ({ error: 'Could not update floor' }));
        return { ok: false, error: err.error || 'Could not update floor' };
      }
      const floor = (await res.json()) as FloorInfo;
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        return {
          ...prev,
          zones: {
            ...prev.zones,
            [zoneId]: { ...z, floors: upsertById(z.floors || [], floor, 'end') },
          },
        };
      });
      return { ok: true, floor };
    },
    [authFetch, refreshState]
  );

  const deleteFloor = useCallback(
    async (zoneId: ZoneId, floorId: string) => {
      const res = await authFetch(
        `/api/zones/${encodeURIComponent(zoneId)}/floors/${encodeURIComponent(floorId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not delete floor' }));
        return { ok: false, error: err.error || 'Could not delete floor' };
      }
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        const removedRoomIds = new Set(
          (z.rooms || []).filter((r) => r.floorId === floorId).map((r) => r.id)
        );
        const remainingTables = z.tables.filter(
          (t) => t.floorId !== floorId && (!t.roomId || !removedRoomIds.has(t.roomId))
        );
        return {
          ...prev,
          zones: {
            ...prev.zones,
            [zoneId]: {
              ...z,
              floors: (z.floors || []).filter((f) => f.id !== floorId),
              rooms: (z.rooms || []).filter((r) => r.floorId !== floorId),
              tables: remainingTables,
              defaultTableId: remainingTables[0]?.id || z.defaultTableId,
            },
          },
        };
      });
      return { ok: true };
    },
    [authFetch]
  );

  const createRoom = useCallback(
    async (zoneId: ZoneId, payload: { floorId: string; name: string; description?: string }) => {
      const res = await authFetch(`/api/zones/${encodeURIComponent(zoneId)}/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not create room' }));
        return { ok: false, error: err.error || 'Could not create room' };
      }
      const room = (await res.json()) as RoomInfo;
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        return {
          ...prev,
          zones: {
            ...prev.zones,
            [zoneId]: { ...z, rooms: upsertById(z.rooms || [], room, 'end') },
          },
        };
      });
      return { ok: true, room };
    },
    [authFetch]
  );

  const updateRoom = useCallback(
    async (
      zoneId: ZoneId,
      roomId: string,
      patch: Partial<Pick<RoomInfo, 'floorId' | 'name' | 'description'>>
    ) => {
      const res = await authFetch(
        `/api/zones/${encodeURIComponent(zoneId)}/rooms/${encodeURIComponent(roomId)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not update room' }));
        return { ok: false, error: err.error || 'Could not update room' };
      }
      const room = (await res.json()) as RoomInfo;
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        return {
          ...prev,
          zones: {
            ...prev.zones,
            [zoneId]: {
              ...z,
              rooms: upsertById(z.rooms || [], room, 'end'),
              tables: patch.floorId
                ? z.tables.map((t) => (t.roomId === roomId ? { ...t, floorId: room.floorId } : t))
                : z.tables,
            },
          },
        };
      });
      return { ok: true, room };
    },
    [authFetch]
  );

  const deleteRoom = useCallback(
    async (zoneId: ZoneId, roomId: string) => {
      const res = await authFetch(
        `/api/zones/${encodeURIComponent(zoneId)}/rooms/${encodeURIComponent(roomId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not delete room' }));
        return { ok: false, error: err.error || 'Could not delete room' };
      }
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        const remainingTables = z.tables.filter((t) => t.roomId !== roomId);
        return {
          ...prev,
          zones: {
            ...prev.zones,
            [zoneId]: {
              ...z,
              rooms: (z.rooms || []).filter((r) => r.id !== roomId),
              tables: remainingTables,
              defaultTableId: remainingTables[0]?.id || z.defaultTableId,
            },
          },
        };
      });
      return { ok: true };
    },
    [authFetch]
  );

  const addTablesToZone = useCallback(
    async (
      zoneId: ZoneId,
      payload: {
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
      }
    ) => {
      const res = await authFetch(`/api/zones/${encodeURIComponent(zoneId)}/tables`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not add table(s)' }));
        return { ok: false, error: err.error || 'Could not add table(s)' };
      }
      const data = await res.json();
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        if (payload.mode === 'batch' && Array.isArray(data.tables)) {
          return {
            ...prev,
            zones: { ...prev.zones, [zoneId]: { ...z, tables: data.tables as TableInfo[] } },
          };
        }
        const newTable = data as TableInfo;
        return {
          ...prev,
          zones: {
            ...prev.zones,
            [zoneId]: { ...z, tables: upsertById(z.tables, newTable, 'end') },
          },
        };
      });
      return { ok: true, table: payload.mode === 'batch' ? undefined : (data as TableInfo) };
    },
    [authFetch]
  );

  const updateTable = useCallback(
    async (
      zoneId: ZoneId,
      tableId: string,
      patch: Partial<
        Pick<TableInfo, 'code' | 'name' | 'subtitle' | 'seats' | 'roomNumber' | 'floorId' | 'roomId'>
      >
    ) => {
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        return {
          ...prev,
          zones: {
            ...prev.zones,
            [zoneId]: {
              ...z,
              tables: z.tables.map((t) => (t.id === tableId ? { ...t, ...patch } : t)),
            },
          },
        };
      });
      const res = await authFetch(
        `/api/zones/${encodeURIComponent(zoneId)}/tables/${encodeURIComponent(tableId)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }
      );
      if (!res.ok) {
        void refreshState();
        const err = await res.json().catch(() => ({ error: 'Could not update table' }));
        return { ok: false, error: err.error || 'Could not update table' };
      }
      const table = (await res.json()) as TableInfo;
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        return {
          ...prev,
          zones: {
            ...prev.zones,
            [zoneId]: { ...z, tables: upsertById(z.tables, table, 'end') },
          },
        };
      });
      return { ok: true, table };
    },
    [authFetch, refreshState]
  );

  const removeTableFromZone = useCallback(
    async (zoneId: ZoneId, tableId: string) => {
      const res = await authFetch(
        `/api/zones/${encodeURIComponent(zoneId)}/tables/${encodeURIComponent(tableId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not remove table' }));
        return { ok: false, error: err.error || 'Could not remove table' };
      }
      const data = await res.json();
      setState((prev) => {
        const z = prev.zones[zoneId];
        if (!z) return prev;
        const nextTables = Array.isArray(data.tables)
          ? (data.tables as TableInfo[])
          : z.tables.filter((t) => t.id !== tableId);
        return {
          ...prev,
          zones: {
            ...prev.zones,
            [zoneId]: {
              ...z,
              tables: nextTables,
              defaultTableId: nextTables[0]?.id || z.defaultTableId,
            },
          },
        };
      });
      return { ok: true };
    },
    [authFetch]
  );

  const updateSettings = useCallback(
    async (partial: Partial<AppSettings>): Promise<{ ok: boolean; error?: string }> => {
      if (partial.webhookUrl === undefined) {
        setState((prev) => ({
          ...prev,
          settings: { ...prev.settings, ...partial },
        }));
      }
      const res = await authFetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(partial),
      });
      if (!res.ok) {
        void refreshState();
        const err = await res.json().catch(() => ({ error: 'Could not update settings' }));
        return { ok: false, error: err.error || 'Could not update settings' };
      }
      const updatedSettings = (await res.json()) as AppSettings;
      setState((prev) => ({ ...prev, settings: updatedSettings }));
      return { ok: true };
    },
    [authFetch, refreshState]
  );

  const updateAnnouncement = useCallback(
    async (text: string, active: boolean) => {
      setState((prev) => ({
        ...prev,
        announcement: {
          text,
          active,
          updatedAt: new Date().toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          }),
        },
      }));
      const res = await authFetch('/api/announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, active }),
      });
      if (res.ok) {
        const ann = await res.json();
        setState((prev) => ({ ...prev, announcement: ann }));
      } else {
        void refreshState();
      }
    },
    [authFetch, refreshState]
  );

  const activateSchedule = useCallback(
    async (scheduleId: string) => {
      setState((prev) => ({
        ...prev,
        schedules: prev.schedules.map((s) => ({ ...s, active: s.id === scheduleId })),
      }));
      const res = await authFetch(`/api/schedules/${encodeURIComponent(scheduleId)}/activate`, {
        method: 'POST',
      });
      if (res.ok) {
        const schedules = (await res.json()) as MenuSchedule[];
        setState((prev) => ({ ...prev, schedules }));
      } else {
        void refreshState();
      }
    },
    [authFetch, refreshState]
  );

  const createSchedule = useCallback(
    async (payload: {
      name: string;
      description?: string;
      startMinutes: number;
      endMinutes: number;
      keepUntilSoldOut?: boolean;
      discountPercent?: number;
    }) => {
      const res = await authFetch('/api/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not create schedule' }));
        return { ok: false, error: err.error || 'Could not create schedule' };
      }
      const schedule = (await res.json()) as MenuSchedule;
      setState((prev) => ({
        ...prev,
        schedules: upsertById(prev.schedules, schedule, 'end'),
      }));
      return { ok: true, schedule };
    },
    [authFetch]
  );

  const deleteSchedule = useCallback(
    async (scheduleId: string) => {
      const res = await authFetch(`/api/schedules/${encodeURIComponent(scheduleId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not delete schedule' }));
        return { ok: false, error: err.error || 'Could not delete schedule' };
      }
      setState((prev) => {
        const remaining = prev.schedules.filter((s) => s.id !== scheduleId);
        const fallbackId = remaining[0]?.id || 'all-day';
        return {
          ...prev,
          schedules: remaining,
          menuItems: prev.menuItems.map((m) =>
            m.scheduleId === scheduleId ? { ...m, scheduleId: fallbackId } : m
          ),
        };
      });
      return { ok: true };
    },
    [authFetch]
  );

  const updateSchedule = useCallback(
    async (
      scheduleId: string,
      patch: Partial<
        Pick<
          MenuSchedule,
          | 'name'
          | 'startHour'
          | 'endHour'
          | 'startMinutes'
          | 'endMinutes'
          | 'enabled'
          | 'keepUntilSoldOut'
          | 'extendedUntilMinutes'
          | 'description'
          | 'discountPercent'
        >
      >
    ) => {
      setState((prev) => ({
        ...prev,
        schedules: prev.schedules.map((s) => (s.id === scheduleId ? { ...s, ...patch } : s)),
      }));
      const res = await authFetch(`/api/schedules/${encodeURIComponent(scheduleId)}/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const updated = (await res.json()) as MenuSchedule;
        setState((prev) => ({
          ...prev,
          schedules: upsertById(prev.schedules, updated, 'end'),
        }));
      } else {
        void refreshState();
      }
    },
    [authFetch, refreshState]
  );

  const setItemSchedule = useCallback(
    async (menuItemId: string, scheduleId: string) => {
      setState((prev) => ({
        ...prev,
        menuItems: prev.menuItems.map((m) => (m.id === menuItemId ? { ...m, scheduleId } : m)),
      }));
      const res = await authFetch(`/api/menu/${encodeURIComponent(menuItemId)}/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scheduleId }),
      });
      if (res.ok) {
        const updated = (await res.json()) as MenuItem;
        setState((prev) => ({
          ...prev,
          menuItems: upsertById(prev.menuItems, updated, 'end'),
        }));
      } else {
        void refreshState();
      }
    },
    [authFetch, refreshState]
  );

  const createTag = useCallback(
    async (payload: { label: string; icon?: string; colorTone?: MenuTag['colorTone'] }) => {
      const res = await authFetch('/api/tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not create tag' }));
        return { ok: false, error: err.error || 'Could not create tag' };
      }
      const tag = (await res.json()) as MenuTag;
      setState((prev) => ({
        ...prev,
        tags: upsertById(prev.tags, tag, 'end'),
      }));
      return { ok: true, tag };
    },
    [authFetch]
  );

  const deleteTag = useCallback(
    async (tagId: string) => {
      const res = await authFetch(`/api/tags/${encodeURIComponent(tagId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not delete tag' }));
        return { ok: false, error: err.error || 'Could not delete tag' };
      }
      setState((prev) => {
        const removed = prev.tags.find((t) => t.id === tagId);
        return {
          ...prev,
          tags: prev.tags.filter((t) => t.id !== tagId),
          menuItems: removed
            ? prev.menuItems.map((m) => ({
                ...m,
                categoryTags: m.categoryTags.filter((ct) => ct !== removed.label),
              }))
            : prev.menuItems,
        };
      });
      return { ok: true };
    },
    [authFetch]
  );

  const createPromotion = useCallback(
    async (payload: Omit<Promotion, 'id' | 'createdAt'>) => {
      const res = await authFetch('/api/promotions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not create promotion' }));
        return { ok: false, error: err.error || 'Could not create promotion' };
      }
      const promotion = (await res.json()) as Promotion;
      setState((prev) => ({
        ...prev,
        promotions: upsertById(prev.promotions, promotion, 'start'),
      }));
      return { ok: true, promotion };
    },
    [authFetch]
  );

  const updatePromotion = useCallback(
    async (promoId: string, patch: Partial<Promotion>) => {
      setState((prev) => ({
        ...prev,
        promotions: prev.promotions.map((p) => (p.id === promoId ? { ...p, ...patch } : p)),
      }));
      const res = await authFetch(`/api/promotions/${encodeURIComponent(promoId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        void refreshState();
        const err = await res.json().catch(() => ({ error: 'Could not update promotion' }));
        return { ok: false, error: err.error || 'Could not update promotion' };
      }
      const updated = (await res.json()) as Promotion;
      setState((prev) => ({
        ...prev,
        promotions: upsertById(prev.promotions, updated, 'start'),
      }));
      return { ok: true };
    },
    [authFetch, refreshState]
  );

  const deletePromotion = useCallback(
    async (promoId: string) => {
      setState((prev) => ({
        ...prev,
        promotions: prev.promotions.filter((p) => p.id !== promoId),
      }));
      const res = await authFetch(`/api/promotions/${encodeURIComponent(promoId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        void refreshState();
        const err = await res.json().catch(() => ({ error: 'Could not delete promotion' }));
        return { ok: false, error: err.error || 'Could not delete promotion' };
      }
      return { ok: true };
    },
    [authFetch, refreshState]
  );

  const createVoucher = useCallback(
    async (payload: {
      code: string;
      title: string;
      discountAmount: number;
      currencySymbol: string;
      buyerName: string;
    }) => {
      const res = await fetch(resolveTenantApiUrl('/api/vouchers'), {
        method: 'POST',
        headers: buildDinerHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Could not create voucher' }));
        return { ok: false, error: err.error || 'Could not create voucher' };
      }
      const voucher = (await res.json()) as Voucher;
      setState((prev) => {
        const exists = prev.vouchers.some(
          (v) => v.code.toUpperCase() === voucher.code.toUpperCase()
        );
        return {
          ...prev,
          vouchers: exists
            ? prev.vouchers.map((v) =>
                v.code.toUpperCase() === voucher.code.toUpperCase() ? voucher : v
              )
            : [voucher, ...prev.vouchers],
        };
      });
      return { ok: true };
    },
    [resolveTenantApiUrl, buildDinerHeaders]
  );

  const redeemVoucherAtCounter = useCallback(
    async (code: string, tableCode?: string) => {
      setState((prev) => ({
        ...prev,
        vouchers: prev.vouchers.map((v) =>
          v.code.toUpperCase() === code.toUpperCase() ? { ...v, status: 'redeemed' } : v
        ),
      }));
      const res = await authFetch(`/api/vouchers/${encodeURIComponent(code)}/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tableCode }),
      });
      if (res.ok) {
        const voucher = (await res.json()) as Voucher;
        setState((prev) => ({
          ...prev,
          vouchers: prev.vouchers.some(
            (v) => v.code.toUpperCase() === voucher.code.toUpperCase()
          )
            ? prev.vouchers.map((v) =>
                v.code.toUpperCase() === voucher.code.toUpperCase() ? voucher : v
              )
            : [voucher, ...prev.vouchers],
        }));
      } else {
        void refreshState();
      }
    },
    [authFetch, refreshState]
  );

  const sendTestWebhook = useCallback(async () => {
    const res = await authFetch('/api/webhooks/test', { method: 'POST' });
    if (res.ok) {
      void refreshState();
    }
  }, [authFetch, refreshState]);

  const simulateInbound86 = useCallback(
    async (menuItemId?: string) => {
      const res = await authFetch('/api/webhooks/inbound-86', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ menuItemId }),
      });
      if (res.ok) {
        const data = (await res.json()) as { item?: MenuItem };
        if (data.item) {
          setState((prev) => ({
            ...prev,
            menuItems: upsertById(prev.menuItems, data.item!, 'end'),
          }));
        }
        void refreshState();
      }
    },
    [authFetch, refreshState]
  );

  const resetDemoState = useCallback(async () => {
    setStoredCarts({});
    const res = await authFetch('/api/reset', { method: 'POST' });
    if (res.ok) {
      const freshState = (await res.json()) as AppState;
      setState(freshState);
      prevPingCountRef.current = freshState.pings.length;
      prevOrderCountRef.current = freshState.orders.length;
    }
  }, [authFetch]);

  return (
    <DineLinkContext.Provider
      value={{
        state,
        loading,
        tenantSlug,
        tenantNotFound,
        tenantBlocked,
        qrToken,
        qrError,
        resolvingQr: !qrBootResolved,
        isSystemAdminView,
        openSystemAdmin,
        exitSystemAdmin,
        goToRestaurantLogin,
        impersonateTenantSession,
        openEncryptedQr,
        mintQrToken,
        mintQrBatch,
        activeTab,
        setActiveTab,
        activeZone,
        setActiveZone,
        activeTableId,
        setActiveTableId,
        language,
        setLanguage,
        isStaffAuthenticated,
        staffUser,
        staffAuthStatus,
        needsFirstOwnerSetup,
        defaultOwnerUsername,
        staffLoginOpen,
        setStaffLoginOpen,
        requestStaffAccess,
        setupStaffOwner,
        loginStaff,
        logoutStaff,
        refreshState,
        cartByTable,
        addToCart,
        updateCartQty,
        clearCart,
        chimeMuted,
        setChimeMuted,
        playChime,
        sendPing,
        resolvePing,
        submitOrder,
        advanceOrder,
        settleTable,
        requestBill,
        setItemStock,
        createMenuItem,
        updateMenuItem,
        deleteMenuItem,
        voteDish,
        saveZoneButtons,
        createZone,
        updateZone,
        deleteZone,
        createFloor,
        updateFloor,
        deleteFloor,
        createRoom,
        updateRoom,
        deleteRoom,
        addTablesToZone,
        updateTable,
        removeTableFromZone,
        updateSettings,
        updateAnnouncement,
        activateSchedule,
        createSchedule,
        deleteSchedule,
        updateSchedule,
        setItemSchedule,
        createTag,
        deleteTag,
        createPromotion,
        updatePromotion,
        deletePromotion,
        createVoucher,
        redeemVoucherAtCounter,
        sendTestWebhook,
        simulateInbound86,
        resetDemoState,
      }}
    >
      {children}
    </DineLinkContext.Provider>
  );
};

export function useDineLink() {
  const ctx = useContext(DineLinkContext);
  if (!ctx) throw new Error('useDineLink must be used inside DineLinkProvider');
  return ctx;
}
