export type ZoneId = string;

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export type DinerExperienceMode = 'self_order' | 'browse_pager';

export type PosMode = 'bundled' | 'standalone';

export type TimeMenuMode = 'auto' | 'manual' | 'disabled';

export type LanguageCode = 'EN' | 'HI' | 'ML' | 'AR' | 'FR';

export type PaymentMethod = 'UPI' | 'Card' | 'Cash' | 'Room Charge';

export interface PagerButtonConfig {
  id: string;
  label: string;
  icon: string;
  colorTone: 'terracotta' | 'basil' | 'saffron';
}

export interface FloorInfo {
  id: string;
  name: string;
  level?: string;
  description?: string;
}

export interface RoomInfo {
  id: string;
  floorId: string;
  name: string;
  description?: string;
}

export interface TableInfo {
  id: string;
  code: string;
  name: string;
  subtitle: string;
  floorId?: string;
  roomId?: string;
  seats?: number;
  roomNumber?: string;
}

export interface ZoneConfig {
  id: ZoneId;
  venueName: string;
  venueSlug: string;
  zoneLabel: string;
  currencySymbol: string;
  defaultTableId: string;
  floors: FloorInfo[];
  rooms: RoomInfo[];
  tables: TableInfo[];
  pagerButtons: PagerButtonConfig[];
  presetName: string;
  kotTarget: 'Kitchen' | 'Bar';
  openStatus: string;
  subHeaderSuffix: string;
  supportsRoomCharge?: boolean;
  menuTemplate?: 'dining' | 'cabana' | 'all';
}

export interface ComboOffer {
  title: string;
  subtitle: string;
  addonName: string;
  addonPrice: number;
  bundlePrice: number;
  icon: string;
}

export interface DishReview {
  id: string;
  author: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface PortionOption {
  id: string;
  name: string;
  price: number;
  cost?: number;
  isDefault?: boolean;
}

export interface CustomizationChoice {
  id: string;
  label: string;
  extraPrice: number;
}

export interface CustomizationGroup {
  id: string;
  name: string;
  required: boolean;
  multiSelect?: boolean;
  choices: CustomizationChoice[];
}

export interface MenuItem {
  id: string;
  zoneId: ZoneId;
  name: string;
  description: string;
  price: number;
  imageUrl: string;
  categoryTags: string[];
  badgeLabel: string;
  scarcityLabel: string;
  restockNote: string;
  stockStatus: StockStatus;
  isGoldenPick?: boolean;
  rating: number;
  votesCount: number;
  orderedToday: number;
  viewsCount: number;
  scheduleId: string;
  modifiers: string[];
  portions?: PortionOption[];
  optionGroups?: CustomizationGroup[];
  promoDiscountPercent?: number;
  promoLabel?: string;
  comboOffer?: ComboOffer;
  reviews: DishReview[];
}

export interface MenuTag {
  id: string;
  label: string;
  icon?: string;
  colorTone?: 'terracotta' | 'basil' | 'saffron' | 'ink';
}

export interface Promotion {
  id: string;
  title: string;
  subtitle: string;
  badgeText: string;
  promoType: 'percent_off' | 'flat_off' | 'special_deal';
  discountValue: number;
  scope: 'all' | 'zone' | 'tag';
  zoneId?: ZoneId;
  tagId?: string;
  minOrderAmount?: number;
  active: boolean;
  createdAt: string;
}

export interface ServicePing {
  id: string;
  zoneId: ZoneId;
  tableId: string;
  tableCode: string;
  tableLabel: string;
  actionLabel: string;
  detailText: string;
  priority: 'high' | 'normal';
  createdAt: number;
  resolvedAt?: number;
}

export interface OrderItem {
  menuItemId?: string;
  name: string;
  qty: number;
  price: number;
  modifiers?: string[];
  isCombo?: boolean;
  comboSavingsText?: string;
}

export interface OrderTicket {
  id: string;
  ticketNumber: string;
  zoneId: ZoneId;
  tableId: string;
  tableCode: string;
  sessionId?: string;
  timestampLabel: string;
  createdAt: number;
  verifiedAt?: number;
  preparingAt?: number;
  servedAt?: number;
  stage: 'New' | 'Sent to Kitchen' | 'Preparing' | 'Served';
  kotTarget: 'Kitchen' | 'Bar';
  items: OrderItem[];
  note?: string;
  upsellTag?: string;
  totalAmount: number;
  paymentStatus: 'unpaid' | 'bill_requested' | 'paid';
  paymentMethod?: PaymentMethod;
  voucherCode?: string;
  discountAmount?: number;
}

export interface TableSessionInfo {
  sessionId: string;
  startedAt: number;
  clearedAt?: number;
  lastSettledMethod?: PaymentMethod;
}

export interface MenuSchedule {
  id: string;
  name: string;
  timeWindow: string;
  startHour: number;
  endHour: number;
  startMinutes: number;
  endMinutes: number;
  enabled: boolean;
  keepUntilSoldOut: boolean;
  extendedUntilMinutes?: number | null;
  description: string;
  isActive: boolean;
  discountPercent?: number;
}

export interface Voucher {
  code: string;
  title: string;
  discountAmount: number;
  currencySymbol: string;
  status: 'active' | 'redeemed';
  buyerName: string;
  redeemedTable?: string;
  redeemedAt?: string;
}

export interface WebhookEvent {
  id: string;
  direction: 'outbound' | 'inbound';
  statusCode: number;
  summary: string;
  payload: Record<string, unknown>;
  timestamp: string;
}

export interface AppSettings {
  dinerMode: DinerExperienceMode;
  posMode: PosMode;
  timeMenuMode: TimeMenuMode;
  webhookUrl: string;
  twoWay86Sync: boolean;
  zoneKotRouting: boolean;
  autoTranslate: boolean;
  googleReviewNudge: boolean;
}

export interface AnalyticsState {
  upsellLiftAmount: number;
  upsellAttachPercent: number;
  avgResponseSeconds: number;
  resolvedCount: number;
  totalResponseSeconds: number;
  peakHours: { hour: string; requests: number }[];
}

export type TenantStatus = 'active' | 'suspended';
export type TenantEffectiveStatus = 'active' | 'suspended' | 'expired';
export type TenantPlan = 'trial' | 'starter' | 'pro' | 'enterprise';
export type TenantBillingCycle = 'monthly' | 'annual' | 'custom';

export interface TenantSummary {
  slug: string;
  name: string;
  tagline?: string;
  currencySymbol: string;
  createdAt: number;
  status?: TenantStatus;
  effectiveStatus?: TenantEffectiveStatus;
  plan?: TenantPlan;
  expiresAt?: number | null;
}

export interface TenantProfileMetadata {
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  city: string;
  country: string;
  address: string;
  taxId: string;
  plan: TenantPlan;
  billingCycle: TenantBillingCycle;
  status: TenantStatus;
  expiresAt: number | null;
  maxZones: number;
  maxTables: number;
  notes: string;
  suspendedReason?: string;
  suspendedAt?: number | null;
  updatedAt: number;
}

export interface TenantLiveMetrics {
  zonesCount: number;
  tablesCount: number;
  menuItemsCount: number;
  activePingsCount: number;
  totalOrdersCount: number;
  unpaidOrdersCount: number;
  totalRevenue: number;
  hasStaffPasscode: boolean;
}

export type StaffUserRole = 'owner' | 'manager' | 'staff';

export interface StaffUserSummary {
  id: string;
  username: string;
  email?: string;
  name: string;
  role: StaffUserRole;
  tenantSlug: string;
  createdAt: number;
}

export interface TenantAdminRecord
  extends Omit<TenantSummary, 'status' | 'effectiveStatus' | 'plan' | 'expiresAt'>,
    TenantProfileMetadata {
  effectiveStatus: TenantEffectiveStatus;
  daysRemaining: number | null;
  metrics: TenantLiveMetrics;
  staffUsers?: StaffUserSummary[];
}

export interface SystemAdminAuthStatus {
  configured: boolean;
  source: 'env' | 'claimed' | 'unconfigured';
  authenticated: boolean;
  username?: string;
  loaded: boolean;
}

export interface TenantBlockedInfo {
  code: 'TENANT_SUSPENDED' | 'TENANT_EXPIRED';
  tenantSlug: string;
  tenantName: string;
  message: string;
  reason?: string;
  expiresAt?: number | null;
}

export interface QrErrorInfo {
  code: 'INVALID_QR_TOKEN' | 'QR_REQUIRED' | 'QR_TABLE_NOT_FOUND' | 'QR_TABLE_MISMATCH';
  message: string;
}

export interface QrResolveResult {
  ok: boolean;
  token?: string;
  tenantSlug: string;
  tenantName: string;
  zoneId: string;
  tableId: string;
  tableCode?: string;
  tableName?: string;
  zoneName?: string;
  currencySymbol?: string;
}

export interface AppState {
  tenant?: TenantSummary;
  zones: Record<ZoneId, ZoneConfig>;
  menuItems: MenuItem[];
  tags: MenuTag[];
  promotions: Promotion[];
  pings: ServicePing[];
  orders: OrderTicket[];
  schedules: MenuSchedule[];
  announcement: {
    text: string;
    active: boolean;
    updatedAt: string;
  };
  vouchers: Voucher[];
  settings: AppSettings;
  analytics: AnalyticsState;
  webhookEvents: WebhookEvent[];
  tableSessions?: Record<string, TableSessionInfo>;
}
