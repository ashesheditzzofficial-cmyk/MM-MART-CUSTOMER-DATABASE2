import { useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, ShieldCheck, Store } from 'lucide-react';
import type { AdminProfile, AuthStatusResponse } from '../types';
import { loginAdmin, setupAdminAccount } from '../utils/api';

interface AdminAuthScreenProps {
  authStatus: AuthStatusResponse;
  onAuthenticated: (token: string, admin: AdminProfile) => void;
  onBackToHome?: () => void;
}

export function AdminAuthScreen({
  authStatus,
  onAuthenticated,
  onBackToHome,
}: AdminAuthScreenProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSetupMode = authStatus.needsSetup;
  const usesEnvPasscode = authStatus.usesEnvPasscode;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (isSetupMode) {
      if (name.trim().length < 2) {
        setError('Please enter your full name (at least 2 characters).');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        setError('Please enter a valid administrator email address.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match. Please verify and try again.');
        return;
      }
    } else if (!usesEnvPasscode && !email.trim()) {
      setError('Please enter your administrator email address.');
      return;
    }

    if (!password) {
      setError('Please enter your administrator password.');
      return;
    }

    setSubmitting(true);
    try {
      const result = isSetupMode
        ? await setupAdminAccount({
            name: name.trim(),
            email: email.trim().toLowerCase(),
            password,
          })
        : await loginAdmin({
            email: email.trim().toLowerCase(),
            password,
          });
      onAuthenticated(result.token, result.admin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-white flex flex-col justify-between px-4 py-8 sm:px-6 lg:px-8">
      <header className="w-full max-w-5xl mx-auto flex items-center justify-between border-b border-slate-200 pb-4 gap-4">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-lg bg-[#064E3B] text-white flex items-center justify-center shrink-0">
            <Store className="h-5 w-5" aria-hidden="true" />
          </div>
          <span className="text-lg font-bold tracking-tight text-[#033D30] whitespace-nowrap">
            MM MART
          </span>
        </div>

        <div className="flex items-center gap-4">
          <span className="hidden sm:inline text-xs font-medium text-slate-500">
            Admin Panel Access
          </span>
          {onBackToHome && (
            <button
              type="button"
              onClick={onBackToHome}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:border-[#064E3B] hover:text-[#064E3B] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Homepage</span>
            </button>
          )}
        </div>
      </header>

      <main className="w-full max-w-md mx-auto my-auto py-10">
        <div className="border border-slate-200 rounded-xl bg-white p-6 sm:p-8 shadow-xs">
          <div className="mb-6">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-green-900 mb-2">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{isSetupMode ? 'Initial Administrator Setup' : 'Restricted Store Access'}</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 text-balance">
              {isSetupMode
                ? 'Set up MM Mart Admin Access'
                : 'Sign in to Customer Database'}
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              {isSetupMode
                ? 'Create the primary administrator account to lock customer records and enable store staff management.'
                : usesEnvPasscode
                ? 'Enter the store administrator passcode to manage MM Mart customer records.'
                : 'Sign in with your administrator credentials to view, register, and export customer records.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {isSetupMode && (
              <div>
                <label
                  htmlFor="admin-name"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  Administrator Name
                </label>
                <input
                  id="admin-name"
                  type="text"
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Store Manager"
                  className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
                />
              </div>
            )}

            {!usesEnvPasscode && (
              <div>
                <label
                  htmlFor="admin-email"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  Administrator Email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@mmmart.com"
                  className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="admin-password"
                className="block text-sm font-medium text-slate-800 mb-1.5"
              >
                {usesEnvPasscode ? 'Administrator Passcode' : 'Password'}
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSetupMode ? 'Minimum 8 characters' : 'Enter your password'}
                  className="w-full h-11 rounded-lg border border-slate-300 bg-white pl-3.5 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 flex items-center justify-center rounded-md text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {isSetupMode && (
              <div>
                <label
                  htmlFor="admin-confirm-password"
                  className="block text-sm font-medium text-slate-800 mb-1.5"
                >
                  Confirm Password
                </label>
                <input
                  id="admin-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full h-11 rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-green-900 focus:outline-none focus:ring-2 focus:ring-green-900/20"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-lg bg-green-900 text-white text-sm font-semibold hover:bg-green-800 active:bg-green-950 transition-colors flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-900 focus-visible:ring-offset-2"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span>
                {submitting
                  ? isSetupMode
                    ? 'Creating Admin Account...'
                    : 'Verifying Credentials...'
                  : isSetupMode
                  ? 'Create Admin Account & Enter'
                  : 'Sign In to Dashboard'}
              </span>
            </button>
          </form>
        </div>
      </main>

      <footer className="w-full max-w-5xl mx-auto border-t border-slate-200 pt-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
        <span>MM Mart Customer Management System</span>
        <span>Authorized store staff only · Customer data protected</span>
      </footer>
    </div>
  );
}
