import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDineLink } from '../../context/DineLinkContext';
import {
  SystemAdminAuthStatus,
  TenantAdminRecord,
  TenantPlan,
} from '../../types';
import { DineLinkLogo } from '../ResilientImage';
import { AdminAuthGate } from './AdminAuthGate';
import { OnboardTenantForm } from './OnboardTenantForm';
import { TenantControlDrawer } from './TenantControlDrawer';

type AdminSection = 'tenants' | 'onboard' | 'attention';
type StatusFilter = 'all' | 'active' | 'expiring' | 'expired' | 'suspended';

interface SystemAdminDashboardProps {
  onExit: () => void;
}

function formatExpiryLabel(tenant: TenantAdminRecord): { primary: string; secondary: string; tone: string } {
  if (!tenant.expiresAt) {
    return { primary: 'No expiry', secondary: 'Lifetime / Enterprise', tone: 'text-bistro-muted' };
  }
  const dateStr = new Date(tenant.expiresAt).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const d = tenant.daysRemaining ?? 0;
  if (d < 0) {
    return { primary: dateStr, secondary: `${Math.abs(d)}d overdue`, tone: 'text-bistro-red-text' };
  }
  if (d === 0) {
    return { primary: dateStr, secondary: 'Expires today', tone: 'text-bistro-saffron' };
  }
  if (d <= 14) {
    return { primary: dateStr, secondary: `${d}d remaining`, tone: 'text-bistro-saffron' };
  }
  return { primary: dateStr, secondary: `${d}d remaining`, tone: 'text-bistro-muted' };
}

export const SystemAdminDashboard: React.FC<SystemAdminDashboardProps> = ({ onExit }) => {
  const { impersonateTenantSession, openEncryptedQr } = useDineLink();

  // Keep System Admin Bearer token strictly in memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const adminTokenRef = useRef<string | null>(null);
  useEffect(() => {
    adminTokenRef.current = adminToken;
  }, [adminToken]);

  const [authStatus, setAuthStatus] = useState<SystemAdminAuthStatus>({
    configured: true,
    source: 'unconfigured',
    authenticated: false,
    loaded: false,
  });

  const [section, setSection] = useState<AdminSection>('tenants');
  const [tenants, setTenants] = useState<TenantAdminRecord[]>([]);
  const [loadingTenants, setLoadingTenants] = useState(false);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [planFilter, setPlanFilter] = useState<'all' | TenantPlan>('all');
  const [rowBusySlug, setRowBusySlug] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const handleUnauthorized = useCallback(() => {
    adminTokenRef.current = null;
    setAdminToken(null);
    setAuthStatus((prev) => ({ ...prev, authenticated: false }));
    setSelectedSlug(null);
  }, []);

  const checkAuthStatus = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (adminTokenRef.current) {
        headers.Authorization = `Bearer ${adminTokenRef.current}`;
      }
      const res = await fetch('/api/admin/auth/status', { headers });
      if (!res.ok) return;
      const data = (await res.json()) as Omit<SystemAdminAuthStatus, 'loaded'>;
      setAuthStatus({ ...data, loaded: true });
      if (!data.authenticated && adminTokenRef.current) {
        handleUnauthorized();
      }
    } catch {
      setAuthStatus((prev) => ({ ...prev, loaded: true }));
    }
  }, [handleUnauthorized]);

  const fetchTenants = useCallback(async () => {
    const token = adminTokenRef.current;
    if (!token) return;
    setLoadingTenants(true);
    try {
      const res = await fetch('/api/admin/tenants', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as { tenants?: TenantAdminRecord[] };
      if (Array.isArray(data.tenants)) {
        setTenants(data.tenants);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLoadingTenants(false);
    }
  }, [handleUnauthorized]);

  useEffect(() => {
    void checkAuthStatus();
  }, [checkAuthStatus]);

  useEffect(() => {
    if (adminToken) {
      void fetchTenants();
    }
  }, [adminToken, fetchTenants]);

  const handleAuthenticated = (token: string, source: 'env' | 'claimed', username?: string) => {
    adminTokenRef.current = token;
    setAdminToken(token);
    setAuthStatus({
      configured: true,
      source,
      authenticated: true,
      username,
      loaded: true,
    });
  };

  const handleSignOut = async () => {
    const token = adminTokenRef.current;
    handleUnauthorized();
    if (token) {
      try {
        await fetch('/api/admin/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // Ignore
      }
    }
  };

  const handleQuickToggleStatus = async (tenant: TenantAdminRecord) => {
    const token = adminTokenRef.current;
    if (!token) return;
    const nextStatus = tenant.status === 'suspended' ? 'active' : 'suspended';
    setRowBusySlug(tenant.slug);
    try {
      const res = await fetch(`/api/admin/tenants/${encodeURIComponent(tenant.slug)}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: nextStatus,
          reason: nextStatus === 'suspended' ? 'Paused by system administrator' : '',
        }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = await res.json();
      if (res.ok && data.tenant) {
        setTenants((prev) =>
          prev.map((item) => (item.slug === tenant.slug ? (data.tenant as TenantAdminRecord) : item))
        );
        showToast(
          nextStatus === 'suspended'
            ? `${tenant.name} suspended immediately.`
            : `${tenant.name} reactivated.`
        );
      }
    } finally {
      setRowBusySlug(null);
    }
  };

  const summary = useMemo(() => {
    let activeCount = 0;
    let expiringSoonCount = 0;
    let expiredCount = 0;
    let suspendedCount = 0;
    for (const t of tenants) {
      if (t.effectiveStatus === 'suspended') {
        suspendedCount++;
      } else if (t.effectiveStatus === 'expired') {
        expiredCount++;
      } else {
        activeCount++;
        if (t.daysRemaining !== null && t.daysRemaining <= 14) {
          expiringSoonCount++;
        }
      }
    }
    return {
      total: tenants.length,
      activeCount,
      expiringSoonCount,
      expiredCount,
      suspendedCount,
      attentionCount: expiringSoonCount + expiredCount + suspendedCount,
    };
  }, [tenants]);

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenants.filter((t) => {
      if (section === 'attention') {
        const needsAttention =
          t.effectiveStatus === 'suspended' ||
          t.effectiveStatus === 'expired' ||
          (t.daysRemaining !== null && t.daysRemaining <= 14);
        if (!needsAttention) return false;
      } else if (statusFilter !== 'all') {
        if (statusFilter === 'active' && t.effectiveStatus !== 'active') return false;
        if (
          statusFilter === 'expiring' &&
          !(t.effectiveStatus === 'active' && t.daysRemaining !== null && t.daysRemaining <= 14)
        ) {
          return false;
        }
        if (statusFilter === 'expired' && t.effectiveStatus !== 'expired') return false;
        if (statusFilter === 'suspended' && t.effectiveStatus !== 'suspended') return false;
      }

      if (planFilter !== 'all' && t.plan !== planFilter) return false;

      if (q) {
        const staffNames = (t.staffUsers || []).map((u) => `${u.username} ${u.name}`).join(' ');
        const hay = `${t.name} ${t.slug} ${t.ownerName} ${t.ownerEmail} ${t.city} ${t.country} ${staffNames}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tenants, section, statusFilter, planFilter, searchQuery]);

  const selectedTenant = useMemo(
    () => tenants.find((t) => t.slug === selectedSlug) || null,
    [tenants, selectedSlug]
  );

  if (!adminToken) {
    return (
      <AdminAuthGate
        authStatus={authStatus}
        onAuthenticated={handleAuthenticated}
        onExit={onExit}
      />
    );
  }

  return (
    <div className="min-h-screen bg-bistro-cream text-bistro-ink flex flex-col lg:flex-row">
      {/* Left Navigation Sidebar (248px desktop) */}
      <aside className="lg:w-[248px] lg:shrink-0 bg-bistro-card border-b lg:border-b-0 lg:border-r border-bistro-border flex flex-col">
        <div className="px-5 h-16 border-b border-bistro-border flex items-center justify-between gap-2">
          <div className="flex flex-col">
            <DineLinkLogo className="h-6" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-bistro-muted mt-0.5">
              System Admin
            </span>
          </div>
          <button
            type="button"
            onClick={onExit}
            title="Return to restaurant view"
            className="lg:hidden px-2.5 py-1.5 rounded-lg border border-bistro-border text-xs font-semibold text-bistro-ink"
          >
            Exit
          </button>
        </div>

        <nav
          aria-label="System admin navigation"
          className="p-3 flex lg:flex-col gap-1 overflow-x-auto"
        >
          {[
            {
              id: 'tenants' as AdminSection,
              label: 'All Tenants',
              icon: 'domain',
              count: summary.total,
            },
            {
              id: 'onboard' as AdminSection,
              label: 'Onboard Tenant',
              icon: 'add_business',
              count: null,
            },
            {
              id: 'attention' as AdminSection,
              label: 'Expiring & Suspended',
              icon: 'warning',
              count: summary.attentionCount,
            },
          ].map((nav) => {
            const active = section === nav.id;
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => setSection(nav.id)}
                className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-bistro-sand text-bistro-terracotta'
                    : 'text-bistro-muted hover:text-bistro-ink hover:bg-bistro-sand/50'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {nav.icon}
                  </span>
                  {nav.label}
                </span>
                {nav.count !== null && (
                  <span className="tabular-nums text-[11px] font-bold text-bistro-muted">
                    {nav.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:flex flex-col gap-2 mt-auto p-4 border-t border-bistro-border">
          {authStatus.username && (
            <div className="px-2.5 py-2 rounded-lg bg-bistro-cream border border-bistro-border/80 flex items-center gap-2">
              <span className="material-symbols-outlined text-[16px] text-bistro-terracotta" aria-hidden="true">
                admin_panel_settings
              </span>
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wider font-semibold text-bistro-muted">
                  Signed In As
                </p>
                <p className="font-mono text-xs font-bold text-bistro-ink truncate">
                  {authStatus.username}
                </p>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={onExit}
            className="w-full px-3 py-2 rounded-lg border border-bistro-border bg-bistro-cream hover:bg-bistro-sand text-xs font-semibold text-bistro-ink inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              storefront
            </span>
            Restaurant Login
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full px-3 py-2 rounded-lg text-xs font-semibold text-bistro-muted hover:text-bistro-red-text transition-colors inline-flex items-center justify-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              logout
            </span>
            Sign Out Admin
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Action Bar */}
        <header className="bg-bistro-card border-b border-bistro-border px-6 h-16 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-editorial text-lg font-bold text-bistro-ink truncate">
              {section === 'onboard'
                ? 'Tenant Onboarding'
                : section === 'attention'
                  ? 'Expiring & Suspended Accounts'
                  : 'Tenant Control Dashboard'}
            </h1>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void fetchTenants()}
              disabled={loadingTenants}
              className="px-3 py-2 rounded-lg border border-bistro-border bg-bistro-card hover:bg-bistro-sand text-xs font-semibold text-bistro-ink inline-flex items-center gap-1.5 transition-colors"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                refresh
              </span>
              <span className="hidden sm:inline">{loadingTenants ? 'Syncing...' : 'Refresh'}</span>
            </button>
            {section !== 'onboard' && (
              <button
                type="button"
                onClick={() => setSection('onboard')}
                className="px-4 py-2 rounded-lg bg-bistro-terracotta hover:bg-bistro-terracotta-dark text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  add
                </span>
                Onboard Tenant
              </button>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              className="lg:hidden px-3 py-2 rounded-lg border border-bistro-border text-xs font-semibold text-bistro-muted hover:text-bistro-red-text"
            >
              Sign Out
            </button>
          </div>
        </header>

        {/* Body Content */}
        <main className="flex-1 p-6 max-w-7xl w-full mx-auto flex flex-col gap-6">
          {toast && (
            <div
              role="status"
              className="rounded-lg bg-bistro-green-bg border border-bistro-basil/25 px-4 py-2.5 text-xs font-semibold text-bistro-basil flex items-center justify-between gap-3"
            >
              <span>{toast}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-bistro-basil/80 hover:text-bistro-basil text-xs font-bold"
              >
                Dismiss
              </button>
            </div>
          )}

          {section === 'onboard' ? (
            <OnboardTenantForm
              adminToken={adminToken}
              onCancel={() => setSection('tenants')}
              onUnauthorized={handleUnauthorized}
              onCreated={(created) => {
                setTenants((prev) => [created, ...prev]);
                setSection('tenants');
                setSelectedSlug(created.slug);
                showToast(`Onboarded ${created.name} (/r/${created.slug}) successfully.`);
              }}
            />
          ) : (
            <>
              {/* 4 Flat Single-Elevation KPI Metric Blocks */}
              <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-bistro-card border border-bistro-border rounded-xl p-4">
                  <p className="text-xs font-semibold text-bistro-muted">Total Tenants</p>
                  <p className="text-2xl font-bold tabular-nums text-bistro-ink mt-1">
                    {summary.total}
                  </p>
                  <p className="text-[11px] text-bistro-muted mt-1">
                    Isolated restaurant workspaces
                  </p>
                </div>

                <div className="bg-bistro-card border border-bistro-border rounded-xl p-4">
                  <p className="text-xs font-semibold text-bistro-muted">Active Live</p>
                  <p className="text-2xl font-bold tabular-nums text-bistro-basil mt-1">
                    {summary.activeCount}
                  </p>
                  <p className="text-[11px] text-bistro-muted mt-1">
                    Serving QR menus &amp; orders
                  </p>
                </div>

                <div className="bg-bistro-card border border-bistro-border rounded-xl p-4">
                  <p className="text-xs font-semibold text-bistro-muted">
                    Expiring (≤14d) / Expired
                  </p>
                  <p className="text-2xl font-bold tabular-nums text-bistro-saffron mt-1">
                    {summary.expiringSoonCount}{' '}
                    <span className="text-sm font-semibold text-bistro-red-text">
                      / {summary.expiredCount}
                    </span>
                  </p>
                  <p className="text-[11px] text-bistro-muted mt-1">
                    Renewal or grace action needed
                  </p>
                </div>

                <div className="bg-bistro-card border border-bistro-border rounded-xl p-4">
                  <p className="text-xs font-semibold text-bistro-muted">Suspended</p>
                  <p className="text-2xl font-bold tabular-nums text-bistro-red-text mt-1">
                    {summary.suspendedCount}
                  </p>
                  <p className="text-[11px] text-bistro-muted mt-1">
                    Blocked from diner &amp; staff login
                  </p>
                </div>
              </section>

              {/* Filter & Search Toolbar */}
              <section className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <span
                    className="material-symbols-outlined text-[18px] text-bistro-muted absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  >
                    search
                  </span>
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search restaurant, /r/slug, username, owner, or city..."
                    className="w-full rounded-lg border border-bistro-border bg-bistro-card pl-9 pr-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {section === 'tenants' && (
                    <div className="inline-flex rounded-lg border border-bistro-border bg-bistro-card p-0.5">
                      {(
                        [
                          { id: 'all', label: 'All' },
                          { id: 'active', label: 'Active' },
                          { id: 'expiring', label: 'Expiring' },
                          { id: 'expired', label: 'Expired' },
                          { id: 'suspended', label: 'Suspended' },
                        ] as { id: StatusFilter; label: string }[]
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setStatusFilter(f.id)}
                          className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                            statusFilter === f.id
                              ? 'bg-bistro-sand text-bistro-terracotta'
                              : 'text-bistro-muted hover:text-bistro-ink'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <select
                    aria-label="Filter by plan"
                    value={planFilter}
                    onChange={(e) => setPlanFilter(e.target.value as 'all' | TenantPlan)}
                    className="rounded-lg border border-bistro-border bg-bistro-card px-3 py-2 text-xs font-semibold text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                  >
                    <option value="all">All Plans</option>
                    <option value="trial">Trial</option>
                    <option value="starter">Starter</option>
                    <option value="pro">Pro</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </div>
              </section>

              {/* High-Density Tenant Control Table */}
              <section className="bg-bistro-card border border-bistro-border rounded-xl overflow-hidden">
                {loadingTenants && tenants.length === 0 ? (
                  <div className="p-10 text-center text-xs text-bistro-muted">
                    Loading restaurant tenants...
                  </div>
                ) : filteredTenants.length === 0 ? (
                  <div className="p-10 text-center flex flex-col items-center gap-3">
                    <p className="text-sm font-semibold text-bistro-ink">
                      {section === 'attention'
                        ? 'All tenants are healthy and within their active subscription window.'
                        : 'No matching tenants found.'}
                    </p>
                    {section !== 'attention' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setStatusFilter('all');
                          setPlanFilter('all');
                        }}
                        className="px-3.5 py-1.5 rounded-lg border border-bistro-border text-xs font-semibold text-bistro-ink hover:bg-bistro-sand"
                      >
                        Reset Filters
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-bistro-border bg-bistro-sand/60 text-[11px] font-bold uppercase tracking-wider text-bistro-muted">
                          <th className="py-3 px-4">Restaurant</th>
                          <th className="py-3 px-4">Owner &amp; Location</th>
                          <th className="py-3 px-4">Plan &amp; Usage</th>
                          <th className="py-3 px-4">Subscription Expiry</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Controls</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-bistro-border/70 text-xs">
                        {filteredTenants.map((tenant) => {
                          const expiry = formatExpiryLabel(tenant);
                          const isSuspended = tenant.effectiveStatus === 'suspended';
                          const isExpired = tenant.effectiveStatus === 'expired';
                          const isExpiringSoon =
                            tenant.effectiveStatus === 'active' &&
                            tenant.daysRemaining !== null &&
                            tenant.daysRemaining <= 14;

                          const statusInfo = isSuspended
                            ? { text: 'Suspended', icon: 'block', cls: 'text-bistro-red-text' }
                            : isExpired
                              ? { text: 'Expired', icon: 'event_busy', cls: 'text-bistro-red-text' }
                              : isExpiringSoon
                                ? {
                                    text: 'Expiring Soon',
                                    icon: 'schedule',
                                    cls: 'text-bistro-saffron',
                                  }
                                : { text: 'Active', icon: 'check_circle', cls: 'text-bistro-basil' };

                          return (
                            <tr
                              key={tenant.slug}
                              className="hover:bg-bistro-cream/70 transition-colors"
                            >
                              <td className="py-3.5 px-4 align-top">
                                <button
                                  type="button"
                                  onClick={() => setSelectedSlug(tenant.slug)}
                                  className="text-left group"
                                >
                                  <p className="font-bold text-sm text-bistro-ink group-hover:text-bistro-terracotta transition-colors">
                                    {tenant.name}
                                  </p>
                                  <p className="font-mono text-[11px] text-bistro-muted mt-0.5">
                                    /r/{tenant.slug} · {tenant.currencySymbol}
                                  </p>
                                </button>
                              </td>

                              <td className="py-3.5 px-4 align-top">
                                <p className="font-semibold text-bistro-ink">
                                  {tenant.ownerName || 'Unassigned'}
                                </p>
                                <p className="text-[11px] text-bistro-muted mt-0.5">
                                  {[tenant.ownerEmail, tenant.city, tenant.country]
                                    .filter(Boolean)
                                    .join(' · ') || 'No contact details'}
                                </p>
                              </td>

                              <td className="py-3.5 px-4 align-top tabular-nums">
                                <p className="font-semibold text-bistro-ink capitalize">
                                  {tenant.plan} · {tenant.billingCycle}
                                </p>
                                <p className="text-[11px] text-bistro-muted mt-0.5">
                                  {tenant.metrics.zonesCount}/{tenant.maxZones} zones ·{' '}
                                  {tenant.metrics.tablesCount}/{tenant.maxTables} tables ·{' '}
                                  {tenant.metrics.totalOrdersCount} orders
                                </p>
                              </td>

                              <td className="py-3.5 px-4 align-top tabular-nums">
                                <p className="font-semibold text-bistro-ink">{expiry.primary}</p>
                                <p className={`text-[11px] mt-0.5 font-medium ${expiry.tone}`}>
                                  {expiry.secondary}
                                </p>
                              </td>

                              <td className="py-3.5 px-4 align-top">
                                <span
                                  className={`inline-flex items-center gap-1 font-bold ${statusInfo.cls}`}
                                >
                                  <span
                                    className="material-symbols-outlined text-[15px]"
                                    aria-hidden="true"
                                  >
                                    {statusInfo.icon}
                                  </span>
                                  {statusInfo.text}
                                </span>
                                {isSuspended && tenant.suspendedReason && (
                                  <p className="text-[11px] text-bistro-muted mt-0.5 max-w-[180px] truncate">
                                    {tenant.suspendedReason}
                                  </p>
                                )}
                              </td>

                              <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={rowBusySlug === tenant.slug}
                                    onClick={() => void handleQuickToggleStatus(tenant)}
                                    className={`px-2.5 py-1.5 rounded-md border text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                                      tenant.status === 'suspended'
                                        ? 'border-bistro-basil/40 text-bistro-basil hover:bg-bistro-green-bg'
                                        : 'border-bistro-border text-bistro-muted hover:text-bistro-red-text hover:border-bistro-red-text/40'
                                    }`}
                                  >
                                    {rowBusySlug === tenant.slug
                                      ? '...'
                                      : tenant.status === 'suspended'
                                        ? 'Activate'
                                        : 'Suspend'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedSlug(tenant.slug)}
                                    className="px-3 py-1.5 rounded-md bg-bistro-sand hover:bg-bistro-border/60 border border-bistro-border text-[11px] font-bold text-bistro-ink transition-colors"
                                  >
                                    Manage
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </main>
      </div>

      {/* Full Tenant Inspector & Control Slide-Over */}
      {selectedTenant && (
        <TenantControlDrawer
          tenant={selectedTenant}
          adminToken={adminToken}
          onClose={() => setSelectedSlug(null)}
          onUnauthorized={handleUnauthorized}
          onUpdated={(updated, msg) => {
            setTenants((prev) => prev.map((t) => (t.slug === updated.slug ? updated : t)));
            if (msg) showToast(msg);
          }}
          onDeleted={(deletedSlug) => {
            setTenants((prev) => prev.filter((t) => t.slug !== deletedSlug));
            setSelectedSlug(null);
            showToast(`Tenant /r/${deletedSlug} permanently deleted.`);
          }}
          onImpersonate={(slug, token, user) => {
            impersonateTenantSession(slug, token, user);
          }}
          onOpenGuestQr={(qrToken) => {
            void openEncryptedQr(qrToken);
          }}
        />
      )}
    </div>
  );
};
