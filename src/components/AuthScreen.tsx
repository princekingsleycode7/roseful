import React, { useState } from 'react';
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { setAuthToken } from '../lib/authClient';

interface AuthScreenProps {
  mode: 'school' | 'super';
  schoolName: string;
  logoText: string;
  needsSetup: boolean;
  defaultAdminEmail: string;
  onAuthenticated: (user: {
    email: string;
    role: 'super_admin' | 'school_admin';
    schoolName?: string;
    schoolAdminId?: string;
  }) => void;
  onOpenResultPortal?: () => void;
  onNavigateSchoolLogin?: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  mode,
  schoolName,
  logoText,
  needsSetup,
  defaultAdminEmail,
  onAuthenticated,
  onOpenResultPortal,
  onNavigateSchoolLogin,
}) => {
  const isSuperMode = mode === 'super';
  const superEmailDefault = defaultAdminEmail || 'classra.superadmin@classra.com';
  const [email, setEmail] = useState(isSuperMode ? superEmailDefault : '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const isSetupSubmit = isSuperMode && needsSetup;
    if (isSetupSubmit) {
      if (password.length < 8) {
        setErrorMsg('Use at least 8 characters for the super admin password.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const endpoint = isSetupSubmit ? '/api/auth/setup' : '/api/auth/login';
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
        }),
      });
      const contentType = resp.headers.get('content-type') || '';
      const json = contentType.includes('application/json') ? await resp.json().catch(() => ({})) : {};
      if (!resp.ok) {
        setErrorMsg(
          json.error ||
            (resp.status >= 500
              ? `Server error (HTTP ${resp.status}). Check your Vercel Function logs and environment variables.`
              : resp.status === 404
                ? `Auth API route not found (HTTP 404). Make sure Vercel is serving /api/* functions.`
                : `Authentication failed (HTTP ${resp.status}). Check your credentials and try again.`)
        );
        return;
      }

      if (!json.token || !json.user) {
        setErrorMsg('Unexpected response from server.');
        return;
      }

      // Enforce route separation strictly: /admin expects super_admin, / expects school_admin
      if (isSuperMode && json.user.role !== 'super_admin') {
        setErrorMsg('This page is restricted to Super Admin accounts. Sign in on the main school login page.');
        return;
      }
      if (!isSuperMode && json.user.role !== 'school_admin') {
        setErrorMsg('Use the dedicated /admin page for Super Admin access.');
        return;
      }

      setAuthToken(json.token);
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(json.user);
    } catch {
      setErrorMsg('Could not reach the server. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen clasra-backdrop flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[920px] rounded-[32px] bg-[#0f1117] overflow-hidden shadow-[0_24px_60px_rgba(15,17,23,0.18)] grid grid-cols-1 md:grid-cols-12">
        {/* Left Obsidian Brand Panel */}
        <div className="md:col-span-5 p-7 sm:p-9 text-white flex flex-col justify-between relative overflow-hidden">
          <svg
            aria-hidden="true"
            viewBox="0 0 180 180"
            className="pointer-events-none absolute -right-10 -bottom-10 w-48 h-48"
            fill="none"
          >
            <circle cx="116" cy="110" r="46" fill={isSuperMode ? '#ffc15e' : '#b69efb'} opacity="0.28" />
            <circle cx="116" cy="110" r="22" fill="#0f1117" />
            <circle cx="64" cy="142" r="26" fill="#fba3e3" opacity="0.22" />
            <circle cx="144" cy="54" r="18" fill={isSuperMode ? '#a9d2ff' : '#ffc15e'} opacity="0.35" />
          </svg>

          <div className="relative z-10 flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-[var(--clasra-logo-bg)] text-[#0f1117] font-display font-extrabold text-sm flex items-center justify-center shrink-0">
              {logoText || 'CL'}
            </div>
            <div>
              <div className="font-display font-bold text-base leading-tight">Clasra</div>
              <div className="text-xs text-[#9ca1ab] truncate max-w-[180px]">
                {isSuperMode ? 'Platform Administration' : schoolName}
              </div>
            </div>
          </div>

          <div className="relative z-10 mt-8 md:mt-0 space-y-2.5">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--clasra-marigold)]">
              <ShieldCheck className="w-3.5 h-3.5" />
              {isSuperMode ? 'Super Admin Console' : 'School Workspace'}
            </div>
            <h1 className="font-display text-2xl sm:text-[26px] font-bold leading-snug tracking-tight">
              {isSuperMode
                ? 'Manage schools & system health'
                : 'Secure school administration access'}
            </h1>
            <p className="text-xs sm:text-sm text-[#a6aab3] leading-relaxed">
              {isSuperMode
                ? 'Create school admin accounts, manage passwords, and monitor platform service connections.'
                : 'Manage score capture, report cards, timetables, student records, and fee ledgers in one place.'}
            </p>
          </div>
        </div>

        {/* Right Pure-White Form Panel */}
        <div className="md:col-span-7 bg-white m-0 md:m-3 md:rounded-[24px] p-7 sm:p-9 flex flex-col justify-center">
          <div className="space-y-1.5 mb-6">
            <div className="w-10 h-10 rounded-2xl bg-[var(--clasra-lavender)] flex items-center justify-center text-[#0f1117] mb-3 md:hidden">
              <Lock className="w-4 h-4" />
            </div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#0f1117]">
              {isSuperMode
                ? needsSetup
                  ? 'Set up Super Admin'
                  : 'Super Admin Sign In'
                : 'School Admin Sign In'}
            </h2>
            <p className="text-xs sm:text-sm text-[#5a606d] leading-relaxed">
              {isSuperMode
                ? needsSetup
                  ? 'Set the password for your super admin account so you can issue school admin logins.'
                  : 'Sign in with your platform super admin credentials.'
                : 'Sign in with the email and password issued for your school.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <label className="block text-xs font-semibold text-[#47556e]">
              {isSuperMode ? 'Super Admin Email' : 'School Email'}
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={isSuperMode ? superEmailDefault : 'you@school.edu.ng'}
                className="mt-1.5 w-full rounded-2xl border border-[#dfe3ea] bg-[#f8f9fc] px-4 py-3 text-sm text-[#0f1117] focus:outline-none focus:bg-white focus:border-[#0f1117]"
              />
            </label>

            <label className="block text-xs font-semibold text-[#47556e]">
              {isSuperMode && needsSetup ? 'Create Password' : 'Password'}
              <div className="relative mt-1.5">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={isSuperMode && needsSetup ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isSuperMode && needsSetup ? 'At least 8 characters' : 'Enter your password'}
                  className="w-full rounded-2xl border border-[#dfe3ea] bg-[#f8f9fc] pl-4 pr-11 py-3 text-sm text-[#0f1117] focus:outline-none focus:bg-white focus:border-[#0f1117]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#666b75] hover:text-[#0f1117] p-1"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>

            {isSuperMode && needsSetup && (
              <label className="block text-xs font-semibold text-[#47556e]">
                Confirm Password
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="mt-1.5 w-full rounded-2xl border border-[#dfe3ea] bg-[#f8f9fc] px-4 py-3 text-sm text-[#0f1117] focus:outline-none focus:bg-white focus:border-[#0f1117]"
                />
              </label>
            )}

            {errorMsg && (
              <div className="rounded-2xl bg-[#fef2f0] px-4 py-3 text-xs text-[#b83220] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#0f1117] text-white py-3.5 text-sm font-semibold hover:opacity-90 disabled:opacity-50 clasra-transition mt-2"
            >
              {isSubmitting
                ? isSuperMode && needsSetup
                  ? 'Saving...'
                  : 'Signing in...'
                : isSuperMode
                  ? needsSetup
                    ? 'Create Super Admin'
                    : 'Sign in to Super Admin'
                  : 'Sign in'}
              {!isSubmitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          {!isSuperMode && onOpenResultPortal && (
            <div className="mt-6 pt-5 border-t border-[#eceaf5] text-center space-y-2">
              <p className="text-xs text-[#5a606d]">
                Parent, student, or checking a printed result?
              </p>
              <button
                type="button"
                onClick={onOpenResultPortal}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[var(--clasra-lavender)] hover:bg-[#e1d6ff] text-[#0f1117] py-3 text-xs font-bold clasra-transition"
              >
                <ShieldCheck className="w-4 h-4" />
                Verify Report Card / Check Result
              </button>
            </div>
          )}

          {isSuperMode && onNavigateSchoolLogin && (
            <div className="mt-6 pt-5 border-t border-[#eceaf5] text-center">
              <button
                type="button"
                onClick={onNavigateSchoolLogin}
                className="text-xs font-semibold text-[#5a606d] hover:text-[#0f1117]"
              >
                ← Back to School Admin Sign In
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
