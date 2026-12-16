import React, { useState } from 'react';
import { SystemAdminAuthStatus } from '../../types';
import { DineLinkLogo } from '../ResilientImage';

interface AdminAuthGateProps {
  authStatus: SystemAdminAuthStatus;
  onAuthenticated: (token: string, source: 'env' | 'claimed', username?: string) => void;
  onExit: () => void;
}

export const AdminAuthGate: React.FC<AdminAuthGateProps> = ({
  authStatus,
  onAuthenticated,
  onExit,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSetupMode = authStatus.loaded && !authStatus.configured;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedUser = username.trim().toLowerCase();
    const trimmedPass = password.trim();

    if (trimmedUser.length < 3) {
      setError('Enter a valid System Admin username (at least 3 characters).');
      return;
    }

    if (isSetupMode) {
      if (trimmedPass.length < 8) {
        setError('System admin password must be at least 8 characters.');
        return;
      }
      if (trimmedPass !== confirmPassword.trim()) {
        setError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await fetch('/api/admin/auth/setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: trimmedUser, password: trimmedPass }),
        });
        const data = await res.json();
        if (!res.ok || !data.token) {
          setError(data.error || 'Could not configure system admin credentials.');
          setSubmitting(false);
          return;
        }
        onAuthenticated(data.token, data.source || 'claimed', data.username || trimmedUser);
      } catch {
        setError('Network error while saving credentials. Please try again.');
        setSubmitting(false);
      }
      return;
    }

    if (!trimmedPass) {
      setError('Enter your System Admin password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: trimmedUser, password: trimmedPass }),
      });
      const data = await res.json();
      if (!res.ok || !data.token) {
        setError(data.error || 'Invalid System Admin username or password.');
        setSubmitting(false);
        return;
      }
      onAuthenticated(data.token, data.source || 'claimed', data.username || trimmedUser);
    } catch {
      setError('Network error while verifying credentials. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-bistro-cream text-bistro-ink flex flex-col">
      <header className="bg-bistro-card border-b border-bistro-border px-6 h-14 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <DineLinkLogo className="h-6" />
          <span className="text-bistro-border">|</span>
          <span className="text-xs font-semibold uppercase tracking-wider text-bistro-muted">
            Platform Control
          </span>
        </div>
        <button
          type="button"
          onClick={onExit}
          className="text-xs font-semibold text-bistro-muted hover:text-bistro-ink transition-colors inline-flex items-center gap-1.5"
        >
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
            arrow_back
          </span>
          Back to Restaurant Login
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-bistro-card border border-bistro-border rounded-xl p-7 flex flex-col gap-5">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-bistro-sand border border-bistro-border flex items-center justify-center text-bistro-terracotta shrink-0">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                {isSetupMode ? 'shield_person' : 'admin_panel_settings'}
              </span>
            </div>
            <div>
              <h1 className="font-editorial text-xl font-bold text-bistro-ink">
                {isSetupMode ? 'Set Up System Admin Account' : 'System Admin Sign In'}
              </h1>
              <p className="text-xs text-bistro-muted mt-1 leading-relaxed">
                {isSetupMode
                  ? 'Create your platform-owner username and password to onboard restaurants, issue restaurant logins, and manage subscriptions.'
                  : 'Sign in with your platform-owner username and password to manage all restaurant tenants.'}
              </p>
            </div>
          </div>

          {!authStatus.loaded ? (
            <div className="py-6 text-center text-xs text-bistro-muted">
              Checking system admin status...
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="sysadmin-username" className="text-xs font-semibold text-bistro-ink">
                  System Admin Username
                </label>
                <input
                  id="sysadmin-username"
                  type="text"
                  autoFocus
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={isSetupMode ? 'e.g., sysadmin' : 'Enter admin username'}
                  className="w-full rounded-lg border border-bistro-border bg-bistro-cream px-3.5 py-2.5 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="sysadmin-password" className="text-xs font-semibold text-bistro-ink">
                  {isSetupMode ? 'Password (min. 8 characters)' : 'Password'}
                </label>
                <div className="relative">
                  <input
                    id="sysadmin-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      isSetupMode ? 'Create a strong admin password' : 'Enter admin password'
                    }
                    className="w-full rounded-lg border border-bistro-border bg-bistro-cream px-3.5 py-2.5 pr-16 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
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

              {isSetupMode && (
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="sysadmin-password-confirm"
                    className="text-xs font-semibold text-bistro-ink"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="sysadmin-password-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter admin password"
                    className="w-full rounded-lg border border-bistro-border bg-bistro-cream px-3.5 py-2.5 text-sm text-bistro-ink focus:border-bistro-terracotta focus:outline-none"
                  />
                </div>
              )}

              {error && (
                <p
                  role="alert"
                  className="rounded-lg bg-bistro-red-bg border border-bistro-red-text/20 px-3.5 py-2.5 text-xs font-semibold text-bistro-red-text"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg bg-bistro-terracotta hover:bg-bistro-terracotta-dark disabled:opacity-60 text-white text-sm font-semibold transition-colors"
              >
                {submitting
                  ? 'Verifying...'
                  : isSetupMode
                    ? 'Save Admin Account & Enter Console'
                    : 'Sign In to Tenant Control'}
              </button>

              <p className="text-[11px] text-bistro-muted leading-relaxed pt-1 border-t border-bistro-border/70">
                {authStatus.source === 'env'
                  ? 'Admin credentials are managed via server configuration.'
                  : 'Your admin session stays in memory only and clears automatically when you sign out or close the tab.'}
              </p>
            </form>
          )}
        </div>
      </main>
    </div>
  );
};
