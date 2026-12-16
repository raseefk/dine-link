import React, { useEffect, useState } from 'react';
import { useDineLink } from '../context/DineLinkContext';
import { DineLinkLogo } from './ResilientImage';

export const RestaurantLoginPage: React.FC = () => {
  const {
    needsFirstOwnerSetup,
    defaultOwnerUsername,
    setupStaffOwner,
    loginStaff,
    openSystemAdmin,
  } = useDineLink();

  const [mode, setMode] = useState<'login' | 'setup'>('login');
  const [username, setUsername] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (needsFirstOwnerSetup) {
      setMode('setup');
      setUsername((prev) => prev || defaultOwnerUsername || 'cafenook');
    } else {
      setMode('login');
    }
  }, [needsFirstOwnerSetup, defaultOwnerUsername]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUsername = username.trim().toLowerCase();
    const cleanPass = password.trim();

    if (!cleanUsername || cleanUsername.length < 3) {
      setError('Enter your restaurant username (at least 3 characters).');
      return;
    }

    if (mode === 'setup') {
      if (cleanPass.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (cleanPass !== confirmPassword.trim()) {
        setError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      const res = await setupStaffOwner(
        cleanUsername,
        ownerName.trim() || 'Restaurant Owner',
        cleanPass
      );
      setSubmitting(false);
      if (!res.ok) setError(res.error || 'Could not complete first-time owner setup.');
      return;
    }

    if (!cleanPass) {
      setError('Enter your password.');
      return;
    }
    setSubmitting(true);
    const res = await loginStaff(cleanUsername, cleanPass);
    setSubmitting(false);
    if (!res.ok) setError(res.error || 'Invalid username or password.');
  };

  return (
    <div className="min-h-screen bg-bistro-cream text-bistro-ink flex flex-col">
      <header className="bg-bistro-card border-b border-bistro-border px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <DineLinkLogo className="h-7" />
          <span className="hidden sm:inline text-bistro-border">|</span>
          <span className="hidden sm:inline text-xs font-semibold uppercase tracking-wider text-bistro-muted">
            Restaurant Portal
          </span>
        </div>

        <button
          type="button"
          onClick={openSystemAdmin}
          className="px-3.5 py-2 rounded-lg border border-bistro-border bg-bistro-sand hover:bg-bistro-border/60 text-xs font-semibold text-bistro-ink inline-flex items-center gap-1.5 transition-colors"
        >
          <span className="material-symbols-outlined text-[16px] text-bistro-terracotta" aria-hidden="true">
            admin_panel_settings
          </span>
          <span>System Admin</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-bistro-card border border-bistro-border rounded-2xl p-7 shadow-xs flex flex-col gap-5">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-bistro-sand border border-bistro-border flex items-center justify-center text-bistro-terracotta shrink-0">
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                {mode === 'setup' ? 'person_add' : 'storefront'}
              </span>
            </div>
            <div>
              <h1 className="font-editorial text-2xl font-bold text-bistro-ink leading-tight">
                {mode === 'setup' ? 'Claim Default Restaurant' : 'Restaurant Sign In'}
              </h1>
              <p className="text-xs text-bistro-muted mt-1 leading-relaxed">
                {mode === 'setup'
                  ? 'Create the owner username and password for the default restaurant workspace.'
                  : 'Sign in with the username and password assigned to your restaurant.'}
              </p>
            </div>
          </div>

          {needsFirstOwnerSetup && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-bistro-sand border border-bistro-border">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setUsername('');
                  setError(null);
                }}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-colors ${
                  mode === 'login'
                    ? 'bg-bistro-card text-bistro-terracotta shadow-xs'
                    : 'text-bistro-muted hover:text-bistro-ink'
                }`}
              >
                Restaurant Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('setup');
                  setUsername(defaultOwnerUsername || 'cafenook');
                  setError(null);
                }}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-colors ${
                  mode === 'setup'
                    ? 'bg-bistro-card text-bistro-terracotta shadow-xs'
                    : 'text-bistro-muted hover:text-bistro-ink'
                }`}
              >
                First-Time Setup
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {mode === 'setup' && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="landing-owner-name" className="text-xs font-semibold text-bistro-ink">
                  Owner / Manager Name
                </label>
                <input
                  id="landing-owner-name"
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="e.g., Arjun Menon"
                  className="w-full rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2.5 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="landing-username" className="text-xs font-semibold text-bistro-ink">
                Username
              </label>
              <input
                id="landing-username"
                type="text"
                autoFocus
                required
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={mode === 'setup' ? 'e.g., cafenook' : 'Enter your restaurant username'}
                className="w-full rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2.5 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="landing-password" className="text-xs font-semibold text-bistro-ink">
                {mode === 'setup' ? 'Create Password (min. 6 characters)' : 'Password'}
              </label>
              <div className="relative">
                <input
                  id="landing-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'setup' ? 'Create a strong password' : 'Enter your password'}
                  className="w-full rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2.5 pr-16 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-1 text-[11px] font-semibold text-bistro-muted hover:text-bistro-ink"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </div>
            </div>

            {mode === 'setup' && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="landing-confirm-password" className="text-xs font-semibold text-bistro-ink">
                  Confirm Password
                </label>
                <input
                  id="landing-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2.5 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="rounded-xl bg-bistro-red-bg border border-bistro-red-text/20 px-3.5 py-2.5 text-xs font-semibold text-bistro-red-text"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-bistro-terracotta hover:bg-bistro-terracotta-dark disabled:opacity-60 text-white text-sm font-bold transition-colors"
            >
              {submitting
                ? 'Signing In...'
                : mode === 'setup'
                  ? 'Save Credentials & Open Workspace'
                  : 'Sign In to My Restaurant'}
            </button>
          </form>

          <div className="border-t border-bistro-border/70 pt-4 flex flex-col gap-2.5">
            <div className="flex items-start gap-2 text-[11px] text-bistro-muted leading-relaxed">
              <span className="material-symbols-outlined text-[15px] text-bistro-terracotta shrink-0 mt-0.5" aria-hidden="true">
                qr_code_2
              </span>
              <span>
                Dining guests bypass sign-in automatically when scanning their table&apos;s encrypted QR code.
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-bistro-muted pt-1">
              <span>Need to onboard a restaurant?</span>
              <button
                type="button"
                onClick={openSystemAdmin}
                className="font-semibold text-bistro-ink hover:text-bistro-terracotta transition-colors"
              >
                System Admin Login &rarr;
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
