import React from 'react';
import { CounterBoardView } from './components/CounterBoardView';
import { DinerMenuView } from './components/DinerMenuView';
import { OwnerControlView } from './components/OwnerControlView';
import { PosWebhookView } from './components/PosWebhookView';
import { QrZonesView } from './components/QrZonesView';
import { DineLinkLogo } from './components/ResilientImage';
import { RestaurantLoginPage } from './components/RestaurantLoginPage';
import { ServiceBillView } from './components/ServiceBillView';
import { StaffAuthModal } from './components/StaffAuthModal';
import { TableOrderNotifier } from './components/TableOrderNotifier';
import { SystemAdminDashboard } from './components/admin/SystemAdminDashboard';
import { ActiveTab, DineLinkProvider, isStaffTab, useDineLink } from './context/DineLinkContext';

const CUSTOMER_NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: 'diner', label: 'Diner Menu' },
  { id: 'bill', label: 'Service & Bill' },
];

const STAFF_NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  ...CUSTOMER_NAV_ITEMS,
  { id: 'counter', label: 'Counter Board' },
  { id: 'owner', label: 'Owner Control' },
  { id: 'zones', label: 'QR & Zones' },
  { id: 'pos', label: 'POS Bridge' },
];

const DineLinkShell: React.FC = () => {
  const {
    activeTab,
    setActiveTab,
    activeZone,
    activeTableId,
    cartByTable,
    state,
    tenantNotFound,
    tenantBlocked,
    qrToken,
    qrError,
    resolvingQr,
    isSystemAdminView,
    openSystemAdmin,
    exitSystemAdmin,
    goToRestaurantLogin,
    resetDemoState,
    isStaffAuthenticated,
    staffUser,
    requestStaffAccess,
    logoutStaff,
  } = useDineLink();

  const navItems = isStaffAuthenticated ? STAFF_NAV_ITEMS : CUSTOMER_NAV_ITEMS;
  const activeAlerts = state.pings.length + state.orders.filter((o) => o.stage !== 'Served').length;

  const zone = state.zones[activeZone] || Object.values(state.zones)[0];
  const currency = zone?.currencySymbol || '$';
  const cartItems = cartByTable[activeTableId] || [];
  const cartCount = cartItems.reduce((sum, item) => sum + item.qty, 0);
  const activeTableOrders = state.orders.filter(
    (o) => o.tableId === activeTableId && o.paymentStatus !== 'paid'
  );
  const unpaidTotal = activeTableOrders.reduce((sum, o) => sum + o.totalAmount, 0);

  // Enforce strict customer view isolation even if activeTab ever drifts
  const effectiveTab: ActiveTab =
    !isStaffAuthenticated && isStaffTab(activeTab) ? 'diner' : activeTab;

  if (isSystemAdminView) {
    return <SystemAdminDashboard onExit={exitSystemAdmin} />;
  }

  if (tenantBlocked) {
    const isExpired = tenantBlocked.code === 'TENANT_EXPIRED';
    return (
      <div className="min-h-screen bg-bistro-cream text-bistro-ink flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-bistro-card border border-bistro-border p-7 text-center flex flex-col items-center gap-4">
          <DineLinkLogo className="h-8" />
          <div className="w-11 h-11 rounded-xl bg-bistro-red-bg border border-bistro-red-text/20 flex items-center justify-center text-bistro-red-text">
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              {isExpired ? 'event_busy' : 'pause_circle'}
            </span>
          </div>
          <h1 className="font-editorial text-2xl font-bold text-bistro-ink">
            {isExpired ? 'Subscription Expired' : 'Service Temporarily Paused'}
          </h1>
          <p className="text-sm text-bistro-muted leading-relaxed">
            <strong className="text-bistro-ink">{tenantBlocked.tenantName}</strong>{' '}
            {isExpired
              ? 'has reached the end of its active subscription period.'
              : 'is currently paused by the platform administrator.'}
          </p>
          {tenantBlocked.reason && (
            <p className="w-full rounded-lg bg-bistro-sand border border-bistro-border px-3.5 py-2 text-xs text-bistro-ink">
              {tenantBlocked.reason}
            </p>
          )}
          {isExpired && tenantBlocked.expiresAt && (
            <p className="text-xs text-bistro-muted tabular-nums">
              Expired on{' '}
              {new Date(tenantBlocked.expiresAt).toLocaleDateString(undefined, {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
              })}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={goToRestaurantLogin}
              className="px-5 py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold transition-colors"
            >
              Restaurant Sign In
            </button>
            <button
              type="button"
              onClick={openSystemAdmin}
              className="px-4 py-2.5 rounded-full bg-bistro-sand border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-border/60 transition-colors"
            >
              System Admin
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (resolvingQr) {
    return (
      <div className="min-h-screen bg-bistro-cream text-bistro-ink flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <DineLinkLogo className="h-8" />
          <p className="text-xs font-semibold text-bistro-muted">Verifying encrypted table QR...</p>
        </div>
      </div>
    );
  }

  if (qrError || tenantNotFound) {
    const isTampered = qrError?.code === 'INVALID_QR_TOKEN';
    const isOutdated = qrError?.code === 'QR_TABLE_NOT_FOUND';
    return (
      <div className="min-h-screen bg-bistro-cream text-bistro-ink flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-bistro-card border border-bistro-border p-7 text-center flex flex-col items-center gap-4">
          <DineLinkLogo className="h-8" />
          <div className="w-11 h-11 rounded-xl bg-bistro-sand border border-bistro-border flex items-center justify-center text-bistro-terracotta">
            <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
              {isTampered ? 'gpp_bad' : 'qr_code_scanner'}
            </span>
          </div>
          <h1 className="font-editorial text-2xl font-bold text-bistro-ink">
            {isTampered
              ? 'Invalid Table QR Code'
              : isOutdated
                ? 'Table QR Code Outdated'
                : 'Scan Your Table QR Code'}
          </h1>
          <p className="text-sm text-bistro-muted leading-relaxed">
            {qrError?.message ||
              'To protect each restaurant and table, menus and ordering can only be opened using the encrypted QR code printed on your table.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={goToRestaurantLogin}
              className="px-5 py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold transition-colors"
            >
              Restaurant Sign In
            </button>
            <button
              type="button"
              onClick={openSystemAdmin}
              className="px-4 py-2.5 rounded-full bg-bistro-sand border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-border/60 transition-colors"
            >
              System Admin
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Always show Restaurant Login Page first unless guest arrived via a valid encrypted table QR link or staff is signed in
  if (!isStaffAuthenticated && !qrToken) {
    return <RestaurantLoginPage />;
  }

  return (
    <div className="min-h-screen bg-bistro-cream text-bistro-ink flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="no-print bg-bistro-card border-b border-bistro-border lg:sticky lg:top-0 lg:z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('diner')}
            className="flex items-center whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-bistro-terracotta rounded-md"
            aria-label="DineLink Home"
          >
            <DineLinkLogo className="h-7" />
          </button>

          {/* Zone 2: Customer-Only or Authenticated Staff Navigation */}
          <nav
            aria-label={isStaffAuthenticated ? 'Primary workspace navigation' : 'Guest menu navigation'}
            className="hidden lg:flex items-center gap-6"
          >
            {navItems.map((item) => {
              const active = effectiveTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'text-bistro-terracotta border-bistro-terracotta'
                      : 'text-bistro-muted border-transparent hover:text-bistro-ink hover:border-bistro-border'
                  }`}
                >
                  {item.label}
                  {isStaffAuthenticated && item.id === 'counter' && activeAlerts > 0
                    ? ` (${activeAlerts})`
                    : ''}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Context-Aware Action */}
          <div className="flex items-center gap-2.5 shrink-0">
            {isStaffAuthenticated ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    effectiveTab === 'counter' ? resetDemoState() : setActiveTab('counter')
                  }
                  className="px-4 py-2 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
                >
                  {effectiveTab === 'counter' ? 'Reset Demo' : `Counter (${activeAlerts})`}
                </button>
                <button
                  type="button"
                  onClick={() => void logoutStaff()}
                  title="Sign out to guest-only mode"
                  className="px-3 py-2 rounded-full bg-bistro-sand hover:bg-bistro-border/60 border border-bistro-border text-bistro-ink text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    logout
                  </span>
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab(effectiveTab === 'bill' ? 'diner' : 'bill')}
                className="px-4 py-2 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                {effectiveTab === 'bill'
                  ? 'Back to Menu'
                  : cartCount > 0
                    ? `Your Order (${cartCount})`
                    : unpaidTotal > 0
                      ? `Bill · ${currency}${unpaidTotal}`
                      : 'Service & Bill'}
              </button>
            )}
          </div>
        </div>

        {/* Mobile/Tablet View Switcher (Strictly Diner Menu + Service & Bill for guests) */}
        <nav
          aria-label={isStaffAuthenticated ? 'Mobile workspace navigation' : 'Mobile guest navigation'}
          className="lg:hidden flex items-center gap-2 overflow-x-auto px-4 py-2 border-t border-bistro-border bg-bistro-sand/50"
        >
          {navItems.map((item) => {
            const active = effectiveTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-bistro-terracotta text-white'
                    : 'bg-bistro-card border border-bistro-border text-bistro-ink'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Live Table Order Notifications (with sound) */}
      <TableOrderNotifier />

      {/* Active View */}
      <div className="flex-1">
        {effectiveTab === 'diner' && <DinerMenuView />}
        {effectiveTab === 'bill' && <ServiceBillView />}
        {isStaffAuthenticated && effectiveTab === 'counter' && <CounterBoardView />}
        {isStaffAuthenticated && effectiveTab === 'owner' && <OwnerControlView />}
        {isStaffAuthenticated && effectiveTab === 'zones' && <QrZonesView />}
        {isStaffAuthenticated && effectiveTab === 'pos' && <PosWebhookView />}
      </div>

      {/* Subtle Footer with Discrete Staff Sign-In (keeps customer navigation completely clean) */}
      <footer className="no-print border-t border-bistro-border/70 bg-bistro-card/60 px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4 text-[11px] text-bistro-muted">
          <span className="truncate">
            {state.tenant?.name || zone?.venueName || 'DineLink'} ·{' '}
            {isStaffAuthenticated && staffUser
              ? `${staffUser.username} (${staffUser.role})`
              : 'Encrypted Table Menu'}
          </span>
          {!isStaffAuthenticated ? (
            <div className="flex items-center gap-3.5 shrink-0">
              <button
                type="button"
                onClick={() => requestStaffAccess('counter')}
                className="hover:text-bistro-ink transition-colors font-medium inline-flex items-center gap-1"
              >
                <span className="material-symbols-outlined text-[13px]" aria-hidden="true">
                  lock
                </span>
                <span>Staff Sign In</span>
              </button>
              <button
                type="button"
                onClick={openSystemAdmin}
                className="hover:text-bistro-ink transition-colors font-medium"
              >
                System Admin
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={openSystemAdmin}
                className="hover:text-bistro-ink transition-colors font-medium"
              >
                System Admin
              </button>
              <button
                type="button"
                onClick={() => void logoutStaff()}
                className="text-bistro-terracotta hover:underline font-semibold"
              >
                Sign Out
              </button>
            </div>
          )}
        </div>
      </footer>

      {/* Tenant-Mapped Staff Sign-In Modal */}
      <StaffAuthModal />
    </div>
  );
};

export default function App() {
  return (
    <DineLinkProvider>
      <DineLinkShell />
    </DineLinkProvider>
  );
}
