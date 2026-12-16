import React, { useState } from 'react';
import {
  TenantAdminRecord,
  TenantBillingCycle,
  TenantPlan,
  TenantStatus,
} from '../../types';

interface OnboardTenantFormProps {
  adminToken: string;
  onCreated: (tenant: TenantAdminRecord) => void;
  onCancel: () => void;
  onUnauthorized: () => void;
}

const PLAN_DEFAULTS: Record<
  TenantPlan,
  { days: number | null; maxZones: number; maxTables: number; label: string }
> = {
  trial: { days: 14, maxZones: 2, maxTables: 16, label: '14-Day Trial' },
  starter: { days: 30, maxZones: 4, maxTables: 40, label: 'Starter' },
  pro: { days: 365, maxZones: 12, maxTables: 150, label: 'Pro' },
  enterprise: { days: null, maxZones: 50, maxTables: 500, label: 'Enterprise' },
};

function toDateInputValue(daysFromNow: number): string {
  const d = new Date(Date.now() + daysFromNow * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function generatePasscode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#';
  let out = '';
  const bytes = new Uint8Array(10);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i++) {
      out += chars[bytes[i] % chars.length];
    }
  } else {
    for (let i = 0; i < 10; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
  }
  return out;
}

export const OnboardTenantForm: React.FC<OnboardTenantFormProps> = ({
  adminToken,
  onCreated,
  onCancel,
  onUnauthorized,
}) => {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [tagline, setTagline] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('₹');

  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [address, setAddress] = useState('');
  const [taxId, setTaxId] = useState('');

  const [plan, setPlan] = useState<TenantPlan>('starter');
  const [billingCycle, setBillingCycle] = useState<TenantBillingCycle>('monthly');
  const [neverExpires, setNeverExpires] = useState(false);
  const [expiryDate, setExpiryDate] = useState(() => toDateInputValue(30));
  const [maxZones, setMaxZones] = useState(4);
  const [maxTables, setMaxTables] = useState(40);
  const [status, setStatus] = useState<TenantStatus>('active');

  const [ownerUsername, setOwnerUsername] = useState('');
  const [staffPasscode, setStaffPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(true);
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewSlug = (slug || name)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

  const handlePlanChange = (nextPlan: TenantPlan) => {
    setPlan(nextPlan);
    const preset = PLAN_DEFAULTS[nextPlan];
    setMaxZones(preset.maxZones);
    setMaxTables(preset.maxTables);
    if (preset.days === null) {
      setNeverExpires(true);
    } else {
      setNeverExpires(false);
      setExpiryDate(toDateInputValue(preset.days));
    }
  };

  const applyExpiryPreset = (days: number | null) => {
    if (days === null) {
      setNeverExpires(true);
      return;
    }
    setNeverExpires(false);
    setExpiryDate(toDateInputValue(days));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError('Restaurant business name must be at least 2 characters.');
      return;
    }
    const cleanUsername = ownerUsername.trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9._@-]{2,63}$/.test(cleanUsername)) {
      setError(
        'Restaurant login username is required (3–64 characters: letters, numbers, dot, underscore, or hyphen).'
      );
      return;
    }
    if (staffPasscode.trim().length < 6) {
      setError('Initial restaurant password must be at least 6 characters.');
      return;
    }

    let expiresAt: number | null = null;
    if (!neverExpires && expiryDate) {
      const parsed = new Date(`${expiryDate}T23:59:59`).getTime();
      if (!Number.isFinite(parsed)) {
        setError('Please pick a valid subscription expiry date.');
        return;
      }
      expiresAt = parsed;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/tenants', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim() || undefined,
          tagline: tagline.trim(),
          currencySymbol,
          ownerName: ownerName.trim(),
          ownerUsername: cleanUsername,
          ownerEmail: ownerEmail.trim() || undefined,
          ownerPhone: ownerPhone.trim(),
          city: city.trim(),
          country: country.trim(),
          address: address.trim(),
          taxId: taxId.trim(),
          plan,
          billingCycle,
          status,
          expiresAt,
          maxZones: Math.max(1, Number(maxZones) || 4),
          maxTables: Math.max(1, Number(maxTables) || 40),
          staffPasscode: staffPasscode.trim() || undefined,
          notes: notes.trim(),
        }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = await res.json();
      if (!res.ok || !data.tenant) {
        setError(data.error || 'Could not onboard tenant.');
        setSubmitting(false);
        return;
      }

      onCreated(data.tenant as TenantAdminRecord);
    } catch {
      setError('Network error while onboarding tenant.');
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-4xl flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-editorial text-2xl font-bold text-bistro-ink">
            Onboard New Restaurant Tenant
          </h2>
          <p className="text-xs text-bistro-muted mt-0.5">
            Provisions an isolated workspace, database partition, QR venue structure, subscription window, and staff login.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="px-3.5 py-2 rounded-lg border border-bistro-border bg-bistro-card text-xs font-semibold text-bistro-muted hover:text-bistro-ink transition-colors"
        >
          Cancel
        </button>
      </div>

      {/* Section 1: Business Identity */}
      <section className="bg-bistro-card border border-bistro-border rounded-xl p-5 flex flex-col gap-4">
        <div className="border-b border-bistro-border/70 pb-3">
          <h3 className="text-sm font-bold text-bistro-ink">1. Business Identity</h3>
          <p className="text-xs text-bistro-muted mt-0.5">
            Public venue branding and dedicated tenant URL slug.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-name" className="text-xs font-semibold text-bistro-ink">
              Restaurant / Brand Name *
            </label>
            <input
              id="ob-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Malabar Spice Kitchen"
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-slug" className="text-xs font-semibold text-bistro-ink">
              URL Slug (auto-generated if blank)
            </label>
            <div className="flex items-center rounded-lg border border-bistro-border bg-bistro-cream overflow-hidden focus-within:border-bistro-terracotta">
              <span className="px-2.5 py-2 bg-bistro-sand border-r border-bistro-border font-mono text-xs text-bistro-muted">
                /r/
              </span>
              <input
                id="ob-slug"
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder={previewSlug || 'malabar-spice-kitchen'}
                className="flex-1 bg-transparent px-2.5 py-2 font-mono text-xs text-bistro-ink focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-tagline" className="text-xs font-semibold text-bistro-ink">
              Tagline / Cuisine Subtitle
            </label>
            <input
              id="ob-tagline"
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="Coastal Kerala Dining & Craft Beverages"
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-currency" className="text-xs font-semibold text-bistro-ink">
              Default Currency
            </label>
            <select
              id="ob-currency"
              value={currencySymbol}
              onChange={(e) => setCurrencySymbol(e.target.value)}
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm font-semibold text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            >
              <option value="₹">₹ — Indian Rupee (INR)</option>
              <option value="$">$ — US Dollar (USD)</option>
              <option value="€">€ — Euro (EUR)</option>
              <option value="£">£ — British Pound (GBP)</option>
              <option value="AED">AED — UAE Dirham</option>
              <option value="SAR">SAR — Saudi Riyal</option>
            </select>
          </div>
        </div>
      </section>

      {/* Section 2: Owner & Business Contact */}
      <section className="bg-bistro-card border border-bistro-border rounded-xl p-5 flex flex-col gap-4">
        <div className="border-b border-bistro-border/70 pb-3">
          <h3 className="text-sm font-bold text-bistro-ink">2. Owner Contact & Location</h3>
          <p className="text-xs text-bistro-muted mt-0.5">
            Billing contact, physical location, and tax registration details.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-owner-name" className="text-xs font-semibold text-bistro-ink">
              Owner / Manager Full Name
            </label>
            <input
              id="ob-owner-name"
              type="text"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="e.g., Arjun Menon"
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-owner-email" className="text-xs font-semibold text-bistro-ink">
              Contact Email (optional)
            </label>
            <input
              id="ob-owner-email"
              type="email"
              value={ownerEmail}
              onChange={(e) => setOwnerEmail(e.target.value)}
              placeholder="owner@restaurant.com"
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-owner-phone" className="text-xs font-semibold text-bistro-ink">
              Contact Phone
            </label>
            <input
              id="ob-owner-phone"
              type="tel"
              value={ownerPhone}
              onChange={(e) => setOwnerPhone(e.target.value)}
              placeholder="+91 98470 00000"
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-city" className="text-xs font-semibold text-bistro-ink">
              City
            </label>
            <input
              id="ob-city"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Kochi"
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-country" className="text-xs font-semibold text-bistro-ink">
              Country
            </label>
            <input
              id="ob-country"
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="India"
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-tax" className="text-xs font-semibold text-bistro-ink">
              Tax / GST / VAT ID
            </label>
            <input
              id="ob-tax"
              type="text"
              value={taxId}
              onChange={(e) => setTaxId(e.target.value)}
              placeholder="e.g., 32AAACM1234F1Z5"
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="ob-address" className="text-xs font-semibold text-bistro-ink">
            Street Address
          </label>
          <input
            id="ob-address"
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Building, street, and postal code"
            className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
          />
        </div>
      </section>

      {/* Section 3: Subscription, Expiry & Quotas */}
      <section className="bg-bistro-card border border-bistro-border rounded-xl p-5 flex flex-col gap-4">
        <div className="border-b border-bistro-border/70 pb-3">
          <h3 className="text-sm font-bold text-bistro-ink">
            3. Plan, Expiry Window & Resource Quotas
          </h3>
          <p className="text-xs text-bistro-muted mt-0.5">
            Automatically enforced by the backend. Expired or suspended tenants are blocked in real time.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-plan" className="text-xs font-semibold text-bistro-ink">
              Subscription Plan
            </label>
            <select
              id="ob-plan"
              value={plan}
              onChange={(e) => handlePlanChange(e.target.value as TenantPlan)}
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm font-semibold text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            >
              <option value="trial">Trial (14 days · 2 zones / 16 tables)</option>
              <option value="starter">Starter (30 days · 4 zones / 40 tables)</option>
              <option value="pro">Pro (1 year · 12 zones / 150 tables)</option>
              <option value="enterprise">Enterprise (No expiry · 50 zones / 500 tables)</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-cycle" className="text-xs font-semibold text-bistro-ink">
              Billing Cycle
            </label>
            <select
              id="ob-cycle"
              value={billingCycle}
              onChange={(e) => setBillingCycle(e.target.value as TenantBillingCycle)}
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            >
              <option value="monthly">Monthly</option>
              <option value="annual">Annual</option>
              <option value="custom">Custom Agreement</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-status" className="text-xs font-semibold text-bistro-ink">
              Initial Activation Status
            </label>
            <select
              id="ob-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as TenantStatus)}
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm font-semibold text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            >
              <option value="active">Active immediately</option>
              <option value="suspended">Provision paused (Suspended)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div className="md:col-span-1 flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="ob-expiry" className="text-xs font-semibold text-bistro-ink">
                Subscription Expiry Date
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-bistro-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={neverExpires}
                  onChange={(e) => setNeverExpires(e.target.checked)}
                  className="accent-bistro-terracotta"
                />
                No expiry
              </label>
            </div>
            <input
              id="ob-expiry"
              type="date"
              disabled={neverExpires}
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm tabular-nums text-bistro-ink disabled:opacity-50 focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="md:col-span-2 flex flex-wrap items-center gap-2 pb-0.5">
            <span className="text-[11px] font-semibold text-bistro-muted mr-1">Quick preset:</span>
            {[
              { label: '14d Trial', days: 14 },
              { label: '30 Days', days: 30 },
              { label: '90 Days', days: 90 },
              { label: '1 Year', days: 365 },
              { label: 'Lifetime', days: null },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => applyExpiryPreset(p.days)}
                className="px-2.5 py-1.5 rounded-md border border-bistro-border bg-bistro-sand hover:bg-bistro-border/60 text-xs font-semibold text-bistro-ink transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-max-zones" className="text-xs font-semibold text-bistro-ink">
              Max Zones Allowed
            </label>
            <input
              id="ob-max-zones"
              type="number"
              min={1}
              max={200}
              value={maxZones}
              onChange={(e) => setMaxZones(Number(e.target.value))}
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm tabular-nums text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-max-tables" className="text-xs font-semibold text-bistro-ink">
              Max Tables Across All Zones
            </label>
            <input
              id="ob-max-tables"
              type="number"
              min={1}
              max={5000}
              value={maxTables}
              onChange={(e) => setMaxTables(Number(e.target.value))}
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm tabular-nums text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Section 4: Restaurant Login Credentials & Internal Notes */}
      <section className="bg-bistro-card border border-bistro-border rounded-xl p-5 flex flex-col gap-4">
        <div className="border-b border-bistro-border/70 pb-3">
          <h3 className="text-sm font-bold text-bistro-ink">
            4. Restaurant Login Credentials &amp; Internal Notes
          </h3>
          <p className="text-xs text-bistro-muted mt-0.5">
            Creates the primary restaurant username and password mapped exclusively to this tenant. You can add more staff usernames anytime.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-owner-username" className="text-xs font-semibold text-bistro-ink">
              Restaurant Login Username *
            </label>
            <div className="flex gap-2">
              <input
                id="ob-owner-username"
                type="text"
                required
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={ownerUsername}
                onChange={(e) => setOwnerUsername(e.target.value)}
                placeholder={previewSlug ? `${previewSlug.replace(/-/g, '_')}_owner` : 'e.g., spice_owner'}
                className="flex-1 min-w-0 rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 font-mono text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
              />
              {previewSlug && (
                <button
                  type="button"
                  onClick={() => setOwnerUsername(`${previewSlug.replace(/-/g, '_')}_owner`)}
                  className="px-3 py-2 rounded-lg border border-bistro-border bg-bistro-sand hover:bg-bistro-border/60 text-xs font-semibold text-bistro-ink whitespace-nowrap"
                >
                  Suggest
                </button>
              )}
            </div>
            <span className="text-[11px] text-bistro-muted">
              Automatically routes this user to this restaurant on login.
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="ob-passcode" className="text-xs font-semibold text-bistro-ink">
              Initial Owner Password * (min. 6 chars)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  id="ob-passcode"
                  type={showPasscode ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={staffPasscode}
                  onChange={(e) => setStaffPasscode(e.target.value)}
                  placeholder="Enter or generate password"
                  className="w-full rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 pr-14 font-mono text-xs text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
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
                type="button"
                onClick={() => {
                  setStaffPasscode(generatePasscode());
                  setShowPasscode(true);
                }}
                className="px-3 py-2 rounded-lg border border-bistro-border bg-bistro-sand hover:bg-bistro-border/60 text-xs font-semibold text-bistro-ink whitespace-nowrap"
              >
                Generate
              </button>
            </div>
          </div>

          <div className="md:col-span-2 flex flex-col gap-1.5">
            <label htmlFor="ob-notes" className="text-xs font-semibold text-bistro-ink">
              Internal Admin Notes (hidden from restaurant)
            </label>
            <input
              id="ob-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contract reference, onboarding agent, billing remarks..."
              className="rounded-lg border border-bistro-border bg-bistro-cream px-3 py-2 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-bistro-red-bg border border-bistro-red-text/20 px-4 py-3 text-xs font-semibold text-bistro-red-text"
        >
          {error}
        </div>
      )}

      <div className="flex items-center justify-end gap-3 pb-6">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2.5 rounded-lg border border-bistro-border bg-bistro-card text-xs font-semibold text-bistro-muted hover:text-bistro-ink"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="px-6 py-2.5 rounded-lg bg-bistro-terracotta hover:bg-bistro-terracotta-dark disabled:opacity-60 text-white text-sm font-semibold transition-colors"
        >
          {submitting ? 'Provisioning Tenant...' : 'Create & Provision Tenant'}
        </button>
      </div>
    </form>
  );
};
