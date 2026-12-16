import React, { useEffect, useState } from 'react';
import {
  StaffUserRole,
  StaffUserSummary,
  TenantAdminRecord,
  TenantBillingCycle,
  TenantPlan,
} from '../../types';

interface TenantControlDrawerProps {
  tenant: TenantAdminRecord;
  adminToken: string;
  onClose: () => void;
  onUpdated: (tenant: TenantAdminRecord, message?: string) => void;
  onDeleted: (slug: string) => void;
  onImpersonate: (slug: string, staffToken: string, user?: StaffUserSummary | null) => void;
  onOpenGuestQr: (qrToken: string) => void;
  onUnauthorized: () => void;
}

function timestampToDateInput(ts: number | null | undefined): string {
  if (!ts || ts <= 0) return '';
  return new Date(ts).toISOString().slice(0, 10);
}

function formatDateShort(ts: number | null | undefined): string {
  if (!ts || ts <= 0) return 'Never expires';
  return new Date(ts).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export const TenantControlDrawer: React.FC<TenantControlDrawerProps> = ({
  tenant,
  adminToken,
  onClose,
  onUpdated,
  onDeleted,
  onImpersonate,
  onOpenGuestQr,
  onUnauthorized,
}) => {
  const [name, setName] = useState(tenant.name);
  const [tagline, setTagline] = useState(tenant.tagline || '');
  const [currencySymbol, setCurrencySymbol] = useState(tenant.currencySymbol);
  const [ownerName, setOwnerName] = useState(tenant.ownerName || '');
  const [ownerEmail, setOwnerEmail] = useState(tenant.ownerEmail || '');
  const [ownerPhone, setOwnerPhone] = useState(tenant.ownerPhone || '');
  const [city, setCity] = useState(tenant.city || '');
  const [country, setCountry] = useState(tenant.country || '');
  const [address, setAddress] = useState(tenant.address || '');
  const [taxId, setTaxId] = useState(tenant.taxId || '');
  const [plan, setPlan] = useState<TenantPlan>(tenant.plan);
  const [billingCycle, setBillingCycle] = useState<TenantBillingCycle>(tenant.billingCycle);
  const [neverExpires, setNeverExpires] = useState(!tenant.expiresAt);
  const [expiryDate, setExpiryDate] = useState(() => timestampToDateInput(tenant.expiresAt));
  const [maxZones, setMaxZones] = useState(tenant.maxZones);
  const [maxTables, setMaxTables] = useState(tenant.maxTables);
  const [notes, setNotes] = useState(tenant.notes || '');

  const [suspendReason, setSuspendReason] = useState(tenant.suspendedReason || '');
  const [newPasscode, setNewPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);

  // Mapped Staff Users state
  const [staffUsers, setStaffUsers] = useState<StaffUserSummary[]>(tenant.staffUsers || []);
  const [newUserName, setNewUserName] = useState('');
  const [newUserUsername, setNewUserUsername] = useState('');
  const [newUserRole, setNewUserRole] = useState<StaffUserRole>('manager');
  const [newUserPassword, setNewUserPassword] = useState('');

  const [confirmReset, setConfirmReset] = useState(false);
  const [deleteSlugConfirm, setDeleteSlugConfirm] = useState('');
  const [showDeleteBox, setShowDeleteBox] = useState(false);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setName(tenant.name);
    setTagline(tenant.tagline || '');
    setCurrencySymbol(tenant.currencySymbol);
    setOwnerName(tenant.ownerName || '');
    setOwnerEmail(tenant.ownerEmail || '');
    setOwnerPhone(tenant.ownerPhone || '');
    setCity(tenant.city || '');
    setCountry(tenant.country || '');
    setAddress(tenant.address || '');
    setTaxId(tenant.taxId || '');
    setPlan(tenant.plan);
    setBillingCycle(tenant.billingCycle);
    setNeverExpires(!tenant.expiresAt);
    setExpiryDate(timestampToDateInput(tenant.expiresAt));
    setMaxZones(tenant.maxZones);
    setMaxTables(tenant.maxTables);
    setNotes(tenant.notes || '');
    setSuspendReason(tenant.suspendedReason || '');
    setStaffUsers(tenant.staffUsers || []);
    setNewUserName('');
    setNewUserUsername('');
    setNewUserRole('manager');
    setNewUserPassword('');
    setNewPasscode('');
    setConfirmReset(false);
    setShowDeleteBox(false);
    setDeleteSlugConfirm('');
    setFeedback(null);
  }, [tenant]);

  const adminFetch = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers || {});
    headers.set('Authorization', `Bearer ${adminToken}`);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const res = await fetch(url, { ...init, headers });
    if (res.status === 401) {
      onUnauthorized();
      throw new Error('UNAUTHORIZED');
    }
    return res;
  };

  const handleToggleStatus = async (targetStatus: 'active' | 'suspended') => {
    setFeedback(null);
    setBusyAction('status');
    try {
      const res = await adminFetch(`/api/admin/tenants/${encodeURIComponent(tenant.slug)}/status`, {
        method: 'POST',
        body: JSON.stringify({
          status: targetStatus,
          reason: targetStatus === 'suspended' ? suspendReason.trim() : '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.tenant) {
        setFeedback({ type: 'err', text: data.error || 'Could not update status.' });
      } else {
        const msg =
          targetStatus === 'suspended'
            ? `${tenant.name} suspended — live sessions disconnected.`
            : `${tenant.name} reactivated.`;
        setFeedback({ type: 'ok', text: msg });
        onUpdated(data.tenant as TenantAdminRecord, msg);
      }
    } catch (err) {
      if ((err as Error).message !== 'UNAUTHORIZED') {
        setFeedback({ type: 'err', text: 'Network error updating tenant status.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleQuickExtend = async (addDays: number | null) => {
    setFeedback(null);
    setBusyAction('extend');
    try {
      let nextExpiresAt: number | null = null;
      if (addDays !== null) {
        const base =
          tenant.expiresAt && tenant.expiresAt > Date.now() ? tenant.expiresAt : Date.now();
        nextExpiresAt = base + addDays * 24 * 60 * 60 * 1000;
      }
      const res = await adminFetch(`/api/admin/tenants/${encodeURIComponent(tenant.slug)}`, {
        method: 'PUT',
        body: JSON.stringify({ expiresAt: nextExpiresAt }),
      });
      const data = await res.json();
      if (!res.ok || !data.tenant) {
        setFeedback({ type: 'err', text: data.error || 'Could not update expiry.' });
      } else {
        const msg =
          addDays === null
            ? 'Subscription set to never expire.'
            : `Subscription extended by +${addDays} days.`;
        setFeedback({ type: 'ok', text: msg });
        onUpdated(data.tenant as TenantAdminRecord, msg);
      }
    } catch (err) {
      if ((err as Error).message !== 'UNAUTHORIZED') {
        setFeedback({ type: 'err', text: 'Network error updating expiry.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    let nextExpiresAt: number | null = null;
    if (!neverExpires && expiryDate) {
      const parsed = new Date(`${expiryDate}T23:59:59`).getTime();
      if (!Number.isFinite(parsed)) {
        setFeedback({ type: 'err', text: 'Invalid expiry date.' });
        return;
      }
      nextExpiresAt = parsed;
    }

    setBusyAction('save');
    try {
      const res = await adminFetch(`/api/admin/tenants/${encodeURIComponent(tenant.slug)}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: name.trim(),
          tagline: tagline.trim(),
          currencySymbol,
          ownerName: ownerName.trim(),
          ownerEmail: ownerEmail.trim(),
          ownerPhone: ownerPhone.trim(),
          city: city.trim(),
          country: country.trim(),
          address: address.trim(),
          taxId: taxId.trim(),
          plan,
          billingCycle,
          expiresAt: nextExpiresAt,
          maxZones: Math.max(1, Number(maxZones) || 1),
          maxTables: Math.max(1, Number(maxTables) || 1),
          notes: notes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.tenant) {
        setFeedback({ type: 'err', text: data.error || 'Could not save changes.' });
      } else {
        const msg = 'Tenant profile & subscription saved.';
        setFeedback({ type: 'ok', text: msg });
        onUpdated(data.tenant as TenantAdminRecord, msg);
      }
    } catch (err) {
      if ((err as Error).message !== 'UNAUTHORIZED') {
        setFeedback({ type: 'err', text: 'Network error saving tenant changes.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const trimmed = newPasscode.trim();
    if (trimmed.length < 6) {
      setFeedback({ type: 'err', text: 'New owner password must be at least 6 characters.' });
      return;
    }
    setBusyAction('passcode');
    try {
      const res = await adminFetch(
        `/api/admin/tenants/${encodeURIComponent(tenant.slug)}/passcode`,
        {
          method: 'POST',
          body: JSON.stringify({ passcode: trimmed }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.tenant) {
        setFeedback({ type: 'err', text: data.error || 'Could not reset owner password.' });
      } else {
        setNewPasscode('');
        const msg = 'Primary owner password updated & existing staff sessions revoked.';
        setFeedback({ type: 'ok', text: msg });
        onUpdated(data.tenant as TenantAdminRecord, msg);
      }
    } catch (err) {
      if ((err as Error).message !== 'UNAUTHORIZED') {
        setFeedback({ type: 'err', text: 'Network error resetting password.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleImpersonate = async () => {
    setFeedback(null);
    setBusyAction('impersonate');
    try {
      const res = await adminFetch(
        `/api/admin/tenants/${encodeURIComponent(tenant.slug)}/impersonate`,
        { method: 'POST' }
      );
      const data = await res.json();
      if (!res.ok || !data.token) {
        setFeedback({ type: 'err', text: data.error || 'Could not open staff workspace.' });
        setBusyAction(null);
        return;
      }
      onImpersonate(tenant.slug, data.token as string, (data.user as StaffUserSummary) || null);
    } catch (err) {
      if ((err as Error).message !== 'UNAUTHORIZED') {
        setFeedback({ type: 'err', text: 'Network error launching staff workspace.' });
      }
      setBusyAction(null);
    }
  };

  const handleOpenEncryptedGuestMenu = async () => {
    setFeedback(null);
    setBusyAction('preview-qr');
    try {
      const res = await adminFetch(
        `/api/admin/tenants/${encodeURIComponent(tenant.slug)}/preview-qr`,
        { method: 'POST' }
      );
      const data = await res.json();
      if (!res.ok || !data.token) {
        setFeedback({ type: 'err', text: data.error || 'Could not mint encrypted guest QR.' });
        setBusyAction(null);
        return;
      }
      onOpenGuestQr(data.token as string);
    } catch (err) {
      if ((err as Error).message !== 'UNAUTHORIZED') {
        setFeedback({ type: 'err', text: 'Network error opening guest menu.' });
      }
      setBusyAction(null);
    }
  };

  const handleAddStaffUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanUsername = newUserUsername.trim().toLowerCase();
    if (
      !/^[a-z0-9][a-z0-9._@-]{2,63}$/.test(cleanUsername) ||
      newUserName.trim().length < 2 ||
      newUserPassword.trim().length < 6
    ) {
      setFeedback({
        type: 'err',
        text: 'Enter full name, valid username (min 3 chars), and password (min 6 chars).',
      });
      return;
    }
    setBusyAction('add-user');
    try {
      const res = await adminFetch(
        `/api/admin/tenants/${encodeURIComponent(tenant.slug)}/users`,
        {
          method: 'POST',
          body: JSON.stringify({
            name: newUserName.trim(),
            username: cleanUsername,
            role: newUserRole,
            password: newUserPassword.trim(),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.user) {
        setFeedback({ type: 'err', text: data.error || 'Could not add staff user.' });
      } else {
        const created = data.user as StaffUserSummary;
        const nextUsers = [...staffUsers, created];
        setStaffUsers(nextUsers);
        setNewUserName('');
        setNewUserUsername('');
        setNewUserPassword('');
        const msg = `Mapped username "${created.username}" exclusively to ${tenant.name}.`;
        setFeedback({ type: 'ok', text: msg });
        onUpdated({ ...tenant, staffUsers: nextUsers }, msg);
      }
    } catch (err) {
      if ((err as Error).message !== 'UNAUTHORIZED') {
        setFeedback({ type: 'err', text: 'Network error adding staff user.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteStaffUser = async (userId: string) => {
    setFeedback(null);
    setBusyAction(`del-user-${userId}`);
    try {
      const res = await adminFetch(
        `/api/admin/tenants/${encodeURIComponent(tenant.slug)}/users/${encodeURIComponent(userId)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Could not remove staff user.' });
      } else {
        const nextUsers = staffUsers.filter((u) => u.id !== userId);
        setStaffUsers(nextUsers);
        const msg = 'Staff user removed & active sessions revoked.';
        setFeedback({ type: 'ok', text: msg });
        onUpdated({ ...tenant, staffUsers: nextUsers }, msg);
      }
    } catch (err) {
      if ((err as Error).message !== 'UNAUTHORIZED') {
        setFeedback({ type: 'err', text: 'Network error removing staff user.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetData = async () => {
    setFeedback(null);
    setBusyAction('reset');
    try {
      const res = await adminFetch(`/api/admin/tenants/${encodeURIComponent(tenant.slug)}/reset`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok || !data.tenant) {
        setFeedback({ type: 'err', text: data.error || 'Could not reset tenant data.' });
      } else {
        setConfirmReset(false);
        const msg = 'Tenant menu, orders, and pings reset to starter template.';
        setFeedback({ type: 'ok', text: msg });
        onUpdated(data.tenant as TenantAdminRecord, msg);
      }
    } catch (err) {
      if ((err as Error).message !== 'UNAUTHORIZED') {
        setFeedback({ type: 'err', text: 'Network error resetting tenant data.' });
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteTenant = async () => {
    if (deleteSlugConfirm.trim() !== tenant.slug) {
      setFeedback({ type: 'err', text: `Type "${tenant.slug}" exactly to confirm deletion.` });
      return;
    }
    setFeedback(null);
    setBusyAction('delete');
    try {
      const res = await adminFetch(`/api/admin/tenants/${encodeURIComponent(tenant.slug)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Could not delete tenant.' });
        setBusyAction(null);
        return;
      }
      onDeleted(tenant.slug);
    } catch (err) {
      if ((err as Error).message !== 'UNAUTHORIZED') {
        setFeedback({ type: 'err', text: 'Network error deleting tenant.' });
      }
      setBusyAction(null);
    }
  };

  const statusMeta =
    tenant.effectiveStatus === 'suspended'
      ? { label: 'Suspended', color: 'text-bistro-red-text', icon: 'block' }
      : tenant.effectiveStatus === 'expired'
        ? { label: 'Expired', color: 'text-bistro-red-text', icon: 'event_busy' }
        : tenant.daysRemaining !== null && tenant.daysRemaining <= 14
          ? {
              label: `Expiring in ${tenant.daysRemaining}d`,
              color: 'text-bistro-saffron',
              icon: 'schedule',
            }
          : { label: 'Active', color: 'text-bistro-basil', icon: 'check_circle' };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 flex justify-end"
      onClick={onClose}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Manage ${tenant.name}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-bistro-cream border-l border-bistro-border h-full flex flex-col overflow-hidden"
      >
        {/* Drawer Header */}
        <div className="bg-bistro-card border-b border-bistro-border px-6 py-4 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="font-editorial text-xl font-bold text-bistro-ink truncate">
                {tenant.name}
              </h2>
              <span className={`inline-flex items-center gap-1 text-xs font-bold ${statusMeta.color}`}>
                <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                  {statusMeta.icon}
                </span>
                {statusMeta.label}
              </span>
            </div>
            <p className="font-mono text-xs text-bistro-muted mt-0.5">
              /r/{tenant.slug} · {tenant.plan.toUpperCase()} · {tenant.billingCycle} · Expiry:{' '}
              {formatDateShort(tenant.expiresAt)}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close tenant control panel"
            className="w-8 h-8 rounded-lg border border-bistro-border bg-bistro-sand hover:bg-bistro-border/60 flex items-center justify-center text-bistro-ink shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 flex flex-col gap-5">
          {feedback && (
            <div
              role="status"
              className={`rounded-lg px-3.5 py-2.5 text-xs font-semibold border ${
                feedback.type === 'ok'
                  ? 'bg-bistro-green-bg border-bistro-basil/25 text-bistro-basil'
                  : 'bg-bistro-red-bg border-bistro-red-text/25 text-bistro-red-text'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Quick Workspace Launch Row */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={busyAction !== null || tenant.effectiveStatus !== 'active'}
              onClick={handleImpersonate}
              className="px-4 py-2 rounded-lg bg-bistro-terracotta hover:bg-bistro-terracotta-dark disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                login
              </span>
              {busyAction === 'impersonate' ? 'Launching...' : 'Open Staff Workspace'}
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleOpenEncryptedGuestMenu}
              className="px-3.5 py-2 rounded-lg border border-bistro-border bg-bistro-card hover:bg-bistro-sand disabled:opacity-50 text-xs font-semibold text-bistro-ink inline-flex items-center gap-1.5 transition-colors"
            >
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                qr_code_2
              </span>
              {busyAction === 'preview-qr' ? 'Encrypting QR...' : 'Open Encrypted Guest QR'}
            </button>
          </div>

          {/* Live Tenant Usage Metrics */}
          <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="bg-bistro-card border border-bistro-border rounded-lg p-3.5">
              <p className="text-[11px] font-semibold text-bistro-muted">Zones / Limit</p>
              <p className="text-lg font-bold tabular-nums text-bistro-ink mt-0.5">
                {tenant.metrics.zonesCount}{' '}
                <span className="text-xs font-normal text-bistro-muted">/ {tenant.maxZones}</span>
              </p>
            </div>
            <div className="bg-bistro-card border border-bistro-border rounded-lg p-3.5">
              <p className="text-[11px] font-semibold text-bistro-muted">Tables / Limit</p>
              <p className="text-lg font-bold tabular-nums text-bistro-ink mt-0.5">
                {tenant.metrics.tablesCount}{' '}
                <span className="text-xs font-normal text-bistro-muted">/ {tenant.maxTables}</span>
              </p>
            </div>
            <div className="bg-bistro-card border border-bistro-border rounded-lg p-3.5">
              <p className="text-[11px] font-semibold text-bistro-muted">Menu Items</p>
              <p className="text-lg font-bold tabular-nums text-bistro-ink mt-0.5">
                {tenant.metrics.menuItemsCount}
              </p>
            </div>
            <div className="bg-bistro-card border border-bistro-border rounded-lg p-3.5">
              <p className="text-[11px] font-semibold text-bistro-muted">Live Pings</p>
              <p className="text-lg font-bold tabular-nums text-bistro-ink mt-0.5">
                {tenant.metrics.activePingsCount}
              </p>
            </div>
            <div className="bg-bistro-card border border-bistro-border rounded-lg p-3.5">
              <p className="text-[11px] font-semibold text-bistro-muted">Orders (Unpaid)</p>
              <p className="text-lg font-bold tabular-nums text-bistro-ink mt-0.5">
                {tenant.metrics.totalOrdersCount}{' '}
                <span className="text-xs font-normal text-bistro-muted">
                  ({tenant.metrics.unpaidOrdersCount})
                </span>
              </p>
            </div>
            <div className="bg-bistro-card border border-bistro-border rounded-lg p-3.5">
              <p className="text-[11px] font-semibold text-bistro-muted">Recorded Revenue</p>
              <p className="text-lg font-bold tabular-nums text-bistro-ink mt-0.5">
                {tenant.currencySymbol}
                {tenant.metrics.totalRevenue.toLocaleString()}
              </p>
            </div>
          </section>

          {/* Activation & Suspension Control */}
          <section className="bg-bistro-card border border-bistro-border rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h3 className="text-sm font-bold text-bistro-ink">Activation & Access Control</h3>
                <p className="text-xs text-bistro-muted mt-0.5">
                  Suspending immediately revokes staff tokens and disconnects active QR menus &amp; Counter Boards.
                </p>
              </div>
              {tenant.status === 'suspended' ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => handleToggleStatus('active')}
                  className="px-4 py-2 rounded-lg bg-bistro-basil hover:opacity-90 disabled:opacity-50 text-white text-xs font-semibold transition-opacity"
                >
                  {busyAction === 'status' ? 'Updating...' : 'Activate Tenant'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => handleToggleStatus('suspended')}
                  className="px-4 py-2 rounded-lg bg-bistro-red-text hover:opacity-90 disabled:opacity-50 text-white text-xs font-semibold transition-opacity"
                >
                  {busyAction === 'status' ? 'Updating...' : 'Suspend Tenant'}
                </button>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="dr-suspend-reason" className="text-[11px] font-semibold text-bistro-muted">
                Suspension Reason (shown on paused venue screen)
              </label>
              <input
                id="dr-suspend-reason"
                type="text"
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="e.g., Pending subscription renewal invoice #INV-204"
                className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
              />
            </div>
          </section>

          {/* Quick Expiry Extension Bar */}
          <section className="bg-bistro-card border border-bistro-border rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-sm font-bold text-bistro-ink">Quick Expiry Extension</h3>
                <p className="text-xs text-bistro-muted mt-0.5 tabular-nums">
                  Current expiry: <strong className="text-bistro-ink">{formatDateShort(tenant.expiresAt)}</strong>
                  {tenant.daysRemaining !== null
                    ? tenant.daysRemaining < 0
                      ? ` (${Math.abs(tenant.daysRemaining)}d overdue)`
                      : ` (${tenant.daysRemaining}d left)`
                    : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { label: '+7 Days', days: 7 },
                { label: '+30 Days', days: 30 },
                { label: '+90 Days', days: 90 },
                { label: '+1 Year', days: 365 },
                { label: 'Never Expires', days: null },
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => handleQuickExtend(btn.days)}
                  className="px-3 py-1.5 rounded-lg border border-bistro-border bg-bistro-sand hover:bg-bistro-border/60 disabled:opacity-50 text-xs font-semibold text-bistro-ink transition-colors"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </section>

          {/* Full Profile, Subscription & Quota Editor */}
          <form
            onSubmit={handleSaveProfile}
            className="bg-bistro-card border border-bistro-border rounded-xl p-4 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between border-b border-bistro-border/70 pb-2.5">
              <h3 className="text-sm font-bold text-bistro-ink">
                Tenant Details, Subscription &amp; Quotas
              </h3>
              <button
                type="submit"
                disabled={busyAction !== null}
                className="px-4 py-1.5 rounded-lg bg-bistro-ink hover:bg-bistro-terracotta disabled:opacity-50 text-white text-xs font-semibold transition-colors"
              >
                {busyAction === 'save' ? 'Saving...' : 'Save Changes'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Business Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Currency</label>
                <select
                  value={currencySymbol}
                  onChange={(e) => setCurrencySymbol(e.target.value)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs font-semibold text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                >
                  <option value="₹">₹ INR</option>
                  <option value="$">$ USD</option>
                  <option value="€">€ EUR</option>
                  <option value="£">£ GBP</option>
                  <option value="AED">AED</option>
                  <option value="SAR">SAR</option>
                </select>
              </div>
              <div className="sm:col-span-2 flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Tagline</label>
                <input
                  type="text"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Plan</label>
                <select
                  value={plan}
                  onChange={(e) => setPlan(e.target.value as TenantPlan)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs font-semibold text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                >
                  <option value="trial">Trial</option>
                  <option value="starter">Starter</option>
                  <option value="pro">Pro</option>
                  <option value="enterprise">Enterprise</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Billing Cycle</label>
                <select
                  value={billingCycle}
                  onChange={(e) => setBillingCycle(e.target.value as TenantBillingCycle)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                >
                  <option value="monthly">Monthly</option>
                  <option value="annual">Annual</option>
                  <option value="custom">Custom</option>
                </select>
              </div>

              <div className="sm:col-span-2 flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-bistro-muted">
                    Custom Expiry Date
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-bistro-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={neverExpires}
                      onChange={(e) => setNeverExpires(e.target.checked)}
                      className="accent-bistro-terracotta"
                    />
                    Never expires
                  </label>
                </div>
                <input
                  type="date"
                  disabled={neverExpires}
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs tabular-nums text-bistro-ink disabled:opacity-50 focus:border-bistro-terracotta focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Max Zones</label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={maxZones}
                  onChange={(e) => setMaxZones(Number(e.target.value))}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs tabular-nums text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Max Tables</label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={maxTables}
                  onChange={(e) => setMaxTables(Number(e.target.value))}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs tabular-nums text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Owner Name</label>
                <input
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Owner Email</label>
                <input
                  type="email"
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Phone</label>
                <input
                  type="tel"
                  value={ownerPhone}
                  onChange={(e) => setOwnerPhone(e.target.value)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Tax / GST ID</label>
                <input
                  type="text"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">City</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Country</label>
                <input
                  type="text"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2 flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Address</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2 flex flex-col gap-1">
                <label className="text-[11px] font-semibold text-bistro-muted">Internal Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none resize-none"
                />
              </div>
            </div>
          </form>

          {/* Mapped Staff Users for this Tenant */}
          <section className="bg-bistro-card border border-bistro-border rounded-xl p-4 flex flex-col gap-3">
            <div>
              <h3 className="text-sm font-bold text-bistro-ink">
                Restaurant Login Accounts ({staffUsers.length})
              </h3>
              <p className="text-xs text-bistro-muted mt-0.5">
                Each username maps exclusively to <strong className="text-bistro-ink">{tenant.name}</strong>. Signing in loads only this restaurant&apos;s workspace and encrypted QRs.
              </p>
            </div>

            {staffUsers.length > 0 && (
              <div className="divide-y divide-bistro-border/60 rounded-lg border border-bistro-border bg-bistro-cream overflow-hidden">
                {staffUsers.map((u) => (
                  <div key={u.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-bistro-ink truncate">
                        {u.name}{' '}
                        <span className="font-normal text-bistro-muted capitalize">· {u.role}</span>
                      </p>
                      <p className="font-mono text-[11px] text-bistro-muted truncate">
                        {u.username}
                        {u.email && u.email !== u.username ? ` · ${u.email}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleDeleteStaffUser(u.id)}
                      className="px-2 py-1 rounded text-[11px] font-semibold text-bistro-red-text hover:bg-bistro-red-bg disabled:opacity-50 shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleAddStaffUser} className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <input
                type="text"
                value={newUserName}
                onChange={(e) => setNewUserName(e.target.value)}
                placeholder="Staff full name"
                className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
              />
              <input
                type="text"
                autoCapitalize="none"
                spellCheck={false}
                value={newUserUsername}
                onChange={(e) => setNewUserUsername(e.target.value)}
                placeholder="Username (e.g., spice_cashier)"
                className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
              />
              <select
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value as StaffUserRole)}
                className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs font-semibold text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
              >
                <option value="owner">Owner</option>
                <option value="manager">Manager</option>
                <option value="staff">Counter Staff</option>
              </select>
              <div className="flex gap-2">
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  placeholder="Password (min 6)"
                  className="flex-1 min-w-0 rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="px-3 py-2 rounded-lg bg-bistro-ink hover:bg-bistro-terracotta disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                >
                  {busyAction === 'add-user' ? '...' : '+ Add'}
                </button>
              </div>
            </form>
          </section>

          {/* Reset Primary Owner Password */}
          <form
            onSubmit={handleResetPasscode}
            className="bg-bistro-card border border-bistro-border rounded-xl p-4 flex flex-col gap-3"
          >
            <div>
              <h3 className="text-sm font-bold text-bistro-ink">Reset Primary Owner Password</h3>
              <p className="text-xs text-bistro-muted mt-0.5">
                Current status:{' '}
                <strong className="text-bistro-ink">
                  {tenant.metrics.hasStaffPasscode ? 'Configured' : 'Awaiting first-login setup'}
                </strong>
                . Updating revokes active staff logins for this venue.
              </p>
            </div>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  type={showPasscode ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={newPasscode}
                  onChange={(e) => setNewPasscode(e.target.value)}
                  placeholder="Enter new owner password (min. 6 chars)"
                  className="w-full rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 pr-14 text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-semibold text-bistro-muted hover:text-bistro-ink"
                >
                  {showPasscode ? 'Hide' : 'Show'}
                </button>
              </div>
              <button
                type="submit"
                disabled={busyAction !== null || newPasscode.trim().length < 6}
                className="px-4 py-2 rounded-lg border border-bistro-border bg-bistro-sand hover:bg-bistro-border/60 disabled:opacity-50 text-xs font-semibold text-bistro-ink whitespace-nowrap"
              >
                {busyAction === 'passcode' ? 'Saving...' : 'Update Password'}
              </button>
            </div>
          </form>

          {/* Maintenance & Danger Zone */}
          <section className="bg-bistro-card border border-bistro-red-text/25 rounded-xl p-4 flex flex-col gap-3">
            <h3 className="text-sm font-bold text-bistro-red-text">Maintenance &amp; Removal</h3>

            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="text-xs font-semibold text-bistro-ink">Reset Tenant Operational Data</p>
                <p className="text-[11px] text-bistro-muted">
                  Clears orders, pings, and menu edits back to starter seed (keeps tenant profile &amp; passcode).
                </p>
              </div>
              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="px-3 py-1.5 rounded-lg border border-bistro-border bg-bistro-sand hover:bg-bistro-border/60 text-xs font-semibold text-bistro-ink"
                >
                  Reset Data
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-2.5 py-1.5 text-xs font-semibold text-bistro-muted hover:text-bistro-ink"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleResetData}
                    className="px-3 py-1.5 rounded-lg bg-bistro-saffron text-white text-xs font-semibold"
                  >
                    {busyAction === 'reset' ? 'Resetting...' : 'Confirm Reset'}
                  </button>
                </div>
              )}
            </div>

            <div className="border-t border-bistro-border/70 pt-3 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <p className="text-xs font-semibold text-bistro-red-text">
                    Delete Tenant Permanently
                  </p>
                  <p className="text-[11px] text-bistro-muted">
                    Removes the restaurant, menu, orders, sessions, and QR routes permanently.
                  </p>
                </div>
                {!showDeleteBox && (
                  <button
                    type="button"
                    onClick={() => setShowDeleteBox(true)}
                    className="px-3 py-1.5 rounded-lg border border-bistro-red-text/40 text-bistro-red-text hover:bg-bistro-red-bg text-xs font-semibold"
                  >
                    Delete Tenant
                  </button>
                )}
              </div>

              {showDeleteBox && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-bistro-red-bg/50 p-3 rounded-lg border border-bistro-red-text/25">
                  <input
                    type="text"
                    value={deleteSlugConfirm}
                    onChange={(e) => setDeleteSlugConfirm(e.target.value)}
                    placeholder={`Type "${tenant.slug}" to confirm`}
                    className="flex-1 rounded-lg border border-bistro-red-text/30 bg-white px-3 py-1.5 font-mono text-xs text-bistro-ink focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowDeleteBox(false);
                        setDeleteSlugConfirm('');
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-bistro-muted"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null || deleteSlugConfirm.trim() !== tenant.slug}
                      onClick={handleDeleteTenant}
                      className="px-3.5 py-1.5 rounded-lg bg-bistro-red-text disabled:opacity-40 text-white text-xs font-semibold"
                    >
                      {busyAction === 'delete' ? 'Deleting...' : 'Delete Permanently'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
};
