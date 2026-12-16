import React, { useEffect, useState } from 'react';
import { useDineLink } from '../context/DineLinkContext';

export const StaffAuthModal: React.FC = () => {
  const {
    staffLoginOpen,
    setStaffLoginOpen,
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
    if (staffLoginOpen) {
      setMode(needsFirstOwnerSetup ? 'setup' : 'login');
      setUsername(needsFirstOwnerSetup ? defaultOwnerUsername : '');
      setOwnerName('');
      setPassword('');
      setConfirmPassword('');
      setError(null);
      setSubmitting(false);
    }
  }, [staffLoginOpen, needsFirstOwnerSetup, defaultOwnerUsername]);

  if (!staffLoginOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUsername = username.trim().toLowerCase();
    const cleanPass = password.trim();

    if (!cleanUsername || cleanUsername.length < 3) {
      setError('Enter your registered restaurant username (at least 3 characters).');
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
      if (!res.ok) setError(res.error || 'Could not complete owner setup.');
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
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setStaffLoginOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="staff-auth-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-bistro-card border border-bistro-border p-6 shadow-xl flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-bistro-sand border border-bistro-border flex items-center justify-center text-bistro-terracotta shrink-0">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                {mode === 'setup' ? 'person_add' : 'lock'}
              </span>
            </div>
            <div>
              <h2 id="staff-auth-title" className="font-editorial text-xl font-bold text-bistro-ink">
                {mode === 'setup' ? 'Claim Restaurant Owner Account' : 'Restaurant Staff Sign In'}
              </h2>
              <p className="text-xs text-bistro-muted mt-0.5">
                {mode === 'setup'
                  ? 'Set your owner username and password to secure the default workspace.'
                  : 'Your username and password open only your assigned restaurant.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setStaffLoginOpen(false)}
            aria-label="Close staff sign in dialog"
            className="w-8 h-8 rounded-full bg-bistro-sand hover:bg-bistro-border/60 flex items-center justify-center text-bistro-ink shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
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
              Staff Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('setup');
                setUsername(defaultOwnerUsername);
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

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          {mode === 'setup' && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="staff-owner-name" className="text-xs font-bold text-bistro-ink">
                Owner Name
              </label>
              <input
                id="staff-owner-name"
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="e.g., Arjun Menon"
                className="w-full rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2.5 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="staff-username" className="text-xs font-bold text-bistro-ink">
              Username
            </label>
            <input
              id="staff-username"
              type="text"
              autoFocus
              required
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g., cafenook"
              className="w-full rounded-xl border border-bistro-border bg-bistro-cream px-3.5 py-2.5 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="staff-password" className="text-xs font-bold text-bistro-ink">
              {mode === 'setup' ? 'Create Password (min. 6 characters)' : 'Password'}
            </label>
            <div className="relative">
              <input
                id="staff-password"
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
              <label htmlFor="staff-password-confirm" className="text-xs font-bold text-bistro-ink">
                Confirm Password
              </label>
              <input
                id="staff-password-confirm"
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

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setStaffLoginOpen(false)}
              className="px-4 py-2.5 rounded-full text-xs font-semibold text-bistro-muted hover:text-bistro-ink"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-full bg-bistro-terracotta hover:bg-bistro-terracotta-dark disabled:opacity-60 text-white text-xs font-bold transition-colors"
            >
              {submitting
                ? 'Signing In...'
                : mode === 'setup'
                  ? 'Save & Open Workspace'
                  : 'Sign In to My Restaurant'}
            </button>
          </div>
        </form>

        <div className="border-t border-bistro-border/70 pt-3 flex items-center justify-between gap-2 text-[11px] text-bistro-muted">
          <span>Platform owner?</span>
          <button
            type="button"
            onClick={openSystemAdmin}
            className="font-semibold text-bistro-ink hover:text-bistro-terracotta transition-colors inline-flex items-center gap-1"
          >
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
              admin_panel_settings
            </span>
            Open System Admin Console
          </button>
        </div>
      </div>
    </div>
  );
};
